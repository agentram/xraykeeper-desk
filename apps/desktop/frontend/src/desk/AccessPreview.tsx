import type { AccessNote, PlanAccess } from "./api";
import { fill, newLinkCopy, peopleCopy, someNames } from "./strings";
import type { Language } from "./strings";
import { accessNotes } from "./peopleModel";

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

/** For access that is only turned off or on: nobody loses a server, and the links stay. */
export interface SwitchWords {
  lost: string;
  gained: string;
}

/** Who gets and who loses which server, and everything that Core warns about before a change. */
export function AccessPreview({ access, language, quiet = false, words, asked }: {
  access: PlanAccess | undefined;
  language: Language;
  /** Says nothing when nobody gets or loses a server. */
  quiet?: boolean;
  words?: SwitchWords;
  /** The code of a note that the dialog asks about by itself. */
  asked?: string;
}) {
  const c = peopleCopy(language);
  const { gains = [], losses = [], withoutServer = [], withoutServerTotal = 0 } = access ?? {};
  const notes = accessNotes(access).filter((note) => note.code !== asked);
  const off = [...new Set([...losses, ...gains].filter((row) => !row.inUse).map((row) => row.server))];
  const moves = losses.length + gains.length + withoutServerTotal > 0;
  if (quiet && !moves && !notes.length) return null;
  return (
    <>
      {(moves || !quiet) && (
        <ul className="desk-effects">
          {losses.map((row) => <li key={`-${row.serverId}`} className="danger"><Names text={(words?.lost ?? c.serverLost).replace("{server}", () => row.server)} names={row.people} total={row.total} language={language} /></li>)}
          {gains.map((row) => <li key={`+${row.serverId}`}><Names text={(words?.gained ?? c.serverGained).replace("{server}", () => row.server)} names={row.people} total={row.total} language={language} /></li>)}
          {off.map((server) => <li key={server}>{fill(c.serverOff, { server })}</li>)}
          {withoutServerTotal > 0 && <li className="danger"><strong><Names text={c.noServer} names={withoutServer} total={withoutServerTotal} language={language} /></strong></li>}
          {!moves && <li>{c.noAccessChange}</li>}
        </ul>
      )}
      {notes.map((note) => <Note key={note.text} note={note} language={language} />)}
    </>
  );
}

function Note({ note, language }: { note: AccessNote; language: Language }) {
  const c = peopleCopy(language);
  const { code, text, total = 0, changed = 0, people = [], servers = [] } = note;
  switch (code) {
    case "PEOPLE_COUNT":
      return changed < total && <p className="desk-alert">{changed ? fill(c.someChange, { total, changed }) : c.sameAlready}</p>;
    case "WORKSPACE_RELEASE":
      return <p className="desk-alert warn">{fill(c.release, { release: note.release ?? "" })}</p>;
    case "ACCESS_TURNED_ON":
      return <div className="desk-alert warn"><Names text={c.effectOnAgain} names={people} total={note.peopleTotal} language={language} /></div>;
    case "SERVER_WAITS":
      return <div className="desk-alert"><Names text={c.serverWaits} names={servers} language={language} /></div>;
    case "LINKS_UPDATE":
      return <div className="desk-alert warn"><Names text={fill(c.linksUpdate, { total: note.peopleTotal ?? 0 })} names={people} total={note.peopleTotal} language={language} /></div>;
    case "LINKS_END":
      return <div className="desk-alert warn"><Names text={fill(c.linksEnd, { total: note.peopleTotal ?? 0 })} names={people} total={note.peopleTotal} language={language} /></div>;
    case "ADDRESS_ENDS":
      return <p className="desk-alert warn">{fill(newLinkCopy(language).ends, { phones: note.phones ?? 0, codes: note.codes ?? 0 })}</p>;
    default:
      return <p className="desk-alert warn">{text}</p>;
  }
}
