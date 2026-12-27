import type { Group, Server, User } from "../api";
import type { ActionRequest, PlanAccess, ServerAccess, Snapshot } from "./api";
import { liveRows } from "./model.ts";
import { daysLeft } from "./usersModel.ts";

const cell = (value: string) => (/[",;\r\n]|^\s|\s$/.test(value) ? `"${value.replaceAll('"', '""')}"` : value);

/** Names as Core reads them from one value: with commas between them. */
export const nameList = (names: string[]) => names.map(cell).join(",");

/** Selected people as a list for Core. The first line names the column, so nobody is taken for it. */
export const peopleList = (names: string[]) => ["username", ...names.map(cell)].join("\n") + "\n";

export interface PastedPeople {
  /** The list for Core: a line with the columns and one line per person. */
  csv: string;
  count: number;
  names: string[];
  /** The line of the pasted text for each line of `csv`; 0 for a line that Desk added. */
  lines: number[];
}

/**
 * Reads a pasted list or a file by the rules of Core, and also cells copied from a spreadsheet. Core
 * numbers the lines of the list that it gets, so each person has one line there and Desk knows where
 * it came from. A list with broken quotes goes to Core as it is, and Core says what is wrong.
 */
export function readPeople(text: string): PastedPeople {
  const source = text.replace(/^\ufeff/, "").replaceAll("\r\n", "\n").replaceAll("\r", "\n");
  const first = source.trimStart().split("\n", 1)[0];
  const comma = first.includes(",") ? "," : first.includes(";") ? ";" : first.includes("\t") ? "\t" : ",";
  const records = readCells(source, comma);
  if (!records) return { csv: source, count: 1, names: [], lines: [] };
  const rows = records.filter((record) => record.cells.some(Boolean));
  const named = rows[0]?.cells.some((value) => value.toLowerCase() === "username");
  // Without column names Core reads one name in a line. It refuses more values, and that is what to say.
  if (rows.length && !named && rows[0].cells.length === 1) rows.unshift({ line: 0, cells: ["username"] });
  const column = Math.max(0, rows[0]?.cells.findIndex((value) => value.toLowerCase() === "username") ?? 0);
  const people = rows.slice(named || rows[0]?.line === 0 ? 1 : 0);
  return {
    csv: rows.map((row) => row.cells.map(cell).join(",") + "\n").join(""),
    count: people.length,
    names: people.map((row) => row.cells[column] ?? ""),
    lines: rows.map((row) => row.line),
  };
}

function readCells(text: string, comma: string): { line: number; cells: string[] }[] | null {
  const records: { line: number; cells: string[] }[] = [];
  let line = 1;
  for (let at = 0; at < text.length;) {
    const record = { line, cells: [] as string[] };
    for (;;) {
      while (text[at] === " " || (text[at] === "\t" && comma !== "\t")) at++;
      let value = "";
      if (text[at] === '"') {
        for (at++; ; at++) {
          if (at >= text.length) return null;
          if (text[at] === '"') {
            if (text[at + 1] !== '"') break;
            at++;
          } else if (text[at] === "\n") line++;
          value += text[at];
        }
        at++;
        if (at < text.length && text[at] !== comma && text[at] !== "\n") return null;
      } else {
        const start = at;
        while (at < text.length && text[at] !== comma && text[at] !== "\n") at++;
        value = text.slice(start, at);
        if (value.includes('"')) return null;
      }
      record.cells.push(value.replace(/\s+/g, " ").trim());
      if (text[at] !== comma) break;
      at++;
    }
    records.push(record);
    at++;
    line++;
  }
  return records;
}

/** Puts the line of the pasted text into a problem of Core; without a line of its own it has none. */
export function ownLine(problem: string, lines: number[] | null): string {
  if (lines && !lines.length) return problem;
  return problem.replace(/^line (\d+)(: )?/, (all, number: string, colon = "") => {
    const line = lines?.[Number(number) - 1];
    return line ? `line ${line}${colon}` : colon ? "" : all;
  });
}

/** What is wrong with the name of a group, by the rules of Core. */
export function groupNameProblem(name: string, groups: Group[], old = ""): "characters" | "long" | "exists" | null {
  const text = name.trim();
  if (/[,"\p{Cc}]/u.test(text)) return "characters";
  if ([...text].length > 64) return "long";
  const same = (item: string) => item.toLowerCase() === text.toLowerCase();
  return groups.some((group) => same(group.name) && !same(old)) ? "exists" : null;
}

/** Servers to choose for a group: a server behind an HA entry comes with its entry. */
export function groupServers(servers: Server[]): { server: Server; follows: Server[] }[] {
  const behind = new Set(servers.flatMap((server) => server.role === "proxy" ? (server.backends ?? []).map((link) => link.serverId) : []));
  return servers.filter((server) => !behind.has(server.id)).map((server) => ({
    server,
    follows: server.role === "proxy" ? servers.filter((item) => server.backends?.some((link) => link.serverId === item.id)) : [],
  }));
}

/** What to add and what to remove to get from one choice to another. */
export function difference(before: Iterable<string>, after: Iterable<string>) {
  const old = new Set(before);
  const now = new Set(after);
  return { add: [...now].filter((name) => !old.has(name)), remove: [...old].filter((name) => !now.has(name)) };
}

/** The values of a change of a group; empty lists are left out. */
export function groupValues(change: { add: string[]; remove: string[] }): Record<string, string> {
  return Object.fromEntries(Object.entries(change).filter(([, names]) => names.length).map(([key, names]) => [key, nameList(names)]));
}

/** Core asks only these for a yes when a person would be left without a server. */
export const asksAboutNoServer = (action: string) => /^group\.(create|servers|users|remove)$|^user\.(many\.)?add$|^server\.(disable|backend\.(at|de)tach)$/.test(action);
export const allowNoServer = (request: ActionRequest): ActionRequest => ({ ...request, values: { ...request.values, "allow-no-server": "true" } });

/** Core does not say who stops: nobody is removed when access is turned off. */
export function stopsFor(users: User[], servers: Server[]): ServerAccess[] {
  return servers.flatMap((server) => {
    const people = users.filter((user) => user.enabledNodes > 0 && user.nodeIds?.includes(server.id)).map((user) => user.username);
    return people.length ? [{ serverId: server.id, server: server.name, inUse: server.enabled, people, total: people.length }] : [];
  });
}

/** Whose access ends sooner with a common date, and who had no end date. */
export function datesBefore(users: User[], date: string) {
  const end = Date.parse(`${date}T00:00:00Z`);
  return {
    sooner: users.filter((user) => user.earliestExpiry && Date.parse(user.earliestExpiry) > end).map((user) => user.username),
    hadNone: users.filter((user) => !user.earliestExpiry).map((user) => user.username),
  };
}
export const endedAlready = (users: User[], now = Date.now()) => users.filter((user) => (daysLeft(user, now) ?? 0) < 0).map((user) => user.username);

/** People who used more than this limit on some server: the limit counts on each server alone. */
export function overLimit(users: User[], snapshot: Snapshot, bytes: number): string[] {
  return users.filter((user) => liveRows(snapshot, user.username).some((row) => row.usedBytes !== null && row.usedBytes >= bytes)).map((user) => user.username);
}

/** How many people of the list the plan changes, when Core says it. */
export function changedPeople(access: PlanAccess | undefined): { total: number; changed: number } | null {
  for (const note of access?.notes ?? []) {
    const match = /^(\d+) users? in the list, and (\d+) of them changes?$/.exec(note);
    if (match) return { total: Number(match[1]), changed: Number(match[2]) };
  }
  return null;
}
/** The release that every computer with this workspace needs after the change, when Core warns about it. */
export const releaseNote = (note: string) => /^From now on this workspace opens only in XrayKeeper (\S+) or later, also after the last group is removed\./.exec(note)?.[1];

export type ManyKind = "extend" | "limit" | "enable" | "disable" | "toGroup" | "fromGroup" | "remove";
export type LimitChoice = "own" | "default" | "none";

/** The selected people whom the change is about. Core refuses to take somebody out of a group who is not in it. */
export function affectedNames(kind: ManyKind, people: User[], group: string): string[] {
  const asked = group && (kind === "toGroup" || kind === "fromGroup");
  return people.filter((user) => !asked || !!user.groups?.includes(group) === (kind === "fromGroup")).map((user) => user.username);
}

export function manyRequest(kind: ManyKind, names: string[], choice: { date?: string; limit?: LimitChoice; gb?: string; group?: string }, now = Date.now()): ActionRequest | null {
  if (!names.length) return null;
  const many = (action: string, values: Record<string, string> = {}): ActionRequest => ({ action: `user.many.${action}`, values: { people: peopleList(names), ...values }, arguments: [] });
  switch (kind) {
    case "extend":
      if (!choice.date) return many("expiry-clear");
      return Date.parse(`${choice.date}T00:00:00Z`) > now ? many("expiry-set", { date: choice.date }) : null;
    case "limit": {
      if (choice.limit === "none") return many("quota-set", { enabled: "false" });
      const bytes = choice.limit === "default" ? 0 : gigabytes(choice.gb);
      return bytes === null ? null : many("quota-set", { "monthly-bytes": String(bytes), enabled: "true" });
    }
    case "enable": return many("enable");
    case "disable": return many("disable");
    case "remove": return many("rm");
    default:
      return choice.group ? { action: "group.users", values: groupValues(kind === "toGroup" ? { add: names, remove: [] } : { add: [], remove: names }), arguments: [choice.group] } : null;
  }
}
export function gigabytes(value = ""): number | null {
  return /^[1-9]\d{0,6}$/.test(value.trim()) ? Number(value) * 1024 ** 3 : null;
}

/** The largest list that fits into one message to the worker. */
export const MAX_LIST = 600_000;
