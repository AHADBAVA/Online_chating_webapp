"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState, type ChangeEvent, type FormEvent, type KeyboardEvent, type MouseEvent } from "react";
import { useRouter } from "next/navigation";
import { ArrowLeft, ArrowRight, Ban, Flag, LoaderCircle, MessageCircle, Send, ShieldAlert, UserRound, Video, X } from "lucide-react";
import { createClient, type RealtimeChannel, type RealtimeChannelOptions, type SupabaseClient } from "@supabase/supabase-js";
import { Brand } from "@/components/brand";
import { OnlineUsersCounter } from "@/components/online-users";
import { VideoChat, type VideoChatHandle } from "@/components/video-chat";
import type { ChatMessage, ChatMode, ConversationSnapshot, MatchmakingResult, SafetyAction } from "@/lib/types";
import type { IceServerResponse, VideoSignal } from "@/lib/video-signaling";

const MAX_MESSAGE_LENGTH = 1000;
type LocalServerEvent =
  | { type: "ready" }
  | { type: "message"; message: ChatMessage }
  | { type: "signal"; senderIndex: 1 | 2; callId: string; signal: VideoSignal }
  | { type: "presence"; partnerOnline: boolean }
  | { type: "ended"; reason: string };
type GuestSession = { access_token: string; user: { id: string } };
type BrowserSupabaseClient = {
  auth: SupabaseClient["auth"];
  realtime: SupabaseClient["realtime"];
  channel: (name: string, options?: RealtimeChannelOptions) => RealtimeChannel;
  removeChannel: (channel: RealtimeChannel) => Promise<unknown>;
};
function credentials() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  return url && key ? { url, key } : null;
}
function isLocalDevelopment() { return process.env.NODE_ENV === "development" && !credentials(); }
function newNonce() { return crypto.randomUUID(); }
function mergeMessages(current: ChatMessage[], incoming: ChatMessage[]) {
  const messages = new Map(current.map((message) => [message.client_nonce || message.id, message]));
  for (const message of incoming) messages.set(message.client_nonce || message.id, message);
  return [...messages.values()].sort((left, right) => Date.parse(left.created_at) - Date.parse(right.created_at) || left.id.localeCompare(right.id));
}
function friendlyError(message: string) {
  if (message.toLowerCase().includes("rate")) return "You’re sending messages quickly. Take a breath and try again in a moment.";
  return message || "Something went wrong. Please try again.";
}
function sendTypingEvent(channel: RealtimeChannel, senderIndex: number, isTyping: boolean) {
  void channel.send({ type: "broadcast", event: "typing", payload: { sender_index: senderIndex, is_typing: isTyping } }).catch(() => undefined);
}

