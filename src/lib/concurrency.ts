/**
 * Wykonuje `fn` dla każdego elementu, najwyżej `limit` naraz; wyniki w kolejności wejścia.
 * F-08: fragmenty długiego dokumentu idą równolegle, ale z limitem — żeby nie przekroczyć
 * rate limitu Workera i limitów zapytań na minutę darmowego planu Gemini.
 * Pierwszy błąd odrzuca całość (pozostałe trwające wywołania przerywa AbortSignal wywołującego).
 */
export async function mapWithConcurrency<T, R>(
  items: readonly T[],
  limit: number,
  fn: (item: T, index: number) => Promise<R>,
): Promise<R[]> {
  const results = new Array<R>(items.length);
  let next = 0;

  const worker = async () => {
    while (next < items.length) {
      const index = next;
      next += 1;
      results[index] = await fn(items[index] as T, index);
    }
  };

  await Promise.all(Array.from({ length: Math.min(Math.max(1, limit), items.length) }, worker));
  return results;
}
