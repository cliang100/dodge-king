// A versus player's whole game in a compact message, so opponents can draw it with the
// same renderer: every hazard, warning, pickup and effect, not a summary.
import {
	createGame,
	type GameEvent,
	type GameState,
	type Pickup,
	scoreOf,
} from "../game/game";
import type { Hazard, HazardKind } from "../game/hazards";
import { SKINS } from "../meta/economy";

// Append only: frames send the index.
const KINDS: HazardKind[] = [
	"arrow",
	"boulder",
	"bat",
	"laser",
	"splitter",
	"meteor",
	"wall",
];
const PICKUPS: Pickup["kind"][] = ["coin", "shield", "magnet", "slow", "bomb"];
const EVENTS: GameEvent["type"][] = [
	"coin",
	"shield",
	"magnet",
	"slow",
	"bomb",
	"block",
	"hit",
	"level",
	"dash",
	"split",
	"close",
];
const MAX_HAZARDS = 120;
const MAX_ITEMS = 20;

type HazardData = [
	kind: number,
	x: number,
	y: number,
	vx: number,
	vy: number,
	r: number,
	ttl: number,
	vertical: 0 | 1,
];

export interface Frame {
	/** Seconds survived. */
	t: number;
	score: number;
	alive: boolean;
	skin: string;
	level: number;
	player: [
		x: number,
		y: number,
		dirX: number,
		dirY: number,
		dashTime: number,
		dashCooldown: number,
		invulnerable: number,
		shield: number,
		moving: 0 | 1,
	];
	hazards: HazardData[];
	warnings: [...HazardData, delay: number][];
	pickups: [kind: number, x: number, y: number, ttl: number][];
	/** Magnet and slow time left, combo and its timer. */
	timers: [magnet: number, slow: number, combo: number, comboTimer: number];
	/** What happened since the last frame, for particles and floating text. */
	events: [type: number, x: number, y: number, combo: number, points: number][];
}

const round = (v: number) => Math.round(v * 100) / 100;

const hazardData = (h: Hazard): HazardData => [
	KINDS.indexOf(h.kind),
	round(h.x),
	round(h.y),
	round(h.vx),
	round(h.vy),
	h.r,
	round(h.ttl),
	h.vertical ? 1 : 0,
];

export function writeFrame(
	s: GameState,
	alive: boolean,
	skin: string,
	events: GameEvent[],
): Frame {
	const p = s.player;
	return {
		t: round(s.time),
		score: scoreOf(s),
		alive,
		skin,
		level: s.level,
		player: [
			round(p.x),
			round(p.y),
			round(p.dir.x),
			round(p.dir.y),
			round(p.dashTime),
			round(p.dashCooldown),
			round(p.invulnerable),
			p.shield,
			p.moving ? 1 : 0,
		],
		hazards: s.hazards.slice(0, MAX_HAZARDS).map(hazardData),
		warnings: s.warnings
			.slice(0, MAX_ITEMS)
			.map((w) => [...hazardData(w.hazard), round(w.delay)]),
		pickups: s.pickups
			.filter((k) => PICKUPS.includes(k.kind))
			.map((k) => [
				PICKUPS.indexOf(k.kind),
				round(k.x),
				round(k.y),
				round(k.ttl),
			]),
		timers: [round(s.magnet), round(s.slow), s.combo, round(s.comboTimer)],
		events: events
			.filter((e) => EVENTS.includes(e.type))
			.slice(0, MAX_ITEMS)
			.map((e) => [
				EVENTS.indexOf(e.type),
				round(e.x),
				round(e.y),
				e.combo ?? 0,
				e.points ?? 0,
			]),
	};
}

const num = (v: unknown): v is number =>
	typeof v === "number" && Number.isFinite(v) && Math.abs(v) < 1e6;
const nums = (v: unknown, length: number): v is number[] =>
	Array.isArray(v) && v.length === length && v.every(num);
