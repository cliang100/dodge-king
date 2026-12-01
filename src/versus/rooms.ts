// Versus rooms: up to 4 players start together on the same seed, and whoever survives longest wins.
// Pure rules shared by the server function and the client.

export const MAX_PLAYERS = 4;
/** Countdown once a second player joins, so a third and fourth can still make it. */
export const START_DELAY = 6000;
/** A room stops taking players this long after it opened. */
export const ROOM_TTL = 90_000;
/** Players who stop sending state for this long count as out. */
export const STALE = 6000;
export const MAX_NAME = 12;

/** Compact snapshot of a player's game for opponents to watch. */
export interface Snap {
	/** Seconds survived. */
	t: number;
	score: number;
	alive: boolean;
	/** King position, rounded. */
	x: number;
	y: number;
	/** Hazards as [kind index, x, y, angle or vertical flag]. */
	hz: [number, number, number, number][];
}

export interface Member {
	id: string;
	name: string;
	joined: number;
}

export interface Room {
	id: string;
	code: string;
	seed: number;
	created: number;
	/** Server time the match starts, once two players are in. */
	startAt: number | null;
	members: Member[];
}

export interface Seen {
	snap: Snap;
	at: number;
}

export function cleanName(value: unknown): string | null {
	if (typeof value !== "string") return null;
	const name = value.trim().replace(/\s+/g, " ");
	if (!name || name.length > MAX_NAME || !/^[\p{L}\p{N} _.-]+$/u.test(name))
		return null;
	return name;
}

export const isId = (value: unknown): value is string =>
	typeof value === "string" && /^[\w-]{8,64}$/.test(value);

export function createRoom(id: string, now: number, rand: () => number): Room {
	const letters = "ABCDEFGHJKLMNPQRSTUVWXYZ";
	let code = "";
	for (let i = 0; i < 4; i++)
		code += letters[Math.floor(rand() * letters.length)];
	return {
		id,
		code,
		seed: Math.floor(rand() * 2 ** 31),
		created: now,
		startAt: null,
		members: [],
	};
}

/** Whether `room` can still take a new player at `now`. */
export function isOpen(room: Room, now: number): boolean {
	if (room.members.length >= MAX_PLAYERS || now - room.created > ROOM_TTL)
		return false;
	return room.startAt === null || room.startAt - now > 1000;
}

/** Adds the player (or refreshes their name) and starts the countdown at two players. */
export function addMember(room: Room, member: Member, now: number): Room {
	const others = room.members.filter((m) => m.id !== member.id);
	const members = [...others, member];
	const startAt =
		room.startAt ?? (members.length >= 2 ? now + START_DELAY : null);
	return { ...room, members, startAt };
}

export function removeMember(room: Room, id: string): Room {
	const members = room.members.filter((m) => m.id !== id);
	return {
		...room,
		members,
		startAt: members.length >= 2 ? room.startAt : null,
	};
}

export function parseSnap(value: unknown): Snap | null {
	if (typeof value !== "object" || value === null) return null;
	const s = value as Record<string, unknown>;
	const num = (v: unknown) => typeof v === "number" && Number.isFinite(v);
	if (
		!num(s.t) ||
		!num(s.score) ||
		!num(s.x) ||
		!num(s.y) ||
		typeof s.alive !== "boolean"
	)
		return null;
	if (!Array.isArray(s.hz) || s.hz.length > 80) return null;
	const hz = s.hz.filter(
		(h): h is [number, number, number, number] =>
			Array.isArray(h) && h.length === 4 && h.every(num),
	);
	return {
		t: s.t as number,
		score: Math.floor(s.score as number),
		alive: s.alive,
		x: s.x as number,
		y: s.y as number,
		hz,
	};
}

export interface Standing {
	id: string;
	name: string;
	time: number;
	score: number;
	alive: boolean;
}

/** Players ordered by time survived; anyone silent for too long counts as out. */
export function standings(
	room: Room,
	seen: Record<string, Seen>,
	now: number,
): Standing[] {
	return room.members
		.map((m) => {
			const s = seen[m.id];
			// Before a player's first update arrives, they get the same grace period from the start.
			const alive = s
				? s.snap.alive && now - s.at < STALE
				: now - (room.startAt ?? now) < STALE;
			return {
				id: m.id,
				name: m.name,
				time: s?.snap.t ?? 0,
				score: s?.snap.score ?? 0,
				alive,
			};
		})
		.sort((a, b) => Number(b.alive) - Number(a.alive) || b.time - a.time);
}

/** The match is over once at most one player is still going, and they've outlasted everyone. */
export function isOver(list: Standing[]): boolean {
	const alive = list.filter((s) => s.alive);
	if (alive.length === 0) return true;
	if (alive.length > 1 || list.length < 2) return false;
	const best = Math.max(...list.filter((s) => !s.alive).map((s) => s.time));
	return (alive[0]?.time ?? 0) > best;
}

export const PLACE_GOLD = [200, 100, 60, 40];
