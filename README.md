# Dodge King

A small browser arcade game. You're a king stuck in an arena: dodge whatever flies in, grab coins, and survive as long as you can. It gets faster every 15 seconds and new hazards show up as you level.

## Modes

- **Survival**: endless. New hazards keep arriving (meteors from level 7, walls with one gap from level 9). Every 3 levels the game pauses and you pick one of three run-only powers (faster feet, a shield now, double coins, a second life...).
- **Campaign**: a 6-floor roguelike dungeon. Each floor is a few connected rooms; fight rooms lock their doors until you survive or collect enough coins. Find the loot room's chest, risk a harder side room for more gold, and take the stairs in the exit room to pick a power and go deeper. The Stone Golem (floor 3) and the Bat Queen (floor 6) guard the stairs, have intro cutscenes and their own music, and can only be hurt by grabbing the blue crystals that appear.
- **Versus**: up to 4 players start together on the same seed; whoever survives longest wins. Opponents' games play live beside your arena (above it on a phone held upright), drawn exactly as they see them, and once you're out you spectate full size (Tab or tap to switch, or click a view). Quick match, or a private room with a 4-letter code. Upgrades are off in versus.

## Progression

Every run pays gold: 1 per second survived, 2 per coin, plus bonuses for first-time survival milestones, gold found in the dungeon and versus placements.

- **Upgrades** (main menu): permanent boosts to the shield, magnet, hourglass, bomb and dash, 10 levels each. Each level costs about 1.7x the last, so maxing everything takes a long time. Level 10 adds a super effect (a 2-hit shield, a dash that passes through hazards, and so on).
- **Skins**: unlocked by reaching survival levels, surviving 3 minutes, beating each boss, winning a versus match, and a 7-day login streak.
- **Daily quests**: three per day, the same for everyone, reset at midnight.
- **Login rewards**: a 7-day streak from 50 to 500 gold; missing a day starts it over.
- **Invite friends**: share your link; you get 200 gold per friend who finishes a run (up to 10), and they get 100.
- **Rate the game**: a star rating and an optional note, stored for the developer; it pays 100 gold once whatever the rating.
- **Shop**: gold packs are listed, but buying is switched off until there are player accounts and a payment provider (see below).

## Controls

| Action                  | Keyboard                           | Touch                 |
| ----------------------- | ---------------------------------- | --------------------- |
| Move                    | WASD / arrow keys                  | Joystick              |
| Dash                    | Shift or Space                     | Dash button           |
| Menus                   | Arrows/WASD, Enter, Esc to go back | Tap                   |
| Pick a power            | 1 / 2 / 3                          | Tap a card            |
| Pause                   | Esc or P (not in versus)           | Pause button          |
| Switch spectated player | Tab                                | Tap the corner view   |
| Sound / music           | M / N                              | Buttons, bottom right |
| Leaderboard             | L                                  | Button, bottom right  |

The joystick and dash button only show up on touch devices.

## Hazards

- **Arrow** (level 1): flies straight at where you were
- **Boulder** (level 2): bounces off the walls
- **Bat** (level 3): slow, but follows you
- **Laser** (level 4): fires across a full row or column
- **Lava boulder** (level 5): splits in two after a few seconds

A red marker flashes at the edge before anything enters.

## Pickups

- **Coin**: 50 points, with a multiplier (up to x5) for grabbing them quickly in a row
- **Shield**: absorbs one hit
- **Magnet**: pulls nearby coins to you
- **Hourglass**: slows everything but you
- **Bomb**: clears the arena

Narrowly missing a hazard gives a small bonus too.

## Online features

The leaderboard, versus rooms, invites and feedback run as Netlify Functions (`netlify/functions/`) backed by Netlify Blobs, so they only work on the deployed site or with `netlify dev`. Deploy previews use separate stores from production. Feedback can be read in the Netlify UI under Blobs, store `feedback`.

**Accounts** (name and password) save the profile on the server, and only signed-in players can post to the leaderboard, under their account name. Passwords are hashed with PBKDF2 (600k rounds); sessions are signed tokens that last 90 days; 5 wrong passwords lock an account for 5 minutes. Accounts need a `SESSION_SECRET` environment variable in Netlify (Site configuration > Environment variables), a long random string such as the output of `openssl rand -base64 32`. Without it, sign-in replies "Accounts aren't set up". Changing it signs everyone out.

**Anti-cheat.** The game never reports a score. Starting a survival run gets a signed run ticket holding the run's seed; the game steps its rules at a fixed 120 Hz and records the inputs (direction, dash, power picks) each tick. Saving a score sends that recording, and the server plays the run back from the seed and saves the score it gets. A ticket works once, for an hour, only for its own player, and a run can't last longer than the time since its ticket or use upgrades the account doesn't own. Versus rejects survival times longer than the match has been running, and counts a player out if their game falls 5 s behind the match clock (slow motion). Moderation is still there for anything that gets through (a bot that really plays, for example): set an `ADMIN_KEY` environment variable in Netlify (another `openssl rand -base64 32`), then remove a name from the board, and optionally ban the account from posting, with:

```sh
curl -X DELETE https://dodge-king.netlify.app/api/scores \
  -H "x-admin-key: <ADMIN_KEY>" -d '{"name": "cheater", "ban": true}'
```

Versus players link to each other directly over WebRTC during the lobby countdown (the versus function passes the connection offers along) and send their whole game 20 times a second. The function also keeps the standings and relays each player's game every 0.4 s, which is what you see (marked "delayed") if a direct link can't be made. There's no TURN server, so players behind strict firewalls get the delayed view; add one if that turns out to be common.

## Not done yet

- **Real-money purchases.** Progress (gold, upgrades) is saved in the browser's localStorage, so anyone can edit it. Selling gold needs player accounts with a server-side wallet first, then a payment provider (Stripe on the web, Apple/Google in-app purchases in store apps).
- **Referral abuse.** Anyone can report made-up player ids, so referral rewards are capped at 10 per player. Tie them to accounts once there's a login.

## Running locally

Requires Node 24.

```bash
npm install
npm run dev        # http://localhost:5173
```

In dev, URL shortcuts jump straight to content: `?boss=golem` or `?boss=bat` (walk right for the intro and boss music), `?floor=1` to `?floor=6`, `?level=9` (survival), `?gold=100000`. They aren't in production builds.

| Script             | What it does                                           |
| ------------------ | ------------------------------------------------------ |
| `npm run build`    | Type-check and build to `dist/`                        |
| `npm run lint`     | Biome lint + format check (`npm run format` to fix)    |
| `npm test`         | Unit tests (Vitest)                                    |
| `npm run test:e2e` | Browser smoke test against the built game (Playwright) |

## How it's built

TypeScript, Vite, and the Canvas 2D API, with no game engine. Gameplay is drawn on the canvas; menus are HTML laid over it (`src/ui/`). Sprites are pixel art defined as strings in code, and all sound and music are generated with the Web Audio API, so there are no asset files.

- `src/game/`: game rules (movement, hazards, pickups, scoring). Pure logic, unit tested.
- `src/render/`: drawing, sprites, particles, and on-screen buttons
- `src/audio/`: sound effects and the music sequencer
- `src/input/`: keyboard, joystick, and dash button
- `netlify/functions/`: the leaderboard API
