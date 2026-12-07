// Menus are HTML laid over the canvas, so buttons get focus, keyboard and screen reader support for free.
import { playSound } from "../audio/sfx";

type Child = Node | string | null | false | undefined;
type Props = Record<string, unknown> & {
	class?: string;
	onclick?: () => void;
};

/** Tiny element builder: h("button", { onclick }, "Play"). */
export function h<K extends keyof HTMLElementTagNameMap>(
	tag: K,
	props: Props = {},
	...children: Child[]
): HTMLElementTagNameMap[K] {
	const el = document.createElement(tag);
	for (const [key, value] of Object.entries(props)) {
		if (value === undefined || value === false) continue;
		if (key === "class") el.className = String(value);
		else if (key === "onclick" && typeof value === "function") {
			el.addEventListener("click", () => {
				playSound("select");
				value();
			});
		} else if (key in el)
			(el as unknown as Record<string, unknown>)[key] = value;
		else el.setAttribute(key, String(value));
	}
	for (const child of children) if (child) el.append(child);
	return el;
}

export const button = (label: Child, onclick: () => void, props: Props = {}) =>
	h("button", { type: "button", ...props, onclick }, label);

const root = document.querySelector<HTMLElement>("#ui");
if (!root) throw new Error("#ui is missing from the page");
const layer: HTMLElement = root;

let onBack: (() => void) | null = null;

/** Shows one panel, replacing whatever was open. `back` runs on Escape. */
export function show(panel: HTMLElement, back: (() => void) | null = null) {
	layer.replaceChildren(panel);
	layer.hidden = false;
	onBack = back;
	const first = panel.querySelector<HTMLElement>(
		"[autofocus], button:not(:disabled), input",
	);
	first?.focus({ preventScroll: true });
}

export function hide() {
	layer.replaceChildren();
	layer.hidden = true;
	onBack = null;
}

export const isOpen = () => !layer.hidden;

/** Small message that fades on its own, e.g. "+50 gold". */
export function toast(text: string) {
	const el = h("div", { class: "toast", role: "status" }, text);
	document.querySelector("#stage")?.append(el);
	setTimeout(() => el.remove(), 2600);
}

function focusables() {
	return [
		...layer.querySelectorAll<HTMLElement>(
			"button:not(:disabled), input, [tabindex='0']",
		),
	];
}

// Arrow keys and WASD move between buttons; Escape goes back.
layer.addEventListener("keydown", (e) => {
	// Keys the menu uses (and all typing) stay away from the game's own handlers;
	// the rest, like M and N for sound, still work in menus.
	const typing =
		e.target instanceof HTMLInputElement ||
		e.target instanceof HTMLTextAreaElement;
	if (typing && e.code !== "Escape") {
		e.stopPropagation();
		return;
	}
	if (["Enter", "Space"].includes(e.code)) e.stopPropagation();
	const step = {
		ArrowDown: 1,
		KeyS: 1,
		ArrowRight: 1,
		KeyD: 1,
		ArrowUp: -1,
		KeyW: -1,
		ArrowLeft: -1,
		KeyA: -1,
	}[e.code];
	const card = /^(?:Digit|Numpad)([1-9])$/.exec(e.code)?.[1];
	if (card)
		layer.querySelectorAll<HTMLElement>(".card")[Number(card) - 1]?.click();
	if (step) {
		e.preventDefault();
		e.stopPropagation();
		const items = focusables();
		const i = items.indexOf(document.activeElement as HTMLElement);
		items[(i + step + items.length) % items.length]?.focus();
	} else if (e.code === "Escape" && onBack) {
		e.preventDefault();
		e.stopPropagation();
		playSound("back");
		onBack();
	}
});

layer.addEventListener("focusin", (e) => {
	if (e.target instanceof HTMLButtonElement) playSound("hover");
});
layer.addEventListener("pointerover", (e) => {
	const target = (e.target as HTMLElement).closest("button");
	if (target && !target.disabled && document.activeElement !== target)
		target.focus({ preventScroll: true });
});
