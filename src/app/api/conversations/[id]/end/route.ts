import { z } from "zod";
import { authenticateRequest, readJson, respondError, rpcError } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";
const schema = z.object({ reason: z.enum(["next", "ended"]).default("ended") });

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await context.params;
    if (!z.string().uuid().safeParse(id).success) return Response.json({ error: "Conversation not found." }, { status: 404 });
    const parsed = schema.safeParse(await readJson(request));
    if (!parsed.success) return Response.json({ error: "Invalid end request." }, { status: 400 });
    const { client } = await authenticateRequest(request);
    const { error } = await client.rpc("end_conversation", { p_conversation_id: id, p_reason: parsed.data.reason });
    rpcError(error);
    return Response.json({ ended: true }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) { return respondError(error); }
}
