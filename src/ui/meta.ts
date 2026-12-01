// Menu screens for progression: upgrades, skins, daily quests, login rewards.
import {
	LOGIN_REWARDS,
	MAX_UPGRADE,
	SKINS,
	UPGRADES,
	type UpgradeId,
	upgradeCost,
} from "../meta/economy";
import { type Profile, questsFor } from "../meta/profile";
import { UPGRADE_ICONS } from "../render/icons";
import { king } from "../render/sprites";
import { gold, icon } from "./panels";
import { button, h } from "./ui";

function header(title: string, p: Profile) {
	return h(
		"div",
		{},
		h("h2", {}, title),
		h("p", {}, "You have ", gold(p.gold)),
	);
}

const back = (onBack: () => void) =>
	button("Back", onBack, { class: "secondary" });

export function upgradesPanel(
	p: Profile,
	onBuy: (id: UpgradeId) => void,
	onBack: () => void,
	/** Just bought: its row plays the level-up animation. */
	bought?: UpgradeId,
) {
	const rows = (Object.keys(UPGRADES) as UpgradeId[]).map((id) => {
		const level = p.upgrades[id];
		const maxed = level >= MAX_UPGRADE;
		const cost = upgradeCost(level);
		const levelBar = h(
			"div",
			{ class: "level-bar", "aria-hidden": "true" },
			...Array.from({ length: MAX_UPGRADE }, (_, i) =>
				h("span", {
					class: i < level ? (i === MAX_UPGRADE - 1 ? "on super" : "on") : "",
				}),
			),
		);
		return h(
			"div",
			{ class: id === bought ? "list-row bought" : "list-row" },
			icon(UPGRADE_ICONS[id]),
			h(
				"div",
				{ class: "list-text" },
				h(
					"strong",
					{},
					`${UPGRADES[id].name} `,
					h("span", { class: "dim" }, `Lv ${level}/${MAX_UPGRADE}`),
				),
				levelBar,
				h("span", { class: "dim" }, UPGRADES[id].effect(level)),
				!maxed &&
					h(
						"span",
						{ class: level === MAX_UPGRADE - 1 ? "dim next-super" : "dim" },
						`Next: ${UPGRADES[id].effect(level + 1)}`,
					),
			),
			button(maxed ? "Max" : `${cost.toLocaleString()} gold`, () => onBuy(id), {
				disabled: maxed || p.gold < cost,
				"aria-label": maxed
					? `${UPGRADES[id].name} maxed`
					: `Upgrade ${UPGRADES[id].name} for ${cost} gold`,
			}),
		);
	});
	return h(
		"div",
		{ class: "panel wide" },
		header("Upgrades", p),
		h(
			"p",
			{ class: "dim" },
			"Permanent. Every level costs more than the last.",
		),
		...rows,
		back(onBack),
	);
}

function skinImage(id: string, colors: Record<string, string>) {
	return h("img", {
		src: king(id, colors).idle.toDataURL(),
		alt: "",
		class: "skin-img",
	});
}

export function skinsPanel(
	p: Profile,
	onSelect: (id: string) => void,
	onBack: () => void,
) {
	return h(
		"div",
		{ class: "panel wide" },
		h("h2", {}, "Skins"),
		h(
			"div",
			{ class: "skins" },
			...SKINS.map((skin) => {
				const open = skin.unlocked(p.stats);
				const selected = p.skin === skin.id;
				return button(
					h(
						"span",
						{},
						skinImage(skin.id, skin.colors),
						h("strong", {}, skin.name),
						h(
							"span",
							{ class: "dim" },
							selected ? "Wearing" : open ? "Unlocked" : skin.unlock,
						),
					),
					() => onSelect(skin.id),
					{
						class: `skin${selected ? " selected" : ""}`,
						disabled: !open,
						"aria-pressed": String(selected),
					},
				);
			}),
		),
		back(onBack),
	);
}

export function questsPanel(
	p: Profile,
	day: string,
	onClaim: (id: string) => void,
	onBack: () => void,
) {
	const quests = questsFor(p, day);
	return h(
		"div",
		{ class: "panel wide" },
		header("Daily quests", p),
		h("p", { class: "dim" }, "New quests every day at midnight."),
		...quests.map((q) => {
			const progress = Math.min(
				q.target,
				Math.floor(p.quests.progress[q.id] ?? 0),
			);
			const claimed = p.quests.claimed.includes(q.id);
			const done = progress >= q.target;
			return h(
				"div",
				{ class: "list-row" },
				h(
					"div",
					{ class: "list-text" },
					h("strong", {}, q.text),
					h("progress", {
						max: q.target,
						value: progress,
						"aria-label": `${progress} of ${q.target}`,
					}),
					h("span", { class: "dim" }, `${progress} / ${q.target}`),
				),
				button(claimed ? "Claimed" : `Claim ${q.gold}`, () => onClaim(q.id), {
					disabled: claimed || !done,
				}),
			);
		}),
		h("h3", {}, "Login streak"),
		h(
			"div",
			{ class: "streak" },
			...LOGIN_REWARDS.map((g, i) => {
				const day = (i % LOGIN_REWARDS.length) + 1;
				const reached =
					((p.login.streak - 1) % LOGIN_REWARDS.length) + 1 >= day;
				return h(
					"span",
					{ class: reached ? "got" : "" },
					h("b", {}, `Day ${day}`),
					String(g),
				);
			}),
		),
		back(onBack),
	);
}

export function loginPanel(streak: number, amount: number, onOk: () => void) {
	return h(
		"div",
		{ class: "panel" },
		h("h2", {}, "Daily reward"),
		h("p", {}, `Day ${streak} in a row`),
		h("p", { class: "big" }, gold(amount)),
		h(
			"p",
			{ class: "dim" },
			"Come back tomorrow to keep the streak. Day 7 pays 500, and 7 days in a row unlocks a skin.",
		),
		button("Collect", onOk),
	);
}
