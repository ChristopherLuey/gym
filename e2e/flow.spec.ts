import { test, expect, type Page } from "@playwright/test";
const button = (p: Page, name: string) =>
  p.getByRole("button", { name, exact: true });
async function open(p: Page, date = "2026-10-19T19:00:00Z") {
  await p.clock.setFixedTime(new Date(date));
  await p.goto("./");
  await button(p, "Continue").click();
  await button(p, "Continue").click();
  await button(p, "Get started").click();
}
test("rapid entry, interrupted draft, automatic rest, defer and resume on the same set", async ({
  page: p,
}) => {
  await open(p);
  await button(p, "Start workout").click();
  const weight = p.getByLabel("Set weight", { exact: true });
  await weight.pressSequentially("125.5", { delay: 0 });
  await expect(weight).toHaveValue("125.5");
  await button(p, "Pause workout").click();
  await p.getByRole("heading", { name: "Paused" }).waitFor();
  await p.reload();
  await button(p, "Resume workout").last().click();
  await expect(weight).toHaveValue("125.5");
  await button(p, "Set complete").click();
  await expect(p.getByRole("heading", { name: "Rest" })).toBeVisible();
  await p.clock.setFixedTime(new Date("2026-10-19T19:03:00Z"));
  await expect(p.getByRole("heading", { name: "Set 2 of 4" })).toBeVisible();
  await expect(weight).toHaveValue("125.5");
  await button(p, "Busy?").click();
  await button(p, "Do Lat pulldown next").click();
  await expect(p.getByRole("heading", { name: "Lat pulldown" })).toBeVisible();
  await button(p, "Workout plan").click();
  await p
    .getByRole("dialog")
    .getByRole("button", { name: /Leg press/ })
    .click();
  await button(p, "Pause workout").click();
  await button(p, "Back to Today").click();
  await expect(p.locator(".day-heading")).toContainText("Leg press · Set 1");
  await button(p, "Resume workout").click();
  await expect(p.getByRole("heading", { name: "Leg press" })).toBeVisible();
  await expect(p.getByLabel("Sets complete", { exact: true })).toHaveText(
    "1/24",
  );
});
test("train early with an intentional zero load and keep Friday next", async ({
  page: p,
}) => {
  await open(p, "2026-10-20T19:00:00Z");
  await button(p, "Start early").click();
  await expect(button(p, "Set complete")).toBeDisabled();
  await p.getByLabel("Set weight").fill("0");
  await button(p, "Set complete").click();
  await p.getByRole("heading", { name: "Rest" }).waitFor();
  await button(p, "Workout plan").click();
  await p
    .getByRole("dialog")
    .getByRole("button", { name: "Finish early" })
    .click();
  await button(p, "Save workout").click();
  await button(p, "Done").click();
  await p.clock.setFixedTime(new Date("2026-10-21T19:00:00Z"));
  await p.reload();
  await expect(p.locator(".day-heading")).toContainText("Full Body C");
  await p.getByRole("link", { name: "Progress" }).click();
  await expect(p.locator(".progress-week")).toContainText("1/3 planned");
});
test("a failed set write preserves a decimal draft and retries once", async ({
  page: p,
}) => {
  await open(p);
  await button(p, "Start workout").click();
  const weight = p.getByLabel("Set weight", { exact: true });
  await weight.fill("45.25");
  await p.evaluate(() => {
    const original = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function (value, key) {
      if (this.name === "live" && value?.value?.entries[0]?.sets[0]?.done) {
        IDBObjectStore.prototype.put = original;
        throw new DOMException("Simulated full storage", "QuotaExceededError");
      }
      return key === undefined
        ? original.call(this, value)
        : original.call(this, value, key);
    };
  });
  await button(p, "Set complete").click();
  await expect(p.getByRole("alert")).toContainText("Change not saved");
  await expect(p.getByLabel("Sets complete", { exact: true })).toHaveText(
    "0/24",
  );
  await expect(weight).toHaveValue("45.25");
  await button(p, "Retry set").click();
  await expect(p.getByRole("alert")).toHaveCount(0);
  await expect(p.getByRole("heading", { name: "Rest" })).toBeVisible();
  // The guide changes screens only after the IndexedDB transaction commits.
  // Verify the recovered rest state and the subsequent skip independently.
  await p.reload();
  await expect(p.getByRole("heading", { name: "Rest" })).toBeVisible();
  await button(p, "Skip rest").click();
  await expect(p.getByRole("heading", { name: "Set 2 of 4" })).toBeVisible();
  await expect(weight).toHaveValue("45.25");
  await p.reload();
  await expect(weight).toHaveValue("45.25");
  await expect(p.getByLabel("Sets complete", { exact: true })).toHaveText(
    "1/24",
  );
});
test("meal shortcuts work with details off and weigh-ins update the same day", async ({
  page: p,
}) => {
  await open(p);
  await button(p, "More").click();
  await p.getByRole("link", { name: "Nutrition" }).click();
  await button(p, "Skip detailed food tracking").click();
  await button(p, "+ Protein shake 25 g").click();
  await expect(p.locator(".protein-total")).toContainText("25");
  await button(p, "Undo").click();
  await expect(p.locator(".protein-total")).toContainText("0");
  await p.getByLabel("Weight today (lb)").fill("135");
  await button(p, "Save weigh-in").click();
  await p.getByRole("link", { name: "Progress" }).click();
  await button(p, "Bodyweight").click();
  await expect(p.locator(".progress-chart-value")).toContainText("135");
  await p.getByLabel("Weight today (lb)").fill("136");
  await button(p, "Save weigh-in").click();
  await expect(p.locator(".progress-chart-value")).toContainText("136");
  await expect(p.locator(".progress-chart-value")).toContainText("Baseline");
});
