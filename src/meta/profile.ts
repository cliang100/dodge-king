import type { BossId } from "../game/boss";
import { load, save } from "../storage";
import {
	addRunToQuests,
	dailyQuests,
	loginReward,
	MAX_UPGRADE,
	newMilestones,
	nextStreak,
	type RunStats,
	runGold,
	SKINS,
	type Stats,
	type UpgradeId,
	upgradeCost,
} from "./economy";
import { FEEDBACK_GOLD, MAX_REFERRALS, REFERRAL_GOLD } from "./referral";

// shortcut: gold lives in localStorage, so players can edit it. Move the wallet
// to a server with accounts before real-money purchases go live.
const KEY = "dodge-king:profile";
const OLD_BEST_KEY = "dodge-king:best";

export interface Profile {
	id: string;
	gold: number;
	best: number;
	stats: Stats;
	upgrades: Record<UpgradeId, number>;
	skin: string;
	seenSkins: string[];
	milestones: number[];
	login: { day: string; streak: number };
	quests: { day: string; progress: Record<string, number>; claimed: string[] };
	/** Deepest dungeon floor reached. */
	deepest: number;
	referral: { by: string; reported: boolean; claimed: number };
	feedback: boolean;
}

export function createProfile(id: string): Profile {
	return {
		id,
		gold: 0,
		best: 0,
		stats: {
			runs: 0,
			bestTime: 0,
			bestLevel: 0,
			bosses: [],
			versusWins: 0,
			longestStreak: 0,
		},
		upgrades: { shield: 0, magnet: 0, slow: 0, bomb: 0, dash: 0 },
		skin: "classic",
		seenSkins: ["classic"],
		milestones: [],
		login: { day: "", streak: 0 },
		quests: { day: "", progress: {}, claimed: [] },
		deepest: 0,
		referral: { by: "", reported: false, claimed: 0 },
		feedback: false,
	};
}

// Merge so profiles saved by older versions pick up new fields.
function withDefaults(saved: Partial<Profile>, fresh: Profile): Profile {
	return {
		...fresh,
		...saved,
		stats: { ...fresh.stats, ...saved.stats },
		upgrades: { ...fresh.upgrades, ...saved.upgrades },
	};
}

export function loadProfile(): Profile {
	const fresh = createProfile(crypto.randomUUID());
	try {
		const saved = JSON.parse(load(KEY) ?? "null");
		if (saved && typeof saved === "object") return withDefaults(saved, fresh);
	} catch {
		// a corrupt save starts over rather than breaking the game
	}
	fresh.best = Number(load(OLD_BEST_KEY)) || 0;
	return fresh;
}

export const saveProfile = (p: Profile) => save(KEY, JSON.stringify(p));

const MAX_PROFILE_CHARS = 20_000;
const isCount = (n: unknown, max: number): n is number =>
	Number.isInteger(n) && (n as number) >= 0 && (n as number) <= max;

/**
 * Checks a profile sent to the server: right shape, sane numbers, small enough to store.
 * shortcut: the client still computes gold, so a player can send any amount under the cap.
 * Make runs and purchases server-checked before real-money purchases go live.
 */
export function parseProfile(value: unknown): Profile | null {
	if (typeof value !== "object" || value === null || Array.isArray(value))
		return null;
	if (JSON.stringify(value).length > MAX_PROFILE_CHARS) return null;
	const p = value as Partial<Profile>;
	if (typeof p.id !== "string" || p.id.length > 64) return null;
	if (!isCount(p.gold, 1_000_000_000) || !isCount(p.best, 10_000_000))
		return null;
	const fresh = createProfile(p.id);
	const upgrades = p.upgrades as Record<string, unknown> | undefined;
	if (typeof upgrades !== "object" || upgrades === null) return null;
	for (const id of Object.keys(fresh.upgrades))
		if (!isCount(upgrades[id], MAX_UPGRADE)) return null;
	return withDefaults(p, fresh);
}

/** Rolls quest progress over at midnight. */
export function questsFor(p: Profile, day: string) {
	if (p.quests.day !== day) p.quests = { day, progress: {}, claimed: [] };
	return dailyQuests(day);
}

export interface RunResult {
	gold: number;
	milestones: [number, number][];
	newBest: boolean;
}

export function applyRun(p: Profile, run: RunStats, day: string): RunResult {
	const milestones =
		run.mode === "survival" ? newMilestones(p.milestones, run.time) : [];
	const gold = runGold(run) + milestones.reduce((sum, [, g]) => sum + g, 0);
	p.gold += gold;
	p.milestones.push(...milestones.map(([s]) => s));
	p.stats.runs++;
	// Records come from survival only: campaign stages start at higher levels.
	if (run.mode === "survival") {
		p.stats.bestTime = Math.max(p.stats.bestTime, run.time);
		p.stats.bestLevel = Math.max(p.stats.bestLevel, run.level);
	}
	const newBest = run.mode === "survival" && run.score > p.best;
	if (newBest) p.best = run.score;
	p.quests.progress = addRunToQuests(questsFor(p, day), p.quests.progress, run);
	return { gold, milestones, newBest };
}

/** Today's login reward, or 0 if it was already claimed. */
export function claimLogin(p: Profile, day: string): number {
	const streak = nextStreak(p.login, day);
	if (streak === null) return 0;
	p.login = { day, streak };
	p.stats.longestStreak = Math.max(p.stats.longestStreak, streak);
	const gold = loginReward(streak);
	p.gold += gold;
	return gold;
}

export function claimQuest(p: Profile, day: string, id: string): number {
	const quest = questsFor(p, day).find((q) => q.id === id);
	if (
		!quest ||
		p.quests.claimed.includes(id) ||
		(p.quests.progress[id] ?? 0) < quest.target
	)
		return 0;
	p.quests.claimed.push(id);
	p.gold += quest.gold;
	return quest.gold;
}

/** Keeps the deepest floor and the bosses beaten (they unlock skins). */
export function recordDungeon(p: Profile, depth: number, bosses: BossId[]) {
	p.deepest = Math.max(p.deepest, depth);
	for (const b of bosses)
		if (!p.stats.bosses.includes(b)) p.stats.bosses.push(b);
}

/** Pays for friends who joined since the last claim, up to the cap. */
export function claimReferrals(p: Profile, count: number): number {
	const fresh = Math.max(
		0,
		Math.min(count, MAX_REFERRALS) - p.referral.claimed,
	);
	p.referral.claimed += fresh;
	p.gold += fresh * REFERRAL_GOLD;
	return fresh * REFERRAL_GOLD;
}

/** Thanks the player for feedback once, whatever the rating. */
export function rewardFeedback(p: Profile): number {
	if (p.feedback) return 0;
	p.feedback = true;
	p.gold += FEEDBACK_GOLD;
	return FEEDBACK_GOLD;
}

export function buyUpgrade(p: Profile, id: UpgradeId): boolean {
	const level = p.upgrades[id];
	const cost = upgradeCost(level);
	if (level >= MAX_UPGRADE || p.gold < cost) return false;
	p.gold -= cost;
	p.upgrades[id] = level + 1;
	return true;
}

export const unlockedSkins = (p: Profile) =>
	SKINS.filter((s) => s.unlocked(p.stats));

/** Skins unlocked since the player last looked, so the menu can announce them. */
export function freshSkins(p: Profile) {
	const fresh = unlockedSkins(p).filter((s) => !p.seenSkins.includes(s.id));
	p.seenSkins.push(...fresh.map((s) => s.id));
	return fresh;
}
