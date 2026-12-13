import { SiteFooter, SiteHeader } from "@/components/site-chrome";

export default function PrivacyPage() {
  return <main className="site-shell document-shell">
    <SiteHeader />
    <div className="container document-layout">
      <header className="document-intro"><p className="document-kicker">PRIVACY</p><h1>What stays in the conversation.</h1><p className="document-byline">A clear view of the information used to provide chat and safety features.</p></header>
      <article className="legal-content">
        <section><h2>Guest sessions</h2><p>In configured deployments, starting a chat creates an anonymous Supabase Auth session. Local development uses an in-memory guest session. The app does not ask for a name, email address, or phone number. A session identifier is used internally for matchmaking and is not shown to the person you meet.</p></section>
        <section><h2>Messages and reports</h2><p>Chat text is held in each open browser tab while a conversation is active and relayed live to the matched person. Open Chat does not save message bodies in its database. Messages clear when you end or leave the chat, or refresh the page. Reports retain the selected reason and conversation and guest identifiers, not a message transcript. Blocking retains the identifiers needed to prevent another match.</p></section>
        <section><h2>Realtime and service providers</h2><p>Configured deployments use Supabase for anonymous authentication, matchmaking metadata, transient realtime message delivery, and a short-lived aggregate count of connected browser sessions. Presence data used for the count is not written to the app database. Local development uses an in-memory relay. The configured hosting provider processes requests needed to operate the app. Message text is transmitted through the active relay while delivered but is not intentionally written to the app database. Review provider privacy terms before launch.</p></section>
        <section><h2>Security and limits</h2><p>Database access is restricted by authentication and row-level security. Chat text is not end-to-end encrypted and is visible to the matched person and processed by the relay while being delivered. Do not share identifying or sensitive details.</p></section>
        <section><h2>Retention</h2><p>Open Chat clears the in-tab chat transcript when you end or leave the chat, close the tab, or refresh the page. Message bodies are not saved in the app database. Guest session, conversation, block, and report metadata remain subject to retention rules of the configured providers. Closing a browser stops its live connection; a stale conversation is marked ended after its participant heartbeat expires.</p></section>
      </article>
    </div>
    <SiteFooter />
  </main>;
}
