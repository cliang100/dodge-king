import { describe, expect, it } from "vitest";
import { handle as account } from "../../netlify/functions/account";
import { handle } from "../../netlify/functions/scores";
import { maxScoreFor } from "../scores";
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
				await send(call("POST", { action: "start" }, as(token)), now)
			).json()) as {
				ticket: string;
			}
		).ticket;
	return { send, start, ana: await signup("Ana"), bob: await signup("Bob") };
}

describe("scores function", () => {
	it("needs a ticket from a run that lasted long enough", async () => {
		const { send, start, ana } = await setup();
		const post = (body: object, now: number) =>
			send(call("POST", body, as(ana)), now);

		expect((await post({ score: 500 }, 0)).status).toBe(400);
		const ticket = await start(ana, 0);
		expect((await post({ score: 900_000, ticket }, 10_000)).status).toBe(400);
		const ok = await post({ score: 500, ticket }, 60_000);
		expect(await ok.json()).toEqual([{ name: "Ana", score: 500 }]);
		// Each ticket posts once.
		expect((await post({ score: 600, ticket }, 61_000)).status).toBe(400);
		// Tickets go stale after an hour.
		const old = await start(ana, 100_000);
		expect(
			(await post({ score: 600, ticket: old }, 100_000 + 3_700_000)).status,
		).toBe(400);
	});

	it("rejects someone else's ticket and session tokens used as tickets", async () => {
		const { send, start, ana, bob } = await setup();
		const bobs = await start(bob);
		const res = await send(
			call("POST", { score: 100, ticket: bobs }, as(ana)),
			60_000,
		);
		expect(res.status).toBe(400);
		expect(await readRunTicket(ana, SECRET)).toBeNull();
		expect(
			await readToken(await signRunTicket("ana", SECRET, 0), SECRET, 0),
		).toBeNull();
		expect(
			await readRunTicket(await signToken("ana", "other", 0), SECRET),
		).toBeNull();
	});

	it("lets the admin remove a score and ban the account", async () => {
		const { send, start, ana } = await setup();
		const ticket = await start(ana);
		await send(call("POST", { score: 500, ticket }, as(ana)), 60_000);

		const remove = (key: string) =>
			send(call("DELETE", { name: "ana", ban: true }, { "x-admin-key": key }));
		expect((await remove("wrong")).status).toBe(403);
		expect(await (await remove(ADMIN)).json()).toEqual([]);

		const banned = await send(call("POST", { action: "start" }, as(ana)));
		expect(banned.status).toBe(403);
	});

	it("never caps a real score", () => {
		// A strong 3-minute run: time points, 60 coins at max combo, 150 close calls.
		expect(maxScoreFor(180)).toBeGreaterThan(1800 + 60 * 250 + 150 * 25);
	});
});
