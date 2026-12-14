import type { Frame } from "./frame";

export const MAX_PLAYERS = 4;
/** Countdown once a second player joins, so a third and fourth can still make it. */
export const START_DELAY = 6000;
export const ROOM_TTL = 90_000;
export const STALE = 6000;
/**
 * Seconds a player's game can fall behind the match clock. Further behind means it's running
 * in slow motion (a struggling device, or throttled on purpose), so they count as out.
 */
export const MAX_LAG = 5;
export const MAX_NAME = 12;

export interface Signal {
	kind: "offer" | "answer";
	sdp: string;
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
	startAt: number | null;
	members: Member[];
}

export interface Seen {
	snap: Frame;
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

export function isOpen(room: Room, now: number): boolean {
	if (room.members.length >= MAX_PLAYERS || now - room.created > ROOM_TTL)
		return false;
	return room.startAt === null || room.startAt - now > 1000;
}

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

export interface Standing {
	id: string;
	name: string;
	time: number;
	score: number;
	alive: boolean;
}

export function standings(
	room: Room,
	seen: Record<
		string,
		{ snap: Pick<Frame, "t" | "score" | "alive">; at: number }
	>,
	now: number,
): Standing[] {
	return room.members
		.map((m) => {
			const s = seen[m.id];
			// Before a player's first update arrives, they get the same grace period from the start.
			const lag = s ? (s.at - (room.startAt ?? s.at)) / 1000 - s.snap.t : 0;
			const alive = s
				? s.snap.alive && now - s.at < STALE && lag < MAX_LAG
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
