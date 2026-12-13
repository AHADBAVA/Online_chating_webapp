# Open Chat

A single Next.js App Router project for one-to-one random text and optional video chat. Supabase provides anonymous guest identity, PostgreSQL matchmaking and safety metadata, and ephemeral Realtime message delivery. Vercel hosts the Next.js app.

## Run locally without Supabase

Requirements: Node.js 20.19+ or 22.13+.

```powershell
npm install
npm run dev
```

Open http://localhost:3000 and choose **Start text chat** or **Start video chat**. Open the same mode in a second independent browser profile to try matching. Text-mode users match with text-mode users; video-mode users match with video-mode users and can still use text below the video. When no Supabase variables are set, development uses an in-memory guest backend and live event stream. Message text exists in the browser tabs and is relayed while delivered; it is not retained by the app. Session and matchmaking state clear when the dev server restarts. This mode is enabled only by `npm run dev` and is not for public deployments.

## Supabase setup

Requirements: Node.js 20.19+ or 22.13+ and a Supabase project with Anonymous Sign-Ins enabled.

1. Create a Supabase project and enable **Authentication → Sign In / Providers → Anonymous Sign-Ins**.
2. Copy `.env.example` to `.env.local` and fill in the project URL and the publishable key (or legacy anon key). These are public client credentials; never add a service-role key to this app.
3. Apply all database migrations with the Supabase CLI:

   ```powershell
   npx supabase login
   npx supabase link --project-ref YOUR_PROJECT_REF
   npx supabase db push
   ```

   Alternatively, apply the files in `supabase/migrations/` in timestamp order through the SQL Editor. The migrations enable private ephemeral chat delivery and add mode-specific matchmaking. Apply migrations before deploying frontend code that sends a chat mode.
4. Install and start the app:

   ```powershell
   npm install
   npm run dev
   ```

Open http://localhost:3000. A second independent browser profile can act as another guest for manual matchmaking and chat verification.

## Configuration

| Variable | Required | Description |
| --- | --- | --- |
| `NEXT_PUBLIC_SUPABASE_URL` | Yes | Supabase project URL |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Yes | Supabase publishable key; `NEXT_PUBLIC_SUPABASE_ANON_KEY` is also accepted for older projects |
| `TURN_URLS` | Recommended for production video | Comma-separated `turn:` or `turns:` URLs for your coturn-compatible relay |
| `TURN_SHARED_SECRET` | Recommended for production video | Server-only TURN REST shared secret; never prefix it with `NEXT_PUBLIC_` |

Video is opt-in when someone chooses **Start video chat**. After a video match, both browsers automatically request camera and microphone access and start WebRTC negotiation; browser permission is still required. Signaling uses the existing private conversation channel (or the in-memory relay during local-only development); camera and microphone tracks are not recorded or stored by this app. STUN supports direct connections, but it cannot relay media when a network blocks the direct route. Configure `TURN_URLS` and `TURN_SHARED_SECRET` with a coturn-compatible relay for reliable calls on cellular, restrictive Wi-Fi, and corporate networks. This app issues one-hour temporary TURN credentials only to authenticated participants in an active conversation. Add both settings to Vercel Preview and Production to enable the relay there.

Set these variables in Vercel Project Settings for Preview and Production. Apply the migration before deploying the app.

## Deployment

1. Push this repository to GitHub.
2. Import the repository in Vercel and keep the detected Next.js build settings (`npm run build`).
3. Set the Supabase URL and publishable key in Vercel environment variables.
4. Apply database migrations with `npx supabase db push` from a trusted developer machine or CI job with Supabase CLI access.
5. Deploy. Confirm that anonymous sign-in is enabled and test two independent guest sessions in the deployed app.

The service-role key is not needed. Do not add it to a `NEXT_PUBLIC_` variable or to this project.

## Architecture and safeguards

- Match selection runs in `matchmaking_step()` under a PostgreSQL transaction advisory lock. A database constraint allows one active conversation per guest. Queue entries expire after 75 seconds without a poll.
- Text and video users enter separate matchmaking queues. Video-mode conversations still include the live text chat as a fallback.
- The single matchmaking lock favors correctness at the initial scale. Before supporting high queue volume, load-test and shard the queue/locking strategy so matching traffic does not serialize behind one lock.
- Conversation reads require participant membership. Database mutations run through narrowly scoped authenticated RPCs; tables do not grant direct client write access.
- Private Supabase Realtime Broadcast channels deliver messages to the active participants. Broadcast persistence is not authorized. Local development uses an in-memory server event stream.
- Video readiness, SDP offers/answers, and ICE candidates are transient signals on the same active-conversation channel. WebRTC sends media directly when the network permits and uses the configured TURN relay when required; no recording or chat transcript is stored.
- Message bodies are limited to 1,000 characters and the app limits normal clients to eight sends per ten seconds. Only active browser tabs hold the transcript; refresh or ending the chat clears it. Message contents are not written to PostgreSQL.
- A 20-second heartbeat detects stale participants after 90 seconds. Blocks exclude the pair from future matchmaking. Reports are stored with a reason and conversation reference.
- Message text is not end-to-end encrypted. Reports retain a selected reason and conversation reference but no transcript, so moderators cannot review message contents. This initial release has no self-service report deletion, account recovery, or moderation dashboard. Set metadata retention and moderation processes before a public launch.

## Local quality checks

```powershell
npm run typecheck
npm run lint
npm run build
```

The in-memory local mode supports two-profile matchmaking, ephemeral messaging, presence, reporting, and blocking. It does not verify Supabase Realtime authorization or database policies; those paths need a configured Supabase project and independent browser sessions.
