import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { Brand } from "@/components/brand";

export const metadata: Metadata = {
  title: "A Note from the Developer | Open Chat",
  description: "Why Abdul Ahad created Open Chat and a note to its community."
};

export default function DeveloperPage() {
  return <main className="site-shell">
    <header className="container topbar"><Link href="/" aria-label="Open Chat home"><Brand /></Link><Link className="button button-primary" href="/chat">Start chatting <ArrowRight size={15} /></Link></header>
    <article className="container legal-main legal-content">
      <h1>A note from the developer</h1>
      <p className="updated">Abdul Ahad · Developer of Open Chat</p>
      <h2>Why I made this</h2>
      <p>I made Open Chat to make it easier to meet someone new through a simple conversation, without profiles or pressure to keep in touch. A short exchange with a stranger can bring a fresh perspective or make an ordinary day feel a little less ordinary.</p>
      <p>I wanted the experience to stay simple and in your control: say hello, talk for as long as it feels right, then leave or meet someone else whenever you choose. Reporting and blocking are there if a conversation crosses a boundary.</p>
      <h2>A note to you</h2>
      <p>Thanks for giving Open Chat a try. Be kind, protect your personal details, and take care of yourself and the person on the other side.</p>
      <p>— Abdul Ahad</p>
    </article>
    <footer className="container footer"><Link href="/" aria-label="Open Chat home"><Brand /></Link><span>Make room for a new hello.</span><nav className="footer-links" aria-label="Legal and developer links"><Link href="/terms">Terms</Link><Link href="/privacy">Privacy</Link><Link href="/guidelines">Community Guidelines</Link><Link href="/developer">Developer</Link></nav></footer>
  </main>;
}
