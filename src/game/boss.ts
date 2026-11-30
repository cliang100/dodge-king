// Campaign bosses. They can't be hit directly: blue crystals spawn in the arena,
// and each one the king grabs zaps the boss.
import { type Hazard, makeHazard, makeLaser } from "./hazards";
import { type Circle, HEIGHT, type Rng, WIDTH } from "./world";

export type BossId = "golem" | "bat";

export interface Boss extends Circle {
	id: BossId;
	hp: number;
	maxHp: number;
	/** Seconds until the next attack. */
	cooldown: number;
	/** Counts attacks, to cycle through the pattern. */
	attacks: number;
	target: { x: number; y: number };
	/** Seconds left on the hurt flash. */
	hurt: number;
}

interface BossStats {
	name: string;
	hp: number;
	r: number;
	speed: number;
	/** Seconds between attacks at full health; a third faster below half. */
	every: number;
	pattern: Attack[];
	/** Lines for the intro cutscene, and the pitch of the boss's voice blips. */
	intro: string[];
	voice: number;
}

type Attack = "ring" | "aimed" | "cross" | "summon" | "spiral";

export const BOSSES: Record<BossId, BossStats> = {
	golem: {
		name: "Stone Golem",
		hp: 6,
		r: 40,
		speed: 45,
		every: 2.2,
		pattern: ["ring", "aimed", "ring", "cross"],
		intro: [
			"WHO... DISTURBS... MY NAP?",
			"A tiny king. I will flatten you like a pancake.",
			"Grab my crystals if you dare. You won't.",
		],
		voice: 90,
	},
	bat: {
		name: "Bat Queen",
		hp: 8,
		r: 34,
		speed: 95,
		every: 1.8,
		pattern: ["summon", "spiral", "cross", "aimed", "spiral"],
		intro: [
			"Ooh, a snack with a crown!",
			"My children told me all about your little dodging.",
			"Let's see you dodge ALL of us.",
		],
		voice: 620,
	},
};

/** Where a boss starts the fight; the intro drops it in from above to here. */
export const BOSS_Y = 140;

export function createBoss(id: BossId): Boss {
	const { hp, r } = BOSSES[id];
	return {
		id,
		x: WIDTH / 2,
		y: BOSS_Y,
		r,
		hp,
		maxHp: hp,
		cooldown: 2,
		attacks: 0,
		target: { x: WIDTH / 2, y: BOSS_Y },
		hurt: 0,
	};
}

function fire(
	boss: Boss,
	attack: Attack,
	player: Circle,
	level: number,
	rng: Rng,
): { hazards: Hazard[]; lasers: Hazard[] } {
	const hazards: Hazard[] = [];
	const lasers: Hazard[] = [];
	const aim = Math.atan2(player.y - boss.y, player.x - boss.x);
	switch (attack) {
		case "ring": {
			const n = boss.hp <= boss.maxHp / 2 ? 16 : 12;
			const offset = rng() * Math.PI;
			for (let i = 0; i < n; i++)
				hazards.push(
					makeHazard(
						"arrow",
						boss.x,
						boss.y,
						offset + (i / n) * Math.PI * 2,
						level,
					),
				);
			break;
		}
		case "aimed":
			for (const spread of [-0.35, 0, 0.35])
				hazards.push(
					makeHazard(
						boss.id === "golem" ? "boulder" : "arrow",
						boss.x,
						boss.y,
						aim + spread,
						level,
					),
				);
			break;
		case "cross":
			lasers.push(makeLaser(player, true), makeLaser(player, false));
			break;
		case "summon":
			for (const spread of [-1, 0, 1])
				hazards.push(
					makeHazard("bat", boss.x + spread * 40, boss.y, aim, level),
				);
			break;
		case "spiral":
			for (let i = 0; i < 8; i++)
				hazards.push(
					makeHazard(
						"arrow",
						boss.x,
						boss.y,
						boss.attacks + (i / 8) * Math.PI * 2,
						level + 1,
					),
				);
			break;
	}
	return { hazards, lasers };
}

/** Moves the boss and returns the hazards it fires this step; lasers get a warning first. */
export function stepBoss(
	boss: Boss,
	player: Circle,
	level: number,
	dt: number,
	rng: Rng,
) {
	const stats = BOSSES[boss.id];
	boss.hurt = Math.max(0, boss.hurt - dt);
	const dx = boss.target.x - boss.x;
	const dy = boss.target.y - boss.y;
	const dist = Math.hypot(dx, dy);
	if (dist < 8) {
		const m = boss.r + 20;
		boss.target = {
			x: m + rng() * (WIDTH - 2 * m),
			y: m + rng() * (HEIGHT * 0.6 - m),
		};
	} else {
		const step = Math.min(dist, stats.speed * dt);
		boss.x += (dx / dist) * step;
		boss.y += (dy / dist) * step;
	}
	boss.cooldown -= dt;
	if (boss.cooldown > 0) return { hazards: [], lasers: [] };
	const angry = boss.hp <= boss.maxHp / 2;
	boss.cooldown += stats.every * (angry ? 0.66 : 1);
	const attack = stats.pattern[boss.attacks % stats.pattern.length] ?? "ring";
	boss.attacks++;
	return fire(boss, attack, player, level, rng);
}

/** Returns true when that hit finished it. */
export function hurtBoss(boss: Boss): boolean {
	boss.hp = Math.max(0, boss.hp - 1);
	boss.hurt = 0.4;
	return boss.hp === 0;
}
