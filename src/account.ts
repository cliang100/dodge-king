// Client side of accounts: the saved session, signing in, and keeping the profile in sync.
import type { Profile } from "./meta/profile";
import { load, save } from "./storage";

const SESSION_KEY = "dodge-king:session";
const SYNC_DELAY_MS = 2000;

export interface Session {
	token: string;
	name: string;
}

function readSession(): Session | null {
	try {
		const s = JSON.parse(load(SESSION_KEY) ?? "null");
		return typeof s?.token === "string" && typeof s?.name === "string"
			? s
			: null;
	} catch {
		return null;
	}
}

let session = readSession();
let timer: ReturnType<typeof setTimeout> | undefined;
let unsynced: Profile | null = null;

export const currentSession = () => session;

export function signOut() {
	session = null;
	unsynced = null;
	clearTimeout(timer);
	save(SESSION_KEY, "");
}

async function call(
	method: string,
	body?: unknown,
	keepalive = false,
): Promise<Record<string, unknown>> {
	const res = await fetch("/api/account", {
		method,
		keepalive,
		headers: {
			"content-type": "application/json",
			...(session ? { authorization: `Bearer ${session.token}` } : {}),
		},
		body: body === undefined ? undefined : JSON.stringify(body),
	});
	const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
	// An expired or revoked session: forget it so the player can sign in again.
	if (res.status === 401 && session && method !== "POST") signOut();
	if (!res.ok)
		throw new Error(
			typeof data.error === "string"
				? data.error
				: "Couldn't reach the account server",
		);
	return data;
}

/** Signs in (or creates the account with this device's progress) and returns the account's profile. */
export async function signIn(
	action: "login" | "signup",
	name: string,
	password: string,
	profile: Profile,
): Promise<Profile> {
	const data = await call("POST", {
		action,
		name,
		password,
		profile: action === "signup" ? profile : undefined,
	});
	session = { token: String(data.token), name: String(data.name) };
	save(SESSION_KEY, JSON.stringify(session));
	return data.profile as Profile;
}

export async function fetchProfile(): Promise<Profile | null> {
	if (!session) return null;
	return (await call("GET")).profile as Profile;
}

/** Saves to the account a moment after the last change, so a burst of changes is one request. */
export function queueSync(p: Profile) {
	if (!session) return;
	unsynced = p;
	clearTimeout(timer);
	timer = setTimeout(flushSync, SYNC_DELAY_MS);
}

/** Sends any pending change now; keepalive lets it finish while the page closes. */
export function flushSync() {
	clearTimeout(timer);
	if (!unsynced || !session) return;
	const profile = unsynced;
	unsynced = null;
	call("PUT", { profile }, true).catch(() => {
		// offline: the local save still has it, and the next change retries
		unsynced ??= profile;
	});
}
