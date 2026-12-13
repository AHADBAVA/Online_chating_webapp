import { MessageCircle } from "lucide-react";

export function Brand({ compact = false }: { compact?: boolean }) {
  return <span className="brand"><span className="brand-mark"><MessageCircle size={18} strokeWidth={2.3} /></span>{!compact && <span>open chat</span>}</span>;
}
