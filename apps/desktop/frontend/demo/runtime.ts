import catalogData from "./catalog.json";
import qr from "./qr.png";
import type { Group, ProfileOption, ProfileReason, Server, User } from "../src/api";
import { ENCRYPTED_XHTTP as XHTTP, HYSTERIA2, PLAIN_XHTTP, REALITY, TLS, XHTTP_REALITY, XHTTP_TLS, profilesAfter } from "../src/desk/profileModel";
import type { CoreProfile, MethodAction } from "../src/desk/profileModel";
import { readPeople } from "../src/desk/peopleModel";
import { endOfDay } from "../src/desk/usersModel";
import type { LogLine } from "../src/desk/logsModel";
import type { MonitorRow } from "../src/desk/problemsModel";
import type { AccessNote, Action, ActionRequest, CopyResult, CopyStatus, Job, Plan, ProgressEvent, Result, Review, Route, ServerAccess, ServerLive, UserLive } from "../src/desk/api";

// Stands in for the worker in the browser demo. It answers the calls Desk makes with
// made-up servers and users, keeps the changes in memory and forgets them on reload.

declare const __DESK_VERSION__: string;
declare const __CORE_VERSION__: string;

const catalog = catalogData as Action[];
const NEW_XRAY = "26.12.22";
const GB = 1024 ** 3;
const HOUR = 60 * 60 * 1000;
const DAY = 86_400_000;
/** Every profile of Core; the page has its own texts for them. */
const profiles = (enabled: string[], ports = ""): CoreProfile[] => {
  const own = Object.fromEntries(ports.split(",").map((item) => item.split("=")));
  const main = Number(own.main) || 443;
  const row = (name: string, label: string, port: number, network = "tcp", certificate = false) =>
    ({ name, label, port: Number(own[name]) || port, network, certificate, description: label, apps: "" });
  return [
    row(REALITY, "REALITY", main), row(TLS, "TLS", main, "tcp", true), row(XHTTP, "Encrypted XHTTP", 13180), row(PLAIN_XHTTP, "Plain XHTTP", 13179),
    row(XHTTP_REALITY, "XHTTP + REALITY", enabled.includes(TLS) ? 8443 : main), row(XHTTP_TLS, "XHTTP + TLS", main),
    row(HYSTERIA2, "Hysteria2", 443, "udp", true),
  ];
};
// The test code opens a page of the project site that says what a real one does.
const LINK = "https://agentram.github.io/xraykeeper/demo/code/";
const iso = (ms: number) => new Date(ms).toISOString();

// Settings that this demo saved per server, and the contact for people with a subscription.
const saved: Record<string, Record<string, string>> = { frankfurt: { TELEGRAM_BOT_TOKEN: "set", TELEGRAM_OWNER_USER_ID: "100200300" } };
const waiting: Record<string, string[]> = {};
let info = { support_url: "https://t.me/example", profile_page_url: "", announce: "Sunday 03:00 UTC: short maintenance" };

interface Person {
  username: string;
  used: number;
  quota: number;
  expiry?: number;
  disabled?: boolean;
  /** Networks of the last 24 hours. */
  networks?: number;
  /** The server this person is connected to now. */
  online?: string;
}

// A real server asks which country its address is in. Here the name has to do.
const countries: Record<string, string> = {
  london: "GB", madrid: "ES", milan: "IT", oslo: "NO", stockholm: "SE", tokyo: "JP", vienna: "AT", warsaw: "PL", zurich: "CH",
};
const countryOf = (name = "") => countries[name.toLowerCase().split(/[^a-z]/)[0]] ?? "SE";
/** Servers whose Hysteria2 runs behind a password now. */
const obfuscating = new Set<string>();
/** What waits for the next deploy besides the methods. */
const waitsFor = (server: Server, keys: boolean): Server["waitsFor"] => {
  const running = new Map(server.deployed?.profiles.map((row) => [row.name, row.port]));
  return [
    ...(profiles(server.profiles, server.profilePorts).some((row) => running.has(row.name) && running.get(row.name) !== row.port) ? ["ports" as const] : []),
    ...(keys ? ["keys" as const] : []),
    ...(!!server.obfuscated !== obfuscating.has(server.id) ? ["obfuscation" as const] : []),
  ];
};
/** Saves a change of the ports, keys or obfuscation; without a difference to the running server nothing waits. */
const wait = (server: Server, next: Partial<Server>, keys = !!server.waitsFor?.includes("keys")) => {
  servers = servers.map((row) => {
    if (row !== server) return row;
    const changed = { ...row, ...next };
    const waits = waitsFor(changed, keys);
    return { ...changed, waitsFor: waits, deploy: waits?.length || String(row.profiles) !== String(row.deployed?.profiles.map((item) => item.name)) ? "pending" : "current" };
  });
};
const deployed = (enabled: string[], ports = "") => ({
  known: true, primaryProfile: enabled[0],
  profiles: profiles(enabled, ports).filter((row) => enabled.includes(row.name)).map(({ name, port, network }) => ({ name, port, network })),
});
/** The rules of Core, as far as the servers of this demo need them. */
function options(server: Server): ProfileOption[] {
  const on = (name: string) => server.profiles.includes(name);
  const inPool = servers.some((entry) => entry.backends?.some((link) => link.serverId === server.id));
  const reason = (code: string, params?: Record<string, string>, blocks = true): ProfileReason => ({ code, params, blocks, text: code });
  const when = (yes: boolean, ...found: ProfileReason[]) => (yes ? found : []);
  return profiles(server.profiles).map(({ name, certificate }) => {
    const turnOn = on(name) ? [] : [
      ...when(server.role === "proxy" && [XHTTP, HYSTERIA2].includes(name), reason("ROLE_UNSUPPORTED")),
      ...when(name === HYSTERIA2 && server.xrayVersion !== NEW_XRAY, reason("XRAY_TOO_OLD", { needs: NEW_XRAY, has: server.xrayVersion })),
      ...when(name === XHTTP_TLS && !on(TLS), reason("PROFILE_REQUIRED", { profile: TLS })),
      ...when(certificate && !on(TLS) && !on(HYSTERIA2), reason("CERTIFICATE_NEEDED", undefined, false)),
    ];
    const other = name === TLS ? REALITY : TLS;
    const taken = !on(name) && [REALITY, TLS].includes(name) && on(other);
    const lost = (profile: string) => [
      ...when(inPool && profile === REALITY, reason("ENTRY_NEEDS_PROFILE", { profile: REALITY, state: "attached" })),
      ...when(!!server.delivery && profile === TLS, reason("DELIVERY_NEEDS_PROFILE", { profile: TLS }, false)),
    ];
    return {
      name,
      needsRelease: [XHTTP_REALITY, XHTTP_TLS, HYSTERIA2].includes(name) ? "2.3.0" : undefined,
      enable: [...when(taken, reason("PORT_CONFLICT", { port: "443/tcp", profile: other })), ...turnOn],
      makeDefault: [...turnOn, ...(taken ? lost(other) : [])],
      disable: !on(name) ? [] : [
        ...when(name === server.primaryProfile, reason("DEFAULT_PROFILE")),
        ...when(name === TLS && on(XHTTP_TLS), reason("PROFILE_IN_USE", { profile: XHTTP_TLS })),
        ...lost(name),
      ],
    };
  });
}
const vpn = (id: string, name: string, country: string, profiles: string[], extra: Partial<Server> = {}): Server => ({
  id, name, country, role: "vpn", enabled: true, primaryProfile: profiles[0], profiles, xrayVersion: "26.12.22",
  runtime: "not_checked", hasDomain: true, delivery: false, subscription: "published", deploy: "current", deployed: deployed(profiles), ...extra,
});

