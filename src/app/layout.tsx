import type { Metadata, Viewport } from "next";
import { Inter } from "next/font/google";
import { PublicFrame } from "@/components/public-frame";
import { Shell } from "@/components/shell";
import { currentUser } from "@/lib/auth";
import { alertCount, syncAlerts } from "@/lib/store";
import "./globals.css";
import "./theme.css";

const inter = Inter({ subsets: ["latin"], variable: "--font-inter" });

export const metadata: Metadata = {
  title: { default: "AgentLedger", template: "%s · AgentLedger" },
  description: "See, predict, and cut LLM token spend across AI agent systems.",
  applicationName: "AgentLedger",
  icons: {
    icon: [
      { url: "/favicon.ico" },
      { url: "/icon-192.png", sizes: "192x192", type: "image/png" },
      { url: "/icon-512.png", sizes: "512x512", type: "image/png" },
    ],
    apple: "/apple-touch-icon.png",
  },
};

export const viewport: Viewport = {
  themeColor: "#1E5BD8",
  width: "device-width",
  initialScale: 1,
};

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const user = await currentUser();
  if (!user) {
    // Signed out: only public pages get this far (the proxy redirects the rest to /signin).
    return (
      <html lang="en" className={`${inter.variable} h-full`}>
        <body className="min-h-full">
          <PublicFrame>{children}</PublicFrame>
        </body>
      </html>
    );
  }
  await syncAlerts();
  const alerts = await alertCount();
  return (
    <html lang="en" className={`${inter.variable} h-full`}>
      <body className="min-h-full">
        <Shell alerts={alerts} user={{ email: user.email, local: user.local }}>{children}</Shell>
      </body>
    </html>
  );
}
