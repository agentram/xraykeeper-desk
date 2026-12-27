import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { affectedNames, allowNoServer, asksAboutNoServer, changedPeople, datesBefore, difference, endedAlready, gigabytes, groupNameProblem, groupServers, groupValues, manyRequest, nameList, overLimit, ownLine, peopleList, readPeople, releaseNote, stopsFor } from "./peopleModel.ts";
import { peopleCopy, peopleCount, peopleProblem, someNames } from "./strings/index.ts";
import type { Language } from "./strings/index.ts";
import { accessState } from "./model.ts";
import { contextualActions } from "./actions.ts";
import { filterUsers, lastDay, userGroups } from "./usersModel.ts";
import { emptySnapshot } from "./api.ts";
import type { Action, Plan } from "./api";
import type { Group, Server, User } from "../api";

// Answers of the real worker: see TestCoreAnswersAboutPeopleAndGroups.
const core = JSON.parse(readFileSync(new URL("./testdata/people-answers.json", import.meta.url), "utf8")) as {
  groups: Group[];
  users: User[];
  previews: Record<string, Plan>;
  problems: string[];
};
const languages: Language[] = ["en", "ru", "zh"];

test("a pasted list gets one line per person, and Desk knows where each line was", () => {
  assert.deepEqual(readPeople("anna\n\n  boris \r\n"), { csv: "username\nanna\nboris\n", count: 2, names: ["anna", "boris"], lines: [0, 1, 3] });
  assert.deepEqual(readPeople("\ufeffexpiry;username\n2040-01-01;\"Petrova; Anna\"\n;boris"), {
    csv: 'expiry,username\n2040-01-01,"Petrova; Anna"\n,boris\n', count: 2, names: ["Petrova; Anna", "boris"], lines: [1, 2, 3],
  });
  // Cells of a spreadsheet, and a cell with two lines.
  assert.deepEqual(readPeople('username\tnotes\nanna\t"one\ntwo ""x"""\nboris\t').csv, 'username,notes\nanna,"one two ""x"""\nboris,\n');
  assert.deepEqual(readPeople('username\tnotes\nanna\t"one\ntwo"\nboris\t').lines, [1, 2, 4]);
  // Without names of the columns Core has to refuse it.
  assert.deepEqual(readPeople("anna,2040-01-01\nboris,"), { csv: "anna,2040-01-01\nboris,\n", count: 2, names: ["anna", "boris"], lines: [1, 2] });
  assert.equal(readPeople(" \n\n").count, 0);
  // What cannot be read goes to Core as it is.
  assert.deepEqual(readPeople('username\n"anna'), { csv: 'username\n"anna', count: 1, names: [], lines: [] });
  assert.equal(readPeople('an"na').lines.length, 0);
});

test("a problem names the line of the pasted text", () => {
  const { lines } = readPeople("anna\n\nboris");
  assert.equal(ownLine("line 3: user boris is in the list twice", lines), "line 3: user boris is in the list twice");
  assert.equal(ownLine("line 2: user anna already exists on home", lines), "line 1: user anna already exists on home");
  assert.equal(ownLine("line 2 has more values than the first line has columns", lines), "line 1 has more values than the first line has columns");
  assert.equal(ownLine("and 3 more", lines), "and 3 more");
  // Selected people have no lines, and a list that Desk could not read keeps the ones of Core.
  assert.equal(ownLine("line 2: user nobody does not exist", null), "user nobody does not exist");
  assert.equal(ownLine('line 2 of the list is not readable: x', []), 'line 2 of the list is not readable: x');
});

