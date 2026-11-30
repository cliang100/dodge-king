// What the server functions need from Netlify Blobs, so tests can pass an in-memory store.

export interface Store {
	get(key: string, opts: { type: "json" }): Promise<unknown>;
	getWithMetadata(
		key: string,
		opts: { type: "json" },
	): Promise<{ data: unknown; etag?: string } | null>;
	setJSON(
		key: string,
		value: unknown,
		opts?: { onlyIfMatch?: string; onlyIfNew?: boolean },
	): Promise<{ modified: boolean }>;
	list(opts: { prefix: string }): Promise<{ blobs: { key: string }[] }>;
	delete(key: string): Promise<void>;
}

const MAX_TRIES = 6;

/**
 * Read-modify-write with a conditional save, retried if someone else wrote first.
 * `fn` gets null for a missing key; returning null leaves the store unchanged.
 */
export async function change<T>(
	store: Store,
	key: string,
	fn: (current: T | null) => T | null,
): Promise<T | null> {
	for (let i = 0; i < MAX_TRIES; i++) {
		const current = await store.getWithMetadata(key, { type: "json" });
		const next = fn((current?.data as T | undefined) ?? null);
		if (next === null) return null;
		const { modified } = await store.setJSON(
			key,
			next,
			current?.etag ? { onlyIfMatch: current.etag } : { onlyIfNew: true },
		);
		if (modified) return next;
	}
	throw new Error("busy");
}
