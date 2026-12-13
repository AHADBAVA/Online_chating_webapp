import { randomBytes, randomUUID } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { ChatMessage, ChatMode } from "@/lib/types";
import type { VideoSignal } from "@/lib/video-signaling";

type LocalConversation = {
  id: string;
  chatMode: ChatMode;
  participants: [string, string];
  status: "active" | "ended";
  endedReason: string | null;
  lastSeen: Map<string, number>;
};

export type LocalRealtimeEvent =
  | { type: "message"; message: ChatMessage }
  | { type: "signal"; senderIndex: 1 | 2; callId: string; signal: VideoSignal }
  | { type: "presence"; partnerOnline: boolean }
  | { type: "ended"; reason: string };

type LocalRealtimeListener = { userId: string; send: (event: LocalRealtimeEvent) => void };

type LocalState = {
  sessions: Map<string, string>;
  queue: Map<string, { chatMode: ChatMode; enqueuedAt: number; lastSeenAt: number }>;
  activeConversations: Map<string, string>;
  conversations: Map<string, LocalConversation>;
  blockedPairs: Set<string>;
  reports: Array<{ reporterId: string; reportedId: string; conversationId: string; reason: string }>;
  listeners: Map<string, Set<LocalRealtimeListener>>;
  sendTimes: Map<string, number[]>;
};

const stateKey = "__openChatLocalState";
const globalState = globalThis as typeof globalThis & { [stateKey]?: LocalState };
const state: LocalState = globalState[stateKey] ??= {
  sessions: new Map(),
  queue: new Map(),
  activeConversations: new Map(),
  conversations: new Map(),
  blockedPairs: new Set(),
  reports: [],
  listeners: new Map(),
  sendTimes: new Map()
};
state.listeners ??= new Map();
state.sendTimes ??= new Map();

class LocalRpcError extends Error {}

function conversationFor(userId: string, conversationId: string) {
  const conversation = state.conversations.get(conversationId);
  if (!conversation) throw new LocalRpcError("NOT_FOUND");
  if (!conversation.participants.includes(userId)) throw new LocalRpcError("NOT_A_PARTICIPANT");
  return conversation;
}

function participantIndex(conversation: LocalConversation, userId: string): 1 | 2 {
  return conversation.participants[0] === userId ? 1 : 2;
}

function pairKey(first: string, second: string) {
  return [first, second].sort().join(":");
}

function endConversation(conversation: LocalConversation, reason: string) {
  if (conversation.status === "ended") return;
  conversation.status = "ended";
  conversation.endedReason = reason;
  for (const userId of conversation.participants) {
    if (state.activeConversations.get(userId) === conversation.id) state.activeConversations.delete(userId);
  }
  publishLocalEvent(conversation.id, { type: "ended", reason });
}

function publishLocalEvent(conversationId: string, event: LocalRealtimeEvent, recipientId?: string) {
  let delivered = 0;
  for (const listener of state.listeners.get(conversationId) ?? []) {
    if (recipientId && listener.userId !== recipientId) continue;
    try { listener.send(event); delivered++; } catch { /* disconnected streams are removed by their abort handler */ }
  }
  return delivered;
}

function publishLocalPresence(conversationId: string) {
  const listeners = [...(state.listeners.get(conversationId) ?? [])];
  const onlineUsers = new Set(listeners.map((listener) => listener.userId));
  for (const listener of listeners) {
    publishLocalEvent(conversationId, { type: "presence", partnerOnline: [...onlineUsers].some((userId) => userId !== listener.userId) }, listener.userId);
  }
}

