// Client calls for refer-a-friend and feedback.
import type { Feedback } from "./meta/referral";

async function post(url: string, body: unknown) {
	const res = await fetch(url, { method: "POST", body: JSON.stringify(body) });
	const json = await res.json().catch(() => ({}));
	if (!res.ok) throw new Error(json.error ?? `${url} responded ${res.status}`);
	return json;
}

export const reportReferral = (code: string, id: string) =>
	post("/api/referrals", { code, id });

export async function referralCount(code: string): Promise<number> {
	const res = await fetch(`/api/referrals?code=${code}`);
	if (!res.ok) throw new Error(`Referrals responded ${res.status}`);
	return (await res.json()).count;
}

export const sendFeedback = (id: string, feedback: Feedback) =>
	post("/api/feedback", { id, ...feedback });
