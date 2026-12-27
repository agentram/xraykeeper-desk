import { useState } from "react";
import type { Group, Server, User } from "../api";
import type { Snapshot } from "./api";
import { Names } from "./AccessPreview";
import { ChangeDialog, ChoiceField, For } from "./ChangeDialog";
import type { PeopleDialogProps } from "./ChangeDialog";
import { affectedNames, datesBefore, disableEffects, enableEffects, gigabytes, manyRequest, overLimit, switchedOff, turnsOn } from "./peopleModel";
import type { LimitChoice, ManyKind } from "./peopleModel";
import { fill, messages, peopleCopy, peopleCount, someNames, usersCopy } from "./strings";
import { expiryPresetsMonths, monthsFromNow, quotaPresetsGB } from "./usersModel";

/** One change for all selected people, with one preview. */
export function ManyUsers({ kind, people, groups, servers, snapshot, onNewGroup, onDone, ...frame }: PeopleDialogProps & {
  kind: ManyKind;
  people: User[];
  groups: Group[];
  servers: Server[];
  snapshot: Snapshot;
  /** Makes a group with these people instead. */
  onNewGroup: (names: string[]) => void;
  /** Gets the people who were changed. */
  onDone: (names: string[]) => void;
}) {
  const { language } = frame;
  const c = peopleCopy(language);
  const u = usersCopy(language);
  const [date, setDate] = useState<string | null>(monthsFromNow(1));
  const [limit, setLimit] = useState<LimitChoice>("own");
  const [gb, setGB] = useState<string | null>(String(quotaPresetsGB[1]));
  const [withOff, setWithOff] = useState(false);
  const fits = groups.filter((group) => kind === "toGroup" || people.some((user) => user.groups?.includes(group.name)));
  const [group, setGroup] = useState(fits.length === 1 ? fits[0].name : "");
  // A new end date turns access on again, also for people who were switched off on purpose.
  const off = kind === "extend" && date !== null && turnsOn(date) ? switchedOff(people) : [];
  const chosen = withOff || !off.length ? people : people.filter((user) => !off.includes(user.username));
  const names = affectedNames(kind, chosen, group);
  const count = peopleCount(names.length || people.length, language);
  const title = { extend: c.titleExtend, limit: c.titleLimit, enable: c.titleEnable, disable: c.titleDisable, toGroup: c.titleToGroup, fromGroup: c.titleFromGroup, remove: c.titleRemove }[kind];
  const bytes = limit === "own" ? gigabytes(gb) : null;
  const before = datesBefore(chosen, date ?? "");
  const usage = bytes ? overLimit(people, snapshot, bytes) : { over: [], unknown: [] };
  const on = enableEffects(people);
  const stop = disableEffects(people, servers);
  const line = (text: string, who: string[], danger = false) =>
    who.length > 0 && <li className={danger ? "danger" : ""}><Names text={text} names={who} language={language} /></li>;
  const effects = {
    extend: (
      <>
        <li>{date ? fill(c.effectDate, { date }) : c.effectNoDate}</li>
        {withOff ? line(c.effectOnAgain, off, true) : line(c.effectLeftOut, off)}
        {date !== null && turnsOn(date) && line(c.effectMaybeOn, on.noServer, true)}
        {date && line(c.effectSooner, before.sooner, true)}
        {date && line(c.effectHadNone, before.hadNone, true)}
        {date && line(c.effectDiffer, before.differ, true)}
      </>
    ),
    limit: (
      <>
        <li>{limit === "own" ? fill(c.effectLimit, { gb: gb ?? "" }) : limit === "default" ? c.effectLimitDefault : c.effectLimitNone}</li>
        {line(c.effectOver, usage.over, true)}
        {line(c.effectUnknown, usage.unknown)}
        {limit === "default" && <li>{c.effectDefaultUnchecked}</li>}
      </>
    ),
    enable: (
      <>
        {line(c.effectEnable, on.works)}
        {line(c.effectEnableAlready, on.already)}
        {line(c.effectEnableBlocked, on.blocked, true)}
        {line(c.effectEnableEnded, on.ended, true)}
        {line(c.effectNoServer, on.noServer, true)}
      </>
    ),
    disable: (
      <>
        {stop.servers.map((row) => (
          <li key={row.serverId} className="danger"><Names text={c.effectDisable.replace("{server}", () => row.server)} names={row.people} language={language} /></li>
        ))}
        {line(c.effectDisableOff, stop.off)}
        {line(c.effectDisableStopped, stop.stopped)}
        {line(c.effectNoServer, stop.noServer)}
        <li>{c.effectDisableKeeps}</li>
      </>
    ),
    toGroup: <li>{fill(c.effectGroup, { group })}</li>,
    fromGroup: <><li>{fill(c.effectGroup, { group })}</li><li>{c.outWarning}</li></>,
    remove: <li className="danger">{c.effectRemove}</li>,
  }[kind];
  return (
    <ChangeDialog
      {...frame}
      title={fill(title, { people: count })}
      request={manyRequest(kind, names, { date, limit, gb, group })}
      immediate={["enable", "disable", "remove"].includes(kind)}
      quiet={!["toGroup", "fromGroup"].includes(kind)}
      typed={kind === "remove" ? String(names.length) : undefined}
      preview={
        <>
          <For names={someNames(names, language)} language={language} />
          {effects && <ul className="desk-effects">{effects}</ul>}
        </>
      }
      onDone={() => onDone(names)}
    >
      {names.length > 0 ? <For names={someNames(names, language)} language={language} /> : !off.length && <p className="desk-alert" role="status">{c.nothingChanges}</p>}
      {kind === "extend" && (
        <>
          <ChoiceField
            type="date"
            label={u.accessEnds}
            presets={u.expiryPresets}
            options={[...expiryPresetsMonths.map((months): [string, string] => [monthsFromNow(months), u[`months${months}` as "months1"]]), ["", u.noEndDate]]}
            value={date}
            hint={`${c.sameDate} ${c.dateHint}`}
            problem={date === null ? c.chooseDate : ""}
            onChange={setDate}
          />
          {off.length > 0 && (
            <div className="desk-alert warn">
              <p><Names text={c.offNow} names={off} language={language} /></p>
              <label className="desk-check">
                <input type="checkbox" checked={withOff} onChange={(event) => setWithOff(event.target.checked)} />
                {c.withOff}
              </label>
            </div>
          )}
        </>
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
            <ChoiceField
              type="number"
              label={c.limitGB}
              presets={u.quotaPresets}
              options={quotaPresetsGB.map((n) => [String(n), fill(u.gigabytes, { n })])}
              value={gb}
              problem={bytes === null ? c.chooseGB : ""}
              onChange={setGB}
            />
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
