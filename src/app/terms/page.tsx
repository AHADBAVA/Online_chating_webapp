import Link from "next/link";
import { Brand } from "@/components/brand";

export default function TermsPage() {
  return <main className="site-shell"><header className="container topbar"><Link href="/"><Brand /></Link><Link className="button button-secondary" href="/">Back to Open Chat</Link></header><article className="container legal-main legal-content">
    <h1>Terms of use</h1><p className="updated">A straightforward guide to using Open Chat.</p>
    <h2>Use the service respectfully</h2><p>Open Chat connects guests for private, one-to-one text conversations. Use the service only if you are legally able to agree to these terms and local law permits your use. Do not harass, threaten, exploit, impersonate, or send illegal, hateful, or unwanted sexual content. Do not use chats to scam people or share another person’s private information.</p>
    <h2>Your choices and responsibility</h2><p>You can leave a conversation, move to another person, report a conversation, or block the other participant. You are responsible for what you choose to share. Avoid sending your name, address, phone number, passwords, financial details, or other identifying information.</p>
    <h2>Service limits</h2><p>Matching depends on other people being available and may not be immediate. Open Chat may limit or suspend access to protect people and the service. The service is provided as available; chats are not monitored live and no response or match is guaranteed.</p>
    <h2>Chat messages and safety</h2><p>Chat text is kept in active browser tabs and relayed live to the other participant. Open Chat does not save message bodies in its database. Messages disappear when the chat ends, you leave, or refresh the page. Reports retain the selected reason and conversation reference only, so a moderator cannot review a saved transcript. See the <Link href="/privacy">Privacy page</Link> for current data handling details.</p>
    <h2>Changes and contact</h2><p>These terms may change as the service develops. If you have a safety concern, use the in-chat report action. There is no separate support contact configured in this release.</p>
  </article><footer className="container footer"><Link href="/"><Brand /></Link><nav className="footer-links"><Link href="/terms">Terms</Link><Link href="/privacy">Privacy</Link><Link href="/guidelines">Community Guidelines</Link><Link href="/developer">Developer</Link></nav></footer></main>;
}
