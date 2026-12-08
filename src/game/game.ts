import { dashCooldown, MAX_UPGRADE, type UpgradeId } from "../meta/economy";
import { type Boss, type BossId, createBoss, hurtBoss, stepBoss } from "./boss";
import {
	doorAt,
	entryPoint,
	FLOORS,
	type Floor,
	floorLevel,
	isLocked,
	makeFloor,
	neighbor,
	type Room,
	reveal,
	roomLevel,
	roomReward,
	STAIRS,
} from "./dungeon";
import {
	type Hazard,
	hazardInterval,
	hits,
	isAlive,
	isSplitting,
	moveHazard,
	spawnHazard,
	split,
} from "./hazards";
import { CHOICE_EVERY, type PerkId, rollPerks } from "./perks";
import { type Circle, HEIGHT, overlaps, type Rng, WIDTH } from "./world";

const PLAYER_SPEED = 260;
const DASH_SPEED = 800;
const DASH_TIME = 0.15;
export const DASH_COOLDOWN = dashCooldown(0);
export const LEVEL_TIME = 15;
/** Length of one fixed step of the rules (120 per second). */
export const TICK = 1 / 120;
export const COIN_POINTS = 50;
const COMBO_WINDOW = 2;
const MAX_COMBO = 5;
const NEAR_MISS_RANGE = 14;
export const NEAR_MISS_POINTS = 25;
const PICKUP_INTERVAL = 2.5;
const MAX_PICKUPS = 3;
const POWER_UP_CHANCE = 0.2;
const MAGNET_TIME = 6;
const MAGNET_PULL = 320;
const SLOW_TIME = 5;
const SLOW_FACTOR = 0.5;
const SUPER_SLOW_FACTOR = 0.3;
const BOMB_SAFE_TIME = 1.5;
export const WARNING_TIME = 0.7;
/** Stairs wait a moment after the exit room clears, so nobody falls down them by accident. */
const STAIRS_DELAY = 1;
const SQUIRE_ORBIT = 42;
const SQUIRE_SPIN = 3;
const SQUIRE_COOLDOWN = 5;
/** Hazards small enough for the squire to swat away. */
const SWATTABLE = new Set(["arrow", "boulder", "bat", "splitter"]);

export interface Player extends Circle {
	/** Hits the shield can still block: 1, or 2 with a maxed shield upgrade. */
	shield: number;
	invulnerable: number;
	moving: boolean;
	dir: { x: number; y: number };
	dashTime: number;
	dashCooldown: number;
}

export type PowerUp = "shield" | "magnet" | "slow" | "bomb";

export interface Pickup extends Circle {
	kind: "coin" | "orb" | "chest" | PowerUp;
	ttl: number;
}

export interface Input {
	dx: number;
	dy: number;
	dash: boolean;
}

export interface Warning {
	hazard: Hazard;
	delay: number;
}

export interface GameEvent {
	type:
		| Pickup["kind"]
		| "block"
		| "hit"
		| "level"
		| "dash"
		| "split"
		| "close"
		| "choice"
		| "bossHit"
		| "win"
		| "door"
		| "boss"
		| "clear"
		| "floor"
		| "squire"
		| "swat"
		| "bossDown";
	x: number;
	y: number;
	combo?: number;
	points?: number;
}

export type Upgrades = Record<UpgradeId, number>;

export interface GameOptions {
	upgrades?: Upgrades;
	/** Offer perk cards every few levels (survival only). */
	perks?: boolean;
	/** Start a dungeon run (campaign) on this floor. */
	floor?: Floor;
}

/** Counted for daily quests and rewards. */
export interface RunCounters {
	coins: number;
	closeCalls: number;
	powerUps: number;
	dashes: number;
}

export interface DungeonRun {
	floor: Floor;
	room: Room;
	/** Seconds since entering the room, or since clearing it. */
	roomTime: number;
	roomCoins: number;
	/** Gold from cleared rooms and chests, paid at the end of the run. */
	found: number;
	/** Seconds spent in locked rooms. Run gold pays for this, not idle time in safe rooms. */
	fightTime: number;
	floorsCleared: number;
	bosses: BossId[];
	/** Companion found in the first chest: circles the king and swats a hazard now and then. */
	squire: { angle: number; cooldown: number } | null;
}

