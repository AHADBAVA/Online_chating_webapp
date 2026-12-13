import Link from "next/link";
import { ArrowRight, ArrowUpRight, LockKeyhole, MessageCircle, ShieldCheck, Sparkles, Video } from "lucide-react";
import { Brand } from "@/components/brand";
import { OnlineUsersCounter } from "@/components/online-users";

export default function HomePage() {
  return <main className="site-shell">
    <header className="container topbar">
      <Link href="/" aria-label="Open Chat home"><Brand /></Link>
      <nav className="nav-links" aria-label="Main navigation"><a href="#how-it-works">How it works</a><a href="#safety">Your safety</a><OnlineUsersCounter /><Link className="button button-primary" href="/chat?mode=text">Start text chat <ArrowRight size={15} /></Link></nav>
    </header>
    <section className="container hero">
      <div>
        <div className="eyebrow"><span className="eyebrow-dot" /> A little more human, one chat at a time</div>
        <h1>Meet Someone<br />New. <span>Anywhere.</span></h1>
        <p className="hero-copy">Meet someone new by text or video. Choose how you want to connect, and we’ll find another person looking for the same kind of conversation.</p>
        <div className="hero-actions hero-mode-actions"><Link className="button button-primary" href="/chat?mode=text"><MessageCircle size={16} /> Start text chat</Link><Link className="button button-secondary" href="/chat?mode=video"><Video size={16} /> Start video chat</Link></div><span className="privacy-note hero-privacy"><LockKeyhole size={14} /> No profile. No pressure.</span>
      </div>
      <div className="hero-visual" aria-label="Illustration of a friendly chat">
        <div className="visual-glow" /><div className="float-note float-top"><Sparkles size={15} /> A new perspective, one hello away</div>
        <div className="chat-preview">
          <div className="preview-head"><div className="preview-person"><span className="avatar">S</span><span><span className="person-name">Someone new</span><span className="person-status"><i /> Here with you</span></span></div><span className="preview-menu"><MessageCircle size={15} /></span></div>
          <div className="preview-messages"><span className="preview-time">JUST NOW</span><div className="bubble bubble-stranger">Hey! What’s a small thing that made you smile today?</div><div className="bubble bubble-you">I found a tiny bookstore I’d never noticed before.</div><div className="bubble bubble-stranger">That sounds like a pretty good discovery.</div></div>
          <div className="preview-compose"><span>Write a message...</span><span className="preview-send"><ArrowRight size={14} /></span></div>
        </div><div className="float-note float-bottom"><ShieldCheck size={16} /> You’re always in control</div>
      </div>
    </section>
    <section className="container section" id="how-it-works">
      <div className="section-heading"><div className="eyebrow">Easy as hello</div><h2>A conversation, without the ceremony.</h2><p>No profile to perfect and no one to impress. Just a simple way to meet someone new.</p></div>
      <div className="steps">
        <article className="step-card"><span className="step-number">01 / CHOOSE</span><h3>Pick text or video</h3><p>Choose a chat style and we’ll match you with someone who chose the same one.</p></article>
        <article className="step-card"><span className="step-number">02 / SAY HELLO</span><h3>Talk one-to-one</h3><p>Send messages in either mode. In video chat, your camera connects automatically after a match and browser permission.</p></article>
        <article className="step-card"><span className="step-number">03 / YOUR CALL</span><h3>Stay or move on</h3><p>Skip to another person or end the conversation whenever you like.</p></article>
      </div>
    </section>
    <section className="container safety-band" id="safety"><div className="safety-copy"><span className="safety-icon"><ShieldCheck size={21} /></span><span><strong>Good conversations need good boundaries.</strong><span>Leave, report, or block someone at any time. Be kind and keep personal details private.</span></span></div><Link className="safety-link" href="/guidelines">Community guidelines <ArrowUpRight size={14} /></Link></section>
    <footer className="container footer"><Link href="/" aria-label="Open Chat home"><Brand /></Link><span>Make room for a new hello.</span><nav className="footer-links" aria-label="Legal and developer links"><Link href="/terms">Terms</Link><Link href="/privacy">Privacy</Link><Link href="/guidelines">Community Guidelines</Link><Link href="/developer">Developer</Link></nav></footer>
  </main>;
}
