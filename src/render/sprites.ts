const PALETTE: Record<string, string> = {
	y: "#ffd23f",
	Y: "#e89a1c",
	s: "#ffcc99",
	k: "#1b1325",
	r: "#e0405a",
	R: "#a02545",
	w: "#ffffff",
	b: "#6b3e26",
	p: "#9b5de5",
	P: "#5a2a8a",
	g: "#4a4458",
	G: "#8d86a0",
	h: "#b9b2cc",
	d: "#5f5872",
	f: "#ff5d73",
	n: "#c08552",
	m: "#e8e8f0",
	o: "#ff7b25",
	B: "#3a3350",
	c: "#1d6fa5",
	C: "#4cc9f0",
};

export type Sprite = HTMLCanvasElement;

export function build(
	rows: string[],
	overrides: Record<string, string> = {},
): Sprite {
	const canvas = document.createElement("canvas");
	canvas.width = rows[0]?.length ?? 0;
	canvas.height = rows.length;
	const ctx = canvas.getContext("2d");
	if (!ctx) return canvas;
	for (const [y, row] of rows.entries()) {
		for (const [x, ch] of [...row].entries()) {
			const color = overrides[ch] ?? PALETTE[ch];
			if (!color) continue;
			ctx.fillStyle = color;
			ctx.fillRect(x, y, 1, 1);
		}
	}
	return canvas;
}

const kingBody = [
	"....y..yy..y....",
	"....yy.yy.yy....",
	"....yyyyyyyy....",
	"....YrYYYYrY....",
	"....ssssssss....",
	"....skssssks....",
	"....ssssssss....",
	".....ssssss.....",
	"...wwwwwwwwww...",
	"..rrrrrwwrrrrr..",
	"..rrrrrwwrrrrr..",
	"..ssrrrwwrrrss..",
	"...rrrrwwrrrr...",
	"...RRRRRRRRRR...",
];

export interface KingSprites {
	idle: Sprite;
	walk: Sprite[];
}

const kings = new Map<string, KingSprites>();

/** The king in a skin's colors, built once per skin. */
export function king(id: string, colors: Record<string, string>): KingSprites {
	let sprites = kings.get(id);
	if (!sprites) {
		sprites = {
			idle: build(
				[...kingBody, "....bb....bb....", "....bb....bb...."],
				colors,
			),
			walk: [
				build([...kingBody, "....bb....bb....", "..........bb...."], colors),
				build([...kingBody, "....bb....bb....", "....bb.........."], colors),
			],
		};
		kings.set(id, sprites);
	}
	return sprites;
}

export const bat = [
	build([
		"P..........P",
		"PP..p..p..PP",
		"PpP.pppp.PpP",
		"PpppwppwpppP",
		".PPppppppPP.",
		"...PppppP...",
		"....P..P....",
		"............",
	]),
	build([
		"............",
		"....p..p....",
		"....pppp....",
		"...pwppwp...",
		".PPppppppPP.",
		"PppPppppPppP",
		"PpP.PppP.PpP",
		"P...P..P...P",
	]),
];

const boulderRows = [
	".....gggggg.....",
	"...ggGGGGGGgg...",
	"..gGGGGGGGGGGg..",
	".gGGGhGGGGGGGGg.",
	".gGGhhGGGGGdGGg.",
	"gGGGGGGGGGddGGGg",
	"gGGGGGGGGGGGGGGg",
	"gGGdGGGGGGGGGGGg",
	"gGddGGGGGGGhGGGg",
	"gGGGGGGGGGhhGGGg",
	"gGGGGGGGGGGGGGGg",
	".gGGGGGdGGGGGGg.",
	".gGGGGddGGGGGGg.",
	"..gGGGGGGGGGGg..",
	"...ggGGGGGGgg...",
	".....gggggg.....",
];

export const boulder = build(boulderRows);

export const splitter = build(
	boulderRows.map((row) => row.replace(/d/g, "o").replace(/h/g, "y")),
);

export const arrow = build([
	"ff........m...",
	".ff.......mm..",
	"..fnnnnnnnmmmm",
	".ff.......mm..",
	"ff........m...",
]);

const coinFull = build([
	"..YYYY..",
	".YyyyyY.",
	"YyywyyyY",
	"YyyyyyyY",
	"YyyyyyyY",
	"YyyyyyyY",
	".YyyyyY.",
	"..YYYY..",
]);