/** Where the squire is right now. */
export function squireAt(s: GameState): Circle | null {
	const sq = s.dungeon?.squire;
	if (!sq) return null;
	return {
		x: s.player.x + Math.cos(sq.angle) * SQUIRE_ORBIT,
		y: s.player.y + Math.sin(sq.angle) * SQUIRE_ORBIT,
		r: 10,
	};
}

export interface GameState {
	time: number;
	level: number;
	bonus: number;
	combo: number;
	comboTimer: number;
	player: Player;
	hazards: Hazard[];
	warnings: Warning[];
	pickups: Pickup[];
	hazardTimer: number;
	pickupTimer: number;
	magnet: number;
	slow: number;
	upgrades: Upgrades;
	perks: PerkId[];
	offerPerks: boolean;
	/** Perk cards on screen; the game waits until one is picked. */
	choice: PerkId[] | null;
	counters: RunCounters;
	dungeon: DungeonRun | null;
	boss: Boss | null;
	orbTimer: number;
	won: boolean;
}

const NO_UPGRADES: Upgrades = {
	shield: 0,
	magnet: 0,
	slow: 0,
	bomb: 0,
	dash: 0,
};

const ORB_INTERVAL = 4;

export function createGame(options: GameOptions = {}): GameState {
	const floor = options.floor;
	const start = floor?.rooms[0];
	return {
		time: 0,
		level: floor ? floorLevel(floor.depth) : 1,
		bonus: 0,
		combo: 0,
		comboTimer: 0,
		player: {
			x: WIDTH / 2,
			y: HEIGHT / 2,
			r: 14,
			shield: 0,
			invulnerable: 0,
			moving: false,
			dir: { x: 0, y: -1 },
			dashTime: 0,
			dashCooldown: 0,
		},
		hazards: [],
		warnings: [],
		pickups: [],
		hazardTimer: 1,
		pickupTimer: PICKUP_INTERVAL,
		magnet: 0,
		slow: 0,
		upgrades: options.upgrades ?? NO_UPGRADES,
		perks: [],
		offerPerks: options.perks ?? false,
		choice: null,
		counters: { coins: 0, closeCalls: 0, powerUps: 0, dashes: 0 },
		dungeon:
			floor && start
				? {
						floor,
						room: start,
						roomTime: 0,
						roomCoins: 0,
						found: 0,
						fightTime: 0,
						floorsCleared: 0,
						bosses: [],
						squire: null,
					}
				: null,
		boss: null,
		orbTimer: 2,
		won: false,
	};
}

/** How far along the current room's goal is, from 0 to 1. */
export function goalProgress(s: GameState): number {
	const d = s.dungeon;
	const goal = d?.room.goal;
	if (!d || !goal) return 0;
	switch (goal.kind) {
		case "survive":
			return Math.min(1, d.roomTime / goal.seconds);
		case "coins":
			return Math.min(1, d.roomCoins / goal.count);
		case "boss":
			return s.boss ? 1 - s.boss.hp / s.boss.maxHp : 1;
	}
}

function win(s: GameState, events: GameEvent[]) {
	s.won = true;
	s.hazards = [];
	s.warnings = [];
	events.push({ type: "win", x: s.player.x, y: s.player.y });
}

function enterRoom(
	s: GameState,
	d: DungeonRun,
	room: Room,
	events: GameEvent[],
) {
	d.room = room;
	d.roomTime = 0;
	d.roomCoins = 0;
	s.hazards = [];
	s.warnings = [];
	s.pickups = [];
	s.boss = null;
	s.hazardTimer = 1;
	s.pickupTimer = PICKUP_INTERVAL;
	s.level = roomLevel(d.floor, room);
	reveal(d.floor, room);
	if (room.kind === "loot" && !room.cleared)
		s.pickups.push({
			kind: "chest",
			x: STAIRS.x,
			y: STAIRS.y,
			r: 16,
			ttl: Number.POSITIVE_INFINITY,
		});
	if (room.goal?.kind === "boss" && !room.cleared) {
		s.boss = createBoss(room.goal.boss);
		s.orbTimer = 2;
		events.push({ type: "boss", x: s.boss.x, y: s.boss.y });
	}
}

