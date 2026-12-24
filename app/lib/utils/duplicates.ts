import { AppError } from '@/lib/errorHandler';

/** Refuses a save, with the reason shown to the person saving. */
export const alreadyThere = (message: string) => new AppError(message, 'DUPLICATE', message);

/** The rows of a file without the ones it repeats, ignoring capitals and outer spaces. */
export function withoutRepeats<T>(rows: T[], identity: (row: T) => unknown[]): T[] {
  const seen = new Set<string>();
  return rows.filter((row) => {
    const key = JSON.stringify(
      identity(row).map((part) => (typeof part === 'string' ? part.toLowerCase().trim() : part))
    );
    return !seen.has(key) && seen.add(key);
  });
}
