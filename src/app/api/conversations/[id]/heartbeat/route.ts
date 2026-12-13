import { z } from "zod";
import { authenticateRequest, respondError, rpcError } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await context.params;
    if (!z.string().uuid().safeParse(id).success) return Response.json({ error: "Conversation not found." }, { status: 404 });
    const { client } = await authenticateRequest(request);
    const { data, error } = await client.rpc("heartbeat_conversation", { p_conversation_id: id });
    rpcError(error);
    return Response.json({ status: data.status, partnerOnline: data.partner_online }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) { return respondError(error); }
}
