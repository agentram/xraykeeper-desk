import type { Group, Server, User } from "../api";
import type { ActionRequest, Plan, PlanAccess, ServerAccess, Snapshot } from "./api";
import { isRecent, liveRows } from "./model.ts";
import { endOfDay } from "./usersModel.ts";

const cell = (value: string) => (/[",;\r\n]|^\s|\s$/.test(value) ? `"${value.replaceAll('"', '""')}"` : value);

/** Names as Core reads them from one value: with commas between them. */
export const nameList = (names: string[]) => names.map(cell).join(",");

/** Selected people as a list for Core. The first line names the column, so nobody is taken for it. */
export const peopleList = (names: string[]) => ["username", ...names.map(cell)].join("\n") + "\n";

export interface PastedPeople {
  /** The list for Core: a line with the columns and one line per person. */
  csv: string;
  /** False for a list with broken quotes: Desk does not know how many people it has. */
  readable: boolean;
  count: number;
  names: string[];
  /** The line of the pasted text for each line of `csv`; 0 for a line that Desk added. */
  lines: number[];
  /** How many people have a value of their own in these columns. */
  own: { expiry: number; "quota-bytes": number; group: number };
}

// What Core takes for a space: a list copied from a page or a spreadsheet can have more than one kind.
const SPACE = "[\\t\\n\\v\\f\\r \\u0085\\u00a0\\u1680\\u2000-\\u200a\\u2028\\u2029\\u202f\\u205f\\u3000]";
const spaces = new RegExp(`${SPACE}+`, "g");
const leading = new RegExp(`^${SPACE}`);
/** Without spaces around it, and in one line. */
const tidy = (value: string) => value.replace(spaces, " ").replace(/^ | $/g, "");

/**
 * Reads a pasted list or a file by the rules of Core, and also cells copied from a spreadsheet. Core
 * numbers the lines of the list that it gets, so each person has one line there and Desk knows where
 * it came from. A list with broken quotes goes to Core as it is, and Core says what is wrong.
 */
export function readPeople(text: string): PastedPeople {
  const source = text.replace(/^\ufeff/, "").replaceAll("\r\n", "\n").replaceAll("\r", "\n");
  const first = source.split("\n").find(tidy) ?? "";
  const comma = first.includes(",") ? "," : first.includes(";") ? ";" : first.includes("\t") ? "\t" : ",";
  const records = readCells(source, comma);
  if (!records) return { csv: source, readable: false, count: 0, names: [], lines: [], own: { expiry: 0, "quota-bytes": 0, group: 0 } };
  const rows = records.filter((record) => record.cells.some(Boolean));
  const named = rows[0]?.cells.some((value) => value.toLowerCase() === "username");
  // Without column names Core reads one name in a line. It refuses more values, and that is what to say.
  if (rows.length && !named && rows[0].cells.length === 1) rows.unshift({ line: 0, cells: ["username"] });
  const column = Math.max(0, rows[0]?.cells.findIndex((value) => value.toLowerCase() === "username") ?? 0);
  const people = rows.slice(named || rows[0]?.line === 0 ? 1 : 0);
  const heads = named ? rows[0].cells.map((value) => value.toLowerCase().replaceAll("_", "-")) : [];
  const own = (name: string) => heads.includes(name) ? people.filter((row) => row.cells[heads.indexOf(name)]).length : 0;
  return {
    readable: true,
    own: { expiry: own("expiry"), "quota-bytes": own("quota-bytes"), group: own("group") },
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
      while (at < text.length && text[at] !== "\n" && text[at] !== comma && leading.test(text[at])) at++;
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
      record.cells.push(tidy(value));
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

/**
 * Servers to choose for a group: a server behind an HA entry comes with its entry. One that the group has
 * by itself stays in the list, so it can be taken out.
 */
export function groupServers(servers: Server[], own: string[] = []): { server: Server; follows: Server[]; behind: Server[] }[] {
  const entries = (server: Server) => servers.filter((entry) => entry.role === "proxy" && entry.backends?.some((link) => link.serverId === server.id));
  return servers.filter((server) => !entries(server).length || own.includes(server.name)).map((server) => ({
    server,
    behind: entries(server),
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

/**
 * Asks for a plan. When somebody would be left without a server, Core either refuses or gives a plan that it
 * refuses later. Both ways Desk asks again with a yes, shows who it is and lets the person decide.
 */
export async function askNoServer<T>(request: ActionRequest, ask: (request: ActionRequest) => Promise<T>, planOf: (answer: T) => Plan | undefined): Promise<T> {
  const asks = asksAboutNoServer(request.action) && request.values["allow-no-server"] !== "true";
  try {
    const answer = await ask(request);
    if (!asks || !planOf(answer)?.access?.withoutServerTotal) return answer;
  } catch (failure) {
    if (!asks || !(failure instanceof Error && failure.message.includes("PERSON_WITHOUT_SERVER"))) throw failure;
  }
  return ask(allowNoServer(request));
}

/** Whether a plan changes who can use which server. */
export const movesPeople = (access: PlanAccess | undefined) => !!(access?.gains?.length || access?.losses?.length || access?.withoutServerTotal);

const names = (users: User[]) => users.map((user) => user.username);
const noServer = (user: User) => !!user.withoutServer || !user.enabledNodes;

/** Whose access is turned off now, at least on one server. */
export const switchedOff = (users: User[]) => names(users.filter((user) => user.disabledNodes > 0));
/** Core turns access on again with an end date that has not passed, and with none. */
export const turnsOn = (date: string, now = Date.now()) => date === "" || endOfDay(date) > now;

/** What turning access off changes. Core does not say who stops: nobody is removed. */
export function disableEffects(users: User[], servers: Server[]) {
  const has = users.filter((user) => !noServer(user));
  const stops = has.filter((user) => user.eligibleNodes > 0);
  const off = has.filter((user) => user.disabledNodes >= user.enabledNodes);
  return {
    servers: servers.flatMap((server): ServerAccess[] => {
      const people = names(stops.filter((user) => user.nodeIds?.includes(server.id)));
      return people.length ? [{ serverId: server.id, server: server.name, inUse: server.enabled, people, total: people.length }] : [];
    }),
    off: names(off),
    /** The limit or the end date stops them now. */
    stopped: names(has.filter((user) => !stops.includes(user) && !off.includes(user))),
    noServer: names(users.filter(noServer)),
  };
}

/** What turning access on changes: a limit, an end date or no server can still be in the way. */
export function enableEffects(users: User[]) {
  const has = users.filter((user) => !noServer(user));
  return {
    works: names(has.filter((user) => user.disabledNodes > 0 && user.blockedNodes < user.enabledNodes && user.expiredNodes < user.enabledNodes)),
    already: names(has.filter((user) => !user.disabledNodes && !user.blockedNodes && !user.expiredNodes)),
    blocked: names(has.filter((user) => user.blockedNodes > 0)),
    ended: names(has.filter((user) => user.expiredNodes > 0)),
    noServer: names(users.filter(noServer)),
  };
}

/** Whose access ends sooner with a common date, who had no end date, and who has several. */
export function datesBefore(users: User[], date: string) {
  const end = endOfDay(date);
  return {
    sooner: names(users.filter((user) => user.earliestExpiry && Date.parse(user.earliestExpiry) > end)),
    hadNone: names(users.filter((user) => !user.earliestExpiry)),
    // Core tells the earliest date alone, and that something differs.
    differ: names(users.filter((user) => user.policyDiff)),
  };
}

/** People who used more than this limit on some server, and those whose usage is not known everywhere. */
export function overLimit(users: User[], snapshot: Snapshot, bytes: number, now = Date.now()) {
  const over = (user: User) => liveRows(snapshot, user.username).some((row) => row.usedBytes !== null && row.usedBytes >= bytes);
  const known = (user: User) => liveRows(snapshot, user.username).filter((row) => row.usedBytes !== null && isRecent(row.trafficAt, now)).length;
  return {
    over: names(users.filter(over)),
    unknown: names(users.filter((user) => !over(user) && known(user) < user.enabledNodes)),
  };
}

/** How many people of the list the plan changes, when Core says it. */
export function changedPeople(access: PlanAccess | undefined): { total: number; changed: number } | null {
  for (const note of access?.notes ?? []) {
    const match = /^(\d+) users? in the list, and (\d+) of them changes?$/.exec(note);
    if (match) return { total: Number(match[1]), changed: Number(match[2]) };
  }
  return null;
}
/**
 * The release that every computer with this workspace needs after the change, when Core warns about it. The
 * whole note has to be known: Desk shows a longer one in the words of Core.
 */
export const releaseNote = (note: string) => /^From now on this workspace opens only in XrayKeeper (\S+) or later, also after the last group is removed\. The command line and XrayKeeper Desk before \S+ refuse it, so update them on every computer that uses it\.$/.exec(note)?.[1];

export type ManyKind = "extend" | "limit" | "enable" | "disable" | "toGroup" | "fromGroup" | "remove";
export type LimitChoice = "own" | "default" | "none";

/** The selected people whom the change is about. Core refuses to take somebody out of a group who is not in it. */
export function affectedNames(kind: ManyKind, people: User[], group: string): string[] {
  const asked = group && (kind === "toGroup" || kind === "fromGroup");
  return people.filter((user) => !asked || !!user.groups?.includes(group) === (kind === "fromGroup")).map((user) => user.username);
}

export function manyRequest(kind: ManyKind, names: string[], choice: { date?: string | null; limit?: LimitChoice; gb?: string | null; group?: string }, now = Date.now()): ActionRequest | null {
  if (!names.length) return null;
  const many = (action: string, values: Record<string, string> = {}): ActionRequest => ({ action: `user.many.${action}`, values: { people: peopleList(names), ...values }, arguments: [] });
  switch (kind) {
    case "extend":
      // Without an end date only when somebody chose it.
      if (choice.date === "") return many("expiry-clear");
      return choice.date && endOfDay(choice.date) > now ? many("expiry-set", { date: choice.date }) : null;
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
export function gigabytes(value: string | null = ""): number | null {
  return value !== null && /^[1-9]\d{0,6}$/.test(value.trim()) ? Number(value) * 1024 ** 3 : null;
}

/** The largest list that fits into one message to the worker. */
export const MAX_LIST = 600_000;

/**
 * The text of a file. A spreadsheet can write UTF-16 or an old encoding; a wrong guess would add people with
 * broken names, so the answer is null when it is not certain.
 */
export function decodeList(bytes: Uint8Array): string | null {
  const read = (encoding: string) => {
    try {
      const text = new TextDecoder(encoding, { fatal: true }).decode(bytes);
      return text.includes("\0") ? null : text;
    } catch {
      return null;
    }
  };
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return read("utf-16le");
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return read("utf-16be");
  // Without a mark at the start, the first letter of a name or a column still shows it.
  if (bytes.length > 1 && bytes[1] === 0 && bytes[0] !== 0) return read("utf-16le");
  if (bytes.length > 1 && bytes[0] === 0 && bytes[1] !== 0) return read("utf-16be");
  return read("utf-8");
}
