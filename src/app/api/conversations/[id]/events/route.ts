import { z } from "zod";
import { authenticateRequest, respondError } from "@/lib/supabase/server";
import { isLocalChatEnabled, subscribeLocalConversation, type LocalRealtimeEvent } from "@/lib/local-chat-store";

export const dynamic = "force-dynamic";

export async function GET(request: Request, context: { params: Promise<{ id: string }> }) {
  if (!isLocalChatEnabled()) return Response.json({ error: "This event stream is only used by local development." }, { status: 404 });
  const { id } = await context.params;
  if (!z.string().uuid().safeParse(id).success) return Response.json({ error: "Conversation not found." }, { status: 404 });

  let userId: string;
  try { ({ user: { id: userId } } = await authenticateRequest(request)); }
  catch (error) { return respondError(error); }

  const encoder = new TextEncoder();
  let controller: ReadableStreamDefaultController<Uint8Array> | null = null;
  let closed = false;
  let keepAlive: ReturnType<typeof setInterval> | null = null;
  let unsubscribe: (() => void) | null = null;
  const pending: LocalRealtimeEvent[] = [];
  const send = (event: LocalRealtimeEvent) => {
    if (!controller) { pending.push(event); return; }
    controller.enqueue(encoder.encode(`data: ${JSON.stringify(event)}\n\n`));
  };

  try { unsubscribe = subscribeLocalConversation(userId, id, send); }
  catch (error) { return respondError(error); }

  const cleanup = () => {
    if (closed) return;
    closed = true;
    if (keepAlive) clearInterval(keepAlive);
    unsubscribe?.();
    unsubscribe = null;
    try { controller?.close(); } catch { /* stream already closed */ }
  };

  const stream = new ReadableStream<Uint8Array>({
    start(streamController) {
      controller = streamController;
      controller.enqueue(encoder.encode('data: {"type":"ready"}\n\n'));
      for (const event of pending.splice(0)) send(event);
      keepAlive = setInterval(() => controller?.enqueue(encoder.encode(": keepalive\n\n")), 20_000);
    },
    cancel: cleanup
  });
  request.signal.addEventListener("abort", cleanup, { once: true });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no"
    }
  });
}
