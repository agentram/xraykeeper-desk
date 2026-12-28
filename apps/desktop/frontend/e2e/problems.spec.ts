import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";

// The page asks the worker all the time. A request that is open when a journey ends is no failure of it.
test.afterEach(({ page }) => page.unrouteAll({ behavior: "ignoreErrors" }));

// Two fake nodes: the first has the monitoring of another computer and one problem, the second has none.
test.describe.configure({ mode: "serial" });
test.use({ baseURL: process.env.XRAYKEEPER_E2E_PROBLEMS_URL });

async function shot(page: Page, name: string) {
  if (!process.env.XRAYKEEPER_DESK_SCREENSHOTS) return;
  for (const theme of ["light", "dark"]) {
    await page.evaluate((value) => (document.documentElement.dataset.theme = value), theme);
    await page.screenshot({ path: `${process.env.XRAYKEEPER_DESK_SCREENSHOTS}/${name}-${theme}.png` });
  }
}
/** What the page asks of the host of Desk, by the name of the method. */
function calls(page: Page, method: string) {
  const found: unknown[][] = [];
  page.on("request", (request) => {
    if (!request.url().endsWith("/wails/runtime")) return;
    const { args } = request.postDataJSON() ?? {};
    if (args?.methodName === `main.DeskService.${method}`) found.push(args.args);
  });
  return found;
}
const problems = (page: Page) => page.getByRole("region", { name: "Problems found by the servers" });

test("the logs of all servers are read once, and a server that is down is named", async ({ page }) => {
  await page.goto("/");
  await expect(problems(page)).toBeVisible({ timeout: 30_000 });
  await page.request.post("/fixture/down?on=true");
  const plans = calls(page, "OperationPlan");
  try {
    await page.getByRole("navigation").getByRole("button", { name: "Logs", exact: true }).click();
    const lines = page.getByRole("region", { name: "Lines of all servers, times in UTC" });
    await expect(lines.getByRole("row")).toHaveCount(3, { timeout: 40_000 });
    await expect(lines.getByRole("row").first()).toContainText(/^\d{4}-\d\d-\d\d \d\d:\d\d:\d\dPrimary fixturexray/);
    // A visitor chose a part of this line. It is text, and nothing of it runs.
    await expect(lines.getByText("<img src=x", { exact: false })).toBeVisible();
    await expect(lines.locator("img")).toHaveCount(0);
    await expect(page).toHaveTitle("XrayKeeper Desk");
    const failed = page.getByRole("status").filter({ hasText: "Backup fixture did not give its logs. The other servers are shown." });
    await expect(failed).toBeVisible();
    await expect(failed).not.toContainText("198.51.100");
    await shot(page, "logs-server-down");

    await page.getByRole("checkbox", { name: "Errors only" }).check();
    await expect(lines.getByRole("row")).toHaveCount(1, { timeout: 40_000 });
    await expect(page.getByLabel("Service")).toBeEnabled();
    await page.getByLabel("Service").selectOption("xraykeeper-agent");
    await expect(page.getByLabel("Service")).toBeEnabled({ timeout: 40_000 });
    await expect(lines).toHaveCount(0);
    // Nothing was read without a wish of the person.
    await page.waitForTimeout(3000);
    expect(plans).toHaveLength(3);
  } finally {
    await page.request.post("/fixture/down?on=false");
  }
});

test("a problem is shown with its way on, and a new one gives one notification", async ({ page }) => {
  const notices = calls(page, "Notify");
  await page.goto("/");
  const panel = problems(page);
  await expect(panel.getByText("The monitoring sees only a part", { exact: true })).toBeVisible({ timeout: 30_000 });
  await expect(panel.getByText("Primary fixture · since 2026-12-20 06:30:00 UTC")).toBeVisible();
  await expect(panel.getByRole("button", { name: "Turn it on again: Primary fixture" })).toBeVisible();
  await page.waitForTimeout(1000);
  expect(notices).toHaveLength(0);

  await page.request.post("/fixture/problem");
  await page.getByRole("button", { name: "Refresh", exact: true }).click();
  await expect(panel.getByRole("listitem").first()).toContainText("Xray does not answer", { timeout: 30_000 });
  await expect.poll(() => notices.length).toBe(1);
  expect(notices[0].slice(1)).toEqual(["New problem: Primary fixture", "Xray does not answer"]);
  await page.getByRole("button", { name: "Refresh", exact: true }).click();
  await page.waitForTimeout(4000);
  expect(notices).toHaveLength(1);
  await shot(page, "problems");

  // The button leads to the logs of the service that has the problem.
  await panel.getByRole("button", { name: "Show the logs: Primary fixture" }).click();
  await expect(page.getByLabel("Service")).toHaveValue("xray");
  // The questions about problems are no operations: the activity has only the logs.
  await page.getByRole("navigation").getByRole("button", { name: "Activity", exact: true }).click();
  await expect(page.locator(".desk-activity tbody tr:not(.desk-day)").first()).toBeVisible();
  await expect(page.locator(".desk-activity")).not.toContainText("Problems found by servers");
});

