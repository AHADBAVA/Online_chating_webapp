import { z } from "zod";
import { authenticateRequest, readJson, respondError, rpcError } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";
const schema = z.discriminatedUnion("action", [z.object({ action: z.literal("block") }),
  z.object({ action: z.literal("report"), reason: z.enum(["harassment", "sexual-content", "spam", "threats", "other"]) })]);

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await context.params;
    if (!z.string().uuid().safeParse(id).success) return Response.json({ error: "Conversation not found." }, { status: 404 });
    const parsed = schema.safeParse(await readJson(request));
    if (!parsed.success) return Response.json({ error: "Choose a valid safety action." }, { status: 400 });
    const { client } = await authenticateRequest(request);
    const { data, error } = await client.rpc("report_or_block", { p_conversation_id: id, p_action: parsed.data.action,
      p_reason: parsed.data.action === "report" ? parsed.data.reason : null });
    rpcError(error);
    return Response.json({ completed: true, action: data.action }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) { return respondError(error); }
}
