// app/layout.tsx
import type { Metadata } from "next";
import { Big_Shoulders, Hanken_Grotesk, JetBrains_Mono } from "next/font/google";
import "./globals.css";

// UI text: a clean, slightly technical grotesk with tabular figures.
const fontSans = Hanken_Grotesk({
  subsets: ["latin"],
  variable: "--font-sans",
  display: "swap",
});

// IDs, keys, IPs, HWIDs, code: unambiguous 0/O and 1/l/I.
const fontMono = JetBrains_Mono({
  subsets: ["latin"],
  variable: "--font-mono",
  display: "swap",
});

// Marketing display face only (homepage headings): condensed, industrial, like signage on
// reactor shielding. Never used for body text or UI.
const fontDisplay = Big_Shoulders({
  subsets: ["latin"],
  variable: "--font-display",
  display: "swap",
  axes: ["opsz"],
});

export const metadata: Metadata = {
  title: "AtomProtect | Roblox script protection and license keys",
  description:
    "Get a license key for AtomProtect scripts. Every script runs inside its own virtual machine, keys lock to one device, and code is only sent after the key checks out.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className={`dark scroll-smooth ${fontSans.variable} ${fontMono.variable} ${fontDisplay.variable}`}>
      <body className="min-h-screen bg-canvas font-sans text-fg antialiased selection:bg-accent/30 selection:text-fg">
        {children}
      </body>
    </html>
  );
}
