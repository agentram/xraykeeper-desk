import { useMemo, useState } from "react";
import type { Group } from "../api";
import { Names } from "./AccessPreview";
import { ChangeDialog, ChoiceField } from "./ChangeDialog";
import type { PeopleDialogProps } from "./ChangeDialog";
import { MAX_LIST, decodeList, gigabytes, limitRange, nameList, readPeople } from "./peopleModel";
import { fill, peopleCopy, peopleCount, usersCopy } from "./strings";
import { endOfDay, expiryPresetsMonths, monthsFromNow, quotaPresetsGB } from "./usersModel";

/** Adds people from a pasted list or a CSV file. Every problem of the list is shown before anybody is added. */
export function AddPeople({ groups, ...frame }: PeopleDialogProps & { groups: Group[] }) {
  const { language } = frame;
  const c = peopleCopy(language);
  const u = usersCopy(language);
  const [text, setText] = useState("");
  const [unreadable, setUnreadable] = useState("");
  const [reading, setReading] = useState(false);
  const [date, setDate] = useState<string | null>("");
  const [gb, setGB] = useState<string | null>("");
  const [group, setGroup] = useState("");
  const [tooBig, setTooBig] = useState(false);
  const list = useMemo(() => readPeople(text), [text]);
  const range = useMemo(() => limitRange(list.limits, language), [list, language]);
  const tooLong = tooBig || new TextEncoder().encode(list.csv).length > MAX_LIST;
  const bytes = gb === "" ? 0 : gigabytes(gb);
  const past = !!date && endOfDay(date) <= Date.now();
  const count = peopleCount(list.count, language);
  const values: Record<string, string> = { people: list.csv };
  if (date) values.expiry = date;
  if (bytes) values["quota-bytes"] = String(bytes);
  if (group) values.group = nameList([group]);
  async function choose(file: File | undefined) {
    if (!file) return;
    // UTF-16 takes twice the place of the list that goes to Core.
    const big = file.size > 2 * MAX_LIST;
    setUnreadable("");
    setTooBig(big);
    setText("");
    if (big) return;
    setReading(true);
    try {
      const found = decodeList(new Uint8Array(await file.arrayBuffer()));
      if (found === null) setUnreadable(c.addEncoding);
      else setText(found);
    } catch {
      setUnreadable(c.addUnreadable);
    } finally {
      setReading(false);
    }
  }
  const own = (n: number, text: string) => n > 0 && <li>{fill(text, { people: peopleCount(n, language) })}</li>;
  const common = (n: number) => !list.readable || n < list.count;
  return (
    <ChangeDialog
      {...frame}
      title={c.addTitle}
      request={(list.count || !list.readable) && !reading && !tooLong && date !== null && bytes !== null && !past ? { action: "user.many.add", values, arguments: [] } : null}
      lines={list.lines}
      reviewLabel={c.addReview}
      problemsTitle={c.addProblems}
      sureText={range.low.length ? c.sureLow : undefined}
      preview={
        <ul className="desk-effects">
          <li><Names text={c.addEffect.replace("{people}", () => count)} names={list.names} language={language} /></li>
          {common(list.own.expiry) && <li>{date ? fill(c.effectDate, { date }) : c.effectNoDate}</li>}
          {own(list.own.expiry, c.ownDate)}
          {common(list.own["quota-bytes"]) && <li>{gb ? fill(c.effectLimit, { gb }) : c.effectLimitDefault}</li>}
          {own(list.own["quota-bytes"], c.ownLimit)}
          {range.least && <li>{range.least === range.most ? fill(c.ownOneLimit, { gb: range.least }) : fill(c.ownLimits, { least: range.least, most: range.most })}</li>}
          {range.low.length > 0 && <li className="danger"><Names text={c.lowLimits} names={range.low} language={language} /></li>}
          {common(list.own.group) && (group || groups.length > 0) && <li>{group ? fill(c.effectGroup, { group }) : c.addNoGroup}</li>}
          {own(list.own.group, c.ownGroup)}
        </ul>
      }
      done={fill(c.addDone, { people: count })}
    >
      <p>{c.addIntro}</p>
      <label>
        {c.addList}
        <textarea rows={8} value={text} spellCheck={false} placeholder={"anna\nboris"} onChange={(event) => {
          setTooBig(false);
          setUnreadable("");
          setText(event.target.value);
        }} />
        {tooLong ? <small className="desk-field-problem" role="status">{c.addTooLong}</small> : list.count > 0 && <small role="status">{fill(c.addCount, { people: count })}</small>}
        {!tooLong && (list.heading || list.names[0]) && <small>{list.heading ? fill(c.addHeading, { name: list.heading }) : fill(c.addFirst, { name: list.names[0] })}</small>}
      </label>
      <label>
        {c.addFile}
        <input
          type="file"
          accept=".csv,.txt,text/csv,text/plain"
          onChange={(event) => {
            void choose(event.target.files?.[0]);
            event.target.value = "";
          }}
        />
        {unreadable && <small className="desk-field-problem" role="status">{unreadable}</small>}
      </label>
      <details>
        <summary>{c.addColumns}</summary>
        <p>{c.addColumnsText}</p>
      </details>
      <ChoiceField
        type="date"
        label={c.addExpiry}
        presets={u.expiryPresets}
        options={[["", u.noEndDate], ...expiryPresetsMonths.map((months): [string, string] => [monthsFromNow(months), u[`months${months}` as "months1"]])]}
        value={date}
        problem={date === null ? c.chooseDate : past ? c.dateHint : ""}
        onChange={setDate}
      />
      <ChoiceField
        type="number"
        label={c.addLimit}
        presets={u.quotaPresets}
        options={[["", u.serverDefault], ...quotaPresetsGB.map((n): [string, string] => [String(n), fill(u.gigabytes, { n })])]}
        value={gb}
        problem={bytes === null ? c.chooseLimit : ""}
        onChange={setGB}
      />
      {(groups.length > 0 || group) && (
        <label>
          {c.addGroup}
          <select value={group} onChange={(event) => setGroup(event.target.value)}>
            <option value="">{c.addNoGroup}</option>
            {groups.map((item) => <option key={item.name}>{item.name}</option>)}
            {/* A group that is gone stays chosen, and Core says so. */}
            {group && !groups.some((item) => item.name === group) && <option>{group}</option>}
          </select>
        </label>
      )}
    </ChangeDialog>
  );
}
