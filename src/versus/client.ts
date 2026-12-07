import { type GameState, scoreOf } from "../game/game";
import type { HazardKind } from "../game/hazards";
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