const coinHalf = build([
	"...YY...",
	"..YyyY..",
	"..YwyY..",
	"..YyyY..",
	"..YyyY..",
	"..YyyY..",
	"..YyyY..",
	"...YY...",
]);

const coinEdge = build([
	"...YY...",
	"...YY...",
	"...YY...",
	"...YY...",
	"...YY...",
	"...YY...",
	"...YY...",
	"...YY...",
]);

export const coin = [coinFull, coinHalf, coinEdge, coinHalf];

export const shield = build([
	"..cccccc..",
	".cCCCCCCc.",
	"cCCwCCCCCc",
	"cCwCCCCCCc",
	"cCCCCCCCCc",
	"cCCCCCCCCc",
	".cCCCCCCc.",
	".cCCCCCCc.",
	"..cCCCCc..",
	"....cc....",
]);

export const magnet = build([
	".mm....mm.",
	".mm....mm.",
	".rr....rr.",
	".rr....rr.",
	".rr....rr.",
	".rrr..rrr.",
	"..rrrrrr..",
	"...RRRR...",
]);

export const hourglass = build([
	"nnnnnnnnnn",
	".CyyyyyyC.",
	".CCyyyyCC.",
	"..CCyyCC..",
	"...CyyC...",
	"...CCyC...",
	"..CCCyCC..",
	".CCCyyCCC.",
	".CyyyyyyC.",
	"nnnnnnnnnn",
]);

export const chest = build([
	"..nnnnnnnn..",
	".nbbbbbbbbn.",
	"nbbbbbbbbbbn",
	"nnnnnyynnnnn",
	"nbbbbyybbbbn",
	"nbbbbbbbbbbn",
	"nbbbbbbbbbbn",
	"nnnnnnnnnnnn",
]);

export const bomb = build([
	"......yf..",
	".....n....",
	"....n.....",
	"..BBBBBB..",
	".BBhBBBBB.",
	".BhBBBBBB.",
	".BBBBBBBB.",
	".BBBBBBBB.",
	"..BBBBBB..",
	"...BBBB...",
]);

export function drawSprite(
	ctx: CanvasRenderingContext2D,
	sprite: Sprite,
	x: number,
	y: number,
	scale: number,
	angle = 0,
) {
	const w = sprite.width * scale;
	const h = sprite.height * scale;
	ctx.save();
	ctx.translate(x, y);
	if (angle) ctx.rotate(angle);
	ctx.drawImage(sprite, -w / 2, -h / 2, w, h);
	ctx.restore();
}

export const orb = build([
	"....w....",
	"...wCC...",
	"..wCCCc..",
	".wCCCCCc.",
	"wCCCCCCcc",
	".cCCCCcc.",
	"..cCCcc..",
	"...ccc...",
	"....c....",
]);

export const golem = build([
	"......gggggggg......",
	"....ggGGGGGGGGgg....",
	"...gGGGGGGGGGGGGg...",
	"..gGGGhGGGGGGGGGGg..",
	"..gGGoooGGGGoooGGg..",
	"..gGGoyoGGGGoyoGGg..",
	"..gGGGGGGGGGGGGGGg..",
	"...gGGGkkkkkkGGGg...",
	"gggggGGGGGGGGGGggggg",
	"gGGGgGGGGdGGGGGgGGGg",
	"gGGGgGGGddGGGGGgGGGg",
	"gGGGgGGGGGGGGhGgGGGg",
	"gGGg.gGGGGGGGGg.gGGg",
	"gGGg.gGGGGGGGGg.gGGg",
	".gg..gGGGgGGGGg..gg.",
	".....gGGg..gGGg.....",
	"....gGGGg..gGGGg....",
	"....ggggg..ggggg....",
]);

export const batQueen = [
	build([
		"......y.y.y.......",
		"......yyyyy.......",
		"P.....PpppP.....P.",
		"PP...PppppppP..PP.",
		"PpP..PpwppwpP.PpP.",
		"PppPPPppppppPPPppP",
		"PpppppppffppppppP.",
		".PPpppppppppppPP..",
		"...PPpppppppPP....",
		".....PppppppP.....",
		"......PP..PP......",
	]),
	build([
		"......y.y.y.......",
		"......yyyyy.......",
		"......PpppP.......",
		".....PppppppP.....",
		"...PPPpwppwpPPP...",
		".PPppPppppppPppPP.",
		"PpppppppffppppppP.",
		"PpPpppppppppppPpP.",
		"P..PPpppppppPP..P.",
		".....PppppppP.....",
		"......PP..PP......",
	]),
];
