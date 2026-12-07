// Opponents' games beside the arena (below it on portrait screens), each drawn by the game's
// own renderer from the frames that player sends, so nothing covers your own arena.
import { coast, type GameState } from "../game/game";
import { HEIGHT, WIDTH } from "../game/world";
import { SKINS } from "../meta/economy";
import { draw, type View } from "../render/draw";
import {
	createEffects,
	type Effects,
	emit,
	stepEffects,
} from "../render/effects";
import { king } from "../render/sprites";
import { type Frame, frameEvents, frameState } from "../versus/frame";
import { h } from "./ui";

export interface Rival {
	id: string;
	name: string;
	frame: Frame | null;
	state: GameState | null;
	fx: Effects;
	canvas: HTMLCanvasElement;
	caption: HTMLElement;
}

const column = document.querySelector<HTMLElement>("#rivals");
if (!column) throw new Error("#rivals is missing from the page");
const panel: HTMLElement = column;
const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)").matches;
let rivals: Rival[] = [];

/** Shows a view per opponent; clicking one calls `onPick` with its index. */
export function showRivals(
	players: { id: string; name: string }[],
	onPick: (i: number) => void,
) {
	rivals = players.map(({ id, name }) => ({
		id,
		name,
		frame: null,
		state: null,
		fx: createEffects(reducedMotion),
		canvas: h("canvas", { width: WIDTH / 4, height: HEIGHT / 4 }),
		caption: h("span", {}, name),
	}));
	panel.replaceChildren(
		...rivals.map((r, i) =>
			h(
				"button",
				{
					type: "button",
					class: "rival",
					"aria-label": `Watch ${r.name}`,
					tabIndex: -1,
					onclick: () => onPick(i),
				},
				r.canvas,
				r.caption,
			),
		),
	);
	panel.style.setProperty("--count", String(rivals.length));
	panel.hidden = false;
	document.body.classList.add("versus");
}

export function hideRivals() {
	rivals = [];
	panel.replaceChildren();
	panel.hidden = true;
	document.body.classList.remove("versus");
}

export const rivalList = () => rivals;

/** Takes a newer frame from a player; repeats and late arrivals are dropped. */
export function receive(id: string, frame: Frame) {
	const r = rivals.find((r) => r.id === id);
	const old = r?.frame;
	if (
		!r ||
		(old &&
			(frame.t < old.t || (frame.t === old.t && frame.alive === old.alive)))
	)
		return;
	r.frame = frame;
	r.state = frameState(frame);
	for (const event of frameEvents(frame)) emit(r.fx, event);
}

export function stepRivals(dt: number) {
	for (const r of rivals) {
		stepEffects(r.fx, dt);
		if (r.state && r.frame?.alive) coast(r.state, dt);
	}
}

export const skinOf = (id: string) => {
	const skin = SKINS.find((s) => s.id === id) ?? SKINS[0];
	return skin ? king(skin.id, skin.colors) : king("classic", {});
};

/** The view `draw` needs for a rival's game, on top of the shared settings in `base`. */
export function rivalView(
	r: Rival,
	state: GameState,
	frame: Frame,
	base: View,
): View {
	return {
		...base,
		screen: frame.alive ? "playing" : "dying",
		game: state,
		skin: skinOf(frame.skin),
		fx: r.fx,
		watching: r.name,
	};
}

/**
 * `direct` says whose frames arrive live; the rest are marked as delayed. `watched` is the
 * one shown full size while spectating, if any.
 */
export function drawRivals(
	base: View,
	direct: (id: string) => boolean,
	watched?: Rival,
) {
	for (const r of rivals) {
		const { canvas, frame, state } = r;
		canvas.parentElement?.classList.toggle("watched", r === watched);
		const ctx = canvas.getContext("2d");
		if (!ctx) continue;
		const scale = (canvas.clientWidth / WIDTH) * devicePixelRatio;
		const width = Math.round(WIDTH * scale);
		if (width > 0 && canvas.width !== width) {
			canvas.width = width;
			canvas.height = Math.round(HEIGHT * scale);
		}
		ctx.setTransform(scale, 0, 0, scale, 0, 0);
		if (!frame || !state) {
			ctx.fillStyle = "#1b1330";
			ctx.fillRect(0, 0, WIDTH, HEIGHT);
			continue;
		}
		draw(ctx, { ...rivalView(r, state, frame, base), thumb: true });
		const time = Math.floor(frame.t);
		const caption = frame.alive
			? `${r.name}  ${time} s${direct(r.id) ? "" : "  (delayed)"}`
			: `${r.name}  out at ${time} s`;
		if (r.caption.textContent !== caption) r.caption.textContent = caption;
		r.caption.classList.toggle("out", !frame.alive);
	}
}