let servers: Server[] = [
  vpn("helsinki", "helsinki", "FI", [TLS, HYSTERIA2], { delivery: true, xrayVersion: NEW_XRAY }),
  vpn("paris", "paris-entry", "FR", [REALITY], {
    role: "proxy",
    backends: [
      { serverId: "frankfurt", enabled: true, priority: 1 },
      { serverId: "amsterdam", enabled: true, priority: 2 },
    ],
  }),
  vpn("frankfurt", "frankfurt", "DE", [REALITY, XHTTP]),
  vpn("amsterdam", "amsterdam", "NL", [REALITY, XHTTP]),
];
let people: Person[] = [
  { username: "alex", used: 42, quota: 300, online: "helsinki" },
  { username: "daniel", used: 18, quota: 100, expiry: Date.now() + 4.5 * DAY },
  { username: "emma", used: 71, quota: 300, online: "paris" },
  { username: "lucas", used: 9, quota: 100 },
  { username: "mia", used: 93, quota: 100, networks: 14 },
  { username: "noah", used: 26, quota: 300, online: "helsinki" },
  { username: "olivia", used: 55, quota: 300, online: "helsinki" },
  { username: "sofia", used: 12, quota: 100, online: "paris" },
];
// ?people=1000 fills the list up with made-up names, to see that it stays quick.
const wanted = Math.min(5000, Number(new URLSearchParams(location.search).get("people")) || 0);
for (let n = people.length + 1; n <= wanted; n++)
  people.push({ username: `person-${String(n).padStart(4, "0")}`, used: n % 90, quota: n % 3 ? 300 : 100, disabled: n % 40 === 0, online: n % 5 ? undefined : "helsinki" });
let checking = true;

/** How the traffic of a person splits between the servers; the entry only passes it on. */
const share = (server: Server, person: Person) => {
  if (server.role === "proxy") return 0;
  const near = person.username === "mia" ? 0.99 : 0.62;
  return { helsinki: near, frankfurt: (1 - near) * 0.6, amsterdam: (1 - near) * 0.4 }[server.id] ?? 0;
};
/** Groups of this demo: the names of their servers and people. A server of a pool has the people of its entry. */
interface Circle { name: string; servers: string[]; people: string[] }
let circles: Circle[] = [];
const entryOf = (server: Server, list: Server[]) => list.find((entry) => entry.backends?.some((link) => link.serverId === server.id)) ?? server;
const serversOf = (username: string, all = circles, list = servers) => {
  const own = all.filter((circle) => circle.people.includes(username));
  return own.length ? list.filter((server) => own.some((circle) => circle.servers.includes(entryOf(server, list).name))) : list;
};
const groups = (): Group[] => circles.map((circle) => ({
  name: circle.name, peopleTotal: circle.people.length,
  servers: servers.filter((server) => circle.servers.includes(entryOf(server, servers).name))
    .map((server) => ({ serverId: server.id, name: server.name, inUse: server.enabled, follows: entryOf(server, servers) !== server })),
}));
const active = (person: Person) => !person.disabled && !(person.expiry && person.expiry <= Date.now());

function user(person: Person): User {
  const own = serversOf(person.username);
  const on = active(person) ? own.length : 0;
  const member = circles.filter((circle) => circle.people.includes(person.username)).map((circle) => circle.name);
  return {
    username: person.username,
    ...(member.length && { groups: member }),
    ...(!own.length && { withoutServer: true }),
    nodeIds: own.map((server) => server.id),
    configuredNodes: own.length,
    enabledNodes: own.length,
    eligibleNodes: on,
    disabledNodes: person.disabled ? own.length : 0,
    expiredNodes: !person.disabled && !on ? own.length : 0,
    blockedNodes: 0,
    earliestExpiry: person.expiry ? iso(person.expiry) : undefined,
    quotaMinBytes: person.quota * GB,
    quotaMaxBytes: person.quota * GB,
    defaultQuotaNodes: 0,
    unmeteredNodes: 0,
    policyDiff: false,
    identityConflict: false,
  };
}

function userLive(server: Server, person: Person, at: string): UserLive {
  const used = Math.round(person.used * GB * share(server, person));
  const routes = active(person) ? server.profiles.length : 0;
  return {
    serverId: server.id, username: person.username, connected: active(person) && person.online === server.id,
    presenceAt: at, trafficAt: at, accessAt: at, nextCheckAt: iso(Date.now() + 9 * 60_000),
    usedBytes: used, quotaBytes: person.quota * GB, remainingBytes: Math.max(0, person.quota * GB - used),
    quotaEnabled: true, blockedByQuota: false, runtimeApplied: true,
    routesTotal: routes, routesPassed: routes, routesFailed: 0, sourceNetworks: person.networks ?? 2,
  };
}