test("the messages of another computer stay, and a server without monitoring gets it", async ({ page }) => {
  await page.goto("/");
  const panel = problems(page);
  await panel.getByRole("button", { name: "Turn it on again: Primary fixture" }).click({ timeout: 30_000 });
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("button", { name: "Review changes" }).click();
  await dialog.getByRole("button", { name: "Apply changes" }).click();
  await expect(dialog.getByText("Another computer set up the Telegram messages of this server", { exact: false }).first()).toBeVisible({ timeout: 40_000 });
  await expect(dialog.getByText("Nothing was changed", { exact: false }).first()).toBeVisible();
  await shot(page, "problems-other-computer");
  await dialog.getByRole("button", { name: "Close", exact: true }).first().click();

  const off = panel.getByText("Backup fixture does not look for problems by itself.");
  await expect(off).toBeVisible();
  await panel.getByRole("button", { name: "Turn on monitoring: Backup fixture" }).click();
  await dialog.getByRole("button", { name: "Review changes" }).click();
  await expect(dialog.getByRole("button", { name: "Apply changes" })).toBeVisible();
  await shot(page, "problems-turn-on");
  await dialog.getByRole("button", { name: "Apply changes" }).click();
  await expect(off).toHaveCount(0, { timeout: 40_000 });
  await expect(panel.getByRole("button", { name: /Primary fixture$/ })).toHaveCount(2);
});

// The second server has the monitoring of this computer since the journey before.
test("a server is silenced and hears again, and a test message needs the bot", async ({ page }) => {
  await page.request.post("/fixture/messages");
  await page.goto("/");
  const panel = problems(page);
  await expect(panel).toBeVisible({ timeout: 30_000 });
  await page.getByRole("button", { name: "Refresh", exact: true }).click();
  const dialog = page.getByRole("dialog");
  const block = dialog.getByRole("region", { name: "Messages in Telegram" });
  const open = async () => {
    await page.getByRole("navigation").getByRole("button", { name: "Servers", exact: true }).click();
    await page.getByRole("button", { name: /Backup fixture/ }).first().click();
    await expect(block).toBeVisible({ timeout: 30_000 });
  };
  const apply = async () => {
    await dialog.getByRole("button", { name: "Review changes" }).click();
    await dialog.getByRole("button", { name: "Apply changes" }).click();
    await expect(dialog.getByText("Completed").first()).toBeVisible({ timeout: 40_000 });
  };
  const close = () => dialog.getByRole("button", { name: "Close", exact: true }).last().click();
  const silent = panel.getByText(/^Backup fixture sends no messages until/);
  const overview = () => page.getByRole("navigation").getByRole("button", { name: "Overview", exact: true }).click();

  await open();
  await expect(block.getByText("Messages go to Telegram.")).toBeVisible({ timeout: 30_000 });
  await expect(block.getByText("xraykeeper monitor on 'Backup fixture' --remote", { exact: true })).toBeVisible();
  await block.getByRole("combobox", { name: "Silence for…" }).selectOption("8h");
  await expect(dialog.getByLabel("How long")).toHaveValue("8h");
  await apply();
  await close();
  await overview();
  await expect(silent).toBeVisible({ timeout: 40_000 });
  await shot(page, "messages-journey-silent");

  await open();
  await block.getByRole("button", { name: "End the silence" }).click();
  await apply();
  await close();
  await overview();
  await expect(silent).toHaveCount(0, { timeout: 40_000 });

  await open();
  await block.getByRole("button", { name: "Send a test message" }).click();
  await dialog.getByRole("button", { name: "Review changes" }).click();
  await dialog.getByRole("button", { name: "Apply changes" }).click();
  await expect(dialog.getByText("this one does not know the bot", { exact: false }).first()).toBeVisible({ timeout: 40_000 });
  await shot(page, "messages-journey-no-bot");
});
