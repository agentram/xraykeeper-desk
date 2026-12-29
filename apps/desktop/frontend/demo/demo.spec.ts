import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";
import { readFileSync } from "node:fs";
import { homedir, userInfo } from "node:os";

const go = (page: Page, name: string) =>
  page.getByRole("navigation").getByRole("button", { name, exact: true }).click();

test("a visitor creates access, sees progress and gets a code, and the page talks to no other host", async ({ page, baseURL }) => {
  const outside: string[] = [];
  const errors: string[] = [];
  page.on("request", (request) => {
    if (!request.url().startsWith(baseURL!) && !request.url().startsWith("data:")) outside.push(request.url());
  });
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => message.type() === "error" && errors.push(message.text()));
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1, name: "Access works" })).toBeVisible();
  await expect(page.getByText("Demo with sample data. Nothing leaves this page.")).toBeVisible();

  await go(page, "Users");
  await page.getByRole("button", { name: "Create and share" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("textbox", { name: "User", exact: true }).fill("mark");
  await dialog.getByRole("group", { name: "Traffic limit presets" }).getByRole("button", { name: "100 GB" }).click();
  await dialog.getByRole("button", { name: "Review changes" }).click();
  await dialog.getByRole("button", { name: "Apply changes" }).click();
  await expect(dialog.getByRole("heading", { name: "In progress" })).toBeVisible();
  await expect(dialog.getByRole("img", { name: "Scan to connect" })).toBeVisible({ timeout: 20_000 });
  // The code is what the visitor came for: on screen at once, with the log folded under it.
  await expect(dialog.getByRole("img", { name: "Scan to connect" })).toBeInViewport({ ratio: 1 });
  await expect(dialog.getByRole("list", { name: "Progress" })).toBeHidden();
  await expect(dialog.getByText("This is a test code. It gives no access", { exact: false })).toBeVisible();
  await expect(dialog.getByText("Share this access only", { exact: false })).toHaveCount(0);
  await expect(dialog.getByRole("textbox", { name: "Share access" })).toHaveValue("https://agentram.github.io/xraykeeper/demo/code/");
  await dialog.locator("footer").getByRole("button", { name: "Close", exact: true }).click();
  await expect(page.getByRole("button", { name: "mark", exact: true })).toBeVisible();

  await go(page, "Activity");
  await expect(page.getByRole("row").filter({ hasText: "Create subscription" }).first()).toBeVisible();
  expect(outside).toEqual([]);
  expect(errors).toEqual([]);
});

/** Pictures of a view in both themes, for a look at the design. */
async function shot(page: Page, name: string) {
  const folder = process.env.XRAYKEEPER_DESK_SCREENSHOTS;
  if (!folder) return;
  const before = await page.evaluate(() => document.documentElement.dataset.theme);
  for (const theme of ["light", "dark"]) {
    await page.evaluate((value) => (document.documentElement.dataset.theme = value), theme);
    await page.screenshot({ path: `${folder}/${name}-${theme}.png` });
  }
  await page.evaluate((value) => (document.documentElement.dataset.theme = value), before);
}

