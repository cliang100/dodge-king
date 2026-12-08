import type { Boss } from "../game/boss";
import {
	type Dir,
	DOOR_HALF,
	goalText,
	isLocked,
	STAIRS,
	WALL,
} from "../game/dungeon";
import type { GameState, Pickup, PowerUp, Warning } from "../game/game";
import {
	dashMax,
	goalProgress,
	LEVEL_TIME,
	magnetRange,
	scoreOf,
	squireAt,
	WARNING_TIME,
} from "../game/game";
import { type Hazard, WALL_GAP } from "../game/hazards";
import { CHOICE_EVERY, perkSummary } from "../game/perks";
import { type Circle, HEIGHT, WIDTH } from "../game/world";
import { drawButtons } from "./buttons";
import { BANNER_TIME, type Effects, FADE_TIME, FLASH_TIME } from "./effects";
import * as sprites from "./sprites";
import { drawSprite } from "./sprites";

export type Screen =
	| "menu"
	| "lobby"
	| "playing"
	| "paused"
	| "intro"
	| "dying"
	| "spectate"
	| "over";

export interface View {
	screen: Screen;
	game: GameState;
	best: number;
	skin: sprites.KingSprites;
	canPause: boolean;
	muted: boolean;
	music: boolean;
	touch: boolean;
	fx: Effects;
	clock: number;
	/** Set when drawing an opponent's game: their name replaces the best score, and no buttons. */
	watching?: string;
	/** A small opponent view: no HUD, it would be too small to read. */
	thumb?: boolean;
}

const COLORS = {
	robe: "#e07a5f",
	crown: "#ffb627",
	coin: "#ffd23f",
	shield: "#4cc9f0",
	text: "#f5f5f5",
	dim: "#9a96b0",
	overlay: "rgba(10, 9, 18, 0.6)",
	warning: "#ff4d6d",
	magnet: "#ff6b6b",
	slowTint: "rgba(76, 201, 240, 0.12)",
	laser: "rgba(255, 77, 109, 0.55)",
	meteor: "#ff7b25",
	wall: "#6b6385",
	wallEdge: "#9a93b5",
	doorway: "#0d0a16",
	riskTint: "rgba(255, 77, 109, 0.1)",
	outline: "rgba(10, 9, 18, 0.75)",
};

const FONT = "ui-monospace, Menlo, Consolas, monospace";

function circle(
	ctx: CanvasRenderingContext2D,
	x: number,
	y: number,
	r: number,
) {
	ctx.beginPath();
	ctx.arc(x, y, r, 0, Math.PI * 2);
}

const THEMES: [string, string][] = [
	["#2a1a5e", "#5b3a9e"],
	["#0d3b4f", "#1f8a8a"],
	["#4a1538", "#b0406a"],
	["#123d24", "#3c9a52"],
	["#4a2410", "#c4682a"],
	["#0f1f4f", "#3a62c4"],
];
const TILE = 40;

const frame = <T>(frames: T[], t: number) =>
	frames[Math.floor(t) % frames.length] as T;

function drawBackground(ctx: CanvasRenderingContext2D, level: number) {
	const [top, bottom] = frame(THEMES, level - 1);
	const sky = ctx.createLinearGradient(0, 0, 0, HEIGHT);
	sky.addColorStop(0, top);
	sky.addColorStop(1, bottom);
	ctx.fillStyle = sky;
	ctx.fillRect(0, 0, WIDTH, HEIGHT);

	ctx.fillStyle = "rgba(255, 255, 255, 0.05)";
	for (let y = 0; y < HEIGHT; y += TILE) {
		for (let x = ((y / TILE) % 2) * TILE; x < WIDTH; x += TILE * 2) {
			ctx.fillRect(x, y, TILE, TILE);
		}
	}

	const vignette = ctx.createRadialGradient(
		WIDTH / 2,
		HEIGHT / 2,
		HEIGHT / 3,
		WIDTH / 2,
		HEIGHT / 2,
		WIDTH * 0.7,
	);
	vignette.addColorStop(0, "rgba(0, 0, 0, 0)");
	vignette.addColorStop(1, "rgba(0, 0, 0, 0.45)");
	ctx.fillStyle = vignette;
	ctx.fillRect(0, 0, WIDTH, HEIGHT);
}