function live(server: Server): ServerLive {
  const at = iso(Date.now() - 1500);
  const online = people.filter((person) => active(person) && person.online === server.id).length;
  const today = { helsinki: 9.4, paris: 6.6, frankfurt: 4.1, amsterdam: 2.5 }[server.id] ?? 0;
  return {
    serverId: server.id, state: "online", checkedAt: at, agentVersion: __CORE_VERSION__,
    ...(server.role === "proxy" && {
      ha: {
        supported: true, state: "online", checkedAt: at,
        backends: (server.backends ?? []).filter((row) => row.enabled).map((row) => ({ serverId: row.serverId, available: true })),
      },
    }),
    users: people.filter((person) => serversOf(person.username).includes(server)).map((person) => userLive(server, person, at)),
    profileUsage: {
      date: at.slice(0, 10),
      connectionsAvailable: true,
      profiles: server.profiles.map((profile, index) => {
        const bytes = Math.round(today * GB * (index ? 0.28 : 1));
        return {
          profile, inboundTag: profile,
          uplinkBytes: Math.round(bytes * 0.08), downlinkBytes: Math.round(bytes * 0.92),
          totalUplinkBytes: bytes * 2, totalDownlinkBytes: bytes * 24,
          acceptedConnections: Math.round((bytes / GB) * 410), blockedConnections: index || !bytes ? 0 : 3,
          activeUsers: index ? 0 : online,
        };
      }),
    },
  };
}

function snapshot() {
  const rows = checking ? servers.map(live) : [];
  const total = rows.flatMap((row) => row.users).reduce((sum, row) => sum + row.routesTotal, 0);
  return { enabled: checking, running: true, servers: rows, routes: [], checked: total, total, active: 0 };
}

function routes(serverId: string, username: string): Route[] {
  return servers
    .filter((server) => !serverId || server.id === serverId)
    .flatMap((server, row) => server.profiles.map((profile, index) => {
      const target = { serverId: server.id, username: username || people[0]?.username || "", profile };
      return {
        target, state: "passed", nextAt: iso(Date.now() + 9 * 60_000),
        sample: {
          id: row * 10 + index + 1, jobId: "demo", target, source: "desk", engineVersion: "26.12.22", revision: "demo",
          outcome: "passed", statusCode: 204, durationMs: 182 + row * 31 + index * 24, ttfbMs: 96 + row * 18 + index * 9,
          bytes: 0, measuredAt: iso(Date.now() - 42_000 - row * 7000), sessionId: "demo", fresh: true,
          freshForSeconds: 900, unverified: [],
        },
      };
    }));
}

// Operations: a plan, then a job that walks through its servers.

interface Running {
  plan: Plan;
  request: ActionRequest;
  startedAt: number;
  finished?: boolean;
  cancelledAt?: number;
}
const plans = new Map<string, { plan: Plan; request: ActionRequest }>();
const running = new Map<string, Running>();
const results = new Map<string, Result>();
let counter = 0;

const past = (action: string, hoursAgo: number, seconds: number, names: string[]): Job => {
  const at = Date.now() - hoursAgo * 3_600_000;
  const id = `demo-${++counter}`;
  return {
    id, planId: id, action, title: title(action), state: "succeeded", startedAt: iso(at), finishedAt: iso(at + seconds * 1000),
    steps: servers.filter((server) => names.includes(server.name)).map(({ id: key, name }) => ({ target: { id: key, name }, state: "succeeded" })),
  };
};
const title = (action: string) => catalog.find((item) => item.id === action)?.title ?? action;
const everywhere = servers.map((server) => server.name);
const history: Job[] = [
  past("deploy", 3, 74, ["frankfurt"]),
  past("server.backup", 3.2, 9, ["frankfurt"]),
  past("user.quota-set", 20, 21, everywhere),
  past("user.subscription.create", 27, 24, everywhere),
  past("doctor", 28, 6, ["helsinki"]),
  past("server.ha-apply", 51, 88, ["frankfurt", "amsterdam", "paris-entry"]),
];

const byName = (name?: string) => servers.find((server) => server.name === name || server.id === name);

function targets(request: ActionRequest): Plan["targets"] {
  const name = request.values.server || request.arguments[0] || request.values.proxy;
  const server = byName(name);
  const pick = (rows: Server[]) => rows.map(({ id, name: label }) => ({ id, name: label }));
  if (server && ["server.ha-apply", "deploy"].includes(request.action) && server.role === "proxy")
    return pick([...servers.filter((row) => server.backends?.some((link) => link.serverId === row.id)), server]);
  if (server) return pick([server]);
  if (/^(group|user\.many)\./.test(request.action)) return [...pick(servers), { id: "workspace", name: "Refresh subscriptions" }];
  if (request.action.startsWith("user.") || request.action.startsWith("subscription.")) return pick(servers);
  return [{ id: "workspace", name: request.values.name || request.values.host || "workspace" }];
}

/** The groups after a change, or undefined when the change is not about them. */
function circlesAfter({ action, values, arguments: [name, next] }: ActionRequest): Circle[] | undefined {
  const names = (value = "") => (value ? readPeople(value.replaceAll(",", "\n")).names : []);
  const old = circles.find((circle) => circle.name === name);
  const edit = (list: string[]) => [...new Set([...list, ...names(values.add)])].filter((item) => !names(values.remove).includes(item));
  const put = (circle: Circle) => circles.map((item) => (item === old ? circle : item));
  if (action === "group.create") {
    if (old) throw new Error("GROUP_EXISTS");
    return [...circles, { name: name.trim(), servers: names(values.servers), people: names(values.users) }];
  }
  if (action.startsWith("group.") && !old) throw new Error("GROUP_NOT_FOUND");
  switch (action) {
    case "group.remove": return circles.filter((circle) => circle !== old);
    case "group.rename": return put({ ...old!, name: next });
    case "group.servers": return put({ ...old!, servers: edit(old!.servers) });
    case "group.users": return put({ ...old!, people: edit(old!.people) });
  }
}

