import { useEffect, useRef, useState } from "react";
import type { Job } from "./api";
import { FailureDetail } from "./CopyDialog";
import { allLogs, logServices, logsRequest, logsText, logTime, logTimes, readLogs } from "./logsModel";
import type { FailedLogs, LogFilter, LogLine, Logs as Answer } from "./logsModel";
import { diagnosticCode } from "./operator";
import type { PanelHost } from "./panelJobs";
import { CopyButton } from "./SharedAccess";
import { errorMessage, fill, logsCopy, messages } from "./strings";
import type { Language } from "./strings";
import { OperationFailure, useOperation } from "./useOperation";

/** The lines of all servers. They are read when the page opens and when the person asks. */
export function Logs({ language, first, panel, onStarted }: {
  language: Language;
  /** The filter to begin with, for example the service that has a problem. */
  first?: Partial<LogFilter>;
  panel?: PanelHost;
  onStarted: (job?: Job) => void;
}) {
  const c = logsCopy(language);
  const [filter, setFilter] = useState<LogFilter>({ ...allLogs, ...first });
  const [answer, setAnswer] = useState<Answer | null>(null);
  /** What the shown lines were asked for. */
  const [shown, setShown] = useState(filter);
  const [services, setServices] = useState<string[]>(first?.service ? [first.service] : []);
  const { run, busy, error, setError } = useOperation(panel, onStarted);
  async function read(next: LogFilter) {
    setFilter(next);
    const result = await run(logsRequest(next));
    if (!result) return;
    const logs = readLogs(result.data);
    if (!logs) return setError(new Error("OPERATION_RESULT_UNAVAILABLE"));
    setAnswer(logs);
    setShown(next);
    setServices((known) => logServices(known, logs.lines));
  }
  useEffect(() => void read(filter), []);
  const times = { "": c.latest, "1h": c.hour, "24h": c.day, "3d": c.threeDays, "7d": c.week };
  return (
    <section className="panel desk-logs" aria-busy={busy}>
      <p className="desk-logs-intro">{c.intro}</p>
      <div className="desk-logs-filters">
        <label className="desk-check">
          <input type="checkbox" checked={filter.errors} disabled={busy} onChange={(event) => void read({ ...filter, errors: event.target.checked })} />
          {c.errorsOnly}
        </label>
        <label>
          {c.service}
          <select value={filter.service} disabled={busy} onChange={(event) => void read({ ...filter, service: event.target.value })}>
            <option value="">{c.allServices}</option>
            {logServices(services, []).map((name) => <option key={name}>{name}</option>)}
          </select>
        </label>
        <label>
          {c.time}
          <select value={filter.since} disabled={busy} onChange={(event) => void read({ ...filter, since: event.target.value as LogFilter["since"] })}>
            {logTimes.map((since) => <option key={since} value={since}>{times[since]}</option>)}
          </select>
        </label>
        <button className="button" disabled={busy} onClick={() => void read(filter)}>{c.read}</button>
        {!!answer?.lines.length && <CopyButton text={logsText(answer.lines)} label={c.copy} language={language} />}
      </div>
      {busy && (
        <div role="status">
          <p>{c.reading}</p>
          <progress aria-label={c.reading} />
        </div>
      )}
      {error !== null && !busy && (
        <div className="desk-alert danger" role="alert">
          <p>{errorMessage(error, language)}</p>
          <FailureDetail code={diagnosticCode(error)} detail={error instanceof OperationFailure ? error.text : undefined} label={messages(language).details} />
        </div>
      )}
      {answer && <LogList logs={answer} errorsOnly={shown.errors} language={language} />}
    </section>
  );
}

/** The lines of one answer, the newest at the end, and the servers that gave none. */
export function LogList({ logs, errorsOnly = false, language }: { logs: Answer; errorsOnly?: boolean; language: Language }) {
  const c = logsCopy(language);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (box.current) box.current.scrollTop = box.current.scrollHeight;
  }, [logs]);
  return (
    <>
      {logs.failed.map((failure) => (
        <div className="desk-alert warn" role="status" key={failure.server}>
          <p><strong>{fill(logs.lines.length ? c.failed : c.allFailed, { server: failure.server })}</strong></p>
          <p>{failureText(failure, language)}</p>
          <FailureDetail code={failure.code} detail={failure.text} label={messages(language).details} />
        </div>
      ))}
      {logs.lines.length > 0 ? (
        <>
          <p className="desk-logs-note">{fill(c.count, { n: logs.lines.length })}{logs.older && ` · ${c.older}`}</p>
          <div className="desk-log-lines" ref={box} role="region" aria-label={c.lines} tabIndex={0}>
            <table>
              <tbody>
                {logs.lines.map((line, index) => <Line key={index} line={line} />)}
              </tbody>
            </table>
          </div>
        </>
      ) : (
        logs.failed.length === 0 && <p className="desk-empty-filter">{errorsOnly ? c.noErrors : c.none}</p>
      )}
    </>
  );
}

function Line({ line }: { line: LogLine }) {
  return (
    <tr className={line.error ? "error" : undefined}>
      <td><time dateTime={line.at}>{logTime(line.at)}</time></td>
      <td>{line.server}</td>
      <td>{line.service}</td>
      {/* A visitor of a server can choose parts of a line; bdi keeps its writing direction inside. */}
      <td><bdi>{line.text}</bdi></td>
    </tr>
  );
}

function failureText(failure: FailedLogs, language: Language): string {
  const text = failure.code ? errorMessage(new Error(failure.code), language) : "";
  return !text || text === messages(language).operationError ? logsCopy(language).failedPlain : text;
}