function clearRoom(s: GameState, d: DungeonRun, events: GameEvent[]) {
	const reward = roomReward(d.floor.depth, d.room.kind);
	d.room.cleared = true;
	d.roomTime = 0;
	d.found += reward;
	s.hazards = [];
	s.warnings = [];
	events.push({ type: "clear", x: s.player.x, y: s.player.y, points: reward });
	if (s.boss) {
		d.bosses.push(s.boss.id);
		events.push({ type: "bossDown", x: s.boss.x, y: s.boss.y });
		s.boss = null;
	}
}

/** Down the stairs: a new floor and a power pick, or the end of the dungeon. */
function descend(s: GameState, d: DungeonRun, events: GameEvent[], rng: Rng) {
	d.floorsCleared++;
	if (d.floor.depth >= FLOORS) {
		win(s, events);
		return;
	}
	d.floor = makeFloor(d.floor.depth + 1, rng);
	const start = d.floor.rooms[0];
	if (start) enterRoom(s, d, start, events);
	s.player.x = STAIRS.x;
	s.player.y = STAIRS.y;
	events.push({ type: "floor", x: s.player.x, y: s.player.y });
	s.choice = rollPerks(rng, ownedOnce(s));
	events.push({ type: "choice", x: s.player.x, y: s.player.y });
}

/** One-shot protections that shouldn't be offered while the player still has one. */
const ownedOnce = (s: GameState): PerkId[] => [
	...(s.player.shield > 0 ? (["guard"] as const) : []),
	...(s.perks.includes("secondWind") ? (["secondWind"] as const) : []),
];

const stacks = (s: GameState, perk: PerkId) =>
	s.perks.filter((p) => p === perk).length;

// Upgrade levels and perks combined into the numbers the rules use.
export const dashMax = (s: GameState) =>
	dashCooldown(s.upgrades.dash) * 0.8 ** stacks(s, "quickDash");
export const magnetRange = (s: GameState) =>
	(220 + 10 * s.upgrades.magnet) * (1 + 0.5 * stacks(s, "bigMagnet"));
const magnetTime = (s: GameState) =>
	MAGNET_TIME + 0.5 * s.upgrades.magnet + 4 * stacks(s, "bigMagnet");
const slowTime = (s: GameState) => SLOW_TIME + 0.4 * s.upgrades.slow;
const safeTime = (s: GameState) => 1 + 0.15 * s.upgrades.shield;
const maxed = (s: GameState, id: UpgradeId) => s.upgrades[id] === MAX_UPGRADE;
const shieldHits = (s: GameState) => (maxed(s, "shield") ? 2 : 1);
const slowFactor = (s: GameState) =>
	maxed(s, "slow") ? SUPER_SLOW_FACTOR : SLOW_FACTOR;
const playerSpeed = (s: GameState) =>
	PLAYER_SPEED * (1 + 0.12 * stacks(s, "swift"));
const powerUpChance = (s: GameState) =>
	Math.min(0.6, POWER_UP_CHANCE * (1 + stacks(s, "lucky")));
const hazardPace = (s: GameState) => 0.9 ** stacks(s, "heavyAir");

export function choosePerk(s: GameState, perk: PerkId) {
	if (!s.choice?.includes(perk)) return;
	s.choice = null;
	s.perks.push(perk);
	if (perk === "guard") s.player.shield = shieldHits(s);
}

export const levelAt = (time: number) => 1 + Math.floor(time / LEVEL_TIME);
export const scoreOf = (s: GameState) => Math.floor(s.time * 10) + s.bonus;

const clamp = (v: number, min: number, max: number) =>
	Math.min(max, Math.max(min, v));

