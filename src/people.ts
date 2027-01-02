// The two human accounts the demo can sign in as, with the names the audit
// trail shows for them. The names are synthetic: they are not the operator's
// name and not anyone real. The account id stays the record of who acted; the
// name only makes the row readable.
export const PEOPLE: Record<string, { name: string }> = {
  pharm01: { name: 'Dina Farouk' },
  clerk01: { name: 'Tarek Nabil' },
};

export function personName(userId: string): string | null {
  const person = PEOPLE[userId];
  return person ? person.name : null;
}
