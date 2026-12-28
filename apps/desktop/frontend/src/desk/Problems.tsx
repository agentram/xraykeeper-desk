import type { ReactNode } from "react";
import { FailureDetail } from "./CopyDialog";
import { failingReason, monitorCommand, openProblems, problemStep, problemText } from "./problemsModel";
import { Command } from "./ServerMessages";
import type { MonitorRow } from "./problemsModel";
import { timestamp } from "./model";
import { errorMessage, fill, messages, problemsCopy } from "./strings";
import type { Language } from "./strings";

/** What the monitoring of the servers found. Nothing is shown when there is nothing to say. */
export function Problems({ rows, failed, language, canChoose, onChoose, onLogs, onRetry }: {
  /** Null before the first answer. */
  rows: MonitorRow[] | null;
  failed: boolean;
  language: Language;
  canChoose: (id: string) => boolean;
  onChoose: (id: string, values: Record<string, string>, args?: string[]) => void;
  /** Opens the logs of one service. */
  onLogs: (service: string) => void;
  onRetry: () => void;
}) {
  const c = problemsCopy(language);
  const details = messages(language).details;
  const known = rows ?? [];
  const problems = openProblems(known);
  const silent = known.filter((row) => row.state === "silent");
  const quiet = known.filter((row) => row.state === "unknown" || row.state === "off");
  // Nobody learns of this otherwise. A monitoring that does not work has its own line.
  const failing = known.filter((row) => row.state === "works" && row.messages?.state === "failing");
  const muted = known.filter((row) => row.state === "works" && row.messages?.state === "muted");
  if (!failed && !problems.length && !failing.length && !silent.length && !muted.length && !quiet.length) return null;
  const turnOn = (server: string, label: string) => canChoose("monitor.on") && (
    <button className="button" aria-label={`${label}: ${server}`} onClick={() => onChoose("monitor.on", {}, [server])}>{label}</button>
  );
  return (
    <section className="panel desk-problems" aria-labelledby="desk-problems-title">
      <div className="panel-title">
        <h2 id="desk-problems-title">{c.title}</h2>
      </div>
      {(problems.length > 0 || failing.length > 0 || silent.length > 0) && (
        <ul className="desk-attention-list">
          {problems.map(({ server, problem }) => {
            const { title, next } = problemText(problem.check, language);
            const step = problemStep(problem.check, server);
            return (
              <Row key={`${server} ${problem.check}`} tone={problem.level === "critical" ? "danger" : "warn"} title={title} button={
                ("logs" in step || canChoose(step.action)) && (
                  <button className="button" aria-label={`${c[step.label]}: ${server}`} onClick={() => "logs" in step ? onLogs(step.logs) : onChoose(step.action, step.values ?? {}, step.args)}>{c[step.label]}</button>
                )
              }>
                <small>{fill(c.since, { server, time: timestamp(problem.started) })}{problem.hidden && ` · ${c.hidden}`}</small>
                <small>{next}</small>
                <FailureDetail code={problem.next} detail={problem.text} label={details} />
              </Row>
            );
          })}
          {failing.map(({ server, messages: m }) => (
            <Row key={`${server} messages`} tone="warn" title={fill(c.messagesFail, { server })} button={null}>
              <small>{fill(c.failing, { time: timestamp(m?.failing_since) })}</small>
              <small>{failingReason(m?.reason, language)}</small>
              {(m?.reason === "token" || m?.reason === "chat") && <Command label={c.connectBot} command={monitorCommand("bot")} language={language} />}
            </Row>
          ))}
          {silent.map(({ server }) => (
            <Row key={server} tone="warn" title={fill(c.silent, { server })} button={turnOn(server, c.turnOnAgain)}>
              <small>{c.silentNext}</small>
            </Row>
          ))}
        </ul>
      )}
      {(failed || muted.length > 0 || quiet.length > 0) && (
        <ul className="desk-problems-quiet">
          {failed && <li><span>{c.unread}</span><button className="button" onClick={onRetry}>{c.tryAgain}</button></li>}
          {muted.map(({ server, messages: m }) => (
            <li key={`${server} muted`}><span>{fill(c.mutedServer, { server, time: timestamp(m?.muted_until) })}</span></li>
          ))}
          {quiet.map((row) => (
            <li key={row.server}>
              <div>
                <span>{fill(row.old_monitoring ? c.old : row.state === "off" ? c.off : c.unknown, { server: row.server })}</span>
                {row.state === "unknown" && row.error_code && <span> {knownError(row.error_code, language)}</span>}
                {row.state === "unknown" && <FailureDetail code={row.error_code} detail={row.error} label={details} />}
                {row.old_monitoring && <Command command={monitorCommand("on", row.server)} language={language} />}
              </div>
              {row.state === "off" && !row.old_monitoring && turnOn(row.server, c.turnOn)}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function Row({ tone, title, button, children }: { tone: string; title: string; button: ReactNode; children: ReactNode }) {
  return (
    <li>
      <span className={`status-dot ${tone}`} aria-hidden="true" />
      <div>
        <strong>{title}</strong>
        {children}
      </div>
      {button}
    </li>
  );
}

function knownError(code: string, language: Language): string {
  const text = errorMessage(new Error(code), language);
  return text === messages(language).operationError ? "" : text;
}
