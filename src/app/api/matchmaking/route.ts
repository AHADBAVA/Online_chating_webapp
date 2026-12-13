import { z } from "zod";
import { authenticateRequest, readJson, respondError, rpcError } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";
const schema = z.object({ mode: z.enum(["text", "video"]).default("text") }).strict();

export async function POST(request: Request) {
  try {
    const { client } = await authenticateRequest(request);
    const parsed = request.body ? schema.safeParse(await readJson(request)) : { success: true as const, data: { mode: "text" as const } };
    if (!parsed.success) return Response.json({ error: "Choose a text or video chat mode." }, { status: 400 });
    const { data, error } = await client.rpc("matchmaking_step", { p_mode: parsed.data.mode });
    rpcError(error);
    return Response.json({ state: data.state, conversationId: data.conversation_id ?? undefined, activeMode: data.active_mode ?? undefined }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) { return respondError(error); }
}

export async function DELETE(request: Request) {
  try {
    const { client } = await authenticateRequest(request);
    const { error } = await client.rpc("leave_matchmaking");
    rpcError(error);
    return new Response(null, { status: 204, headers: { "Cache-Control": "no-store" } });
  } catch (error) { return respondError(error); }
}