function drawShadow(ctx: CanvasRenderingContext2D, c: Circle) {
	ctx.fillStyle = "rgba(0, 0, 0, 0.3)";
	ctx.beginPath();
	ctx.ellipse(c.x, c.y + c.r + 4, c.r, c.r / 3, 0, 0, Math.PI * 2);
	ctx.fill();
}

function drawPlayer(
	ctx: CanvasRenderingContext2D,
	s: GameState,
	skin: sprites.KingSprites,
) {
	const { player: p, time } = s;
	const magnet = s.magnet > 0;
	const max = dashMax(s);
	const range = magnetRange(s);
	if (p.invulnerable > 0 && Math.floor(time * 20) % 2 === 0) return;
	const sprite = p.moving ? frame(skin.walk, time * 8) : skin.idle;
	const bob = p.moving ? Math.abs(Math.sin(time * 16)) * 2 : Math.sin(time * 3);
	if (p.dashTime > 0) {
		for (let i = 3; i > 0; i--) {
			ctx.globalAlpha = 0.15 * (4 - i);
			const gx = p.x - p.dir.x * i * 14;
			const gy = p.y - p.dir.y * i * 14;
			drawSprite(ctx, sprite, gx, gy - 4, 2.25);
		}
		ctx.globalAlpha = 1;
	}
	drawSprite(ctx, sprite, p.x, p.y - 4 - bob, 2.25);
	if (p.dashCooldown > 0) {
		const w = 28;
		ctx.fillStyle = COLORS.outline;
		ctx.fillRect(p.x - w / 2, p.y + p.r + 10, w, 4);
		ctx.fillStyle = COLORS.text;
		ctx.fillRect(
			p.x - w / 2,
			p.y + p.r + 10,
			w * (1 - p.dashCooldown / max),
			4,
		);
	}
	if (magnet) {
		ctx.strokeStyle = COLORS.magnet;
		ctx.lineWidth = 1;
		ctx.globalAlpha = 0.25;
		circle(ctx, p.x, p.y, range);
		ctx.stroke();
		ctx.globalAlpha = 1;
	}
	if (p.shield > 0) {
		ctx.strokeStyle = COLORS.shield;
		ctx.lineWidth = 2;
		ctx.globalAlpha = 0.6 + Math.sin(time * 6) * 0.3;
		// One ring per hit the shield can still block.
		for (let i = 0; i < p.shield; i++) {
			circle(ctx, p.x, p.y, p.r + 10 + i * 6);
			ctx.stroke();
		}
		ctx.globalAlpha = 1;
	}
}

function drawHazard(ctx: CanvasRenderingContext2D, h: Hazard) {
	switch (h.kind) {
		case "arrow":
			drawSprite(ctx, sprites.arrow, h.x, h.y, 2, Math.atan2(h.vy, h.vx));
			break;
		case "boulder":
			// Spin from position so rotation stays continuous through wall bounces.
			drawSprite(ctx, sprites.boulder, h.x, h.y, 2.25, (h.x + h.y) / h.r);
			break;
		case "bat":
			drawSprite(ctx, frame(sprites.bat, h.ttl * 10), h.x, h.y, 2);
			break;
		case "splitter": {
			const pulse = h.ttl < 0.8 ? 1 + Math.sin(h.ttl * 40) * 0.06 : 1;
			const angle = (h.x + h.y) / h.r;
			drawSprite(ctx, sprites.splitter, h.x, h.y, 3.25 * pulse, angle);
			break;
		}
		case "meteor":
			ctx.globalAlpha = Math.min(1, h.ttl * 6);
			ctx.fillStyle = COLORS.meteor;
			circle(ctx, h.x, h.y, h.r);
			ctx.fill();
			ctx.fillStyle = COLORS.coin;
			circle(ctx, h.x, h.y, h.r * 0.55);
			ctx.fill();
			ctx.globalAlpha = 1;
			break;
		case "wall":
			drawWall(ctx, h);
			break;
		case "laser":
			ctx.globalAlpha = Math.min(1, h.ttl * 8);
			laserLine(ctx, h, h.r * 2 + 6, COLORS.laser);
			laserLine(ctx, h, 4 + Math.random() * 3, COLORS.text);
			ctx.globalAlpha = 1;
			break;
	}
}

const WALL_STEP = 20;

