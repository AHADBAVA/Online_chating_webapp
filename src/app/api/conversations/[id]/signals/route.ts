import { z } from "zod";
import { authenticateRequest, readJson, respondError } from "@/lib/supabase/server";
import { isLocalChatEnabled, publishLocalVideoSignal } from "@/lib/local-chat-store";

export const dynamic = "force-dynamic";
const descriptionSchema = z.object({ type: z.enum(["offer", "answer"]), sdp: z.string().max(12_000) }).strict();
const candidateSchema = z.object({
  candidate: z.string().max(4_096),
  sdpMid: z.string().max(256).nullable().optional(),
  sdpMLineIndex: z.number().int().nullable().optional(),
  usernameFragment: z.string().max(256).nullable().optional()
}).strict();
const signalSchema = z.discriminatedUnion("type", [
  z.object({ type: z.enum(["invite", "accept", "decline", "hangup"]) }).strict(),
  z.object({ type: z.literal("offer"), description: descriptionSchema }).strict().refine((value) => value.description.type === "offer"),
  z.object({ type: z.literal("answer"), description: descriptionSchema }).strict().refine((value) => value.description.type === "answer"),
  z.object({ type: z.literal("ice-candidate"), candidate: candidateSchema }).strict()
]);
const requestSchema = z.object({ callId: z.string().uuid(), signal: signalSchema }).strict();

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  if (!isLocalChatEnabled()) return Response.json({ error: "Local signaling is available only in development." }, { status: 404 });
  const { id } = await context.params;
  if (!z.string().uuid().safeParse(id).success) return Response.json({ error: "Conversation not found." }, { status: 404 });

  try {
    const { user } = await authenticateRequest(request);
    const parsed = requestSchema.safeParse(await readJson(request));
    if (!parsed.success) return Response.json({ error: "Invalid video call signal." }, { status: 400 });
    publishLocalVideoSignal(user.id, id, parsed.data.callId, parsed.data.signal);
    return Response.json({ sent: true }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return respondError(error);
  }
}
