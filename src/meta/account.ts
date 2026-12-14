/** Same length limit as leaderboard names, since account names go on the board. */
export const NAME_PATTERN = /^[A-Za-z0-9_]{3,12}$/;
export const MIN_PASSWORD = 8;
export const MAX_PASSWORD = 128;

export function credentialsError(name: unknown, password: unknown) {
	if (typeof name !== "string" || !NAME_PATTERN.test(name))
		return "Names are 3 to 12 letters, numbers or _";
	if (
		typeof password !== "string" ||
		password.length < MIN_PASSWORD ||
		password.length > MAX_PASSWORD
	)
		return `Passwords need at least ${MIN_PASSWORD} characters`;
	return null;
}

export const nameKey = (name: string) => `users/${name.toLowerCase()}`;
