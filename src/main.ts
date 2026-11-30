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
import { babble, playSound } from "./audio/sfx";
import { BOSS_Y, BOSSES } from "./game/boss";
import {
	CHESTS,
	isUnlocked,
	MAP_START,
	STAGES,
	stageAt,
} from "./game/campaign";
import { choosePerk, createGame, scoreOf, update } from "./game/game";
import type { PerkId } from "./game/perks";
import { HEIGHT, overlaps, type Rng, WIDTH } from "./game/world";
import { bindInput, toWorld } from "./input/input";
import { clearPendingScore, offerScore, openLeaderboard } from "./leaderboard";
import { dayKey, type RunStats, SKINS, type UpgradeId } from "./meta/economy";
import {
	applyRun,
	buyUpgrade,
	claimLogin,
	claimQuest,
	claimReferrals,
	clearStage,
	freshSkins,
	loadProfile,
	openChest,
	questsFor,
	rewardFeedback,
	saveProfile,
} from "./meta/profile";
import { codeOf, FEEDBACK_GOLD, isCode, WELCOME_GOLD } from "./meta/referral";
import { buttonAt, drawButtons } from "./render/buttons";
import { draw, type Screen, text } from "./render/draw";
import { createEffects, emit, stepEffects } from "./render/effects";
import { icons } from "./render/icons";
import { drawMap } from "./render/map";
import { drawSnapshot } from "./render/spectate";
import { king } from "./render/sprites";
import { referralCount, reportReferral, sendFeedback } from "./social";
import { load, save } from "./storage";
import { loginPanel, questsPanel, skinsPanel, upgradesPanel } from "./ui/meta";
import {
	choicePanel,
	introPanel,
	menuPanel,
	pausePanel,
	resultsPanel,
	stagePanel,
} from "./ui/panels";
import { invitePanel, ratePanel, shopPanel } from "./ui/social";
import { hide, isOpen, show, toast } from "./ui/ui";
import { lobbyPanel, standingsList, versusPanel } from "./ui/versus";
import {
	join,
	leave,
	type Match,
	poll,
	SEND_EVERY,
	seeded,
	send,
	toSnap,
} from "./versus/client";
import { cleanName, isOver, PLACE_GOLD, standings } from "./versus/rooms";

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

const NAME_KEY = "dodge-king:name";
let match: Match | null = null;
let matchRng: Rng | undefined;
let syncTimer = 0;
let syncing = false;
let watching = 0;
let lobbyShown = "";
let last = performance.now();
const seenIntros = new Set<string>();
const BOSS_DROP_SPEED = 320;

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
					icon: icons.survival,
					action: startSurvival,
					hint: "Endless. Pick a power every 3 levels.",
				},
				{
					label: "Campaign",
					icon: icons.campaign,
					action: openMap,
					hint: "Stages and bosses on a map.",
				},
				{
					label: "Versus",
					icon: icons.versus,
					action: () => showVersus(),
					hint: "Outlast up to 3 other players online.",
				},
				{ label: "Upgrades", icon: icons.upgrades, action: showUpgrades },
				{ label: "Skins", icon: icons.skins, action: showSkins },
				{
					label: "Quests",
					icon: icons.quests,
					action: showQuests,
					badge: ready > 0 && String(ready),
				},
			],
			[
				{
					label: "Leaderboard",
					icon: icons.leaderboard,
					action: openLeaderboard,
				},
				{ label: "Shop", icon: icons.shop, action: () => showShop() },
				{ label: "Invite friends", icon: icons.invite, action: showInvite },
				{
					label: "Rate the game",
					icon: icons.rate,
					action: () => showRate(),
					badge: !profile.feedback && `+${FEEDBACK_GOLD}`,
				},
			],
		),
	);
}

