/**
 * Members with the same name, told apart by father's name: MSO has no member numbers, so wherever a
 * member is picked or money is shown against a name, "s/o …" goes beside a name two members share.
 * A name only one member has is shown on its own.
 */
type Named = { id: string; name: string; fatherName: string | null | undefined };

const key = (name: string) => name.trim().replace(/\s+/g, " ").toLowerCase();

/** "s/o Noor Ahmed" for each member who shares their name with another, by member id. */
export function namesakeNotes(members: Named[]): Map<string, string> {
  const count = new Map<string, number>();
  for (const m of members) count.set(key(m.name), (count.get(key(m.name)) ?? 0) + 1);
  const notes = new Map<string, string>();
  for (const m of members) {
    if ((count.get(key(m.name)) ?? 0) > 1 && m.fatherName?.trim()) notes.set(m.id, `s/o ${m.fatherName.trim()}`);
  }
  return notes;
}

/** The same, for the members as the database gives them (useMembers). */
export const namesakesOf = (members: { id: string; name: string; father_name: string }[]) =>
  namesakeNotes(members.map((m) => ({ id: m.id, name: m.name, fatherName: m.father_name })));

/** "Muhammad Ali s/o Noor Ahmed", or just the name when no one else has it. */
export const fullName = (name: string, note: string | undefined) => (note ? `${name} ${note}` : name);
