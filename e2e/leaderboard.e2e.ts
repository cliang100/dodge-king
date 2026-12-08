import { expect, test } from "@playwright/test";
import { play } from "../src/game/replay";

test("a signed-in player's run is replayed to the same score it showed", async ({
	page,
}) => {
	test.setTimeout(90_000);
	await page.addInitScript(() =>
		localStorage.setItem(
			"dodge-king:session",
			JSON.stringify({ token: "test-token", name: "wasd" }),
		),
	);
	const scores = [{ name: "Ana", score: 500_000 }];
	let seed = -1;
	await page.route("/api/scores", (route) => {
		const req = route.request();
		if (req.method() === "POST") {
			expect(req.headers().authorization).toBe("Bearer test-token");
			const body = req.postDataJSON();
			if (body.action === "start") {
				seed = body.seed;
				return route.fulfill({ json: { ticket: "run-ticket" } });
			}
			expect(body.ticket).toBe("run-ticket");
			// Played back in Node, like the real server does.
			scores.push({ name: "wasd", score: play(body.replay, seed).score });
		}
		return route.fulfill({ json: scores });
	});

	await page.goto("/");
	// Collect the daily reward with the keyboard, so the mouse doesn't hover a menu button.
	await page.keyboard.press("Enter");
	await page.keyboard.press("KeyL");
	await expect(page.locator("#scores")).toContainText("Ana");
	await expect(page.locator("#submit-score")).toBeHidden();
	await page.keyboard.press("Escape");

	// A few moves and a dash, then standing still until the king gets hit.
	await page.keyboard.press("Enter");
	await page.keyboard.down("KeyD");
	await page.waitForTimeout(400);
	await page.keyboard.press("Space");
	await page.keyboard.down("KeyW");
	await page.waitForTimeout(300);
	await page.keyboard.up("KeyD");
	await page.keyboard.up("KeyW");
	await expect(page.locator("#save")).toBeFocused({ timeout: 75_000 });
	await expect(page.locator("#save")).toHaveText("Save as wasd");
	const shown = (await page.locator("#status").textContent())?.match(
		/with (\d+)/,
	)?.[1];
	await page.keyboard.press("Enter");
	await expect(page.locator("#scores")).toContainText(`wasd${shown}`);
	await expect(page.locator("#submit-score")).toBeHidden();
});
