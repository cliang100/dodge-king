import { expect, type Page, test } from "@playwright/test";
import { handle } from "../netlify/functions/versus";
import { memoryStore } from "../src/versus/memory-store";

// Both players talk to the real versus handler, backed by memory instead of Netlify Blobs.
test("two players match up, watch each other live, and both see the final standings", async ({
	browser,
}) => {
	test.setTimeout(120_000);
	const store = memoryStore();
	const open = async (name: string) => {
		const page = await (await browser.newContext()).newPage();
		await page.route("/api/versus*", async (route) => {
			const req = route.request();
			const res = await handle(
				new Request(req.url(), {
					method: req.method(),
					body: req.postData() ?? undefined,
				}),
				store,
			);
			await route.fulfill({ status: res.status, json: await res.json() });
		});
		await page.goto("/");
		await page.getByRole("button", { name: "Collect" }).click();
		await page.getByRole("button", { name: "Versus" }).click();
		await page.locator("#ui").getByLabel("Your name").fill(name);
		await page.getByRole("button", { name: "Quick match" }).click();
		return page;
	};
	const ana = await open("Ana");
	await expect(ana.getByText("Waiting for another player")).toBeVisible();
	const bo = await open("Bo");
	await expect(bo.getByText(/Starting in/)).toBeVisible();

	// Each sees the other's game beside their own, over the direct link (not the delayed relay).
	const live = { timeout: 15_000 };
	await expect(ana.locator(".rival span")).toHaveText(/^Bo {2}\d+ s$/, live);
	await expect(bo.locator(".rival span")).toHaveText(/^Ana {2}\d+ s$/, live);

	// Nobody moves, so both get hit eventually and the match ends.
	const finished = async (page: Page) => {
		await expect(page.getByRole("button", { name: "Play again" })).toBeVisible({
			timeout: 100_000,
		});
		await expect(page.locator(".players li")).toHaveCount(2);
	};
	await Promise.all([finished(ana), finished(bo)]);
});
