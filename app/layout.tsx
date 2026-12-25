import type { Metadata } from "next";
import { IBM_Plex_Sans, JetBrains_Mono } from "next/font/google";
import "./globals.css";

// Both are variable fonts, so one file each covers every weight. The CSS
// variables feed --font-sans and --font-mono in app/globals.css.
const plexSans = IBM_Plex_Sans({ subsets: ["latin"], variable: "--font-plex-sans" });
const jetBrainsMono = JetBrains_Mono({ subsets: ["latin"], variable: "--font-jetbrains-mono" });

export const metadata: Metadata = {
  title: { default: "CP Dashboard", template: "%s · CP Dashboard" },
  description: "Personal competitive programming dashboard.",
  // Single-user tool: keep it out of search engines.
  robots: { index: false, follow: false },
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${plexSans.variable} ${jetBrainsMono.variable}`}>
      <body className="min-h-svh bg-bg font-sans text-sm text-text antialiased">{children}</body>
    </html>
  );
}