/** A row of spikes across the arena, skipping the gap around h's position along it. */
function drawWall(ctx: CanvasRenderingContext2D, h: Hazard) {
	const span = h.vertical ? HEIGHT : WIDTH;
	const gapAt = h.vertical ? h.y : h.x;
	const angle = h.vertical
		? h.vx > 0
			? 0
			: Math.PI
		: h.vy > 0
			? Math.PI / 2
			: -Math.PI / 2;
	for (let t = WALL_STEP / 2; t < span; t += WALL_STEP) {
		if (Math.abs(t - gapAt) < WALL_GAP) continue;
		const x = h.vertical ? h.x : t;
		const y = h.vertical ? t : h.y;
		drawSprite(ctx, sprites.arrow, x, y, 2, angle);
	}
}

function laserLine(
	ctx: CanvasRenderingContext2D,
	h: Hazard,
	width: number,
	color: string,
) {
	ctx.fillStyle = color;
	if (h.vertical) ctx.fillRect(h.x - width / 2, 0, width, HEIGHT);
	else ctx.fillRect(0, h.y - width / 2, WIDTH, width);
}

function drawWarning(ctx: CanvasRenderingContext2D, w: Warning) {
	if (w.hazard.kind === "laser") {
		ctx.globalAlpha = 0.35;
		laserLine(ctx, w.hazard, 2, COLORS.warning);
		ctx.globalAlpha = 1;
	}
	if (w.hazard.kind === "meteor") {
		// A shrinking ring shows where it lands.
		const h = w.hazard;
		ctx.strokeStyle = COLORS.warning;
		ctx.lineWidth = 3;
		ctx.globalAlpha = 0.8;
		circle(ctx, h.x, h.y, h.r);
		ctx.stroke();
		circle(ctx, h.x, h.y, h.r * (w.delay / WARNING_TIME));
		ctx.stroke();
		ctx.globalAlpha = 1;
		return;
	}
	if (Math.floor(w.delay * 10) % 2 === 0) return;
	const m = 18;
	const x = Math.min(WIDTH - m, Math.max(m, w.hazard.x));
	const y = Math.min(HEIGHT - m, Math.max(m, w.hazard.y));
	ctx.fillStyle = COLORS.warning;
	ctx.beginPath();
	ctx.moveTo(x, y - 13);
	ctx.lineTo(x + 13, y + 10);
	ctx.lineTo(x - 13, y + 10);
	ctx.closePath();
	ctx.fill();
	ctx.textAlign = "center";
	ctx.textBaseline = "middle";
	ctx.fillStyle = COLORS.outline;
	ctx.font = `bold 16px ${FONT}`;
	ctx.fillText("!", x, y + 2);
}

const POWER_UP_SPRITES: Record<PowerUp, sprites.Sprite> = {
	shield: sprites.shield,
	magnet: sprites.magnet,
	slow: sprites.hourglass,
	bomb: sprites.bomb,
};

function drawPickup(ctx: CanvasRenderingContext2D, p: Pickup, time: number) {
	if (p.ttl < 1.5 && Math.floor(time * 8) % 2 === 0) return;
	const bob = Math.sin(time * 4 + p.x) * 2;
	const sprite =
		p.kind === "coin"
			? frame(sprites.coin, p.ttl * 8)
			: p.kind === "orb"
				? sprites.orb
				: p.kind === "chest"
					? sprites.chest
					: POWER_UP_SPRITES[p.kind];
	drawSprite(ctx, sprite, p.x, p.y + bob, 2.5);
}

function drawEffects(ctx: CanvasRenderingContext2D, fx: Effects) {
	for (const p of fx.particles) {
		ctx.globalAlpha = p.life / p.maxLife;
		ctx.fillStyle = p.color;
		ctx.fillRect(p.x - p.size / 2, p.y - p.size / 2, p.size, p.size);
	}
	ctx.textAlign = "center";
	ctx.textBaseline = "middle";
	for (const t of fx.texts) {
		ctx.globalAlpha = Math.min(1, t.life * 2);
		text(ctx, t.text, t.x, t.y, 18, t.color);
	}
	ctx.globalAlpha = 1;
}

export function text(
	ctx: CanvasRenderingContext2D,
	value: string,
	x: number,
	y: number,
	size: number,
	color = COLORS.text,
) {
	ctx.font = `bold ${size}px ${FONT}`;
	ctx.lineWidth = Math.max(3, size / 6);
	ctx.lineJoin = "round";
	ctx.strokeStyle = COLORS.outline;
	ctx.strokeText(value, x, y);
	ctx.fillStyle = color;
	ctx.fillText(value, x, y);
}

