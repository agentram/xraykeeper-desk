import { useMemo, useState } from "react";
import type { Group } from "../api";
import { ChangeDialog, Presets } from "./ChangeDialog";
import type { PeopleDialogProps } from "./ChangeDialog";
import { MAX_LIST, gigabytes, nameList, readPeople } from "./peopleModel";
import { fill, peopleCopy, peopleCount, someNames, usersCopy } from "./strings";
import { expiryPresetsMonths, monthsFromNow, quotaPresetsGB } from "./usersModel";

/** Adds people from a pasted list or a CSV file. Every problem of the list is shown before anybody is added. */
export function AddPeople({ groups, ...frame }: PeopleDialogProps & { groups: Group[] }) {
  const { language } = frame;
  const c = peopleCopy(language);
  const u = usersCopy(language);
  const [text, setText] = useState("");
  const [unreadable, setUnreadable] = useState(false);
  const [date, setDate] = useState("");
  const [gb, setGB] = useState("");
  const [group, setGroup] = useState("");
  const [tooBig, setTooBig] = useState(false);
  const list = useMemo(() => readPeople(text), [text]);
  const tooLong = tooBig || new TextEncoder().encode(list.csv).length > MAX_LIST;
  const bytes = gb ? gigabytes(gb) : 0;
  const past = date !== "" && Date.parse(`${date}T00:00:00Z`) <= Date.now();
  const count = peopleCount(list.count, language);
  const values: Record<string, string> = { people: list.csv };
  if (date) values.expiry = date;
  if (bytes) values["quota-bytes"] = String(bytes);
  if (group) values.group = nameList([group]);
  async function choose(file: File | undefined) {
    if (!file) return;
    setUnreadable(false);
    setTooBig(file.size > MAX_LIST);
    try {
      setText(file.size > MAX_LIST ? "" : await file.text());
    } catch {
      setUnreadable(true);
    }
  }
  return (
    <ChangeDialog
      {...frame}
      title={c.addTitle}
      request={list.count && !tooLong && bytes !== null && !past ? { action: "user.many.add", values, arguments: [] } : null}
      lines={list.lines}
      reviewLabel={c.addReview}
      problemsTitle={c.addProblems}
      preview={
        <ul className="desk-effects">
          <li>{fill(c.addEffect, { people: count, names: someNames(list.names, language) })}</li>
        </ul>
      }
      done={fill(c.addDone, { people: count })}
    >
      <p>{c.addIntro}</p>
      <label>
        {c.addList}
        <textarea rows={8} value={text} spellCheck={false} placeholder={"anna\nboris"} onChange={(event) => {
          setTooBig(false);
          setText(event.target.value);
        }} />
        {tooLong ? <small className="desk-field-problem" role="status">{c.addTooLong}</small> : list.count > 0 && <small role="status">{fill(c.addCount, { people: count })}</small>}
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
        {unreadable && <small className="desk-field-problem" role="status">{c.addUnreadable}</small>}
      </label>
      <details>
        <summary>{c.addColumns}</summary>
        <p>{c.addColumnsText}</p>
      </details>
      <label>
        {c.addExpiry}
        <input type="date" value={date} onChange={(event) => setDate(event.target.value)} />
        <Presets
          label={u.expiryPresets}
          value={date}
          options={[["", u.noEndDate], ...expiryPresetsMonths.map((months): [string, string] => [monthsFromNow(months), u[`months${months}` as "months1"]])]}
          onChoose={setDate}
        />
        {past && <small className="desk-field-problem" role="status">{c.dateHint}</small>}
      </label>
      <label>
        {c.addLimit}
        <input type="number" min="1" step="1" value={gb} onChange={(event) => setGB(event.target.value)} />
        <Presets label={u.quotaPresets} value={gb} options={[["", u.serverDefault], ...quotaPresetsGB.map((n): [string, string] => [String(n), fill(u.gigabytes, { n })])]} onChoose={setGB} />
      </label>
      {groups.length > 0 && (
        <label>
          {c.addGroup}
          <select value={group} onChange={(event) => setGroup(event.target.value)}>
            <option value="">{c.addNoGroup}</option>
            {groups.map((item) => <option key={item.name}>{item.name}</option>)}
          </select>
        </label>
      )}
    </ChangeDialog>
  );
}
