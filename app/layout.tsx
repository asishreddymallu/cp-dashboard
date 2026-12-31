import type { Metadata } from "next";
import { IBM_Plex_Sans } from "next/font/google";
import localFont from "next/font/local";
import "./globals.css";

// Both are variable fonts, so one file each covers every weight. The CSS
// variables feed --font-sans and --font-mono in app/globals.css.
const plexSans = IBM_Plex_Sans({ subsets: ["latin"], variable: "--font-plex-sans" });

// JetBrains Mono is self-hosted because Google's copy drops the 'zero'
// (slashed zero) feature. The file is the official 2.304 release's variable
// TTF, losslessly converted to WOFF2; its licence is app/fonts/jetbrains-mono-OFL.txt.
const jetBrainsMono = localFont({
  src: "./fonts/jetbrains-mono-variable.woff2",
  weight: "100 800",
  variable: "--font-jetbrains-mono",
});

export const metadata: Metadata = {
  title: { default: "Kernel", template: "%s · Kernel" },
  description: "A personal system. Its first module is competitive programming practice.",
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
