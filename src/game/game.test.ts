import { describe, expect, it } from "vitest";
import {
	type Dir,
	type Goal,
	type Room,
	type RoomKind,
	STAIRS,
} from "./dungeon";
import {
	choosePerk,
	coast,
	createGame,
	DASH_COOLDOWN,
	dashMax,
	type GameEvent,
	type Input,
	levelAt,
	scoreOf,
	squireAt,
	update,
	WARNING_TIME,
} from "./game";
import {
	hazardInterval,
	hits,
	isAlive,
	moveHazard,
	spawnHazard,
	unlockedKinds,
} from "./hazards";
import { perkSummary } from "./perks";
import { HEIGHT, overlaps, WIDTH } from "./world";

const room = (
	gx: number,
	kind: RoomKind,
	goal: Goal | null,
	doors: Dir[],
): Room => ({
	gx,
	gy: 0,
	kind,
	doors,
	goal,
	cleared: goal === null,
	seen: true,
});

/** A dungeon run in a start room with one door east into `next`. */
function besideRoom(next: Omit<Room, "gx" | "doors">, depth = 1) {
	const s = createGame({
		floor: {
			depth,
			rooms: [
				room(0, "start", null, ["e"]),
				{ ...next, gx: 1, gy: 0, doors: ["w"] },
			],
		},
	});
	return s;
}

/** Walks through the east door; returns that step's events. */
function walkEast(s: ReturnType<typeof createGame>) {
	s.player.x = WIDTH - s.player.r;
	s.player.y = HEIGHT / 2;
	return types(update(s, { dx: 1, dy: 0, dash: false }, 0.01, rng));
}

const idle: Input = { dx: 0, dy: 0, dash: false };
const rng = () => 0.5;
const types = (events: GameEvent[]) => events.map((e) => e.type);

