import type { Metadata } from "next";
import { SiteFooter, SiteHeader } from "@/components/site-chrome";

export const metadata: Metadata = {
  title: "A Note from the Developer | Open Chat",
  description: "Why Abdul Ahad created Open Chat and a note to its community."
};

export default function DeveloperPage() {
  return <main className="site-shell document-shell">
    <SiteHeader />
    <div className="container document-layout">
      <header className="document-intro"><p className="document-kicker">A NOTE FROM THE DEVELOPER</p><h1>Why I made Open Chat.</h1><p className="document-byline">Abdul Ahad<br />Developer of Open Chat</p></header>
      <article className="legal-content developer-note">
        <section><h2>A simpler way to meet</h2><p>I made Open Chat to make it easier to meet someone new through a simple conversation, without profiles or pressure to keep in touch. A short exchange with a stranger can bring a fresh perspective or make an ordinary day feel a little less ordinary.</p><p>I wanted the experience to stay simple and in your control: say hello, talk for as long as it feels right, then leave or meet someone else whenever you choose. Reporting and blocking are there if a conversation crosses a boundary.</p></section>
        <section><h2>A note to you</h2><p>Thanks for giving Open Chat a try. Be kind, protect your personal details, and take care of yourself and the person on the other side.</p><p className="developer-signature">Abdul Ahad</p></section>
      </article>
    </div>
    <SiteFooter />
  </main>;
}
