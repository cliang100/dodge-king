import { describe, expect, it } from "vitest";
import { doorAt, makeFloor, neighbor, OPPOSITE } from "./dungeon";
import { HEIGHT } from "./world";

function seeded(seed: number) {
	return () => {
		seed = (seed * 1103515245 + 12345) % 2 ** 31;
		return seed / 2 ** 31;
	};
}

describe("dungeon floors", () => {
	it("builds connected floors with one exit, a loot room and matching doors", () => {
		for (let seed = 1; seed <= 50; seed++) {
			const floor = makeFloor(4, seeded(seed));
			expect(floor.rooms).toHaveLength(8);
			expect(floor.rooms[0]?.kind).toBe("start");
			expect(floor.rooms.filter((r) => r.kind === "exit")).toHaveLength(1);
			for (const room of floor.rooms) {
				for (const d of room.doors) {
					expect(neighbor(floor, room, d)?.doors).toContain(OPPOSITE[d]);
				}
			}
			// Every room is reachable from the start.
			const seen = new Set([floor.rooms[0]]);
			const queue = [floor.rooms[0]];
			for (const room of queue) {
				if (!room) continue;
				for (const d of room.doors) {
					const next = neighbor(floor, room, d);
					if (next && !seen.has(next)) {
						seen.add(next);
						queue.push(next);
					}
				}
			}
			expect(seen.size).toBe(floor.rooms.length);
		}
	});

	it("puts the boss behind the exit on boss floors", () => {
		const exit = makeFloor(3, seeded(7)).rooms.find((r) => r.kind === "exit");
		expect(exit?.goal).toEqual({ kind: "boss", boss: "golem" });
	});

	it("only opens doors that exist and aren't locked", () => {
		const floor = makeFloor(2, seeded(3));
		const start = floor.rooms[0];
		if (!start) throw new Error("no start");
		const dir = start.doors[0];
		expect(dir).toBeDefined();
		const fight = dir && neighbor(floor, start, dir);
		if (!fight) throw new Error("no neighbor");
		const atWest = { x: 14, y: HEIGHT / 2, r: 14 };
		expect(doorAt({ ...start, doors: ["w"] }, atWest, -1, 0)).toBe("w");
		expect(doorAt({ ...start, doors: ["e"] }, atWest, -1, 0)).toBeNull();
		expect(
			doorAt({ ...fight, doors: ["w"], cleared: false }, atWest, -1, 0),
		).toBe(fight.goal ? null : "w");
	});
});
