// Menu screens for the shop, inviting friends and rating the game.

import { MAX_PASSWORD } from "../meta/account";
import {
	FEEDBACK_GOLD,
	MAX_FEEDBACK,
	MAX_REFERRALS,
	REFERRAL_GOLD,
	WELCOME_GOLD,
} from "../meta/referral";
import { gold } from "./panels";
import { button, h } from "./ui";

export const GOLD_PACKS = [
	{ gold: 1_000, price: "$0.99" },
	{ gold: 6_000, price: "$4.99" },
	{ gold: 15_000, price: "$9.99" },
	{ gold: 40_000, price: "$19.99" },
];

const back = (onBack: () => void) =>
	button("Back", onBack, { class: "secondary" });

export function shopPanel(
	have: number,
	status: string,
	onBuy: (pack: number) => void,
	onBack: () => void,
) {
	return h(
		"div",
		{ class: "panel wide" },
		h("h2", {}, "Shop"),
		h("p", {}, "You have ", gold(have)),
		h(
			"div",
			{ class: "cards" },
			...GOLD_PACKS.map((pack, i) =>
				button(
					h(
						"span",
						{},
						h("strong", {}, `${pack.gold.toLocaleString()} gold`),
						h("span", { class: "card-text" }, pack.price),
					),
					() => onBuy(i),
					{ class: "card" },
				),
			),
		),
		h("p", { class: "dim", role: "status" }, status),
		back(onBack),
	);
}

export function invitePanel(
	link: string,
	friends: number | null,
	claimed: number,
	on: {
		copy: () => void;
		share?: () => void;
		claim: () => void;
		back: () => void;
	},
) {
	const ready =
		friends === null ? 0 : Math.min(friends, MAX_REFERRALS) - claimed;
	return h(
		"div",
		{ class: "panel" },
		h("h2", {}, "Invite friends"),
		h(
			"p",
			{},
			`You get ${REFERRAL_GOLD} gold for each friend who plays a run (up to ${MAX_REFERRALS}). They start with ${WELCOME_GOLD} extra.`,
		),
		h("input", {
			value: link,
			readOnly: true,
			"aria-label": "Your invite link",
		}),
		h(
			"div",
			{ class: "row" },
			button("Copy link", on.copy),
			on.share && button("Share", on.share, { class: "secondary" }),
		),
		h(
			"p",
			{ role: "status" },
			friends === null
				? "Checking your invites..."
				: `Friends who joined: ${friends}`,
		),
		button(
			ready > 0
				? `Claim ${ready * REFERRAL_GOLD} gold`
				: "Nothing to claim yet",
			on.claim,
			{
				disabled: ready <= 0,
			},
		),
		back(on.back),
	);
}

export function ratePanel(
	rewarded: boolean,
	status: string,
	onSend: (rating: number, text: string) => void,
	onBack: () => void,
) {
	let rating = 0;
	const stars = [1, 2, 3, 4, 5].map((n) =>
		button("★", () => pick(n), {
			class: "star",
			"aria-label": `${n} star${n > 1 ? "s" : ""}`,
			"aria-pressed": "false",
		}),
	);
	const send = button("Send", () => onSend(rating, note.value), {
		disabled: true,
	});
	function pick(n: number) {
		rating = n;
		for (const [i, star] of stars.entries()) {
			star.classList.toggle("on", i < n);
			star.setAttribute("aria-pressed", String(i < n));
		}
		send.disabled = false;
	}
	const note = h("textarea", {
		maxLength: MAX_FEEDBACK,
		rows: 3,
		placeholder: "What should be better? (optional)",
		"aria-label": "Your feedback",
	});
	return h(
		"div",
		{ class: "panel" },
		h("h2", {}, "Rate Dodge King"),
		h(
			"p",
			{ class: "dim" },
			rewarded
				? "Thanks for your feedback! You can send more any time."
				: `Tell me what you think and get ${FEEDBACK_GOLD} gold, whatever your rating.`,
		),
		h("div", { class: "stars" }, ...stars),
		note,
		send,
		h("p", { class: "dim", role: "status" }, status),
		back(onBack),
	);
}

export interface AccountHandlers {
	onSignIn: (name: string, password: string) => void;
	onSignUp: (name: string, password: string) => void;
	onSignOut: () => void;
	onBack: () => void;
}

/** Sign in or create an account; when signed in, shows the name and a sign-out button. */
export function accountPanel(
	signedInAs: string | null,
	status: string,
	busy: boolean,
	on: AccountHandlers,
	typedName = "",
) {
	if (signedInAs)
		return h(
			"div",
			{ class: "panel" },
			h("h2", {}, "Account"),
			h("p", {}, "Signed in as ", h("strong", {}, signedInAs)),
			h(
				"p",
				{ class: "dim" },
				"Your progress saves to your account, and your best scores can go on the leaderboard.",
			),
			h("p", { class: "dim", role: "status" }, status),
			button("Sign out", on.onSignOut, { class: "secondary" }),
			back(on.onBack),
		);
	const name = h("input", {
		value: typedName,
		placeholder: "Name",
		"aria-label": "Account name",
		autocomplete: "username",
		maxLength: 12,
		autocapitalize: "off",
		spellcheck: false,
	});
	const password = h("input", {
		type: "password",
		placeholder: "Password",
		"aria-label": "Password",
		autocomplete: "current-password",
		maxLength: MAX_PASSWORD,
	});
	return h(
		"div",
		{ class: "panel" },
		h("h2", {}, "Account"),
		h(
			"p",
			{ class: "dim" },
			"Save your progress and play on any device. Creating an account keeps what you have now; signing in loads that account's progress here.",
		),
		name,
		password,
		h(
			"div",
			{ class: "row" },
			button("Sign in", () => on.onSignIn(name.value, password.value), {
				disabled: busy,
			}),
			button("Create account", () => on.onSignUp(name.value, password.value), {
				class: "secondary",
				disabled: busy,
			}),
		),
		h("p", { class: "dim", role: "status" }, status),
		back(on.onBack),
	);
}
