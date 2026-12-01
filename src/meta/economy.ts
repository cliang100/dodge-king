// Progression rules: gold earned per run, upgrades, login streaks, daily quests and skins.
// Pure functions so they can be tested without a browser.

export type UpgradeId = "shield" | "magnet" | "slow" | "bomb" | "dash";

export interface RunStats {
	mode: "survival" | "campaign" | "versus";
	time: number;
	level: number;
	score: number;
	coins: number;
	closeCalls: number;
	powerUps: number;
	dashes: number;
	won: boolean;
	/** Dungeon runs: gold from cleared rooms and chests, and floors finished. */
	found?: number;
	floors?: number;
}

export interface Stats {
	runs: number;
	bestTime: number;
	bestLevel: number;
	bosses: string[];
	versusWins: number;
	longestStreak: number;
}

export const MAX_UPGRADE = 10;

/** Each upgrade's last level adds a "super" effect on top of the usual boost. */
const atMax = (level: number, text: string) =>
	level === MAX_UPGRADE ? `, ${text}` : "";

export const UPGRADES: Record<
	UpgradeId,
	{ name: string; effect: (l: number) => string }
> = {
	shield: {
		name: "Shield",
		effect: (l) =>
			`${(1 + 0.15 * l).toFixed(2)} s safe after a block${atMax(l, "blocks 2 hits")}`,
	},
	magnet: {
		name: "Magnet",
		effect: (l) =>
			`${6 + 0.5 * l} s, ${220 + 10 * l} px reach${atMax(l, "pulls power-ups too")}`,
	},
	slow: {
		name: "Hourglass",
		effect: (l) =>
			`${(5 + 0.4 * l).toFixed(1)} s of slow time${atMax(l, "much slower")}`,
	},
	bomb: {
		name: "Bomb",
		effect: (l) =>
			`+${10 * l} points per hazard cleared${atMax(l, "1.5 s safe after")}`,
	},
	dash: {
		name: "Dash",
		effect: (l) =>
			`${dashCooldown(l).toFixed(2)} s cooldown${atMax(l, "passes through hazards")}`,
	},
};

export const dashCooldown = (level: number) => 1.2 * (1 - 0.04 * level);

/** Slow on purpose: maxing one upgrade takes about 60k gold. */
export const upgradeCost = (level: number) => Math.round(150 * 1.7 ** level);

/** Gold for a finished run: a little per second survived, more per coin, a win bonus. */
export function runGold(run: RunStats): number {
	const base = Math.floor(run.time) + run.coins * 2 + (run.found ?? 0);
	return base + (run.won ? 150 : 0);
}

/** First time surviving this long in one run pays a one-off bonus. */
export const MILESTONES: [seconds: number, gold: number][] = [
	[60, 100],
	[120, 250],
	[180, 500],
	[300, 1000],
];

export function newMilestones(reached: number[], time: number) {
	return MILESTONES.filter(([s]) => time >= s && !reached.includes(s));
}

export const LOGIN_REWARDS = [50, 75, 100, 150, 200, 300, 500];

