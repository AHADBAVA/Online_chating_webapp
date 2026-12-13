import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Open Chat — Meet Someone New. Anywhere.",
  description: "A simple place to have a private, one-to-one conversation with someone new.",
  applicationName: "Open Chat"
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="en"><body>{children}</body></html>;
}
