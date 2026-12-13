import { z } from "zod";
import { authenticateRequest, readJson, respondError, rpcError } from "@/lib/supabase/server";
import { isLocalChatEnabled } from "@/lib/local-chat-store";

export const dynamic = "force-dynamic";
const schema = z.object({ content: z.string().trim().min(1).max(1000), clientNonce: z.string().uuid() });

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    if (!isLocalChatEnabled()) return Response.json({ error: "Configured chats use private live message delivery." }, { status: 404 });
    const { id } = await context.params;
    if (!z.string().uuid().safeParse(id).success) return Response.json({ error: "Conversation not found." }, { status: 404 });
    const parsed = schema.safeParse(await readJson(request));
    if (!parsed.success) return Response.json({ error: "Enter a message of 1 to 1,000 characters." }, { status: 400 });
    const { client } = await authenticateRequest(request);
    const { data, error } = await client.rpc("send_message", { p_conversation_id: id, p_client_nonce: parsed.data.clientNonce, p_content: parsed.data.content });
    rpcError(error);
    return Response.json({ message: data }, { status: 201, headers: { "Cache-Control": "no-store" } });
  } catch (error) { return respondError(error); }
}
