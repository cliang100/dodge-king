import { type Circle, HEIGHT, overlaps, type Rng, WIDTH } from "./world";

export type HazardKind = "arrow" | "boulder" | "bat" | "laser" | "splitter";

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
};

export const speedScale = (level: number) => 1 + 0.12 * (level - 1);
export const hazardInterval = (level: number) =>
	Math.max(0.25, 1.1 * 0.85 ** (level - 1));

const UNLOCK_LEVEL: Record<HazardKind, number> = {
	arrow: 1,
	boulder: 2,
	bat: 3,
	laser: 4,
	splitter: 5,
};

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

export function spawnHazard(
	level: number,
	target: Circle,
	rng: Rng,
	allowed: HazardKind[] = unlockedKinds(level),
): Hazard {
	const kind = allowed[Math.floor(rng() * allowed.length)] ?? "arrow";
	if (kind === "laser") return makeLaser(target, rng() < 0.5);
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
