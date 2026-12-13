export type SafetyAction = "report" | "block";
export type ChatMode = "text" | "video";

export interface ChatMessage {
  id: string;
  conversation_id: string;
  sender_index: 1 | 2;
  content: string;
  created_at: string;
  client_nonce: string;
}

export interface ConversationSnapshot {
  id: string;
  status: "active" | "ended";
  chatMode: ChatMode;
  participantIndex: 1 | 2;
  partnerOnline: boolean;
  messages: ChatMessage[];
}

export interface MatchmakingResult {
  state: "waiting" | "matched" | "mode_mismatch";
  conversationId?: string;
  activeMode?: ChatMode;
}
