import type { Metadata } from "next";
import { Suspense } from "react";
import { LogoMark } from "@/components/logo-mark";
import { CrossIcon } from "@/components/ui/icons";
import { signInWithGitHub } from "./actions";

export const metadata: Metadata = { title: "Sign in" };

const ERROR_MESSAGES = new Map<string, string>([
  [
    "not_allowed",
    "That GitHub account isn't allowed here. Setting up? Copy your user ID from " +
      "Supabase → Authentication → Users into OWNER_USER_ID, then restart or redeploy.",
  ],
  ["auth", "GitHub sign-in didn't complete. Try again."],
]);

export default function LoginPage({ searchParams }: PageProps<"/login">) {
  return (
    <main className="flex min-h-svh items-center justify-center px-5 py-10">
      <div className="flex w-full max-w-sm flex-col gap-6 rounded-card border border-border p-8">
        <div className="flex flex-col gap-4">
          <LogoMark />
          <div className="flex flex-col gap-1">
            <h1 className="text-xl font-semibold">CP Dashboard</h1>
            <p className="text-pretty text-text-muted">
              Private dashboard. Only its owner can sign in.
            </p>
          </div>
        </div>
        <form action={signInWithGitHub}>
          <button
            type="submit"
            className="h-11 w-full rounded-button bg-accent px-5 font-semibold whitespace-nowrap text-accent-ink"
          >
            Sign in with GitHub
          </button>
        </form>
        <Suspense fallback={null}>
          <LoginError searchParams={searchParams} />
        </Suspense>
      </div>
    </main>
  );
}

async function LoginError({ searchParams }: Pick<PageProps<"/login">, "searchParams">) {
  const { error } = await searchParams;
  if (typeof error !== "string") return null;

  return (
    <p role="alert" className="flex gap-2 text-bad">
      <CrossIcon className="mt-0.75 shrink-0" />
      <span className="text-pretty">
        {ERROR_MESSAGES.get(error) ?? "Something went wrong. Try again."}
      </span>
    </p>
  );
}
