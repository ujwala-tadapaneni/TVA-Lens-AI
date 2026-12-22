import type { Metadata } from "next";
import { Inter, JetBrains_Mono } from "next/font/google";
import { GlobalShell } from "@/components/layout/GlobalShell";
import "./globals.css";

const inter = Inter({
  variable: "--font-inter",
  subsets: ["latin"],
});

const jetbrainsMono = JetBrains_Mono({
  variable: "--font-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "TerraLens AI | Satellite Intelligence & Land Transformation Platform",
  description:
    "AI-powered Earth observation platform for multi-temporal satellite change detection, spectral analytics, and environmental decision intelligence.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="en"
      className={`dark ${inter.variable} ${jetbrainsMono.variable} h-full antialiased`}
    >
      <body className="min-h-full flex flex-col bg-[#060B14] text-slate-50">
        <GlobalShell>{children}</GlobalShell>
      </body>
    </html>
  );
}
