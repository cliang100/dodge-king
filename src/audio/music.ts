import { load, save } from "../storage";
import { type AudioEngine, getEngine } from "./engine";

const MUSIC_KEY = "dodge-king:music";
const VOLUME = 0.5;
const BASE_BPM = 132;
const MAX_BPM = 180;
const LOOKAHEAD = 0.12;
const TICK_MS = 25;

// MIDI notes per 16th step (lead) and per 8th step (bass); 0 is a rest. One bar per line.
// biome-ignore format: keep the bar layout
const GAME_LEAD = [
	69, 0, 72, 0, 76, 0, 74, 72, 69, 0, 72, 0, 76, 79, 76, 74,
	72, 0, 74, 0, 76, 0, 72, 0, 67, 0, 69, 0, 71, 0, 72, 74,
	69, 0, 72, 0, 76, 0, 81, 79, 77, 0, 76, 0, 74, 0, 72, 0,
	71, 0, 72, 74, 76, 0, 74, 72, 71, 0, 67, 0, 69, 0, 0, 0,
];
// biome-ignore format: keep the bar layout
const GAME_BASS = [
	45, 57, 45, 57, 45, 57, 45, 57,
	41, 53, 41, 53, 43, 55, 43, 55,
	45, 57, 45, 57, 41, 53, 41, 53,
	40, 52, 40, 52, 40, 52, 40, 52,
];

// A slower, brighter fanfare for the menus.
// biome-ignore format: keep the bar layout
const TITLE_LEAD = [
	72, 0, 0, 72, 76, 0, 79, 0, 84, 0, 0, 0, 79, 0, 76, 0,
	77, 0, 0, 77, 81, 0, 84, 0, 83, 0, 81, 0, 79, 0, 0, 0,
	76, 0, 0, 76, 79, 0, 84, 0, 88, 0, 86, 0, 84, 0, 81, 0,
	79, 0, 81, 0, 83, 0, 79, 0, 84, 0, 0, 0, 0, 0, 0, 0,
];
// biome-ignore format: keep the bar layout
const TITLE_BASS = [
	48, 55, 52, 55, 48, 55, 52, 55,
	53, 60, 57, 60, 55, 62, 59, 62,
	48, 55, 52, 55, 45, 52, 48, 52,
	43, 50, 47, 50, 48, 55, 48, 0,
];

// Stone Golem: slow and heavy, low minor riff with pounding drums.
// biome-ignore format: keep the bar layout
const GOLEM_LEAD = [
	57, 0, 57, 60, 57, 0, 55, 0, 53, 0, 52, 0, 53, 55, 57, 0,
	57, 0, 57, 60, 62, 0, 60, 0, 58, 0, 57, 0, 55, 0, 0, 0,
	57, 0, 57, 60, 57, 0, 55, 0, 53, 0, 52, 0, 53, 55, 57, 0,
	60, 0, 62, 0, 64, 0, 65, 64, 62, 0, 60, 0, 57, 0, 0, 0,
];
// biome-ignore format: keep the bar layout
const GOLEM_BASS = [
	33, 33, 33, 45, 33, 33, 31, 43,
	29, 29, 29, 41, 31, 31, 31, 43,
	33, 33, 33, 45, 33, 33, 31, 43,
	36, 36, 38, 38, 40, 40, 33, 45,
];

// Bat Queen: fast, frantic arpeggios that flutter up and down.
// biome-ignore format: keep the bar layout
const QUEEN_LEAD = [
	74, 77, 81, 77, 74, 77, 81, 86, 85, 81, 76, 81, 85, 88, 85, 81,
	74, 77, 81, 77, 74, 77, 81, 86, 84, 79, 76, 79, 84, 86, 84, 79,
	77, 81, 84, 81, 77, 81, 84, 89, 88, 84, 79, 84, 88, 91, 88, 84,
	86, 0, 85, 0, 81, 0, 77, 0, 76, 77, 79, 81, 82, 81, 79, 76,
];
// biome-ignore format: keep the bar layout
const QUEEN_BASS = [
	38, 50, 38, 50, 45, 57, 45, 57,
	38, 50, 38, 50, 43, 55, 43, 55,
	41, 53, 41, 53, 36, 48, 36, 48,
	46, 58, 45, 57, 43, 55, 40, 52,
];

export type Song = "game" | "title" | "golem" | "bat";

