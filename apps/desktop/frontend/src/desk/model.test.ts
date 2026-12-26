import { test } from "node:test";
import assert from "node:assert/strict";
import { accessState, connectedState, closestQuota, liveRows } from "./model.ts";
import { emptySnapshot } from "./api.ts";
import type { Snapshot, UserLive } from "./api";
import type { User } from "../api";
const person = { eligibleNodes: 2, blockedNodes: 0, expiredNodes: 0 } as User;
function row(node: string, passed: number, total = 1): UserLive {
  return {
    serverId: node,
    username: "alice",
    connected: null,
    usedBytes: null,
    remainingBytes: null,
    quotaBytes: null,
    quotaEnabled: null,
    runtimeApplied: null,
    routesTotal: total,
    routesPassed: passed,
    routesFailed: 0,
  };
}
test("green requires successful routes from every eligible assignment", () => {
  assert.equal(
    accessState(person, [row("1", 1), row("2", 1)], true).key,
    "works",
  );
  assert.equal(
    accessState(person, [row("1", 1), row("2", 0, 0)], true).key,
    "partial",
  );
  assert.equal(
    accessState(person, [row("1", 1), row("2", 0)], true).key,
    "checking",
  );
  assert.equal(accessState(person, [row("1", 1)], true).key, "partial");
  assert.equal(
    accessState(person, [row("1", 1), row("2", 1)], false).key,
    "unknown",
  );
});
test("successful access checks do not imply current presence", () => {
  const rows = [row("1", 1), row("2", 1)];
  const now = Date.now();
  assert.equal(connectedState(rows, true, now), null);
  rows[0].connected = true;
  rows[0].presenceAt = new Date(now - 31000).toISOString();
  assert.equal(connectedState(rows, true, now), null);
  rows[0].presenceAt = new Date(now).toISOString();
  assert.equal(connectedState(rows, true, now), true);
  rows[0].connected = false;
  assert.equal(connectedState(rows, true, now), null);
  rows[1].connected = false;
  rows[1].presenceAt = new Date(now).toISOString();
  assert.equal(connectedState(rows, true, now), false);
});
test("remaining quota selects the closest server limit and preserves missing readings", () => {
  const first = { ...row("one", 1), quotaBytes: 100, remainingBytes: 50 };
  const second = { ...row("two", 1), quotaBytes: 20, remainingBytes: 1 };
  assert.equal(closestQuota([first, second])?.serverId, "two");
  assert.equal(closestQuota([row("unknown", 1)]), undefined);
});
test("quota blocks require fresh server data", () => {
  const rows = [
    {
      ...row("1", 0),
      blockedByQuota: true,
      trafficAt: new Date().toISOString(),
    },
  ];
  assert.equal(
    accessState({ ...person, eligibleNodes: 1 }, rows, true).key,
    "blocked",
  );
  rows[0].trafficAt = "2020-01-01T00:00:00Z";
  assert.equal(accessState(person, rows, true).key, "unknown");
});
test("a successful configured route cannot hide missing access on another enabled server", () => {
  const partial = { ...person, eligibleNodes: 1, missingNodes: 1 };
  assert.equal(accessState(partial, [row("one", 1)], true).key, "partial");
});
test("unchecked routes show progress, not attention, until a check fails", () => {
  const first = { ...person, eligibleNodes: 1 };
  const pending = { ...row("1", 1, 3) };
  assert.deepEqual(accessState(first, [pending], true), { key: "checking", tone: "neutral" });
  assert.equal(accessState(first, [row("1", 0, 3)], true).key, "unknown");
  assert.equal(accessState(first, [{ ...pending, routesFailed: 1 }], true).key, "partial");
  assert.equal(accessState(first, [{ ...row("1", 0, 2), routesFailed: 2 }], true).key, "failed");
  assert.equal(accessState(first, [row("1", 3, 3)], true).key, "works");
  assert.equal(accessState(first, [pending], true, false).key, "partial");
});

test("the readings of a thousand people are sorted once for the whole list", () => {
  let read = 0;
  const server = (serverId: string, names: string[]) => ({
    serverId,
    state: "online",
    users: names.map((name) => ({ ...row(serverId, 1), get username() {
      read++;
      return name;
    } })),
  });
  const names = Array.from({ length: 1000 }, (_, n) => `person-${n}`);
  const snapshot: Snapshot = { ...emptySnapshot(), servers: [server("1", names), server("2", ["person-7"])] };
  for (const name of names) assert.equal(liveRows(snapshot, name).length, name === "person-7" ? 2 : 1);
  assert.deepEqual(liveRows({ ...snapshot, running: true }, "person-7").map((item) => item.serverId), ["1", "2"]);
  assert.deepEqual(liveRows(snapshot, "nobody"), []);
  assert.ok(read < 5000, `${read} names were read`);
  assert.equal(liveRows({ ...snapshot, servers: [] }, "person-7").length, 0);
});
