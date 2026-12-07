import { describe, expect, it } from "vitest";
import { handle as account } from "../../netlify/functions/account";
import { handle } from "../../netlify/functions/scores";
import { play, type Replay } from "../game/replay";
import { memoryStore } from "../versus/memory-store";
import { readRunTicket, readToken, signRunTicket, signToken } from "./auth";

const SECRET = "test-secret";
const ADMIN = "admin-key";
const call = (
	method: string,
	body?: unknown,
	headers: Record<string, string> = {},
) =>
	new Request("http://x/api/scores", {
		method,
		headers,
		body: body === undefined ? undefined : JSON.stringify(body),
	});
const as = (token: string) => ({ authorization: `Bearer ${token}` });
const SEED = 42;
const NONE = { shield: 0, magnet: 0, slow: 0, bomb: 0, dash: 0 };
/** A run where the king stands still until something hits him. */
const still = (seconds: number, upgrades = NONE): Replay => ({
	upgrades,
	moves: [[seconds * 120, 0, 0, 0]],
	picks: [],
});

async function setup() {
	const stores = { scores: memoryStore(), accounts: memoryStore() };
	const signup = async (name: string) => {
		const res = await account(
			new Request("http://x/api/account", {
				method: "POST",
				body: JSON.stringify({ action: "signup", name, password: "hunter22" }),
			}),
			stores.accounts,
			SECRET,
		);
		return ((await res.json()) as { token: string }).token;
	};
	const send = (req: Request, now = 0) =>
		handle(req, stores, SECRET, ADMIN, now);
	const start = async (token: string, now = 0) =>
		(
			(await (
				await send(
					call("POST", { action: "start", seed: SEED }, as(token)),
					now,
				)
			).json()) as {
				ticket: string;
			}
		).ticket;
	return { send, start, ana: await signup("Ana"), bob: await signup("Bob") };
}

describe("scores function", () => {
	it("scores a run by playing it back, whatever score the client claims", async () => {
		const { send, start, ana } = await setup();
		const post = (body: object, now: number) =>
			send(call("POST", body, as(ana)), now);
		const replay = still(60);
		const score = play(replay, SEED).score;
		expect(score).toBeGreaterThan(0);

		expect((await post({ replay }, 0)).status).toBe(400);
		const ticket = await start(ana, 0);
		// Longer than the time since the ticket was made.
		expect((await post({ replay, ticket }, 10_000)).status).toBe(400);
		const ok = await post({ replay, ticket, score: 999_999 }, 60_000);
		expect(await ok.json()).toEqual([{ name: "Ana", score }]);
		// Each ticket posts once.
		expect((await post({ replay, ticket }, 61_000)).status).toBe(400);
		// Tickets go stale after an hour.
		const old = await start(ana, 100_000);
		expect(
			(await post({ replay, ticket: old }, 100_000 + 3_700_000)).status,
		).toBe(400);
	});

	it("rejects malformed runs, missing seeds and upgrades the account doesn't own", async () => {
		const { send, start, ana } = await setup();
		const post = async (replay: unknown) =>
			send(call("POST", { replay, ticket: await start(ana) }, as(ana)), 60_000);
		expect((await post({ ...still(10), moves: [[5, 7, 0, 0]] })).status).toBe(
			400,
		);
		expect((await post(still(10, { ...NONE, dash: 3 }))).status).toBe(400);
		const noSeed = await send(call("POST", { action: "start" }, as(ana)));
		expect(noSeed.status).toBe(400);
	});

	it("rejects someone else's ticket and session tokens used as tickets", async () => {
		const { send, start, ana, bob } = await setup();
		const bobs = await start(bob);
		const res = await send(
			call("POST", { replay: still(10), ticket: bobs }, as(ana)),
			60_000,
		);
		expect(res.status).toBe(400);
		expect(await readRunTicket(ana, SECRET)).toBeNull();
		expect(
			await readToken(await signRunTicket("ana", SEED, SECRET, 0), SECRET, 0),
		).toBeNull();
		expect(
			await readRunTicket(await signToken("ana", "other", 0), SECRET),
		).toBeNull();
	});

	it("lets the admin remove a score and ban the account", async () => {
		const { send, start, ana } = await setup();
		const ticket = await start(ana);
		await send(call("POST", { replay: still(60), ticket }, as(ana)), 60_000);

		const remove = (key: string) =>
			send(call("DELETE", { name: "ana", ban: true }, { "x-admin-key": key }));
		expect((await remove("wrong")).status).toBe(403);
		expect(await (await remove(ADMIN)).json()).toEqual([]);

		const banned = await send(call("POST", { action: "start" }, as(ana)));
		expect(banned.status).toBe(403);
	});
});
