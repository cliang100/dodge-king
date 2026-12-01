import { describe, expect, it } from "vitest";
import { handle } from "../../netlify/functions/account";
import { createProfile } from "../meta/profile";
import { memoryStore } from "../versus/memory-store";
import { readToken, signToken } from "./auth";

const SECRET = "test-secret";
const call = (method: string, body?: unknown, token?: string) =>
	new Request("http://x/api/account", {
		method,
		headers: token ? { authorization: `Bearer ${token}` } : {},
		body: body === undefined ? undefined : JSON.stringify(body),
	});
const json = async (res: Response) =>
	(await res.json()) as Record<string, unknown> & {
		token?: string;
		error?: string;
	};

describe("account function", () => {
	it("signs up with the device's progress, signs in, loads and saves", async () => {
		const store = memoryStore();
		const local = { ...createProfile("device-1"), gold: 500 };
		const up = await handle(
			call("POST", {
				action: "signup",
				name: "Ana_1",
				password: "hunter22",
				profile: local,
			}),
			store,
			SECRET,
		);
		expect(up.status).toBe(200);
		expect(((await json(up)).profile as { gold: number }).gold).toBe(500);

		const taken = await handle(
			call("POST", { action: "signup", name: "ana_1", password: "whatever1" }),
			store,
			SECRET,
		);
		expect(taken.status).toBe(409);

		const login = await json(
			await handle(
				call("POST", { action: "login", name: "ANA_1", password: "hunter22" }),
				store,
				SECRET,
			),
		);
		expect(login.name).toBe("Ana_1");
		const token = login.token ?? "";

		const saved = await handle(
			call("PUT", { profile: { ...local, gold: 900 } }, token),
			store,
			SECRET,
		);
		expect(saved.status).toBe(200);
		const me = await json(
			await handle(call("GET", undefined, token), store, SECRET),
		);
		expect((me.profile as { gold: number }).gold).toBe(900);
	}, 20_000);

	it("rejects bad names, bad profiles, wrong passwords and forged tokens", async () => {
		const store = memoryStore();
		const res = (body: unknown) => handle(call("POST", body), store, SECRET);
		expect(
			(await res({ action: "signup", name: "a", password: "longenough" }))
				.status,
		).toBe(400);
		expect(
			(await res({ action: "signup", name: "bob", password: "short" })).status,
		).toBe(400);
		expect(
			(
				await res({
					action: "signup",
					name: "bob",
					password: "longenough",
					profile: { gold: -5 },
				})
			).status,
		).toBe(400);
		await res({ action: "signup", name: "bob", password: "longenough" });
		expect(
			(await res({ action: "login", name: "bob", password: "wrongpass" }))
				.status,
		).toBe(401);
		expect(
			(await res({ action: "login", name: "nobody", password: "wrongpass" }))
				.status,
		).toBe(401);
		const forged = await signToken("bob", "other-secret", Date.now());
		expect(
			(await handle(call("GET", undefined, forged), store, SECRET)).status,
		).toBe(401);
	}, 30_000);

	it("locks an account for a while after 5 wrong passwords", async () => {
		const store = memoryStore();
		const res = (body: unknown, now: number) =>
			handle(call("POST", body), store, SECRET, now);
		await res({ action: "signup", name: "cyd", password: "rightpass" }, 0);
		for (let i = 0; i < 5; i++)
			await res({ action: "login", name: "cyd", password: "wrongpass" }, 1000);
		expect(
			(await res({ action: "login", name: "cyd", password: "rightpass" }, 2000))
				.status,
		).toBe(429);
		expect(
			(
				await res(
					{ action: "login", name: "cyd", password: "rightpass" },
					10 * 60_000,
				)
			).status,
		).toBe(200);
	}, 30_000);

	it("refuses to run without a session secret", async () => {
		expect((await handle(call("GET"), memoryStore(), undefined)).status).toBe(
			503,
		);
	});
});

describe("session tokens", () => {
	it("expire after 90 days", async () => {
		const token = await signToken("ana", SECRET, 0);
		expect(await readToken(token, SECRET, 1000)).toBe("ana");
		expect(await readToken(token, SECRET, 91 * 24 * 60 * 60 * 1000)).toBeNull();
		expect(await readToken("garbage", SECRET, 0)).toBeNull();
	});
});
