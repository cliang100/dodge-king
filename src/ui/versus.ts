import { MAX_NAME, type Room, type Standing } from "../versus/rooms";
import { button, h } from "./ui";

export interface VersusHandlers {
	onQuick: (name: string) => void;
	onPrivate: (name: string) => void;
	onCode: (name: string, code: string) => void;
	onBack: () => void;
}

export function versusPanel(
	name: string,
	status: string,
	busy: boolean,
	on: VersusHandlers,
) {
	const nameInput = h("input", {
		value: name,
		maxLength: MAX_NAME,
		placeholder: "Your name",
		"aria-label": "Your name",
		autocomplete: "nickname",
	});
	const codeInput = h("input", {
		maxLength: 4,
		placeholder: "CODE",
		"aria-label": "Room code",
		class: "code",
		autocapitalize: "characters",
	});
	return h(
		"div",
		{ class: "panel" },
		h("h2", {}, "Versus"),
		h(
			"p",
			{ class: "dim" },
			"Up to 4 players dodge the same hazards. Last one standing wins. Upgrades are off so it's fair.",
		),
		nameInput,
		button("Quick match", () => on.onQuick(nameInput.value), {
			disabled: busy,
		}),
		button("Create private room", () => on.onPrivate(nameInput.value), {
			class: "secondary",
			disabled: busy,
		}),
		h(
			"div",
			{ class: "row" },
			codeInput,
			button("Join", () => on.onCode(nameInput.value, codeInput.value), {
				class: "secondary",
				disabled: busy,
			}),
		),
		h("p", { class: "dim", role: "status" }, status),
		button("Back", on.onBack, { class: "secondary" }),
	);
}

export function lobbyPanel(
	room: Room,
	me: string,
	secondsLeft: number | null,
	onLeave: () => void,
) {
	return h(
		"div",
		{ class: "panel" },
		h("h2", {}, "Lobby"),
		h("p", {}, "Room code ", h("strong", { class: "highlight" }, room.code)),
		h(
			"ul",
			{ class: "players" },
			...room.members.map((m) =>
				h("li", {}, m.name, m.id === me ? " (you)" : ""),
			),
		),
		h(
			"p",
			{ role: "status", class: "big" },
			secondsLeft === null
				? "Waiting for another player..."
				: `Starting in ${Math.max(0, Math.ceil(secondsLeft))}`,
		),
		h("p", { class: "dim" }, "Friends can join with the code."),
		button("Leave", onLeave, { class: "secondary" }),
	);
}

export function standingsList(list: Standing[], me: string) {
	return h(
		"ol",
		{ class: "players" },
		...list.map((s) =>
			h(
				"li",
				{ class: s.id === me ? "highlight" : "" },
				`${s.name}${s.id === me ? " (you)" : ""}: ${Math.floor(s.time)} s`,
			),
		),
	);
}
