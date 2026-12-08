import { describe, expect, it } from "vitest";
import {
	createGame,
	type GameEvent,
	LEVEL_TIME,
	scoreOf,
	TICK,
	update,
} from "../game/game";
import { seeded } from "../game/world";
import { frameEvents, frameState, parseFrame, writeFrame } from "./frame";

/** A game deep enough for every hazard kind, after a few seconds of dodging. */
function busyGame() {
	const game = createGame();
	game.time = 9 * LEVEL_TIME;
	const rng = seeded(11);
	const events: GameEvent[] = [];
	for (let i = 0; i < 120 * 4; i++) {
		game.player.invulnerable = 1;
		const input = { dx: Math.sin(i / 50), dy: 1, dash: i % 60 === 0 };
		events.push(...update(game, input, TICK, rng));
	}
	return { game, events };
}

describe("versus frames", () => {
	it("survive the trip as JSON and rebuild the game for the renderer", () => {
		const { game, events } = busyGame();
		const frame = writeFrame(game, true, "classic", events);
		const sent = parseFrame(JSON.parse(JSON.stringify(frame)));
		expect(sent).toEqual(frame);
		if (!sent) return;

		const copy = frameState(sent);
		expect(scoreOf(copy)).toBe(scoreOf(game));
		expect(copy.level).toBe(game.level);
		expect(copy.player.x).toBeCloseTo(game.player.x, 1);
		expect(copy.hazards.map((h) => h.kind)).toEqual(
			game.hazards.map((h) => h.kind),
		);
		for (const [i, h] of copy.hazards.entries()) {
			expect(h.x).toBeCloseTo(game.hazards[i]?.x ?? 0, 1);
			expect(h.vertical ?? false).toBe(game.hazards[i]?.vertical ?? false);
		}
		expect(copy.warnings).toHaveLength(game.warnings.length);
		expect(copy.pickups.map((p) => p.kind)).toEqual(
			game.pickups.map((p) => p.kind),
		);
		expect(frameEvents(sent).map((e) => e.type)).toContain("dash");
	});

	it("reject anything malformed", () => {
		const { game } = busyGame();
		const ok = JSON.parse(
			JSON.stringify(writeFrame(game, true, "classic", [])),
		);
		const bad = [
			null,
			"frame",
			{ ...ok, t: "1" },
			{ ...ok, skin: "hacker" },
			{ ...ok, level: 0 },
			{ ...ok, player: [1, 2, 3] },
			{ ...ok, hazards: [[99, 0, 0, 0, 0, 5, 1, 0]] },
			{ ...ok, hazards: [[0, null, 0, 0, 0, 5, 1, 0]] },
			{ ...ok, hazards: Array(500).fill([0, 0, 0, 0, 0, 5, 1, 0]) },
			{ ...ok, pickups: [[9, 0, 0, 1]] },
			{ ...ok, events: [[0, 0, 0, 0]] },
		];
		for (const value of bad) expect(parseFrame(value)).toBeNull();
	});
});
