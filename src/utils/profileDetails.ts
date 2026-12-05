export function parseDateOfBirth(value: string): Date | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return null;

  const [, year, month, day] = match.map(Number);
  const date = new Date(year, month - 1, day);
  return date.getFullYear() === year &&
    date.getMonth() === month - 1 &&
    date.getDate() === day
    ? date
    : null;
}

export function ageFromDateOfBirth(
  value: string,
  now = new Date(),
): number | null {
  const birth = parseDateOfBirth(value);
  if (!birth) return null;

  const hadBirthday =
    now.getMonth() > birth.getMonth() ||
    (now.getMonth() === birth.getMonth() && now.getDate() >= birth.getDate());
  const age = now.getFullYear() - birth.getFullYear() - (hadBirthday ? 0 : 1);
  return age >= 0 && age <= 120 ? age : null;
}

export function isValidAge(value: string): boolean {
  return /^\d{1,3}$/.test(value) && Number(value) <= 120;
}

export function isApplicableAnswer(value: string): boolean {
  return Boolean(value) && !/^(not[\s-]+applicable|n\s*\/?\s*a)$/i.test(value);
}
