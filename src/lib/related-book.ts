/**
 * Normalize a Supabase to-one relation, which can arrive as a single object
 * or as an array with one element, to the single related row (or null).
 */
export function relatedBook<T>(value: T | T[] | null | undefined): T | null {
  if (value == null) return null;
  if (Array.isArray(value)) return value[0] ?? null;
  return value;
}
