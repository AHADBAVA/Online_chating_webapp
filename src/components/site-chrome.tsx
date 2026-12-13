import Link from "next/link";
import { Brand } from "@/components/brand";
import { OnlineUsersCounter } from "@/components/online-users";

export function SiteHeader({ homePage = false }: { homePage?: boolean }) {
  const howItWorksHref = homePage ? "#how-it-works" : "/#how-it-works";
  const safetyHref = homePage ? "#safety" : "/#safety";

  return <header className="site-header">
    <div className="container site-header-inner">
      <Link className="site-logo" href="/" aria-label="Open Chat home"><Brand /></Link>
      <nav className="site-nav" aria-label="Main navigation">
        <Link className="site-nav-link site-nav-how" href={howItWorksHref}>How it works</Link>
        <Link className="site-nav-link" href={safetyHref}>Safety</Link>
        <OnlineUsersCounter />
      </nav>
    </div>
  </header>;
}

export function SiteFooter() {
  return <footer className="site-footer">
    <div className="container site-footer-main">
      <div className="site-footer-brand"><Link href="/" aria-label="Open Chat home"><Brand /></Link><p>A simple way to meet someone new.</p></div>
      <nav className="site-footer-links" aria-label="About and policies">
        <Link href="/guidelines">Community guidelines</Link>
        <Link href="/developer">Developer note</Link>
        <Link href="/privacy">Privacy</Link>
        <Link href="/terms">Terms</Link>
      </nav>
    </div>
    <div className="container site-footer-bottom"><span>Open Chat</span><span>Conversations are yours to end.</span></div>
  </footer>;
}