function showUpgrades(bought?: UpgradeId) {
	show(
		upgradesPanel(
			profile,
			(id: UpgradeId) => {
				const ok = buyUpgrade(profile, id);
				playSound(ok ? "buy" : "deny");
				saveProfile(profile);
				showUpgrades(ok ? id : undefined);
			},
			showMenu,
			bought,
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

function showVersus(status = "", busy = false) {
	screen = "menu";
	show(
		versusPanel(load(NAME_KEY) ?? "", status, busy, {
			onQuick: (name) => findMatch(name),
			onPrivate: (name) => findMatch(name, { private: true }),
			onCode: (name, code) => findMatch(name, { code }),
			onBack: showMenu,
		}),
		showMenu,
	);
}

async function findMatch(
	rawName: string,
	opts: { code?: string; private?: boolean } = {},
) {
	const name = cleanName(rawName);
	if (!name) {
		playSound("deny");
		showVersus("Use 1-12 letters, numbers, spaces, or _ . -");
		return;
	}
	save(NAME_KEY, name);
	showVersus("Finding a room...", true);
	try {
		match = await join(profile.id, name, opts);
		screen = "lobby";
		lobbyShown = "";
		syncTimer = 0;
	} catch (e) {
		playSound("deny");
		showVersus(
			e instanceof Error ? e.message : "Versus is unavailable right now",
		);
	}
}

function leaveMatch() {
	if (match) leave(match.room.id, profile.id);
	match = null;
	matchRng = undefined;
}

/** Server time, from our clock plus the measured offset. */
const serverNow = () => Date.now() + (match?.offset ?? 0);

/** Polls the lobby and starts the match when the countdown ends. */
function tickLobby(dt: number) {
	if (!match) return;
	const { room } = match;
	const left =
		room.startAt === null ? null : (room.startAt - serverNow()) / 1000;
	if (left !== null && left <= 0) {
		startVersus();
		return;
	}
	const shown = `${room.members.map((m) => m.id).join()}|${left === null ? "" : Math.ceil(left)}`;
	if (shown !== lobbyShown) {
		lobbyShown = shown;
		show(
			lobbyPanel(room, profile.id, left, () => {
				leaveMatch();
				showVersus();
			}),
			() => {
				leaveMatch();
				showVersus();
			},
		);
	}
	sync(dt, () => poll(room.id), 1);
}

/** Runs `request` every `every` seconds, one at a time, and keeps the latest match state. */
function sync(dt: number, request: () => Promise<Match>, every = SEND_EVERY) {
	syncTimer -= dt;
	if (syncTimer > 0 || syncing || !match) return;
	syncTimer = every;
	syncing = true;
	const roomId = match.room.id;
	request()
		.then((next) => {
			if (match?.room.id === roomId) match = next;
		})
		.catch(() => {
			// a dropped update is fine; the next one catches up
		})
		.finally(() => {
			syncing = false;
		});
}

function startVersus() {
	if (!match) return;
	stageIndex = -1;
	game = createGame();
	matchRng = seeded(match.room.seed);
	watching = 0;
	begin();
}

const opponents = () =>
	match
		? standings(match.room, match.seen, serverNow()).filter(
				(s) => s.id !== profile.id,
			)
		: [];

function finishVersus() {
	if (!match) return;
	screen = "over";
	stopMusic();
	const list = standings(match.room, match.seen, serverNow());
	// Our own result is known locally even if the last update didn't arrive.
	const mine = list.find((s) => s.id === profile.id);
	if (mine) {
		mine.time = game.time;
		mine.alive = game.won;
	}
	list.sort((a, b) => Number(b.alive) - Number(a.alive) || b.time - a.time);
	const place = list.findIndex((s) => s.id === profile.id) + 1;
	const contested = list.length >= 2;
	const run = {
		...runStats(),
		mode: "versus" as const,
		won: contested && place === 1,
	};
	const result = applyRun(profile, run, today());
	const bonus = contested ? (PLACE_GOLD[place - 1] ?? 0) : 0;
	profile.gold += bonus;
	result.gold += bonus;
	if (run.won) profile.stats.versusWins++;
	const extra = freshSkins(profile).map((s) => `New skin unlocked: ${s.name}`);
	saveProfile(profile);
	if (run.won) playSound("win");
	reportInvite();
	music("title");
	leaveMatch();
	show(
		resultsPanel({
			title: place === 1 && contested ? "You win!" : `Place ${place}`,
			lines: [`You lasted ${Math.floor(game.time)} s`],
			body: standingsList(list, profile.id),
			result,
			extra,
			again: "Play again",
			onAgain: () => showVersus(),
			onMenu: goMenu,
		}),
		goMenu,
	);
}

/** Sends our state while playing; ends the match when we've outlasted everyone. */
function tickVersus(dt: number) {
	if (!match) return;
	const roomId = match.room.id;
	sync(dt, () => send(roomId, profile.id, toSnap(game, true)));
	const others = opponents();
	if (others.length && others.every((s) => !s.alive && s.time < game.time)) {
		game.won = true;
		finishVersus();
	}
}

/** After we're out: watch the others until the match is decided. */
function tickSpectate(dt: number) {
	if (!match) return;
	const roomId = match.room.id;
	sync(dt, () => poll(roomId), 0.6);
	const list = standings(match.room, match.seen, serverNow()).map((s) =>
		s.id === profile.id ? { ...s, alive: false, time: game.time } : s,
	);
	if (isOver(list)) finishVersus();
}

function watched() {
	const list = opponents();
	const target = list[watching % Math.max(1, list.length)];
	const snap = target && match?.seen[target.id]?.snap;
	return target && snap ? { name: target.name, snap } : null;
}

function showShop(status = "") {
	show(
		shopPanel(
			profile.gold,
			status,
			() => {
				playSound("deny");
				showShop(
					"Purchases aren't switched on yet. They need a payment account and player logins first.",
				);
			},
			showMenu,
		),
		showMenu,
	);
}

function showInvite() {
	const code = codeOf(profile.id);
	const link = `${location.origin}/?ref=${code}`;
	let friends: number | null = null;
	const render = () =>
		show(
			invitePanel(link, friends, profile.referral.claimed, {
				copy: () => {
					navigator.clipboard
						?.writeText(link)
						.then(() => toast("Link copied"))
						.catch(() => toast("Couldn't copy, select the link instead"));
				},
				share:
					"share" in navigator
						? () => {
								navigator
									.share({
										title: "Dodge King",
										text: "Can you outlast me?",
										url: link,
									})
									.catch(() => {});
							}
						: undefined,
				claim: () => {
					const gold = claimReferrals(profile, friends ?? 0);
					if (gold) {
						saveProfile(profile);
						playSound("claim");
						toast(`+${gold} gold`);
					}
					render();
				},
				back: showMenu,
			}),
			showMenu,
		);
	render();
	referralCount(code)
		.then((count) => {
			friends = count;
			if (isOpen()) render();
		})
		.catch(() => toast("Couldn't check invites right now"));
}

function showRate(status = "", busy = false) {
	show(
		ratePanel(
			profile.feedback,
			status,
			(rating, text) => {
				if (busy) return;
				showRate("Sending...", true);
				sendFeedback(profile.id, { rating, text })
					.then(() => {
						const gold = rewardFeedback(profile);
						saveProfile(profile);
						playSound("claim");
						showRate(gold ? `Thanks! +${gold} gold` : "Thanks!");
					})
					.catch(() => showRate("Couldn't send it, try again"));
			},
			showMenu,
		),
		showMenu,
	);
}

/** Remembers who invited this player, from a ?ref= link. */
function readReferral() {
	const url = new URL(location.href);
	const code = url.searchParams.get("ref");
	if (!code) return;
	url.searchParams.delete("ref");
	history.replaceState(null, "", url);
	if (isCode(code) && !profile.referral.by && codeOf(profile.id) !== code) {
		profile.referral.by = code;
		saveProfile(profile);
	}
}

/** Credits whoever invited this player, once they've finished a run. */
function reportInvite() {
	const { by, reported } = profile.referral;
	if (!by || reported) return;
	reportReferral(by, profile.id)
		.then(() => {
			profile.referral.reported = true;
			profile.gold += WELCOME_GOLD;
			saveProfile(profile);
			toast(`Welcome gift from your friend: +${WELCOME_GOLD} gold`);
		})
		.catch(() => {
			// tried again after the next run
		});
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
	setTempo(1);
	stopMusic();
	const boss = game.boss;
	// Retries skip the cutscene; once per boss per visit is enough.
	if (boss && !seenIntros.has(boss.id)) {
		seenIntros.add(boss.id);
		const stats = BOSSES[boss.id];
		screen = "intro";
		boss.y = -boss.r * 2;
		show(
			introPanel(stats.name, stats.intro, () => babble(stats.voice), fight),
			fight,
		);
		return;
	}
	fight();
}

function fight() {
	hide();
	readInput();
	if (game.boss) game.boss.y = BOSS_Y;
	screen = "playing";
	playSound("start");
	music(game.boss?.id ?? "game");
}

function pause() {
	// Versus keeps running for everyone else, so it can't pause.
	if (screen !== "playing" || game.choice || match) return;
	screen = "paused";
	stopMusic();
	show(pausePanel(resume, stageIndex >= 0 ? openMap : goMenu), resume);
}

function resume() {
	if (screen !== "paused") return;
	hide();
	readInput();
	screen = "playing";
	music(game.boss?.id ?? "game", false);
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
	reportInvite();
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
		for (const event of update(game, readInput(), dt, matchRng)) {
			playSound(event.type, event.combo);
			emit(fx, event);
			if (event.type === "level") setTempo(game.level);
			if (event.type === "choice" && game.choice)
				show(choicePanel(game.level, game.perks, game.choice, pick));
			if (event.type === "hit") {
				gameOver();
				if (match) {
					const roomId = match.room.id;
					void send(roomId, profile.id, toSnap(game, false))
						.then((next) => {
							if (match?.room.id === roomId) match = next;
						})
						.catch(() => {});
				}
			}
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
	if (screen === "intro" && game.boss)
		game.boss.y = Math.min(BOSS_Y, game.boss.y + BOSS_DROP_SPEED * dt);
	if (screen === "playing" && match) tickVersus(dt);
	if (screen === "lobby") tickLobby(dt);
	if (screen === "spectate") tickSpectate(dt);
	if (screen === "map" && !isOpen()) walkMap(dt);
	if (screen === "dying") {
		deathTimer -= dt;
		if (deathTimer <= 0) {
			if (match) screen = "spectate";
			else finishRun();
		}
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
		canPause: !match,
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
	const target = match ? watched() : null;
	if (target && screen === "playing")
		drawSnapshot(ctx, target.snap, target.name, view.skin, 584, 76, 200);
	if (screen === "spectate") {
		if (target)
			drawSnapshot(ctx, target.snap, target.name, view.skin, 0, 0, WIDTH);
		ctx.textAlign = "center";
		ctx.textBaseline = "bottom";
		text(
			ctx,
			`You're out. Spectating${opponents().length > 1 ? " (Tab or tap to switch)" : ""}`,
			WIDTH / 2,
			HEIGHT - 90,
			18,
		);
	}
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
	} else if (e.code === "Tab" && match) {
		e.preventDefault();
		watching++;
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
	const button = buttonAt({ screen, canPause: !match }, x, y);
	if (button === "pause") {
		if (screen === "playing") pause();
		else resume();
	} else if (button === "sound") toggleMute();
	else if (button === "music") toggleMusic();
	else if (button === "scores") openLeaderboard();
	else if (match && (screen === "spectate" || (x > 584 && y > 76 && y < 230)))
		watching++;
	else if (screen === "map" && !isOpen()) {
		const tapped = stageAt(x, y);
		if (tapped >= 0) openStage(tapped);
	}
});

window.addEventListener("pagehide", leaveMatch);

document.addEventListener("visibilitychange", () => {
	if (document.hidden) pause();
});

window.addEventListener("resize", resize);
resize();
readReferral();
goMenu();
requestAnimationFrame(frame);