function movePlayer(s: GameState, input: Input, dt: number): boolean {
	const p = s.player;
	p.invulnerable = Math.max(0, p.invulnerable - dt);
	p.dashCooldown = Math.max(0, p.dashCooldown - dt);
	const dashed = input.dash && p.dashCooldown === 0;
	if (dashed) {
		p.dashTime = DASH_TIME;
		p.dashCooldown = dashMax(s);
	}

	const moveLen = Math.hypot(input.dx, input.dy);
	if (p.dashTime > 0) {
		p.dashTime -= dt;
		p.x += p.dir.x * DASH_SPEED * dt;
		p.y += p.dir.y * DASH_SPEED * dt;
	} else if (moveLen > 0) {
		const k = (playerSpeed(s) * dt) / moveLen;
		p.x += input.dx * k;
		p.y += input.dy * k;
	}
	if (moveLen > 0) p.dir = { x: input.dx / moveLen, y: input.dy / moveLen };
	p.moving = moveLen > 0 || p.dashTime > 0;
	p.x = clamp(p.x, p.r, WIDTH - p.r);
	p.y = clamp(p.y, p.r, HEIGHT - p.r);
	return dashed;
}

const isActive: Record<PowerUp, (s: GameState) => boolean> = {
	shield: (s) => s.player.shield > 0,
	magnet: (s) => s.magnet > 0,
	slow: (s) => s.slow > 0,
	bomb: () => false,
};

function spawnOrb(rng: Rng): Pickup {
	const m = 60;
	return {
		kind: "orb",
		x: m + rng() * (WIDTH - 2 * m),
		y: HEIGHT * 0.4 + rng() * (HEIGHT * 0.6 - m),
		r: 12,
		ttl: 8,
	};
}

function spawnPickup(s: GameState, rng: Rng): Pickup | null {
	if (s.pickups.length >= MAX_PICKUPS) return null;
	const options = (Object.keys(isActive) as PowerUp[]).filter(
		(k) => !isActive[k](s) && !s.pickups.some((p) => p.kind === k),
	);
	const powerUp =
		rng() < powerUpChance(s)
			? options[Math.floor(rng() * options.length)]
			: null;
	const m = 40;
	return {
		kind: powerUp ?? "coin",
		x: m + rng() * (WIDTH - 2 * m),
		y: m + rng() * (HEIGHT - 2 * m),
		r: 10,
		ttl: 6,
	};
}

function pullPickups(s: GameState, dt: number) {
	const to = s.player;
	const range = magnetRange(s);
	const pullsPowerUps = maxed(s, "magnet");
	for (const p of s.pickups) {
		const dx = to.x - p.x;
		const dy = to.y - p.y;
		const dist = Math.hypot(dx, dy);
		const pulled =
			p.kind === "coin" ||
			(pullsPowerUps && p.kind !== "orb" && p.kind !== "chest");
		if (!pulled || dist > range || dist === 0) continue;
		const step = Math.min(dist, MAGNET_PULL * dt);
		p.x += (dx / dist) * step;
		p.y += (dy / dist) * step;
	}
}

function collect(s: GameState, p: Pickup): GameEvent {
	const event: GameEvent = { type: p.kind, x: p.x, y: p.y };
	if (p.kind === "coin") s.counters.coins++;
	else if (p.kind !== "orb" && p.kind !== "chest") s.counters.powerUps++;
	if (p.kind === "coin" && s.dungeon) s.dungeon.roomCoins++;
	switch (p.kind) {
		case "orb":
			break;
		case "chest": {
			const d = s.dungeon;
			if (!d) break;
			const reward = roomReward(d.floor.depth, "loot");
			d.found += reward;
			d.room.cleared = true;
			event.points = reward;
			if (!d.squire) d.squire = { angle: 0, cooldown: 0 };
			break;
		}
		case "coin": {
			s.combo = s.comboTimer > 0 ? Math.min(MAX_COMBO, s.combo + 1) : 1;
			s.comboTimer = COMBO_WINDOW;
			const points = COIN_POINTS * s.combo * (1 + stacks(s, "goldRush"));
			s.bonus += points;
			event.combo = s.combo;
			event.points = points;
			break;
		}
		case "shield":
			s.player.shield = shieldHits(s);
			break;
		case "magnet":
			s.magnet = magnetTime(s);
			break;
		case "slow":
			s.slow = slowTime(s);
			break;
		case "bomb":
			s.bonus += 10 * s.upgrades.bomb * s.hazards.length;
			s.hazards = [];
			s.warnings = [];
			if (maxed(s, "bomb"))
				s.player.invulnerable = Math.max(s.player.invulnerable, BOMB_SAFE_TIME);
			break;
	}
	return event;
}