/** The servers after one of them joins a pool or leaves it. */
function linked({ action, values }: ActionRequest): Server[] {
  const backend = byName(values.backend);
  if (!backend || !/^server\.backend\.(at|de)tach$/.test(action)) return servers;
  return servers.map((row) => {
    if (row !== byName(values.proxy)) return row;
    const others = (row.backends ?? []).filter((link) => link.serverId !== backend.id);
    return { ...row, backends: action.endsWith("detach") ? others : [...others, { serverId: backend.id, enabled: true, priority: others.length + 1 }] };
  });
}

/** Who gets and who loses which server, in the shape of Core. */
function accessOf(request: ActionRequest): Plan["access"] {
  const { action, values } = request;
  const listed = action.startsWith("user.many.") ? readPeople(values.people ?? "").names : [];
  const after = circlesAfter(request);
  const joins = values.group?.replaceAll('"', "");
  const later = after ?? (joins ? circles.map((circle) => (circle.name === joins ? { ...circle, people: [...circle.people, ...listed] } : circle)) : circles);
  const added = action === "user.many.add" ? listed : [];
  const gains: ServerAccess[] = [];
  const losses: ServerAccess[] = [];
  const everybody = [...people.map((person) => person.username), ...added];
  const was = new Map(everybody.map((name) => [name, added.includes(name) ? [] : serversOf(name).map((server) => server.id)]));
  const will = new Map(everybody.map((name) => [name, action === "user.many.rm" && listed.includes(name) ? [] : serversOf(name, later, linked(request)).map((server) => server.id)]));
  for (const server of servers) {
    const row = (who: string[]) => ({ serverId: server.id, server: server.name, inUse: server.enabled, people: who.slice(0, 100), total: who.length });
    const switched = (off: boolean) => people.filter((person) => listed.includes(person.username) && !!person.disabled !== off && was.get(person.username)!.includes(server.id)).map((person) => person.username);
    const lost = action === "user.many.disable" ? switched(true) : everybody.filter((name) => was.get(name)!.includes(server.id) && !will.get(name)!.includes(server.id));
    const got = /^user\.many\.(enable|expiry-)/.test(action) ? switched(false) : everybody.filter((name) => !was.get(name)!.includes(server.id) && will.get(name)!.includes(server.id));
    if (lost.length) losses.push(row(lost));
    if (got.length) gains.push(row(got));
  }
  const without = action === "user.many.rm" ? [] : everybody.filter((name) => was.get(name)!.length + added.length > 0 && !will.get(name)!.length);
  const noteDetails: AccessNote[] = [];
  if (action === "group.create" && !circles.length) noteDetails.push({
    code: "WORKSPACE_RELEASE", release: "2.4.0",
    text: "From now on this workspace opens only in XrayKeeper 2.4.0 or later, also after the last group is removed. The command line and XrayKeeper Desk before 2.4.0 refuse it, so update them on every computer that uses it.",
  });
  if (listed.length && !added.length && action !== "user.many.rm") noteDetails.push({
    code: "PEOPLE_COUNT", total: listed.length, changed: listed.length,
    text: `${listed.length} user${listed.length === 1 ? "" : "s"} in the list, and ${listed.length} of them change`,
  });
  const again = people.filter((person) => person.disabled && listed.includes(person.username)).map((person) => person.username);
  if (action.startsWith("user.many.expiry-") && again.length) noteDetails.push({
    code: "ACCESS_TURNED_ON", people: again.slice(0, 100), peopleTotal: again.length,
    text: `disabled now, and the new end date turns the access on again: ${again.join(", ")}`,
  });
  if (without.length && values["allow-no-server"] !== "true") throw new Refused("PERSON_WITHOUT_SERVER", without);
  return gains.length + losses.length + noteDetails.length + without.length
    ? { gains, losses, notes: noteDetails.map((note) => note.text), noteDetails, withoutServer: without.slice(0, 100), withoutServerTotal: without.length } : undefined;
}

/** A refusal with a list, as Core gives it. */
class Refused extends Error {
  constructor(code: string, readonly problems: string[]) {
    super(code);
  }
}

function review(request: ActionRequest): Review {
  try {
    const problems = request.action === "user.many.add" ? listProblems(request) : [];
    return problems.length ? { code: "PEOPLE_INVALID", problems } : { plan: makePlan(request) };
  } catch (failure) {
    if (failure instanceof Refused) return { code: failure.message, problems: failure.problems };
    throw failure;
  }
}

/** What Core says about a list, for the mistakes that people make most often. */
function listProblems(request: ActionRequest): string[] {
  const [head, ...rows] = (request.values.people ?? "").trimEnd().split("\n").map((line) => line.split(","));
  return rows.flatMap((row, index) => {
    const value = (column: string) => row[head.indexOf(column)] ?? "";
    const name = value("username");
    const say = (text: string) => [`line ${index + 2}: ${text}`];
    if (!name) return say("the username is missing");
    if (people.some((person) => person.username === name)) return say(`user ${name} already exists on ${servers[0].name}`);
    if (rows.slice(0, index).some((other) => other[head.indexOf("username")] === name)) return say(`user ${name} is in the list twice`);
    if (value("expiry") && !/^\d{4}-\d\d-\d\d$/.test(value("expiry"))) return say(`user ${name}: "${value("expiry")}" is not a date like 2030-12-31`);
    return [];
  });
}

/** Who gets a change of the links by the subscription, and who needs a new link: in this demo one person has only a link. */
function linksOf({ arguments: [name] }: ActionRequest): Plan["access"] {
  const server = byName(name);
  const names = people.filter((person) => !person.disabled && server && serversOf(person.username).some((row) => row.id === entryOf(server, servers).id)).map((person) => person.username);
  const note = (code: string, list: string[]) => (list.length ? [{ code, text: "", people: list.slice(0, 100), peopleTotal: list.length }] : []);
  return { noteDetails: [...note("LINKS_UPDATE", names.filter((person) => person !== "lucas")), ...note("LINKS_END", names.filter((person) => person === "lucas"))] };
}

