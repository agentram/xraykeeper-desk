import type { ActionRequest } from "./api";

/** One line of a program on a server. The text comes from outside: it is shown as text only. */
export interface LogLine {
  server: string;
  service: string;
  at: string;
  text: string;
  error?: boolean;
}
export interface FailedLogs {
  server: string;
  code?: string;
  text: string;
}
export interface Logs {
  lines: LogLine[];
  /** There are older lines that Core left out. */
  older: boolean;
  failed: FailedLogs[];
}
export interface LogFilter {
  errors: boolean;
  /** Empty for all services. */
  service: string;
  since: (typeof logTimes)[number];
}

/** Servers keep the lines from before a deploy for 7 days (Core 2.6). Without a time come the latest lines. */
export const logTimes = ["", "1h", "24h", "3d", "7d"] as const;

export const allLogs: LogFilter = { errors: false, service: "", since: "" };

/** Core chooses the number of lines itself, more of them for a search. */
export function logsRequest(filter: LogFilter): ActionRequest {
  return {
    action: "logs",
    arguments: [],
    values: {
      ...(filter.errors && { errors: "true" }),
      ...(filter.service && { service: filter.service }),
      ...(filter.since && { since: filter.since }),
    },
  };
}

/** Reads the answer of Core; null when it is something else. */
export function readLogs(data: unknown): Logs | null {
  const value = data as Partial<Logs> | null | undefined;
  if (!value || !Array.isArray(value.lines)) return null;
  return { lines: value.lines, older: value.older === true, failed: Array.isArray(value.failed) ? value.failed : [] };
}

/** The services that a person can choose: the ones of every server, and what was seen so far. */
export function logServices(known: string[], lines: LogLine[]): string[] {
  return [...new Set(["xray", "xraykeeper-agent", ...known, ...lines.map((line) => line.service)])].sort();
}

/** 2026-12-27T10:33:19.000Z as 2026-12-27 10:33:19. */
export function logTime(at: string): string {
  return at.replace("T", " ").replace(/(\.\d+)?Z$/, "");
}

export function logsText(lines: LogLine[]): string {
  return lines.map((line) => `${line.at} ${line.server} ${line.service} ${line.text}\n`).join("");
}
