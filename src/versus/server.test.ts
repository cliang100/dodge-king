import { describe, expect, it } from "vitest";
import { handle } from "../../netlify/functions/versus";
import { createGame } from "../game/game";
import { type Frame, writeFrame } from "./frame";
import { memoryStore } from "./memory-store";
import type { Room, Signal } from "./rooms";

const post = (body: unknown) =>
	new Request("http://x/api/versus", {
		method: "POST",
		body: JSON.stringify(body),
	});
const json = async (res: Response) =>
	(await res.json()) as {
		room: Room;
		seen: Record<string, { snap: Frame }>;
		signals: Record<string, Signal>;
		error?: string;
	};
const snap = (t: number, alive = true): Frame => {
	const game = createGame();
	game.time = t;
	return writeFrame(game, alive, "classic", []);
};

describe("versus function", () => {
	it("puts quick-match players in the same room and starts a countdown at two", async () => {
		const store = memoryStore();
		const a = await json(
			await handle(
				post({ action: "join", id: "player-aaaa", name: "Ana" }),
				store,
				1000,
			),
		);
		expect(a.room.members).toHaveLength(1);
		expect(a.room.startAt).toBeNull();
		const b = await json(
			await handle(
				post({ action: "join", id: "player-bbbb", name: "Bo" }),
				store,
				2000,
			),
		);
		expect(b.room.id).toBe(a.room.id);
		expect(b.room.startAt).toBeGreaterThan(2000);
	});

	it("opens a new room once the old one has started", async () => {
		const store = memoryStore();
		const a = await json(
			await handle(
				post({ action: "join", id: "player-aaaa", name: "Ana" }),
				store,
				0,
			),
		);
		await handle(
			post({ action: "join", id: "player-bbbb", name: "Bo" }),
			store,
			0,
		);
		const late = await json(
			await handle(
				post({ action: "join", id: "player-cccc", name: "Cy" }),
				store,
				60_000,
			),
		);
		expect(late.room.id).not.toBe(a.room.id);
	});

	it("doesn't let a player back into a match that has started", async () => {
		const store = memoryStore();
		const join = (body: object, now: number) =>
			handle(post({ action: "join", name: "Ana", ...body }), store, now);
		const a = await json(await join({ id: "player-aaaa" }, 0));
		await join({ id: "player-bbbb" }, 0);
		// After a refresh mid-match their game restarts at 0 s, so it must be a new room.
		const back = await json(await join({ id: "player-aaaa" }, 60_000));
		expect(back.room.id).not.toBe(a.room.id);
		const byCode = await join({ id: "player-aaaa", code: a.room.code }, 60_000);
		expect(byCode.status).toBe(404);
	});

	it("joins a private room by its code", async () => {
		const store = memoryStore();
		const host = await json(
			await handle(
				post({ action: "join", id: "player-aaaa", name: "Ana", private: true }),
				store,
				0,
			),
		);
		const guest = await json(
			await handle(
				post({
					action: "join",
					id: "player-bbbb",
					name: "Bo",
					code: host.room.code.toLowerCase(),
				}),
				store,
				10,
			),
		);
		expect(guest.room.id).toBe(host.room.id);
		const missing = await handle(
			post({ action: "join", id: "player-cccc", name: "Cy", code: "ZZZZ" }),
			store,
			10,
		);
		expect(missing.status).toBe(404);
	});

	it("shares each player's state with the room", async () => {
		const store = memoryStore();
		const { room } = await json(
			await handle(
				post({ action: "join", id: "player-aaaa", name: "Ana" }),
				store,
				0,
			),
		);
		await handle(
			post({ action: "join", id: "player-bbbb", name: "Bo" }),
			store,
			0,
		);
		await handle(
			post({
				action: "state",
				room: room.id,
				id: "player-aaaa",
				snap: snap(3),
			}),
			store,
			9000,
		);
		const res = await json(
			await handle(
				post({
					action: "state",
					room: room.id,
					id: "player-bbbb",
					snap: snap(4),
				}),
				store,
				9100,
			),
		);
		expect(Object.keys(res.seen).sort()).toEqual([
			"player-aaaa",
			"player-bbbb",
		]);
		expect(res.seen["player-aaaa"]?.snap.t).toBe(3);

		// The match started at 6000, so nobody has lasted 30 s by 9200.
		const faked = await handle(
			post({
				action: "state",
				room: room.id,
				id: "player-bbbb",
				snap: snap(30),
			}),
			store,
			9200,
		);
		expect(faked.status).toBe(400);
	});

	it("rejects bad names, strangers and malformed state", async () => {
		const store = memoryStore();
		expect(
			(
				await handle(
					post({ action: "join", id: "player-aaaa", name: "<script>" }),
					store,
				)
			).status,
		).toBe(400);
		const { room } = await json(
			await handle(
				post({ action: "join", id: "player-aaaa", name: "Ana" }),
				store,
			),
		);
		expect(
			(
				await handle(
					post({
						action: "state",
						room: room.id,
						id: "player-zzzz",
						snap: snap(1),
					}),
					store,
				)
			).status,
		).toBe(404);
		expect(
			(
				await handle(
					post({
						action: "state",
						room: room.id,
						id: "player-aaaa",
						snap: { t: "x" },
					}),
					store,
				)
			).status,
		).toBe(400);
	});

	it("passes connection offers only to the player they're for", async () => {
		const store = memoryStore();
		const { room } = await json(
			await handle(
				post({ action: "join", id: "player-aaaa", name: "Ana" }),
				store,
				0,
			),
		);
		await handle(
			post({ action: "join", id: "player-bbbb", name: "Bo" }),
			store,
			0,
		);
		const offer = (to: string, sdp: unknown, id = "player-aaaa") =>
			handle(
				post({ action: "signal", room: room.id, id, to, kind: "offer", sdp }),
				store,
				10,
			);
		expect((await offer("player-bbbb", "v=0 offer")).status).toBe(200);
		expect((await offer("player-zzzz", "v=0")).status).toBe(404);
		expect((await offer("player-bbbb", "x".repeat(30_000))).status).toBe(400);
		expect((await offer("player-bbbb", "v=0", "player-zzzz")).status).toBe(404);

		const poll = async (id: string) =>
			json(
				await handle(
					new Request(`http://x/api/versus?room=${room.id}&id=${id}`),
					store,
					20,
				),
			);
		expect((await poll("player-bbbb")).signals).toEqual({
			"player-aaaa": { kind: "offer", sdp: "v=0 offer" },
		});
		expect((await poll("player-aaaa")).signals).toEqual({});
	});
});
