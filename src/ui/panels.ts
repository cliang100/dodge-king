import { goalText, type Stage } from "../game/campaign";
import { PERKS, type PerkId, perkSummary } from "../game/perks";
import type { RunResult } from "../meta/profile";
import { iconUrl } from "../render/icons";
import type { Sprite } from "../render/sprites";
import { button, h } from "./ui";

export const gold = (amount: number) =>
	h("span", { class: "gold" }, `${amount.toLocaleString()} gold`);

export interface MenuItem {
	label: string;
	action: () => void;
	badge?: string | false;
	hint?: string;
	icon?: Sprite;
}

export function menuPanel(
	goldAmount: number,
	items: MenuItem[],
	footer: MenuItem[],
) {
	return h(
		"div",
		{ class: "panel menu" },
		h("div", { class: "menu-gold" }, gold(goldAmount)),
		h(
			"nav",
			{ class: "menu-list", "aria-label": "Main menu" },
			...items.map((item) =>
				button(itemLabel(item), item.action, { title: item.hint }),
			),
		),
		h(
			"div",
			{ class: "menu-footer" },
			...footer.map((item) =>
				button(itemLabel(item), item.action, { class: "small" }),
			),
		),
	);
}

export const icon = (sprite: Sprite) =>
	h("img", { class: "icon", src: iconUrl(sprite), alt: "" });

function itemLabel(item: MenuItem) {
	return h(
		"span",
		{ class: "item-label" },
		item.icon && icon(item.icon),
		h("span", {}, item.label),
		item.badge && h("span", { class: "badge" }, item.badge),
	);
}

const TYPE_MS = 28;

/**
 * Boss cutscene: a text box that types out each line with voice blips.
 * The first press finishes the line; the next one moves on.
 */
export function introPanel(
	name: string,
	lines: string[],
	onBlip: () => void,
	onDone: () => void,
) {
	const text = h("p", { class: "intro-text", "aria-live": "polite" });
	const next = button("Next", advance, { autofocus: true });
	const skip = button("Skip", finish, { class: "small secondary" });
	let line = -1;
	let shown = 0;
	let timer: ReturnType<typeof setInterval> | undefined;

	function finish() {
		clearInterval(timer);
		onDone();
	}

	function advance() {
		const current = lines[line] ?? "";
		if (line >= 0 && shown < current.length) {
			shown = current.length;
			text.textContent = current;
			return;
		}
		line++;
		if (line >= lines.length) return finish();
		next.textContent = line === lines.length - 1 ? "Fight!" : "Next";
		shown = 0;
		text.textContent = "";
		clearInterval(timer);
		timer = setInterval(() => {
			const full = lines[line] ?? "";
			if (shown >= full.length || !text.isConnected) {
				clearInterval(timer);
				return;
			}
			shown++;
			text.textContent = full.slice(0, shown);
			if (shown % 2 === 1 && full[shown - 1] !== " ") onBlip();
		}, TYPE_MS);
	}

	advance();
	return h(
		"div",
		{ class: "panel intro" },
		h("h3", { class: "intro-name" }, name),
		text,
		h("div", { class: "row" }, skip, next),
	);
}

export function pausePanel(onResume: () => void, onQuit: () => void) {
	return h(
		"div",
		{ class: "panel" },
		h("h2", {}, "Paused"),
		button("Resume", onResume),
		button("Quit to menu", onQuit, { class: "secondary" }),
		h("p", { class: "dim" }, "Quitting ends the run without a reward."),
	);
}

export interface ResultsView {
	title: string;
	lines: string[];
	result: RunResult;
	extra?: string[];
	body?: Node;
	again: string;
	onAgain: () => void;
	menu?: string;
	onMenu: () => void;
}

export function resultsPanel(v: ResultsView) {
	return h(
		"div",
		{ class: "panel" },
		h("h2", {}, v.title),
		...v.lines.map((line) => h("p", {}, line)),
		v.result.newBest && h("p", { class: "highlight" }, "New best!"),
		h("p", {}, "Earned ", gold(v.result.gold)),
		...v.result.milestones.map(([s, g]) =>
			h(
				"p",
				{ class: "highlight" },
				`Survived ${s} s for the first time: +${g} gold`,
			),
		),
		v.body,
		...(v.extra ?? []).map((line) => h("p", { class: "highlight" }, line)),
		h(
			"div",
			{ class: "row" },
			button(v.again, v.onAgain),
			button(v.menu ?? "Menu", v.onMenu, { class: "secondary" }),
		),
	);
}

export function stagePanel(
	stage: Stage,
	firstClear: boolean,
	onPlay: () => void,
	onBack: () => void,
) {
	return h(
		"div",
		{ class: "panel" },
		h("h2", {}, stage.name),
		h("p", {}, stage.text),
		h("p", { class: "highlight" }, goalText(stage.goal)),
		h(
			"p",
			{},
			firstClear ? "First clear: " : "Replay: ",
			gold(firstClear ? stage.gold : 0),
			firstClear ? "" : " bonus (run gold still counts)",
		),
		h(
			"div",
			{ class: "row" },
			button("Play", onPlay),
			button("Back", onBack, { class: "secondary" }),
		),
	);
}

export function choicePanel(
	level: number,
	owned: PerkId[],
	perks: PerkId[],
	onPick: (perk: PerkId) => void,
) {
	return h(
		"div",
		{ class: "panel wide choice" },
		h("h2", {}, `Level ${level}: choose a power`),
		h(
			"p",
			{ class: "dim" },
			owned.length
				? `Yours so far: ${perkSummary(owned)}`
				: "Powers stack and last until this run ends.",
		),
		h(
			"div",
			{ class: "cards" },
			...perks.map((perk, i) =>
				button(
					h(
						"span",
						{},
						h("kbd", {}, String(i + 1)),
						h("strong", {}, PERKS[perk].name),
						h("span", { class: "card-text" }, PERKS[perk].text),
					),
					() => onPick(perk),
					{ class: "card" },
				),
			),
		),
	);
}