const STILL: Input = { dx: 0, dy: 0, dash: false };

/**
 * Moves the king along his heading and hazards along their paths, with no spawns, pickups or
 * hits: keeps an opponent's view moving smoothly between the frames they send.
 */
export function coast(s: GameState, dt: number) {
	const p = s.player;
	s.time += dt;
	movePlayer(
		s,
		p.moving ? { dx: p.dir.x, dy: p.dir.y, dash: false } : STILL,
		dt,
	);
	const worldDt = s.slow > 0 ? dt * slowFactor(s) : dt;
	for (const h of s.hazards) moveHazard(h, p, s.level, worldDt * hazardPace(s));
	// Drop what runs out between frames, as update does: the renderer can't draw a negative age.
	s.hazards = s.hazards.filter(isAlive);
	for (const w of s.warnings) w.delay = Math.max(0, w.delay - worldDt);
	s.pickups = s.pickups.filter((k) => {
		k.ttl -= dt;
		return k.ttl > 0;
	});
	s.magnet = Math.max(0, s.magnet - dt);
	s.slow = Math.max(0, s.slow - dt);
	s.comboTimer = Math.max(0, s.comboTimer - dt);
}

export function update(
	s: GameState,
	input: Input,
	dt: number,
	rng: Rng = Math.random,
): GameEvent[] {
	const events: GameEvent[] = [];
	const { player } = s;
	if (s.choice || s.won) return events;

	s.time += dt;
	const d = s.dungeon;
	// Survival levels up over time; dungeon floors set their own level.
	const level = d ? s.level : levelAt(s.time);
	if (level > s.level) {
		s.level = level;
		events.push({ type: "level", x: player.x, y: player.y });
		if (s.offerPerks && level % CHOICE_EVERY === 0) {
			s.choice = rollPerks(rng, ownedOnce(s));
			events.push({ type: "choice", x: player.x, y: player.y });
		}
	}

	if (movePlayer(s, input, dt)) {
		s.counters.dashes++;
		events.push({ type: "dash", x: player.x, y: player.y });
	}

	if (d) {
		d.roomTime += dt;
		const dir = doorAt(d.room, player, input.dx, input.dy);
		const next = dir && neighbor(d.floor, d.room, dir);
		if (dir && next) {
			enterRoom(s, d, next, events);
			Object.assign(player, entryPoint(dir, player.r));
			events.push({ type: "door", x: player.x, y: player.y });
			return events;
		}
		const stairsOpen =
			d.room.kind === "exit" && d.room.cleared && d.roomTime > STAIRS_DELAY;
		if (stairsOpen && overlaps(player, STAIRS)) {
			descend(s, d, events, rng);
			return events;
		}
	}
	// Outside a locked dungeon room nothing attacks.
	const active = !d || isLocked(d.room);
	if (d && active) d.fightTime += dt;

	// Slow-time affects everything except the player.
	const worldDt = s.slow > 0 ? dt * slowFactor(s) : dt;
	s.slow = Math.max(0, s.slow - dt);

	for (const w of s.warnings) w.delay -= worldDt;
	for (const w of s.warnings) if (w.delay <= 0) s.hazards.push(w.hazard);
	s.warnings = s.warnings.filter((w) => w.delay > 0);

	if (s.boss) {
		const shots = stepBoss(s.boss, player, s.level, worldDt, rng);
		s.hazards.push(...shots.hazards);
		for (const hazard of shots.lasers)
			s.warnings.push({ hazard, delay: WARNING_TIME });
		s.orbTimer -= dt;
		if (s.orbTimer <= 0 && !s.pickups.some((p) => p.kind === "orb")) {
			s.pickups.push(spawnOrb(rng));
			s.orbTimer = ORB_INTERVAL;
		}
	} else if (active) {
		s.hazardTimer -= worldDt;
		if (s.hazardTimer <= 0) {
			const hazard = spawnHazard(s.level, player, rng);
			s.warnings.push({ hazard, delay: WARNING_TIME });
			s.hazardTimer += hazardInterval(s.level);
		}
	}

	if (active) s.pickupTimer -= dt;
	if (s.pickupTimer <= 0) {
		const pickup = spawnPickup(s, rng);
		if (pickup) s.pickups.push(pickup);
		s.pickupTimer += PICKUP_INTERVAL;
	}

	const hazardDt = worldDt * hazardPace(s);
	for (const h of s.hazards) moveHazard(h, player, s.level, hazardDt);
	const splitting = s.hazards.filter(isSplitting);
	for (const h of splitting) events.push({ type: "split", x: h.x, y: h.y });
	s.hazards = [...s.hazards.filter(isAlive), ...splitting.flatMap(split)];

	s.comboTimer = Math.max(0, s.comboTimer - dt);
	s.magnet = Math.max(0, s.magnet - dt);
	if (s.magnet > 0) pullPickups(s, dt);

	const hadSquire = !!d?.squire;
	s.pickups = s.pickups.filter((p) => {
		p.ttl -= dt;
		if (!overlaps(player, p)) return p.ttl > 0;
		events.push(collect(s, p));
		if (p.kind === "orb" && s.boss) {
			events.push({ type: "bossHit", x: s.boss.x, y: s.boss.y });
			hurtBoss(s.boss);
		}
		return false;
	});
	if (d?.squire && !hadSquire)
		events.push({ type: "squire", x: player.x, y: player.y });
	const squire = squireAt(s);
	if (d?.squire && squire) {
		d.squire.angle += SQUIRE_SPIN * dt;
		d.squire.cooldown = Math.max(0, d.squire.cooldown - dt);
		const target = s.hazards.find(
			(h) => SWATTABLE.has(h.kind) && overlaps(squire, h),
		);
		if (target && d.squire.cooldown === 0) {
			s.hazards = s.hazards.filter((h) => h !== target);
			d.squire.cooldown = SQUIRE_COOLDOWN;
			events.push({ type: "swat", x: target.x, y: target.y });
		}
	}
	if (d && isLocked(d.room) && goalProgress(s) >= 1) {
		clearRoom(s, d, events);
		return events;
	}

	// Dashing is just a fast move; only a maxed dash upgrade passes through hazards.
	const phasing = player.dashTime > 0 && maxed(s, "dash");
	if (player.invulnerable > 0 || phasing) return events;
	const hit = s.hazards.find((h) => hits(player, h));
	const touchedBoss = s.boss !== null && overlaps(player, s.boss);
	if (!hit && !touchedBoss) {
		for (const h of s.hazards) {
			if (h.grazed || !hits(player, h, NEAR_MISS_RANGE)) continue;
			h.grazed = true;
			s.bonus += NEAR_MISS_POINTS;
			s.counters.closeCalls++;
			events.push({ type: "close", x: player.x, y: player.y });
		}
		return events;
	}
	const secondWind = s.perks.indexOf("secondWind");
	if (player.shield > 0 || secondWind >= 0) {
		if (player.shield > 0) player.shield--;
		else s.perks.splice(secondWind, 1);
		player.invulnerable = safeTime(s);
		s.hazards = s.hazards.filter((h) => h !== hit);
		events.push({ type: "block", x: player.x, y: player.y });
	} else {
		events.push({ type: "hit", x: player.x, y: player.y });
	}
	return events;
}
