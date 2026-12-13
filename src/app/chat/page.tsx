import { ChatApp } from "@/components/chat-app";
import type { ChatMode } from "@/lib/types";

export default async function ChatPage({ searchParams }: {
  searchParams: Promise<{ mode?: string | string[] }>;
}) {
  const { mode: requestedMode } = await searchParams;
  const mode: ChatMode = requestedMode === "video" ? "video" : "text";
  return <ChatApp mode={mode} />;
}
