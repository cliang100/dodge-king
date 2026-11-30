import { describe, expect, it } from "vitest";
import { handle as feedback } from "../../netlify/functions/feedback";
import { handle as referrals } from "../../netlify/functions/referrals";
import { memoryStore } from "../versus/memory-store";
import { MAX_REFERRALS } from "./referral";

const post = (url: string, body: unknown) =>
	new Request(`http://x${url}`, { method: "POST", body: JSON.stringify(body) });
const count = async (store: ReturnType<typeof memoryStore>, code: string) =>
	(
		await (
			await referrals(new Request(`http://x/api/referrals?code=${code}`), store)
		).json()
	).count;

describe("referrals", () => {
	it("counts each referred player once, up to the cap, never yourself", async () => {
		const store = memoryStore();
		const code = "abcd1234";
		await referrals(post("/api/referrals", { code, id: "friend-0001" }), store);
		await referrals(post("/api/referrals", { code, id: "friend-0001" }), store);
		expect(await count(store, code)).toBe(1);
		const self = await referrals(
			post("/api/referrals", { code, id: `${code}-rest-of-id` }),
			store,
		);
		expect(self.status).toBe(400);
		for (let i = 2; i < MAX_REFERRALS + 5; i++)
			await referrals(
				post("/api/referrals", {
					code,
					id: `friend-${String(i).padStart(4, "0")}`,
				}),
				store,
			);
		expect(await count(store, code)).toBe(MAX_REFERRALS);
	});
});

describe("feedback", () => {
	it("stores a rating with optional text and rejects bad input", async () => {
		const store = memoryStore();
		const ok = await feedback(
			post("/api/feedback", { id: "player-0001", rating: 4, text: " fun " }),
			store,
			5,
		);
		expect(ok.status).toBe(200);
		expect(await store.get("feedback/player-0001", { type: "json" })).toEqual({
			rating: 4,
			text: "fun",
			at: 5,
		});
		const bad = await feedback(
			post("/api/feedback", { id: "player-0001", rating: 9, text: "" }),
			store,
		);
		expect(bad.status).toBe(400);
	});
});
