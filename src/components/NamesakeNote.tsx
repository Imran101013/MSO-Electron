/** "s/o Noor Ahmed" after a name that two members share (lib/namesakes.ts); nothing for any other. */
export default function NamesakeNote({ note }: { note: string | undefined }) {
  if (!note) return null;
  return <span className="text-body-sm font-normal text-muted-foreground"> {note}</span>;
}