test("a person with many networks gets a new link after a question about the address", async ({ page }) => {
  await page.goto("/");
  await go(page, "Users");
  await expect(page.locator(".desk-many-networks")).toHaveText(["14 networks in a day"]);
  await page.getByRole("button", { name: "mia", exact: true }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Give a new link" }).first().click();
  const dialog = page.getByRole("dialog", { name: "New link for mia" });
  const make = dialog.getByRole("button", { name: "Make the new link" });
  await expect(dialog.getByRole("radio")).toHaveCount(2);
  await expect(make).toBeDisabled();
  await dialog.getByRole("radio", { name: /Yes, make a new address/ }).check();
  await expect(dialog.getByText("need to be set up again: 2. Unused codes that end: 1.")).toBeVisible();
  await expect(make).toBeEnabled();
  await shot(page, "new-link-question");
  await make.click();
  await expect(dialog.getByRole("img", { name: "Scan to connect" })).toBeVisible({ timeout: 20_000 });
  await expect(dialog.locator(".desk-person-text")).toHaveText(/^Your VPN has a new address.*https:\/\//s);
  await shot(page, "new-link-ready");
});

test("the overview shows a problem that a server found, and monitoring is turned on for another one", async ({ page }) => {
  await page.goto("/");
  const panel = page.getByRole("region", { name: "Problems found by the servers" });
  await expect(panel.getByText("The disk is almost full")).toBeVisible();
  await shot(page, "problems");
  await panel.getByRole("button", { name: "Turn on monitoring: paris-entry" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("button", { name: "Review changes" }).click();
  await expect(dialog.getByRole("button", { name: "Apply changes" })).toBeVisible();
  await shot(page, "problems-turn-on");
  const off = panel.getByText("paris-entry does not look for problems by itself.");
  await expect(off).toHaveCount(1);
  await dialog.getByRole("button", { name: "Apply changes" }).click();
  await expect(off).toHaveCount(0, { timeout: 20_000 });
});

test("the logs of all servers are one list with filters", async ({ page }) => {
  await page.goto("/");
  await go(page, "Logs");
  const lines = page.getByRole("region", { name: "Lines of all servers, times in UTC" });
  await expect(lines.getByRole("row").first()).toBeVisible({ timeout: 20_000 });
  await shot(page, "logs");
  await page.getByRole("checkbox", { name: "Errors only" }).check();
  await expect(lines.locator("tr:not(.error)")).toHaveCount(0, { timeout: 20_000 });
  await expect(lines.getByRole("row").first()).toBeVisible();
  await shot(page, "logs-errors");
});

test("an address that is not saved is explained with three ways on", async ({ page }) => {
  await page.goto("/");
  await go(page, "Users");
  await page.getByRole("button", { name: "emma", exact: true }).click();
  await page.getByRole("dialog").getByRole("button", { name: /^More actions/ }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Share access", exact: true }).last().click();
  await page.getByRole("dialog").getByRole("button", { name: "Issue subscription access" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.locator("select").filter({ has: page.locator('option[value="link"]') }).selectOption("link");
  await dialog.getByRole("button", { name: "Review changes" }).click();
  const ways = dialog.getByRole("alert", { name: "Desk does not know the present address" });
  await expect(ways.getByRole("button")).toHaveText(["Give a one-time code", "Enter the address", "Make a new address"]);
  await shot(page, "address-not-saved");
  await ways.getByRole("button", { name: "Enter the address" }).click();
  await expect(dialog.getByLabel("Present address of the subscription")).toBeVisible();
  await dialog.getByRole("button", { name: "Review changes" }).click();
  await expect(dialog.getByLabel("Present address of the subscription")).toBeFocused();
  await dialog.getByLabel("Present address of the subscription").fill("https://vpn.example.com/s/one");
  await dialog.getByRole("button", { name: "Review changes" }).click();
  await expect(dialog.getByRole("button", { name: "Apply changes" })).toBeVisible();
});

test("a visitor adds a server and it joins the workspace", async ({ page }) => {
  await page.goto("/?theme=light");
  await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
  await go(page, "Servers");
  await page.getByRole("button", { name: "Add server", exact: false }).first().click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Name", { exact: true }).fill("oslo");
  await dialog.getByLabel(/address/i).first().fill("203.0.113.10");
  await dialog.getByLabel("Connection domain").fill("oslo.example.com");
  await dialog.getByLabel("SSH key file", { exact: true }).fill("~/.ssh/id_ed25519");
  await dialog.getByRole("button", { name: "Continue", exact: true }).click();
  await dialog.getByRole("button", { name: "Trust this key and install", exact: true }).click();
  await expect(dialog.getByRole("heading", { level: 2, name: "XrayKeeper is installed" })).toBeVisible({ timeout: 25_000 });
  await dialog.getByRole("button", { name: "Close", exact: true }).last().click();
  await expect(page.getByRole("heading", { name: "Norway oslo", exact: true })).toBeVisible();
});

test("a visitor turns on a connection method and compares all of them", async ({ page }) => {
  await page.goto("/");
  await go(page, "Servers");
  await page.getByRole("button", { name: /helsinki/ }).first().click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("button", { name: "Turn on: XHTTP + TLS" }).click();
  await expect(dialog.getByText("Links that people have keep working.")).toBeVisible();
  await dialog.getByRole("button", { name: "Turn on and apply" }).click();
  await expect(dialog.getByText("XHTTP + TLS is on, and the server uses it.")).toBeVisible({ timeout: 20_000 });
  await dialog.getByRole("button", { name: "Back to the server" }).click();
  await dialog.getByLabel("Check as").selectOption("alex");
  await dialog.getByRole("button", { name: "Check all methods" }).click();
  await expect(dialog.getByRole("table", { name: "Which method works best from here?" }).getByRole("rowheader")).toHaveText([/^Hysteria2/, /^TLS/, /^XHTTP \+ TLS/], { timeout: 20_000 });
});

test("a visitor moves a method to another port, takes that back by hand and replaces the keys", async ({ page }) => {
  await page.goto("/");
  await go(page, "Servers");
  await page.getByRole("button", { name: /frankfurt/ }).first().click();
  const dialog = page.getByRole("dialog");
  const card = dialog.getByRole("listitem", { name: "Encrypted XHTTP" });
  // The servers of a pool stay on 443/tcp with REALITY, and share its key.
  await expect(dialog.getByRole("button", { name: "Change port: REALITY" })).toHaveCount(0);
  await expect(dialog.getByRole("button", { name: "Replace keys" })).toHaveCount(0);
  await card.getByRole("button", { name: "Change port" }).click();
  const field = dialog.getByLabel("New port");
  await expect(field).toHaveValue(/^[1-3]\d{4}$/);
  await field.fill("13180");
  await expect(dialog.getByText("This is the present port.")).toBeVisible();
  await expect(dialog.getByRole("button", { name: "Change and apply" })).toBeDisabled();
  await field.fill("24817");
  await expect(dialog.getByText("Links with Encrypted XHTTP stop working.")).toBeVisible();
  await expect(dialog.getByText("A new link is needed (1): lucas.")).toBeVisible();
  await expect(dialog.getByText("Port 24817/tcp must be open in the firewall", { exact: false })).toBeVisible();
  await shot(page, "port-change");
  await dialog.getByRole("button", { name: "Change and apply" }).click();
  await expect(dialog.getByText("Encrypted XHTTP uses port 24817/tcp now.")).toBeVisible({ timeout: 20_000 });
  await dialog.getByRole("button", { name: "Back to the server" }).click();
  await expect(card.getByText(/^Port 24817\/tcp · Apps: /)).toBeVisible();
  await dialog.getByRole("button", { name: "Close" }).first().click();

  await page.getByRole("button", { name: /helsinki/ }).first().click();
  // TLS has its website and certificate on 443.
  await expect(dialog.getByRole("button", { name: "Change port: Hysteria2" })).toBeVisible();
  await expect(dialog.getByRole("button", { name: "Change port: TLS" })).toHaveCount(0);
  await shot(page, "server-ports-keys");
  await dialog.getByRole("button", { name: "Replace keys" }).click();
  await expect(dialog.getByText("Until then this server does not work for them.", { exact: false })).toBeVisible();
  await shot(page, "keys-replace");
  await dialog.getByRole("button", { name: "Replace and apply" }).click();
  await expect(dialog.getByText("The server has new keys.")).toBeVisible({ timeout: 20_000 });
  await dialog.getByRole("button", { name: "Back to the server" }).click();
  await dialog.getByRole("button", { name: "Turn on obfuscation" }).click();
  await expect(dialog.getByText("XrayKeeper Tunnel before 0.9.0 cannot do obfuscation", { exact: false })).toBeVisible();
  await shot(page, "obfuscation-on");
  await dialog.getByRole("button", { name: "Turn on and apply" }).click();
  await expect(dialog.getByText("Obfuscation of Hysteria2 is on.")).toBeVisible({ timeout: 20_000 });
  await dialog.getByRole("button", { name: "Back to the server" }).click();
  await expect(dialog.getByRole("listitem", { name: "Hysteria2" }).getByText("Obfuscation is on")).toBeVisible();
});

test("the demo starts in the language and theme of the page that embeds it", async ({ page }) => {
  await page.goto("/?lang=ru&theme=dark");
  await expect(page.getByRole("heading", { level: 1, name: "Доступ работает" })).toBeVisible();
  await expect(page.getByText("Демо на вымышленных данных", { exact: false })).toBeVisible();
});

test("the recorded catalog holds nothing of the computer it was made on", () => {
  const text = readFileSync(new URL("./catalog.json", import.meta.url), "utf8");
  const fields = JSON.parse(text).flatMap((action: { fields?: { name: string; default?: string }[] }) => action.fields ?? []);
  const users = fields.filter((field: { name: string }) => field.name === "ssh-user").map((field: { default?: string }) => field.default || "root");
  expect(new Set(users)).toEqual(new Set(["root"]));
  expect(text).not.toContain(homedir());
  if (!["root", "runner"].includes(userInfo().username)) expect(text).not.toContain(userInfo().username);
});

test("the demo carries the licenses of its libraries", async ({ request }) => {
  const text = await (await request.get("/licenses.md")).text();
  for (const name of ["react", "react-dom", "scheduler"]) expect(text).toContain(`## ${name} - `);
});

test("a visitor limits people to servers with a group and sees who loses what first", async ({ page }) => {
  await page.goto("/");
  await go(page, "Users");
  await expect(page.getByText("There are no groups, so everybody can use every server.", { exact: false })).toBeVisible();
  await page.getByRole("checkbox", { name: "Select alex" }).check();
  await page.getByRole("checkbox", { name: "Select emma" }).check();
  await page.getByRole("button", { name: "Add to a group" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("combobox", { name: "Group" }).selectOption("New group…");
  await expect(dialog.getByRole("heading", { name: "New group" })).toBeVisible();
  await expect(dialog.getByText("Chosen: 2 people")).toBeVisible();
  await dialog.getByRole("textbox", { name: "Name of the group" }).fill("Family");
  // The servers behind an HA entry are not a choice of their own.
  await expect(dialog.getByRole("checkbox", { name: "frankfurt", exact: true })).toHaveCount(0);
  await dialog.getByRole("checkbox", { name: "helsinki" }).check();
  await dialog.getByRole("button", { name: "Review changes" }).click();
  await expect(dialog.getByText("paris-entry: alex, emma can no longer connect.", { exact: false })).toBeVisible();
  await expect(dialog.getByText("opens only in XrayKeeper 2.4.0 or later", { exact: false })).toBeVisible();
  const apply = dialog.getByRole("button", { name: "Apply" });
  await expect(apply).toBeDisabled();
  await dialog.getByRole("checkbox", { name: "Yes, take these servers away" }).check();
  await apply.click();
  await expect(dialog.getByText("Done. The change is on the servers.")).toBeVisible({ timeout: 25_000 });
  await dialog.locator("footer").getByRole("button", { name: "Close", exact: true }).click();
  await expect(page.getByRole("row").filter({ hasText: "emma" }).filter({ hasText: "1 server · Family" })).toBeVisible();
  await page.getByRole("button", { name: "Show the people of Family" }).click();
  await expect(page.locator(".desk-users-table tbody tr")).toHaveCount(2);
});

test("a new server that joins a pool waits until the visitor has seen who gets it", async ({ page }) => {
  await page.goto("/");
  await go(page, "Users");
  await page.getByRole("button", { name: "Make a group" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("textbox", { name: "Name of the group" }).fill("Family");
  await dialog.getByRole("checkbox", { name: "paris-entry" }).check();
  await dialog.getByRole("checkbox", { name: "alex" }).check();
  await dialog.getByRole("button", { name: "Review changes" }).click();
  await dialog.getByRole("checkbox", { name: "Yes, take these servers away" }).check();
  await dialog.getByRole("button", { name: "Apply" }).click();
  await expect(dialog.getByText("Done. The change is on the servers.")).toBeVisible({ timeout: 25_000 });
  await dialog.locator("footer").getByRole("button", { name: "Close", exact: true }).click();

  await go(page, "Servers");
  await page.getByRole("button", { name: "Add server", exact: false }).first().click();
  await dialog.getByLabel("Name", { exact: true }).fill("oslo");
  await dialog.getByLabel(/address/i).first().fill("203.0.113.10");
  await dialog.locator("select").filter({ has: page.locator("option", { hasText: "paris-entry" }) }).selectOption("paris-entry");
  await dialog.getByRole("button", { name: "Continue", exact: true }).click();
  await dialog.getByRole("button", { name: "Trust this key and install", exact: true }).click();
  const question = dialog.getByRole("region", { name: "This changes who can use which servers" });
  await expect(question.getByText("oslo: alex can connect from now on.")).toBeVisible({ timeout: 25_000 });
  await question.getByRole("button", { name: "Stop here" }).click();
  await expect(dialog.getByRole("alert")).toContainText("Stopped before a step that changes who can use which servers.");
  await dialog.getByRole("button", { name: "Trust this key and install", exact: true }).click();
  await expect(question.getByRole("button", { name: "Go on" })).toBeDisabled();
  await question.getByRole("checkbox", { name: "Yes, change who can use these servers" }).check();
  await question.getByRole("button", { name: "Go on" }).click();
  await expect(dialog.getByRole("heading", { level: 2, name: "XrayKeeper is installed" })).toBeVisible({ timeout: 25_000 });
});

test("somebody who was deleted is no longer selected", async ({ page }) => {
  await page.goto("/");
  await go(page, "Users");
  for (const name of ["alex", "emma"]) await page.getByRole("checkbox", { name: `Select ${name}`, exact: true }).check();
  await expect(page.getByRole("region", { name: "Selected: 2 people" })).toBeVisible();
  await page.getByRole("button", { name: "emma", exact: true }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("button", { name: "More actions", exact: true }).click();
  await dialog.getByRole("searchbox", { name: "Find an action" }).fill("user.rm");
  await dialog.locator(".desk-action-list > button").click();
  await dialog.locator("form button[type=submit]").click();
  await dialog.locator("footer").getByRole("button", { name: "Back", exact: true }).waitFor();
  const word = dialog.locator("input:not([type=checkbox])");
  if (await word.count()) await word.last().fill("emma");
  await dialog.locator("footer button").last().click();
  await expect(page.getByRole("region", { name: "Selected: 1 person" })).toBeAttached({ timeout: 25_000 });
});

test("a visitor adds a list of people after its mistakes are corrected", async ({ page }) => {
  await page.goto("/");
  await go(page, "Users");
  await page.getByRole("button", { name: "Add a list" }).click();
  const dialog = page.getByRole("dialog");
  const list = dialog.getByRole("textbox", { name: "List of people" });
  await list.fill("mark\n\nalex\nmark");
  await dialog.getByRole("button", { name: "Check the list" }).click();
  // Lines as in the field, with the empty one.
  await expect(dialog.getByRole("alert").getByRole("listitem")).toHaveText(["Line 3: alex exists already, on helsinki", "Line 4: mark is in the list twice"]);
  await list.fill("mark\njulia");
  await dialog.getByRole("button", { name: "Check the list" }).click();
  await expect(dialog.getByText("2 people will be added: mark, julia")).toBeVisible();
  await dialog.getByRole("button", { name: "Apply" }).click();
  await expect(dialog.getByText("Added: 2 people.", { exact: false })).toBeVisible({ timeout: 25_000 });
  await dialog.locator("footer").getByRole("button", { name: "Close", exact: true }).click();
  await expect(page.getByRole("button", { name: "julia", exact: true })).toBeVisible();
});

test("a thousand people: a part of the list is drawn, and all can be selected", async ({ page }) => {
  await page.goto("/?people=1000");
  await go(page, "Users");
  const rows = page.locator(".desk-users-table tbody tr");
  await expect(rows).toHaveCount(100);
  await rows.last().scrollIntoViewIfNeeded();
  await expect.poll(() => rows.count()).toBeGreaterThan(100);
  await page.getByRole("checkbox", { name: "Select everybody in this list (1000)" }).check();
  await page.getByRole("region", { name: "Selected: 1000 people" }).getByRole("button", { name: "Delete" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByText("helsinki: alex, daniel, emma, lucas, mia, noah, olivia, sofia and 992 more can no longer connect.", { exact: false })).toBeVisible();
  const apply = dialog.getByRole("button", { name: "Apply" });
  await expect(apply).toBeDisabled();
  await dialog.getByRole("textbox", { name: "how many people" }).fill("1000");
  await expect(apply).toBeEnabled();
});

test("a server says how its messages get out, and what Desk does not do is a command to copy", async ({ page }) => {
  await page.goto("/");
  const panel = page.getByRole("region", { name: "Problems found by the servers" });
  await expect(panel.getByText(/^frankfurt sends no messages until/)).toBeVisible();
  await expect(panel.getByText("xraykeeper monitor on amsterdam", { exact: true })).toBeVisible();
  await panel.scrollIntoViewIfNeeded();
  await shot(page, "messages-overview");

  await go(page, "Servers");
  const block = page.getByRole("dialog").getByRole("region", { name: "Messages in Telegram" });
  for (const [server, state, picture] of [
    ["helsinki", "Messages go to Telegram with @my_vpn_bot.", "works"],
    ["frankfurt", "No messages until", "muted"],
    ["amsterdam", "has the older monitoring", "old"],
  ]) {
    await page.getByRole("button", { name: server, exact: false }).first().click();
    await expect(block.getByText(state, { exact: false })).toBeVisible();
    await block.scrollIntoViewIfNeeded();
    await shot(page, `messages-${picture}`);
    await page.keyboard.press("Escape");
  }
});
