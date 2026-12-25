import type { Metadata } from "next";
import { Suspense } from "react";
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
    <main className="flex min-h-dvh items-center justify-center px-6">
      <div className="w-full max-w-sm space-y-6">
        <h1 className="text-xl font-semibold">CP Dashboard</h1>
        <form action={signInWithGitHub}>
          <button
            type="submit"
            className="w-full rounded-md border border-neutral-700 bg-neutral-900 px-4 py-2 text-sm font-medium transition-transform duration-150 ease-out hover:bg-neutral-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-neutral-300 active:scale-[0.97] motion-reduce:transition-none"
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
    <p role="alert" className="text-sm text-red-300">
      {ERROR_MESSAGES.get(error) ?? "Something went wrong. Try again."}
    </p>
  );
}