function makePlan(request: ActionRequest): Plan {
  const action = catalog.find((item) => item.id === request.action);
  if (!action) throw new Error("ACTION_UNAVAILABLE");
  if (["user.add", "user.subscription.create"].includes(request.action)) {
    const name = request.values.username?.trim();
    if (!name) throw new Error("INVALID_REQUEST");
    if (people.some((person) => person.username === name)) throw new Error("USER_ALREADY_EXISTS");
  }
  const { address, format, "present-address": present, "new-address": fresh } = request.values;
  if (request.action === "user.new-link" && !address) throw new Error("ADDRESS_CHOICE_REQUIRED");
  // One subscription is older than the version that saves addresses.
  if (request.action === "user.subscription.issue" && request.values.username === "emma" && format === "link" && !present && !fresh)
    throw new Error("LINK_NOT_SAVED");
  const ends = address === "new" || !!fresh;
  const access = /^(group|user\.many|server\.backend)\./.test(request.action) ? accessOf(request)
    : ["server.profile.port", "server.profile.obfuscation"].includes(request.action) || (request.action === "server.rotate-keys" && !request.values.cancel) ? linksOf(request)
    : address || fresh ? { noteDetails: [{ code: ends ? "ADDRESS_ENDS" : "ADDRESS_STAYS", text: "", phones: 2, codes: 1 }] } : undefined;
  const id = `demo-${++counter}`;
  const plan: Plan = {
    id, action: action.id, title: action.title, digest: id, targets: targets(request), ...(access && { access }),
    destructive: action.destructive || !!access?.losses?.length, mutation: action.mutation, createdAt: iso(Date.now()),
  };
  plans.set(id, { plan, request });
  return plan;
}

function phases(plan: Plan): [string, number][] {
  if (!plan.mutation) return [["lock", 500]];
  if (["user.rm", "user.disable"].includes(plan.action)) return [["lock", 250], ["backup.remote", 700], ["runtime.user.remove", 550]];
  if (plan.action.startsWith("user.")) return [["lock", 250], ["backup.remote", 700], ["runtime.user.add", 550]];
  return [["lock", 250], ["backup.remote", 700], ["config.persist", 600], ["verify", 550]];
}

function job(run: Running): Job {
  const { plan, startedAt } = run;
  const steps = phases(plan);
  const each = steps.reduce((sum, [, ms]) => sum + ms, 0);
  const now = run.cancelledAt ?? Date.now();
  const total = each * plan.targets.length;
  const ended = !run.cancelledAt && now - startedAt >= total;
  if (ended && !run.finished) {
    run.finished = true;
    results.set(plan.id, apply(run.request, plan));
  }
  const progress: ProgressEvent[] = [];
  plan.targets.forEach((target, index) => {
    let at = startedAt + index * each;
    for (const [step, ms] of steps) {
      if (now >= at) progress.push({ server: target.name, step, state: "started", at: iso(at) });
      if (now >= at + ms) progress.push({ server: target.name, step, state: "succeeded", at: iso(at + ms), durationMs: ms });
      at += ms;
    }
  });
  const current = Math.floor((now - startedAt) / each);
  const stepState = (index: number) =>
    ended || index < current ? "succeeded" : run.cancelledAt ? "cancelled" : index === current ? "applying" : "queued";
  return {
    id: plan.id, planId: plan.id, action: plan.action, title: plan.title, cancellable: !ended && !run.cancelledAt,
    state: ended ? "succeeded" : run.cancelledAt ? "cancelled" : "running", startedAt: iso(startedAt),
    finishedAt: ended ? iso(startedAt + total) : run.cancelledAt ? iso(run.cancelledAt) : undefined,
    steps: plan.targets.map((target, index) => ({ target, state: stepState(index) })),
    progress,
  };
}

const jobs = (): Job[] => [...[...running.values()].map(job).reverse(), ...history];

function applyMany({ action, values }: ActionRequest): Result {
  const { names, csv } = readPeople(values.people ?? "");
  if (action === "user.many.add") {
    const [head, ...rows] = csv.trimEnd().split("\n").map((line) => line.split(","));
    const added = rows.map((row) => {
      const value = (column: string) => row[head.indexOf(column)] || values[column] || "";
      const name = value("username");
      const group = value("group").replaceAll('"', "");
      circles = circles.map((circle) => (circle.name === group ? { ...circle, people: [...circle.people, name] } : circle));
      return { username: name, used: 0, quota: (Number(value("quota-bytes")) || 300 * GB) / GB, expiry: value("expiry") ? endOfDay(value("expiry")) : undefined };
    });
    people = [...people, ...added].sort((a, b) => a.username.localeCompare(b.username));
    return { text: `users added: ${added.length}` };
  }
  if (action === "user.many.rm") {
    people = people.filter((person) => !names.includes(person.username));
    circles = circles.map((circle) => ({ ...circle, people: circle.people.filter((name) => !names.includes(name)) }));
  }
  for (const person of people.filter((row) => names.includes(row.username))) {
    if (action === "user.many.disable" || action === "user.many.enable") person.disabled = action === "user.many.disable";
    // As in Core, a new end date turns access on again.
    if (action.startsWith("user.many.expiry-")) person.disabled = false;
    if (action === "user.many.expiry-set") person.expiry = endOfDay(values.date);
    if (action === "user.many.expiry-clear") person.expiry = undefined;
    if (action === "user.many.quota-set" && Number(values["monthly-bytes"])) person.quota = Number(values["monthly-bytes"]) / GB;
  }
  return { text: `users changed: ${names.length}` };
}

