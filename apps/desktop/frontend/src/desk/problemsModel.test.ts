import { test } from "node:test";
import { strict as assert } from "node:assert";
import { messagesLine, monitorCommand, newProblems, noticeText, openProblems, problemStep, problemText, readMonitors } from "./problemsModel.ts";
import type { MonitorRow, Problem, SeenProblems } from "./problemsModel.ts";

const problem = (check: string, started = "2026-12-28T10:00:00Z", level: Problem["level"] = "warning"): Problem => ({ check, started, level, text: "words of Core 198.51.100.4" });
const row = (server: string, state: MonitorRow["state"], ...problems: Problem[]): MonitorRow => ({ server, state, problems });

test("the worst problem comes first, then the oldest", () => {
  const rows = [row("a", "works", problem("cpu", "2026-12-28T09:00:00Z"), problem("disk", "2026-12-28T08:00:00Z")), row("b", "works", problem("xray", undefined, "critical"))];
  assert.deepEqual(openProblems(rows).map((item) => item.problem.check), ["xray", "disk", "cpu"]);
  assert.throws(() => readMonitors({ output: "" }), /OPERATION_RESULT_UNAVAILABLE/);
});

test("a notification comes once, and never for what was there before", () => {
  const seen: SeenProblems = new Map();
  const checks = (...rows: MonitorRow[]) => newProblems(seen, rows).map((item) => item.check);
  assert.deepEqual(checks(row("a", "works", problem("disk")), row("b", "unknown"), row("c", "off")), []);
  assert.deepEqual(checks(row("a", "works", problem("disk"), problem("xray")), row("b", "works", problem("cpu")), row("c", "works", problem("cpu"))), ["xray", "cpu"]);
  // Worse, away for a while and back: still the same ones.
  assert.deepEqual(checks(row("a", "works", problem("disk", undefined, "critical"), problem("xray"))), []);
  assert.deepEqual(checks(row("a", "unknown")), []);
  assert.deepEqual(checks(row("a", "works", problem("xray"))), []);
  assert.deepEqual(checks(row("a", "works", problem("xray", "2026-12-28T12:00:00Z"))), ["xray"]);
});

test("a notification has no address and no words from a server", () => {
  assert.deepEqual(noticeText({ server: "north", check: "disk" }, "en"), { title: "New problem: north", body: "The disk is almost full" });
  for (const server of ["198.51.100.4", "2001:db8::4", "vpn.example.com"]) assert.equal(noticeText({ server, check: "later" }, "en").title, "New problem on a server");
});

test("a check of a later Core gets a plain sentence and the diagnosis", () => {
  assert.equal(problemText("constructor", "ru").title, "Сервер нашёл проблему");
  assert.deepEqual(problemStep("later", "north"), { label: "doctor", action: "doctor", args: ["north"] });
  assert.equal(problemText("container:xray", "en").title, "A program of XrayKeeper does not run: xray");
  assert.deepEqual(problemStep("container:xray", "north"), { label: "logs", logs: "xray" });
});

test("the messages of a server are said from what Core tells", () => {
  const line = (messages: MonitorRow["messages"], state: MonitorRow["state"] = "works") => messagesLine({ ...row("north", state), messages }, "en");
  assert.equal(line({ state: "works", bot: "my_bot", last_sent: "2026-12-28T10:00:00Z" })?.text, "Messages go to Telegram with @my_bot.");
  assert.match(line({ state: "works", last_sent: "2026-12-28T10:00:00Z" })!.more!, /^Last message: 2026-12-28 10:00/);
  assert.match(line({ state: "muted", muted_until: "2026-12-28T12:00:00Z" })!.text, /until 2026-12-28 12:00/);
  assert.equal(line({ state: "failing", failing_since: "2026-12-28T09:00:00Z", reason: "token" })?.connect, true);
  assert.equal(line({ state: "failing", reason: "too_many" })?.connect, false);
  assert.equal(line({ state: "failing", reason: "of a later Core" })?.more, "The reason is not known.");
  assert.equal(line({ state: "off" })?.text, "The server finds problems but tells nobody.");
  // A monitoring that does not work tells only what was true before.
  assert.equal(line({ state: "works" }, "silent"), null);
});

test("a command for the terminal can be pasted as it is", () => {
  assert.equal(monitorCommand("bot"), "xraykeeper monitor token --all");
  assert.equal(monitorCommand("on", "north"), "xraykeeper monitor on north");
  assert.equal(monitorCommand("links", "My server"), "xraykeeper monitor on 'My server' --remote --links");
});
