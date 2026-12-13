import { authenticateRequest, respondError, rpcError } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    const { client } = await authenticateRequest(request);
    const { data, error } = await client.rpc("matchmaking_step");
    rpcError(error);
    return Response.json({ state: data.state, conversationId: data.conversation_id ?? undefined }, { headers: { "Cache-Control": "no-store" } });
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
