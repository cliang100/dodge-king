// Server-only account helpers: password hashing and signed session tokens.
// Web Crypto only, so it runs in Netlify Functions and tests without extra packages.

// OWASP's current minimum for PBKDF2-HMAC-SHA256.
const ITERATIONS = 600_000;
const TOKEN_DAYS = 90;
const DAY_MS = 24 * 60 * 60 * 1000;
const text = new TextEncoder();

const toB64 = (bytes: Uint8Array) =>
	btoa(String.fromCharCode(...bytes))
		.replaceAll("+", "-")
		.replaceAll("/", "_")
		.replace(/=+$/, "");

const fromB64 = (s: string) =>
	Uint8Array.from(atob(s.replaceAll("-", "+").replaceAll("_", "/")), (c) =>
		c.charCodeAt(0),
	);

async function derive(password: string, salt: Uint8Array) {
	const key = await crypto.subtle.importKey(
		"raw",
		text.encode(password),
		"PBKDF2",
		false,
		["deriveBits"],
	);
	const bits = await crypto.subtle.deriveBits(
		{
			name: "PBKDF2",
			hash: "SHA-256",
			salt: salt as BufferSource,
			iterations: ITERATIONS,
		},
		key,
		256,
	);
	return new Uint8Array(bits);
}

export async function hashPassword(password: string) {
	const salt = crypto.getRandomValues(new Uint8Array(16));
	return { salt: toB64(salt), hash: toB64(await derive(password, salt)) };
}

export async function checkPassword(
	password: string,
	salt: string,
	hash: string,
) {
	const got = await derive(password, fromB64(salt));
	const want = fromB64(hash);
	// Compare every byte so the time taken doesn't hint at how much matched.
	let diff = got.length ^ want.length;
	for (let i = 0; i < want.length; i++) diff |= (got[i] ?? 0) ^ (want[i] ?? 0);
	return diff === 0;
}

const hmacKey = (secret: string) =>
	crypto.subtle.importKey(
		"raw",
		text.encode(secret),
		{ name: "HMAC", hash: "SHA-256" },
		false,
		["sign", "verify"],
	);

/** A token naming the account, signed so it can't be forged, valid for 90 days. */
export async function signToken(user: string, secret: string, now: number) {
	const body = toB64(
		text.encode(JSON.stringify({ u: user, e: now + TOKEN_DAYS * DAY_MS })),
	);
	const sig = await crypto.subtle.sign(
		"HMAC",
		await hmacKey(secret),
		text.encode(body),
	);
	return `${body}.${toB64(new Uint8Array(sig))}`;
}

/** The account a token belongs to, or null if it's forged, malformed or expired. */
export async function readToken(
	token: string | null,
	secret: string,
	now: number,
): Promise<string | null> {
	const [body, sig, extra] = token?.split(".") ?? [];
	if (!body || !sig || extra !== undefined) return null;
	try {
		const ok = await crypto.subtle.verify(
			"HMAC",
			await hmacKey(secret),
			fromB64(sig) as BufferSource,
			text.encode(body),
		);
		if (!ok) return null;
		const { u, e } = JSON.parse(new TextDecoder().decode(fromB64(body)));
		return typeof u === "string" && typeof e === "number" && e > now ? u : null;
	} catch {
		return null;
	}
}

export const bearer = (req: Request) =>
	req.headers.get("authorization")?.match(/^Bearer (\S+)$/)?.[1] ?? null;

/** The session secret from the site's environment variables. */
export const sessionSecret = () =>
	(
		globalThis as {
			Netlify?: { env: { get(key: string): string | undefined } };
		}
	).Netlify?.env.get("SESSION_SECRET");
