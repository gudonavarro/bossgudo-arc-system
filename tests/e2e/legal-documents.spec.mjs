import { test, expect } from "@playwright/test";

test("legal links open dismissible dialogs and return to the originating page", async ({ page }) => {
  await page.goto("/");

  const footerLegal = page.getByRole("navigation", { name: "Legal" });
  await footerLegal.getByRole("link", { name: "Privacy Policy" }).click();
  const privacyDialog = page.locator('dialog[aria-labelledby="privacy-policy-title"]');
  await expect(privacyDialog).toBeVisible();
  await expect(privacyDialog.getByRole("heading", { level: 1 })).toHaveText("Privacy Policy");
  await privacyDialog.getByRole("button", { name: "Close" }).click();
  await expect(page).toHaveURL(/\/$/);

  await page.goto("/register");
  await page.getByRole("link", { name: "Terms of Use" }).click();
  const termsDialog = page.locator('dialog[aria-labelledby="terms-of-use-title"]');
  await expect(termsDialog).toBeVisible();
  await expect(termsDialog.locator("article section")).toHaveCount(17);
  await termsDialog.getByRole("button", { name: "Close" }).click();
  await expect(page).toHaveURL(/\/register$/);

  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/privacy-policy?from=%2Fregister");
  await expect(page.locator('dialog[aria-labelledby="privacy-policy-title"]')).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});