export function dayKey(date: Date): string {
	const pad = (n: number) => String(n).padStart(2, "0");
	return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function daysBetween(a: string, b: string) {
	return Math.round((Date.parse(b) - Date.parse(a)) / 86_400_000);
}

/** Streak after logging in on `today`, or null if today's reward was already taken. */
export function nextStreak(
	last: { day: string; streak: number },
	today: string,
): number | null {
	if (last.day === today) return null;
	return last.day && daysBetween(last.day, today) === 1 ? last.streak + 1 : 1;
}

export const loginReward = (streak: number) =>
	LOGIN_REWARDS[(streak - 1) % LOGIN_REWARDS.length] ?? 0;

export type QuestStat =
	| "runs"
	| "time"
	| "level"
	| "coins"
	| "closeCalls"
	| "powerUps"
	| "dashes"
	| "campaign";

export interface Quest {
	id: string;
	text: string;
	stat: QuestStat;
	target: number;
	/** "best" counts the best single run, "sum" adds up every run that day. */
	count: "best" | "sum";
	gold: number;
}

const QUESTS: Quest[] = [
	{
		id: "runs3",
		text: "Play 3 runs",
		stat: "runs",
		target: 3,
		count: "sum",
		gold: 60,
	},
	{
		id: "time60",
		text: "Survive 60 s in one run",
		stat: "time",
		target: 60,
		count: "best",
		gold: 100,
	},
	{
		id: "time120",
		text: "Survive 2 minutes in one run",
		stat: "time",
		target: 120,
		count: "best",
		gold: 200,
	},
	{
		id: "level5",
		text: "Reach level 5",
		stat: "level",
		target: 5,
		count: "best",
		gold: 120,
	},
	{
		id: "coins30",
		text: "Collect 30 coins",
		stat: "coins",
		target: 30,
		count: "sum",
		gold: 80,
	},
	{
		id: "coins80",
		text: "Collect 80 coins",
		stat: "coins",
		target: 80,
		count: "sum",
		gold: 180,
	},
	{
		id: "close10",
		text: "Get 10 close calls",
		stat: "closeCalls",
		target: 10,
		count: "sum",
		gold: 100,
	},
	{
		id: "power5",
		text: "Grab 5 power-ups",
		stat: "powerUps",
		target: 5,
		count: "sum",
		gold: 90,
	},
	{
		id: "dash25",
		text: "Dash 25 times",
		stat: "dashes",
		target: 25,
		count: "sum",
		gold: 70,
	},
	{
		id: "stage1",
		text: "Finish a dungeon floor",
		stat: "campaign",
		target: 1,
		count: "sum",
		gold: 120,
	},
];

/** Three quests per day, the same for everyone on that date. */
export function dailyQuests(day: string): Quest[] {
	let h = 0;
	for (const ch of day) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
	const pool = [...QUESTS];
	const picked: Quest[] = [];
	while (picked.length < 3) {
		h = (h * 1103515245 + 12345) >>> 0;
		picked.push(...pool.splice(h % pool.length, 1));
	}
	return picked;
}

function runValue(run: RunStats, stat: QuestStat): number {
	switch (stat) {
		case "runs":
			return 1;
		case "campaign":
			return run.floors ?? 0;
		default:
			return run[stat];
	}
}

export function addRunToQuests(
	quests: Quest[],
	progress: Record<string, number>,
	run: RunStats,
) {
	const next = { ...progress };
	for (const q of quests) {
		const value = runValue(run, q.stat);
		const current = next[q.id] ?? 0;
		next[q.id] = q.count === "sum" ? current + value : Math.max(current, value);
	}
	return next;
}

export interface Skin {
	id: string;
	name: string;
	/** Sprite palette overrides: robe r/R, trim w, crown y/Y, boots b. */
	colors: Record<string, string>;
	unlock: string;
	unlocked: (s: Stats) => boolean;
}

export const SKINS: Skin[] = [
	{
		id: "classic",
		name: "Classic",
		colors: {},
		unlock: "Free",
		unlocked: () => true,
	},
	{
		id: "emerald",
		name: "Emerald",
		colors: { r: "#3c9a52", R: "#1f5e30" },
		unlock: "Reach level 4",
		unlocked: (s) => s.bestLevel >= 4,
	},
	{
		id: "frost",
		name: "Frost",
		colors: { r: "#4cc9f0", R: "#1d6fa5", y: "#e8e8f0", Y: "#9a96b0" },
		unlock: "Reach level 7",
		unlocked: (s) => s.bestLevel >= 7,
	},
	{
		id: "shadow",
		name: "Shadow",
		colors: {
			r: "#3a3350",
			R: "#1b1325",
			w: "#9b5de5",
			y: "#c0c0d0",
			Y: "#5f5872",
		},
		unlock: "Reach level 10",
		unlocked: (s) => s.bestLevel >= 10,
	},
	{
		id: "golden",
		name: "Golden",
		colors: { r: "#ffd23f", R: "#e89a1c", w: "#fff3b0", b: "#a06a10" },
		unlock: "Survive 3 minutes",
		unlocked: (s) => s.bestTime >= 180,
	},
	{
		id: "golem",
		name: "Stone Crown",
		colors: { r: "#8d86a0", R: "#4a4458", y: "#ff7b25", Y: "#c4682a" },
		unlock: "Beat the Stone Golem (campaign, floor 3)",
		unlocked: (s) => s.bosses.includes("golem"),
	},
	{
		id: "bat",
		name: "Night Cloak",
		colors: { r: "#5a2a8a", R: "#2a1a5e", w: "#ff5d73" },
		unlock: "Beat the Bat Queen (campaign, floor 6)",
		unlocked: (s) => s.bosses.includes("bat"),
	},
	{
		id: "champion",
		name: "Champion",
		colors: { r: "#e0405a", R: "#ffd23f", w: "#ffd23f" },
		unlock: "Win a versus match",
		unlocked: (s) => s.versusWins >= 1,
	},
	{
		id: "loyal",
		name: "Loyal",
		colors: { r: "#ff5d73", R: "#a02545", w: "#ffcc99" },
		unlock: "Log in 7 days in a row",
		unlocked: (s) => s.longestStreak >= 7,
	},
];
