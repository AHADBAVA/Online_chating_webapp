import { SiteFooter, SiteHeader } from "@/components/site-chrome";

export default function GuidelinesPage() {
  return <main className="site-shell document-shell">
    <SiteHeader />
    <div className="container document-layout">
      <header className="document-intro"><p className="document-kicker">COMMUNITY GUIDELINES</p><h1>Make this a good place to meet.</h1><p className="document-byline">A few simple ways to make a stranger’s day better.</p></header>
      <article className="legal-content">
        <section><h2>Be a person you’d want to meet</h2><ul><li>Speak with respect, even when you disagree.</li><li>Do not harass, threaten, demean, or pressure someone.</li><li>Do not send unwanted sexual content or ask for sexual images.</li><li>Do not scam, impersonate, or expose someone else’s personal information.</li></ul></section>
        <section><h2>Protect your privacy</h2><p>Chat messages are relayed live and are not saved in the app’s database. They are not end-to-end encrypted, so share carefully. Keep your address, contact details, account credentials, financial information, and workplace or school identifiers to yourself.</p></section>
        <section><h2>Use your controls</h2><p>Choose Skip or End to leave. Use Report to flag harmful behavior and Block to prevent a future match with the same guest identity. Reporting and blocking end the current conversation.</p></section>
        <section><h2>Need help right now?</h2><p>Open Chat is not an emergency service and chats are not watched live. If someone is in immediate danger, contact local emergency services. For harmful chat behavior, use the in-chat report action.</p></section>
      </article>
    </div>
    <SiteFooter />
  </main>;
}
