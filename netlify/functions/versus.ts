import { getStore } from "@netlify/blobs";
import { change, type Store } from "../../src/blobs";
import { parseFrame } from "../../src/versus/frame";
import {
	addMember,
	cleanName,
	createRoom,
	isId,
	isOpen,
	type Room,
	removeMember,
	type Seen,
	type Signal,
} from "../../src/versus/rooms";

// Players connect to each other directly (WebRTC) for live frames; this function hands out
// rooms, passes the connection offers between them, keeps the standings, and relays frames
// every ~0.4 s for anyone whose direct connection fails.
// shortcut: polling through Blobs is fine for a few matches at once; move to WebSockets
// (e.g. a small Node server) if versus gets popular.

export const config = {
	path: "/api/versus",
	rateLimit: {
		windowLimit: 400,
		windowSize: 60,
		aggregateBy: ["ip", "domain"],
	},
};

const JOIN_TRIES = 6;
/** Seconds of clock and network error allowed in a player's reported time. */
const TIME_SLACK = 2;
const MAX_SDP = 20_000;
const bad = (error: string, status = 400) =>
	Response.json({ error }, { status });

async function newRoom(store: Store, now: number, rand: () => number) {
	const room = createRoom(crypto.randomUUID(), now, rand);
	await store.setJSON(`rooms/${room.id}`, room);
	await store.setJSON(`codes/${room.code}`, { id: room.id });
	return room;
}

async function seenIn(store: Store, roomId: string) {
	const { blobs } = await store.list({ prefix: `snaps/${roomId}/` });
	const seen: Record<string, Seen> = {};
	await Promise.all(
		blobs.map(async ({ key }) => {
			const value = (await store.get(key, { type: "json" })) as Seen | null;
			if (value) seen[key.split("/").pop() ?? ""] = value;
		}),
	);
	return seen;
}

/** Connection offers and answers waiting for `id`, by sender. */
async function signalsFor(store: Store, roomId: string, id: string) {
	const prefix = `signals/${roomId}/${id}/`;
	const { blobs } = await store.list({ prefix });
	const signals: Record<string, Signal> = {};
	await Promise.all(
		blobs.map(async ({ key }) => {
			const value = (await store.get(key, { type: "json" })) as Signal | null;
			if (value) signals[key.slice(prefix.length)] = value;
		}),
	);
	return signals;
}

async function join(
	store: Store,
	body: Record<string, unknown>,
	now: number,
	rand: () => number,
) {
	const name = cleanName(body.name);
	if (!isId(body.id) || !name)
		return bad("Use a name with letters, numbers, spaces, or _ . -");
	const member = { id: body.id, name, joined: now };
	// Members can rejoin a full room before the start, but not after: their game would restart
	// at 0 s in a running match, which handed out wins against stale opponents.
	const add = (room: Room | null) =>
		room &&
		(isOpen(room, now) ||
			(room.members.some((m) => m.id === member.id) &&
				(room.startAt === null || room.startAt > now)))
			? addMember(room, member, now)
			: null;

	if (typeof body.code === "string" && body.code) {
		const code = body.code.trim().toUpperCase();
		const ref = (await store.get(`codes/${code}`, { type: "json" })) as {
			id: string;
		} | null;
		const room = ref && (await change(store, `rooms/${ref.id}`, add));
		if (!room) return bad("No open room with that code", 404);
		return Response.json({ room, now });
	}
	if (body.private === true) {
		const room = addMember(await newRoom(store, now, rand), member, now);
		await store.setJSON(`rooms/${room.id}`, room);
		return Response.json({ room, now });
	}
	// Quick match: join the shared open room, or open a new one.
	for (let i = 0; i < JOIN_TRIES; i++) {
		const open = await store.getWithMetadata("open", { type: "json" });
		const ref = open?.data as { id: string } | undefined;
		const room = ref && (await change(store, `rooms/${ref.id}`, add));
		if (room) return Response.json({ room, now });
		const fresh = await newRoom(store, now, rand);
		const { modified } = await store.setJSON(
			"open",
			{ id: fresh.id },
			open?.etag ? { onlyIfMatch: open.etag } : { onlyIfNew: true },
		);
		if (modified) {
			const joined = await change(store, `rooms/${fresh.id}`, add);
			if (joined) return Response.json({ room: joined, now });
		}
	}
	return bad("Busy, try again", 503);
}

export async function handle(
	req: Request,
	store: Store,
	now = Date.now(),
	rand = Math.random,
) {
	if (req.method === "GET") {
		const query = new URL(req.url).searchParams;
		const roomId = query.get("room");
		const id = query.get("id");
		if (!isId(roomId)) return bad("Missing room");
		const room = (await store.get(`rooms/${roomId}`, {
			type: "json",
		})) as Room | null;
		if (!room) return bad("No such room", 404);
		const member = isId(id) && room.members.some((m) => m.id === id);
		return Response.json({
			room,
			seen: await seenIn(store, roomId),
			signals: member ? await signalsFor(store, roomId, id) : {},
			now,
		});
	}
	if (req.method !== "POST") return bad("Method not allowed", 405);
	const body = (await req.json().catch(() => null)) as Record<
		string,
		unknown
	> | null;
	if (!body) return bad("Invalid request");

	try {
		if (body.action === "join") return await join(store, body, now, rand);
		if (!isId(body.room) || !isId(body.id))
			return bad("Missing room or player");
		const key = `rooms/${body.room}`;
		const room = (await store.get(key, { type: "json" })) as Room | null;
		if (!room?.members.some((m) => m.id === body.id))
			return bad("Not in that room", 404);

		if (body.action === "state") {
			const snap = parseFrame(body.snap);
			if (!snap) return bad("Invalid state");
			// Nobody can have survived longer than the match has been running.
			const running = room.startAt === null ? 0 : (now - room.startAt) / 1000;
			if (snap.t > Math.max(0, running) + TIME_SLACK)
				return bad("Invalid state");
			await store.setJSON(`snaps/${room.id}/${body.id}`, {
				snap,
				at: now,
			} satisfies Seen);
			return Response.json({
				room,
				seen: await seenIn(store, room.id),
				signals: await signalsFor(store, room.id, body.id),
				now,
			});
		}
		if (body.action === "signal") {
			const { to, kind, sdp } = body;
			if (!isId(to) || !room.members.some((m) => m.id === to))
				return bad("Not in that room", 404);
			if (kind !== "offer" && kind !== "answer") return bad("Invalid signal");
			if (typeof sdp !== "string" || sdp.length > MAX_SDP)
				return bad("Invalid signal");
			await store.setJSON(`signals/${room.id}/${to}/${body.id}`, {
				kind,
				sdp,
			} satisfies Signal);
			return Response.json({ ok: true });
		}
		if (body.action === "leave") {
			const id = body.id;
			// Leaving after the start keeps the player on the board as out.
			if (room.startAt === null || room.startAt > now)
				await change(store, key, (r: Room | null) => r && removeMember(r, id));
			return Response.json({ ok: true });
		}
		return bad("Unknown action");
	} catch {
		return bad("Busy, try again", 503);
	}
}

export default async (
	req: Request,
	context: { deploy: { context: string } },
) => {
	// Blobs are shared by all deploys, so keep previews apart from production.
	const name =
		context.deploy.context === "production" ? "versus" : "versus-preview";
	return handle(
		req,
		getStore({ name, consistency: "strong" }) as unknown as Store,
	);
};
