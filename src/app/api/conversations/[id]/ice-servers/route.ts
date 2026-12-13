import { createHmac, randomUUID } from "node:crypto";
import { z } from "zod";
import { authenticateRequest, respondError, rpcError } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";
const idSchema = z.string().uuid();
const defaultIceServers = [{ urls: "stun:stun.l.google.com:19302" }];

export async function GET(request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await context.params;
    if (!idSchema.safeParse(id).success) return Response.json({ error: "Conversation not found." }, { status: 404 });
    const { client } = await authenticateRequest(request);
    const { data, error } = await client.rpc("get_conversation_state", { p_conversation_id: id });
    rpcError(error);
    if (data.status !== "active") return Response.json({ error: "This conversation has ended." }, { status: 409 });

    const iceServers: Array<Record<string, string | string[]>> = [...defaultIceServers];
    const urls = (process.env.TURN_URLS ?? "").split(",").map((url) => url.trim()).filter(Boolean);
    const sharedSecret = process.env.TURN_SHARED_SECRET;
    const hasTurn = urls.length > 0 && Boolean(sharedSecret);

    if (hasTurn && sharedSecret) {
      const validUrls = urls.filter((url) => /^(turn|turns):/i.test(url));
      if (validUrls.length) {
        const expiresAt = Math.floor(Date.now() / 1000) + 60 * 60;
        const username = `${expiresAt}:${randomUUID()}`;
        const credential = createHmac("sha1", sharedSecret).update(username).digest("base64");
        iceServers.push({ urls: validUrls, username, credential });
      }
    }

    return Response.json({ iceServers, turnAvailable: iceServers.length > defaultIceServers.length }, {
      headers: { "Cache-Control": "private, no-store" }
    });
  } catch (error) {
    return respondError(error);
  }
}
