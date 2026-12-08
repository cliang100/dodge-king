import { afterEach, describe, expect, it, vi } from "vitest";
import { choosePerk, createGame, scoreOf, TICK, update } from "./game";
import { newReplay, parseReplay, play, quantize, record } from "./replay";
import { seeded } from "./world";

// Runs long enough to reach power picks need a king that can't be hit.
const cheat = vi.hoisted(() => ({ invincible: false }));
vi.mock("./hazards", async (real) => {
	const hazards = await real<typeof import("./hazards")>();
	return {
		...hazards,
		hits: (...args: Parameters<typeof hazards.hits>) =>
			!cheat.invincible && hazards.hits(...args),
	};
});

const upgrades = { shield: 2, magnet: 0, slow: 1, bomb: 0, dash: 10 };

/** A scripted player: circles the arena, dashing now and then, picking the first card. */
function liveRun(seed: number, maxTicks: number) {
	const game = createGame({ upgrades, perks: true });
	const rng = seeded(seed);
	const replay = newReplay(upgrades);
	for (let t = 0; t < maxTicks; t++) {
		if (game.choice) {
			const perk = game.choice[0];
			if (!perk) break;
			choosePerk(game, perk);
			replay.picks.push(perk);
		}
		const a = t / 90;
		const input = quantize({
			dx: Math.cos(a),
			dy: Math.sin(a * 1.3),
			dash: t % 97 === 0,
		});
		record(replay, input);
		if (update(game, input, TICK, rng).some((e) => e.type === "hit")) break;
	}
	return { replay, score: scoreOf(game), time: game.time };
}

describe("replays", () => {
	afterEach(() => {
		cheat.invincible = false;
	});

	it("merge repeated ticks and give each dash its own move", () => {
		const r = newReplay(upgrades);
		const still = { dx: 0, dy: 0, dash: false };
		record(r, still);
		record(r, still);
		record(r, { dx: 0, dy: 0, dash: true });
		record(r, still);
		record(r, { dx: 1, dy: 0, dash: false });
		expect(r.moves).toEqual([
			[2, 0, 0, 0],
			[1, 0, 0, 1],
			[1, 0, 0, 0],
			[1, 1, 0, 0],
		]);
	});

	it("play back to the same end as a live run that gets hit", () => {
		for (const seed of [1, 7, 12345]) {
			const live = liveRun(seed, 120 * 120);
			expect(live.time).toBeLessThan(120);
			const sent = JSON.parse(JSON.stringify(live.replay));
			expect(play(sent, seed)).toEqual({ score: live.score, time: live.time });
		}
	});

	it("play back power picks in order", () => {
		cheat.invincible = true;
		const live = liveRun(9, 120 * 120);
		expect(live.replay.picks.length).toBe(2);
		const sent = JSON.parse(JSON.stringify(live.replay));
		expect(play(sent, 9)).toEqual({ score: live.score, time: live.time });
	});

	it("depend on the seed", () => {
		const live = liveRun(3, 120 * 60);
		expect(play(live.replay, 4).score).not.toBe(live.score);
	});

	it("stop at a power pick with no card chosen", () => {
		cheat.invincible = true;
		const live = liveRun(5, 120 * 60);
		const cut = { ...live.replay, picks: [] };
		expect(play(cut, 5).time).toBeLessThan(live.time);
	});

	it("reject malformed input", () => {
		const ok = {
			upgrades,
			moves: [[3, 0.5, -1, 0]],
			picks: ["swift"],
		};
		expect(parseReplay(ok)).toEqual(ok);
		const bad = [
			null,
			{ ...ok, moves: [[3, 0.55, 0, 0]] },
			{ ...ok, moves: [[0, 0, 0, 0]] },
			{ ...ok, moves: [[1.5, 0, 0, 0]] },
			{ ...ok, moves: [[1, 2, 0, 0]] },
			{ ...ok, moves: [[1, 0, 0, 2]] },
			{ ...ok, picks: ["godMode"] },
			{ ...ok, picks: ["toString"] },
			{ ...ok, upgrades: { ...upgrades, dash: 11 } },
			{ ...ok, upgrades: { shield: 1 } },
		];
		for (const value of bad) expect(parseReplay(value)).toBeNull();
	});
});
