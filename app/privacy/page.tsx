import type { Metadata } from "next";
import type { ReactNode } from "react";
import { LogoMark } from "@/components/logo-mark";

export const metadata: Metadata = {
  title: "Privacy",
  description: "How Kernel, a personal app with one user, handles that user's data and Google data.",
};

/**
 * Kernel's privacy page: public, as Google's consent screen links to it for
 * the Planner's Google trial (lib/auth/access.ts PUBLIC_PATHS). Plain words,
 * and only what's true of the code.
 */
export default function PrivacyPage() {
  return (
    <main className="mx-auto flex min-h-svh w-full max-w-2xl flex-col gap-8 px-5 py-12">
      <div className="flex flex-col gap-4">
        <LogoMark />
        <div className="flex flex-col gap-1">
          <h1 className="text-3xl font-semibold tracking-[-0.01em]">Privacy</h1>
          <p className="text-text-muted">Kernel · 1 January 2027</p>
        </div>
      </div>

      <Section title="Who it's for">
        Kernel is a personal app with one user, its owner. Nobody else can sign in, and it has no other users&apos;
        data.
      </Section>

      <Section title="What it keeps">
        The owner&apos;s own records: practice history, courses, deadlines and to-dos. They live in a private
        database that only the owner and Kernel&apos;s server can read.
      </Section>

      <Section title="Google">
        When the owner connects a Google account, Kernel asks Google only for what each step needs: the
        account&apos;s email address; one calendar called Kernel, which it makes and manages; when the owner is
        busy, never what; and the owner&apos;s Google Classroom classes and coursework. It uses this only to show
        the owner their own plans. Google&apos;s refresh token is kept on Kernel&apos;s server, encrypted; access
        tokens aren&apos;t kept. Nothing from Google is sold, shared, shown to anyone else, or used for ads or to
        train AI models, and Kernel&apos;s use of it follows the Google API Services User Data Policy, including
        its Limited Use requirements.
      </Section>

      <Section title="Removing access">
        Disconnecting in Kernel&apos;s Planner settings revokes its access at Google and deletes the stored token.
        Access can also be removed at any time at myaccount.google.com/connections.
      </Section>
    </main>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-2">
      <h2 className="text-base font-semibold">{title}</h2>
      <p className="text-pretty text-text-soft">{children}</p>
    </section>
  );
}
