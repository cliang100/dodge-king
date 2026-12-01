// Campaign: a roguelike dungeon. Each floor is a handful of connected rooms, one screen each.
// Fights lock the doors until their goal is met; the exit room holds the stairs down.
import type { BossId } from "./boss";
import { type Circle, HEIGHT, type Rng, WIDTH } from "./world";

export type Goal =
	| { kind: "survive"; seconds: number }
	| { kind: "coins"; count: number }
	| { kind: "boss"; boss: BossId };

export type RoomKind = "start" | "fight" | "loot" | "risk" | "exit";
export type Dir = "n" | "e" | "s" | "w";

export interface Room {
	gx: number;
	gy: number;
	kind: RoomKind;
	doors: Dir[];
	/** Rooms with a goal lock their doors until it's met. */
	goal: Goal | null;
	/** Goal met, or for loot rooms, chest opened. */
	cleared: boolean;
	/** Shown on the minimap: visited, or next to a visited room. */
	seen: boolean;
}

export interface Floor {
	depth: number;
	rooms: Room[];
}

export const FLOORS = 6;
export const BOSS_FLOORS: Partial<Record<number, BossId>> = {
	3: "golem",
	6: "bat",
};
/** Risk rooms play this many levels harder than the rest of the floor. */
export const RISK_LEVELS = 3;
export const DOOR_HALF = 48;
export const WALL = 14;
export const STAIRS: Circle = { x: WIDTH / 2, y: HEIGHT / 2, r: 26 };

const STEP: Record<Dir, [number, number]> = {
	n: [0, -1],
	e: [1, 0],
	s: [0, 1],
	w: [-1, 0],
};
export const OPPOSITE: Record<Dir, Dir> = { n: "s", e: "w", s: "n", w: "e" };
const DIRS: Dir[] = ["n", "e", "s", "w"];

export const floorLevel = (depth: number) => depth * 2 - 1;

export const roomLevel = (floor: Floor, room: Room) =>
	floorLevel(floor.depth) + (room.kind === "risk" ? RISK_LEVELS : 0);

/** Gold for clearing a room, paid on top of the usual run gold. */
export function roomReward(depth: number, kind: RoomKind): number {
	if (kind === "risk") return 120 * depth;
	if (kind === "loot") return 50 * depth;
	return 20 * depth;
}

export const roomAt = (f: Floor, gx: number, gy: number) =>
	f.rooms.find((r) => r.gx === gx && r.gy === gy);

export function neighbor(f: Floor, room: Room, dir: Dir) {
	const [dx, dy] = STEP[dir];
	return roomAt(f, room.gx + dx, room.gy + dy);
}

function roomGoal(kind: RoomKind, depth: number, index: number): Goal | null {
	const boss = BOSS_FLOORS[depth];
	switch (kind) {
		case "start":
		case "loot":
			return null;
		case "exit":
			return boss
				? { kind: "boss", boss }
				: { kind: "survive", seconds: 10 + depth };
		case "risk":
			return { kind: "survive", seconds: 12 + depth };
		case "fight":
			return index % 2 === 0
				? { kind: "survive", seconds: 6 + depth }
				: { kind: "coins", count: 3 + depth };
	}
}

/**
 * Grows a tree of rooms out from the start. The farthest room is the exit;
 * dead ends become a loot room and (from floor 2) a risk room.
 */
export function makeFloor(depth: number, rng: Rng): Floor {
	const count = Math.min(9, 4 + depth);
	const floor: Floor = { depth, rooms: [] };
	const start: Room = {
		gx: 0,
		gy: 0,
		kind: "start",
		doors: [],
		goal: null,
		cleared: true,
		seen: true,
	};
	floor.rooms.push(start);
	const dist = new Map<Room, number>([[start, 0]]);
	while (floor.rooms.length < count) {
		const open = floor.rooms.flatMap((room) =>
			DIRS.filter((d) => !neighbor(floor, room, d)).map(
				(d) => [room, d] as const,
			),
		);
		const pick = open[Math.floor(rng() * open.length)];
		if (!pick) break;
		const [from, dir] = pick;
		const [dx, dy] = STEP[dir];
		const room: Room = {
			gx: from.gx + dx,
			gy: from.gy + dy,
			kind: "fight",
			doors: [OPPOSITE[dir]],
			goal: null,
			cleared: false,
			seen: false,
		};
		from.doors.push(dir);
		floor.rooms.push(room);
		dist.set(room, (dist.get(from) ?? 0) + 1);
	}
	const others = floor.rooms.slice(1);
	const exit = others.reduce(
		(far, r) => ((dist.get(r) ?? 0) > (dist.get(far) ?? 0) ? r : far),
		others[0] ?? start,
	);
	exit.kind = "exit";
	const deadEnds = others.filter((r) => r !== exit && r.doors.length === 1);
	if (deadEnds[0]) deadEnds[0].kind = "loot";
	if (deadEnds[1] && depth >= 2) deadEnds[1].kind = "risk";
	for (const [i, room] of others.entries()) {
		room.goal = roomGoal(room.kind, depth, i);
	}
	reveal(floor, start);
	return floor;
}

/** Marks a room visited and its neighbors as seen on the minimap. */
export function reveal(floor: Floor, room: Room) {
	room.seen = true;
	for (const d of room.doors) {
		const next = neighbor(floor, room, d);
		if (next) next.seen = true;
	}
}

export const isLocked = (room: Room) => room.goal !== null && !room.cleared;

/** The door the player is pushing through, if any. */
export function doorAt(
	room: Room,
	p: Circle,
	dx: number,
	dy: number,
): Dir | null {
	if (isLocked(room)) return null;
	const atEdge = 1;
	for (const d of room.doors) {
		const across = d === "n" || d === "s" ? p.x - WIDTH / 2 : p.y - HEIGHT / 2;
		if (Math.abs(across) > DOOR_HALF - p.r / 2) continue;
		if (d === "n" && dy < 0 && p.y <= p.r + atEdge) return d;
		if (d === "s" && dy > 0 && p.y >= HEIGHT - p.r - atEdge) return d;
		if (d === "w" && dx < 0 && p.x <= p.r + atEdge) return d;
		if (d === "e" && dx > 0 && p.x >= WIDTH - p.r - atEdge) return d;
	}
	return null;
}

/** Where the player appears after walking through `dir` into the next room. */
export function entryPoint(dir: Dir, r: number) {
	const inset = r + 30;
	switch (dir) {
		case "n":
			return { x: WIDTH / 2, y: HEIGHT - inset };
		case "s":
			return { x: WIDTH / 2, y: inset };
		case "w":
			return { x: WIDTH - inset, y: HEIGHT / 2 };
		case "e":
			return { x: inset, y: HEIGHT / 2 };
	}
}

export function goalText(goal: Goal): string {
	switch (goal.kind) {
		case "survive":
			return `Survive ${goal.seconds} s`;
		case "coins":
			return `Collect ${goal.count} coins`;
		case "boss":
			return "Defeat the boss";
	}
}
