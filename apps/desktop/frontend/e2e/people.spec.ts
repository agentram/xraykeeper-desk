import { expect, test } from "@playwright/test";
import type { Locator, Page } from "@playwright/test";

// The page asks the worker all the time. A request that is open when a journey ends is no failure of it.
test.afterEach(({ page }) => page.unrouteAll({ behavior: "ignoreErrors" }));

// The real worker changes several people and groups on two fake nodes. The journeys build on each other.
test.describe.configure({ mode: "serial" });
test.use({ baseURL: process.env.XRAYKEEPER_E2E_PEOPLE_URL });

async function shot(page: Page, name: string) {
  if (process.env.XRAYKEEPER_DESK_SCREENSHOTS)
    await page.screenshot({ path: `${process.env.XRAYKEEPER_DESK_SCREENSHOTS}/${name}.png` });
}
async function openUsers(page: Page) {
  await page.goto("/");
  await page.getByRole("navigation").getByRole("button", { name: "Users", exact: true }).click();
}
const rows = (page: Page) => page.locator(".desk-users-table tbody tr");
const row = (page: Page, name: string) => rows(page).filter({ has: page.getByRole("button", { name, exact: true }) });
const review = (dialog: Locator) => dialog.getByRole("button", { name: "Review changes" }).click();
async function apply(dialog: Locator, done: string | RegExp = "Done. The change is on the servers.") {
  await dialog.getByRole("button", { name: "Apply", exact: true }).click();
  await expect(dialog.getByText(done)).toBeVisible({ timeout: 40_000 });
  await dialog.locator("footer").getByRole("button", { name: "Close", exact: true }).click();
  await expect(dialog).toBeHidden();
}

