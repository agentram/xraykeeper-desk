import { shellValue } from "./operator.ts";
import { timestamp } from "./model.ts";
import { checkTexts, fill, problemsCopy } from "./strings/index.ts";
import type { Language } from "./strings/index.ts";

export interface Problem {
  check: string;
  level: "warning" | "critical";
  /** The words of Core. */
  text: string;
  started: string;
  /** Another problem hides whether it is still there. */
  hidden?: boolean;
  /** A command of the terminal. */
  next?: string;
}
/** How the messages of a server get out. */
export interface Messages {
  state: "off" | "works" | "failing" | "muted";
  bot?: string;
  last_sent?: string;
  failing_since?: string;
  /** `unreachable`, `token`, `chat`, `too_many`, `refused`. */
  reason?: string;
  muted_until?: string;
}
/** One server as `monitor status` describes it; Desk uses only a part. */
export interface MonitorRow {
  server: string;
  /** `silent`: installed, but it does not work. */
  state: "works" | "silent" | "off" | "unknown";
  problems: Problem[];
  messages?: Messages;
  /** Buttons in the chat restart the VPN and the server, and send links. */
  remote?: boolean;
  links?: boolean;
  /** Presses of the buttons do not reach the server. */
  buttons_problem?: string;
  /** Prometheus and Grafana are on the server. */
  old_monitoring?: boolean;
  error?: string;
  error_code?: string;
}

export function readMonitors(data: unknown): MonitorRow[] {
  const rows = (data as { servers?: MonitorRow[] } | null)?.servers;
  if (!Array.isArray(rows)) throw new Error("OPERATION_RESULT_UNAVAILABLE");
  return rows.map((row) => ({ ...row, problems: row.problems ?? [] }));
}

/** Every open problem, the worst first and then the oldest. */
export function openProblems(rows: MonitorRow[]): { server: string; problem: Problem }[] {
  return rows
    .flatMap((row) => row.problems.map((problem) => ({ server: row.server, problem })))
    .sort((a, b) => Number(b.problem.level === "critical") - Number(a.problem.level === "critical") || a.problem.started.localeCompare(b.problem.started));
}

export const silenceTimes = ["1h", "8h", "24h", "3d", "7d"] as const;

/**
 * A command of the terminal for what Desk does not do itself: a bot and what a phone may command stay
 * out of its plans.
 */
export function monitorCommand(kind: "bot" | "on" | "remote" | "links", server = ""): string {
  if (kind === "bot") return "xraykeeper monitor token --all";
  const flags = { on: "", remote: " --remote", links: " --remote --links" }[kind];
  return `xraykeeper monitor on ${shellValue(server)}${flags}`;
}

export interface MessagesLine {
  tone: "good" | "warn" | "";
  text: string;
  /** The last message, or why none gets out. */
  more?: string;
  /** Only a command of the terminal puts it right. */
  connect?: boolean;
}

/** The state of the messages of a server, in the language of the person. Null when there is none to say. */
export function messagesLine(row: MonitorRow, language: Language): MessagesLine | null {
  const c = problemsCopy(language);
  const m = row.messages;
  if (row.state !== "works" || !m) return null;
  switch (m.state) {
    case "off":
      return { tone: "", text: c.noMessages, connect: true };
    case "failing":
      return {
        tone: "warn",
        text: fill(c.failing, { time: timestamp(m.failing_since ?? "") }),
        more: failingReason(m.reason, language),
        connect: m.reason === "token" || m.reason === "chat",
      };
    case "muted":
      return { tone: "", text: fill(c.muted, { time: timestamp(m.muted_until ?? "") }) };
    case "works":
      return {
        tone: "good",
        text: m.bot ? fill(c.messagesBot, { bot: m.bot }) : c.messagesWork,
        more: m.last_sent ? fill(c.lastSent, { time: timestamp(m.last_sent) }) : undefined,
      };
  }
  return null;
}

export function failingReason(reason: string | undefined, language: Language): string {
  const c = problemsCopy(language);
  const known: Record<string, string> = {
    unreachable: c.reasonUnreachable, token: c.reasonToken, chat: c.reasonChat, too_many: c.reasonTooMany, refused: c.reasonRefused,
  };
  return Object.hasOwn(known, reason ?? "") ? known[reason!] : c.reasonOther;
}

const CONTAINER = "container:";

/** What is wrong and what to do, in the language of the person. */
export function problemText(check: string, language: Language): { title: string; next: string } {
  const one = check.startsWith(CONTAINER);
  const texts = Object.hasOwn(checkTexts, one ? CONTAINER : check) ? checkTexts[one ? CONTAINER : check] : checkTexts.other;
  const [title, next] = texts[language];
  return { title: fill(title, { service: check.slice(CONTAINER.length) }), next };
}

type StepLabel = "doctor" | "logs" | "space" | "target" | "traffic" | "remove" | "turnOnAgain";
export type Step = { label: StepLabel } & ({ logs: string } | { action: string; values?: Record<string, string>; args?: string[] });

const services: Record<string, string> = {
  agent: "xraykeeper-agent", "change-errors": "xraykeeper-agent", xray: "xray", haproxy: "haproxy", web: "xraykeeper-web", delivery: "xraykeeper-delivery",
};

/** The button of a problem: the same way on that Core names for the terminal. */
export function problemStep(check: string, server: string): Step {
  if (check.startsWith(CONTAINER)) return { label: "logs", logs: check.slice(CONTAINER.length) };
  if (Object.hasOwn(services, check)) return { label: "logs", logs: services[check] };
  const args = [server];
  switch (check) {
    case "facts": return { label: "turnOnAgain", action: "monitor.on", args };
    case "removed": return { label: "remove", action: "monitor.off", args };
    case "disk":
    case "inodes": return { label: "space", action: "server.free-space", args };
    case "target": return { label: "target", action: "server.reality.check", args };
    case "traffic": return { label: "traffic", action: "user.top", values: { server } };
  }
  return { label: "doctor", action: "doctor", args };
}

/** The problems of each server that Desk has seen since it was opened. */
export type SeenProblems = Map<string, Set<string>>;

/**
 * Remembers the open problems and returns the ones that began while Desk looked. The first answer of a
 * server tells only what was there before. A problem that ended and began again has another start.
 */
export function newProblems(seen: SeenProblems, rows: MonitorRow[]): { id: string; server: string; check: string }[] {
  const found: { id: string; server: string; check: string }[] = [];
  for (const row of rows) {
    if (row.state === "unknown") continue;
    const known = seen.get(row.server);
    const all = known ?? new Set<string>();
    for (const { check, started } of row.problems) {
      const id = `${row.server} ${check} ${started}`;
      if (known && !all.has(id)) found.push({ id, server: row.server, check });
      all.add(id);
    }
    seen.set(row.server, all);
  }
  return found;
}

/**
 * The words of a notification. Other people can see it, so it has only words of Desk and the name of the
 * server, and no name that is an address.
 */
export function noticeText(problem: { server: string; check: string }, language: Language): { title: string; body: string } {
  const c = problemsCopy(language);
  return {
    title: /[.:@]/.test(problem.server) ? c.noticePlain : fill(c.notice, { server: problem.server }),
    body: problemText(problem.check, language).title,
  };
}
