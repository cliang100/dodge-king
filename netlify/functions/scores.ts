import { getStore } from "@netlify/blobs";
import { nameKey } from "../../src/meta/account";
import { addScore, parseScore, type Score } from "../../src/scores";
import { bearer, readToken, sessionSecret } from "../../src/server/auth";
import type { Account } from "./account";

const KEY = "top";
const MAX_TRIES = 5;

export const config = {
	path: "/api/scores",
	rateLimit: {
		windowLimit: 30,
		windowSize: 60,
		aggregateBy: ["ip", "domain"],
	},
};

export default async (
	req: Request,
	context: { deploy: { context: string } },
) => {
	// Blobs are shared by all deploys, so keep previews off the real board.
	const production = context.deploy.context === "production";
	const store = getStore({
		name: production ? "scores" : "preview",
		consistency: "strong",
	});
	const read = () => store.getWithMetadata(KEY, { type: "json" });

	if (req.method === "GET") {
		const current = await read();
		return Response.json(current?.data ?? []);
	}
	if (req.method !== "POST") {
		return Response.json({ error: "Method not allowed" }, { status: 405 });
	}

	// Scores go up under the signed-in account's name, so nobody can post as someone else.
	// shortcut: the score itself is still reported by the client.
	const secret = sessionSecret();
	const user = secret && (await readToken(bearer(req), secret, Date.now()));
	if (!user)
		return Response.json({ error: "Sign in to save scores" }, { status: 401 });
	const accounts = getStore({
		name: production ? "accounts" : "accounts-preview",
		consistency: "strong",
	});
	const account = (await accounts.get(nameKey(user), {
		type: "json",
	})) as Account | null;
	const body = (await req.json().catch(() => null)) as {
		score?: unknown;
	} | null;
	const entry =
		account && parseScore({ name: account.name, score: body?.score });
	if (!entry) return Response.json({ error: "Invalid score" }, { status: 400 });

	// Conditional writes, so simultaneous submissions can't overwrite each other.
	for (let i = 0; i < MAX_TRIES; i++) {
		const current = await read();
		const scores: Score[] = current?.data ?? [];
		const next = addScore(scores, entry);
		if (next === scores) return Response.json(scores);
		const { modified } = await store.setJSON(
			KEY,
			next,
			current?.etag ? { onlyIfMatch: current.etag } : { onlyIfNew: true },
		);
		if (modified) return Response.json(next);
	}
	return Response.json({ error: "Busy, try again" }, { status: 503 });
};
