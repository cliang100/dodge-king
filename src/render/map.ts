// The campaign overworld: stages along a winding road, hidden chests off the path.
import {
	CHESTS,
	goalText,
	isUnlocked,
	STAGES,
	stageAt,
} from "../game/campaign";
import { HEIGHT, WIDTH } from "../game/world";
import { text } from "./draw";
import { drawSprite, type KingSprites } from "./sprites";

export interface MapView {
	x: number;
	y: number;
	moving: boolean;
	cleared: number;
	chests: string[];
	skin: KingSprites;
	touch: boolean;
	clock: number;
}

// Scenery placed once from a fixed seed so the map looks the same every visit.
const TREES = (() => {
	let seed = 7;
	const rand = () => {
		seed = (seed * 16807) % 2147483647;
		return seed / 2147483647;
	};
	const trees: { x: number; y: number; r: number }[] = [];
	while (trees.length < 70) {
		const x = rand() * WIDTH;
		const y = rand() * HEIGHT;
		const clear = STAGES.every((s) => Math.hypot(s.x - x, s.y - y) > 50);
		const road = STAGES.every((s, i) => {
			const next = STAGES[i + 1];
			if (!next) return true;
			return distToSegment(x, y, s.x, s.y, next.x, next.y) > 28;
		});
		const chest = CHESTS.every((c) => Math.hypot(c.x - x, c.y - y) > 30);
		if (clear && road && chest) trees.push({ x, y, r: 10 + rand() * 10 });
	}
	return trees;
})();

function distToSegment(
	px: number,
	py: number,
	ax: number,
	ay: number,
	bx: number,
	by: number,
) {
	const dx = bx - ax;
	const dy = by - ay;
	const t = Math.max(
		0,
		Math.min(1, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy)),
	);
	return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

function drawRoad(ctx: CanvasRenderingContext2D, cleared: number) {
	ctx.lineCap = "round";
	for (const [i, s] of STAGES.entries()) {
		const next = STAGES[i + 1];
		if (!next) break;
		const open = isUnlocked(i + 1, cleared);
		ctx.strokeStyle = open ? "#c4a46a" : "rgba(196, 164, 106, 0.35)";
		ctx.lineWidth = 16;
		ctx.setLineDash(open ? [] : [10, 12]);
		ctx.beginPath();
		ctx.moveTo(s.x, s.y);
		ctx.lineTo(next.x, next.y);
		ctx.stroke();
	}
	ctx.setLineDash([]);
	ctx.lineCap = "butt";
}

function drawNode(
	ctx: CanvasRenderingContext2D,
	i: number,
	cleared: number,
	clock: number,
) {
	const s = STAGES[i];
	if (!s) return;
	const boss = s.goal.kind === "boss";
	const open = isUnlocked(i, cleared);
	const done = i < cleared;
	const r = boss ? 24 : 18;
	const pulse = open && !done ? 1 + Math.sin(clock * 4) * 0.08 : 1;
	ctx.fillStyle = "rgba(10, 9, 18, 0.75)";
	ctx.beginPath();
	ctx.arc(s.x, s.y, (r + 4) * pulse, 0, Math.PI * 2);
	ctx.fill();
	ctx.fillStyle = !open
		? "#4a4458"
		: done
			? "#ffd23f"
			: boss
				? "#e0405a"
				: "#f5f5f5";
	ctx.beginPath();
	ctx.arc(s.x, s.y, r * pulse, 0, Math.PI * 2);
	ctx.fill();
	ctx.textAlign = "center";
	ctx.textBaseline = "middle";
	const label = !open ? "?" : boss ? "!" : String(i + 1);
	text(ctx, label, s.x, s.y + 1, boss ? 22 : 16, open ? "#1b1330" : "#9a96b0");
	if (open) text(ctx, s.name, s.x, s.y + r + 14, 12);
}

function drawChest(
	ctx: CanvasRenderingContext2D,
	x: number,
	y: number,
	clock: number,
) {
	const bob = Math.sin(clock * 3 + x) * 2;
	ctx.fillStyle = "#6b3e26";
	ctx.fillRect(x - 12, y - 8 + bob, 24, 16);
	ctx.fillStyle = "#ffd23f";
	ctx.fillRect(x - 12, y - 2 + bob, 24, 3);
	ctx.fillRect(x - 2, y - 4 + bob, 4, 6);
}

export function drawMap(ctx: CanvasRenderingContext2D, m: MapView) {
	ctx.imageSmoothingEnabled = false;
	const ground = ctx.createLinearGradient(0, 0, 0, HEIGHT);
	ground.addColorStop(0, "#1f4d2c");
	ground.addColorStop(1, "#2f6b3a");
	ctx.fillStyle = ground;
	ctx.fillRect(0, 0, WIDTH, HEIGHT);
	drawRoad(ctx, m.cleared);
	for (const t of TREES) {
		ctx.fillStyle = "rgba(0, 0, 0, 0.25)";
		ctx.beginPath();
		ctx.ellipse(t.x, t.y + t.r * 0.8, t.r, t.r / 3, 0, 0, Math.PI * 2);
		ctx.fill();
		ctx.fillStyle = "#16391f";
		ctx.beginPath();
		ctx.arc(t.x, t.y, t.r, 0, Math.PI * 2);
		ctx.fill();
		ctx.fillStyle = "#2a5e34";
		ctx.beginPath();
		ctx.arc(t.x - t.r * 0.25, t.y - t.r * 0.25, t.r * 0.55, 0, Math.PI * 2);
		ctx.fill();
	}
	for (const c of CHESTS) {
		if (!m.chests.includes(c.id) && m.cleared >= c.after)
			drawChest(ctx, c.x, c.y, m.clock);
	}
	for (const i of STAGES.keys()) drawNode(ctx, i, m.cleared, m.clock);

	const sprite = m.moving
		? (m.skin.walk[Math.floor(m.clock * 8) % 2] ?? m.skin.idle)
		: m.skin.idle;
	drawSprite(ctx, sprite, m.x, m.y - 10, 2);

	ctx.textAlign = "left";
	ctx.textBaseline = "top";
	text(ctx, "Campaign", 16, 14, 22, "#ffb627");
	text(ctx, `${m.cleared} / ${STAGES.length} cleared`, 16, 42, 14, "#f5f5f5");
	ctx.textAlign = "right";
	text(
		ctx,
		m.touch ? "Tap a stage to play" : "Walk to a stage, press Enter. Esc: menu",
		WIDTH - 16,
		14,
		13,
		"#d8d4e8",
	);

	const near = stageAt(m.x, m.y);
	const stage = STAGES[near];
	if (stage) {
		const open = isUnlocked(near, m.cleared);
		ctx.fillStyle = "rgba(10, 9, 18, 0.8)";
		ctx.fillRect(WIDTH / 2 - 220, HEIGHT - 76, 440, 48);
		ctx.textAlign = "center";
		ctx.textBaseline = "middle";
		const go = m.touch ? "Tap to play" : "Enter to play";
		text(
			ctx,
			open
				? `${stage.name}: ${goalText(stage.goal)}. ${go}`
				: "Locked. Clear the stage before it first.",
			WIDTH / 2,
			HEIGHT - 52,
			14,
			open ? "#f5f5f5" : "#9a96b0",
		);
	}
}