function matchmakingStep(userId: string, chatMode: ChatMode) {
  const activeId = state.activeConversations.get(userId);
  const active = activeId ? state.conversations.get(activeId) : undefined;
  if (active?.status === "active") {
    const activeMode = active.chatMode ?? "text";
    if (activeMode !== chatMode) return { state: "mode_mismatch", active_mode: activeMode };
    return { state: "matched", conversation_id: active.id };
  }
  if (activeId) state.activeConversations.delete(userId);

  const now = Date.now();
  for (const [queuedUser, entry] of state.queue) {
    if (typeof entry === "number" || now - entry.lastSeenAt > 75_000) state.queue.delete(queuedUser);
  }

  const candidates = [...state.queue.entries()]
    .filter(([queuedUser, entry]) => queuedUser !== userId && entry.chatMode === chatMode && !state.activeConversations.has(queuedUser))
    .sort((left, right) => left[1].enqueuedAt - right[1].enqueuedAt);
  const candidate = candidates.find(([queuedUser]) => !state.blockedPairs.has(pairKey(userId, queuedUser)));
  if (!candidate) {
    const previous = state.queue.get(userId);
    state.queue.set(userId, { chatMode, enqueuedAt: previous?.chatMode === chatMode ? previous.enqueuedAt : now, lastSeenAt: now });
    return { state: "waiting" };
  }

  const [partnerId] = candidate;
  state.queue.delete(userId);
  state.queue.delete(partnerId);
  const id = randomUUID();
  const conversation: LocalConversation = {
    id,
    chatMode,
    participants: [partnerId, userId],
    status: "active",
    endedReason: null,
    lastSeen: new Map([[partnerId, now], [userId, now]])
  };
  state.conversations.set(id, conversation);
  state.activeConversations.set(partnerId, id);
  state.activeConversations.set(userId, id);
  return { state: "matched", conversation_id: id };
}

function runLocalRpc(userId: string, name: string, args: Record<string, unknown> = {}) {
  const conversationId = String(args.p_conversation_id ?? "");
  switch (name) {
    case "matchmaking_step":
      return matchmakingStep(userId, args.p_mode === "video" ? "video" : "text");
    case "leave_matchmaking":
      state.queue.delete(userId);
      return null;
    case "get_conversation_state": {
      const conversation = conversationFor(userId, conversationId);
      const partnerId = conversation.participants.find((id) => id !== userId)!;
      const partnerOnline = conversation.status === "active" && Date.now() - (conversation.lastSeen.get(partnerId) ?? 0) <= 90_000;
      return { status: conversation.status, chat_mode: conversation.chatMode ?? "text", participant_index: participantIndex(conversation, userId), partner_online: partnerOnline };
    }
    case "send_message": {
      const conversation = conversationFor(userId, conversationId);
      if (conversation.status !== "active") throw new LocalRpcError("CONVERSATION_ENDED");
      const content = String(args.p_content ?? "").trim();
      const nonce = String(args.p_client_nonce ?? "");
      if (!content) throw new LocalRpcError("MESSAGE_EMPTY");
      if (content.length > 1000) throw new LocalRpcError("MESSAGE_TOO_LONG");
      const index = participantIndex(conversation, userId);
      const now = Date.now();
      const recent = (state.sendTimes.get(userId) ?? []).filter((sentAt) => now - sentAt < 10_000);
      if (recent.length >= 8) throw new LocalRpcError("RATE_LIMITED");
      recent.push(now);
      state.sendTimes.set(userId, recent);
      const message: ChatMessage = {
        id: randomUUID(),
        conversation_id: conversation.id,
        sender_index: index,
        content,
        created_at: new Date().toISOString(),
        client_nonce: nonce
      };
      const partnerId = conversation.participants.find((id) => id !== userId)!;
      if (!publishLocalEvent(conversation.id, { type: "message", message }, partnerId)) throw new LocalRpcError("PARTNER_OFFLINE");
      return message;
    }
    case "heartbeat_conversation": {
      const conversation = conversationFor(userId, conversationId);
      const now = Date.now();
      conversation.lastSeen.set(userId, now);
      const partnerId = conversation.participants.find((id) => id !== userId)!;
      const partnerOnline = now - (conversation.lastSeen.get(partnerId) ?? 0) <= 90_000;
      if (conversation.status === "active" && !partnerOnline) endConversation(conversation, "disconnect");
      return { status: conversation.status, partner_online: conversation.status === "active" && partnerOnline };
    }
    case "end_conversation": {
      const conversation = conversationFor(userId, conversationId);
      const reason = String(args.p_reason ?? "ended");
      if (reason !== "next" && reason !== "ended") throw new LocalRpcError("INVALID_ACTION");
      endConversation(conversation, reason);
      return null;
    }
    case "report_or_block": {
      const conversation = conversationFor(userId, conversationId);
      const partnerId = conversation.participants.find((id) => id !== userId)!;
      const action = String(args.p_action ?? "");
      if (action === "block") {
        state.blockedPairs.add(pairKey(userId, partnerId));
        for (const candidate of state.conversations.values()) {
          if (candidate.participants.includes(userId) && candidate.participants.includes(partnerId)) endConversation(candidate, "blocked");
        }
      } else if (action === "report") {
        const reason = String(args.p_reason ?? "");
        if (!["harassment", "sexual-content", "spam", "threats", "other"].includes(reason)) throw new LocalRpcError("INVALID_ACTION");
        if (!state.reports.some((report) => report.reporterId === userId && report.conversationId === conversation.id)) {
          state.reports.push({ reporterId: userId, reportedId: partnerId, conversationId: conversation.id, reason });
        }
        endConversation(conversation, "reported");
      } else {
        throw new LocalRpcError("INVALID_ACTION");
      }
      return { action };
    }
    default:
      throw new LocalRpcError("INVALID_ACTION");
  }
}

