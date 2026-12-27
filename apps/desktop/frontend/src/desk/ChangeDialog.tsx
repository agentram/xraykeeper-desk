import { useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import { desk } from "./api";
import type { ActionRequest, Job, Plan } from "./api";
import { AccessPreview, Names } from "./AccessPreview";
import type { SwitchWords } from "./AccessPreview";
import { requestKey } from "./model";
import { OperationNotes } from "./OperationNotes";
import { progressStepLabel } from "./OperationStatus";
import type { PanelHost } from "./panelJobs";
import { askNoServer, ownLine } from "./peopleModel";
import { fill, peopleCopy, peopleProblem, someNames } from "./strings";
import type { Language } from "./strings";
import { TaskDialog } from "./TaskDialog";
import { OperationFailure, useOperation } from "./useOperation";

export interface PeopleDialogProps {
  language: Language;
  panel?: PanelHost;
  onStarted: (job?: Job) => void;
  /** Reads servers, people and groups now; the dialog gets them before it is done. */
  onRefresh: () => Promise<void>;
  onClose: () => void;
}

/**
 * One change of several people or of a group: what to change, one preview of who gets and who loses
 * what, and the result. Nothing changes before the preview.
 */
export function ChangeDialog({
  title, request, lines, immediate = false, typed, preview, quiet = false, words, reviewLabel, problemsTitle, sureText, done, onDone,
  children, language, panel, onStarted, onRefresh, onClose,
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
  /** Access is only turned off or on, so there is no server to agree about. */
  words?: SwitchWords;
  reviewLabel?: string;
  problemsTitle?: string;
  /** Something unusual that needs a yes of its own. */
  sureText?: string;
  done?: ReactNode;
  /** The change is made, or the dialog is closed while it goes on. */
  onDone?: () => void;
  children?: ReactNode;
}) {
  const c = peopleCopy(language);
  const [plan, setPlan] = useState<Plan | null>(null);
  // What was asked, in the words of that moment: the list of users changes while the dialog works.
  const [sent, setSent] = useState<{ title: string; typed?: string; preview?: ReactNode; sureText?: string; done?: ReactNode; onDone?: () => void } | null>(null);
  const [problems, setProblems] = useState<string[]>([]);
  const [sure, setSure] = useState(NOTHING_AGREED);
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
    setSent({ title, typed, preview, sureText, done, onDone });
    const answer = await read(() => askNoServer(request, desk.review));
    if (!answer) return;
    // The names of people without a server are not problems of a list.
    if (!answer.plan && answer.code === "PERSON_WITHOUT_SERVER") {
      setProblems([fill(c.noServer, { names: someNames(answer.problems ?? [], language) })]);
      return;
    }
    setProblems((answer.problems ?? []).map((problem) => peopleProblem(ownLine(problem, lines ?? null), language)));
    setSure(NOTHING_AGREED);
    setWord("");
    key.current = requestKey();
    setPlan(answer.plan ?? null);
  }
  useEffect(() => {
    if (!immediate || asked.current) return;
    asked.current = true;
    void review();
  }, []);
  // Something changed since the preview: what Desk shows and asks for is old too, until it is read again.
  const outdated = useRef(false);
  const [fresh, setFresh] = useState(0);
  async function reviewFresh(): Promise<void> {
    if (!outdated.current) return review();
    forget();
    setPlan(null);
    const done = await read(() => onRefresh().then(() => true));
    if (!done) return;
    outdated.current = false;
    setFresh((n) => n + 1);
  }
  useEffect(() => {
    // By now the request is made from the new data. Without one the form is back, and says what is missing.
    if (fresh) void review();
  }, [fresh]);
  async function finish(result: Promise<{ text?: string } | null>) {
    const value = await result;
    if (!value) return;
    setFinished(value);
    sent?.onDone?.();
  }
  function close() {
    if (busy && job) sent?.onDone?.();
    onClose();
  }

  const failed = error !== null && !busy;
  const ran = job !== null;
  const stale = failed && error instanceof Error && error.message.includes("STALE_PLAN");
  const number = sent?.typed;
  const asksLosses = !number && !words && !!plan?.access?.losses?.length;
  const asksNoServer = !!plan?.access?.withoutServerTotal;
  const ready = (!number || word.trim() === number) && (!asksLosses || sure.losses) && (!asksNoServer || sure.noServer) && (!sent?.sureText || sure.unusual);
  const showsForm = !plan && !finished && !(immediate && busy);
  const primary = busy || finished ? null
    : stale ? <button type="button" className="button primary" onClick={() => {
      outdated.current = true;
      void reviewFresh();
    }}>{c.again}</button>
    : ran ? <button type="button" className="button primary" onClick={() => void finish(resume(job.id))}>{c.goOn}</button>
    : plan ? (
      <>
        {!immediate && <button type="button" className="button" onClick={() => {
          setPlan(null);
          setSent(null);
          setError(null);
        }}>{c.back}</button>}
        <button type="button" className={`button ${plan.destructive ? "destructive" : "primary"}`} disabled={!ready} onClick={() => void finish(start(plan, key.current))}>{c.apply}</button>
      </>
    )
    : <button className="button primary" disabled={!request}>{immediate ? c.tryAgain : reviewLabel ?? c.review}</button>;
  return (
    <TaskDialog
      title={(plan || finished) && sent ? sent.title : title}
      language={language}
      busy={busy}
      job={job}
      error={error}
      onClose={close}
      onSubmit={() => {
        if (!busy && !plan && !finished) void reviewFresh();
      }}
      actions={primary}
    >
      {problems.length > 0 && (
        <div className="desk-alert danger" role="alert">
          <p><strong>{problemsTitle ?? c.problems}</strong></p>
          <ul className="desk-problems">{problems.map((problem, index) => <li key={index}>{problem}</li>)}</ul>
        </div>
      )}
      {showsForm && <fieldset className="desk-fields" disabled={busy}>{children}</fieldset>}
      {plan && !finished && !ran && (
        <>
          <h3>{c.whatChanges}</h3>
          {sent?.preview}
          <AccessPreview access={plan.access} language={language} quiet={quiet} words={words} />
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
          {sent?.sureText && <Sure text={sent.sureText} checked={sure.unusual} onChange={(unusual) => setSure({ ...sure, unusual })} />}
          {number && (
            <label>
              <span>{c.typeNumber} <strong>{number}</strong></span>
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
          <p className="desk-alert ok" role="status">{sent?.done ?? c.done}</p>
          <OperationNotes result={finished} failed={false} language={language} />
        </>
      )}
    </TaskDialog>
  );
}

const NOTHING_AGREED = { losses: false, noServer: false, unusual: false };

function Sure({ text, checked, onChange }: { text: string; checked: boolean; onChange: (value: boolean) => void }) {
  return (
    <label className="desk-check">
      <input type="checkbox" checked={checked} onChange={(event) => onChange(event.target.checked)} />
      {text}
    </label>
  );
}

/**
 * A date or a number with ready values below it. The value is null while the field has nothing that can be
 * used, for example half of a date: an empty field alone never means "no end date" or "no limit".
 */
export function ChoiceField({ type, label, presets, options, value, problem, hint, onChange }: {
  type: "date" | "number";
  label: string;
  presets: string;
  options: [string, string][];
  value: string | null;
  /** What to do, when the value cannot be used. */
  problem?: string;
  hint?: string;
  onChange: (value: string | null) => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const read = () => {
    const field = input.current!;
    const next = field.value || (value === "" && !field.validity.badInput ? "" : null);
    if (next !== value) onChange(next);
  };
  return (
    <label>
      {label}
      <input ref={input} type={type} {...(type === "number" && { min: 1, step: 1 })} value={value ?? ""} onChange={read} onKeyUp={read} onBlur={read} />
      <Presets label={presets} value={value} options={options} onChoose={(next) => {
        // A half of a date stays in the field otherwise.
        input.current!.value = next;
        onChange(next);
      }} />
      {hint && <small>{hint}</small>}
      {problem && <small className="desk-field-problem" role="status">{problem}</small>}
    </label>
  );
}

/** Ready values next to a field. */
function Presets({ label, options, value, onChoose }: { label: string; options: [string, string][]; value: string | null; onChoose: (value: string) => void }) {
  return (
    <span className="desk-presets" role="group" aria-label={label}>
      {options.map(([key, text]) => (
        <button type="button" key={key} className={key === value ? "active" : ""} aria-pressed={key === value} onClick={() => onChoose(key)}>{text}</button>
      ))}
    </span>
  );
}

/** For whom a change is, above the fields of a dialog. */
export function For({ names, language }: { names: string[]; language: Language }) {
  return <div className="desk-names"><Names text={peopleCopy(language).forPeople} names={names} language={language} /></div>;
}
