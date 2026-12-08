import { describe, expect, it } from "vitest";
import {
	addMember,
	createRoom,
	isOpen,
	isOver,
	MAX_LAG,
	MAX_PLAYERS,
	ROOM_TTL,
	STALE,
	standings,
} from "./rooms";

const seen = (t: number, alive: boolean, at = 0) => ({
	snap: { t, score: 0, alive },
	at,
});

describe("rooms", () => {
	it("closes when full, too old, or about to start", () => {
		let room = createRoom("r", 0, () => 0.5);
		for (let i = 0; i < MAX_PLAYERS; i++)
			room = addMember(room, { id: `p${i}`, name: "x", joined: 0 }, 0);
		expect(isOpen(room, 0)).toBe(false);
		expect(isOpen(createRoom("r", 0, Math.random), ROOM_TTL + 1)).toBe(false);
		const started = { ...createRoom("r", 0, Math.random), startAt: 500 };
		expect(isOpen(started, 0)).toBe(false);
	});

	it("ranks by time survived and counts silent players as out", () => {
		let room = createRoom("r", 0, () => 0.5);
		for (const id of ["a", "b", "c"])
			room = addMember(room, { id, name: id, joined: 0 }, 0);
		const list = standings(
			room,
			{ a: seen(30, false), b: seen(50, false), c: seen(10, true, 0) },
			STALE + 1,
		);
		expect(list.map((s) => s.id)).toEqual(["b", "a", "c"]);
		expect(list.every((s) => !s.alive)).toBe(true);
		expect(isOver(list)).toBe(true);
	});

	it("counts a player with no updates yet as still in, for a while", () => {
		let room = createRoom("r", 0, () => 0.5);
		for (const id of ["a", "b"])
			room = addMember(room, { id, name: id, joined: 0 }, 0);
		room = { ...room, startAt: 1000 };
		expect(standings(room, {}, 2000).every((s) => s.alive)).toBe(true);
		expect(standings(room, {}, 1000 + STALE).some((s) => s.alive)).toBe(false);
	});

	it("counts a player whose game falls behind the match clock as out", () => {
		let room = createRoom("r", 0, () => 0.5);
		for (const id of ["a", "b"])
			room = addMember(room, { id, name: id, joined: 0 }, 0);
		room = { ...room, startAt: 0 };
		const at = 20_000;
		const list = standings(
			room,
			{ a: seen(19, true, at), b: seen(19 - MAX_LAG, true, at) },
			at,
		);
		expect(list.find((s) => s.id === "a")?.alive).toBe(true);
		expect(list.find((s) => s.id === "b")?.alive).toBe(false);
	});

	it("ends once the last player standing outlasts everyone", () => {
		let room = createRoom("r", 0, () => 0.5);
		for (const id of ["a", "b"])
			room = addMember(room, { id, name: id, joined: 0 }, 0);
		expect(
			isOver(standings(room, { a: seen(20, false), b: seen(15, true) }, 0)),
		).toBe(false);
		expect(
			isOver(standings(room, { a: seen(20, false), b: seen(21, true) }, 0)),
		).toBe(true);
	});
});