function apply(request: ActionRequest, plan: Plan): Result {
  const { action, values } = request;
  const name = values.username?.trim() ?? "";
  const person = people.find((row) => row.username === name);
  const server = byName(values.server || request.arguments[0]);
  const profile = request.arguments[1] ?? "";
  const access: Result = { qrData: qr, content: LINK };
  if (action.startsWith("group.")) {
    circles = circlesAfter(request) ?? circles;
    return { text: `saved: ${request.arguments[0] ?? ""}` };
  }
  if (action.startsWith("user.many.")) return applyMany(request);
  switch (action) {
    case "user.add":
    case "user.subscription.create":
      people = [...people, {
        username: name, used: 0, quota: (Number(values["quota-bytes"]) || 300 * GB) / GB,
        expiry: values.expiry ? endOfDay(values.expiry) : undefined,
      }].sort((a, b) => a.username.localeCompare(b.username));
      return action === "user.add" ? { text: `user added: ${name}` } : access;
    case "user.new-link": {
      if (person) person.networks = 1;
      const sendLink = values.address === "new";
      const message = {
        en: sendLink ? "Your VPN has a new address. Add it in your app and remove the old one." : "Your VPN access was renewed. Open your app and update the subscription.",
        ru: sendLink ? "У вашего VPN новый адрес. Добавьте его в приложение и удалите старый." : "Ваш доступ к VPN обновлён. Откройте приложение и обновите подписку.",
        zh: sendLink ? "您的 VPN 有新地址。请在应用中添加，并删除旧地址。" : "您的 VPN 访问已更新。请打开应用并更新订阅。",
      }[values.lang];
      return { ...(sendLink && access), data: { username: name, address: values.address, sendLink, waiting: [], message } };
    }
    case "user.link":
    case "user.qr":
    case "user.subscription.issue":
    case "user.invite":
      return access;
    case "user.rm":
      people = people.filter((row) => row !== person);
      return { text: `user removed: ${name}` };
    case "user.disable":
    case "user.enable":
      if (person) person.disabled = action === "user.disable";
      return { text: `user ${action === "user.disable" ? "disabled" : "enabled"}: ${name}` };
    case "user.expiry-set":
      if (person) Object.assign(person, { expiry: endOfDay(values.date), disabled: false });
      return { text: `expiry set: ${name} ${values.date}` };
    case "user.expiry-clear":
      if (person) Object.assign(person, { expiry: undefined, disabled: false });
      return { text: `expiry cleared: ${name}` };
    case "user.quota-set": {
      const quota = Number(values["monthly-gb"]) || Number(values["monthly-bytes"]) / GB;
      if (person && quota) person.quota = quota;
      return { text: `quota set: ${name}` };
    }
    case "user.quota-reset":
      if (person) person.used = 0;
      return { text: `quota reset: ${name}` };
    case "server.inspect":
      return { data: [{ fingerprint: "SHA256:DemoFingerprintOfASampleServerKey0000000000", line: "sample-host ssh-ed25519 demo" }] };
    case "server.add":
      servers = [...servers, vpn(`demo-${++counter}`, values.name, countryOf(values.name), [REALITY], {
        role: values.role || "vpn", deploy: "never", subscription: "off", ...(values.role === "proxy" && { backends: [] }),
      })];
      return { text: `server added: ${values.name}` };
    case "server.backend.attach": {
      const entry = byName(values.proxy);
      const backend = byName(values.backend);
      if (entry && backend)
        servers = servers.map((row) => row === entry
          ? { ...row, backends: [...(row.backends ?? []), { serverId: backend.id, enabled: true, priority: (row.backends?.length ?? 0) + 1 }] }
          : row);
      return { text: `backend attached: ${values.backend}` };
    }
    case "server.backend.detach": {
      const backend = byName(values.backend);
      servers = servers.map((row) => row.name === values.proxy
        ? { ...row, backends: row.backends?.filter((link) => link.serverId !== backend?.id) }
        : row);
      return { text: `backend detached: ${values.backend}` };
    }
    case "server.remove":
    case "server.cleanup":
      servers = servers.filter((row) => row !== server)
        .map((row) => ({ ...row, backends: row.backends?.filter((link) => link.serverId !== server?.id) }));
      return { text: `server removed: ${server?.name ?? ""}` };
    case "server.profile.enable":
    case "server.profile.switch":
    case "server.profile.disable":
      if (server)
        servers = servers.map((row) => row !== server ? row : {
          ...row, deploy: "pending",
          profiles: profilesAfter(row.profiles, action as MethodAction["action"], profile),
          primaryProfile: action === "server.profile.switch" ? profile : row.primaryProfile,
        });
      return { text: `saved for ${server?.name ?? ""}; deploy to apply` };
    case "server.profile.port": {
      if (!server) return { text: "" };
      const key = profile === REALITY || (profile === XHTTP_REALITY && !server.profiles.includes(TLS)) ? "main" : profile;
      const kept = (server.profilePorts ?? "").split(",").filter((item) => item && !item.startsWith(`${key}=`));
      const usual = profiles(server.profiles).find((row) => row.name === profile)?.port;
      const port = request.arguments[2];
      wait(server, { profilePorts: [...kept, ...(Number(port) === usual ? [] : [`${key}=${port}`])].sort().join(",") });
      return { text: `port of ${profile} on ${server.name}: ${port}\nport ${port}/${profile === HYSTERIA2 ? "udp" : "tcp"} is open on the server; open it also in the panel of the provider if there is a firewall` };
    }
    case "server.profile.obfuscation":
      if (server) wait(server, { obfuscated: profile === "on" });
      return { text: `obfuscation of hysteria2 on ${server?.name}: ${profile}` };
    case "server.rotate-keys":
      if (server) wait(server, {}, values.cancel !== "true");
      return { text: values.cancel === "true" ? `${server?.name} keeps its present keys` : `new keys of ${server?.name} wait for its next deploy` };
    case "server.set-country":
      if (server) servers = servers.map((row) => row === server ? { ...row, country: /^[a-z]{2}$/i.test(profile) ? profile.toUpperCase() : "" } : row);
      return { text: "country saved" };
    case "server.settings": {
      const rows = Object.entries(saved[server?.id ?? ""] ?? {}).map(([key, value]) => `  XRAYKEEPER_${key}=${value}`);
      const pending = waiting[server?.id ?? ""] ?? [];
      return {
        text: [`settings of ${server?.name}:`, ...rows, rows.length ? "  everything else has its default value" : "  all have their default values",
          ...(pending.length ? [`changed after the last deploy: ${pending.map((key) => `XRAYKEEPER_${key}`).join(", ")}; apply with \`xraykeeper deploy ${server?.name}\``] : [])].join("\n"),
      };
    }
    case "server.set-settings": {
      if (!server) return { text: "" };
      const values = (saved[server.id] ??= {});
      for (const [key, value] of request.arguments.slice(1).map((item) => item.split("="))) {
        if (value) values[key] = value;
        else delete values[key];
        waiting[server.id] = [...new Set([...(waiting[server.id] ?? []), key])];
      }
      servers = servers.map((row) => row === server ? { ...row, deploy: "pending" } : row);
      return { text: `saved; apply with \`xraykeeper deploy ${server.name}\`` };
    }
    case "server.take-over":
      return { text: `${server?.name} accepts changes from this computer already` };
    case "server.certificate":
      return { text: `${server?.name} has a certificate for ${server?.name}.example.com, valid until ${iso(Date.now() + 71 * DAY).slice(0, 10)}. The server renews it from ${iso(Date.now() + 41 * DAY).slice(0, 10)}.` };
    case "subscription.info":
      return { data: info, text: "" };
    case "subscription.set-info":
      info = { support_url: values["support-url"] ?? "", profile_page_url: values["web-page-url"] ?? "", announce: values.announce ?? "" };
      return { data: info, text: "Apps show it after they refresh the subscription." };
    case "deploy":
    case "server.init":
    case "server.ha-apply":
      for (const target of plan.targets) {
        delete waiting[target.id];
        if (servers.find((row) => row.id === target.id)?.obfuscated) obfuscating.add(target.id);
        else obfuscating.delete(target.id);
      }
      servers = servers.map((row) => plan.targets.some((target) => target.id === row.id)
        ? { ...row, deploy: "current", lastDeployAt: iso(Date.now()), subscription: "published", waitsFor: [], deployed: deployed(row.profiles, row.profilePorts) }
        : row);
      return { text: `${plan.targets.map((target) => target.name).join(", ")}: deployed, agent reaches the Xray API` };
    case "doctor":
      return {
        text: JSON.stringify({
          checks: [
            ["ssh", "Connected with the saved host key"],
            ["docker", "Docker and Compose are ready"],
            ["containers", "xraykeeper-xray and xraykeeper-agent are running"],
            ["xray.api", "The agent reaches the Xray API"],
            ["ports", "443/tcp accepts connections"],
            ["dns", "The domain points to this server"],
            ["clock", "The clock is in sync"],
            ["disk", "68% free"],
          ].map(([check, message]) => ({ name: check, status: "pass", message })),
        }, null, 2),
      };
    case "server.profile.list":
      return {
        data: {
          profiles: profiles(server?.profiles ?? [], server?.profilePorts).map((row) => ({
            ...row, status: "recommended",
            enabled: !!server?.profiles.includes(row.name), primary: server?.primaryProfile === row.name,
          })),
        },
      };
    case "user.probe":
      if (values["all-profiles"] === "true")
        return {
          text: JSON.stringify({
            server: server?.name,
            profiles: profiles(server?.profiles ?? [], server?.profilePorts).filter((row) => server?.profiles.includes(row.name)).map((row, index) => ({
              profile: row.name, label: row.label, port: row.port, network: row.network, checked: row.name !== PLAIN_XHTTP, success: true,
              ttfb_ms: 96 + index * 23, speed_mbps: row.name === HYSTERIA2 ? 211.4 : 164.2 - index * 38,
            })),
          }),
        };
      return { text: `${name} on ${server?.name ?? ""}: connected, HTTP 204, 184 ms` };
    case "server.monitor.status":
      return {
        text: ["NAME STATUS", ...["prometheus", "alertmanager", "grafana", "node-exporter", "cadvisor", "xraykeeper-telegram-bot"]
          .map((service) => `${service} Up 3 days (healthy)`)].join("\n"),
      };
    case "logs":
      return { data: demoLogs(values) };
    case "monitor.on":
    case "monitor.off":
      if (server) watching[server.name] = action === "monitor.on";
      return { text: `${server?.name}: the monitoring is ${action === "monitor.on" ? "on" : "removed"}` };
    case "monitor.test":
      return { text: `${server?.name}: the test message was sent` };
    case "monitor.mute": {
      const hours = values.for ? parseInt(values.for, 10) * (values.for.endsWith("d") ? 24 : 1) : 0;
      if (server) silenced[server.name] = hours ? iso(Date.now() + hours * HOUR) : "";
      return { text: `${server?.name}: ${hours ? "no messages for a while" : "messages come again"}` };
    }
    case "server.free-space":
      if (server) delete found[server.name];
      return { text: `${server?.name}: 3 images removed, 4.1 GB freed` };
    case "server.logs":
      return { text: "xraykeeper-xray   started, 26.12.22\nxraykeeper-agent  collecting usage every 60s\nxraykeeper-agent  8 users in sync" };
    default:
      return { text: `Demo: "${plan.title}" finished. The app shows the real output here.` };
  }
}

