import { CopyButton } from "./SharedAccess";
import { messagesLine, monitorCommand, silenceTimes } from "./problemsModel";
import type { MonitorRow } from "./problemsModel";
import { fill, problemsCopy } from "./strings";
import type { Language } from "./strings";

/** A command of the terminal, for what Desk does not do itself. */
export function Command({ label, command, language }: { label?: string; command: string; language: Language }) {
  const c = problemsCopy(language);
  return (
    <div className="desk-command">
      {label && <small>{label}</small>}
      <div>
        <code>{command}</code>
        <CopyButton text={command} label={c.copyCommand} language={language} />
      </div>
    </div>
  );
}

/** How a server tells about its problems in Telegram. Nothing is shown before the server has answered. */
export function ServerMessages({ row, language, canChoose, onChoose }: {
  row: MonitorRow | undefined;
  language: Language;
  canChoose: (id: string) => boolean;
  onChoose: (id: string, values?: Record<string, string>) => void;
}) {
  const c = problemsCopy(language);
  if (!row) return null;
  const line = messagesLine(row, language);
  const bot = row.state === "works" && row.messages && row.messages.state !== "off";
  const times = { "1h": c.silence1h, "8h": c.silence8h, "24h": c.silence24h, "3d": c.silence3d, "7d": c.silence7d };
  const state = row.old_monitoring ? c.old : row.state === "off" ? c.off : row.state === "silent" ? c.silent : row.state === "unknown" ? c.unknown : "";
  return (
    <section className="desk-monitoring" aria-labelledby="desk-messages-title">
      <div className="desk-section-heading">
        <h3 id="desk-messages-title">{c.messagesTitle}</h3>
      </div>
      <div className="desk-monitoring-state">
        {state && <p>{fill(state, { server: row.server })}</p>}
        {line && (
          <>
            <p>
              <span className={`status-dot ${line.tone}`} aria-hidden="true" />
              {line.text}
            </p>
            {line.more && <small>{line.more}</small>}
          </>
        )}
        {bot && <p>{row.remote ? c.remoteOn : c.remoteOff}{row.links ? ` ${c.linksOn}` : ""}</p>}
        {bot && row.buttons_problem && <p className="desk-monitoring-failed">{c.pressesLost}</p>}
      </div>
      {bot && (
        <div className="desk-monitoring-actions">
          {canChoose("monitor.test") && <button className="button" onClick={() => onChoose("monitor.test")}>{c.test}</button>}
          {canChoose("monitor.mute") && (
            <>
              <select className="button" aria-label={c.silence} value="" onChange={(event) => onChoose("monitor.mute", { for: event.target.value })}>
                <option value="" disabled>{c.silence}</option>
                {silenceTimes.map((time) => <option key={time} value={time}>{times[time]}</option>)}
              </select>
              {row.messages?.muted_until && <button className="button" onClick={() => onChoose("monitor.mute", { end: "true" })}>{c.endSilence}</button>}
            </>
          )}
        </div>
      )}
      {row.old_monitoring && <Command command={monitorCommand("on", row.server)} language={language} />}
      {line?.connect && <Command label={c.connectBot} command={monitorCommand("bot")} language={language} />}
      {bot && !row.remote && <Command label={c.addRemote} command={monitorCommand("remote", row.server)} language={language} />}
      {bot && !row.links && <Command label={c.addLinks} command={monitorCommand("links", row.server)} language={language} />}
    </section>
  );
}
