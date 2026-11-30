import "./style.css";
import { isMuted, toggleMute, unlockAudio } from "./audio/engine";
import {
	isMusicOn,
	type Song,
	setTempo,
	startMusic,
	stopMusic,
	toggleMusic,
} from "./audio/music";
import { playSound } from "./audio/sfx";
import { choosePerk, createGame, scoreOf, update } from "./game/game";
import type { PerkId } from "./game/perks";
import { HEIGHT, WIDTH } from "./game/world";
import { bindInput, toWorld } from "./input/input";
import { clearPendingScore, offerScore, openLeaderboard } from "./leaderboard";
import { dayKey, type RunStats, SKINS, type UpgradeId } from "./meta/economy";
import {
	applyRun,
	buyUpgrade,
	claimLogin,
	claimQuest,
	freshSkins,
	loadProfile,
	questsFor,
	saveProfile,
} from "./meta/profile";
import { buttonAt } from "./render/buttons";
import { draw, type Screen } from "./render/draw";
import { createEffects, emit, stepEffects } from "./render/effects";
import { king } from "./render/sprites";
import { loginPanel, questsPanel, skinsPanel, upgradesPanel } from "./ui/meta";
import { choicePanel, menuPanel, pausePanel, resultsPanel } from "./ui/panels";
import { hide, show } from "./ui/ui";

const MAX_DT = 0.05;
const DEATH_TIME = 0.9;
const DEATH_SLOWMO = 0.3;

function getCanvas() {
	const canvas = document.querySelector<HTMLCanvasElement>("#game");
	const ctx = canvas?.getContext("2d");
	if (!canvas || !ctx) throw new Error("Canvas 2D is not supported");
	return { canvas, ctx };
}

const { canvas, ctx } = getCanvas();
const readInput = bindInput();
const touch = matchMedia("(pointer: coarse)");
const controls = document.querySelector<HTMLElement>("#controls");
const fx = createEffects(
	matchMedia("(prefers-reduced-motion: reduce)").matches,
);
const profile = loadProfile();
const today = () => dayKey(new Date());

let game = createGame();
let screen: Screen = "menu";
let song: Song = "title";
let deathTimer = 0;
let last = performance.now();

function resize() {
	const scale = (canvas.clientWidth / WIDTH) * devicePixelRatio;
	canvas.width = Math.round(WIDTH * scale);
	canvas.height = Math.round(HEIGHT * scale);
	ctx.setTransform(scale, 0, 0, scale, 0, 0);
}

function music(name: Song, fromTop = true) {
	song = name;
	startMusic(fromTop, name);
}

function goMenu() {
	screen = "menu";
	game = createGame();
	stopMusic();
	music("title");
	showMenu();
}

function claimable() {
	const day = today();
	return questsFor(profile, day).filter(
		(q) =>
			!profile.quests.claimed.includes(q.id) &&
			(profile.quests.progress[q.id] ?? 0) >= q.target,
	).length;
}

function showMenu() {
	const reward = claimLogin(profile, today());
	if (reward) {
		saveProfile(profile);
		playSound("claim");
		show(loginPanel(profile.login.streak, reward, showMenu));
		return;
	}
	const ready = claimable();
	show(
		menuPanel(
			profile.gold,
			[
				{
					label: "Survival",
					action: startSurvival,
					hint: "Endless. Pick a power every 3 levels.",
				},
				{ label: "Upgrades", action: showUpgrades },
				{ label: "Skins", action: showSkins },
				{
					label: "Quests",
					action: showQuests,
					badge: ready > 0 && String(ready),
				},
			],
			[{ label: "Leaderboard", action: openLeaderboard }],
		),
	);
}

function showUpgrades() {
	show(
		upgradesPanel(
			profile,
			(id: UpgradeId) => {
				playSound(buyUpgrade(profile, id) ? "buy" : "deny");
				saveProfile(profile);
				showUpgrades();
			},
			showMenu,
		),
		showMenu,
	);
}

function showSkins() {
	show(
		skinsPanel(
			profile,
			(id) => {
				profile.skin = id;
				saveProfile(profile);
				showSkins();
			},
			showMenu,
		),
		showMenu,
	);
}

