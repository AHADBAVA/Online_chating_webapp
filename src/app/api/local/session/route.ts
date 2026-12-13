import { createLocalGuestSession, isLocalChatEnabled, localUserForToken } from "@/lib/local-chat-store";

export async function POST(request: Request) {
  if (!isLocalChatEnabled()) return Response.json({ error: "Local guest sessions are available only in development." }, { status: 404 });

  const token = request.headers.get("authorization")?.match(/^Bearer\s+(.+)$/i)?.[1];
  const existingUserId = localUserForToken(token);
  if (token && existingUserId) {
    return Response.json({ access_token: token, user_id: existingUserId }, { headers: { "Cache-Control": "no-store" } });
  }

  return Response.json(createLocalGuestSession(), { headers: { "Cache-Control": "no-store" } });
}
