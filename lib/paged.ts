// Supabase returns at most 1,000 rows per request and does not say when it has
// cut a result short. Anything that must see every row (a points balance, a
// reader's whole reading history) goes through here so it keeps working as the
// ledger grows.
const PAGE = 1000

export async function selectAll<T>(
  build: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>,
): Promise<T[]> {
  const rows: T[] = []
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await build(from, from + PAGE - 1)
    if (error) throw new Error(error.message)
    rows.push(...(data ?? []))
    if (!data || data.length < PAGE) return rows
  }
}
