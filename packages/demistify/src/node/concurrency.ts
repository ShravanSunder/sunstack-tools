/** Workers take the next available item, but callers see results in input order. */
export async function mapConcurrent<TItem, TResult>(
	items: readonly TItem[],
	limit: number,
	worker: (item: TItem, index: number) => Promise<TResult>,
): Promise<TResult[]> {
	const pending = items.entries();
	const results: TResult[] = [];
	async function runWorker(): Promise<void> {
		for (const [index, item] of pending) {
			// oxlint-disable-next-line no-await-in-loop -- each worker holds one item at a time.
			results[index] = await worker(item, index);
		}
	}
	await Promise.all(Array.from({ length: Math.min(limit, items.length) }, runWorker));
	return results;
}