const index = (v: unknown, list: unknown[]) =>
	Number.isInteger(v) && (v as number) >= 0 && (v as number) < list.length;
const list = <T>(v: unknown, max: number, ok: (item: unknown) => boolean) =>
	Array.isArray(v) && v.length <= max && v.every(ok) ? (v as T[]) : null;
const isHazard = (h: unknown, length = 8) =>
	nums(h, length) && index(h[0], KINDS);

/** A frame from another player (through the server or straight from them), or null if it's malformed. */
export function parseFrame(value: unknown): Frame | null {
	if (typeof value !== "object" || value === null) return null;
	const f = value as Record<string, unknown>;
	if (!num(f.t) || !num(f.score) || !num(f.level) || f.level < 1) return null;
	if (typeof f.alive !== "boolean") return null;
	if (!SKINS.some((s) => s.id === f.skin)) return null;
	if (!nums(f.player, 9) || !nums(f.timers, 4)) return null;
	const hazards = list<HazardData>(f.hazards, MAX_HAZARDS, (h) => isHazard(h));
	const warnings = list<Frame["warnings"][number]>(f.warnings, MAX_ITEMS, (h) =>
		isHazard(h, 9),
	);
	const pickups = list<Frame["pickups"][number]>(
		f.pickups,
		MAX_ITEMS,
		(k) => nums(k, 4) && index(k[0], PICKUPS),
	);
	const events = list<Frame["events"][number]>(
		f.events,
		MAX_ITEMS,
		(e) => nums(e, 5) && index(e[0], EVENTS),
	);
	if (!hazards || !warnings || !pickups || !events) return null;
	return {
		t: f.t,
		score: Math.floor(f.score),
		alive: f.alive,
		skin: f.skin as string,
		level: Math.floor(f.level),
		player: f.player as Frame["player"],
		hazards,
		warnings,
		pickups,
		timers: f.timers as Frame["timers"],
		events,
	};
}

const toHazard = ([
	kind,
	x,
	y,
	vx,
	vy,
	r,
	ttl,
	vertical,
]: number[]): Hazard => ({
	kind: KINDS[kind ?? 0] ?? "arrow",
	x: x ?? 0,
	y: y ?? 0,
	vx: vx ?? 0,
	vy: vy ?? 0,
	r: r ?? 0,
	ttl: ttl ?? 0,
	vertical: vertical === 1,
	// Close calls are scored by their own player; the copy shouldn't flag them again.
	grazed: true,
});

/** The game a frame describes, ready for the renderer. */
export function frameState(f: Frame): GameState {
	const s = createGame();
	const [
		x,
		y,
		dirX,
		dirY,
		dashTime,
		dashCooldown,
		invulnerable,
		shield,
		moving,
	] = f.player;
	const [magnet, slow, combo, comboTimer] = f.timers;
	s.time = f.t;
	s.level = f.level;
	s.bonus = f.score - Math.floor(f.t * 10);
	Object.assign(s.player, {
		x,
		y,
		dir: { x: dirX, y: dirY },
		dashTime,
		dashCooldown,
		invulnerable,
		shield,
		moving: moving === 1,
	});
	s.hazards = f.hazards.map(toHazard);
	s.warnings = f.warnings.map((w) => ({
		hazard: toHazard(w),
		delay: w[8] ?? 0,
	}));
	s.pickups = f.pickups.map(([kind, x, y, ttl]) => ({
		kind: PICKUPS[kind] ?? "coin",
		x,
		y,
		r: 10,
		ttl,
	}));
	Object.assign(s, { magnet, slow, combo, comboTimer });
	return s;
}

export const frameEvents = (f: Frame): GameEvent[] =>
	f.events.map(([type, x, y, combo, points]) => ({
		type: EVENTS[type] ?? "close",
		x,
		y,
		combo: combo || undefined,
		points: points || undefined,
	}));
