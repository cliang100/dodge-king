import type { GameEvent } from "../game/game";
import { getEngine } from "./engine";

function tone(
	freq: number,
	duration: number,
	type: OscillatorType = "square",
	endFreq = freq,
	delay = 0,
) {
	const engine = getEngine();
	if (!engine) return;
	const { ctx } = engine;
	const t = ctx.currentTime + delay;
	const osc = ctx.createOscillator();
	const gain = ctx.createGain();
	osc.type = type;
	osc.frequency.setValueAtTime(freq, t);
	osc.frequency.exponentialRampToValueAtTime(endFreq, t + duration);
	gain.gain.setValueAtTime(0.12, t);
	gain.gain.exponentialRampToValueAtTime(0.001, t + duration);
	osc.connect(gain).connect(engine.sfx);
	osc.start(t);
	osc.stop(t + duration);
}

export type SoundName =
	| GameEvent["type"]
	| "start"
	| "hover"
	| "select"
	| "back"
	| "buy"
	| "deny"
	| "claim"
	| "win";

const sounds: Record<SoundName, (combo: number) => void> = {
	hover: () => tone(1200, 0.03, "triangle"),
	select: () => {
		tone(660, 0.05);
		tone(990, 0.08, "square", 990, 0.05);
	},
	back: () => tone(500, 0.08, "triangle", 300),
	buy: () => {
		for (const [i, f] of [523, 659, 784, 1047].entries())
			tone(f, 0.09, "square", f, i * 0.05);
		tone(1568, 0.35, "triangle", 2093, 0.2);
	},
	deny: () => tone(150, 0.18, "square", 110),
	claim: () => {
		for (const [i, f] of [659, 880, 1047, 1319].entries())
			tone(f, 0.09, "triangle", f, i * 0.07);
	},
	win: () => {
		for (const [i, f] of [523, 659, 784, 1047, 784, 1047].entries())
			tone(f, 0.14, "square", f, i * 0.12);
	},
	start: () => tone(440, 0.15, "square", 880),
	coin: (combo) => {
		const pitch = 2 ** ((combo - 1) / 6);
		tone(988 * pitch, 0.06);
		tone(1319 * pitch, 0.12, "square", 1319 * pitch, 0.06);
	},
	shield: () => tone(330, 0.3, "triangle", 990),
	dash: () => tone(700, 0.12, "triangle", 200),
	magnet: () => tone(520, 0.25, "triangle", 260),
	slow: () => tone(880, 0.5, "sine", 220),
	bomb: () => tone(160, 0.6, "sawtooth", 30),
	split: () => tone(180, 0.2, "square", 60),
	close: () => tone(1500, 0.05, "triangle", 1800),
	block: () => tone(220, 0.25, "sawtooth", 110),
	hit: () => tone(300, 0.7, "sawtooth", 40),
	choice: () => tone(660, 0.3, "triangle", 1320),
	orb: () => tone(1046, 0.2, "sine", 2093),
	bossHit: () => {
		tone(200, 0.3, "sawtooth", 60);
		tone(1500, 0.15, "square", 400, 0.05);
	},
	level: () => {
		for (const [i, f] of [523, 659, 784].entries())
			tone(f, 0.12, "square", f, i * 0.1);
	},
	door: () => tone(240, 0.15, "triangle", 360),
	squire: () => {
		for (const [i, f] of [392, 523, 659, 784].entries())
			tone(f, 0.12, "triangle", f, i * 0.08);
	},
	swat: () => tone(900, 0.1, "square", 300),
	// Victory fanfare after a boss falls: a quick run up, then a held chord.
	bossDown: () => {
		const run = [523, 659, 784, 1047, 784, 1047];
		for (const [i, f] of run.entries()) tone(f, 0.13, "square", f, i * 0.11);
		for (const f of [523, 659, 784, 1047])
			tone(f, 1.1, "triangle", f, run.length * 0.11 + 0.05);
	},
	boss: () => {
		tone(80, 0.9, "sawtooth", 40);
		tone(120, 0.9, "square", 60, 0.1);
	},
	clear: () => {
		for (const [i, f] of [659, 784, 988, 1319].entries())
			tone(f, 0.1, "square", f, i * 0.07);
	},
	floor: () => {
		for (const [i, f] of [784, 659, 523, 392].entries())
			tone(f, 0.14, "triangle", f, i * 0.1);
	},
	chest: () => {
		for (const [i, f] of [523, 784, 1047, 1568].entries())
			tone(f, 0.12, "square", f, i * 0.06);
	},
};

export const playSound = (name: SoundName, combo = 1) => sounds[name](combo);

/** One "talking" blip for cutscene text, around `pitch` Hz. */
export const babble = (pitch: number) =>
	tone(pitch * (0.85 + Math.random() * 0.3), 0.05, "square");
