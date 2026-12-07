import "./style.css";
import {
	currentSession,
	fetchProfile,
	flushSync,
	queueSync,
	signIn,
	signOut,
} from "./account";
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
import { BOSS_Y, BOSSES, type Boss } from "./game/boss";
import { FLOORS, makeFloor } from "./game/dungeon";
import {
	choosePerk,
	createGame,
	type GameEvent,
	LEVEL_TIME,
	scoreOf,
	TICK,
	update,
} from "./game/game";
import type { PerkId } from "./game/perks";
import { newReplay, quantize, type Replay, record } from "./game/replay";
import { HEIGHT, type Rng, seeded, WIDTH } from "./game/world";
import { bindInput, toWorld } from "./input/input";
import {
	clearPendingScore,
	offerScore,
	openLeaderboard,
	startRun,
} from "./leaderboard";
import { credentialsError } from "./meta/account";
import { dayKey, type RunStats, SKINS, type UpgradeId } from "./meta/economy";
import {
	applyRun,
	buyUpgrade,
	claimLogin,
	claimQuest,
	claimReferrals,
	createProfile,
	freshSkins,
	loadProfile,
	type Profile,
	questsFor,
	recordDungeon,
	rewardFeedback,
	saveProfile as saveLocal,
} from "./meta/profile";
import { codeOf, FEEDBACK_GOLD, isCode, WELCOME_GOLD } from "./meta/referral";
import { buttonAt } from "./render/buttons";
import { draw, type Screen, text } from "./render/draw";
import { createEffects, emit, stepEffects } from "./render/effects";
import { icons } from "./render/icons";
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
} from "./ui/panels";
import {
	drawRivals,
	hideRivals,
	receive,
	rivalList,
	rivalView,
	showRivals,
	stepRivals,
} from "./ui/rivals";
import { accountPanel, invitePanel, ratePanel, shopPanel } from "./ui/social";
import { hide, isOpen, show, toast } from "./ui/ui";
import { lobbyPanel, standingsList, versusPanel } from "./ui/versus";
import {
	join,
	leave,
	type Match,
	poll,
	SEND_EVERY,
	send,
	signal,
} from "./versus/client";
import { writeFrame } from "./versus/frame";
import { createPeers, type Peers } from "./versus/peers";
import { cleanName, isOver, PLACE_GOLD, standings } from "./versus/rooms";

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

const NAME_KEY = "dodge-king:name";
let match: Match | null = null;
let runRng: Rng | undefined;
/** The survival run's inputs, for the server to replay when the score is saved. */
let replay: Replay | null = null;
let syncTimer = 0;
let syncing = false;
let watching = 0;
let peers: Peers | null = null;
let peerTimer = 0;
/** Game events since our last frame went out each way, so opponents see the same effects. */
let peerEvents: GameEvent[] = [];
let relayEvents: GameEvent[] = [];
/** Frames go straight to other players this often, when the direct link works. */
const PEER_EVERY = 1 / 20;
let lobbyShown = "";
let last = performance.now();
let tickTime = 0;
let dashQueued = false;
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
					action: startDungeon,
					hint: "Locked rooms, loot and bosses, 6 floors deep.",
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
				{
					label: currentSession()?.name ?? "Sign in",
					icon: icons.account,
					action: () => showAccount(),
				},
			],
		),
	);
}

/** Saves on this device, and to the account when signed in. */
function saveProfile(p: Profile) {
	saveLocal(p);
	queueSync(p);
}

/** Swaps in another profile (an account's, or a fresh guest one) in place. */
function useProfile(next: Profile) {
	for (const key of Object.keys(profile))
		delete (profile as Partial<Profile>)[key as keyof Profile];
	Object.assign(profile, next);
	saveLocal(profile);
}

async function enter(
	action: "login" | "signup",
	name: string,
	password: string,
) {
	const problem = credentialsError(name, password);
	if (problem) return showAccount(problem, false, name);
	showAccount(
		action === "login" ? "Signing in..." : "Creating your account...",
		true,
		name,
	);
	try {
		useProfile(await signIn(action, name, password, profile));
		playSound("claim");
		showAccount(
			action === "login"
				? "Signed in. Your progress is loaded."
				: "Account created. Your progress is saved to it.",
		);
	} catch (e) {
		showAccount(
			e instanceof Error ? e.message : "Something went wrong",
			false,
			name,
		);
	}
}

