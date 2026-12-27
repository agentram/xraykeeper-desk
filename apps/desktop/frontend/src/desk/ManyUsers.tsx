import { useState } from "react";
import type { Group, Server, User } from "../api";
import type { Snapshot } from "./api";
import { Names } from "./AccessPreview";
import { ChangeDialog, For, Presets } from "./ChangeDialog";
import type { PeopleDialogProps } from "./ChangeDialog";
import { affectedNames, datesBefore, endedAlready, gigabytes, manyRequest, overLimit, stopsFor } from "./peopleModel";
import type { LimitChoice, ManyKind } from "./peopleModel";
import { fill, messages, peopleCopy, peopleCount, someNames, usersCopy } from "./strings";
import { expiryPresetsMonths, monthsFromNow, quotaPresetsGB } from "./usersModel";

/** One change for all selected people, with one preview. */
export function ManyUsers({ kind, people: chosen, groups, servers, snapshot, onNewGroup, onDone, ...frame }: PeopleDialogProps & {
  kind: ManyKind;
  people: User[];
  groups: Group[];
  servers: Server[];
  snapshot: Snapshot;
  /** Makes a group with these people instead. */
  onNewGroup: (names: string[]) => void;
  onDone: () => void;
}) {
  const { language } = frame;
  const c = peopleCopy(language);
  const u = usersCopy(language);
  // The list of users changes while the dialog works.
  const [people] = useState(chosen);
  const [date, setDate] = useState(monthsFromNow(1));
  const [limit, setLimit] = useState<LimitChoice>("own");
  const [gb, setGB] = useState(String(quotaPresetsGB[1]));
  const fits = groups.filter((group) => kind === "toGroup" || people.some((user) => user.groups?.includes(group.name)));
  const [group, setGroup] = useState(fits.length === 1 ? fits[0].name : "");
  const names = affectedNames(kind, people, group);
  const count = peopleCount(names.length || people.length, language);
  const title = { extend: c.titleExtend, limit: c.titleLimit, enable: c.titleEnable, disable: c.titleDisable, toGroup: c.titleToGroup, fromGroup: c.titleFromGroup, remove: c.titleRemove }[kind];
  const bytes = limit === "own" ? gigabytes(gb) : null;
  const before = datesBefore(people, date);
  const ended = endedAlready(people);
  const over = bytes ? overLimit(people, snapshot, bytes) : [];
  const line = (text: string, who: string[], danger = false) =>
    who.length > 0 && <li className={danger ? "danger" : ""}><Names text={text} names={who} language={language} /></li>;
  const effects = {
    extend: (
      <>
        <li>{date ? fill(c.effectDate, { date }) : c.effectNoDate}</li>
        {date && line(c.effectSooner, before.sooner, true)}
        {date && line(c.effectHadNone, before.hadNone, true)}
      </>
    ),
    limit: (
      <>
        <li>{limit === "own" ? fill(c.effectLimit, { gb }) : limit === "default" ? c.effectLimitDefault : c.effectLimitNone}</li>
        {line(c.effectOver, over, true)}
      </>
    ),
    enable: (
      <>
        {line(c.effectEnable, names.filter((name) => !ended.includes(name)))}
        {line(c.effectEnableEnded, ended, true)}
      </>
    ),
    disable: (
      <>
        {stopsFor(people, servers).map((row) => (
          <li key={row.serverId} className="danger"><Names text={c.effectDisable.replace("{server}", () => row.server)} names={row.people} language={language} /></li>
        ))}
        <li>{c.effectDisableKeeps}</li>
      </>
    ),
    toGroup: null,
    fromGroup: <li>{c.outWarning}</li>,
    remove: <li className="danger">{c.effectRemove}</li>,
  }[kind];
  return (
    <ChangeDialog
      {...frame}
      title={fill(title, { people: count })}
      request={manyRequest(kind, names, { date, limit, gb, group })}
      immediate={["enable", "disable", "remove"].includes(kind)}
      quiet={!["toGroup", "fromGroup"].includes(kind)}
      typed={kind === "remove" ? String(people.length) : undefined}
      preview={
        <>
          <For names={someNames(names, language)} language={language} />
          {effects && <ul className="desk-effects">{effects}</ul>}
        </>
      }
      onDone={onDone}
    >
      {names.length > 0 ? <For names={someNames(names, language)} language={language} /> : <p className="desk-alert" role="status">{c.nothingChanges}</p>}
      {kind === "extend" && (
        <label>
          {u.accessEnds}
          <input type="date" value={date} onChange={(event) => setDate(event.target.value)} />
          <Presets
            label={u.expiryPresets}
            value={date}
            options={[...expiryPresetsMonths.map((months): [string, string] => [monthsFromNow(months), u[`months${months}` as "months1"]]), ["", u.noEndDate]]}
            onChoose={setDate}
          />
          <small>{c.sameDate} {c.dateHint}</small>
        </label>
      )}
      {kind === "limit" && (
        <>
          <label>
            {c.limitKind}
            <select value={limit} onChange={(event) => setLimit(event.target.value as LimitChoice)}>
              <option value="own">{c.limitOwn}</option>
              <option value="default">{c.limitDefault}</option>
              <option value="none">{c.limitNone}</option>
            </select>
          </label>
          {limit === "own" && (
            <label>
              {c.limitGB}
              <input type="number" min="1" step="1" value={gb} onChange={(event) => setGB(event.target.value)} />
              <Presets label={u.quotaPresets} value={gb} options={quotaPresetsGB.map((n) => [String(n), fill(u.gigabytes, { n })])} onChoose={setGB} />
            </label>
          )}
        </>
      )}
      {(kind === "toGroup" || kind === "fromGroup") && (fits.length || kind === "toGroup" ? (
        <label>
          {c.chooseGroup}
          <select value={group} onChange={(event) => event.target.value === NEW ? onNewGroup(people.map((user) => user.username)) : setGroup(event.target.value)}>
            <option value="">{messages(language).choose}</option>
            {fits.map((item) => <option key={item.name}>{item.name}</option>)}
            {kind === "toGroup" && <option value={NEW}>{c.newGroup}</option>}
          </select>
          <small>{kind === "toGroup" ? c.groupsHint : c.outWarning}</small>
        </label>
      ) : <p className="desk-alert">{c.noCommonGroup}</p>)}
    </ChangeDialog>
  );
}

/** Not a possible name of a group. */
const NEW = ",";