function drawBanner(ctx: CanvasRenderingContext2D, label: string, t: number) {
	const elapsed = BANNER_TIME - t;
	const pop = Math.min(1, elapsed * 6);
	ctx.globalAlpha = Math.min(1, t * 2);
	ctx.textAlign = "center";
	ctx.textBaseline = "middle";
	text(ctx, label, WIDTH / 2, HEIGHT / 3, 40 + 24 * pop, COLORS.crown);
	ctx.globalAlpha = 1;
}

function drawHud(ctx: CanvasRenderingContext2D, v: View) {
	ctx.textBaseline = "top";
	const d = v.game.dungeon;
	ctx.textAlign = "left";
	// Score only matters for survival records; the dungeon shows gold instead.
	if (!d) text(ctx, `Score ${scoreOf(v.game)}`, 16, 14, 20);
	ctx.textAlign = "center";
	text(
		ctx,
		d ? `Floor ${d.floor.depth}` : `Level ${v.game.level}`,
		WIDTH / 2,
		14,
		20,
	);
	ctx.textAlign = "right";
	if (d) {
		if (isLocked(d.room)) drawGoal(ctx, v.game);
		else text(ctx, `${d.found} gold found`, WIDTH - 16, 14, 18, COLORS.coin);
		drawMinimap(ctx, v.game);
	} else {
		text(ctx, v.watching ?? `Best ${v.best}`, WIDTH - 16, 14, 20);
		drawLevelBar(ctx, v.game);
	}

	const timers: [string, number, string][] = [
		["MAGNET", v.game.magnet, COLORS.magnet],
		["SLOW", v.game.slow, COLORS.shield],
	];
	ctx.textAlign = "left";
	let y = 42;
	if (v.game.combo > 1 && v.game.comboTimer > 0) {
		text(ctx, `COMBO x${v.game.combo}`, 16, y, 14, COLORS.coin);
		y += 20;
	}
	for (const [label, remaining, color] of timers) {
		if (remaining <= 0) continue;
		text(ctx, `${label} ${Math.ceil(remaining)}`, 16, y, 14, color);
		y += 20;
	}
	if (v.game.perks.length > 0) {
		ctx.textBaseline = "bottom";
		text(ctx, perkSummary(v.game.perks), 16, HEIGHT - 12, 13, COLORS.dim);
	}
}

function bar(
	ctx: CanvasRenderingContext2D,
	x: number,
	y: number,
	w: number,
	h: number,
	fill: number,
	color: string,
) {
	ctx.fillStyle = COLORS.outline;
	ctx.fillRect(x - 2, y - 2, w + 4, h + 4);
	ctx.fillStyle = color;
	ctx.fillRect(x, y, w * fill, h);
}

const PICK_WARNING = 3;

/** Time to the next level, in gold when that level brings a power pick. */
function drawLevelBar(ctx: CanvasRenderingContext2D, s: GameState) {
	const into = s.time - (s.level - 1) * LEVEL_TIME;
	const pick = s.offerPerks && (s.level + 1) % CHOICE_EVERY === 0;
	const w = 120;
	bar(
		ctx,
		WIDTH / 2 - w / 2,
		42,
		w,
		4,
		into / LEVEL_TIME,
		pick ? COLORS.crown : COLORS.dim,
	);
	const left = LEVEL_TIME - into;
	if (!pick) return;
	ctx.textAlign = "center";
	if (left > PICK_WARNING) {
		text(ctx, "power pick next", WIDTH / 2, 52, 12, COLORS.crown);
		return;
	}
	const pulse = 1 + (left % 1) * 0.3;
	text(
		ctx,
		`POWER PICK IN ${Math.ceil(left)}`,
		WIDTH / 2,
		52,
		18 * pulse,
		COLORS.crown,
	);
}

