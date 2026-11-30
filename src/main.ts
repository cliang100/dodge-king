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
import {
	CHESTS,
	isUnlocked,
	MAP_START,
	STAGES,
	stageAt,
} from "./game/campaign";
import { choosePerk, createGame, scoreOf, update } from "./game/game";
import type { PerkId } from "./game/perks";
import { HEIGHT, overlaps, WIDTH } from "./game/world";
import { bindInput, toWorld } from "./input/input";
import { clearPendingScore, offerScore, openLeaderboard } from "./leaderboard";
import { dayKey, type RunStats, SKINS, type UpgradeId } from "./meta/economy";
import {
	applyRun,
	buyUpgrade,
	claimLogin,
	claimQuest,
	clearStage,
	freshSkins,
	loadProfile,
	openChest,
	questsFor,
	saveProfile,
} from "./meta/profile";
import { buttonAt, drawButtons } from "./render/buttons";
import { draw, type Screen } from "./render/draw";
import { createEffects, emit, stepEffects } from "./render/effects";
import { drawMap } from "./render/map";
import { king } from "./render/sprites";
import { loginPanel, questsPanel, skinsPanel, upgradesPanel } from "./ui/meta";
import {
	choicePanel,
	menuPanel,
	pausePanel,
	resultsPanel,
	stagePanel,
} from "./ui/panels";
import { hide, isOpen, show, toast } from "./ui/ui";

const MAX_DT = 0.05;
const DEATH_TIME = 0.9;
const DEATH_SLOWMO = 0.3;
const MAP_SPEED = 200;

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
const map = { ...MAP_START, moving: false };
let stageIndex = -1;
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
				{
					label: "Campaign",
					action: openMap,
					hint: "Stages and bosses on a map.",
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
	stageIndex = -1;
	game = createGame({ upgrades: profile.upgrades, perks: true });
	begin();
}

function openMap() {
	hide();
	readInput();
	if (screen !== "map") {
		stopMusic();
		music("title");
	}
	screen = "map";
	game = createGame();
}

function openStage(index: number) {
	const stage = STAGES[index];
	if (!stage || !isUnlocked(index, profile.campaign)) {
		playSound("deny");
		return;
	}
	playSound("select");
	show(
		stagePanel(
			stage,
			index === profile.campaign,
			() => playStage(index),
			openMap,
		),
		openMap,
	);
}

function playStage(index: number) {
	const stage = STAGES[index];
	if (!stage) return;
	stageIndex = index;
	game = createGame({ upgrades: profile.upgrades, stage });
	begin();
}

function walkMap(dt: number) {
	const input = readInput();
	const len = Math.hypot(input.dx, input.dy);
	map.moving = len > 0;
	if (len > 0) {
		map.x = Math.min(
			WIDTH - 12,
			Math.max(12, map.x + (input.dx / len) * MAP_SPEED * dt),
		);
		map.y = Math.min(
			HEIGHT - 12,
			Math.max(20, map.y + (input.dy / len) * MAP_SPEED * dt),
		);
	}
	for (const chest of CHESTS) {
		if (overlaps({ ...map, r: 12 }, chest) && openChest(profile, chest)) {
			saveProfile(profile);
			playSound("claim");
			toast(`Found a chest: +${chest.gold} gold`);
		}
	}
	if (input.dash) {
		const near = stageAt(map.x, map.y);
		if (near >= 0) openStage(near);
	}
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
	show(pausePanel(resume, stageIndex >= 0 ? openMap : goMenu), resume);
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
		mode: game.stage ? "campaign" : "survival",
		time: game.time,
		level: game.level,
		score: scoreOf(game),
		won: game.won,
		...game.counters,
	};
}

function finishRun() {
	screen = "over";
	const run = runStats();
	const result = applyRun(profile, run, today());
	const extra: string[] = [];
	const stage = game.stage;
	if (stage && game.won) {
		const reward = clearStage(profile, stageIndex);
		if (reward) {
			result.gold += reward;
			extra.push(`First clear: +${reward} gold`);
		}
	}
	extra.push(...freshSkins(profile).map((s) => `New skin unlocked: ${s.name}`));
	saveProfile(profile);
	music("title");
	const retry = stageIndex;
	show(
		resultsPanel(
			stage
				? {
						title: game.won ? "Stage clear!" : "Defeated",
						lines: [stage.name, `${Math.floor(run.time)} s`],
						result,
						extra,
						again: game.won ? "Continue" : "Retry",
						onAgain: game.won ? openMap : () => playStage(retry),
						menu: "Map",
						onMenu: openMap,
					}
				: {
						title: "Game Over",
						lines: [
							`Score ${run.score}`,
							`Level ${run.level}, ${Math.floor(run.time)} s`,
						],
						result,
						extra,
						again: "Play again",
						onAgain: startSurvival,
						onMenu: goMenu,
					},
		),
		stage ? openMap : goMenu,
	);
	if (!stage) offerScore(run.score, () => screen === "over");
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
			if (event.type === "win") {
				stopMusic();
				deathTimer = DEATH_TIME * 1.5;
			}
		}
		if (game.won) {
			deathTimer -= dt;
			if (deathTimer <= 0) finishRun();
		}
	}
	if (screen === "map" && !isOpen()) walkMap(dt);
	if (screen === "dying") {
		deathTimer -= dt;
		if (deathTimer <= 0) finishRun();
	}
	if (screen !== "paused") {
		stepEffects(fx, screen === "dying" ? dt * DEATH_SLOWMO : dt);
	}
	const moving = screen === "playing" || (screen === "map" && !isOpen());
	if (controls) controls.hidden = !touch.matches || !moving || !!game.choice;
	const view = {
		screen,
		game,
		best: profile.best,
		skin: skinSprites(),
		muted: isMuted(),
		music: isMusicOn(),
		touch: touch.matches,
		fx,
		clock: now / 1000,
	};
	if (screen === "map") {
		drawMap(ctx, {
			...map,
			cleared: profile.campaign,
			chests: profile.chests,
			skin: view.skin,
			touch: view.touch,
			clock: view.clock,
		});
		drawButtons(ctx, view);
	} else draw(ctx, view);
	requestAnimationFrame(frame);
}

// Browsers only allow sound after a gesture, so the title music starts on the first one.
function firstGesture() {
	unlockAudio();
	if (screen === "menu" || screen === "over" || screen === "map")
		music(song, false);
}
window.addEventListener("pointerdown", firstGesture, { capture: true });
window.addEventListener("keydown", firstGesture, { capture: true });

window.addEventListener("keydown", (e) => {
	if (e.repeat) return;
	if (screen === "map" && !isOpen()) {
		if (e.code === "Escape") goMenu();
		if (e.code === "Enter") {
			// Otherwise the same key press also clicks Play on the panel it opens.
			e.preventDefault();
			openStage(stageAt(map.x, map.y));
		}
	}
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
	else if (screen === "map" && !isOpen()) {
		const tapped = stageAt(x, y);
		if (tapped >= 0) openStage(tapped);
	}
});

document.addEventListener("visibilitychange", () => {
	if (document.hidden) pause();
});

window.addEventListener("resize", resize);
resize();
goMenu();
requestAnimationFrame(frame);
