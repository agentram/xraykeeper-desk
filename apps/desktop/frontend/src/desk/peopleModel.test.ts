import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { accessNotes, affectedNames, allowNoServer, askNoServer, asksAboutNoServer, chosenNow, datesBefore, decodeList, difference, disableEffects, enableEffects, gigabytes, groupNameProblem, groupServers, groupValues, limitRange, manyRequest, nameList, overLimit, ownLine, peopleList, readPeople, switchedOff, turnsOn } from "./peopleModel.ts";
import { peopleCopy, peopleCount, peopleProblem, someNames } from "./strings/index.ts";
import type { Language } from "./strings/index.ts";
import { accessState } from "./model.ts";
import { contextualActions } from "./actions.ts";
import { filterUsers, lastDay, userGroups } from "./usersModel.ts";
import { emptySnapshot } from "./api.ts";
import type { Action, Plan, Review } from "./api";
import type { Group, Server, User } from "../api";

// Answers of the real worker: see TestCoreAnswersAboutPeopleAndGroups.
const core = JSON.parse(readFileSync(new URL("./testdata/people-answers.json", import.meta.url), "utf8")) as {
  groups: Group[];
  users: User[];
  previews: Record<string, Plan>;
  problems: string[];
};
const languages: Language[] = ["en", "ru", "zh"];

const list = (text: string) => {
  const { csv, count, names, lines } = readPeople(text);
  return { csv, count, names, lines };
};

test("a pasted list gets one line per person, and Desk knows where each line was", () => {
  assert.deepEqual(list("anna\n\n  boris \r\n"), { csv: "username\nanna\nboris\n", count: 2, names: ["anna", "boris"], lines: [0, 1, 3] });
  assert.deepEqual(list("\ufeffexpiry;username\n2040-01-01;\"Petrova; Anna\"\n;boris"), {
    csv: 'expiry,username\n2040-01-01,"Petrova; Anna"\n,boris\n', count: 2, names: ["Petrova; Anna", "boris"], lines: [1, 2, 3],
  });
  // Cells of a spreadsheet, and a cell with two lines.
  assert.deepEqual(readPeople('username\tnotes\nanna\t"one\ntwo ""x"""\nboris\t').csv, 'username,notes\nanna,"one two ""x"""\nboris,\n');
  assert.deepEqual(readPeople('username\tnotes\nanna\t"one\ntwo"\nboris\t').lines, [1, 2, 4]);
  // Without names of the columns Core has to refuse it.
  assert.deepEqual(list("anna,2040-01-01\nboris,"), { csv: "anna,2040-01-01\nboris,\n", count: 2, names: ["anna", "boris"], lines: [1, 2] });
  assert.equal(readPeople(" \n\n").count, 0);
  // What cannot be read goes to Core as it is.
  assert.deepEqual(list('username\n"anna'), { csv: 'username\n"anna', count: 0, names: [], lines: [] });
  assert.equal(readPeople('username\n"anna').readable, false);
  assert.equal(readPeople('an"na').lines.length, 0);
});

test("a list copied from a page has the spaces that Core knows", () => {
  assert.deepEqual(list('\u00a0"Petrova, Anna"\n\u2003boris\u00a0\n\u3000\n'), { csv: 'username\n"Petrova, Anna"\nboris\n', count: 2, names: ["Petrova, Anna", "boris"], lines: [0, 1, 2] });
  assert.equal(list("anna\u00a0maria").names[0], "anna maria");
  assert.equal(list("\u00a0\n").count, 0);
});

test("Desk counts the people who have values of their own in the list", () => {
  assert.deepEqual(readPeople("username,Expiry,quota_bytes,group\nanna,2040-01-01,,\nboris,,5,Family\nclara,2041-01-01,,\n").own, { expiry: 2, "quota-bytes": 1, group: 1 });
  assert.deepEqual(readPeople("anna\nboris").own, { expiry: 0, "quota-bytes": 0, group: 0 });
});