function drawGoal(ctx: CanvasRenderingContext2D, s: GameState) {
	const d = s.dungeon;
	const goal = d?.room.goal;
	if (!d || !goal) return;
	if (goal.kind === "boss") {
		if (!s.boss) return;
		const w = 360;
		ctx.textAlign = "center";
		bar(
			ctx,
			WIDTH / 2 - w / 2,
			46,
			w,
			10,
			s.boss.hp / s.boss.maxHp,
			COLORS.warning,
		);
		return;
	}
	const label =
		goal.kind === "survive"
			? `${Math.min(goal.seconds, Math.floor(d.roomTime))} / ${goal.seconds} s`
			: `${d.roomCoins} / ${goal.count} coins`;
	text(ctx, label, WIDTH - 16, 14, 20, COLORS.coin);
	bar(ctx, WIDTH - 176, 42, 160, 6, goalProgress(s), COLORS.coin);
	if (d.roomTime < 2) {
		ctx.textAlign = "center";
		text(ctx, goalText(goal), WIDTH / 2, 42, 18, COLORS.coin);
	}
}

const MAP_CELL = { w: 16, h: 11, gap: 3 };

/** Rooms seen so far, top right: current room bright, exit and loot marked. */
function drawMinimap(ctx: CanvasRenderingContext2D, s: GameState) {
	const d = s.dungeon;
	if (!d) return;
	const seen = d.floor.rooms.filter((r) => r.seen);
	const minX = Math.min(...seen.map((r) => r.gx));
	const maxX = Math.max(...seen.map((r) => r.gx));
	const minY = Math.min(...seen.map((r) => r.gy));
	const { w, h, gap } = MAP_CELL;
	const left = WIDTH - 16 - (maxX - minX + 1) * (w + gap);
	const top = 62;
	for (const r of seen) {
		const x = left + (r.gx - minX) * (w + gap);
		const y = top + (r.gy - minY) * (h + gap);
		ctx.fillStyle =
			r === d.room
				? COLORS.text
				: r.kind === "exit"
					? COLORS.warning
					: r.kind === "risk"
						? COLORS.meteor
						: r.kind === "loot"
							? COLORS.coin
							: r.cleared
								? COLORS.dim
								: COLORS.outline;
		ctx.fillRect(x, y, w, h);
	}
}

const DOOR_ORDER: Dir[] = ["n", "e", "s", "w"];

/** Dungeon walls with door gaps (barred while the room is locked), and the stairs. */
function drawRoom(ctx: CanvasRenderingContext2D, s: GameState, time: number) {
	const d = s.dungeon;
	if (!d) return;
	const room = d.room;
	if (room.kind === "risk") {
		ctx.fillStyle = COLORS.riskTint;
		ctx.fillRect(0, 0, WIDTH, HEIGHT);
	}
	ctx.fillStyle = COLORS.wall;
	ctx.fillRect(0, 0, WIDTH, WALL);
	ctx.fillRect(0, HEIGHT - WALL, WIDTH, WALL);
	ctx.fillRect(0, 0, WALL, HEIGHT);
	ctx.fillRect(WIDTH - WALL, 0, WALL, HEIGHT);
	ctx.strokeStyle = COLORS.wallEdge;
	ctx.lineWidth = 2;
	ctx.strokeRect(WALL, WALL, WIDTH - 2 * WALL, HEIGHT - 2 * WALL);
	const locked = isLocked(room);
	for (const dir of DOOR_ORDER) {
		if (!room.doors.includes(dir)) continue;
		const across = dir === "n" || dir === "s";
		const x = across ? WIDTH / 2 - DOOR_HALF : dir === "w" ? 0 : WIDTH - WALL;
		const y = across
			? dir === "n"
				? 0
				: HEIGHT - WALL
			: HEIGHT / 2 - DOOR_HALF;
		const w = across ? DOOR_HALF * 2 : WALL;
		const h = across ? WALL : DOOR_HALF * 2;
		ctx.fillStyle = locked ? COLORS.warning : COLORS.doorway;
		ctx.fillRect(x, y, w, h);
	}
	if (room.kind === "exit" && room.cleared) {
		const pulse = 1 + Math.sin(time * 4) * 0.06;
		ctx.fillStyle = COLORS.doorway;
		circle(ctx, STAIRS.x, STAIRS.y, STAIRS.r * pulse);
		ctx.fill();
		ctx.strokeStyle = COLORS.coin;
		ctx.lineWidth = 3;
		ctx.stroke();
		ctx.textAlign = "center";
		ctx.textBaseline = "middle";
		text(ctx, "DOWN", STAIRS.x, STAIRS.y, 13, COLORS.coin);
	}
}

