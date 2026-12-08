import { getStore } from "@netlify/blobs";
import { change, type Store } from "../../src/blobs";
import { credentialsError, nameKey } from "../../src/meta/account";
import {
	createProfile,
	type Profile,
	parseProfile,
} from "../../src/meta/profile";
import {
	bearer,
	checkPassword,
	hashPassword,
	readToken,
	sessionSecret,
	signToken,
} from "../../src/server/auth";

export const config = {
	path: "/api/account",
	rateLimit: { windowLimit: 60, windowSize: 60, aggregateBy: ["ip", "domain"] },
};

export interface Account {
	name: string;
	salt: string;
	hash: string;
	profile: Profile;
	/** Wrong passwords in a row; too many locks the account for a while. */
	failed: number;
	lockedUntil: number;
	/** Start time of the last run that posted a score, so each run ticket works once. */
	lastRun?: number;
	/** Set by an admin; banned accounts can't post scores. */
	banned?: boolean;
}

const MAX_FAILS = 5;
const LOCK_MS = 5 * 60 * 1000;

const bad = (error: string, status = 400) =>
	Response.json({ error }, { status });

async function signedIn(
	req: Request,
	store: Store,
	secret: string,
	now: number,
) {
	const user = await readToken(bearer(req), secret, now);
	if (!user) return null;
	const account = (await store.get(nameKey(user), {
		type: "json",
	})) as Account | null;
	return account ? { user, account } : null;
}

export async function handle(
	req: Request,
	store: Store,
	secret: string | undefined,
	now = Date.now(),
) {
	if (!secret) return bad("Accounts aren't set up on this server yet", 503);

	if (req.method === "GET") {
		const me = await signedIn(req, store, secret, now);
		if (!me) return bad("Please sign in again", 401);
		return Response.json({
			name: me.account.name,
			profile: me.account.profile,
		});
	}

	const body = (await req.json().catch(() => null)) as Record<
		string,
		unknown
	> | null;
	if (!body) return bad("Invalid request");

	if (req.method === "PUT") {
		const me = await signedIn(req, store, secret, now);
		if (!me) return bad("Please sign in again", 401);
		const profile = parseProfile(body.profile);
		if (!profile) return bad("Invalid profile");
		try {
			await change<Account>(store, nameKey(me.user), (current) =>
				current ? { ...current, profile } : null,
			);
		} catch {
			return bad("Busy, try again", 503);
		}
		return Response.json({ ok: true });
	}

	if (req.method !== "POST") return bad("Method not allowed", 405);
	const { action, name, password } = body;
	const problem = credentialsError(name, password);
	if (problem || typeof name !== "string" || typeof password !== "string")
		return bad(problem ?? "Invalid request");
	const key = nameKey(name);

	if (action === "signup") {
		// Creating an account keeps whatever progress this device already has.
		const profile =
			body.profile === undefined
				? createProfile(crypto.randomUUID())
				: parseProfile(body.profile);
		if (!profile) return bad("Invalid profile");
		const account: Account = {
			name,
			...(await hashPassword(password)),
			profile,
			failed: 0,
			lockedUntil: 0,
		};
		const { modified } = await store.setJSON(key, account, {
			onlyIfNew: true,
		});
		if (!modified) return bad("That name is taken", 409);
		return Response.json({
			token: await signToken(name.toLowerCase(), secret, now),
			name,
			profile,
		});
	}

	if (action !== "login") return bad("Unknown action");
	const account = (await store.get(key, { type: "json" })) as Account | null;
	if (account && account.lockedUntil > now)
		return bad("Too many wrong passwords. Try again in a few minutes", 429);
	// Hash even for unknown names, so response time doesn't reveal which names exist.
	let ok = false;
	if (account) ok = await checkPassword(password, account.salt, account.hash);
	else await hashPassword(password);
	if (!account || !ok) {
		if (account) {
			await change<Account>(store, key, (current) => {
				if (!current) return null;
				const failed = current.failed + 1;
				return failed >= MAX_FAILS
					? { ...current, failed: 0, lockedUntil: now + LOCK_MS }
					: { ...current, failed };
			}).catch(() => {});
		}
		return bad("Wrong name or password", 401);
	}
	if (account.failed > 0)
		await change<Account>(store, key, (current) =>
			current ? { ...current, failed: 0 } : null,
		).catch(() => {});
	return Response.json({
		token: await signToken(name.toLowerCase(), secret, now),
		name: account.name,
		profile: account.profile,
	});
}

export default async (
	req: Request,
	context: { deploy: { context: string } },
) => {
	// Previews get their own accounts so testing never touches real players.
	const name =
		context.deploy.context === "production" ? "accounts" : "accounts-preview";
	return handle(
		req,
		getStore({ name, consistency: "strong" }) as unknown as Store,
		sessionSecret(),
	);
};