test("every problem that Core finds in a list is said in every language", () => {
  assert.ok(core.problems.length > 20);
  const more = [
    "line 2: user anna already exists and has no server; `xraykeeper group users` gives one",
    "user anna waits for home; `xraykeeper user reconcile` finishes it",
    "user anna does not exist on home; `xraykeeper deploy home` adds the user there",
  ];
  for (const language of languages)
    for (const problem of [...core.problems, ...more]) {
      const said = peopleProblem(problem, language);
      assert.ok(!/xraykeeper|\$\d|\{/.test(said), said);
      if (language !== "en") assert.notEqual(said, problem, language);
      const number = /^line (\d+)/.exec(problem)?.[1];
      if (number) assert.ok(said.includes(number), said);
    }
  assert.equal(peopleProblem("line 2: something new", "ru"), "line 2: something new");
  assert.equal(peopleProblem('line 4: user x3: "soon" is not a date like 2030-12-31', "en"), "Line 4: x3: “soon” is not a date. Write it like 2030-12-31");
});

test("Desk knows the notes of Core about groups and lists", () => {
  const { firstGroup, extend } = core.previews;
  assert.deepEqual(firstGroup.access!.notes!.map(releaseNote), ["2.4.0"]);
  assert.deepEqual(changedPeople(extend.access), { total: 2, changed: 2 });
  assert.deepEqual(changedPeople({ notes: ["1 user in the list, and 0 of them change"] }), { total: 1, changed: 0 });
  assert.equal(changedPeople(firstGroup.access), null);
  assert.equal(changedPeople(undefined), null);
});

test("names reach Core as they are written", () => {
  assert.equal(nameList(["home", "a,b", 'say "x"', " edge"]), 'home,"a,b","say ""x"""," edge"');
  // Somebody called like the column is a person too.
  assert.equal(peopleList(["username", "Petrova, Anna"]), 'username\nusername\n"Petrova, Anna"\n');
  assert.deepEqual(readPeople(peopleList(["anna", "Petrova, Anna"])).names, ["anna", "Petrova, Anna"]);
});

test("a change of several people is one request", () => {
  const people = "username\nanna\nboris\n";
  const now = Date.parse("2030-01-01T10:00:00Z");
  const ask = (kind: Parameters<typeof manyRequest>[0], choice = {}) => manyRequest(kind, ["anna", "boris"], choice, now);
  assert.deepEqual(ask("extend", { date: "2030-02-01" }), { action: "user.many.expiry-set", values: { people, date: "2030-02-01" }, arguments: [] });
  assert.deepEqual(ask("extend", { date: "" }), { action: "user.many.expiry-clear", values: { people }, arguments: [] });
  // The chosen day is the last one with access, so today is possible and yesterday is not.
  assert.equal(ask("extend", { date: "2030-01-01" })!.values.date, "2030-01-01");
  assert.equal(ask("extend", { date: "2029-12-31" }), null);
  assert.deepEqual(ask("limit", { limit: "own", gb: "50" })!.values, { people, "monthly-bytes": "53687091200", enabled: "true" });
  assert.deepEqual(ask("limit", { limit: "default" })!.values, { people, "monthly-bytes": "0", enabled: "true" });
  assert.deepEqual(ask("limit", { limit: "none" })!.values, { people, enabled: "false" });
  for (const gb of ["", "0", "-5", "1.5", "x"]) assert.equal(ask("limit", { limit: "own", gb }), null, gb);
  assert.equal(gigabytes("2"), 2 * 1024 ** 3);
  assert.equal(ask("remove")!.action, "user.many.rm");
  assert.equal(ask("enable")!.action, "user.many.enable");
  assert.equal(ask("disable")!.action, "user.many.disable");
  assert.deepEqual(ask("toGroup", { group: "Family" }), { action: "group.users", values: { add: "anna,boris" }, arguments: ["Family"] });
  assert.deepEqual(ask("fromGroup", { group: "Family" }), { action: "group.users", values: { remove: "anna,boris" }, arguments: ["Family"] });
  assert.equal(ask("toGroup", { group: "" }), null);
  assert.equal(manyRequest("remove", [], {}), null);
});

test("a group changes only for the selected people whom it concerns", () => {
  const people = [{ ...core.users[0], username: "anna", groups: ["Family"] }, { ...core.users[0], username: "boris", groups: undefined }] as User[];
  assert.deepEqual(affectedNames("fromGroup", people, "Family"), ["anna"]);
  assert.deepEqual(affectedNames("toGroup", people, "Family"), ["boris"]);
  assert.deepEqual(affectedNames("toGroup", people, ""), ["anna", "boris"]);
  assert.deepEqual(affectedNames("remove", people, "Family"), ["anna", "boris"]);
});

test("the preview says what Core does not: who stops, whose date or limit gets worse", () => {
  const servers = [{ id: "node-1", name: "home", enabled: true }, { id: "node-2", name: "spare", enabled: true }] as Server[];
  const [anna, boris] = core.users;
  assert.deepEqual(stopsFor([anna, boris, { ...boris, username: "off", enabledNodes: 0 }], servers).map((row) => [row.server, row.people]), [["home", ["anna", "boris"]], ["spare", ["boris"]]]);
  const none = { ...boris, username: "none", earliestExpiry: undefined };
  assert.deepEqual(datesBefore([anna, none], "2030-01-01"), { sooner: ["anna"], hadNone: ["none"] });
  assert.deepEqual(datesBefore([anna], "2039-01-01").sooner, []);
  // Core ends access with the last moment of the chosen day.
  const ends = { ...anna, earliestExpiry: "2030-02-02T00:00:00Z" };
  assert.equal(lastDay(ends), "2030-02-01");
  assert.deepEqual(datesBefore([ends], "2030-02-01").sooner, []);
  assert.deepEqual(datesBefore([ends], "2030-01-31").sooner, ["anna"]);
  assert.deepEqual(endedAlready([anna, none, { ...boris, earliestExpiry: "2020-01-01T00:00:00Z" }]), ["boris"]);
  const row = (username: string, usedBytes: number | null) => ({ username, usedBytes }) as never;
  const snapshot = { ...emptySnapshot(), servers: [{ serverId: "1", state: "online", users: [row("anna", 10), row("boris", null)] }, { serverId: "2", state: "online", users: [row("anna", 60)] }] };
  assert.deepEqual(overLimit([anna, boris], snapshot, 50), ["anna"]);
  assert.deepEqual(overLimit([anna, boris], snapshot, 61), []);
});

test("a group is chosen by the entry of its pool, and only the difference is sent", () => {
  const server = (id: string, extra = {}) => ({ id, name: id, enabled: true, role: "vpn", ...extra }) as Server;
  const servers = [server("alone"), server("back"), server("entry", { role: "proxy", backends: [{ serverId: "back", enabled: true, priority: 1 }] })];
  assert.deepEqual(groupServers(servers).map((row) => [row.server.id, row.follows.map((item) => item.id)]), [["alone", []], ["entry", ["back"]]]);
  assert.deepEqual(difference(["a", "b"], ["b", "c"]), { add: ["c"], remove: ["a"] });
  assert.deepEqual(groupValues({ add: ["c"], remove: [] }), { add: "c" });
  assert.equal(groupNameProblem("family", core.groups), "exists");
  assert.equal(groupNameProblem("FAMILY", core.groups, "Family"), null);
  assert.equal(groupNameProblem("a,b", core.groups), "characters");
  assert.equal(groupNameProblem("a\nb", core.groups), "characters");
  assert.equal(groupNameProblem("x".repeat(65), core.groups), "long");
  assert.equal(groupNameProblem("друзья", core.groups), null);
});

test("Desk asks before somebody is left without a server, for the actions that can do it", () => {
  for (const id of ["group.create", "group.servers", "group.users", "group.remove", "user.add", "user.many.add", "server.disable", "server.backend.attach", "server.backend.detach"]) assert.ok(asksAboutNoServer(id), id);
  for (const id of ["group.rename", "user.many.rm", "server.remove"]) assert.ok(!asksAboutNoServer(id), id);
  assert.deepEqual(allowNoServer({ action: "group.remove", values: { a: "b" }, arguments: ["x"] }).values, { a: "b", "allow-no-server": "true" });
});

test("a person without a server needs attention and is not called disabled", () => {
  const clara = core.users.find((user) => user.withoutServer)!;
  assert.deepEqual(accessState(clara, [], true), { key: "noServer", tone: "warn" });
  assert.deepEqual([...userGroups(clara, emptySnapshot())], ["all", "attention"]);
});

test("the list shows the people of one group, or those of none", () => {
  const names = (group?: string) => filterUsers(core.users, emptySnapshot(), "all", "", Date.now(), group).rows.map((user) => user.username);
  assert.deepEqual(names("Family"), ["anna", "boris"]);
  assert.deepEqual(names(""), ["peter"]);
  assert.equal(names().length, 4);
});

test("actions for several people are not offered for one", () => {
  const action = (id: string) => ({ id, area: "users", fields: [], arguments: [] }) as unknown as Action;
  assert.deepEqual(contextualActions([action("group.users"), action("user.many.rm"), action("user.rm")], core.users[0]).map((item) => item.id), ["user.rm"]);
});

test("a long list of names is shortened with the number of the others", () => {
  assert.equal(someNames(["a", "b"], "en"), "a, b");
  assert.equal(someNames(["a", "b", "c", "d"], "en", 4, 2), "a, b and 2 more");
  assert.equal(someNames(["a", "b", "c"], "en", 3, 2), "a, b, c");
  // Core names a hundred people at most.
  assert.equal(someNames(["a", "{n}"], "en", 50), "a, {n} and 48 more");
  assert.deepEqual([1, 2, 5, 11, 22].map((n) => peopleCount(n, "ru")), ["1 человек", "2 человека", "5 человек", "11 человек", "22 человека"]);
  assert.equal(peopleCount(1, "en"), "1 person");
  for (const language of languages) assert.ok(peopleCopy(language).groupsNone.length > 20);
});