function drawBoss(ctx: CanvasRenderingContext2D, boss: Boss, time: number) {
	const sprite =
		boss.id === "golem" ? sprites.golem : frame(sprites.batQueen, time * 6);
	const scale = (boss.r * 2.4) / sprite.width;
	if (boss.hurt > 0 && Math.floor(time * 30) % 2 === 0) ctx.globalAlpha = 0.4;
	drawSprite(ctx, sprite, boss.x, boss.y + Math.sin(time * 2) * 4, scale);
	ctx.globalAlpha = 1;
}

function drawOverlay(ctx: CanvasRenderingContext2D) {
	ctx.fillStyle = COLORS.overlay;
	ctx.fillRect(0, 0, WIDTH, HEIGHT);
}

export function draw(ctx: CanvasRenderingContext2D, v: View) {
	const { game } = v;
	const alive = ["playing", "paused", "intro"].includes(v.screen);
	const shake = v.fx.shake;
	ctx.imageSmoothingEnabled = false;
	ctx.save();
	ctx.translate((Math.random() - 0.5) * shake, (Math.random() - 0.5) * shake);
	drawBackground(ctx, game.level);
	drawRoom(ctx, game, v.clock);
	const grounded = game.hazards.filter(
		(h) => !["laser", "meteor", "wall"].includes(h.kind),
	);
	for (const c of [...game.pickups, ...grounded]) drawShadow(ctx, c);
	if (alive) drawShadow(ctx, game.player);
	for (const p of game.pickups) drawPickup(ctx, p, game.time);
	if (game.boss) {
		drawShadow(ctx, game.boss);
		drawBoss(ctx, game.boss, game.time);
	}
	for (const h of game.hazards) drawHazard(ctx, h);
	if (alive) drawPlayer(ctx, game, v.skin);
	const squire = alive ? squireAt(game) : null;
	if (squire) {
		// Faded while it recovers between swats.
		ctx.globalAlpha = game.dungeon?.squire?.cooldown ? 0.45 : 1;
		drawSprite(ctx, sprites.shield, squire.x, squire.y, 1.8);
		ctx.globalAlpha = 1;
	}
	for (const w of game.warnings) drawWarning(ctx, w);
	drawEffects(ctx, v.fx);
	ctx.restore();
	if (game.slow > 0) {
		ctx.fillStyle = COLORS.slowTint;
		ctx.fillRect(0, 0, WIDTH, HEIGHT);
	}
	if (v.fx.fade > 0) {
		ctx.globalAlpha = v.fx.fade / FADE_TIME;
		ctx.fillStyle = COLORS.doorway;
		ctx.fillRect(0, 0, WIDTH, HEIGHT);
		ctx.globalAlpha = 1;
	}
	if (v.fx.flash > 0) {
		ctx.globalAlpha = (v.fx.flash / FLASH_TIME) * 0.7;
		ctx.fillStyle = COLORS.text;
		ctx.fillRect(0, 0, WIDTH, HEIGHT);
		ctx.globalAlpha = 1;
	}
	if (v.screen !== "menu" && v.screen !== "lobby" && !v.thumb) drawHud(ctx, v);
	if (v.fx.banner > 0) {
		const label = game.dungeon
			? `FLOOR ${game.dungeon.floor.depth}`
			: `LEVEL ${game.level}`;
		drawBanner(ctx, label, v.fx.banner);
	}

	if (v.screen === "menu") drawTitle(ctx, v);
	else if (["paused", "over", "lobby"].includes(v.screen)) drawOverlay(ctx);
	if (!v.watching) drawButtons(ctx, v);
}

function drawTitle(ctx: CanvasRenderingContext2D, v: View) {
	drawOverlay(ctx);
	ctx.textAlign = "center";
	ctx.textBaseline = "middle";
	text(ctx, "DODGE KING", WIDTH / 2, 62, 56, COLORS.crown);
	const bob = Math.sin(v.clock * 3) * 5;
	drawSprite(ctx, v.skin.idle, 120, 64 + bob, 3.5);
	drawSprite(ctx, v.skin.idle, WIDTH - 120, 64 - bob, 3.5);
	const hint = v.touch
		? "Move: joystick   Dash: button"
		: "Move: WASD/arrows   Dash: Shift/Space   Esc: pause   M/N: sound/music";
	text(ctx, hint, WIDTH / 2, 112, 13, COLORS.dim);
}
