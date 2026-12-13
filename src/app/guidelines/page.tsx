import Link from "next/link";
import { Brand } from "@/components/brand";

export default function GuidelinesPage() {
  return <main className="site-shell"><header className="container topbar"><Link href="/"><Brand /></Link><Link className="button button-secondary" href="/">Back to Open Chat</Link></header><article className="container legal-main legal-content">
    <h1>Community guidelines</h1><p className="updated">A few simple ways to make a stranger’s day better.</p>
    <h2>Be a person you’d want to meet</h2><ul><li>Speak with respect, even when you disagree.</li><li>Do not harass, threaten, demean, or pressure someone.</li><li>Do not send unwanted sexual content or ask for sexual images.</li><li>Do not scam, impersonate, or expose someone else’s personal information.</li></ul>
    <h2>Protect your privacy</h2><p>Conversations are not end-to-end encrypted and are stored by the service. Keep your address, contact details, account credentials, financial information, and workplace or school identifiers to yourself.</p>
    <h2>Use your controls</h2><p>Choose Next or End to leave. Use Report to flag harmful behavior and Block to prevent a future match with the same guest identity. Reporting and blocking end the current conversation.</p>
    <h2>Need help right now?</h2><p>Open Chat is not an emergency service and chats are not watched live. If someone is in immediate danger, contact local emergency services. For harmful chat behavior, use the in-chat report action.</p>
  </article><footer className="container footer"><Link href="/"><Brand /></Link><nav className="footer-links"><Link href="/terms">Terms</Link><Link href="/privacy">Privacy</Link><Link href="/guidelines">Community Guidelines</Link><Link href="/developer">Developer</Link></nav></footer></main>;
}
