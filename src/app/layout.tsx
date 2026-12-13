import type { Metadata } from "next";
import { Caveat, Nunito } from "next/font/google";
import { THEME_SCRIPT } from "@/lib/theme";
import { ThemeSync } from "./ThemeToggle";
import "./globals.css";

const nunito = Nunito({ variable: "--font-brand", subsets: ["latin"] });
// Handwriting option for canvas text (sticky notes, annotations).
const caveat = Caveat({ variable: "--font-hand", subsets: ["latin"] });

export const metadata: Metadata = {
  title: "JellyFlow",
  description: "JellyFlow is a visual thinking tool to brainstorm, sketch and organize ideas.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    // The inline script swaps data-theme before React hydrates; suppressHydrationWarning lets the DOM win.
    <html lang="en" data-theme="light" suppressHydrationWarning className={`${nunito.variable} ${caveat.variable} h-full antialiased`}>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />
      </head>
      <body className="min-h-full flex flex-col">
        <ThemeSync />
        {children}
      </body>
    </html>
  );
}
