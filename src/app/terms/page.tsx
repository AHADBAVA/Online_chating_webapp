import Link from "next/link";
import { SiteFooter, SiteHeader } from "@/components/site-chrome";

export default function TermsPage() {
  return <main className="site-shell document-shell">
    <SiteHeader />
    <div className="container document-layout">
      <header className="document-intro"><p className="document-kicker">TERMS OF USE</p><h1>A straightforward guide to using Open Chat.</h1><p className="document-byline">The basics for using the service respectfully and safely.</p></header>
      <article className="legal-content">
        <section><h2>Use the service respectfully</h2><p>Open Chat connects guests for private, one-to-one text and video conversations. Use the service only if you are legally able to agree to these terms and local law permits your use. Do not harass, threaten, exploit, impersonate, or send illegal, hateful, or unwanted sexual content. Do not use chats to scam people or share another person’s private information.</p></section>
        <section><h2>Your choices and responsibility</h2><p>You can leave a conversation, move to another person, report a conversation, or block the other participant. You are responsible for what you choose to share. Avoid sending your name, address, phone number, passwords, financial details, or other identifying information.</p></section>
        <section><h2>Service limits</h2><p>Matching depends on other people being available and may not be immediate. Open Chat may limit or suspend access to protect people and the service. The service is provided as available; chats are not monitored live and no response or match is guaranteed.</p></section>
        <section><h2>Chat messages and safety</h2><p>Chat text is kept in active browser tabs and relayed live to the other participant. Open Chat does not save message bodies in its database. Messages disappear when the chat ends, you leave, or refresh the page. Reports retain the selected reason and conversation reference only, so a moderator cannot review a saved transcript. See the <Link href="/privacy">Privacy page</Link> for current data handling details.</p></section>
        <section><h2>Changes and contact</h2><p>These terms may change as the service develops. If you have a safety concern, use the in-chat report action. There is no separate support contact configured in this release.</p></section>
      </article>
    </div>
    <SiteFooter />
  </main>;
}
