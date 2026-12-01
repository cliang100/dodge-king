import { getStore } from "@netlify/blobs";
import type { Store } from "../../src/blobs";
import { parseFeedback } from "../../src/meta/referral";
import { isId } from "../../src/versus/rooms";

// Feedback is kept one entry per player in the "feedback" blob store (readable in the Netlify UI).

export const config = {
	path: "/api/feedback",
	rateLimit: { windowLimit: 5, windowSize: 60, aggregateBy: ["ip", "domain"] },
};

export async function handle(req: Request, store: Store, now = Date.now()) {
	if (req.method !== "POST")
		return Response.json({ error: "Method not allowed" }, { status: 405 });
	const body = (await req.json().catch(() => null)) as Record<
		string,
		unknown
	> | null;
	const feedback = parseFeedback(body);
	if (!feedback || !isId(body?.id))
		return Response.json({ error: "Invalid feedback" }, { status: 400 });
	await store.setJSON(`feedback/${body.id}`, { ...feedback, at: now });
	return Response.json({ ok: true });
}

export default async (
	req: Request,
	context: { deploy: { context: string } },
) => {
	const name =
		context.deploy.context === "production" ? "feedback" : "feedback-preview";
	return handle(req, getStore({ name }) as unknown as Store);
};
