// Test helper: an in-memory stand-in for Netlify Blobs, used by unit and browser tests.
import type { Store } from "../../netlify/functions/versus";

/** In-memory stand-in for Netlify Blobs, with etags for conditional writes. */
export function memoryStore(): Store {
	const data = new Map<string, { value: unknown; etag: string }>();
	let version = 0;
	return {
		get: async (key) => structuredClone(data.get(key)?.value ?? null),
		getWithMetadata: async (key) => {
			const entry = data.get(key);
			return entry
				? { data: structuredClone(entry.value), etag: entry.etag }
				: null;
		},
		setJSON: async (key, value, opts = {}) => {
			const entry = data.get(key);
			if (opts.onlyIfNew && entry) return { modified: false };
			if (opts.onlyIfMatch && entry?.etag !== opts.onlyIfMatch)
				return { modified: false };
			data.set(key, { value: structuredClone(value), etag: String(++version) });
			return { modified: true };
		},
		list: async ({ prefix }) => ({
			blobs: [...data.keys()]
				.filter((k) => k.startsWith(prefix))
				.map((key) => ({ key })),
		}),
		delete: async (key) => {
			data.delete(key);
		},
	};
}
