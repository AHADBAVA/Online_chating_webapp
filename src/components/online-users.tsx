"use client";

import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { Users } from "lucide-react";
import { createClient } from "@supabase/supabase-js";

const OnlineUsersContext = createContext<number | null>(null);

export function OnlineUsersProvider({ children }: { children: ReactNode }) {
  const [onlineUsers, setOnlineUsers] = useState<number | null>(null);

  useEffect(() => {
    const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    if (!url || !key) return;

    let active = true;
    const supabase = createClient(url, key, {
      auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false }
    });
    const channel = supabase.channel("open-chat:online-users", {
      config: { presence: { key: crypto.randomUUID() } }
    });

    const syncCount = () => {
      if (active) setOnlineUsers(Object.keys(channel.presenceState()).length);
    };

    channel.on("presence", { event: "sync" }, syncCount).subscribe(async (status) => {
      if (!active) return;
      if (status === "SUBSCRIBED") {
        try {
          const result = await channel.track({ online: true });
          if (active && result !== "ok") setOnlineUsers(null);
        } catch {
          if (active) setOnlineUsers(null);
        }
      } else if (status === "CHANNEL_ERROR" || status === "TIMED_OUT" || status === "CLOSED") {
        setOnlineUsers(null);
      }
    });

    return () => {
      active = false;
      void supabase.removeChannel(channel);
    };
  }, []);

  return <OnlineUsersContext.Provider value={onlineUsers}>{children}</OnlineUsersContext.Provider>;
}

export function OnlineUsersCounter() {
  const count = useContext(OnlineUsersContext);
  const label = count === null ? "Connecting to live count" : `${count} online`;

  return <span className="online-users-counter" role="status" aria-label={label} title="Visitors currently connected to Open Chat">
    <i className={`online-users-dot${count === null ? " pending" : ""}`} aria-hidden="true" />
    <Users size={14} aria-hidden="true" />
    <span>{count === null ? "Live" : `${count} online`}</span>
  </span>;
}
