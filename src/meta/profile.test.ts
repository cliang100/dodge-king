import { describe, expect, it } from "vitest";
import {
	dailyQuests,
	MAX_UPGRADE,
	nextStreak,
	type RunStats,
	upgradeCost,
} from "./economy";
import {
	applyRun,
	buyUpgrade,
	claimLogin,
	claimQuest,
	claimReferrals,
	clearStage,
	createProfile,
	freshSkins,
	openChest,
	rewardFeedback,
} from "./profile";

const run = (over: Partial<RunStats> = {}): RunStats => ({
	mode: "survival",
	time: 30,
	level: 2,
	score: 400,
	coins: 5,
	closeCalls: 2,
	powerUps: 1,
	dashes: 4,
	won: false,
	...over,
});

describe("profile", () => {
	it("pays gold per run plus a one-off milestone bonus", () => {
		const p = createProfile("a");
		expect(applyRun(p, run({ time: 65 }), "2026-11-30").gold).toBe(
			65 + 10 + 100,
		);
		expect(applyRun(p, run({ time: 65 }), "2026-11-30").gold).toBe(75);
		expect(p.best).toBe(400);
	});

	it("continues a login streak only on consecutive days", () => {
		expect(nextStreak({ day: "", streak: 0 }, "2026-11-30")).toBe(1);
		expect(nextStreak({ day: "2026-11-29", streak: 3 }, "2026-11-30")).toBe(4);
		expect(nextStreak({ day: "2026-11-27", streak: 3 }, "2026-11-30")).toBe(1);
		expect(
			nextStreak({ day: "2026-11-30", streak: 3 }, "2026-11-30"),
		).toBeNull();
		const p = createProfile("a");
		expect(claimLogin(p, "2026-11-30")).toBe(50);
		expect(claimLogin(p, "2026-11-30")).toBe(0);
		expect(claimLogin(p, "2026-12-01")).toBe(75);
	});

	it("picks three different quests per day, the same for a given day", () => {
		const a = dailyQuests("2026-11-30");
		expect(new Set(a.map((q) => q.id)).size).toBe(3);
		expect(dailyQuests("2026-11-30")).toEqual(a);
	});

	it("only pays a quest once, after its target is met", () => {
		const day = "2026-11-30";
		const p = createProfile("a");
		const quest = dailyQuests(day)[0];
		if (!quest) throw new Error("no quest");
		expect(claimQuest(p, day, quest.id)).toBe(0);
		p.quests.progress[quest.id] = quest.target;
		expect(claimQuest(p, day, quest.id)).toBe(quest.gold);
		expect(claimQuest(p, day, quest.id)).toBe(0);
	});

	it("charges more for every upgrade level and stops at the max", () => {
		expect(upgradeCost(1)).toBeGreaterThan(upgradeCost(0));
		const p = createProfile("a");
		p.gold = 1e9;
		for (let i = 0; i < MAX_UPGRADE + 2; i++) buyUpgrade(p, "dash");
		expect(p.upgrades.dash).toBe(MAX_UPGRADE);
		const empty = createProfile("b");
		expect(buyUpgrade(empty, "dash")).toBe(false);
	});

	it("pays a stage reward only on its first clear, in order", () => {
		const p = createProfile("a");
		expect(clearStage(p, 1)).toBe(0);
		expect(clearStage(p, 0)).toBe(100);
		expect(clearStage(p, 0)).toBe(0);
		expect(p.campaign).toBe(1);
	});

	it("opens a chest once, after its area unlocks", () => {
		const p = createProfile("a");
		const chest = { id: "x", x: 0, y: 0, r: 10, gold: 150, after: 1 };
		expect(openChest(p, chest)).toBe(false);
		p.campaign = 1;
		expect(openChest(p, chest)).toBe(true);
		expect(openChest(p, chest)).toBe(false);
		expect(p.gold).toBe(150);
	});

	it("pays each referral once, up to the cap, and feedback once", () => {
		const p = createProfile("a");
		expect(claimReferrals(p, 2)).toBe(400);
		expect(claimReferrals(p, 2)).toBe(0);
		expect(claimReferrals(p, 50)).toBe(8 * 200);
		expect(rewardFeedback(p)).toBe(100);
		expect(rewardFeedback(p)).toBe(0);
	});

	it("announces each newly unlocked skin once", () => {
		const p = createProfile("a");
		applyRun(p, run({ level: 4 }), "2026-11-30");
		expect(freshSkins(p).map((s) => s.id)).toEqual(["emerald"]);
		expect(freshSkins(p)).toEqual([]);
	});
});
