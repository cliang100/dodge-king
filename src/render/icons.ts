// Small pixel icons for the HTML menus, drawn with the same palette as the game sprites.
import type { PerkId } from "../game/perks";
import type { UpgradeId } from "../meta/economy";
import * as sprites from "./sprites";

const { build } = sprites;

export const icons = {
	survival: build([
		".rr...rr.",
		"rrrr.rrrr",
		"rwrrrrrrr",
		"rrrrrrrrr",
		".rrrrrrr.",
		"..rrrrr..",
		"...rrr...",
		"....r....",
	]),
	campaign: build([
		"n........",
		"nrrrrr...",
		"nrrrrrrr.",
		"nrrrrrrr.",
		"nrrr.....",
		"n........",
		"n........",
		"nn.......",
	]),
	versus: build([
		"m.......m",
		".m.....m.",
		"..m...m..",
		"...m.m...",
		"....m....",
		"...m.m...",
		".nn...nn.",
		"nn.....nn",
	]),
	upgrades: build([
		"....y....",
		"...yyy...",
		"..yyyyy..",
		".yyyyyyy.",
		"...yyy...",
		"...yyy...",
		"...YYY...",
		"...YYY...",
	]),
	skins: build([
		"y...y...y",
		"yy.yyy.yy",
		"yyyyyyyyy",
		"yyryyyCyy",
		"yyyyyyyyy",
		"YYYYYYYYY",
	]),
	quests: build([
		".nnnnnnn.",
		"nmmmmmmmn",
		".mkkkkkm.",
		".mmmmmmm.",
		".mkkkkm..",
		".mmmmmmm.",
		"nmmmmmmmn",
		".nnnnnnn.",
	]),
	leaderboard: build([
		"yyyyyyyyy",
		"YyyyyyyyY",
		"Y.yyyyy.Y",
		".YyyyyyY.",
		"...yyy...",
		"....y....",
		"...YYY...",
		"..YYYYY..",
	]),
	shop: sprites.coin[0] as sprites.Sprite,
	invite: build([
		"mmmmmmmmm",
		"mhmmmmmhm",
		"mmhmmmhmm",
		"mmmhmhmmm",
		"mmmmhmmmm",
		"mmmmmmmmm",
	]),
	rate: build([
		"....y....",
		"...yyy...",
		"yyyyyyyyy",
		".yyyyyyy.",
		"..yyyyy..",
		".yyy.yyy.",
		".yy...yy.",
	]),
	account: build([
		"...sss...",
		"..sssss..",
		"..sksks..",
		"..sssss..",
		"...sss...",
		".rrrrrrr.",
		"rrrrrrrrr",
		"rrrrrrrrr",
	]),
	dash: build([
		"....CCC..",
		"C..CCCCC.",
		"...CwCCCC",
		"CC.CCCCCC",
		"...CCCCCC",
		"C..CCCCC.",
		"....CCC..",
	]),
};

export type IconName = keyof typeof icons;

export const UPGRADE_ICONS: Record<UpgradeId, sprites.Sprite> = {
	shield: sprites.shield,
	magnet: sprites.magnet,
	slow: sprites.hourglass,
	bomb: sprites.bomb,
	dash: icons.dash,
};

export const PERK_ICONS: Record<PerkId, sprites.Sprite> = {
	guard: sprites.shield,
	swift: icons.dash,
	quickDash: icons.dash,
	goldRush: sprites.coin[0] as sprites.Sprite,
	lucky: icons.rate,
	bigMagnet: sprites.magnet,
	heavyAir: sprites.hourglass,
	secondWind: icons.survival,
};

const urls = new Map<sprites.Sprite, string>();

/** A data URL for an <img>, cached so menus don't re-encode on every redraw. */
export function iconUrl(sprite: sprites.Sprite): string {
	let url = urls.get(sprite);
	if (!url) {
		url = sprite.toDataURL();
		urls.set(sprite, url);
	}
	return url;
}
