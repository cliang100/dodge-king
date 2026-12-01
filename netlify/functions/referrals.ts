import { getStore } from "@netlify/blobs";
import { change, type Store } from "../../src/blobs";
import { isCode, MAX_REFERRALS } from "../../src/meta/referral";
import { isId } from "../../src/versus/rooms";

// shortcut: anyone can report a made-up player id, so rewards are capped per code.
// Tie referrals to real accounts once there's a login.

export const config = {
	path: "/api/referrals",
	rateLimit: { windowLimit: 20, windowSize: 60, aggregateBy: ["ip", "domain"] },
};

const bad = (error: string, status = 400) =>
	Response.json({ error }, { status });

export async function handle(req: Request, store: Store) {
	if (req.method === "GET") {
		const code = new URL(req.url).searchParams.get("code");
		if (!isCode(code)) return bad("Missing code");
		const ids = ((await store.get(`refs/${code}`, { type: "json" })) ??
			[]) as string[];
		return Response.json({ count: ids.length });
	}
	if (req.method !== "POST") return bad("Method not allowed", 405);
	const body = (await req.json().catch(() => null)) as Record<
		string,
		unknown
	> | null;
	const code = body?.code;
	const id = body?.id;
	if (!isCode(code) || !isId(id)) return bad("Invalid referral");
	// Players can't refer themselves: a code is the start of its owner's id.
	if (id.startsWith(code)) return bad("That's your own code");
	try {
		const ids = await change<string[]>(store, `refs/${code}`, (current) => {
			const list = current ?? [];
			return list.includes(id) || list.length >= MAX_REFERRALS
				? null
				: [...list, id];
		});
		return Response.json({ ok: true, counted: ids !== null });
	} catch {
		return bad("Busy, try again", 503);
	}
}

export default async (
	req: Request,
	context: { deploy: { context: string } },
) => {
	const name =
		context.deploy.context === "production" ? "referrals" : "referrals-preview";
	return handle(
		req,
		getStore({ name, consistency: "strong" }) as unknown as Store,
	);
};
