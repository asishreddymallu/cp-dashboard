interface PagePlaceholderProps {
  title: string;
  /** What will live here and the spec milestone that builds it. */
  comingIn: string;
}

export function PagePlaceholder({ title, comingIn }: PagePlaceholderProps) {
  return (
    <section className="space-y-2">
      <h1 className="text-lg font-semibold">{title}</h1>
      <p className="text-sm text-neutral-400">{comingIn}</p>
    </section>
  );
}
