// Campaign stages and the overworld map they sit on.
import type { BossId } from "./boss";
import type { HazardKind } from "./hazards";
import type { Circle } from "./world";

export type Goal =
	| { kind: "survive"; seconds: number }
	| { kind: "coins"; count: number }
	| { kind: "boss"; boss: BossId };

export interface Stage {
	id: string;
	name: string;
	text: string;
	/** Position on the map. */
	x: number;
	y: number;
	goal: Goal;
	/** Difficulty the stage starts at, like a survival level. */
	level: number;
	kinds?: HazardKind[];
	gold: number;
}

export const STAGES: Stage[] = [
	{
		id: "gate",
		name: "Castle Gate",
		text: "Arrows rain on the gate.",
		x: 110,
		y: 500,
		goal: { kind: "survive", seconds: 30 },
		level: 1,
		gold: 100,
	},
	{
		id: "yard",
		name: "Courtyard",
		text: "Grab the coins before they vanish.",
		x: 250,
		y: 430,
		goal: { kind: "coins", count: 12 },
		level: 2,
		gold: 120,
	},
	{
		id: "bridge",
		name: "Old Bridge",
		text: "Boulders roll across the bridge.",
		x: 220,
		y: 290,
		goal: { kind: "survive", seconds: 40 },
		level: 3,
		kinds: ["arrow", "boulder"],
		gold: 150,
	},
	{
		id: "golem",
		name: "Stone Golem",
		text: "Boss. Grab the blue crystals to hurt it.",
		x: 360,
		y: 190,
		goal: { kind: "boss", boss: "golem" },
		level: 3,
		gold: 400,
	},
	{
		id: "caves",
		name: "Bat Caves",
		text: "They follow you in the dark.",
		x: 500,
		y: 280,
		goal: { kind: "survive", seconds: 45 },
		level: 4,
		kinds: ["bat", "arrow"],
		gold: 200,
	},
	{
		id: "hall",
		name: "Laser Hall",
		text: "Collect coins between the beams.",
		x: 640,
		y: 380,
		goal: { kind: "coins", count: 18 },
		level: 5,
		kinds: ["laser", "arrow", "bat"],
		gold: 250,
	},
	{
		id: "lava",
		name: "Lava Pits",
		text: "Everything splits. Keep moving.",
		x: 560,
		y: 510,
		goal: { kind: "survive", seconds: 60 },
		level: 6,
		kinds: ["splitter", "boulder", "arrow"],
		gold: 300,
	},
	{
		id: "queen",
		name: "Bat Queen",
		text: "Final boss. Grab the crystals.",
		x: 700,
		y: 150,
		goal: { kind: "boss", boss: "bat" },
		level: 6,
		gold: 800,
	},
];

export interface Chest extends Circle {
	id: string;
	gold: number;
	/** Reachable once this many stages are cleared. */
	after: number;
}

/** Hidden treasure off the path, for exploring the map. */
export const CHESTS: Chest[] = [
	{ id: "woods", x: 60, y: 300, r: 14, gold: 150, after: 1 },
	{ id: "tower", x: 430, y: 70, r: 14, gold: 300, after: 3 },
	{ id: "shore", x: 760, y: 560, r: 14, gold: 500, after: 6 },
];

export const MAP_START = { x: 60, y: 560 };
const NEAR = 34;

export function goalText(goal: Goal): string {
	switch (goal.kind) {
		case "survive":
			return `Survive ${goal.seconds} s`;
		case "coins":
			return `Collect ${goal.count} coins`;
		case "boss":
			return "Defeat the boss";
	}
}

/** The stage the king is standing on, if any. */
export const stageAt = (x: number, y: number) =>
	STAGES.findIndex((s) => Math.hypot(s.x - x, s.y - y) < NEAR);

/** Stages unlock one at a time as earlier ones are cleared. */
export const isUnlocked = (index: number, cleared: number) => index <= cleared;
