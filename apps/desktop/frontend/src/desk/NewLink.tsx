import { useEffect, useRef, useState } from "react";
import type { Server } from "../api";
import { desk } from "./api";
import type { Job, Plan, Result } from "./api";
import { FailureDetail } from "./CopyDialog";
import { requestKey } from "./model";
import { newLinkNotes, newLinkRequest, newLinkResult, textForPerson } from "./newLinkModel";
import type { AddressChoice } from "./newLinkModel";
import { diagnosticCode } from "./operator";
import type { PanelHost } from "./panelJobs";
import { CopyButton, SharedAccess } from "./SharedAccess";
import { fill, messages, newLinkCopy } from "./strings";
import type { Language } from "./strings";
import { TaskDialog } from "./TaskDialog";
import { OperationFailure, useOperation } from "./useOperation";

/** Gives a person a new link: what stops, whether the address of the subscription stays, and what to send. */
export function NewLink({ username, servers, language, panel, onStarted, onClose }: {
  username: string;
  servers: Server[];
  language: Language;
  panel?: PanelHost;
  onStarted: (job?: Job) => void;
  onClose: () => void;
}) {
  const c = newLinkCopy(language);
  const [lang, setLang] = useState<Language>(language);
  const [again, setAgain] = useState(false);
  const [plan, setPlan] = useState<Plan | null>(null);
  /** Phones and codes of the subscription; null for a person without one. */
  const [losses, setLosses] = useState<{ phones: number; codes: number } | null>(null);
  const [address, setAddress] = useState<AddressChoice | undefined>();
  const [finished, setFinished] = useState<Result | null>(null);
  const key = useRef("");
  const { start, read, forget, job, busy, error } = useOperation(panel, onStarted);

  async function review(choice = address, another = again, words = lang) {
    forget();
    setPlan(null);
    const found = await read(async () => {
      try {
        return { plan: await desk.plan(newLinkRequest(username, words, choice, another)) };
      } catch (failure) {
        if (!String(failure).includes("ADDRESS_CHOICE_REQUIRED")) throw failure;
        // The plan of a new address says how many phones that touches. It is never started from here.
        return { losses: newLinkNotes((await desk.plan(newLinkRequest(username, words, "new", another))).access) };
      }
    });
    if (found?.losses) setLosses(found.losses);
    if (!found?.plan) return;
    key.current = requestKey();
    setPlan(found.plan);
  }
  useEffect(() => void review(), []);

  const notes = newLinkNotes(plan?.access);
  const failure = error instanceof OperationFailure ? error.result : undefined;
  // Some servers did not answer: the link is there, and the old one ends on them later.
  const outcome = finished ?? (newLinkResult(failure) ? failure! : null);
  const data = newLinkResult(outcome);
  const text = data ? textForPerson(data, outcome?.content) : "";
  const failed = error !== null && !busy;
  return (
    <TaskDialog
      title={fill(c.title, { name: username })}
      language={language}
      busy={busy}
      job={job}
      error={data ? null : error}
      onClose={onClose}
      actions={busy || outcome ? null : failed ? (
        <button type="button" className="button primary" onClick={() => void review()}>{c.tryAgain}</button>
      ) : (
        <button type="button" className="button destructive" disabled={!plan} onClick={() => {
          if (plan) void start(plan, key.current).then((result) => result && setFinished(result));
        }}>{notes.waits ? c.finish : c.make}</button>
      )}
    >
      {!outcome && !job && (
        <>
          <p>{c.what}</p>
          {losses && (
            <fieldset className="desk-choice desk-question" disabled={busy}>
              <legend>{c.question}</legend>
              {([["keep", c.keep, c.keepHint], ["new", c.fresh, fill(c.freshHint, losses)]] as const).map(([value, label, hint]) => (
                <label key={value}>
                  <input type="radio" name="address" checked={address === value} onChange={() => {
                    setAddress(value);
                    void review(value);
                  }} />
                  <span><strong>{label}</strong><small>{hint}</small></span>
                </label>
              ))}
            </fieldset>
          )}
          {notes.waits && <p className="desk-alert warn">{fill(c.waits, { servers: notes.waits.join(", ") })}</p>}
          {(notes.waits || again) && (
            <label className="desk-check">
              <input type="checkbox" checked={again} disabled={busy} onChange={(event) => {
                setAgain(event.target.checked);
                setAddress(undefined);
                setLosses(null);
                void review(undefined, event.target.checked);
              }} />
              {c.again}
            </label>
          )}
          {!losses && notes.ends && <p className="desk-alert warn">{fill(c.ends, { phones: notes.phones, codes: notes.codes })}</p>}
          {!losses && notes.stays && <p className="desk-alert">{c.stays}</p>}
          {notes.open.length > 0 && <p className="desk-alert">{fill(c.open, { servers: notes.open.join(", ") })}</p>}
          <label>
            {c.textLanguage}
            <select value={lang} disabled={busy} onChange={(event) => {
              const next = event.target.value as Language;
              setLang(next);
              if (plan) void review(address, again, next);
            }}>
              <option value="en">English</option>
              <option value="ru">Русский</option>
              <option value="zh">中文</option>
            </select>
          </label>
        </>
      )}
      {outcome && (
        <>
          <p className="desk-alert ok" role="status">{data?.sendLink ? c.doneSend : data?.message ? c.doneKeep : c.doneSaved}</p>
          {!!data?.waiting.length && <p className="desk-alert warn">{fill(c.waiting, { servers: data.waiting.join(", ") })}</p>}
          {error !== null && <FailureDetail code={diagnosticCode(error)} detail={failure?.text} label={messages(language).details} />}
          {!text && outcome.text && !error && <FailureDetail detail={outcome.text} label={messages(language).details} />}
          {data?.deliveryWaits && <p className="desk-alert warn">{c.deliveryWaits}</p>}
          {text && (
            <section className="desk-for-person" aria-label={c.forPerson}>
              <h3>{c.forPerson}</h3>
              <p className="desk-person-text">{text}</p>
              <CopyButton primary text={text} label={c.copyText} language={language} />
            </section>
          )}
          <SharedAccess result={outcome} servers={servers} language={language} />
        </>
      )}
    </TaskDialog>
  );
}