describe("game", () => {
	it("detects overlapping circles", () => {
		expect(overlaps({ x: 0, y: 0, r: 5 }, { x: 9, y: 0, r: 5 })).toBe(true);
		expect(overlaps({ x: 0, y: 0, r: 5 }, { x: 10, y: 0, r: 5 })).toBe(false);
	});

	it("levels up every 15 seconds and emits an event", () => {
		expect(levelAt(14.9)).toBe(1);
		expect(levelAt(15)).toBe(2);
		const s = createGame();
		s.time = 14.99;
		expect(types(update(s, idle, 0.02, rng))).toContain("level");
		expect(s.level).toBe(2);
	});

	it("keeps the player inside the arena", () => {
		const s = createGame();
		for (let i = 0; i < 200; i++)
			update(s, { ...idle, dx: 1, dy: -1 }, 0.05, rng);
		expect(s.player.x).toBe(WIDTH - s.player.r);
		expect(s.player.y).toBe(s.player.r);
	});

	it("moves at a set speed however far the stick is pushed", () => {
		for (const dx of [0.3, 1]) {
			const s = createGame();
			const x = s.player.x;
			update(s, { ...idle, dx }, 0.1, rng);
			expect(s.player.x).toBeCloseTo(x + 26);
		}
	});

	it("warns before a hazard enters the arena", () => {
		const s = createGame();
		update(s, idle, 1, rng);
		expect(s.warnings).toHaveLength(1);
		expect(s.hazards).toHaveLength(0);
		update(s, idle, WARNING_TIME, rng);
		expect(s.warnings).toHaveLength(0);
		expect(s.hazards).toHaveLength(1);
	});

	it("dashes in the facing direction, then cools down", () => {
		const s = createGame();
		const y = s.player.y;
		expect(types(update(s, { ...idle, dash: true }, 0.05, rng))).toContain(
			"dash",
		);
		expect(s.player.y).toBeCloseTo(y - 40);
		update(s, idle, 0.1, rng);
		expect(types(update(s, { ...idle, dash: true }, 0.05, rng))).not.toContain(
			"dash",
		);
		update(s, idle, DASH_COOLDOWN, rng);
		expect(types(update(s, { ...idle, dash: true }, 0.05, rng))).toContain(
			"dash",
		);
	});

	it("only passes through hazards mid-dash with a maxed dash upgrade", () => {
		const dashInto = (dash: number) => {
			const s = createGame({
				upgrades: { shield: 0, magnet: 0, slow: 0, bomb: 0, dash },
			});
			s.player.dashTime = 0.1;
			s.hazards.push({
				kind: "boulder",
				x: s.player.x,
				y: s.player.y,
				r: 18,
				vx: 0,
				vy: 0,
				ttl: 5,
			});
			return types(update(s, idle, 0.01, rng));
		};
		expect(dashInto(9)).toContain("hit");
		expect(dashInto(10)).not.toContain("hit");
	});

	it("collects coins for points", () => {
		const s = createGame();
		s.pickups.push({
			kind: "coin",
			x: s.player.x,
			y: s.player.y,
			r: 10,
			ttl: 5,
		});
		expect(types(update(s, idle, 0.01, rng))).toContain("coin");
		expect(s.pickups).toHaveLength(0);
		expect(scoreOf(s)).toBe(50);
	});

	it("multiplies coin points for quick pickups, then resets", () => {
		const s = createGame();
		const coin = () =>
			s.pickups.push({
				kind: "coin",
				x: s.player.x,
				y: s.player.y,
				r: 10,
				ttl: 5,
			});
		coin();
		update(s, idle, 0.01, rng);
		coin();
		update(s, idle, 0.01, rng);
		expect(s.combo).toBe(2);
		expect(s.bonus).toBe(150);
		update(s, idle, 3, () => 0);
		coin();
		update(s, idle, 0.01, rng);
		expect(s.combo).toBe(1);
	});

	it("magnet pulls nearby coins toward the player", () => {
		const s = createGame();
		const { x, y } = s.player;
		s.pickups.push(
			{ kind: "magnet", x, y, r: 10, ttl: 5 },
			{ kind: "coin", x: x + 150, y, r: 10, ttl: 5 },
			{ kind: "coin", x: x + 300, y, r: 10, ttl: 5 },
		);
		update(s, idle, 0.1, rng);
		expect(s.magnet).toBeGreaterThan(0);
		update(s, idle, 0.1, rng);
		expect(s.pickups.map((p) => p.x)).toEqual([x + 118, x + 300]);
	});

	it("slow-time halves hazard speed", () => {
		const s = createGame();
		s.slow = 5;
		s.hazards.push({
			kind: "arrow",
			x: 100,
			y: 100,
			r: 5,
			vx: 200,
			vy: 0,
			ttl: 5,
		});
		update(s, idle, 0.1, rng);
		expect(s.hazards[0]?.x).toBeCloseTo(110);
	});

	it("bomb clears every hazard and pending warning", () => {
		const s = createGame();
		const { x, y } = s.player;
		s.pickups.push({ kind: "bomb", x, y, r: 10, ttl: 5 });
		s.hazards.push({ kind: "arrow", x: 50, y: 50, r: 5, vx: 0, vy: 0, ttl: 5 });
		s.warnings.push({ hazard: spawnHazard(1, s.player, rng), delay: 0.5 });
		expect(types(update(s, idle, 0.01, rng))).toContain("bomb");
		expect(s.hazards).toHaveLength(0);
		expect(s.warnings).toHaveLength(0);
	});

	it("maxed magnet, hourglass and bomb add their super effects", () => {
		const maxed = (id: "magnet" | "slow" | "bomb") =>
			createGame({
				upgrades: { shield: 0, magnet: 0, slow: 0, bomb: 0, dash: 0, [id]: 10 },
			});

		const m = maxed("magnet");
		m.magnet = 5;
		m.pickups.push({
			kind: "slow",
			x: m.player.x + 150,
			y: m.player.y,
			r: 10,
			ttl: 5,
		});
		update(m, idle, 0.1, rng);
		expect(m.pickups[0]?.x).toBeLessThan(m.player.x + 150);

		const h = maxed("slow");
		h.slow = 5;
		h.hazards.push({
			kind: "arrow",
			x: 100,
			y: 100,
			r: 5,
			vx: 200,
			vy: 0,
			ttl: 5,
		});
		update(h, idle, 0.1, rng);
		expect(h.hazards[0]?.x).toBeCloseTo(106);

		const b = maxed("bomb");
		b.pickups.push({
			kind: "bomb",
			x: b.player.x,
			y: b.player.y,
			r: 10,
			ttl: 5,
		});
		update(b, idle, 0.01, rng);
		expect(b.player.invulnerable).toBeGreaterThan(1);
	});

	it("uses the shield to absorb one hit", () => {
		const s = createGame();
		s.player.shield = 1;
		s.hazards.push({
			kind: "boulder",
			x: s.player.x,
			y: s.player.y,
			r: 18,
			vx: 0,
			vy: 0,
			ttl: 5,
		});
		const events = types(update(s, idle, 0.01, rng));
		expect(events).toContain("block");
		expect(events).not.toContain("hit");
		expect(s.player.shield).toBe(0);
		expect(s.player.invulnerable).toBeGreaterThan(0);
	});

	it("a maxed shield upgrade makes shields block 2 hits", () => {
		const s = createGame({
			upgrades: { shield: 10, magnet: 0, slow: 0, bomb: 0, dash: 0 },
			perks: true,
		});
		s.choice = ["guard", "swift", "lucky"];
		choosePerk(s, "guard");
		expect(s.player.shield).toBe(2);
		s.hazards.push({
			kind: "boulder",
			x: s.player.x,
			y: s.player.y,
			r: 18,
			vx: 0,
			vy: 0,
			ttl: 5,
		});
		expect(types(update(s, idle, 0.01, rng))).toContain("block");
		expect(s.player.shield).toBe(1);
	});

	it("awards a close-call bonus once per hazard", () => {
		const s = createGame();
		s.hazards.push({
			kind: "arrow",
			x: s.player.x + 28,
			y: s.player.y,
			r: 5,
			vx: 0,
			vy: 0,
			ttl: 5,
		});
		expect(types(update(s, idle, 0.01, rng))).toEqual(["close"]);
		expect(types(update(s, idle, 0.01, rng))).toEqual([]);
		expect(s.bonus).toBe(25);
	});

	it("ends the run on an unshielded hit", () => {
		const s = createGame();
		s.hazards.push({
			kind: "boulder",
			x: s.player.x,
			y: s.player.y,
			r: 18,
			vx: 0,
			vy: 0,
			ttl: 5,
		});
		expect(types(update(s, idle, 0.01, rng))).toContain("hit");
	});

	it("pauses for perk cards every 3 levels and applies the pick", () => {
		const s = createGame({ perks: true });
		s.time = 2 * 15 - 0.01;
		s.level = 2;
		expect(types(update(s, idle, 0.02, rng))).toContain("choice");
		const time = s.time;
		update(s, idle, 1, rng);
		expect(s.time).toBe(time);
		expect(new Set(s.choice).size).toBe(3);
		s.choice = ["guard", "swift", "lucky"];
		choosePerk(s, "guard");
		expect(s.choice).toBeNull();
		expect(s.player.shield).toBe(1);
	});

	it("doesn't offer a shield or Second Wind the player already has", () => {
		const s = createGame({ perks: true });
		s.player.shield = 1;
		s.perks.push("secondWind");
		for (let i = 0; i < 30; i++) {
			s.choice = null;
			s.time = 2 * 15 - 0.01;
			s.level = 2;
			update(s, idle, 0.02, Math.random);
			expect(s.choice).toHaveLength(3);
			expect(s.choice).not.toContain("guard");
			expect(s.choice).not.toContain("secondWind");
		}
	});

	it("summarizes picked powers with stack counts", () => {
		expect(perkSummary(["swift", "lucky", "swift"])).toBe(
			"Swift Feet x2, Lucky",
		);
	});

	it("Second Wind survives one hit, then is used up", () => {
		const s = createGame();
		s.perks.push("secondWind");
		const boulder = () =>
			s.hazards.push({
				kind: "boulder",
				x: s.player.x,
				y: s.player.y,
				r: 18,
				vx: 0,
				vy: 0,
				ttl: 5,
			});
		boulder();
		expect(types(update(s, idle, 0.01, rng))).toContain("block");
		s.player.invulnerable = 0;
		boulder();
		expect(types(update(s, idle, 0.01, rng))).toContain("hit");
	});

	it("locks a fight room until its goal is met, then pays gold", () => {
		const s = besideRoom(room(1, "fight", { kind: "survive", seconds: 6 }, []));
		expect(walkEast(s)).toContain("door");
		const d = s.dungeon;
		if (!d) throw new Error("no dungeon");
		expect(d.room.kind).toBe("fight");
		// Locked: pushing back out the west door does nothing.
		s.player.x = s.player.r;
		update(s, { dx: -1, dy: 0, dash: false }, 0.01, rng);
		expect(d.room.kind).toBe("fight");
		update(s, idle, 1, rng);
		expect(d.fightTime).toBeCloseTo(1, 1);
		d.roomTime = 5.99;
		expect(types(update(s, idle, 0.02, rng))).toContain("clear");
		// Standing around in a cleared room doesn't count as fighting.
		const fought = d.fightTime;
		update(s, idle, 5, rng);
		expect(d.fightTime).toBe(fought);
		expect(d.found).toBeGreaterThan(0);
		expect(s.hazards).toHaveLength(0);
		s.player.x = s.player.r;
		update(s, { dx: -1, dy: 0, dash: false }, 0.01, rng);
		expect(d.room.kind).toBe("start");
	});

	it("clears a coin room on its last coin", () => {
		const s = besideRoom(room(1, "fight", { kind: "coins", count: 1 }, []));
		walkEast(s);
		s.pickups.push({
			kind: "coin",
			x: s.player.x,
			y: s.player.y,
			r: 10,
			ttl: 5,
		});
		expect(types(update(s, idle, 0.01, rng))).toContain("clear");
	});

	it("opens the chest in a loot room once", () => {
		// Loot rooms count as cleared once the chest is open.
		const s = besideRoom({ ...room(1, "loot", null, []), cleared: false });
		walkEast(s);
		const chest = s.pickups.find((p) => p.kind === "chest");
		if (!chest) throw new Error("no chest");
		s.player.x = chest.x;
		s.player.y = chest.y;
		expect(types(update(s, idle, 0.01, rng))).toContain("chest");
		expect(s.dungeon?.found).toBeGreaterThan(0);
		expect(s.dungeon?.room.cleared).toBe(true);
	});

	it("the first chest brings a squire that swats a hazard, then rests", () => {
		const s = besideRoom({ ...room(1, "loot", null, []), cleared: false });
		walkEast(s);
		const chest = s.pickups.find((p) => p.kind === "chest");
		if (!chest) throw new Error("no chest");
		s.player.x = chest.x;
		s.player.y = chest.y;
		expect(types(update(s, idle, 0.01, rng))).toContain("squire");
		const at = squireAt(s);
		if (!at) throw new Error("no squire");
		const arrow = () =>
			s.hazards.push({
				kind: "arrow",
				x: at.x,
				y: at.y,
				r: 5,
				vx: 0,
				vy: 0,
				ttl: 5,
			});
		arrow();
		expect(types(update(s, idle, 0.001, rng))).toContain("swat");
		expect(s.hazards).toHaveLength(0);
		arrow();
		expect(types(update(s, idle, 0.001, rng))).not.toContain("swat");
	});

	it("hurts a boss with crystals, then the stairs lead to the next floor", () => {
		const s = besideRoom(
			room(1, "exit", { kind: "boss", boss: "golem" }, []),
			3,
		);
		expect(walkEast(s)).toContain("boss");
		const boss = s.boss;
		if (!boss) throw new Error("no boss");
		boss.x = 100;
		boss.y = 100;
		boss.target = { x: 100, y: 100 };
		const orb = () =>
			s.pickups.push({
				kind: "orb",
				x: s.player.x,
				y: s.player.y,
				r: 12,
				ttl: 5,
			});
		orb();
		expect(types(update(s, idle, 0.01, rng))).toContain("bossHit");
		expect(boss.hp).toBe(boss.maxHp - 1);
		boss.hp = 1;
		orb();
		const won = types(update(s, idle, 0.01, rng));
		expect(won).toContain("clear");
		expect(won).toContain("bossDown");
		expect(s.dungeon?.bosses).toEqual(["golem"]);
		s.player.x = STAIRS.x;
		s.player.y = STAIRS.y;
		// The stairs wait a moment after the room clears.
		expect(types(update(s, idle, 0.5, rng))).not.toContain("floor");
		const events = types(update(s, idle, 0.6, rng));
		expect(events).toContain("floor");
		expect(events).toContain("choice");
		expect(s.dungeon?.floor.depth).toBe(4);
	});

	it("finishing the last floor wins the run", () => {
		const s = besideRoom(
			room(1, "exit", { kind: "survive", seconds: 1 }, []),
			6,
		);
		walkEast(s);
		const d = s.dungeon;
		if (!d) throw new Error("no dungeon");
		d.room.cleared = true;
		d.roomTime = 5;
		s.player.x = STAIRS.x;
		s.player.y = STAIRS.y;
		expect(types(update(s, idle, 0.01, rng))).toContain("win");
		expect(s.won).toBe(true);
	});

	it("touching the boss ends the run", () => {
		const s = besideRoom(
			room(1, "exit", { kind: "boss", boss: "golem" }, []),
			3,
		);
		walkEast(s);
		if (!s.boss) throw new Error("no boss");
		s.boss.x = s.player.x;
		s.boss.y = s.player.y;
		s.boss.target = { x: s.player.x, y: s.player.y };
		expect(types(update(s, idle, 0.01, rng))).toContain("hit");
	});

	it("dash upgrades shorten the cooldown", () => {
		const s = createGame({
			upgrades: { shield: 0, magnet: 0, slow: 0, bomb: 0, dash: 5 },
		});
		expect(dashMax(s)).toBeLessThan(DASH_COOLDOWN);
	});
});

