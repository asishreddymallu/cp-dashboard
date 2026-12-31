import { CrossIcon } from "@/components/ui/icons";

/** A card's reason for showing nothing: what couldn't be read, with a cross so it doesn't rest on colour alone. */
export function LoadError({ error }: { error: string }) {
  return (
    <p role="alert" className="flex items-start gap-2 px-5 py-4 text-bad">
      <CrossIcon className="mt-0.75 shrink-0" />
      {error}
    </p>
  );
}