test("everybody in the list is deleted after one preview", async ({ page }) => {
  await openUsers(page);
  await expect(rows(page)).toHaveCount(54);
  await page.getByRole("checkbox", { name: "Select everybody in this list (54)" }).check();
  await page.getByRole("region", { name: "Selected: 54 people" }).getByRole("button", { name: "Delete", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Delete 54 people" });
  await expect(dialog.getByText(/^Primary fixture: alice, .* and 45 more can no longer connect/)).toBeVisible();
  await expect(dialog.getByText("Backup fixture: bob can no longer connect", { exact: false })).toBeVisible();
  await expect(dialog.getByRole("button", { name: "Apply", exact: true })).toBeDisabled();
  // Everybody can be read before a deletion, not only the first names.
  const names = dialog.locator(".desk-names");
  await expect(names).toContainText("For alice, ");
  await names.getByText("Show the names").click();
  await expect(names.locator("details p")).toContainText("bob");
  expect((await names.locator("details p").innerText()).split(", ")).toHaveLength(54);
  await dialog.getByRole("textbox", { name: "how many people" }).fill("54");
  await apply(dialog);
  await expect(page.getByRole("heading", { name: "Create your first user" })).toBeVisible();
  await expect(page.getByRole("region", { name: /^Selected/ })).toHaveCount(0);
});

test("a person gets a new link, and Desk says where the old one still works", async ({ page }) => {
  test.setTimeout(150_000);
  await openUsers(page);
  await page.getByRole("button", { name: "Add a list" }).click();
  const list = page.getByRole("dialog", { name: "Add people from a list" });
  await list.getByRole("textbox", { name: "List of people" }).fill("nora");
  await list.getByRole("button", { name: "Check the list" }).click();
  await apply(list, /^Added: 1 person\./);
  await expect(row(page, "nora")).toBeVisible();
  await page.request.post("/fixture/down?on=true");
  const dialog = page.getByRole("dialog", { name: "New link for nora" });
  const open = async () => {
    await page.getByRole("button", { name: "nora", exact: true }).click();
    const detail = page.getByRole("dialog");
    await detail.getByRole("button", { name: /^More actions/ }).click();
    await detail.getByRole("button", { name: "Share access", exact: true }).last().click();
    await detail.getByRole("button", { name: "Give a new link" }).click();
  };
  try {
    await open();
    // Without a subscription there is no address to ask about.
    await expect(dialog.getByRole("button", { name: "Make the new link" })).toBeEnabled({ timeout: 20_000 });
    await expect(dialog.getByRole("radio")).toHaveCount(0);
    await dialog.getByLabel("Language of the text for the person").selectOption("ru");
    await dialog.getByRole("button", { name: "Make the new link" }).click();
    await expect(dialog.getByText("The old link still works on Backup fixture.", { exact: false })).toBeVisible({ timeout: 90_000 });
    await expect(dialog.locator(".desk-person-text")).toContainText(/[а-я].*vless:\/\//s);
    await expect(dialog.getByRole("alert")).toHaveCount(0);
    await shot(page, "new-link-partial");
    await dialog.locator("footer").getByRole("button", { name: "Close", exact: true }).click();
  } finally {
    await page.request.post("/fixture/down?on=false");
  }
  await open();
  await expect(dialog.getByText("An earlier new link is not finished on Backup fixture.", { exact: false })).toBeVisible({ timeout: 20_000 });
  await dialog.getByRole("button", { name: "Finish it" }).click();
  await expect(dialog.getByText("The new link is ready. Send it to the person.")).toBeVisible({ timeout: 60_000 });
  await expect(dialog.getByText("The old link still works", { exact: false })).toHaveCount(0);
  await dialog.locator("footer").getByRole("button", { name: "Close", exact: true }).click();

  // The next journeys start without people.
  await page.getByRole("checkbox", { name: "Select nora", exact: false }).check();
  await page.getByRole("region", { name: "Selected: 1 person" }).getByRole("button", { name: "Delete", exact: true }).click();
  const remove = page.getByRole("dialog", { name: "Delete 1 person" });
  await remove.getByRole("textbox", { name: "how many people" }).fill("1");
  await apply(remove);
});

test("every mistake of a list is shown with its line, and nobody is added before it is correct", async ({ page }) => {
  await openUsers(page);
  await page.getByRole("button", { name: "Add a list" }).click();
  const dialog = page.getByRole("dialog", { name: "Add people from a list" });
  const list = dialog.getByRole("textbox", { name: "List of people" });
  const check = dialog.getByRole("button", { name: "Check the list" });
  await expect(check).toBeDisabled();
  await list.fill("username;expiry;group\nanna;2040-01-01;\n\nboris;soon;\nclara;;Nobody\nanna;;\n");
  await check.click();
  const problems = dialog.getByRole("alert").getByRole("listitem");
  await expect(problems).toHaveText([
    /there is no group “Nobody”/,
    "Line 4: boris: “soon” is not a date. Write it like 2030-12-31",
    "Line 6: anna is in the list twice",
  ]);
  await shot(page, "people-problems");
  await list.fill("anna,5");
  await check.click();
  await expect(problems).toHaveText(["Line 1 has several values. Put the names of the columns into the first line, for example username,expiry"]);
  await dialog.locator("footer").getByRole("button", { name: "Close", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Create your first user" })).toBeVisible();

  await page.getByRole("button", { name: "Add a list" }).click();
  await list.fill("anna\nboris");
  await expect(dialog.getByText("The first person is “anna”.")).toBeVisible();
  await list.fill("Name\nanna\n\nboris\nclara");
  await expect(dialog.getByText("The first line “Name” is taken for the name of the column.", { exact: false })).toBeVisible();
  await dialog.getByRole("group", { name: "Traffic limit presets" }).getByRole("button", { name: "100 GB" }).click();
  await check.click();
  await expect(dialog.getByText("3 people will be added: anna, boris, clara")).toBeVisible();
  await expect(dialog.getByText("Backup fixture: anna, boris, clara can connect from now on.")).toBeVisible();
  await apply(dialog, /^Added: 3 people\./);
  await expect(rows(page)).toHaveCount(3);
  await expect(row(page, "boris")).toContainText("2 servers");
});

test("a group takes servers away and gives them back, and says so first", async ({ page }) => {
  await openUsers(page);
  await page.getByRole("button", { name: "Make a group" }).click();
  let dialog = page.getByRole("dialog", { name: "New group" });
  await dialog.getByRole("textbox", { name: "Name of the group" }).fill("Family, all");
  await expect(dialog.getByText("Commas, quotes and line breaks cannot be used in the name.")).toBeVisible();
  await expect(dialog.getByRole("button", { name: "Review changes" })).toBeDisabled();
  await dialog.getByRole("textbox", { name: "Name of the group" }).fill("Family");
  await dialog.getByRole("checkbox", { name: "Primary fixture" }).check();
  await dialog.getByRole("checkbox", { name: "anna" }).check();
  await dialog.getByRole("checkbox", { name: "boris" }).check();
  await review(dialog);
  await expect(dialog.getByText("Backup fixture: anna, boris can no longer connect. Old links stop working.")).toBeVisible();
  await expect(dialog.getByText("After this the workspace opens only in XrayKeeper 2.4.0 or later", { exact: false })).toBeVisible();
  await shot(page, "people-first-group");
  await dialog.getByRole("checkbox", { name: "Yes, take these servers away from these people" }).check();
  await apply(dialog);
  await expect(row(page, "anna")).toContainText("1 server · Family");
  await expect(row(page, "clara")).toContainText("2 servers");

  // Without its only server the people of the group have none: they are named, and it needs a yes.
  await page.getByRole("button", { name: "Servers: Family" }).click();
  dialog = page.getByRole("dialog", { name: "Servers of Family" });
  await dialog.getByRole("checkbox", { name: "Primary fixture" }).uncheck();
  await review(dialog);
  await expect(dialog.getByText("Left without any server: anna, boris.", { exact: false })).toBeVisible();
  await expect(dialog.getByRole("button", { name: "Apply", exact: true })).toBeDisabled();
  await dialog.getByRole("button", { name: "Back", exact: true }).click();
  await dialog.locator("footer").getByRole("button", { name: "Close", exact: true }).click();

  // The panel of a person has the groups too, and leaving the last one gives every server.
  await page.getByRole("button", { name: "anna", exact: true }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Take out of a group" }).click();
  dialog = page.getByRole("dialog", { name: "Take 1 person out of a group" });
  await expect(dialog.getByRole("combobox", { name: "Group" })).toHaveValue("Family");
  await review(dialog);
  await expect(dialog.getByText("Whoever is in no other group gets every server.")).toBeVisible();
  await expect(dialog.getByText("Backup fixture: anna can connect from now on.")).toBeVisible();
  await apply(dialog);
  await expect(row(page, "anna")).toContainText("2 servers");

  await page.getByRole("combobox", { name: "Group" }).selectOption("Family");
  await expect(rows(page)).toHaveCount(1);
  await page.getByRole("button", { name: "Rename: Family" }).click();
  dialog = page.getByRole("dialog", { name: "Rename Family" });
  await dialog.getByRole("textbox", { name: "Name of the group" }).fill("Relatives");
  await review(dialog);
  await apply(dialog);
  await page.getByRole("button", { name: "Remove: Relatives" }).click();
  dialog = page.getByRole("dialog", { name: "Remove the group Relatives" });
  await expect(dialog.getByText("Backup fixture: boris can connect from now on.")).toBeVisible();
  await apply(dialog);
  await expect(page.getByText("There are no groups, so everybody can use every server.", { exact: false })).toBeVisible();
  await expect(row(page, "boris")).toContainText("2 servers");
});

test("after a change on another computer the next preview is about the people and the group of now", async ({ page, context }) => {
  // The first window keeps what it read, as between two reads, until it is told to go on.
  let holds = false;
  const seen = new Map<string, string>();
  await page.route("**/wails/runtime", async (route) => {
    const call = route.request().postDataJSON()?.args;
    if (!/\.(Servers|Users|Groups)$/.test(call?.methodName ?? "")) return route.fallback();
    const key = JSON.stringify([call.methodName, call.args]);
    if (!holds || !seen.has(key)) seen.set(key, await (await route.fetch()).text());
    await route.fulfill({ contentType: "application/json", body: seen.get(key) });
  });
  const pick = async (where: Page, names: string[], then: string) => {
    for (const name of names) await where.getByRole("checkbox", { name: `Select ${name}`, exact: true }).check();
    await where.getByRole("button", { name: then, exact: true }).click();
  };
  await openUsers(page);
  await page.getByRole("button", { name: "Add a list" }).click();
  let dialog = page.getByRole("dialog", { name: "Add people from a list" });
  await dialog.getByRole("textbox", { name: "List of people" }).fill("yan\nzoe");
  await dialog.getByRole("button", { name: "Check the list" }).click();
  await apply(dialog, /^Added: 2 people\./);
  await pick(page, ["anna"], "Add to a group");
  await page.getByRole("dialog").getByRole("combobox", { name: "Group" }).selectOption("New group…");
  dialog = page.getByRole("dialog", { name: "New group" });
  await dialog.getByRole("textbox", { name: "Name of the group" }).fill("Shared");
  await dialog.getByRole("checkbox", { name: "Primary fixture" }).check();
  await review(dialog);
  await dialog.getByRole("checkbox", { name: "Yes, take these servers away from these people" }).check();
  await apply(dialog);
  await expect(row(page, "anna")).toContainText("1 server · Shared");

  // Both windows take anna out; one adds boris and the other clara.
  await page.getByRole("button", { name: "People: Shared" }).click();
  dialog = page.getByRole("dialog", { name: "People in Shared" });
  await dialog.getByRole("checkbox", { name: "anna" }).uncheck();
  await dialog.getByRole("checkbox", { name: "boris" }).check();
  await review(dialog);
  await expect(dialog.getByText("Backup fixture: anna can connect from now on.")).toBeVisible();
  holds = true;
  const other = await context.newPage();
  await openUsers(other);
  await other.getByRole("button", { name: "People: Shared" }).click();
  const theirs = other.getByRole("dialog", { name: "People in Shared" });
  await theirs.getByRole("checkbox", { name: "anna" }).uncheck();
  await theirs.getByRole("checkbox", { name: "clara" }).check();
  await review(theirs);
  await theirs.getByRole("checkbox", { name: "Yes, take these servers away from these people" }).check();
  await apply(theirs);
  const again = async () => {
    await dialog.getByRole("button", { name: "Apply", exact: true }).click();
    const button = dialog.getByRole("button", { name: "Review again" });
    await expect(button).toBeVisible({ timeout: 40_000 });
    holds = false;
    await button.click();
  };
  await dialog.getByRole("checkbox", { name: "Yes, take these servers away from these people" }).check();
  await again();
  await expect(dialog.getByText("Backup fixture: boris can no longer connect. Old links stop working.")).toBeVisible();
  await expect(dialog.getByText("anna", { exact: false })).toHaveCount(0);
  await dialog.getByRole("checkbox", { name: "Yes, take these servers away from these people" }).check();
  await apply(dialog);
  await expect(row(page, "anna")).toContainText("2 servers");
  for (const name of ["boris", "clara"]) await expect(row(page, name)).toContainText("1 server · Shared");

  // One of two people to delete is gone already.
  await pick(page, ["yan", "zoe"], "Delete");
  dialog = page.getByRole("dialog", { name: "Delete 2 people" });
  await dialog.getByRole("textbox", { name: "how many people" }).fill("2");
  holds = true;
  await pick(other, ["yan"], "Delete");
  const gone = other.getByRole("dialog", { name: "Delete 1 person" });
  await gone.getByRole("textbox", { name: "how many people" }).fill("1");
  await apply(gone);
  await again();
  dialog = page.getByRole("dialog", { name: "Delete 1 person" });
  await expect(dialog.locator(".desk-names")).toHaveText("For zoe");
  await dialog.getByRole("textbox", { name: "how many people" }).fill("1");
  await apply(dialog);
  await expect(rows(page)).toHaveCount(3);
  await other.close();

  await page.getByRole("button", { name: "Remove: Shared" }).click();
  await apply(page.getByRole("dialog", { name: "Remove the group Shared" }));
  await expect(row(page, "boris")).toContainText("2 servers");
});

test("the date, the limit and the access of several people change at once", async ({ page }) => {
  await openUsers(page);
  const bar = page.getByRole("region", { name: "Selected: 2 people" });
  const select = async () => {
    for (const name of ["anna", "boris"]) await page.getByRole("checkbox", { name: `Select ${name}`, exact: true }).check();
  };
  await select();
  await bar.getByRole("button", { name: "Change end date" }).click();
  let dialog = page.getByRole("dialog", { name: "Access end date for 2 people" });
  await dialog.getByLabel("Access ends").fill("2020-01-01");
  await expect(dialog.getByRole("button", { name: "Review changes" })).toBeDisabled();
  await dialog.getByLabel("Access ends").fill("2040-01-01");
  await review(dialog);
  await expect(dialog.getByText("Had no end date until now: anna, boris.")).toBeVisible();
  await apply(dialog);
  await expect(row(page, "anna")).toContainText("2040-01-01");
  await expect(row(page, "clara")).toContainText("No end date");

  await select();
  await bar.getByRole("button", { name: "Change traffic limit" }).click();
  dialog = page.getByRole("dialog", { name: "Traffic limit for 2 people" });
  await dialog.getByRole("button", { name: "100 GB" }).click();
  await review(dialog);
  await expect(dialog.getByText("The saved settings are the same already. Apply sends them to the servers again.")).toBeVisible();
  await expect(dialog.getByRole("button", { name: "Apply", exact: true })).toBeEnabled();
  await dialog.getByRole("button", { name: "Back", exact: true }).click();
  await dialog.getByRole("button", { name: "50 GB" }).click();
  await review(dialog);
  await apply(dialog);

  await select();
  await bar.getByRole("button", { name: "Disable access" }).click();
  dialog = page.getByRole("dialog", { name: "Disable access for 2 people" });
  await expect(dialog.getByText("Primary fixture: anna, boris cannot connect until you enable access again.")).toBeVisible();
  await apply(dialog);
  await expect(row(page, "anna")).toContainText("Access disabled");
  await select();
  await bar.getByRole("button", { name: "Enable access" }).click();
  await apply(page.getByRole("dialog", { name: "Enable access for 2 people" }));
  await expect(row(page, "anna")).not.toContainText("Access disabled");
});

test("a new end date turns access on again only for people who were chosen for it", async ({ page }) => {
  await openUsers(page);
  const pick = (name: string) => page.getByRole("checkbox", { name: `Select ${name}`, exact: true });
  const disable = async () => {
    await pick("anna").check();
    await page.getByRole("button", { name: "Disable access" }).click();
    await apply(page.getByRole("dialog", { name: "Disable access for 1 person" }));
    await expect(row(page, "anna")).toContainText("Access disabled");
  };
  await disable();
  await pick("anna").check();
  await pick("boris").check();
  await page.getByRole("button", { name: "Change end date" }).click();
  let dialog = page.getByRole("dialog", { name: "Access end date for 1 person" });
  await expect(dialog.getByText("Access is turned off now: anna. A new end date turns it on again.")).toBeVisible();
  await dialog.getByLabel("Access ends").fill("2041-01-01");
  await review(dialog);
  await expect(dialog.getByText("Left out, because their access is turned off: anna.")).toBeVisible();
  await apply(dialog);
  await expect(row(page, "boris")).toContainText("2041-01-01");
  await expect(row(page, "anna")).toContainText("Access disabled");
  // Only the people of the change are no longer selected.
  await expect(pick("anna")).toBeChecked();
  await expect(pick("boris")).not.toBeChecked();

  await page.getByRole("button", { name: "Change end date" }).click();
  await expect(dialog.getByRole("button", { name: "Review changes" })).toBeDisabled();
  await dialog.getByRole("checkbox", { name: "Change these people too and turn their access on" }).check();
  await review(dialog);
  await expect(dialog.getByText("Their access is off now and is turned on again: anna.")).toHaveCount(1);
  await expect(dialog.getByText("Primary fixture: access is turned on for anna.")).toBeVisible();
  await apply(dialog);
  await expect(row(page, "anna")).not.toContainText("Access disabled");

  // The dialog for one person says it too.
  await disable();
  await page.getByRole("button", { name: "anna", exact: true }).click();
  await page.getByRole("dialog").getByRole("button", { name: "More actions", exact: true }).click();
  await page.getByRole("dialog").getByRole("searchbox", { name: "Find an action" }).fill("user.expiry-set");
  await page.getByRole("dialog").locator(".desk-action-list > button").click();
  dialog = page.getByRole("dialog");
  await dialog.locator("input[type=date]").fill("2042-01-01");
  await dialog.locator("form button[type=submit]").click();
  await expect(dialog.getByText("Access is turned off now: anna. A new end date turns it on again.")).toBeVisible();
  const confirm = dialog.locator("footer button").last();
  await expect(confirm).toBeDisabled();
  await dialog.getByRole("checkbox", { name: "Yes, turn the access on again" }).check();
  await expect(confirm).toBeEnabled();
  await shot(page, "people-turned-on");
  await dialog.locator("footer button").first().click();
});

test("a server that does not answer is finished from the same dialog", async ({ page }) => {
  await openUsers(page);
  await page.request.post("/fixture/down?on=true");
  await page.getByRole("checkbox", { name: "Select clara", exact: true }).check();
  await page.getByRole("button", { name: "Disable access" }).click();
  const dialog = page.getByRole("dialog", { name: "Disable access for 1 person" });
  await dialog.getByRole("button", { name: "Apply", exact: true }).click();
  await expect(dialog.getByText("A server that did not answer still lets in the same people as before.", { exact: false })).toBeVisible({ timeout: 40_000 });
  await shot(page, "people-server-down");
  await page.request.post("/fixture/down?on=false");
  // A refusal to go on keeps the steps and the way to try again.
  const steps = dialog.locator(".desk-targets li");
  const listed = await steps.allTextContents();
  expect(listed.length).toBeGreaterThan(1);
  await page.route("**/wails/runtime", async (route) => {
    if (route.request().postDataJSON()?.args?.methodName === "main.DeskService.OperationResume")
      await route.fulfill({ status: 400, json: { kind: "RuntimeError", message: "WORKSPACE_BUSY" } });
    else await route.fallback();
  });
  const goOn = dialog.getByRole("button", { name: "Continue after checking state" });
  await goOn.click();
  await expect(dialog.getByRole("alert")).toContainText("WORKSPACE_BUSY");
  await expect(steps).toHaveText(listed);
  await page.unroute("**/wails/runtime");
  await goOn.click();
  await expect(dialog.getByText("Done. The change is on the servers.")).toBeVisible({ timeout: 40_000 });
});

test("the same change is sent again to a server that did not answer the first time", async ({ page }) => {
  const lets = async () => (await page.request.get("/fixture/lets?name=boris")).json();
  await openUsers(page);
  expect(await lets()).toBe(true);
  await page.request.post("/fixture/down?on=true");
  await page.getByRole("checkbox", { name: "Select boris", exact: true }).check();
  await page.getByRole("button", { name: "Disable access" }).click();
  const dialog = page.getByRole("dialog", { name: "Disable access for 1 person" });
  await dialog.getByRole("button", { name: "Apply", exact: true }).click();
  await expect(dialog.getByRole("button", { name: "Continue after checking state" })).toBeVisible({ timeout: 40_000 });
  await dialog.locator("footer").getByRole("button", { name: "Close", exact: true }).click();
  await page.request.post("/fixture/down?on=false");
  // Saved here, but the server still lets this person in.
  await expect(row(page, "boris")).toContainText("Access disabled");
  expect(await lets()).toBe(true);
  await page.getByRole("button", { name: "Disable access" }).click();
  await expect(dialog.getByText("The saved settings are the same already. Apply sends them to the servers again.")).toBeVisible();
  await apply(dialog);
  expect(await lets()).toBe(false);
});

test("a form that is not complete is not checked, and nothing in it changes while Desk works", async ({ page }) => {
  await openUsers(page);
  await page.getByRole("button", { name: "Add a list" }).click();
  const dialog = page.getByRole("dialog", { name: "Add people from a list" });
  const list = dialog.getByRole("textbox", { name: "List of people" });
  const check = dialog.getByRole("button", { name: "Check the list" });
  const file = (buffer: Buffer) => dialog.getByLabel("Choose a CSV file").setInputFiles({ name: "people.csv", mimeType: "text/csv", buffer });
  await file(Buffer.from([0xc0, 0xed, 0xed, 0xe0]));
  await expect(dialog.getByText("Save it in the spreadsheet as “CSV UTF-8”", { exact: false })).toBeVisible();
  await expect(check).toBeDisabled();
  await file(Buffer.from("\ufeffusername,expiry\r\nелена,2040-01-01\r\nfiona,\r\n", "utf16le"));
  await expect(list).toHaveValue(/елена/);
  await expect(check).toBeEnabled();
  // The first part of a date is no date, and not "no end date" either.
  const date = dialog.getByLabel("Access ends");
  await date.focus();
  await page.keyboard.type("12");
  await expect(dialog.getByText("Choose a full date, or “No end date”.")).toBeVisible();
  await expect(check).toBeDisabled();
  await dialog.getByRole("button", { name: "No end date" }).click();
  await expect(check).toBeEnabled();
  await date.fill("2041-01-01");

  let release = () => {};
  const held = new Promise<void>((resolve) => { release = resolve; });
  await page.route("**/wails/runtime", async (route) => {
    if (route.request().postDataJSON()?.args?.methodName === "main.DeskService.OperationReview") await held;
    await route.continue();
  });
  await check.click();
  await expect(list).toBeDisabled();
  await expect(date).toBeDisabled();
  release();
  await expect(dialog.getByRole("listitem").filter({ hasText: "The last day with access is 2041-01-01." })).toBeVisible();
  await expect(dialog.getByText("With an end date of their own in the list: 1 person.")).toBeVisible();
  await expect(dialog.getByText("The limit is the default of each server.")).toBeVisible();
  await shot(page, "people-own-values");
  await dialog.locator("footer").getByRole("button", { name: "Close", exact: true }).click();
});

test("a limit of 100 bytes is not taken for 100 GB without a yes", async ({ page }) => {
  await openUsers(page);
  await page.getByRole("button", { name: "Add a list" }).click();
  const dialog = page.getByRole("dialog", { name: "Add people from a list" });
  const list = dialog.getByRole("textbox", { name: "List of people" });
  const check = dialog.getByRole("button", { name: "Check the list" });
  const send = dialog.getByRole("button", { name: "Apply", exact: true });
  await dialog.getByText("Which columns can be used?").click();
  await expect(dialog.getByText("107374182400 is 100 GB", { exact: false })).toBeVisible();
  await list.fill("username,quota-bytes\ngrace,100\nhenry,107374182400");
  await check.click();
  await expect(dialog.getByText("Limits in the list: from 0.000000093 to 100 GB.")).toBeVisible();
  await expect(dialog.getByRole("listitem").filter({ hasText: "The limit is below 1 GB: grace." })).toHaveClass("danger");
  await expect(send).toBeDisabled();
  await dialog.getByRole("checkbox", { name: "Yes, set these limits below 1 GB" }).check();
  await expect(send).toBeEnabled();
  await shot(page, "people-low-limit");
  await dialog.getByRole("button", { name: "Back", exact: true }).click();
  await list.fill("username,quota-bytes\ngrace,107374182400");
  await check.click();
  await expect(dialog.getByText("Limit in the list: 100 GB.")).toBeVisible();
  await expect(send).toBeEnabled();
  await dialog.locator("footer").getByRole("button", { name: "Close", exact: true }).click();
});

test("a thousand people come from a file, and the list stays quick", async ({ page }) => {
  await openUsers(page);
  await page.getByRole("button", { name: "Add a list" }).click();
  const dialog = page.getByRole("dialog", { name: "Add people from a list" });
  const names = Array.from({ length: 1000 }, (_, n) => `person-${String(n).padStart(4, "0")}`);
  await dialog.getByLabel("Choose a CSV file").setInputFiles({
    name: "people.csv", mimeType: "text/csv", buffer: Buffer.from(`username,expiry\r\n${names.map((name) => `${name},2040-01-01`).join("\r\n")}\r\n`),
  });
  await expect(dialog.getByText("In the list: 1000 people")).toBeVisible();
  await dialog.getByRole("button", { name: "Check the list" }).click();
  await expect(dialog.getByText("1000 people will be added", { exact: false })).toBeVisible();
  await apply(dialog, /^Added: 1000 people\./);
  await expect(page.getByText("1003 / 1003")).toBeVisible();
  await expect(rows(page)).toHaveCount(100);
  await page.getByRole("searchbox", { name: "Search users" }).fill("person-0999");
  await expect(rows(page)).toHaveCount(1);
});

test("a server goes out of use after a yes for people who have no other", async ({ page }) => {
  await openUsers(page);
  await page.getByRole("button", { name: "Make a group" }).click();
  let dialog = page.getByRole("dialog", { name: "New group" });
  await dialog.getByRole("textbox", { name: "Name of the group" }).fill("Spare");
  await dialog.getByRole("checkbox", { name: "Backup fixture" }).check();
  await dialog.getByRole("searchbox", { name: "Find people" }).fill("anna");
  await dialog.getByRole("checkbox", { name: "anna" }).check();
  await review(dialog);
  await dialog.getByRole("checkbox", { name: "Yes, take these servers away from these people" }).check();
  await apply(dialog);

  await page.getByRole("navigation").getByRole("button", { name: "Servers", exact: true }).click();
  await page.getByRole("button").filter({ has: page.getByRole("heading", { name: "Backup fixture", exact: true }) }).click();
  dialog = page.getByRole("dialog");
  await dialog.getByRole("button", { name: "More actions", exact: true }).click();
  await dialog.getByRole("searchbox", { name: "Find an action" }).fill("server.disable");
  await dialog.locator(".desk-action-list > button").click();
  await dialog.locator("form button[type=submit]").click();
  await expect(dialog.getByText("Left without any server: anna.", { exact: false })).toBeVisible();
  const confirm = dialog.locator("footer button").last();
  await expect(confirm).toBeDisabled();
  await dialog.getByRole("checkbox", { name: "Yes, leave these people without a server" }).check();
  await confirm.click();
  await expect(dialog.getByText("Completed").first()).toBeVisible({ timeout: 40_000 });
  await openUsers(page);
  await page.getByRole("searchbox", { name: "Search users" }).fill("anna");
  await expect(row(page, "anna")).toContainText("No server");
});

test("a deploy from the methods of a server asks about a person who got it while it was out of use", async ({ page }) => {
  test.setTimeout(150_000);
  const lets = async () => (await page.request.get("/fixture/lets?name=dana")).json();
  await openUsers(page);
  await page.getByRole("combobox", { name: "Group" }).selectOption("Spare");
  await page.getByRole("button", { name: "Servers: Spare" }).click();
  let dialog = page.getByRole("dialog", { name: "Servers of Spare" });
  await dialog.getByRole("checkbox", { name: "Primary fixture" }).check();
  await review(dialog);
  await apply(dialog);
  await page.getByRole("button", { name: "Add a list" }).click();
  dialog = page.getByRole("dialog", { name: "Add people from a list" });
  await dialog.getByRole("textbox", { name: "List of people" }).fill("username;group\ndana;Spare");
  await dialog.getByRole("button", { name: "Check the list" }).click();
  await apply(dialog, /^Added: 1 person\./);
  expect(await lets()).toBe(false);

  await page.getByRole("navigation").getByRole("button", { name: "Servers", exact: true }).click();
  await page.getByRole("button").filter({ has: page.getByRole("heading", { name: "Backup fixture", exact: true }) }).click();
  dialog = page.getByRole("dialog");
  // The form of an action shows the same before its last button.
  for (const id of ["server.enable", "server.init", "deploy"]) {
    if (id === "deploy") await dialog.getByRole("button", { name: /Deploy XrayKeeper release/ }).click();
    else {
      await dialog.getByRole("button", { name: "More actions", exact: true }).click();
      await dialog.getByRole("searchbox", { name: "Find an action" }).fill(id);
      await dialog.locator(".desk-action-list > button").click();
    }
    await expect(dialog.getByText("allow older version")).toHaveCount(0);
    await dialog.locator("form button[type=submit]").click();
    await expect(dialog.getByText("Backup fixture: dana can connect from now on.")).toBeVisible();
    await expect(dialog.getByText("Backup fixture is out of use now", { exact: false })).toHaveCount(id === "server.enable" ? 0 : 1);
    await shot(page, `action-access-${id}`);
    await dialog.getByRole("button", { name: "Close", exact: true }).first().click();
    await page.getByRole("button").filter({ has: page.getByRole("heading", { name: "Backup fixture", exact: true }) }).click();
  }

  const turnOn = async () => {
    await dialog.getByRole("button", { name: "Turn on: XHTTP + REALITY" }).click();
    await dialog.getByRole("button", { name: "Turn on and apply" }).click();
  };
  const question = dialog.getByRole("region", { name: "This changes who can use which servers" });
  await turnOn();
  await expect(question.getByText("Backup fixture: dana can connect from now on.")).toBeVisible({ timeout: 40_000 });
  await expect(question.getByRole("button", { name: "Go on" })).toBeDisabled();
  await expect(dialog.getByText("Applying the change to the server")).toHaveCount(0);
  await shot(page, "method-asks-access");
  // A no starts nothing, so there is nothing to take back from the server.
  await question.getByRole("button", { name: "Stop here" }).click();
  await expect(dialog.getByRole("alert")).toContainText("Stopped before a step that changes who can use which servers.");
  await expect(question).toHaveCount(0);
  await shot(page, "method-access-stopped");
  await dialog.getByRole("button", { name: "Take the change back" }).click();
  await expect(dialog.getByText("The connection methods are as before.", { exact: false })).toBeVisible({ timeout: 40_000 });
  expect(await lets()).toBe(false);

  await dialog.getByRole("button", { name: "Back to the server" }).click();
  await turnOn();
  await question.getByRole("checkbox", { name: "Yes, change who can use these servers" }).check({ timeout: 40_000 });
  await question.getByRole("button", { name: "Go on" }).click();
  await expect(dialog.getByText("XHTTP + REALITY is on, and the server uses it.")).toBeVisible({ timeout: 45_000 });
  expect(await lets()).toBe(true);
  // Now the server has everybody whom the groups give it, and the next deploy asks nothing.
  await dialog.getByRole("button", { name: "Back to the server" }).click();
  await dialog.getByRole("button", { name: "Turn off: XHTTP + REALITY" }).click();
  await dialog.getByRole("button", { name: "Turn off and apply" }).click();
  await expect(dialog.getByText("XHTTP + REALITY is off.")).toBeVisible({ timeout: 45_000 });
});

test("a newer version is a quiet note that can be turned off", async ({ page }) => {
  await openUsers(page);
  await page.getByRole("button", { name: "Version 99.0.0 is out" }).click();
  const dialog = page.getByRole("dialog", { name: "XrayKeeper Desk 99.0.0" });
  await expect(dialog.getByRole("listitem")).toHaveText(["Something new"]);
  await expect(dialog.getByText("apply the settings of each server once", { exact: false })).toBeVisible();
  await expect(dialog.getByText("Download the new version from the release page", { exact: false })).toBeVisible();
  await shot(page, "new-version");
  await dialog.locator("footer").getByRole("button", { name: "Close", exact: true }).click();
  await page.getByRole("button", { name: "Settings" }).click();
  const setting = page.getByRole("checkbox", { name: "Tell me about new versions" });
  await expect(setting).toBeChecked();
  await setting.click();
  await expect(setting).not.toBeChecked();
  await page.reload();
  await expect(page.getByRole("navigation")).toBeVisible();
  await expect(page.getByRole("button", { name: "Version 99.0.0 is out" })).toHaveCount(0);
  expect(await (await page.request.get("/fixture/release-requests")).json()).toBe(1);
});
