import { useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import { desk } from "./api";
import type { ActionRequest, Job, Plan } from "./api";
import { AccessPreview } from "./AccessPreview";
import { requestKey } from "./model";
import { OperationNotes } from "./OperationNotes";
import { progressStepLabel } from "./OperationStatus";
import type { PanelHost } from "./panelJobs";
import { allowNoServer, asksAboutNoServer, changedPeople, ownLine } from "./peopleModel";
import { fill, peopleCopy, peopleProblem } from "./strings";
import type { Language } from "./strings";
import { TaskDialog } from "./TaskDialog";
import { OperationFailure, useOperation } from "./useOperation";

export interface PeopleDialogProps {
  language: Language;
  panel?: PanelHost;
  onStarted: (job?: Job) => void;
  onClose: () => void;
}

/**
 * One change of several people or of a group: what to change, one preview of who gets and who loses
 * what, and the result. Nothing changes before the preview.
 */
export function ChangeDialog({
  title, request, lines, immediate = false, typed, preview, quiet = false, reviewLabel, problemsTitle, done, onDone,
  children, language, panel, onStarted, onClose,
}: PeopleDialogProps & {
  title: string;
  /** Null while something is missing in the form. */
  request: ActionRequest | null;
  /** The lines of a pasted list, for the problems that Core finds in it. */
  lines?: number[];
  /** There is nothing to choose, so the preview comes at once. */
  immediate?: boolean;
  /** To go on the person types this. */
  typed?: string;
  /** What the change means besides servers. */
  preview?: ReactNode;
  /** Says nothing about servers when nobody gets or loses one. */
  quiet?: boolean;
  reviewLabel?: string;
  problemsTitle?: string;
  done?: ReactNode;
  onDone?: () => void;
  children?: ReactNode;
}) {
  const c = peopleCopy(language);
  const [plan, setPlan] = useState<Plan | null>(null);
  const [problems, setProblems] = useState<string[]>([]);
  const [sure, setSure] = useState({ losses: false, noServer: false });
  const [word, setWord] = useState("");
  const [finished, setFinished] = useState<{ text?: string } | null>(null);
  const key = useRef("");
  const asked = useRef(false);
  const { start, resume, read, forget, job, busy, error, setError } = useOperation(panel, onStarted);

  async function review(): Promise<void> {
    if (!request) return;
    forget();
    setPlan(null);
    setProblems([]);
    const answer = await read(async () => {
      try {
        return await desk.review(request);
      } catch (failure) {
        // Core stops here. The person sees who it is and decides, before anything changes.
        if (!(failure instanceof Error && failure.message.includes("PERSON_WITHOUT_SERVER") && asksAboutNoServer(request.action))) throw failure;
        return desk.review(allowNoServer(request));
      }
    });
    if (!answer) return;
    setProblems((answer.problems ?? []).map((problem) => peopleProblem(ownLine(problem, lines ?? null), language)));
    setSure({ losses: false, noServer: false });
    setWord("");
    key.current = requestKey();
    setPlan(answer.plan ?? null);
  }
  useEffect(() => {
    if (!immediate || asked.current) return;
    asked.current = true;
    void review();
  }, []);
  async function finish(result: Promise<{ text?: string } | null>) {
    const value = await result;
    if (!value) return;
    setFinished(value);
    onDone?.();
  }

  const failed = error !== null && !busy;
  const ran = job !== null;
  const stale = failed && error instanceof Error && error.message.includes("STALE_PLAN");
  const asksLosses = !typed && !!plan?.access?.losses?.length;
  const asksNoServer = !!plan?.access?.withoutServerTotal;
  const nothing = changedPeople(plan?.access)?.changed === 0;
  const ready = !nothing && (!typed || word.trim() === typed) && (!asksLosses || sure.losses) && (!asksNoServer || sure.noServer);
  const showsForm = !plan && !finished && !(immediate && busy);
  const primary = busy || finished ? null
    : stale ? <button type="button" className="button primary" onClick={() => void review()}>{c.again}</button>
    : ran ? <button type="button" className="button primary" onClick={() => void finish(resume(job.id))}>{c.goOn}</button>
    : plan ? (
      <>
        {!immediate && <button type="button" className="button" onClick={() => {
          setPlan(null);
          setError(null);
        }}>{c.back}</button>}
        <button type="button" className={`button ${plan.destructive ? "destructive" : "primary"}`} disabled={!ready} onClick={() => void finish(start(plan, key.current))}>{c.apply}</button>
      </>
    )
    : <button className="button primary" disabled={!request}>{immediate ? c.tryAgain : reviewLabel ?? c.review}</button>;
  return (
    <TaskDialog
      title={title}
      language={language}
      busy={busy}
      job={job}
      error={error}
      onClose={onClose}
      onSubmit={() => {
        if (!busy && !plan && !finished) void review();
      }}
      actions={primary}
    >
      {problems.length > 0 && (
        <div className="desk-alert danger" role="alert">
          <p><strong>{problemsTitle ?? c.problems}</strong></p>
          <ul className="desk-problems">{problems.map((problem, index) => <li key={index}>{problem}</li>)}</ul>
        </div>
      )}
      {showsForm && children}
      {plan && !finished && !ran && (
        <>
          <h3>{c.whatChanges}</h3>
          {preview}
          <AccessPreview access={plan.access} language={language} quiet={quiet} />
          <h3>{c.onServers}</h3>
          <ul className="desk-targets">
            {plan.targets.map((target) => (
              <li key={target.id}>
                <span className="status-dot neutral" />
                <strong>{target.name === "Refresh subscriptions" ? c.refreshSubscriptions : target.name}</strong>
              </li>
            ))}
          </ul>
          {asksLosses && <Sure text={c.sureLosses} checked={sure.losses} onChange={(losses) => setSure({ ...sure, losses })} />}
          {asksNoServer && <Sure text={c.sureNoServer} checked={sure.noServer} onChange={(noServer) => setSure({ ...sure, noServer })} />}
          {typed && !nothing && (
            <label>
              <span>{c.typeNumber} <strong>{typed}</strong></span>
              <input type="text" inputMode="numeric" autoComplete="off" value={word} disabled={busy} onChange={(event) => setWord(event.target.value)} />
            </label>
          )}
        </>
      )}
      {ran && failed && (
        <>
          <OperationNotes result={{ text: error instanceof OperationFailure ? error.text : "" }} failed language={language} />
          {!stale && <p className="desk-alert warn" role="status">{c.failed}</p>}
          <ul className="desk-targets">
            {job.steps.map((step) => (
              <li key={step.target.id}>
                <span className={`status-dot ${step.state === "succeeded" ? "ok" : step.code ? "danger" : "warn"}`} />
                <strong>{step.target.name === "Refresh subscriptions" ? c.refreshSubscriptions : step.target.name}</strong>
                <span>{progressStepLabel(job, step, language)}</span>
              </li>
            ))}
          </ul>
        </>
      )}
      {finished && (
        <>
          <p className="desk-alert ok" role="status">{done ?? c.done}</p>
          <OperationNotes result={finished} failed={false} language={language} />
        </>
      )}
    </TaskDialog>
  );
}

function Sure({ text, checked, onChange }: { text: string; checked: boolean; onChange: (value: boolean) => void }) {
  return (
    <label className="desk-check">
      <input type="checkbox" checked={checked} onChange={(event) => onChange(event.target.checked)} />
      {text}
    </label>
  );
}

/** Ready values next to a field. */
export function Presets({ label, options, value, onChoose }: { label: string; options: [string, string][]; value: string; onChoose: (value: string) => void }) {
  return (
    <span className="desk-presets" role="group" aria-label={label}>
      {options.map(([key, text]) => (
        <button type="button" key={key} className={key === value ? "active" : ""} aria-pressed={key === value} onClick={() => onChoose(key)}>{text}</button>
      ))}
    </span>
  );
}

/** For whom a change is, above the fields of a dialog. */
export function For({ names, language }: { names: string; language: Language }) {
  return <p>{fill(peopleCopy(language).forPeople, { names })}</p>;
}
