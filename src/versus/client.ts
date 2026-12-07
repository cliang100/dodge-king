import type { Frame } from "./frame";
import type { Room, Seen, Signal } from "./rooms";

export const SEND_EVERY = 0.4;

export interface Match {
	room: Room;
	seen: Record<string, Seen>;
	/** Connection offers and answers sent to us, by sender. */
	signals: Record<string, Signal>;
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
	return {
		room: body.room,
		seen: body.seen ?? {},
		signals: body.signals ?? {},
		offset,
	};
}

const post = (body: unknown) =>
	call({ method: "POST", body: JSON.stringify(body) });

export const join = (
	id: string,
	name: string,
	opts: { code?: string; private?: boolean } = {},
) => post({ action: "join", id, name, ...opts });

export const poll = (room: string, id: string) =>
	call(
		undefined,
		`?room=${encodeURIComponent(room)}&id=${encodeURIComponent(id)}`,
	);

export const send = (room: string, id: string, snap: Frame) =>
	post({ action: "state", room, id, snap });

export async function signal(
	room: string,
	id: string,
	to: string,
	{ kind, sdp }: Signal,
) {
	const res = await fetch("/api/versus", {
		method: "POST",
		body: JSON.stringify({ action: "signal", room, id, to, kind, sdp }),
	});
	if (!res.ok) throw new Error(`Versus responded ${res.status}`);
}

export function leave(room: string, id: string) {
	void fetch("/api/versus", {
		method: "POST",
		body: JSON.stringify({ action: "leave", room, id }),
		keepalive: true,
	}).catch(() => {});
}
