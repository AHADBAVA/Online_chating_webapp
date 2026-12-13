import { createClient, type SupabaseClient, type User } from "@supabase/supabase-js";
import { createLocalSupabaseClient, isLocalChatEnabled, localUserForToken } from "@/lib/local-chat-store";

export class ApiError extends Error {
  constructor(message: string, public readonly status = 400) { super(message); }
}

function getConfig() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !key) throw new ApiError("Chat service is not configured yet.", 503);
  return { url, key };
}

export async function authenticateRequest(request: Request): Promise<{ client: SupabaseClient; user: User }> {
  const token = request.headers.get("authorization")?.match(/^Bearer\s+(.+)$/i)?.[1];
  if (!token) throw new ApiError("A valid guest session is required.", 401);
  if (isLocalChatEnabled()) {
    const userId = localUserForToken(token);
    if (!userId) throw new ApiError("Your local guest session expired. Refresh the page to reconnect.", 401);
    return { client: createLocalSupabaseClient(userId), user: { id: userId } as User };
  }
  const { url, key } = getConfig();
  const client = createClient(url, key, {
    auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false },
    global: { headers: { Authorization: `Bearer ${token}` } }
  });
  const { data, error } = await client.auth.getUser(token);
  if (error || !data.user) throw new ApiError("Your guest session expired. Refresh the page to reconnect.", 401);
  return { client, user: data.user };
}

export async function readJson(request: Request): Promise<unknown> {
  const length = Number(request.headers.get("content-length") || 0);
  if (length > 16_000) throw new ApiError("Request is too large.", 413);
  if (!request.body) throw new ApiError("Request body must be valid JSON.", 400);
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > 16_000) { await reader.cancel(); throw new ApiError("Request is too large.", 413); }
      chunks.push(value);
    }
    const body = new Uint8Array(total);
    let offset = 0;
    for (const chunk of chunks) { body.set(chunk, offset); offset += chunk.byteLength; }
    return JSON.parse(new TextDecoder().decode(body)) as unknown;
  } catch (error) {
    if (error instanceof ApiError) throw error;
    throw new ApiError("Request body must be valid JSON.", 400);
  }
}

export function respondError(error: unknown) {
  if (error instanceof ApiError) return Response.json({ error: error.message }, { status: error.status });
  const message = error instanceof Error ? error.message : "Unexpected server error.";
  if (message.includes("PARTNER_OFFLINE")) return Response.json({ error: "The other person is reconnecting. Your message was not sent." }, { status: 409 });
  if (message.includes("RATE_LIMITED")) return Response.json({ error: "You’re sending requests too quickly. Wait a moment and try again." }, { status: 429 });
  if (message.includes("NOT_FOUND") || message.includes("NOT_A_PARTICIPANT")) return Response.json({ error: "That conversation is unavailable." }, { status: 404 });
  if (message.includes("CONVERSATION_ENDED")) return Response.json({ error: "This conversation has already ended." }, { status: 409 });
  if (message.includes("MESSAGE_TOO_LONG") || message.includes("MESSAGE_EMPTY") || message.includes("INVALID_ACTION")) return Response.json({ error: "The request was not accepted. Check the details and try again." }, { status: 400 });
  console.error("API request failed:", message);
  return Response.json({ error: "The chat service could not complete that request." }, { status: 500 });
}

export function rpcError(error: { message: string; code?: string } | null): void {
  if (!error) return;
  const message = error.message || "Database request failed.";
  if (/NOT_FOUND|NOT_A_PARTICIPANT/.test(message)) throw new ApiError("That conversation is unavailable.", 404);
  if (/CONVERSATION_ENDED/.test(message)) throw new ApiError("This conversation has already ended.", 409);
  if (/RATE_LIMITED/.test(message)) throw new ApiError("Please wait a moment before trying again.", 429);
  if (/MESSAGE_TOO_LONG|MESSAGE_EMPTY|INVALID_ACTION|DUPLICATE_REPORT/.test(message)) throw new ApiError("The request was not accepted. Check the details and try again.", 400);
  throw new Error(`Database operation failed (${error.code || "unknown"}).`);
}