// What the servers found themselves. The disk is fine again after the old images are gone.
const watching: Record<string, boolean> = { frankfurt: true, helsinki: true };
const found: Record<string, MonitorRow["problems"]> = {
  helsinki: [{ check: "disk", level: "warning", text: "disk almost full, 12% free on /", started: iso(Date.now() - 0.4 * DAY), next: "xraykeeper server free-space helsinki" }],
};

// Frankfurt is silent for a while, and Amsterdam still has the older monitoring.
const silenced: Record<string, string> = { frankfurt: iso(Date.now() + 8 * HOUR) };

function messagesOf(name: string): MonitorRow["messages"] {
  if (silenced[name]) return { state: "muted", bot: "my_vpn_bot", muted_until: silenced[name] };
  // A monitoring that was turned on a moment ago has no bot.
  return name === "helsinki" || name === "frankfurt" ? { state: "works", bot: "my_vpn_bot", last_sent: iso(Date.now() - 3 * HOUR) } : { state: "off" };
}

function monitors(): { servers: MonitorRow[] } {
  return {
    servers: servers.filter((row) => row.enabled && row.deploy !== "never").map((row) => ({
      server: row.name, state: watching[row.name] ? "works" : "off", problems: (watching[row.name] && found[row.name]) || [],
      ...(watching[row.name] && { messages: messagesOf(row.name), remote: row.name === "helsinki" }),
      old_monitoring: row.name === "amsterdam",
    })),
  };
}

