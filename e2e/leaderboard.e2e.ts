import { expect, test } from "@playwright/test";

test("a signed-in player's top score is saved under their account name", async ({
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
	await page.route("/api/scores", (route) => {
		const req = route.request();
		if (req.method() === "POST") {
			expect(req.headers().authorization).toBe("Bearer test-token");
			scores.push({ name: "wasd", score: req.postDataJSON().score });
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

	// Standing still eventually gets the king hit.
	await page.keyboard.press("Enter");
	await expect(page.locator("#save")).toBeFocused({ timeout: 75_000 });
	await expect(page.locator("#save")).toHaveText("Save as wasd");
	await page.keyboard.press("Enter");
	await expect(page.locator("#scores")).toContainText("wasd");
	await expect(page.locator("#submit-score")).toBeHidden();
});
