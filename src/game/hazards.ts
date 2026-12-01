import { type Circle, HEIGHT, overlaps, type Rng, WIDTH } from "./world";

export type HazardKind =
	| "arrow"
	| "boulder"
	| "bat"
	| "laser"
	| "splitter"
	| "meteor"
	| "wall";

export interface Hazard extends Circle {
	kind: HazardKind;
	vx: number;
	vy: number;
	ttl: number;
	vertical?: boolean;
	grazed?: boolean;
}

const SPAWN_MARGIN = 30;
const DESPAWN_MARGIN = 60;

const STATS: Record<
	HazardKind,
	{ r: number; speed: number; spread: number; ttl: number }
> = {
	arrow: { r: 5, speed: 230, spread: 0.3, ttl: 8 },
	boulder: { r: 18, speed: 150, spread: 0.8, ttl: 10 },
	bat: { r: 10, speed: 95, spread: 0, ttl: 7 },
	laser: { r: 10, speed: 0, spread: 0, ttl: 0.6 },
	splitter: { r: 26, speed: 120, spread: 0.6, ttl: 3 },
	meteor: { r: 44, speed: 0, spread: 0, ttl: 0.35 },
	wall: { r: 8, speed: 110, spread: 0, ttl: 20 },
};

export const WALL_GAP = 60;

export const speedScale = (level: number) => 1 + 0.12 * (level - 1);
export const hazardInterval = (level: number) =>
	Math.max(0.25, 1.1 * 0.85 ** (level - 1));

const UNLOCK_LEVEL: Record<HazardKind, number> = {
	arrow: 1,
	boulder: 2,
	bat: 3,
	laser: 4,
	splitter: 5,
	meteor: 7,
	wall: 9,
};

// Walls block most of the arena, so they come up less often than the rest.
const WEIGHT: Partial<Record<HazardKind, number>> = { wall: 0.3 };

function pick(kinds: HazardKind[], rng: Rng): HazardKind {
	const weight = (k: HazardKind) => WEIGHT[k] ?? 1;
	let roll = rng() * kinds.reduce((sum, k) => sum + weight(k), 0);
	for (const k of kinds) {
		roll -= weight(k);
		if (roll < 0) return k;
	}
	return kinds[kinds.length - 1] ?? "arrow";
}

export const unlockedKinds = (level: number) =>
	(Object.keys(UNLOCK_LEVEL) as HazardKind[]).filter(
		(k) => level >= UNLOCK_LEVEL[k],
	);

function edgePoint(rng: Rng) {
	const t = rng();
	switch (Math.floor(rng() * 4)) {
		case 0:
			return { x: t * WIDTH, y: -SPAWN_MARGIN };
		case 1:
			return { x: WIDTH + SPAWN_MARGIN, y: t * HEIGHT };
		case 2:
			return { x: t * WIDTH, y: HEIGHT + SPAWN_MARGIN };
		default:
			return { x: -SPAWN_MARGIN, y: t * HEIGHT };
	}
}

/** A hazard of `kind` at (x, y) heading along `angle`. */
export function makeHazard(
	kind: HazardKind,
	x: number,
	y: number,
	angle: number,
	level: number,
): Hazard {
	const { r, speed, ttl } = STATS[kind];
	const v = speed * speedScale(level);
	return {
		kind,
		x,
		y,
		r,
		vx: Math.cos(angle) * v,
		vy: Math.sin(angle) * v,
		ttl,
	};
}

/** A laser along the row or column through `target`. */
export function makeLaser(target: Circle, vertical: boolean): Hazard {
	const { r, ttl } = STATS.laser;
	return {
		kind: "laser",
		x: vertical ? target.x : 0,
		y: vertical ? 0 : target.y,
		r,
		vx: 0,
		vy: 0,
		ttl,
		vertical,
	};
}

/** A meteor that lands where the target is standing now. */
function makeMeteor(target: Circle): Hazard {
	const { r, ttl } = STATS.meteor;
	return { kind: "meteor", x: target.x, y: target.y, r, vx: 0, vy: 0, ttl };
}

