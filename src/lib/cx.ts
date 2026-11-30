/** Łączy klasy CSS, pomijając wartości fałszywe. */
export function cx(...classes: (string | false | null | undefined)[]): string {
  return classes.filter(Boolean).join(' ');
}
