import type { Metadata } from "next";
import { Nunito } from "next/font/google";
import "./globals.css";

const nunito = Nunito({ variable: "--font-brand", subsets: ["latin"] });

export const metadata: Metadata = {
  title: "JellyFlow",
  description: "JellyFlow is a visual thinking tool to brainstorm, sketch and organize ideas.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${nunito.variable} h-full antialiased`}>
      <body className="min-h-full flex flex-col">{children}</body>
    </html>
  );
}
