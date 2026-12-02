import { currentSession } from "./account";
import { qualifies, type Score } from "./scores";

function find<T extends Element>(selector: string): T {
	const el = document.querySelector<T>(selector);
	if (!el) throw new Error(`${selector} is missing from the page`);
	return el;
}

const dialog = find<HTMLDialogElement>("#leaderboard");
const list = find<HTMLOListElement>("#scores");
const form = find<HTMLFormElement>("#submit-score");
const saveButton = find<HTMLButtonElement>("#save");
const status = find<HTMLElement>("#status");

let pending = 0;
let ticket: string | null = null;

/** Gets the server's proof of when this run started; without it the score can't be saved. */
export function startRun() {
	ticket = null;
	const token = currentSession()?.token;
	if (!token) return;
	fetch("/api/scores", {
		method: "POST",
		headers: { authorization: `Bearer ${token}` },
		body: JSON.stringify({ action: "start" }),
	})
		.then((res) => (res.ok ? res.json() : null))
		.then((data: { ticket?: string } | null) => {
			ticket = data?.ticket ?? null;
		})
		.catch(() => {
			// offline: the run still plays, its score just can't go on the board
		});
}

/** Reads the board, or posts `score` under the signed-in account's name. */
async function request(score?: number): Promise<Score[]> {
	const token = currentSession()?.token;
	const res = await fetch(
		"/api/scores",
		score !== undefined && token
			? {
					method: "POST",
					headers: { authorization: `Bearer ${token}` },
					body: JSON.stringify({ score, ticket }),
				}
			: undefined,
	);
	if (!res.ok) throw new Error(`Leaderboard responded ${res.status}`);
	return res.json();
}

function render(scores: Score[]) {
	list.replaceChildren(
		...scores.map(({ name, score }) => {
			const row = document.createElement("li");
			const points = document.createElement("b");
			points.textContent = String(score);
			row.append(name, points);
			return row;
		}),
	);
	status.textContent = scores.length ? "" : "No scores yet";
	const made = qualifies(scores, pending);
	const session = currentSession();
	form.hidden = !made || !session;
	if (made)
		status.textContent = session
			? `You made the top 10 with ${pending}!`
			: `You made the top 10 with ${pending}! Sign in from the menu (Account) to save it.`;
	if (session) saveButton.textContent = `Save as ${session.name}`;
}

function show() {
	if (!dialog.open) dialog.showModal();
}

export async function openLeaderboard() {
	form.hidden = true;
	list.replaceChildren();
	status.textContent = "Loading...";
	show();
	try {
		render(await request());
	} catch {
		status.textContent = "Leaderboard is unavailable right now";
	}
}

export function clearPendingScore() {
	pending = 0;
}

/** Asks for a name if the score makes the board and the player is still on the game over screen. */
export async function offerScore(score: number, stillOver: () => boolean) {
	pending = score;
	try {
		const scores = await request();
		if (!qualifies(scores, score) || !stillOver() || dialog.open) return;
		render(scores);
		show();
		(form.hidden ? find<HTMLButtonElement>("#close") : saveButton).focus();
	} catch {
		// the game stays playable offline
	}
}

form.addEventListener("submit", async (e) => {
	e.preventDefault();
	saveButton.disabled = true;
	try {
		const scores = await request(pending);
		pending = 0;
		render(scores);
		find<HTMLButtonElement>("#close").focus();
	} catch {
		status.textContent = "Couldn't save your score, try again";
	} finally {
		saveButton.disabled = false;
	}
});

find("#close").addEventListener("click", () => dialog.close());

// Capture, so keys pressed in the dialog never reach the game's own key handlers.
window.addEventListener(
	"keydown",
	(e) => {
		if (!dialog.open) return;
		e.stopImmediatePropagation();
		// A key still held from the game shouldn't press the focused button over and over.
		if (e.repeat) e.preventDefault();
	},
	true,
);