describe("hazards", () => {
	it("unlocks new kinds as the level rises", () => {
		expect(unlockedKinds(1)).toEqual(["arrow"]);
		expect(unlockedKinds(3)).toContain("bat");
		expect(unlockedKinds(4)).toContain("laser");
		expect(unlockedKinds(5)).toContain("splitter");
		expect(unlockedKinds(6)).not.toContain("meteor");
		expect(unlockedKinds(7)).toContain("meteor");
		expect(unlockedKinds(9)).toContain("wall");
	});

	it("meteors land on the target", () => {
		const target = { x: 321, y: 123, r: 14 };
		const m = spawnHazard(7, target, rng, ["meteor"]);
		expect(m).toMatchObject({ kind: "meteor", x: 321, y: 123 });
		expect(hits(target, m)).toBe(true);
	});

	it("walls hit everywhere except their gap", () => {
		const wall = spawnHazard(9, { x: 0, y: 0, r: 14 }, () => 0.25, ["wall"]);
		expect(wall.vertical).toBe(true);
		const at = (along: number) => ({ x: wall.x, y: along, r: 14 });
		expect(hits(at(wall.y), wall)).toBe(false);
		expect(hits(at(wall.y + 200), wall)).toBe(true);
		expect(hits({ x: wall.x + 100, y: wall.y + 200, r: 14 }, wall)).toBe(false);
	});

	it("spawns faster at higher levels, with a floor", () => {
		expect(hazardInterval(5)).toBeLessThan(hazardInterval(1));
		expect(hazardInterval(100)).toBe(0.25);
	});

	it("spawns off-screen aimed at the target", () => {
		const target = { x: WIDTH / 2, y: HEIGHT / 2, r: 14 };
		const h = spawnHazard(1, target, rng);
		const inside = h.x >= 0 && h.x <= WIDTH && h.y >= 0 && h.y <= HEIGHT;
		expect(inside).toBe(false);
		const dot = (target.x - h.x) * h.vx + (target.y - h.y) * h.vy;
		expect(dot).toBeGreaterThan(0);
	});

	it("bounces boulders off walls", () => {
		const h = {
			kind: "boulder" as const,
			x: 10,
			y: 300,
			r: 18,
			vx: -100,
			vy: 0,
			ttl: 5,
		};
		moveHazard(h, { x: 400, y: 300, r: 14 }, 1, 0.01);
		expect(h.vx).toBe(100);
	});

	it("lasers hit anywhere along their line", () => {
		const target = { x: 300, y: 200, r: 14 };
		const laser = spawnHazard(4, target, () => 0.99);
		expect(laser.kind).toBe("laser");
		expect(hits({ x: 300, y: 550, r: 14 }, laser)).toBe(laser.vertical);
		expect(hits({ x: 700, y: 200, r: 14 }, laser)).toBe(!laser.vertical);
		expect(hits({ x: 700, y: 550, r: 14 }, laser)).toBe(false);
	});

	it("splits lava boulders into two boulders when the fuse runs out", () => {
		const s = createGame();
		s.hazards.push({
			kind: "splitter",
			x: 100,
			y: 100,
			r: 26,
			vx: 100,
			vy: 0,
			ttl: 0.01,
		});
		expect(types(update(s, idle, 0.02, rng))).toContain("split");
		const boulders = s.hazards.filter((h) => h.kind === "boulder");
		expect(boulders).toHaveLength(2);
		expect(boulders.map((b) => Math.sign(b.vy))).toEqual([1, -1]);
	});

	it("removes hazards that leave the arena or expire", () => {
		expect(
			isAlive({ kind: "arrow", x: -100, y: 0, r: 5, vx: 0, vy: 0, ttl: 5 }),
		).toBe(false);
		expect(
			isAlive({ kind: "arrow", x: 100, y: 100, r: 5, vx: 0, vy: 0, ttl: 0 }),
		).toBe(false);
	});

	it("coasts a copy of a game along without spawning or hitting", () => {
		const s = createGame();
		s.player.moving = true;
		s.player.dir = { x: 1, y: 0 };
		const x = s.player.x;
		s.hazards.push({
			kind: "arrow",
			x: x + 30,
			y: s.player.y,
			r: 5,
			vx: -100,
			vy: 0,
			ttl: 5,
		});
		s.pickups.push({ kind: "coin", x: 50, y: 50, r: 10, ttl: 3 });
		coast(s, 0.1);
		expect(s.player.x).toBeCloseTo(x + 26, 5);
		expect(s.hazards[0]?.x).toBeCloseTo(x + 20, 5);
		expect(s.pickups[0]?.ttl).toBeCloseTo(2.9, 5);
		expect(s.hazards).toHaveLength(1);
		expect(s.warnings).toHaveLength(0);
	});

	it("drops hazards and pickups that run out while coasting", () => {
		const s = createGame();
		s.hazards.push({
			kind: "bat",
			x: 100,
			y: 100,
			r: 10,
			vx: 0,
			vy: 0,
			ttl: 0.02,
		});
		s.pickups.push({ kind: "coin", x: 50, y: 50, r: 10, ttl: 0.02 });
		coast(s, 0.05);
		expect(s.hazards).toHaveLength(0);
		expect(s.pickups).toHaveLength(0);
	});
});
