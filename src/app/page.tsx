import Link from "next/link";
import { ArrowRight, MessageCircle, ShieldCheck, UserRound, Video } from "lucide-react";
import { SiteFooter, SiteHeader } from "@/components/site-chrome";

export default function HomePage() {
  return <main className="site-shell home-shell">
    <SiteHeader homePage />

    <section className="container home-hero">
      <div className="home-hero-copy">
        <h1>Meet someone new.<br /><span>Start with hello.</span></h1>
        <p className="hero-description">Choose text or video, and meet one person at a time.</p>
        <div className="hero-actions">
          <Link className="button button-primary" href="/chat?mode=text"><MessageCircle size={17} /> Start text chat <ArrowRight size={15} /></Link>
          <Link className="button button-secondary" href="/chat?mode=video"><Video size={17} /> Start video chat</Link>
        </div>
      </div>

      <div className="hero-product-wrap">
        <div className="hero-product" aria-label="Illustration of a sample Open Chat conversation">
          <div className="product-conversation-head"><span className="product-avatar"><UserRound size={19} /></span><strong>Someone new</strong><span className="product-online" role="img" aria-label="Online" /></div>
          <div className="product-conversation">
            <div className="product-bubble stranger-bubble">Hey, what do you like talking about?</div>
            <div className="product-bubble your-bubble">Anything I can learn something new from.</div>
          </div>
          <div className="product-composer"><span>Write a message…</span><span className="product-send"><ArrowRight size={15} /></span></div>
        </div>
      </div>
    </section>

    <section className="container how-section" id="how-it-works">
      <div className="section-heading">
        <p className="section-kicker">HOW IT WORKS</p>
        <h2>Simple by design.</h2>
        <p>Both people choose the same format. Then you can talk, skip, or leave whenever you want.</p>
      </div>
      <div className="steps-grid">
        <article className="step-card"><span className="step-index">01</span><span className="step-icon"><MessageCircle size={19} /></span><h3>Choose text or video</h3><p>Start with the kind of conversation that feels right to you.</p></article>
        <article className="step-card"><span className="step-index">02</span><span className="step-icon"><UserRound size={19} /></span><h3>Meet one person</h3><p>We match you with someone searching in the same format.</p></article>
        <article className="step-card"><span className="step-index">03</span><span className="step-icon"><ArrowRight size={19} /></span><h3>Stay or move on</h3><p>Keep chatting, skip to someone new, or end the conversation.</p></article>
      </div>
    </section>

    <section className="container safety-panel" id="safety">
      <span className="safety-panel-icon"><ShieldCheck size={22} /></span>
      <div className="safety-panel-copy"><p className="section-kicker">YOUR SPACE, YOUR CALL</p><h2>Good boundaries belong in every conversation.</h2><p>Skip, end, report, or block at any time. Keep personal details private and treat the person on the other side with care.</p></div>
      <Link className="safety-panel-link" href="/guidelines">Read the community guidelines <ArrowRight size={15} /></Link>
    </section>

    <SiteFooter />
  </main>;
}
