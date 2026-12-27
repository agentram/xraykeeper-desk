import { useCallback, useEffect, useState } from "react";
import { releases } from "./api";
import type { ReleaseStatus } from "./api";
import { errorMessage, fill, messages, releaseCopy } from "./strings";
import type { Language } from "./strings";
import { TaskDialog } from "./TaskDialog";

const ASK_AGAIN = 60_000;

/** What the host knows about a newer version. Asking the host makes no request to anybody. */
export function useRelease() {
  const [status, setStatus] = useState<ReleaseStatus | null>(null);
  const refresh = useCallback(() => releases.status().then(setStatus).catch(() => {}), []);
  useEffect(() => {
    void refresh();
    const timer = setInterval(() => void refresh(), ASK_AGAIN);
    return () => clearInterval(timer);
  }, [refresh]);
  return { status, refresh };
}

const commands = { homebrew: "brew upgrade --cask xraykeeper-desk", scoop: "scoop update xraykeeper-desk" };

/** What is new and how to update, for the way that Desk came to this computer. */
export function ReleaseDialog({ status, version, language, onClose }: { status: ReleaseStatus; version: string; language: Language; onClose: () => void }) {
  const c = releaseCopy(language);
  const t = messages(language);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const command = status.installed === "homebrew" || status.installed === "scoop" ? commands[status.installed] : "";
  return (
    <TaskDialog
      title={fill(c.title, { version: status.latest ?? "" })}
      language={language}
      busy={false}
      error={error}
      onClose={onClose}
      actions={
        <button type="button" className="button primary" onClick={() => {
          setError(null);
          releases.open().catch(setError);
        }}>{c.open}</button>
      }
    >
      <p>{fill(c.you, { version })} {c.self}</p>
      {!!status.news?.length && (
        <>
          <h3>{c.news}</h3>
          <ul className="desk-effects">{status.news.map((item) => <li key={item} lang="en">{item}</li>)}</ul>
        </>
      )}
      <p className="desk-alert">{status.servers === "yes" ? c.serversYes : status.servers === "no" ? c.serversNo : c.serversUnknown}</p>
      <h3>{c.how}</h3>
      {command ? (
        <>
          <p>{status.installed === "homebrew" ? c.homebrew : c.scoop}</p>
          <div className="desk-release-command">
            <code>{command}</code>
            <button type="button" className="button" onClick={() => {
              navigator.clipboard.writeText(command).then(() => setCopied(true)).catch(() => {});
            }}>{copied ? t.copied : t.copy}</button>
          </div>
          <small>{c.packages}</small>
        </>
      ) : <p>{c.download}</p>}
      <p>{c.cli}</p>
    </TaskDialog>
  );
}

/** The choice in the settings. */
export function ReleaseSetting({ status, language, onChanged, onOpen }: { status: ReleaseStatus; language: Language; onChanged: () => void; onOpen: () => void }) {
  const c = releaseCopy(language);
  const [error, setError] = useState<unknown>(null);
  return (
    <section>
      <h3>{c.settings}</h3>
      <label className="desk-check">
        <input type="checkbox" checked={status.on} onChange={(event) => {
          setError(null);
          releases.configure(event.target.checked).catch(setError).finally(onChanged);
        }} />
        {c.check}
      </label>
      <p>{c.hint}</p>
      {error !== null && <p className="desk-alert danger" role="alert">{errorMessage(error, language)}</p>}
      {status.on && (status.latest ? <button className="button" onClick={onOpen}>{fill(c.note, { version: status.latest })}</button> : <p>{c.latest}</p>)}
    </section>
  );
}