export function ChatApp({ mode }: { mode: ChatMode }) {
  const router = useRouter();
  const [session, setSession] = useState<GuestSession | null>(null);
  const [phase, setPhase] = useState<"loading" | "searching" | "chatting" | "ended" | "setup-error">("loading");
  const [conversation, setConversation] = useState<ConversationSnapshot | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [toast, setToast] = useState("");
  const [modal, setModal] = useState<"report" | "block" | "end" | null>(null);
  const [reportReason, setReportReason] = useState("harassment");
  const [connection, setConnection] = useState<"connecting" | "connected" | "reconnecting">("connecting");
  const [partnerOnline, setPartnerOnline] = useState(true);
  const [partnerTyping, setPartnerTyping] = useState(false);
  const [signalLoss, setSignalLoss] = useState(false);
  const [activeModeForMismatch, setActiveModeForMismatch] = useState<ChatMode | null>(null);
  const supabaseRef = useRef<BrowserSupabaseClient | null>(null);
  const channelRef = useRef<RealtimeChannel | null>(null);
  const videoCallRef = useRef<VideoChatHandle | null>(null);
  const messagesContainerRef = useRef<HTMLDivElement | null>(null);
  const shouldAutoScrollRef = useRef(true);
  const composerRef = useRef<HTMLTextAreaElement | null>(null);
  const busyRef = useRef(false);
  const openingConversationRef = useRef<string | null>(null);
  const cancelSearchRef = useRef(false);
  const leavingSearchRef = useRef(false);
  const accessTokenRef = useRef<string | null>(null);
  const authSubscriptionRef = useRef<{ unsubscribe: () => void } | null>(null);
  const localSessionPromiseRef = useRef<Promise<{ access_token: string; user_id: string }> | null>(null);
  const sendTimesRef = useRef<number[]>([]);
  const ownTypingTimeoutRef = useRef<number | null>(null);
  const partnerTypingTimeoutRef = useRef<number | null>(null);
  const ownTypingActiveRef = useRef(false);
  const lastTypingSentAtRef = useRef(0);

  const authenticatedFetch = useCallback(async (path: string, init: RequestInit = {}) => {
    if (!session) throw new Error("Your guest session is still starting. Try again in a moment.");
    const headers = new Headers(init.headers);
    headers.set("Authorization", `Bearer ${session.access_token}`);
    if (init.body) headers.set("Content-Type", "application/json");
    const response = await fetch(path, { ...init, headers, cache: "no-store" });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(typeof payload.error === "string" ? payload.error : "The request could not be completed.");
    return payload;
  }, [session]);

  useEffect(() => {
    accessTokenRef.current = session?.access_token ?? null;
  }, [session?.access_token]);

  const endAbandonedConversation = useCallback(async (id: string) => {
    try {
      await authenticatedFetch(`/api/conversations/${id}/end`, { method: "POST", body: JSON.stringify({ reason: "ended" }) });
    } catch { /* a match may have already ended or the session may have expired */ }
  }, [authenticatedFetch]);

  const getIceServers = useCallback(async () => {
    if (!conversation) throw new Error("Join a conversation before starting video.");
    return await authenticatedFetch(`/api/conversations/${conversation.id}/ice-servers`) as IceServerResponse;
  }, [authenticatedFetch, conversation]);

  const sendVideoSignal = useCallback(async (callId: string, signal: VideoSignal) => {
    if (!conversation) throw new Error("This conversation has ended.");
    if (supabaseRef.current) {
      const channel = channelRef.current;
      if (!channel || connection !== "connected") throw new Error("The live chat is reconnecting. Try video again shortly.");
      const status = await channel.send({ type: "broadcast", event: "video-signal", payload: {
        call_id: callId,
        sender_index: conversation.participantIndex,
        signal
      } });
      if (status !== "ok") throw new Error("The video signal could not be delivered.");
      return;
    }
    await authenticatedFetch(`/api/conversations/${conversation.id}/signals`, {
      method: "POST",
      body: JSON.stringify({ callId, signal })
    });
  }, [authenticatedFetch, connection, conversation]);

  const disconnectChannel = useCallback(async () => {
    videoCallRef.current?.hangup(true);
    if (ownTypingTimeoutRef.current !== null) window.clearTimeout(ownTypingTimeoutRef.current);
    if (partnerTypingTimeoutRef.current !== null) window.clearTimeout(partnerTypingTimeoutRef.current);
    ownTypingTimeoutRef.current = null;
    partnerTypingTimeoutRef.current = null;
    ownTypingActiveRef.current = false;
    lastTypingSentAtRef.current = 0;
    if (channelRef.current && supabaseRef.current) await supabaseRef.current.removeChannel(channelRef.current);
    channelRef.current = null;
  }, []);

  const connectConversation = useCallback(async (id: string) => {
    if (openingConversationRef.current === id) return;
    if (cancelSearchRef.current) {
      await endAbandonedConversation(id);
      return;
    }
    openingConversationRef.current = id;
    shouldAutoScrollRef.current = true;
    setConnection("connecting");
    await disconnectChannel();
    let payload: ConversationSnapshot;
    try { payload = await authenticatedFetch(`/api/conversations/${id}`) as ConversationSnapshot; }
    catch (error) { openingConversationRef.current = null; throw error; }
    if (cancelSearchRef.current) {
      openingConversationRef.current = null;
      await endAbandonedConversation(id);
      return;
    }
    if (payload.chatMode !== mode) {
      openingConversationRef.current = null;
      setActiveModeForMismatch(payload.chatMode);
      setError(`This guest session already has an active ${payload.chatMode} chat.`);
      setPhase("ended");
      return;
    }
    setSignalLoss(false);
    setConversation(payload); setMessages(payload.messages ?? []); setPartnerOnline(payload.partnerOnline); setPartnerTyping(false);
    cancelSearchRef.current = true;
    setPhase(payload.status === "active" ? "chatting" : "ended");
    if (payload.status !== "active") return;
    const supabase = supabaseRef.current;
    if (!supabase) return;
    const channel = supabase.channel(`conversation:${id}`, { config: { private: true, broadcast: { ack: true } } })
      .on("broadcast", { event: "message" }, (event) => {
        const message = (event.payload as { message?: ChatMessage }).message;
        if (message && message.conversation_id === id && message.sender_index !== payload.participantIndex &&
          typeof message.content === "string" && message.content.length <= MAX_MESSAGE_LENGTH) {
          setPartnerTyping(false);
          if (partnerTypingTimeoutRef.current !== null) window.clearTimeout(partnerTypingTimeoutRef.current);
          partnerTypingTimeoutRef.current = null;
          setMessages((current) => mergeMessages(current, [message]));
        }
      })
      .on("broadcast", { event: "typing" }, (event) => {
        const typing = event.payload as { sender_index?: number; is_typing?: boolean };
        const partnerIndex = payload.participantIndex === 1 ? 2 : 1;
        if (typing.sender_index !== partnerIndex || typeof typing.is_typing !== "boolean") return;
        setPartnerTyping(typing.is_typing);
        if (partnerTypingTimeoutRef.current !== null) window.clearTimeout(partnerTypingTimeoutRef.current);
        partnerTypingTimeoutRef.current = typing.is_typing
          ? window.setTimeout(() => { setPartnerTyping(false); partnerTypingTimeoutRef.current = null; }, 2600)
          : null;
      })
      .on("broadcast", { event: "video-signal" }, (event) => {
        const signal = event.payload as { sender_index?: number; call_id?: string; signal?: unknown };
        if (typeof signal.call_id !== "string" || !/^[0-9a-f-]{36}$/i.test(signal.call_id) || typeof signal.sender_index !== "number") return;
        videoCallRef.current?.receiveSignal(signal.call_id, signal.sender_index, signal.signal);
      })
      .on("postgres_changes", { event: "UPDATE", schema: "public", table: "conversations", filter: `id=eq.${id}` }, (event) => {
        const record = event.new as { status?: string; ended_reason?: string | null };
        if (record.status === "ended") {
          setPartnerTyping(false);
          void disconnectChannel();
          setPhase("ended"); setPartnerOnline(false); setConversation(null); setMessages([]);
          if (record.ended_reason === "disconnect") setError("The other person disconnected. You can look for someone new.");
        }
      })
      .subscribe((status) => {
        if (status === "SUBSCRIBED") setConnection("connected");
        else if (status === "CHANNEL_ERROR" || status === "TIMED_OUT" || status === "CLOSED") setConnection("reconnecting");
      });
    channelRef.current = channel;
  }, [authenticatedFetch, disconnectChannel, endAbandonedConversation, mode]);

  const beginSearching = useCallback((showSignalLoss = false) => {
    cancelSearchRef.current = false;
    shouldAutoScrollRef.current = true;
    setSignalLoss(showSignalLoss);
    setError("");
    setActiveModeForMismatch(null);
    setConversation(null);
    setMessages([]);
    setPhase("searching");
  }, []);

  useEffect(() => {
    let cancelled = false;
    async function initialize() {
      const env = credentials();
      if (!env && isLocalDevelopment()) {
        let localSession = localSessionPromiseRef.current;
        if (!localSession) {
          localSession = (async () => {
            const headers = new Headers();
            const existingToken = window.sessionStorage.getItem("open-chat-local-session");
            if (existingToken) headers.set("Authorization", `Bearer ${existingToken}`);
            const response = await fetch("/api/local/session", { method: "POST", headers, cache: "no-store" });
            const payload = await response.json().catch(() => ({}));
            if (!response.ok || typeof payload.access_token !== "string" || typeof payload.user_id !== "string") {
              throw new Error(typeof payload.error === "string" ? payload.error : "The local guest session could not be started.");
            }
            return { access_token: payload.access_token, user_id: payload.user_id };
          })();
          localSessionPromiseRef.current = localSession;
        }
        try {
          const current = await localSession;
          if (cancelled) return;
          window.sessionStorage.setItem("open-chat-local-session", current.access_token);
          cancelSearchRef.current = false;
          setSession({ access_token: current.access_token, user: { id: current.user_id } });
          setPhase("searching");
        } catch (reason) {
          if (!cancelled) { setError(reason instanceof Error ? reason.message : "The local guest session could not be started."); setPhase("ended"); }
        }
        return;
      }
      if (!env) { setPhase("setup-error"); return; }
      const supabase = createClient(env.url, env.key, { auth: { autoRefreshToken: true, persistSession: true, detectSessionInUrl: false } });
      supabaseRef.current = supabase;
      const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, nextSession) => {
        if (nextSession) { setSession(nextSession); void supabase.realtime.setAuth(nextSession.access_token); }
      });
      authSubscriptionRef.current = subscription;
      let { data: { session: current }, error: authError } = await supabase.auth.getSession();
      if (!current && !authError) { const signedIn = await supabase.auth.signInAnonymously(); current = signedIn.data.session; authError = signedIn.error; }
      if (cancelled) { subscription.unsubscribe(); return; }
      if (authError || !current) { setError(authError?.message ?? "Guest sign-in is unavailable."); setPhase("ended"); return; }
      await supabase.realtime.setAuth(current.access_token); cancelSearchRef.current = false; setSession(current); setPhase("searching");
    }
    void initialize();
    return () => { cancelled = true; authSubscriptionRef.current?.unsubscribe(); void disconnectChannel(); };
  }, [disconnectChannel]);

  useEffect(() => {
    if (!session || phase !== "searching") return;
    const supabase = supabaseRef.current;
    if (!supabase) return;
    const channel = supabase.channel(`matches:${session.user.id}`)
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "match_events", filter: `user_id=eq.${session.user.id}` }, (event) => {
        const match = event.new as { conversation_id?: string };
        if (phase === "searching" && match.conversation_id) {
          setConnection("connecting");
          void connectConversation(match.conversation_id).catch((reason: unknown) => {
            setError(reason instanceof Error ? friendlyError(reason.message) : "Could not open the conversation.");
            setPhase("ended");
          });
        }
      })
      .subscribe();
    return () => { void supabase.removeChannel(channel); };
  }, [session, phase, connectConversation]);

  useEffect(() => {
    if (!session || phase !== "searching") return;
    let stopped = false;
    const poll = async () => {
      if (stopped || cancelSearchRef.current || busyRef.current) return;
      busyRef.current = true;
      try {
        const result = await authenticatedFetch("/api/matchmaking", { method: "POST", body: JSON.stringify({ mode }) }) as MatchmakingResult;
        if (stopped || cancelSearchRef.current) {
          if (result.state === "matched" && result.conversationId) await endAbandonedConversation(result.conversationId);
          return;
        }
        if (result.state === "mode_mismatch") {
          setActiveModeForMismatch(result.activeMode ?? "text");
          setError(`This guest session already has an active ${result.activeMode ?? "text"} chat. Return to it before starting a ${mode} chat.`);
          setPhase("ended");
        } else if (result.state === "matched" && result.conversationId) {
          setConnection("connecting");
          await connectConversation(result.conversationId);
        }
      } catch (reason) {
        if (!stopped) { setError(reason instanceof Error ? friendlyError(reason.message) : "Connection interrupted."); setPhase("ended"); }
      } finally { busyRef.current = false; }
    };
    void poll(); const timer = window.setInterval(() => void poll(), isLocalDevelopment() ? 1500 : 8000);
    return () => { stopped = true; window.clearInterval(timer); };
  }, [session, phase, authenticatedFetch, connectConversation, endAbandonedConversation, mode]);

  useEffect(() => {
    if (phase !== "searching") return;
    const cancelQueue = () => {
      if (cancelSearchRef.current) return;
      cancelSearchRef.current = true;
      const token = accessTokenRef.current;
      if (!token) return;
      void fetch("/api/matchmaking", {
        method: "DELETE",
        headers: { Authorization: `Bearer ${token}` },
        cache: "no-store",
        keepalive: true
      }).catch(() => undefined);
    };
    window.addEventListener("beforeunload", cancelQueue);
    return () => {
      window.removeEventListener("beforeunload", cancelQueue);
      cancelQueue();
    };
  }, [phase]);

  useEffect(() => {
    if (!session || phase !== "chatting" || !conversation?.id || supabaseRef.current) return;
    let stopped = false;
    let controller: AbortController | null = null;
    let retryTimer: number | null = null;
    const connect = async () => {
      const currentController = new AbortController();
      controller = currentController;
      try {
        const response = await fetch(`/api/conversations/${conversation.id}/events`, {
          headers: { Authorization: `Bearer ${session.access_token}` },
          cache: "no-store",
          signal: currentController.signal
        });
        if (!response.ok || !response.body) throw new Error("The live chat connection could not be opened.");
        const reader = response.body.getReader();
        const decoder = new TextDecoder();
        let buffer = "";
        while (!stopped) {
          const { done, value } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          let boundary = buffer.indexOf("\n\n");
          while (boundary >= 0) {
            const block = buffer.slice(0, boundary);
            buffer = buffer.slice(boundary + 2);
            const dataLine = block.split("\n").find((line) => line.startsWith("data: "));
            if (dataLine) {
              const event = JSON.parse(dataLine.slice(6)) as LocalServerEvent;
              if (event.type === "ready") setConnection("connected");
              if (event.type === "presence") {
                setPartnerOnline(event.partnerOnline);
                setConnection(event.partnerOnline ? "connected" : "connecting");
              }
              if (event.type === "message") setMessages((current) => mergeMessages(current, [event.message]));
              if (event.type === "signal") videoCallRef.current?.receiveSignal(event.callId, event.senderIndex, event.signal);
              if (event.type === "ended") {
                setPhase("ended");
                setPartnerOnline(false);
                setConversation(null);
                setMessages([]);
                if (event.reason === "disconnect") setError("The other person disconnected. You can look for someone new.");
              }
            }
            boundary = buffer.indexOf("\n\n");
          }
        }
      } catch {
        if (!stopped && !currentController.signal.aborted) setConnection("reconnecting");
      }
      if (!stopped) retryTimer = window.setTimeout(() => void connect(), 750);
    };
    void connect();
    return () => {
      stopped = true;
      controller?.abort();
      if (retryTimer !== null) window.clearTimeout(retryTimer);
    };
  }, [session, phase, conversation?.id]);

  useEffect(() => {
    if (!session || phase !== "chatting" || !conversation?.id) return;
    let stopped = false;
    const beat = async () => {
      try {
        const result = await authenticatedFetch(`/api/conversations/${conversation.id}/heartbeat`, { method: "POST" }) as { status: string; partnerOnline: boolean };
        if (stopped) return;
        if (supabaseRef.current) setPartnerOnline(result.partnerOnline);
        if (result.status === "ended") {
          setPhase("ended"); setPartnerOnline(false); setConversation(null); setMessages([]);
          setError("The other person disconnected. You can look for someone new.");
        }
      } catch { if (!stopped) setConnection("reconnecting"); }
    };
    void beat(); const timer = window.setInterval(() => void beat(), 20000);
    return () => { stopped = true; window.clearInterval(timer); };
  }, [session, phase, conversation?.id, authenticatedFetch]);

  const newestMessageId = messages.at(-1)?.id;
  useEffect(() => {
    const container = messagesContainerRef.current;
    if (container && shouldAutoScrollRef.current) container.scrollTo({ top: container.scrollHeight, behavior: "smooth" });
  }, [newestMessageId]);
  useEffect(() => {
    const container = messagesContainerRef.current;
    if (partnerTyping && container && shouldAutoScrollRef.current) container.scrollTo({ top: container.scrollHeight, behavior: "smooth" });
  }, [partnerTyping]);
  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(""), 2600);
    return () => window.clearTimeout(timer);
  }, [toast]);

  const stopOwnTyping = () => {
    if (ownTypingTimeoutRef.current !== null) window.clearTimeout(ownTypingTimeoutRef.current);
    ownTypingTimeoutRef.current = null;
    if (ownTypingActiveRef.current && conversation && channelRef.current) {
      sendTypingEvent(channelRef.current, conversation.participantIndex, false);
    }
    ownTypingActiveRef.current = false;
    lastTypingSentAtRef.current = 0;
  };

  const onDraftChange = (event: ChangeEvent<HTMLTextAreaElement>) => {
    const value = event.currentTarget.value;
    setDraft(value);
    event.currentTarget.style.height = "auto";
    event.currentTarget.style.height = `${Math.min(event.currentTarget.scrollHeight, 130)}px`;

    const channel = channelRef.current;
    if (!channel || !conversation || connection !== "connected" || !partnerOnline) return;
    if (!value.trim()) { stopOwnTyping(); return; }

    const now = Date.now();
    if (!ownTypingActiveRef.current || now - lastTypingSentAtRef.current >= 1100) {
      sendTypingEvent(channel, conversation.participantIndex, true);
      ownTypingActiveRef.current = true;
      lastTypingSentAtRef.current = now;
    }
    if (ownTypingTimeoutRef.current !== null) window.clearTimeout(ownTypingTimeoutRef.current);
    ownTypingTimeoutRef.current = window.setTimeout(() => {
      ownTypingTimeoutRef.current = null;
      if (ownTypingActiveRef.current) sendTypingEvent(channel, conversation.participantIndex, false);
      ownTypingActiveRef.current = false;
      lastTypingSentAtRef.current = 0;
    }, 1500);
  };

  const sendMessage = async (event?: FormEvent) => {
    event?.preventDefault(); const content = draft.trim();
    if (!content || !conversation || busy || content.length > MAX_MESSAGE_LENGTH || connection !== "connected" || !partnerOnline) return;
    stopOwnTyping();
    const now = Date.now();
    sendTimesRef.current = sendTimesRef.current.filter((sentAt) => now - sentAt < 10_000);
    if (sendTimesRef.current.length >= 8) { setError("Please wait a moment before sending another message."); return; }
    sendTimesRef.current.push(now);
    setBusy(true); setError(""); const nonce = newNonce();
    const optimistic: ChatMessage = { id: `local-${nonce}`, conversation_id: conversation.id, sender_index: conversation.participantIndex, content, created_at: new Date().toISOString(), client_nonce: nonce };
    shouldAutoScrollRef.current = true;
    setMessages((current) => [...current, optimistic]); setDraft("");
    if (composerRef.current) composerRef.current.style.height = "auto";
    try {
      if (supabaseRef.current) {
        const channel = channelRef.current;
        if (!channel) throw new Error("The live chat connection is still starting. Try again in a moment.");
        const message: ChatMessage = { ...optimistic, id: nonce };
        const status = await channel.send({ type: "broadcast", event: "message", payload: { message } });
        if (status !== "ok") throw new Error("The message could not be delivered. Please try again.");
        setMessages((current) => mergeMessages(current, [message]));
      } else {
        const result = await authenticatedFetch(`/api/conversations/${conversation.id}/messages`, { method: "POST", body: JSON.stringify({ content, clientNonce: nonce }) }) as { message: ChatMessage };
        setMessages((current) => mergeMessages(current, [result.message]));
      }
    } catch (reason) {
      setMessages((current) => current.filter((message) => message.client_nonce !== nonce)); setDraft(content);
      setError(reason instanceof Error ? friendlyError(reason.message) : "Message wasn’t sent. Try again.");
    } finally { setBusy(false); }
  };
  const onComposerKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === "Enter" && !event.shiftKey) { event.preventDefault(); void sendMessage(); }
  };

  const endConversation = async (next: boolean) => {
    if (busy) return;
    stopOwnTyping();
    videoCallRef.current?.hangup(true);
    setBusy(true); setModal(null); setError("");
    try {
      if (conversation) await authenticatedFetch(`/api/conversations/${conversation.id}/end`, { method: "POST", body: JSON.stringify({ reason: next ? "next" : "ended" }) });
      await disconnectChannel(); setConversation(null); setMessages([]); openingConversationRef.current = null;
      if (next) await beginSearching(true); else setPhase("ended");
    } catch (reason) { setError(reason instanceof Error ? friendlyError(reason.message) : "Could not end the conversation."); }
    finally { setBusy(false); }
  };

  const performSafetyAction = async (action: SafetyAction) => {
    if (!conversation || busy) return;
    stopOwnTyping();
    videoCallRef.current?.hangup(true);
    setBusy(true); setModal(null); setError("");
    try {
      await authenticatedFetch(`/api/conversations/${conversation.id}/safety`, { method: "POST", body: JSON.stringify({ action, reason: action === "report" ? reportReason : undefined }) });
      await disconnectChannel(); setPhase("ended"); setPartnerOnline(false); setConversation(null); setMessages([]); setError("");
      setToast(action === "block" ? "This person is blocked and won’t be matched with you again." : "Your report has been sent for review.");
    } catch (reason) { setError(reason instanceof Error ? friendlyError(reason.message) : "Could not complete this action."); }
    finally { setBusy(false); }
  };

  const leaveQueue = async () => {
    cancelSearchRef.current = true;
    setSignalLoss(false);
    setPhase("ended");
    while (busyRef.current) await new Promise((resolve) => window.setTimeout(resolve, 50));
    try { await authenticatedFetch("/api/matchmaking", { method: "DELETE" }); } catch { /* queue expires automatically */ }
    const openingConversationId = openingConversationRef.current;
    if (openingConversationId) {
      await endAbandonedConversation(openingConversationId);
      openingConversationRef.current = null;
    }
  };

  const navigateHome = async (event: MouseEvent<HTMLAnchorElement>) => {
    if (phase !== "searching") return;
    event.preventDefault();
    if (leavingSearchRef.current) return;
    leavingSearchRef.current = true;
    await leaveQueue();
    router.push("/");
  };

  const showChat = phase === "chatting" && conversation;
  const messageHistory = <div className="chat-messages" ref={messagesContainerRef} onScroll={(event) => {
    const element = event.currentTarget;
    shouldAutoScrollRef.current = element.scrollHeight - element.scrollTop - element.clientHeight < 90;
  }} aria-live="polite"><span className="chat-start-note">Messages are not saved and disappear when this chat ends.</span>
    {messages.map((message) => <div className={`message-row ${message.sender_index === conversation?.participantIndex ? "own" : "other"}`} key={message.id}><span className="message-bubble">{message.content}</span><time className="message-time" dateTime={message.created_at}>{new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit" }).format(new Date(message.created_at))}</time></div>)}
    {partnerTyping && <div className="typing-indicator" role="status" aria-label="Someone is typing"><span className="typing-dots" aria-hidden="true"><i /><i /><i /></span><span>Someone is typing</span></div>}
  </div>;
  const messageComposer = <div className="composer-wrap"><form className="composer" onSubmit={(event) => void sendMessage(event)}><textarea ref={composerRef} value={draft} maxLength={MAX_MESSAGE_LENGTH} rows={1} placeholder="Write a message…" aria-label="Write a message" onChange={onDraftChange} onKeyDown={onComposerKeyDown} /><button className="send-button" type="submit" aria-label="Send message" disabled={busy || !draft.trim() || connection !== "connected" || !partnerOnline}><Send size={16} /></button></form><div className="composer-hint"><span>Enter to send · Shift + Enter for a new line</span><span>{draft.length}/{MAX_MESSAGE_LENGTH}</span></div></div>;

  useEffect(() => {
    if (!signalLoss) return;
    const timer = window.setTimeout(() => setSignalLoss(false), 1150);
    return () => window.clearTimeout(timer);
  }, [signalLoss]);

  return <main className={`chat-page ${mode === "video" ? "video-mode-page" : ""}`}>
    <header className="chat-topbar"><div className="chat-topbar-left"><Link className="back-link" href="/" onClick={navigateHome} aria-label="Back to home"><ArrowLeft size={17} /></Link><Link href="/" onClick={navigateHome}><Brand /></Link></div><div className="chat-topbar-right"><OnlineUsersCounter /><span className="privacy-note"><ShieldAlert size={14} /> Stay kind. Keep details private.</span></div></header>
    <div className="chat-content">
      {error && <div className="error-banner" role="status">{error}</div>}
      <section className="chat-frame" aria-label={mode === "video" ? "Video chat" : "Text chat"}>
        {showChat ? <>
          <div className="chat-frame-head">
            <div className="stranger-label"><span className="stranger-avatar"><UserRound size={19} /></span><span><strong>Someone new</strong><span className="status-line"><i className={`status-light ${partnerOnline ? "" : "offline"}`} />{partnerOnline ? connection === "connected" ? "Connected" : "Reconnecting…" : "Person disconnected"}</span></span></div>
            <div className="chat-actions"><button className="icon-button" type="button" aria-label="Report this person" title="Report" onClick={() => setModal("report")}><Flag size={15} /></button><button className="icon-button danger" type="button" aria-label="Block this person" title="Block" onClick={() => setModal("block")}><Ban size={15} /></button><button className="button button-secondary" type="button" aria-label="Skip this person" title="Skip to someone new" disabled={busy} onClick={() => void endConversation(true)}><ArrowRight size={14} /> Skip</button><button className="icon-button" type="button" aria-label="End conversation" title="End conversation" onClick={() => setModal("end")}><X size={16} /></button></div>
          </div>
          {mode === "video" ? <div className="video-mode-layout">
            <VideoChat
              key={conversation.id}
              ref={videoCallRef}
              conversationId={conversation.id}
              participantIndex={conversation.participantIndex}
              connected={connection === "connected"}
              partnerOnline={partnerOnline}
              getIceServers={getIceServers}
              sendSignal={sendVideoSignal}
            />
            <aside className="video-chat-sidebar" aria-label="Live text chat"><div className="video-chat-sidebar-head"><MessageCircle size={16} /><span>Live messages</span></div>{messageHistory}{messageComposer}</aside>
          </div> : <>{messageHistory}{messageComposer}</>}
        </> : mode === "video" && phase === "searching" ? <div className={`video-search-state ${signalLoss ? "signal-lost" : ""}`}>
          <div className="signal-tv" aria-label="Searching for a video chat partner"><div className="tv-static" /><div className="tv-scanlines" /><div className="tv-no-signal"><Video size={25} /><strong>{signalLoss ? "SIGNAL LOST" : "OPEN CHAT"}</strong><span>{signalLoss ? "Finding a new connection" : "Waiting for a video match"}</span></div><span className="tv-live-tag"><i /> PRIVATE</span></div>
          <div className="video-search-copy"><span className="video-search-eyebrow"><i /> VIDEO MODE</span><h1>{signalLoss ? "Cable unplugged." : "Finding your next hello."}</h1><p>{signalLoss ? "Your last chat ended. We’re tuning in to someone new." : "Only people also searching in video mode can match with you. Your camera starts after a match and browser permission."}</p><div className="search-indicator"><span><i /><i /><i /></span> Looking for an available video user</div>{isLocalDevelopment() && <p className="local-mode-hint">For a quick test, open /chat?mode=video in a second browser profile.</p>}<div className="empty-actions"><button className="button button-quiet" type="button" onClick={() => void leaveQueue()}>Cancel search</button></div></div>
        </div> : <div className="empty-state">
          <span className="orbit-loader">{phase === "searching" ? <LoaderCircle size={25} className="animate-spin" /> : phase === "setup-error" ? <ShieldAlert size={25} /> : <MessageCircle size={24} />}</span>
          <h1>{phase === "loading" ? "Starting your guest session" : phase === "searching" ? `Finding a ${mode === "video" ? "video" : "text"} chat` : phase === "setup-error" ? "Almost ready" : activeModeForMismatch ? "A different chat is already open" : "Ready for another hello?"}</h1>
          <p>{phase === "loading" ? "Getting a private guest session ready. This usually takes a moment." : phase === "searching" ? `We’ll match you with someone who chose ${mode === "video" ? "video chat" : "text chat"}.` : phase === "setup-error" ? "Add your Supabase project URL and public key to the environment, then restart the app." : activeModeForMismatch ? `This guest session is already in an active ${activeModeForMismatch} conversation. Return to it or end it before choosing another chat type.` : "You can start a fresh conversation whenever you’re ready."}</p>
          {phase === "searching" && <div className="search-indicator"><span><i /><i /><i /></span> Looking for an available person</div>}
          {phase === "searching" && isLocalDevelopment() && <p className="local-mode-hint">Open /chat?mode={mode} in a second browser profile to join another local {mode} guest.</p>}
          {phase === "searching" && <div className="empty-actions"><button className="button button-quiet" type="button" onClick={() => void leaveQueue()}>Cancel search</button></div>}
          {phase === "ended" && <div className="empty-actions">{activeModeForMismatch ? <Link className="button button-primary" href={`/chat?mode=${activeModeForMismatch}`}>Return to {activeModeForMismatch} chat <ArrowRight size={15} /></Link> : <button className="button button-primary" type="button" onClick={() => void beginSearching()}>Find someone new <ArrowRight size={15} /></button>}</div>}
          {phase === "setup-error" && <div className="empty-actions"><Link className="button button-secondary" href="/">Back to home</Link></div>}
        </div>}
      </section>
    </div>
    {modal && <div className="modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setModal(null); }}><section className="modal-card" role="dialog" aria-modal="true" aria-labelledby="modal-title">
      <h2 id="modal-title">{modal === "report" ? "Report this person" : modal === "block" ? "Block this person?" : "End this conversation?"}</h2>
      <p>{modal === "report" ? "Tell us what happened. Reports include the selected reason and conversation reference, not a message transcript." : modal === "block" ? "They won’t be paired with you again. This conversation will end." : "You’ll leave this chat. You can start another conversation any time."}</p>
      {modal === "report" && <select value={reportReason} onChange={(event) => setReportReason(event.target.value)} aria-label="Report reason"><option value="harassment">Harassment or bullying</option><option value="sexual-content">Unwanted sexual content</option><option value="spam">Spam or scam</option><option value="threats">Threats or dangerous behavior</option><option value="other">Something else</option></select>}
      <div className="modal-actions"><button className="button button-quiet" type="button" onClick={() => setModal(null)}>Cancel</button>{modal === "report" ? <button className="button button-primary" type="button" disabled={busy} onClick={() => void performSafetyAction("report")}>Send report</button> : modal === "block" ? <button className="button button-danger" type="button" disabled={busy} onClick={() => void performSafetyAction("block")}>Block person</button> : <button className="button button-primary" type="button" disabled={busy} onClick={() => void endConversation(false)}>End chat</button>}</div>
    </section></div>}
    {toast && <div className="toast" role="status">{toast}</div>}
  </main>;
}
