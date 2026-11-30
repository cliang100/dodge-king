// Run-only upgrades the player picks from three cards every few levels.
import type { Rng } from "./world";

export type PerkId =
	| "guard"
	| "swift"
	| "quickDash"
	| "goldRush"
	| "lucky"
	| "bigMagnet"
	| "heavyAir"
	| "secondWind";

export const PERKS: Record<PerkId, { name: string; text: string }> = {
	guard: { name: "Royal Guard", text: "Get a shield right now" },
	swift: { name: "Swift Feet", text: "Move 12% faster" },
	quickDash: { name: "Quick Dash", text: "Dash cooldown 20% shorter" },
	goldRush: { name: "Gold Rush", text: "Coins are worth +100%" },
	lucky: { name: "Lucky", text: "Power-ups show up twice as often" },
	bigMagnet: {
		name: "Big Magnet",
		text: "Magnet lasts 4 s longer, 50% more reach",
	},
	heavyAir: { name: "Heavy Air", text: "Hazards move 10% slower" },
	secondWind: {
		name: "Second Wind",
		text: "Survive one hit that would end the run",
	},
};

export const CHOICE_EVERY = 3;

/** "Swift Feet x2, Lucky": the powers picked so far this run. */
export function perkSummary(perks: PerkId[]): string {
	const counts = new Map<PerkId, number>();
	for (const p of perks) counts.set(p, (counts.get(p) ?? 0) + 1);
	return [...counts]
		.map(([p, n]) => (n > 1 ? `${PERKS[p].name} x${n}` : PERKS[p].name))
		.join(", ");
}

/** Three different perks to choose from, leaving out any in `skip`. */
export function rollPerks(rng: Rng, skip: PerkId[] = []): PerkId[] {
	const pool = (Object.keys(PERKS) as PerkId[]).filter(
		(p) => !skip.includes(p),
	);
	const picks: PerkId[] = [];
	while (picks.length < 3 && pool.length > 0) {
		const [perk] = pool.splice(Math.floor(rng() * pool.length), 1);
		if (perk) picks.push(perk);
	}
	return picks;
}