const logSamples: [number, string, string, boolean?][] = [
  [2900, "xraykeeper-agent", 'level=info msg="collected statistics" users=8'],
  [2400, "xray", "[Warning] core: Xray 26.12.22 started"],
  [1700, "haproxy", "[NOTICE] (1): Loading success."],
  [1300, "xray", "[Info] proxy/vless/inbound: received request for tcp:[address hidden]:443"],
  [900, "xraykeeper-agent", 'level=error msg="could not read the statistics, trying again" attempt=1', true],
  [840, "xraykeeper-agent", 'level=info msg="collected statistics" users=8'],
  [300, "xray", "[Info] transport/internet/tcp: accepted connection"],
];

function demoLogs(values: Record<string, string>) {
  const lines: LogLine[] = servers.filter((row) => row.enabled && row.deploy !== "never").flatMap((row, index) =>
    logSamples
      .filter(([, service]) => service !== "haproxy" || row.role === "proxy")
      .map(([ago, service, text, error]) => ({ server: row.name, service, at: iso(Date.now() - (ago + index * 37) * 1000), text, error })));
  return {
    lines: lines
      .filter((line) => (!values.errors || line.error) && (!values.service || line.service === values.service))
      .sort((a, b) => a.at.localeCompare(b.at)),
    older: !values.since, failed: [],
  };
}

// Copies of the workspace: made at once, and never written anywhere.
const copy: CopyStatus = {
  settings: { folder: "/Volumes/Backup/XrayKeeper", every: "weekly", keep: 10, withKeys: false },
  remembered: true, folderMissing: false, running: false, due: false, deliveryHeld: false,
  lastUnknown: false, settingsUnreadable: false, oldPassword: false, restoring: false,
  lastAt: iso(Date.now() - 2.2 * DAY), lastFileAt: iso(Date.now() - 2.2 * DAY),
};
const copyFile = (at: number) =>
  `${copy.settings.folder}/xraykeeper-7c1f20-${iso(at).slice(0, 19).replace(/[-:]/g, "").replace("T", "-")}.xkcopy`;
copy.lastFile = copyFile(Date.parse(copy.lastAt!));

function makeCopy(input: { settings: CopyStatus["settings"]; password: string; remember: boolean }): CopyResult {
  Object.assign(copy, { settings: input.settings, remembered: input.remember || (copy.remembered && !input.password) });
  Object.assign(copy, { lastAt: iso(Date.now()), lastFileAt: iso(Date.now()), lastFile: copyFile(Date.now()), due: false });
  return { file: copy.lastFile, size: "184 KB", servers: servers.length, users: people.length, missing: [], warnings: [], keychainFailed: false, oldPassword: false };
}

const observer = () => ({
  running: true, owner: "desk", sessionId: "demo", policies: [], tools: [{ engine: "xray", version: "26.12.22", configured: true }],
  jobs: [], latest: [], history: [], retainedSamples: 0, historyLimit: 5000,
});

function answer(method: string, args: any[]): unknown {
  switch (method) {
    case "AppVersion": return __DESK_VERSION__;
    case "Hello": return { protocolVersion: 1, engineVersion: __CORE_VERSION__, capabilities: ["operations.progress"] };
    case "Catalog": return catalog;
    case "Servers": return { items: servers.map((row) => ({ ...row, profileOptions: options(row) })) };
    case "Users": return { items: people.map(user) };
    case "Groups": return groups();
    case "ConnectionProfiles": return profiles(args[0], args[1]);
    case "CheckUsers": return { items: people.map((person) => person.username) };
    case "DeskConfigure": checking = !!args[0]?.enabled; return snapshot();
    case "DeskSnapshot": return snapshot();
    case "DeskRoutes": return { items: routes(args[0].serverId, args[0].username) };
    case "ObserverStatus": return observer();
    case "Problems": return monitors();
    case "OperationList": return jobs();
    case "OperationPlan": return makePlan(args[0]);
    case "OperationReview": return review(args[0]);
    // The demo asks nobody about new versions.
    case "ReleaseStatus": return { available: false, on: false, installed: "" };
    case "OperationStart": {
      const saved = plans.get(args[0].planId);
      if (!saved) throw new Error("STALE_PLAN");
      const run = { ...saved, startedAt: Date.now() };
      running.set(saved.plan.id, run);
      return job(run);
    }
    case "OperationCancel": {
      const run = running.get(args[0]);
      if (run && !run.finished) run.cancelledAt = Date.now();
      return null;
    }
    case "OperationResume": {
      const run = running.get(args[0]);
      if (!run) throw new Error("JOB_NOT_FOUND");
      Object.assign(run, { startedAt: Date.now(), cancelledAt: undefined, finished: false });
      return job(run);
    }
    case "OperationResult": return results.get(args[0]) ?? { text: "Demo: this operation finished before the page opened." };
    case "CopyStatus": return copy;
    case "CopyKeychain": return true;
    case "CopyConfigure": copy.settings = args[0]; return null;
    case "CopyForget": copy.remembered = false; copy.settings.every = "off"; return null;
    case "CopyMake": return makeCopy(args[0]);
    case "CopyChooseFolder": return "/Volumes/Backup/XrayKeeper";
    default: return null;
  }
}

/** The demo restores nothing, so nothing keeps it from closing. */
export const Events = { On: (_name: string, _callback: () => void) => () => {} };

export const Call = {
  async ByName(name: string, ...args: unknown[]) {
    await new Promise((resolve) => setTimeout(resolve, 40));
    // The page owns what it gets, as it does with the worker's JSON.
    return structuredClone(answer(name.split(".").pop() ?? "", args));
  },
};
