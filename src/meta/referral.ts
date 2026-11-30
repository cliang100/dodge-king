// Refer-a-friend and in-game feedback rules, shared by the client and server functions.

/** Rewarded referrals per player, so made-up reports can't farm gold forever. */
export const MAX_REFERRALS = 10;
export const REFERRAL_GOLD = 200;
export const WELCOME_GOLD = 100;
export const FEEDBACK_GOLD = 100;
export const MAX_FEEDBACK = 500;

/** A player's invite code: the first 8 characters of their id. */
export const codeOf = (id: string) => id.slice(0, 8);

export const isCode = (value: unknown): value is string =>
	typeof value === "string" && /^[0-9a-f]{8}$/.test(value);

export interface Feedback {
	rating: number;
	text: string;
}

export function parseFeedback(value: unknown): Feedback | null {
	if (typeof value !== "object" || value === null) return null;
	const { rating, text } = value as Record<string, unknown>;
	if (
		!Number.isInteger(rating) ||
		(rating as number) < 1 ||
		(rating as number) > 5
	)
		return null;
	if (typeof text !== "string" || text.length > MAX_FEEDBACK) return null;
	return { rating: rating as number, text: text.trim() };
}
