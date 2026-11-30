// Draws an opponent's game from the snapshots the versus server relays.
import { WALL_GAP } from "../game/hazards";
import { HEIGHT, WIDTH } from "../game/world";
import { KINDS } from "../versus/client";
import type { Snap } from "../versus/rooms";
import { text } from "./draw";
import * as sprites from "./sprites";
import { drawSprite } from "./sprites";

const SPRITES: Record<
	string,
	{ sprite: sprites.Sprite; scale: number; spin?: boolean }
> = {
	arrow: { sprite: sprites.arrow, scale: 2, spin: true },
	boulder: { sprite: sprites.boulder, scale: 2.25 },
	bat: { sprite: sprites.bat[0] as sprites.Sprite, scale: 2 },
	splitter: { sprite: sprites.splitter, scale: 3.25 },
};

/** The opponent's arena, scaled into the box at (x, y) of width `w`. */
export function drawSnapshot(
	ctx: CanvasRenderingContext2D,
	snap: Snap,
	name: string,
	skin: sprites.KingSprites,
	x: number,
	y: number,
	w: number,
) {
	const k = w / WIDTH;
	const h = HEIGHT * k;
	ctx.save();
	ctx.fillStyle = "rgba(10, 9, 18, 0.85)";
	ctx.fillRect(x - 2, y - 2, w + 4, h + 4);
	ctx.fillStyle = "#2a1a5e";
	ctx.fillRect(x, y, w, h);
	ctx.beginPath();
	ctx.rect(x, y, w, h);
	ctx.clip();
	ctx.translate(x, y);
	ctx.scale(k, k);
	for (const [kind, hx, hy, extra] of snap.hz) {
		const name = KINDS[kind];
		if (name === "laser") {
			ctx.fillStyle = "rgba(255, 77, 109, 0.7)";
			if (extra) ctx.fillRect(hx - 12, 0, 24, HEIGHT);
			else ctx.fillRect(0, hy - 12, WIDTH, 24);
			continue;
		}
		if (name === "meteor") {
			ctx.fillStyle = "rgba(255, 123, 37, 0.8)";
			ctx.beginPath();
			ctx.arc(hx, hy, 44, 0, Math.PI * 2);
			ctx.fill();
			continue;
		}
		if (name === "wall") {
			// Two bars on either side of the gap at (hx, hy).
			ctx.fillStyle = "rgba(255, 77, 109, 0.8)";
			if (extra) {
				ctx.fillRect(hx - 8, 0, 16, hy - WALL_GAP);
				ctx.fillRect(hx - 8, hy + WALL_GAP, 16, HEIGHT);
			} else {
				ctx.fillRect(0, hy - 8, hx - WALL_GAP, 16);
				ctx.fillRect(hx + WALL_GAP, hy - 8, WIDTH, 16);
			}
			continue;
		}
		const look = name ? SPRITES[name] : undefined;
		if (look)
			drawSprite(ctx, look.sprite, hx, hy, look.scale, look.spin ? extra : 0);
	}
	if (snap.alive) drawSprite(ctx, skin.idle, snap.x, snap.y - 4, 2.25);
	ctx.restore();
	ctx.textAlign = "left";
	ctx.textBaseline = "top";
	const status = snap.alive
		? `${Math.floor(snap.t)} s`
		: `out at ${Math.floor(snap.t)} s`;
	text(
		ctx,
		`${name}  ${status}`,
		x + 6,
		y + 6,
		Math.max(11, 16 * k * 2),
		snap.alive ? "#f5f5f5" : "#ff4d6d",
	);
}