/** A wall sweeping across the arena from one side. Its x/y along the wall marks the gap. */
function makeWall(level: number, rng: Rng): Hazard {
	const { r, speed, ttl } = STATS.wall;
	const v = speed * speedScale(level);
	const vertical = rng() < 0.5;
	const forward = rng() < 0.5;
	const span = vertical ? HEIGHT : WIDTH;
	const gap = WALL_GAP + rng() * (span - 2 * WALL_GAP);
	const start = forward
		? -SPAWN_MARGIN
		: (vertical ? WIDTH : HEIGHT) + SPAWN_MARGIN;
	const dir = forward ? 1 : -1;
	return {
		kind: "wall",
		x: vertical ? start : gap,
		y: vertical ? gap : start,
		r,
		vx: vertical ? v * dir : 0,
		vy: vertical ? 0 : v * dir,
		ttl,
		vertical,
	};
}

export function spawnHazard(
	level: number,
	target: Circle,
	rng: Rng,
	allowed: HazardKind[] = unlockedKinds(level),
): Hazard {
	const kind = pick(allowed, rng);
	if (kind === "laser") return makeLaser(target, rng() < 0.5);
	if (kind === "meteor") return makeMeteor(target);
	if (kind === "wall") return makeWall(level, rng);
	const { x, y } = edgePoint(rng);
	const spread = (rng() - 0.5) * STATS[kind].spread;
	const angle = Math.atan2(target.y - y, target.x - x) + spread;
	return makeHazard(kind, x, y, angle, level);
}

export function moveHazard(
	h: Hazard,
	target: Circle,
	level: number,
	dt: number,
) {
	h.ttl -= dt;
	if (h.kind === "bat") {
		const dx = target.x - h.x;
		const dy = target.y - h.y;
		const len = Math.hypot(dx, dy) || 1;
		const v = STATS.bat.speed * speedScale(level);
		h.vx = (dx / len) * v;
		h.vy = (dy / len) * v;
	}
	h.x += h.vx * dt;
	h.y += h.vy * dt;
	if (h.kind === "boulder" || h.kind === "splitter") {
		if ((h.x < h.r && h.vx < 0) || (h.x > WIDTH - h.r && h.vx > 0))
			h.vx = -h.vx;
		if ((h.y < h.r && h.vy < 0) || (h.y > HEIGHT - h.r && h.vy > 0))
			h.vy = -h.vy;
	}
}

export const isSplitting = (h: Hazard) => h.kind === "splitter" && h.ttl <= 0;

export function split(h: Hazard): Hazard[] {
	const { r, ttl } = STATS.boulder;
	return [1, -1].map((side) => ({
		kind: "boulder",
		x: h.x,
		y: h.y,
		r,
		vx: -h.vy * side,
		vy: h.vx * side,
		ttl,
	}));
}

export function hits(c: Circle, h: Hazard, margin = 0) {
	if (h.kind === "wall") {
		// A vertical wall is a column at h.x (moving sideways); a horizontal one, a row at h.y.
		const gap = h.vertical ? Math.abs(c.y - h.y) : Math.abs(c.x - h.x);
		const dist = h.vertical ? Math.abs(c.x - h.x) : Math.abs(c.y - h.y);
		return dist < c.r + h.r + margin && gap > WALL_GAP - c.r - margin;
	}
	if (h.kind !== "laser") return overlaps({ ...c, r: c.r + margin }, h);
	const gap = h.vertical ? Math.abs(c.x - h.x) : Math.abs(c.y - h.y);
	return gap < c.r + h.r + margin;
}

export const isAlive = (h: Hazard) =>
	h.ttl > 0 &&
	h.x > -DESPAWN_MARGIN &&
	h.x < WIDTH + DESPAWN_MARGIN &&
	h.y > -DESPAWN_MARGIN &&
	h.y < HEIGHT + DESPAWN_MARGIN;