function showAccount(status = "", busy = false, name = "") {
	show(
		accountPanel(
			currentSession()?.name ?? null,
			status,
			busy,
			{
				onSignIn: (name, password) => enter("login", name, password),
				onSignUp: (name, password) => enter("signup", name, password),
				onSignOut: () => {
					flushSync();
					signOut();
					// The account keeps its progress; this device starts over as a guest.
					useProfile(createProfile(crypto.randomUUID()));
					showAccount("Signed out.");
				},
				onBack: showMenu,
			},
			name,
		),
		showMenu,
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
		const roomId = match.room.id;
		peers = createPeers(
			profile.id,
			(to, s) => signal(roomId, profile.id, to, s),
			receive,
		);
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
	runRng = undefined;
	peers?.close();
	peers = null;
	hideRivals();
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
	sync(dt, () => poll(room.id, profile.id), 1);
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
	game = createGame();
	runRng = seeded(match.room.seed);
	replay = null;
	watching = 0;
	peerEvents = [];
	relayEvents = [];
	showRivals(
		match.room.members.filter((m) => m.id !== profile.id),
		(i) => {
			watching = i;
		},
	);
	begin();
}

const myFrame = (alive: boolean, events: GameEvent[]) =>
	writeFrame(game, alive, profile.skin, events.splice(0));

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
	sync(dt, () => send(roomId, profile.id, myFrame(true, relayEvents)));
	peerTimer -= dt;
	if (peers && peerTimer <= 0) {
		peerTimer = PEER_EVERY;
		peers.send(myFrame(true, peerEvents));
	}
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
	sync(dt, () => poll(roomId, profile.id), 0.6);
	const list = standings(match.room, match.seen, serverNow()).map((s) =>
		s.id === profile.id ? { ...s, alive: false, time: game.time } : s,
	);
	if (isOver(list)) finishVersus();
}

