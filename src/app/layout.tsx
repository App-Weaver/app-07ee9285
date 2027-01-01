import { Analytics } from "@vercel/analytics/next";
import type { Metadata, Viewport } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import { UpdateNotice } from "@/components/update-notice";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "House Rules Poker",
  description:
    "Dealer's-choice No-Limit poker with 12 launch variants, 7 difficulty-tuned CPUs, daily seeded challenges, and private human-only invite rooms.",
};

export const viewport: Viewport = {
  themeColor: "#0B3B2C",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="en"
      className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}
    >
      <body className="flex min-h-full flex-col bg-[#06241B] text-slate-100">
        {children}
        <UpdateNotice />
        <Analytics />
      </body>
    </html>
  );
}
