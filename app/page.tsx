import { redirect } from "next/navigation";
import { HOME_PATH } from "@/lib/auth/access";

// "/" only redirects, so it has no UI for the dev-time instant-navigation
// check to render. Without this, dev logs "Route "/": Could not validate
// `instant`" (NEXT_REDIRECT) whenever the owner opens "/".
export const instant = false;

export default function RootPage(): never {
  redirect(HOME_PATH);
}