test("the usual name of an only column is not added as a person, and is shown", () => {
  for (const first of ["name", "User", "E-mail", "user_name", "Имя", "Эл. почта", "姓名"]) {
    const found = readPeople(`${first}\nanna\n\nboris\n`);
    assert.deepEqual([found.heading, found.csv, found.names, found.lines], [first, "username\nanna\nboris\n", ["anna", "boris"], [1, 2, 4]], first);
  }
  // With the known name above it, it is a person; so is any other word.
  assert.deepEqual(readPeople("username\nName\nanna").names, ["Name", "anna"]);
  assert.deepEqual([readPeople("anna\nname").heading, readPeople("anna\nname").names], ["", ["anna", "name"]]);
  // Core names the columns that can be used in a table.
  assert.equal(readPeople("name,expiry\nanna,2040-01-01").csv, "name,expiry\nanna,2040-01-01\n");
});

test("the limits of a list are said in GB, and those below 1 GB are named", () => {
  const { limits } = readPeople("username;quota_bytes\nanna;107374182400\nboris;100\nclara;0\ndan;\nemma;many\nfinn;+536870912\n");
  assert.deepEqual(limits.map((row) => row.name), ["boris", "finn", "anna"]);
  assert.deepEqual(limitRange(limits, "en"), { least: "0.000000093", most: "100", low: ["boris", "finn"] });
  assert.equal(limitRange(limits.slice(1), "ru").least, "0,5");
  assert.deepEqual(limitRange(readPeople("username,quota-bytes\nanna,1073741824\n").limits, "en"), { least: "1", most: "1", low: [] });
  assert.deepEqual(limitRange(readPeople("anna\nboris").limits, "en"), { least: "", most: "", low: [] });
});

test("a file is read only when its letters are certain", () => {
  const wide = (text: string, big = false) => {
    const bytes = new Uint8Array(text.length * 2);
    [...text].forEach((letter, at) => new DataView(bytes.buffer).setUint16(at * 2, letter.charCodeAt(0), !big));
    return bytes;
  };
  const text = "username\nАнна\n";
  assert.equal(decodeList(new TextEncoder().encode(text)), text);
  assert.equal(decodeList(new TextEncoder().encode("\ufeff" + text)), text);
  for (const big of [false, true]) {
    assert.equal(decodeList(wide("\ufeff" + text, big)), text);
    assert.equal(decodeList(wide(text, big)), text);
  }
  // "Анна" in Windows-1251.
  assert.equal(decodeList(new Uint8Array([0xc0, 0xed, 0xed, 0xe0])), null);
  assert.equal(decodeList(new Uint8Array([97, 98, 0, 1])), null);
  assert.equal(decodeList(new Uint8Array()), "");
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
    "line 2: user anna already exists on home; the last change still waits on spare: run `xraykeeper deploy spare`",
  ];
  for (const language of languages)
    for (const problem of [...core.problems, ...more]) {
      const said = peopleProblem(problem, language);
      assert.ok(!/xraykeeper|\$\d|\{/.test(said), said);
      if (language !== "en") assert.notEqual(said, problem, language);
      const number = /^line (\d+)/.exec(problem)?.[1];
      if (number) assert.ok(said.includes(number), said);
    }
  assert.equal(peopleProblem("user anna already exists on home; the last change still waits on spare: run `xraykeeper deploy spare`", "en"),
    "anna exists already, on home. The last change still waits for spare: apply the settings of that server first");
  assert.equal(peopleProblem("line 2: something new", "ru"), "line 2: something new");
  assert.equal(peopleProblem('line 4: user x3: "soon" is not a date like 2030-12-31', "en"), "Line 4: x3: “soon” is not a date. Write it like 2030-12-31");
});

