import { expect, test } from "@playwright/test";
import type { Locator, Page } from "@playwright/test";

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
  await dialog.getByRole("textbox", { name: "how many people" }).fill("54");
  await apply(dialog);
  await expect(page.getByRole("heading", { name: "Create your first user" })).toBeVisible();
  await expect(page.getByRole("region", { name: /^Selected/ })).toHaveCount(0);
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
  await list.fill("anna\n\nboris\nclara");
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
  await expect(dialog.getByText("Nothing changes: everybody has this already.")).toBeVisible();
  await expect(dialog.getByRole("button", { name: "Apply", exact: true })).toBeDisabled();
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
  await dialog.getByRole("button", { name: "Continue after checking state" }).click();
  await expect(dialog.getByText("Done. The change is on the servers.")).toBeVisible({ timeout: 40_000 });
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
