import { expect, test } from "@playwright/test";

test("Back after the home link returns to the previous project page", async ({
  page,
}) => {
  // Home lands on the project's Website check-up.
  await page.goto("/");
  await page.waitForURL(/\/p\/[^/]+\/checkup\/?$/, { timeout: 30_000 });
  const homeUrl = page.url();

  await page.goto(homeUrl.replace(/\/checkup\/?$/, "/keywords"));
  const keywordsUrl = page.url();

  await page.getByRole("link", { name: / home$/ }).click();
  await page.waitForURL(homeUrl);

  await page.goBack();
  await expect(page).toHaveURL(keywordsUrl);
});