test("Desk reads the notes of Core by their codes, and shows an answer without codes as it is", () => {
  const { firstGroup, extend, turnOn } = core.previews;
  for (const { access } of [firstGroup, extend, turnOn]) assert.deepEqual(access!.noteDetails!.map((note) => note.text), access!.notes);
  assert.deepEqual(accessNotes(firstGroup.access).map((note) => [note.code, note.release]), [["WORKSPACE_RELEASE", "2.4.0"]]);
  assert.deepEqual(accessNotes(extend.access).map((note) => [note.code, note.total, note.changed]), [["PEOPLE_COUNT", 2, 2]]);
  assert.deepEqual(accessNotes(turnOn.access).filter((note) => note.code === "ACCESS_TURNED_ON").map((note) => [note.people, note.peopleTotal]), [[["olga"], 1]]);
  assert.deepEqual(accessNotes({ notes: ["something to read"] }), [{ code: "", text: "something to read" }]);
  assert.deepEqual(accessNotes(undefined), []);
});

test("Core says who stops when access is turned off, and leaves out a server that is not in use", () => {
  const { disable, disableIdle } = core.previews;
  assert.deepEqual(disable.access!.losses!.map((row) => [row.server, row.people]), [["home", ["anna", "boris"]], ["spare", ["boris"]]]);
  assert.deepEqual(disableIdle.access!.losses!.map((row) => [row.server, row.people]), [["home", ["anna", "boris"]]]);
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
  // Half of a date is not "no end date".
  assert.equal(ask("extend", { date: null }), null);
  assert.equal(ask("limit", { limit: "own", gb: null }), null);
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

test("the preview says what Core does not: who has no access already, whose date or limit gets worse", () => {
  const [anna, boris] = core.users;
  const person = (username: string, extra: Partial<User>) => ({ ...boris, username, nodeIds: ["node-1", "node-2"], enabledNodes: 2, eligibleNodes: 2, disabledNodes: 0, expiredNodes: 0, blockedNodes: 0, ...extra }) as User;
  const works = person("works", {});
  const off = person("off", { eligibleNodes: 0, disabledNodes: 2 });
  const half = person("half", { eligibleNodes: 1, disabledNodes: 1 });
  const blocked = person("blocked", { eligibleNodes: 0, blockedNodes: 2 });
  const offBlocked = person("offBlocked", { eligibleNodes: 0, disabledNodes: 2, blockedNodes: 2 });
  const ended = person("ended", { eligibleNodes: 0, disabledNodes: 2, expiredNodes: 2 });
  const nowhere = person("nowhere", { eligibleNodes: 0, enabledNodes: 0, nodeIds: [], withoutServer: true });
  const all = [works, off, half, blocked, offBlocked, ended, nowhere];
  const stop = disableEffects(all);
  assert.deepEqual([stop.off, stop.stopped, stop.noServer], [["off", "offBlocked", "ended"], ["blocked"], ["nowhere"]]);
  assert.deepEqual(enableEffects(all), { already: ["works"], blocked: ["blocked", "offBlocked"], ended: ["ended"], noServer: ["nowhere"] });
  assert.deepEqual(switchedOff(all), ["off", "half", "offBlocked", "ended"]);
  const now = Date.parse("2030-01-01T10:00:00Z");
  assert.deepEqual(["", "2030-01-01", "2029-12-31"].map((date) => turnsOn(date, now)), [true, true, false]);
  const none = { ...boris, username: "none", earliestExpiry: undefined };
  assert.deepEqual(datesBefore([anna, none], "2030-01-01"), { sooner: ["anna"], hadNone: ["none"], differ: [] });
  assert.deepEqual(datesBefore([anna], "2039-01-01").sooner, []);
  assert.deepEqual(datesBefore([{ ...anna, policyDiff: true }], "2039-01-01").differ, ["anna"]);
  // Core ends access with the last moment of the chosen day.
  const ends = { ...anna, earliestExpiry: "2030-02-02T00:00:00Z" };
  assert.equal(lastDay(ends), "2030-02-01");
  assert.deepEqual(datesBefore([ends], "2030-02-01").sooner, []);
  assert.deepEqual(datesBefore([ends], "2030-01-31").sooner, ["anna"]);
  const row = (username: string, usedBytes: number | null, seconds = 5) => ({ username, usedBytes, trafficAt: new Date(now - seconds * 1000).toISOString() }) as never;
  const live = { ...emptySnapshot(), servers: [
    { serverId: "1", state: "online", users: [row("works", 10), row("half", null), row("off", 10, 900)] },
    { serverId: "2", state: "online", users: [row("works", 60), row("half", 10), row("off", 10)] },
  ] };
  assert.deepEqual(overLimit([works, half, off, nowhere], live, 50, now), { over: ["works"], unknown: ["half", "off"] });
  assert.deepEqual(overLimit([works], live, 61, now), { over: [], unknown: [] });
});

test("a group is chosen by the entry of its pool, and only the difference is sent", () => {
  const server = (id: string, extra = {}) => ({ id, name: id, enabled: true, role: "vpn", ...extra }) as Server;
  const servers = [server("alone"), server("back"), server("entry", { role: "proxy", backends: [{ serverId: "back", enabled: true, priority: 1 }] })];
  assert.deepEqual(groupServers(servers).map((row) => [row.server.id, row.follows.map((item) => item.id)]), [["alone", []], ["entry", ["back"]]]);
  // Chosen by itself before it joined the pool: it can still be taken out.
  assert.deepEqual(groupServers(servers, ["back"]).map((row) => [row.server.id, row.behind.map((item) => item.id)]), [["alone", []], ["back", ["entry"]], ["entry", []]]);
  assert.deepEqual(difference(["a", "b"], ["b", "c"]), { add: ["c"], remove: ["a"] });
  // The group changed meanwhile: what was ticked and cleared is put on the group of now, and who is gone is left out.
  const edits = new Map([["x", true], ["a", false], ["gone", true]]);
  assert.deepEqual([...chosenNow(["a", "b"], edits, ["a", "b", "x"])], ["b", "x"]);
  assert.deepEqual(difference(["b", "new"], chosenNow(["b", "new"], edits, ["b", "new", "x"])), { add: ["x"], remove: [] });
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

test("Desk asks again when Core refuses at once, and when it would refuse only later", async () => {
  const request = { action: "server.disable", values: {}, arguments: ["home"] };
  const plan = (withoutServerTotal = 0) => ({ plan: { access: { withoutServerTotal } } }) as Review;
  const asked = async (answer: (values: Record<string, string>) => Review, from: typeof request = request) => {
    const sent: string[] = [];
    const found = await askNoServer(from, async (one) => {
      sent.push(one.values["allow-no-server"] ?? "");
      return answer(one.values);
    });
    return [sent, found.plan?.access?.withoutServer] as const;
  };
  assert.deepEqual(await asked(() => plan()), [[""], undefined]);
  assert.deepEqual(await asked(() => plan(1)), [["", "true"], undefined]);
  assert.deepEqual(await asked((values) => {
    if (!values["allow-no-server"]) throw new Error("PERSON_WITHOUT_SERVER");
    return plan(1);
  }), [["", "true"], undefined]);
  // The refusal has more names than the plan, which stops at a hundred.
  const names = Array.from({ length: 150 }, (_, n) => `person-${n}`);
  const refuses = (values: Record<string, string>): Review => (values["allow-no-server"]
    ? { plan: { access: { withoutServer: names.slice(0, 100), withoutServerTotal: 150 } } as Plan } : { code: "PERSON_WITHOUT_SERVER", problems: names });
  assert.deepEqual(await asked(refuses), [["", "true"], names]);
  const wrong = { code: "PEOPLE_INVALID", problems: ["the list has no people"] };
  assert.deepEqual(await askNoServer({ ...request, action: "user.many.add" }, async () => wrong), wrong);
  // Without such a flag the plan is all there is.
  assert.deepEqual(await asked(() => plan(1), { ...request, action: "server.remove" }), [[""], undefined]);
  await assert.rejects(asked(() => { throw new Error("SERVER_NOT_FOUND"); }), /SERVER_NOT_FOUND/);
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
