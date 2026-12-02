import { getStore } from "@netlify/blobs";
import { change, type Store } from "../../src/blobs";
import { nameKey } from "../../src/meta/account";
import {
	addScore,
	maxScoreFor,
	parseScore,
	type Score,
} from "../../src/scores";
import {
	adminKey,
	bearer,
	readRunTicket,
	readToken,
	sameSecret,
	sessionSecret,
	signRunTicket,
} from "../../src/server/auth";
import type { Account } from "./account";

const KEY = "top";
// Survival runs never last close to this; older tickets can't post.
const TICKET_MS = 60 * 60 * 1000;
// Network time between the run starting and the ticket being made.
const SLACK_S = 5;

export const config = {
	path: "/api/scores",
	rateLimit: {
		windowLimit: 30,
		windowSize: 60,
		aggregateBy: ["ip", "domain"],
	},
};

const bad = (error: string, status = 400) =>
	Response.json({ error }, { status });

export async function handle(
	req: Request,
	stores: { scores: Store; accounts: Store },
	secret: string | undefined,
	admin: string | undefined,
	now = Date.now(),
) {
	const board = async () =>
		((await stores.scores.get(KEY, { type: "json" })) as Score[] | null) ?? [];
	const updateBoard = (fn: (scores: Score[]) => Score[]) =>
		change<Score[]>(stores.scores, KEY, (current) => {
			const scores = current ?? [];
			const next = fn(scores);
			return next === scores ? null : next;
		});

	if (req.method === "GET") return Response.json(await board());

	const body = (await req.json().catch(() => null)) as Record<
		string,
		unknown
	> | null;
	if (!body) return bad("Invalid request");

	// Moderation: remove a name from the board, and optionally ban the account.
	if (req.method === "DELETE") {
		const key = req.headers.get("x-admin-key");
		if (!admin || !key || !(await sameSecret(key, admin)))
			return bad("Not allowed", 403);
		if (typeof body.name !== "string") return bad("Invalid name");
		const name = body.name.toLowerCase();
		try {
			await updateBoard((scores) =>
				scores.some((s) => s.name.toLowerCase() === name)
					? scores.filter((s) => s.name.toLowerCase() !== name)
					: scores,
			);
			if (body.ban === true)
				await change<Account>(stores.accounts, nameKey(body.name), (a) =>
					a ? { ...a, banned: true } : null,
				);
		} catch {
			return bad("Busy, try again", 503);
		}
		return Response.json(await board());
	}
	if (req.method !== "POST") return bad("Method not allowed", 405);

	// Scores go up under the signed-in account's name, so nobody can post as someone else.
	const user = secret && (await readToken(bearer(req), secret, now));
	if (!secret || !user) return bad("Sign in to save scores", 401);
	const account = (await stores.accounts.get(nameKey(user), {
		type: "json",
	})) as Account | null;
	if (!account) return bad("Sign in to save scores", 401);
	if (account.banned) return bad("This account can't post scores", 403);

	if (body.action === "start")
		return Response.json({ ticket: await signRunTicket(user, secret, now) });

	// shortcut: the score is still reported by the client; the ticket only rules out scores
	// too big for the time since the run started. Replay checks if it ever gets competitive.
	const entry = parseScore({ name: account.name, score: body.score });
	if (!entry) return bad("Invalid score");
	const ticket = await readRunTicket(body.ticket, secret);
	const age = now - (ticket?.startedAt ?? 0);
	if (!ticket || ticket.user !== user || age < 0 || age > TICKET_MS)
		return bad("Start a new run to save a score");
	if (entry.score > maxScoreFor(age / 1000 + SLACK_S))
		return bad("Invalid score");

	try {
		// One post per run: the ticket must be newer than the last one used.
		const used = await change<Account>(stores.accounts, nameKey(user), (a) =>
			a && ticket.startedAt > (a.lastRun ?? Number.NEGATIVE_INFINITY)
				? { ...a, lastRun: ticket.startedAt }
				: null,
		);
		if (!used) return bad("That run's score is already saved");
		await updateBoard((scores) => addScore(scores, entry));
	} catch {
		return bad("Busy, try again", 503);
	}
	return Response.json(await board());
}

export default async (
	req: Request,
	context: { deploy: { context: string } },
) => {
	// Blobs are shared by all deploys, so keep previews off the real board and accounts.
	const production = context.deploy.context === "production";
	const store = (name: string) =>
		getStore({ name, consistency: "strong" }) as unknown as Store;
	return handle(
		req,
		{
			scores: store(production ? "scores" : "preview"),
			accounts: store(production ? "accounts" : "accounts-preview"),
		},
		sessionSecret(),
		adminKey(),
	);
};
