import { useState } from "react";
import type { Group, Server, User } from "../api";
import type { ActionRequest } from "./api";
import { ChangeDialog } from "./ChangeDialog";
import type { PeopleDialogProps } from "./ChangeDialog";
import { difference, groupNameProblem, groupServers, groupValues, nameList } from "./peopleModel";
import { fill, peopleCopy, peopleCount } from "./strings";
import type { Language } from "./strings";

export type GroupKind = "make" | "servers" | "people" | "rename" | "removeGroup";

/** Makes a group or changes its name, servers or people. Each is one change with its own preview. */
export function GroupDialog({ kind, group, people = [], groups, servers, users, onDone, ...frame }: PeopleDialogProps & {
  kind: GroupKind;
  /** The group to change; none for a new one. */
  group?: Group;
  /** Who is chosen for a new group. */
  people?: string[];
  groups: Group[];
  servers: Server[];
  users: User[];
  /** Gets the people of the group. */
  onDone?: (names: string[]) => void;
}) {
  const { language } = frame;
  const c = peopleCopy(language);
  // The group as it was when the dialog opened.
  const [before] = useState(() => ({
    name: group?.name ?? "",
    servers: group?.servers.filter((server) => !server.follows).map((server) => server.name) ?? [],
    people: group ? users.filter((user) => user.groups?.includes(group.name)).map((user) => user.username) : [],
  }));
  const [name, setName] = useState(before.name);
  const [chosenServers, setServers] = useState<ReadonlySet<string>>(new Set(before.servers));
  const [chosenPeople, setPeople] = useState<ReadonlySet<string>>(new Set(group ? before.people : people));
  const problem = groupNameProblem(name, groups, before.name);
  const title = { make: c.titleMake, servers: c.titleServers, people: c.titlePeople, rename: c.titleRename, removeGroup: c.titleRemoveGroup }[kind];
  const change = kind === "servers" ? difference(before.servers, chosenServers) : difference(before.people, chosenPeople);
  function request(): ActionRequest | null {
    const next = name.trim();
    switch (kind) {
      case "make": {
        if (!next || problem) return null;
        const values: Record<string, string> = {};
        if (chosenServers.size) values.servers = nameList([...chosenServers]);
        if (chosenPeople.size) values.users = nameList([...chosenPeople]);
        return { action: "group.create", values, arguments: [next] };
      }
      case "rename":
        return next && !problem && next !== before.name ? { action: "group.rename", values: {}, arguments: [before.name, next] } : null;
      case "removeGroup":
        return { action: "group.remove", values: {}, arguments: [before.name] };
      default:
        return change.add.length || change.remove.length ? { action: kind === "servers" ? "group.servers" : "group.users", values: groupValues(change), arguments: [before.name] } : null;
    }
  }
  const warning = kind === "removeGroup" ? c.removeWarning : kind === "people" && change.remove.length ? c.outWarning : kind === "rename" ? c.renameHint : "";
  return (
    <ChangeDialog
      {...frame}
      title={fill(title, { name: before.name })}
      request={request()}
      immediate={kind === "removeGroup"}
      quiet={kind === "rename"}
      preview={
        <>
          {kind === "rename" && <p><strong>{before.name}</strong> → <strong>{name.trim()}</strong></p>}
          {warning && <p>{warning}</p>}
        </>
      }
      onDone={() => onDone?.([...chosenPeople])}
    >
      <p>{kind === "rename" ? c.renameHint : c.groupsHint}</p>
      {(kind === "make" || kind === "rename") && (
        <label>
          {c.groupName}
          <input type="text" value={name} autoComplete="off" onChange={(event) => setName(event.target.value)} />
          {problem && <small className="desk-field-problem" role="status">{{ characters: c.nameCharacters, long: c.nameLong, exists: c.nameExists }[problem]}</small>}
        </label>
      )}
      {(kind === "make" || kind === "servers") && (
        <fieldset className="desk-choice">
          <legend>{c.chooseServers}</legend>
          {groupServers(servers, before.servers).map(({ server, follows, behind }) => (
            <Choice key={server.id} name={server.name} chosen={chosenServers} onChange={setServers}
              hint={behind.length ? fill(c.behind, { names: behind.map((item) => item.name).join(", ") }) : follows.length ? fill(c.follows, { names: follows.map((item) => item.name).join(", ") }) : ""}
              text={server.enabled ? server.name : fill(c.groupOff, { name: server.name })} />
          ))}
          {!chosenServers.size && <small>{c.emptyGroup}</small>}
        </fieldset>
      )}
      {(kind === "make" || kind === "people") && <PeopleChoice users={users} chosen={chosenPeople} onChange={setPeople} language={language} />}
    </ChangeDialog>
  );
}

function Choice({ name, text = name, hint, chosen, onChange }: {
  name: string;
  text?: string;
  hint?: string;
  chosen: ReadonlySet<string>;
  onChange: (chosen: ReadonlySet<string>) => void;
}) {
  return (
    <label className="desk-check">
      <input
        type="checkbox"
        checked={chosen.has(name)}
        onChange={(event) => {
          const next = new Set(chosen);
          if (event.target.checked) next.add(name);
          else next.delete(name);
          onChange(next);
        }}
      />
      <span>{text}{hint && <small> {hint}</small>}</span>
    </label>
  );
}

/** Drawn at once; the search finds the others. */
const MOST = 100;

function PeopleChoice({ users, chosen, onChange, language }: {
  users: User[];
  chosen: ReadonlySet<string>;
  onChange: (chosen: ReadonlySet<string>) => void;
  language: Language;
}) {
  const c = peopleCopy(language);
  const [query, setQuery] = useState("");
  // Who was chosen when the dialog opened comes first and keeps the place.
  const [order] = useState(() => [...users].sort((a, b) => Number(chosen.has(b.username)) - Number(chosen.has(a.username))).map((user) => user.username));
  const needle = query.trim().toLowerCase();
  const found = needle ? order.filter((name) => name.toLowerCase().includes(needle)) : order;
  return (
    <fieldset className="desk-choice">
      <legend>{c.choosePeople}</legend>
      <input type="search" aria-label={c.findPeople} placeholder={c.findPeople} value={query} onChange={(event) => setQuery(event.target.value)} />
      <small role="status">{fill(c.chosen, { people: peopleCount(chosen.size, language) })}</small>
      <div>
        {found.slice(0, MOST).map((name) => <Choice key={name} name={name} chosen={chosen} onChange={onChange} />)}
        {!found.length && <small>{c.noPeople}</small>}
        {found.length > MOST && <small>{fill(c.morePeople, { n: found.length - MOST })}</small>}
      </div>
    </fieldset>
  );
}
