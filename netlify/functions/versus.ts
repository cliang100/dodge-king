import { getStore } from "@netlify/blobs";
import {
	addMember,
	cleanName,
	createRoom,
	isId,
	isOpen,
	parseSnap,
	type Room,
	removeMember,
	type Seen,
} from "../../src/versus/rooms";

// shortcut: polling through Blobs (a request every ~0.4 s per player) is fine for a few
// matches at once; move to WebSockets (e.g. a small Node server) if versus gets popular.

export const config = {
	path: "/api/versus",
	rateLimit: {
		windowLimit: 400,
		windowSize: 60,
		aggregateBy: ["ip", "domain"],
	},
};

/** The subset of the Blobs store this function uses, so tests can pass a fake. */
export interface Store {
	get(key: string, opts: { type: "json" }): Promise<unknown>;
	getWithMetadata(
		key: string,
		opts: { type: "json" },
	): Promise<{ data: unknown; etag?: string } | null>;
	setJSON(
		key: string,
		value: unknown,
		opts?: { onlyIfMatch?: string; onlyIfNew?: boolean },
	): Promise<{ modified: boolean }>;
	list(opts: { prefix: string }): Promise<{ blobs: { key: string }[] }>;
	delete(key: string): Promise<void>;
}

const MAX_TRIES = 6;
const bad = (error: string, status = 400) =>
	Response.json({ error }, { status });

/** Read-modify-write with a conditional save, retried if someone else wrote first. */
async function change(
	store: Store,
	key: string,
	fn: (room: Room) => Room | null,
): Promise<Room | null> {
	for (let i = 0; i < MAX_TRIES; i++) {
		const current = await store.getWithMetadata(key, { type: "json" });
		if (!current) return null;
		const next = fn(current.data as Room);
		if (!next) return null;
		const { modified } = await store.setJSON(
			key,
			next,
			current.etag ? { onlyIfMatch: current.etag } : {},
		);
		if (modified) return next;
	}
	throw new Error("busy");
}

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
	const add = (room: Room) =>
		isOpen(room, now) || room.members.some((m) => m.id === member.id)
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
	for (let i = 0; i < MAX_TRIES; i++) {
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
		const roomId = new URL(req.url).searchParams.get("room");
		if (!isId(roomId)) return bad("Missing room");
		const room = await store.get(`rooms/${roomId}`, { type: "json" });
		if (!room) return bad("No such room", 404);
		return Response.json({ room, seen: await seenIn(store, roomId), now });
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
			const snap = parseSnap(body.snap);
			if (!snap) return bad("Invalid state");
			await store.setJSON(`snaps/${room.id}/${body.id}`, {
				snap,
				at: now,
			} satisfies Seen);
			return Response.json({ room, seen: await seenIn(store, room.id), now });
		}
		if (body.action === "leave") {
			const id = body.id;
			// Leaving after the start keeps the player on the board as out.
			if (room.startAt === null || room.startAt > now)
				await change(store, key, (r) => removeMember(r, id));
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