function showQuests() {
	show(
		questsPanel(
			profile,
			today(),
			(id) => {
				if (claimQuest(profile, today(), id)) playSound("claim");
				saveProfile(profile);
				showQuests();
			},
			showMenu,
		),
		showMenu,
	);
}

function skinSprites() {
	const skin = SKINS.find((s) => s.id === profile.skin) ?? SKINS[0];
	return skin ? king(skin.id, skin.colors) : king("classic", {});
}

function startSurvival() {
	game = createGame({ upgrades: profile.upgrades, perks: true });
	begin();
}

function begin() {
	readInput();
	hide();
	clearPendingScore();
	screen = "playing";
	playSound("start");
	setTempo(1);
	stopMusic();
	music("game");
}

function pause() {
	if (screen !== "playing" || game.choice) return;
	screen = "paused";
	stopMusic();
	show(pausePanel(resume, goMenu), resume);
}

function resume() {
	if (screen !== "paused") return;
	hide();
	readInput();
	screen = "playing";
	music("game", false);
}

function pick(perk: PerkId) {
	choosePerk(game, perk);
	hide();
	readInput();
}

function gameOver() {
	screen = "dying";
	deathTimer = DEATH_TIME;
	stopMusic();
}

function runStats(): RunStats {
	return {
		mode: "survival",
		time: game.time,
		level: game.level,
		score: scoreOf(game),
		won: false,
		...game.counters,
	};
}

function finishRun() {
	screen = "over";
	const run = runStats();
	const result = applyRun(profile, run, today());
	const skins = freshSkins(profile).map((s) => `New skin unlocked: ${s.name}`);
	saveProfile(profile);
	music("title");
	show(
		resultsPanel({
			title: "Game Over",
			lines: [
				`Score ${run.score}`,
				`Level ${run.level}, ${Math.floor(run.time)} s`,
			],
			result,
			extra: skins,
			again: "Play again",
			onAgain: startSurvival,
			onMenu: goMenu,
		}),
		goMenu,
	);
	offerScore(run.score, () => screen === "over");
}

function frame(now: number) {
	const dt = Math.min((now - last) / 1000, MAX_DT);
	last = now;
	if (screen === "playing") {
		for (const event of update(game, readInput(), dt)) {
			playSound(event.type, event.combo);
			emit(fx, event);
			if (event.type === "level") setTempo(game.level);
			if (event.type === "choice" && game.choice)
				show(choicePanel(game.choice, pick));
			if (event.type === "hit") gameOver();
		}
	}
	if (screen === "dying") {
		deathTimer -= dt;
		if (deathTimer <= 0) finishRun();
	}
	if (screen !== "paused") {
		stepEffects(fx, screen === "dying" ? dt * DEATH_SLOWMO : dt);
	}
	if (controls)
		controls.hidden = !touch.matches || screen !== "playing" || !!game.choice;
	draw(ctx, {
		screen,
		game,
		best: profile.best,
		skin: skinSprites(),
		muted: isMuted(),
		music: isMusicOn(),
		touch: touch.matches,
		fx,
		clock: now / 1000,
	});
	requestAnimationFrame(frame);
}

// Browsers only allow sound after a gesture, so the title music starts on the first one.
function firstGesture() {
	unlockAudio();
	if (screen === "menu" || screen === "over") music(song, false);
}
window.addEventListener("pointerdown", firstGesture, { capture: true });
window.addEventListener("keydown", firstGesture, { capture: true });

window.addEventListener("keydown", (e) => {
	if (e.repeat) return;
	if (e.code === "Escape" || e.code === "KeyP") {
		if (screen === "playing") pause();
	} else if (e.code === "KeyM") {
		toggleMute();
	} else if (e.code === "KeyN") {
		toggleMusic();
	} else if (e.code === "KeyL" && (screen === "menu" || screen === "over")) {
		openLeaderboard();
	}
});

canvas.addEventListener("pointerdown", (e) => {
	const { x, y } = toWorld(canvas, e);
	const button = buttonAt(screen, x, y);
	if (button === "pause") {
		if (screen === "playing") pause();
		else resume();
	} else if (button === "sound") toggleMute();
	else if (button === "music") toggleMusic();
	else if (button === "scores") openLeaderboard();
});

document.addEventListener("visibilitychange", () => {
	if (document.hidden) pause();
});

window.addEventListener("resize", resize);
resize();
goMenu();
requestAnimationFrame(frame);