export function isLocalChatEnabled() {
  return process.env.NODE_ENV === "development" &&
    !process.env.NEXT_PUBLIC_SUPABASE_URL &&
    !process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY &&
    !process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
}

export function createLocalGuestSession() {
  const token = randomBytes(32).toString("base64url");
  const userId = randomUUID();
  state.sessions.set(token, userId);
  return { access_token: token, user_id: userId };
}

export function localUserForToken(token: string | undefined) {
  return token ? state.sessions.get(token) ?? null : null;
}

export function subscribeLocalConversation(userId: string, conversationId: string, send: (event: LocalRealtimeEvent) => void) {
  const conversation = conversationFor(userId, conversationId);
  if (conversation.status !== "active") throw new LocalRpcError("CONVERSATION_ENDED");
  const listeners = state.listeners.get(conversationId) ?? new Set<LocalRealtimeListener>();
  const listener = { userId, send };
  listeners.add(listener);
  state.listeners.set(conversationId, listeners);
  publishLocalPresence(conversationId);
  return () => {
    listeners.delete(listener);
    if (!listeners.size) state.listeners.delete(conversationId);
    else publishLocalPresence(conversationId);
  };
}

export function publishLocalVideoSignal(userId: string, conversationId: string, callId: string, signal: VideoSignal) {
  const conversation = conversationFor(userId, conversationId);
  if (conversation.status !== "active") throw new LocalRpcError("CONVERSATION_ENDED");
  const partnerId = conversation.participants.find((id) => id !== userId)!;
  if (!publishLocalEvent(conversation.id, {
    type: "signal",
    senderIndex: participantIndex(conversation, userId),
    callId,
    signal
  }, partnerId)) throw new LocalRpcError("PARTNER_OFFLINE");
}

export function createLocalSupabaseClient(userId: string) {
  const client = {
    rpc: async (name: string, args?: Record<string, unknown>) => {
      try {
        return { data: runLocalRpc(userId, name, args), error: null };
      } catch (error) {
        const message = error instanceof Error ? error.message : "INVALID_ACTION";
        return { data: null, error: { message, code: "P0001" } };
      }
    }
  };
  return client as unknown as SupabaseClient;
}
