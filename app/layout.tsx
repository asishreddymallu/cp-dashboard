import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: { default: "CP Dashboard", template: "%s · CP Dashboard" },
  description: "Personal competitive programming dashboard.",
  // Single-user tool: keep it out of search engines.
  robots: { index: false, follow: false },
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en">
      <body className="min-h-dvh bg-neutral-950 text-neutral-100 antialiased">{children}</body>
    </html>
  );
}