function watched() {
	const list = rivalList();
	return list[watching % Math.max(1, list.length)];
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

/** Drops input from before a menu or pause, so a stale key press doesn't carry into play. */
function flushInput() {
	readInput();
	dashQueued = false;
	tickTime = 0;
}

function startSurvival() {
	game = createGame({ upgrades: profile.upgrades, perks: true });
	const seed = Math.floor(Math.random() * 2 ** 31);
	runRng = seeded(seed);
	replay = newReplay(profile.upgrades);
	startRun(seed);
	begin();
}

function startDungeon() {
	runRng = undefined;
	replay = null;
	game = createGame({
		upgrades: profile.upgrades,
		floor: makeFloor(1, Math.random),
	});
	begin();
}

function begin() {
	flushInput();
	hide();
	clearPendingScore();
	setTempo(1);
	stopMusic();
	fight();
}

/** Boss cutscene, then the fight. Retries skip it; once per boss per visit is enough. */
function meetBoss(boss: Boss) {
	if (seenIntros.has(boss.id)) {
		music(boss.id);
		return;
	}
	seenIntros.add(boss.id);
	const stats = BOSSES[boss.id];
	screen = "intro";
	stopMusic();
	boss.y = -boss.r * 2;
	flushInput();
	show(
		introPanel(stats.name, stats.intro, () => babble(stats.voice), fight),
		fight,
	);
}

function fight() {
	hide();
	flushInput();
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
	show(pausePanel(resume, goMenu), resume);
}

function resume() {
	if (screen !== "paused") return;
	hide();
	flushInput();
	screen = "playing";
	music(game.boss?.id ?? "game", false);
}

function pick(perk: PerkId) {
	choosePerk(game, perk);
	replay?.picks.push(perk);
	hide();
	flushInput();
}

function gameOver() {
	screen = "dying";
	deathTimer = DEATH_TIME;
	stopMusic();
}

function runStats(): RunStats {
	return {
		mode: game.dungeon ? "campaign" : "survival",
		// Dungeon gold pays for time spent fighting, so idling in a cleared room earns nothing.
		time: game.dungeon ? game.dungeon.fightTime : game.time,
		level: game.level,
		score: scoreOf(game),
		won: game.won,
		...game.counters,
		found: game.dungeon?.found ?? 0,
		floors: game.dungeon?.floorsCleared ?? 0,
	};
}

function finishRun() {
	screen = "over";
	const run = runStats();
	const result = applyRun(profile, run, today());
	const extra: string[] = [];
	const dungeon = game.dungeon;
	if (dungeon) {
		recordDungeon(profile, dungeon.floor.depth, dungeon.bosses);
		if (dungeon.found)
			extra.push(`Found in the dungeon: ${dungeon.found} gold`);
	}
	extra.push(...freshSkins(profile).map((s) => `New skin unlocked: ${s.name}`));
	saveProfile(profile);
	reportInvite();
	music("title");
	show(
		resultsPanel(
			dungeon
				? {
						title: game.won ? "Dungeon cleared!" : "Defeated",
						lines: [
							`Reached floor ${dungeon.floor.depth}`,
							`${Math.floor(run.time)} s fighting`,
						],
						result,
						extra,
						again: "Try again",
						onAgain: startDungeon,
						onMenu: goMenu,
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
		goMenu,
	);
	if (replay) offerScore(run.score, replay, () => screen === "over");
}

function onEvent(event: GameEvent) {
	// A boss room's clear jingle would talk over the victory fanfare.
	const bossClear =
		event.type === "clear" && game.dungeon?.room.goal?.kind === "boss";
	if (!bossClear) playSound(event.type, event.combo);
	emit(fx, event);
	if (match) {
		peerEvents.push(event);
		relayEvents.push(event);
	}
	if (event.type === "level") setTempo(game.level);
	if (event.type === "boss" && game.boss) meetBoss(game.boss);
	// The fanfare plays over silence; the floor music comes back on the stairs.
	if (event.type === "bossDown") stopMusic();
	if (event.type === "floor") music("game", false);
	if (event.type === "choice" && game.choice)
		show(choicePanel(game.level, game.perks, game.choice, pick));
	if (event.type === "hit") {
		gameOver();
		if (match) {
			const roomId = match.room.id;
			peers?.send(myFrame(false, peerEvents));
			void send(roomId, profile.id, myFrame(false, relayEvents))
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

/** The rules run in fixed ticks, so a run plays out the same wherever it's replayed. */
function step(dt: number) {
	const { dx, dy, dash } = readInput();
	// A dash pressed on a frame too short for a tick waits for the next one.
	dashQueued ||= dash;
	tickTime += dt;
	while (
		tickTime >= TICK &&
		screen === "playing" &&
		!game.choice &&
		!game.won
	) {
		tickTime -= TICK;
		const input = quantize({ dx, dy, dash: dashQueued });
		dashQueued = false;
		if (replay) record(replay, input);
		for (const event of update(game, input, TICK, runRng)) onEvent(event);
	}
}

function frame(now: number) {
	const dt = Math.min((now - last) / 1000, MAX_DT);
	last = now;
	if (screen === "playing") {
		step(dt);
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
	if (screen === "dying") {
		deathTimer -= dt;
		if (deathTimer <= 0) {
			if (match) {
				screen = "spectate";
				// Start on someone still playing.
				watching = Math.max(
					0,
					rivalList().findIndex((r) => r.frame?.alive),
				);
			} else finishRun();
		}
	}
	if (screen !== "paused") {
		stepEffects(fx, screen === "dying" ? dt * DEATH_SLOWMO : dt);
	}
	const moving = screen === "playing";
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
	const target = screen === "spectate" ? watched() : undefined;
	if (match) {
		peers?.update(
			match.room.members.map((m) => m.id),
			match.signals,
		);
		// The server's frames fill in for anyone not linked directly, and make sure an
		// opponent's last frame (when they're out) isn't lost.
		for (const [id, seen] of Object.entries(match.seen))
			if (id !== profile.id && (!peers?.connected(id) || !seen.snap.alive))
				receive(id, seen.snap);
		stepRivals(dt);
		drawRivals(view, (id) => !!peers?.connected(id), target);
	}
	draw(
		ctx,
		target?.frame && target.state
			? rivalView(target, target.state, target.frame, view)
			: view,
	);
	if (screen === "spectate") {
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
	if (screen === "menu" || screen === "over" || screen === "playing")
		music(song, false);
}
window.addEventListener("pointerdown", firstGesture, { capture: true });
window.addEventListener("keydown", firstGesture, { capture: true });

window.addEventListener("keydown", (e) => {
	if (e.repeat) return;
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
	else if (match && screen === "spectate") watching++;
});

window.addEventListener("pagehide", () => {
	leaveMatch();
	flushSync();
});

document.addEventListener("visibilitychange", () => {
	if (document.hidden) pause();
});

window.addEventListener("resize", resize);
resize();
/**
 * Dev-only shortcuts to preview content without playing up to it (npm run dev):
 * ?boss=golem or ?boss=bat (walk right for the intro), ?floor=1-6, ?level=N (survival), ?gold=N.
 * Vite drops this from production builds.
 */
function startPreview(): boolean {
	const q = new URLSearchParams(location.search);
	const gold = Number(q.get("gold"));
	if (gold > 0) {
		profile.gold = gold;
		saveProfile(profile);
	}
	const boss = q.get("boss");
	const floor = Number(q.get("floor"));
	const level = Number(q.get("level"));
	if (boss === "golem" || boss === "bat") {
		game = createGame({
			upgrades: profile.upgrades,
			floor: {
				depth: boss === "golem" ? 3 : FLOORS,
				rooms: [
					{
						gx: 0,
						gy: 0,
						kind: "start",
						doors: ["e"],
						goal: null,
						cleared: true,
						seen: true,
					},
					{
						gx: 1,
						gy: 0,
						kind: "exit",
						doors: ["w"],
						goal: { kind: "boss", boss },
						cleared: false,
						seen: true,
					},
				],
			},
		});
	} else if (floor >= 1 && floor <= FLOORS) {
		game = createGame({
			upgrades: profile.upgrades,
			floor: makeFloor(floor, Math.random),
		});
	} else if (level > 1) {
		startSurvival();
		game.time = (level - 1) * LEVEL_TIME - 0.01;
		return true;
	} else return false;
	begin();
	return true;
}

readReferral();
if (!(import.meta.env.DEV && startPreview())) goMenu();
// Load the account's latest progress, in case it was played on another device.
fetchProfile()
	.then((p) => {
		if (!p) return;
		useProfile(p);
		if (screen === "menu") showMenu();
	})
	.catch(() => {
		// offline or signed out: keep playing on this device's copy
	});
requestAnimationFrame(frame);
