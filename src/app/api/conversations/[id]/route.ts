import { z } from "zod";
import { authenticateRequest, respondError, rpcError } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";
const idSchema = z.string().uuid();

export async function GET(request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await context.params;
    if (!idSchema.safeParse(id).success) return Response.json({ error: "Conversation not found." }, { status: 404 });
    const { client } = await authenticateRequest(request);
    const { data, error } = await client.rpc("get_conversation_state", { p_conversation_id: id });
    rpcError(error);
    return Response.json({ id, status: data.status, chatMode: data.chat_mode, participantIndex: data.participant_index,
      partnerOnline: data.partner_online, messages: [] },
      { headers: { "Cache-Control": "no-store" } });
  } catch (error) { return respondError(error); }
}
