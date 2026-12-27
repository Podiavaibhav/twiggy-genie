import type { Metadata, Viewport } from "next";
import { Gelasio, Inter } from "next/font/google";
import "./globals.css";
import { Providers } from "./providers";

const editorial = Gelasio({
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
  style: ["normal", "italic"],
  variable: "--font-editorial",
  display: "swap",
  fallback: ["Georgia", "serif"],
});

const ui = Inter({
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
  variable: "--font-ui",
  display: "swap",
  fallback: ["Arial", "sans-serif"],
});

export const metadata: Metadata = {
  title: {
    default: "Twiggy Genie — Cravings, understood.",
    template: "%s · Twiggy Genie",
  },
  description:
    "Tell Genie what you crave. A dietary-safe, budget-aware food ordering concierge for India's best kitchens. You confirm every order.",
};

export const viewport: Viewport = {
  themeColor: "#0c0b0b",
  colorScheme: "dark",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${editorial.variable} ${ui.variable}`}>
      <body className="min-h-screen bg-bg font-ui text-cream antialiased">
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
