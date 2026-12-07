export const WIDTH = 800;
export const HEIGHT = 600;

export type Rng = () => number;

/** Same seed, same rolls, so everyone in a versus room faces the same hazards. */
export function seeded(seed: number): Rng {
	let a = seed >>> 0;
	return () => {
		a = (a + 0x6d2b79f5) >>> 0;
		let t = a;
		t = Math.imul(t ^ (t >>> 15), t | 1);
		t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
		return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
	};
}

export interface Circle {
	x: number;
	y: number;
	r: number;
}

export const overlaps = (a: Circle, b: Circle) =>
	(a.x - b.x) ** 2 + (a.y - b.y) ** 2 < (a.r + b.r) ** 2;
