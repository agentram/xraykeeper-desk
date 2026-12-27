import type { PlanAccess } from "./api";
import { fill, peopleCopy, someNames } from "./strings";
import type { Language } from "./strings";
import { changedPeople, releaseNote } from "./peopleModel";

/** Names in one line; the whole of a long list opens below it. */
export function Names({ text, names, total = names.length, language }: { text: string; names: string[]; total?: number; language: Language }) {
  const all = someNames(names, language, total, names.length);
  const short = someNames(names, language, total);
  return (
    <>
      {fill(text, { names: short })}
      {short !== all && (
        <details>
          <summary>{peopleCopy(language).showNames}</summary>
          <p>{all}</p>
        </details>
      )}
    </>
  );
}

/** Who gets and who loses which server, and everything that Core warns about before a change. */
export function AccessPreview({ access, language, quiet = false }: {
  access: PlanAccess | undefined;
  language: Language;
  /** Says nothing when nobody gets or loses a server. */
  quiet?: boolean;
}) {
  const c = peopleCopy(language);
  const { gains = [], losses = [], withoutServer = [], withoutServerTotal = 0, notes = [] } = access ?? {};
  const off = [...new Set([...losses, ...gains].filter((row) => !row.inUse).map((row) => row.server))];
  const count = changedPeople(access);
  const moves = losses.length + gains.length + withoutServerTotal > 0;
  if (quiet && !moves && !notes.length) return null;
  return (
    <>
      {(moves || !quiet) && (
        <ul className="desk-effects">
          {losses.map((row) => <li key={`-${row.serverId}`} className="danger"><Names text={c.serverLost.replace("{server}", () => row.server)} names={row.people} total={row.total} language={language} /></li>)}
          {gains.map((row) => <li key={`+${row.serverId}`}><Names text={c.serverGained.replace("{server}", () => row.server)} names={row.people} total={row.total} language={language} /></li>)}
          {off.map((server) => <li key={server}>{fill(c.serverOff, { server })}</li>)}
          {withoutServerTotal > 0 && <li className="danger"><strong><Names text={c.noServer} names={withoutServer} total={withoutServerTotal} language={language} /></strong></li>}
          {!moves && <li>{c.noAccessChange}</li>}
        </ul>
      )}
      {notes.map((note) => {
        const release = releaseNote(note);
        if (release) return <p key={note} className="desk-alert warn">{fill(c.release, { release })}</p>;
        if (count && /^\d+ users? in the list, /.test(note))
          return count.changed < count.total && <p key={note} className="desk-alert">{count.changed ? fill(c.someChange, count) : c.nothingChanges}</p>;
        return <p key={note} className="desk-alert warn">{note}</p>;
      })}
    </>
  );
}