const SONGS: Record<
	Song,
	{ lead: number[]; bass: number[]; bpm: number; drums: boolean }
> = {
	game: { lead: GAME_LEAD, bass: GAME_BASS, bpm: BASE_BPM, drums: true },
	title: { lead: TITLE_LEAD, bass: TITLE_BASS, bpm: 104, drums: false },
	golem: { lead: GOLEM_LEAD, bass: GOLEM_BASS, bpm: 112, drums: true },
	bat: { lead: QUEEN_LEAD, bass: QUEEN_BASS, bpm: 168, drums: true },
};

let song = SONGS.game;
let enabled = load(MUSIC_KEY) !== "0";
let timer: ReturnType<typeof setInterval> | undefined;
let step = 0;
let nextTime = 0;
/** Survival speeds its song up each level; every other song keeps its own tempo. */
let gameBpm = BASE_BPM;
let noise: AudioBuffer | null = null;

const freq = (midi: number) => 440 * 2 ** ((midi - 69) / 12);
const stepLength = () => 60 / (song === SONGS.game ? gameBpm : song.bpm) / 4;

function voice(
	{ ctx, music }: AudioEngine,
	type: OscillatorType,
	f: number,
	t: number,
	duration: number,
	volume: number,
	endFreq = f,
) {
	const osc = ctx.createOscillator();
	const gain = ctx.createGain();
	osc.type = type;
	osc.frequency.setValueAtTime(f, t);
	osc.frequency.exponentialRampToValueAtTime(endFreq, t + duration);
	gain.gain.setValueAtTime(volume, t);
	gain.gain.exponentialRampToValueAtTime(0.001, t + duration);
	osc.connect(gain).connect(music);
	osc.start(t);
	osc.stop(t + duration);
}

function drum(
	{ ctx, music }: AudioEngine,
	t: number,
	duration: number,
	volume: number,
	cutoff: number,
) {
	if (!noise) {
		noise = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
		const data = noise.getChannelData(0);
		for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
	}
	const src = ctx.createBufferSource();
	const filter = ctx.createBiquadFilter();
	const gain = ctx.createGain();
	src.buffer = noise;
	filter.type = "highpass";
	filter.frequency.value = cutoff;
	gain.gain.setValueAtTime(volume, t);
	gain.gain.exponentialRampToValueAtTime(0.001, t + duration);
	src.connect(filter).connect(gain).connect(music);
	src.start(t);
	src.stop(t + duration);
}

function playStep(engine: AudioEngine, s: number, t: number) {
	const len = stepLength();
	const lead = song.lead[s % song.lead.length];
	if (lead) voice(engine, "square", freq(lead), t, len * 0.9, 0.06);
	const bass = s % 2 === 0 ? song.bass[(s / 2) % song.bass.length] : 0;
	if (bass) voice(engine, "triangle", freq(bass), t, len * 1.8, 0.2);
	if (!song.drums) return;
	if (s % 8 === 0) voice(engine, "sine", 150, t, 0.15, 0.35, 40);
	if (s % 8 === 4) drum(engine, t, 0.12, 0.12, 1500);
	if (s % 2 === 1) drum(engine, t, 0.03, 0.04, 7000);
}

function schedule() {
	const engine = getEngine();
	if (!engine) return;
	while (nextTime < engine.ctx.currentTime + LOOKAHEAD) {
		playStep(engine, step, nextTime);
		nextTime += stepLength();
		step++;
	}
}

function applyVolume() {
	const engine = getEngine();
	if (engine) engine.music.gain.value = enabled ? VOLUME : 0;
}

/** Starts `name`, from the top when it changes or `fromTop` is set. */
export function startMusic(fromTop: boolean, name: Song = "game") {
	const engine = getEngine();
	if (!engine) return;
	if (fromTop || song !== SONGS[name]) step = 0;
	song = SONGS[name];
	applyVolume();
	if (timer) return;
	nextTime = engine.ctx.currentTime + 0.05;
	timer = setInterval(schedule, TICK_MS);
}

export function stopMusic() {
	clearInterval(timer);
	timer = undefined;
}

export const setTempo = (level: number) => {
	gameBpm = Math.min(MAX_BPM, BASE_BPM + (level - 1) * 6);
};

export const isMusicOn = () => enabled;

export function toggleMusic() {
	enabled = !enabled;
	save(MUSIC_KEY, enabled ? "1" : "0");
	applyVolume();
}
