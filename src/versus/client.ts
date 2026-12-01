import { type GameState, scoreOf } from "../game/game";
import type { HazardKind } from "../game/hazards";
import type { Rng } from "../game/world";
import type { Room, Seen, Snap } from "./rooms";

export const KINDS: HazardKind[] = [
	"arrow",
	"boulder",
	"bat",
	"laser",
	"splitter",
	// Append only: snapshots send the index.
	"meteor",
	"wall",
];
export const SEND_EVERY = 0.4;

export interface Match {
	room: Room;
	seen: Record<string, Seen>;
	/** Server clock minus ours, in ms. */
	offset: number;
}

async function call(
	init?: RequestInit,
	query = "",
): Promise<Match & { error?: string }> {
	const sent = Date.now();
	const res = await fetch(`/api/versus${query}`, init);
	const body = await res.json().catch(() => ({}));
	if (!res.ok) throw new Error(body.error ?? `Versus responded ${res.status}`);
	// Halfway through the round trip is our best guess of when the server read its clock.
	const offset = body.now - (sent + Date.now()) / 2;
	return { room: body.room, seen: body.seen ?? {}, offset };
}

const post = (body: unknown) =>
	call({ method: "POST", body: JSON.stringify(body) });

export const join = (
	id: string,
	name: string,
	opts: { code?: string; private?: boolean } = {},
) => post({ action: "join", id, name, ...opts });

export const poll = (room: string) =>
	call(undefined, `?room=${encodeURIComponent(room)}`);

export const send = (room: string, id: string, snap: Snap) =>
	post({ action: "state", room, id, snap });

export function leave(room: string, id: string) {
	void fetch("/api/versus", {
		method: "POST",
		body: JSON.stringify({ action: "leave", room, id }),
		keepalive: true,
	}).catch(() => {});
}

/** Same seed, same hazard rolls for everyone in the room. */
export function seeded(seed: number): Rng {
	let a = seed >>> 0;
	return () => {
		a = (a + 0x6d2b79f5) >>> 0;
		let t = a;
		t = Math.imul(t ^ (t >>> 15), t | 1);
		t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
		return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
	};
}

export function toSnap(s: GameState, alive: boolean): Snap {
	return {
		t: Math.round(s.time * 10) / 10,
		score: scoreOf(s),
		alive,
		x: Math.round(s.player.x),
		y: Math.round(s.player.y),
		hz: s.hazards
			.slice(0, 60)
			.map((h) => [
				KINDS.indexOf(h.kind),
				Math.round(h.x),
				Math.round(h.y),
				h.kind === "laser" || h.kind === "wall"
					? Number(!!h.vertical)
					: Math.round(Math.atan2(h.vy, h.vx) * 100) / 100,
			]),
	};
}
