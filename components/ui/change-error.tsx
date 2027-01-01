import { CrossIcon } from "@/components/ui/icons";

/** Why a change failed, under its buttons, with a cross so it doesn't rest on colour alone. */
export function ChangeError({ error, className = "" }: { error: string | null; className?: string }) {
  if (error === null) return null;
  return (
    <p role="alert" className={`flex items-start gap-2 text-bad ${className}`}>
      <CrossIcon className="mt-0.75 shrink-0" />
      {error}
    </p>
  );
}
