// A survival run's inputs, recorded tick by tick so the server can play the run back and
// work out the score itself instead of taking the client's word for it.
import { MAX_UPGRADE, UPGRADES, type UpgradeId } from "../meta/economy";
import {
	choosePerk,
	createGame,
	type Input,
	scoreOf,
	TICK,
	type Upgrades,
	update,
} from "./game";
import { PERKS, type PerkId } from "./perks";
import { seeded } from "./world";

/** `ticks` in a row with the same input. A dash gets a move of its own. */
export type Move = [ticks: number, dx: number, dy: number, dash: 0 | 1];

export interface Replay {
	upgrades: Upgrades;
	moves: Move[];
	/** Power cards chosen, in order. */
	picks: PerkId[];
}

const MAX_MOVES = 200_000;
const MAX_PICKS = 500;

/** Rounds stick and key directions to tenths, so the live run and its replay see the same numbers. */
const axis = (v: number) => Math.round(Math.max(-1, Math.min(1, v)) * 10) / 10;

export const quantize = (input: Input): Input => ({
	dx: axis(input.dx),
	dy: axis(input.dy),
	dash: input.dash,
});

export const newReplay = (upgrades: Upgrades): Replay => ({
	upgrades: { ...upgrades },
	moves: [],
	picks: [],
});

/** Adds one tick of (already quantized) input. */
export function record(r: Replay, input: Input) {
	const last = r.moves.at(-1);
	if (
		last &&
		!input.dash &&
		!last[3] &&
		last[1] === input.dx &&
		last[2] === input.dy
	)
		last[0]++;
	else r.moves.push([1, input.dx, input.dy, input.dash ? 1 : 0]);
}

export const ticksIn = (r: Replay) => r.moves.reduce((n, m) => n + m[0], 0);

/** Plays the run back from its seed until the king is hit or the inputs run out. */
export function play(r: Replay, seed: number) {
	const game = createGame({ upgrades: r.upgrades, perks: true });
	const rng = seeded(seed);
	let picked = 0;
	for (const [ticks, dx, dy, dash] of r.moves) {
		for (let i = 0; i < ticks; i++) {
			if (game.choice) {
				const perk = r.picks[picked++];
				if (perk) choosePerk(game, perk);
				if (game.choice) return { score: scoreOf(game), time: game.time };
			}
			const input = { dx, dy, dash: dash === 1 && i === 0 };
			if (update(game, input, TICK, rng).some((e) => e.type === "hit"))
				return { score: scoreOf(game), time: game.time };
		}
	}
	return { score: scoreOf(game), time: game.time };
}

const isAxis = (v: unknown) => typeof v === "number" && axis(v) === v;
const isCount = (v: unknown, max: number) =>
	Number.isInteger(v) && (v as number) >= 0 && (v as number) <= max;

/** A replay sent by a client, or null if it's malformed. */
export function parseReplay(value: unknown): Replay | null {
	if (typeof value !== "object" || value === null) return null;
	const { upgrades, moves, picks } = value as Record<string, unknown>;
	if (typeof upgrades !== "object" || upgrades === null) return null;
	const levels = upgrades as Record<string, unknown>;
	const ids = Object.keys(UPGRADES) as UpgradeId[];
	if (!ids.every((id) => isCount(levels[id], MAX_UPGRADE))) return null;
	if (!Array.isArray(moves) || moves.length > MAX_MOVES) return null;
	const validMove = (m: unknown) =>
		Array.isArray(m) &&
		m.length === 4 &&
		isCount(m[0], Number.MAX_SAFE_INTEGER) &&
		m[0] > 0 &&
		isAxis(m[1]) &&
		isAxis(m[2]) &&
		(m[3] === 0 || m[3] === 1);
	if (!moves.every(validMove)) return null;
	if (!Array.isArray(picks) || picks.length > MAX_PICKS) return null;
	if (!picks.every((p) => typeof p === "string" && Object.hasOwn(PERKS, p)))
		return null;
	return {
		upgrades: Object.fromEntries(
			ids.map((id) => [id, levels[id] as number]),
		) as Upgrades,
		moves: moves as Move[],
		picks: picks as PerkId[],
	};
}
