import { useEffect, useRef, useState } from "react";
import type { Group, Server, User } from "../api";
import type { Snapshot } from "./api";
import type { Language } from "./strings";
import { fill, messages, newLinkCopy, peopleCopy, peopleCount, serverCount, usersCopy } from "./strings";
import { accessState, bytes, closestQuota, connectedState, liveRows, timestamp } from "./model";
import { daysLeft, filterUsers, lastDay, userFilters } from "./usersModel";
import type { UserFilter } from "./usersModel";
import type { ManyKind } from "./peopleModel";
import { manyNetworks } from "./newLinkModel";
import { Signal, Empty } from "./primitives";

/** Rows that are drawn at first, and with each step further down. */
const PAGE = 100;

export function Users({
  language,
  users,
  servers,
  groups,
  group,
  onGroup,
  selected,
  onSelect,
  onMany,
  snapshot,
  onOpen,
  onAdd,
}: {
  language: Language;
  users: User[];
  servers: Server[];
  groups: Group[];
  /** The group whose people are shown; an empty name means people of no group. */
  group?: string;
  onGroup: (name?: string) => void;
  selected: ReadonlySet<string>;
  onSelect: (names: ReadonlySet<string>) => void;
  /** Absent when Core cannot change several people at once. */
  onMany?: (kind: ManyKind, people: User[]) => void;
  snapshot: Snapshot;
  onOpen: (user: User) => void;
  onAdd: () => void;
}) {
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<UserFilter>("all");
  const [shown, setShown] = useState(PAGE);
  const more = useRef<HTMLButtonElement>(null);
  const t = messages(language);
  const u = usersCopy(language);
  const c = peopleCopy(language);
  const label: Record<UserFilter, string> = {
    all: u.filterAll,
    online: u.filterOnline,
    attention: u.filterAttention,
    disabled: u.filterDisabled,
  };
  // The rest of a long list is drawn when somebody scrolls to its end.
  useEffect(() => {
    if (!more.current) return;
    const seen = new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting)) setShown((count) => count + PAGE);
    }, { rootMargin: "600px" });
    seen.observe(more.current);
    return () => seen.disconnect();
  });
  if (!users.length)
    return (
      <Empty
        title={t.noUsers}
        body={t.emptyUsers}
        action={t.addUser}
        onAction={onAdd}
      />
    );
  const { rows, counts } = filterUsers(users, snapshot, filter, query, Date.now(), groups.length ? group : undefined);
  // Somebody else can have removed a selected person.
  const chosen = users.filter((user) => selected.has(user.username));
  const inList = rows.filter((user) => selected.has(user.username)).length;
  const everybody = rows.length > 0 && inList === rows.length;
  const pick = (names: string[], on: boolean) => {
    const next = new Set(selected);
    for (const name of names) {
      if (on) next.add(name);
      else next.delete(name);
    }
    onSelect(next);
  };
  const many: [ManyKind, string][] = [
    ["extend", c.extend], ["limit", c.limit], ["enable", c.enable], ["disable", c.disable], ["toGroup", c.toGroup],
    ...(groups.length ? [["fromGroup", c.fromGroup] as [ManyKind, string]] : []), ["remove", c.remove],
  ];
  const ends = (user: User) => {
    const days = daysLeft(user);
    if (days === null) return { text: u.noEndDate, tone: "" };
    if (days < 0) return { text: u.ended, tone: "neutral" };
    if (days === 0) return { text: u.endsToday, tone: "warn" };
    return { text: days === 1 ? u.endsInOne : fill(u.endsIn, { n: days }), tone: days <= 7 ? "warn" : "" };
  };
  return (
    <section className="panel desk-users-panel">
      <div className="desk-table-toolbar">
        <div className="desk-filters" role="group" aria-label={u.filters}>
          {userFilters.map((name) => (
            <button
              key={name}
              className={filter === name ? "active" : ""}
              aria-pressed={filter === name}
              onClick={() => {
                setFilter(name);
                setShown(PAGE);
              }}
            >
              {label[name]}
              <span>{counts[name]}</span>
            </button>
          ))}
        </div>
        {groups.length > 0 && (
          <select
            aria-label={c.filterGroup}
            value={group === undefined ? "all" : `=${group}`}
            onChange={(event) => {
              onGroup(event.target.value === "all" ? undefined : event.target.value.slice(1));
              setShown(PAGE);
            }}
          >
            <option value="all">{c.filterEverybody}</option>
            {groups.map((item) => <option key={item.name} value={`=${item.name}`}>{item.name}</option>)}
            <option value="=">{c.filterNoGroup}</option>
          </select>
        )}
        <input
          type="search"
          aria-label={t.search}
          placeholder={t.search}
          value={query}
          onChange={(event) => {
            setQuery(event.target.value);
            setShown(PAGE);
          }}
        />
        <span>
          {rows.length} / {users.length}
        </span>
      </div>
      <div className="table-scroll">
        <table className="desk-table desk-users-table">
          <thead>
            <tr>
              {onMany && (
                <th className="desk-pick">
                  <input
                    type="checkbox"
                    aria-label={fill(c.selectAll, { n: rows.length })}
                    title={fill(c.selectAll, { n: rows.length })}
                    checked={everybody}
                    disabled={!rows.length}
                    ref={(box) => {
                      if (box) box.indeterminate = inList > 0 && !everybody;
                    }}
                    onChange={() => pick(rows.map((user) => user.username), !everybody)}
                  />
                </th>
              )}
              <th>{t.user}</th>
              <th>{t.access}</th>
              <th>{t.connected}</th>
              <th>{t.traffic}</th>
              <th>{t.remaining}</th>
              <th>{u.accessEnds}</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {rows.slice(0, shown).map((user) => {
              const networks = manyNetworks(snapshot, user.username);
              const live = liveRows(snapshot, user.username);
              const state = accessState(user, live, snapshot.running, snapshot.enabled);
              const online = connectedState(live, snapshot.running);
              const quota = closestQuota(live);
              const knownTraffic = live.filter((row) => row.usedBytes !== null);
              const traffic =
                knownTraffic.length === user.configuredNodes
                  ? knownTraffic.reduce((sum, row) => sum + row.usedBytes!, 0)
                  : null;
              return (
                <tr key={user.username} className={onMany && selected.has(user.username) ? "selected" : undefined}>
                  {onMany && (
                    <td className="desk-pick">
                      <input
                        type="checkbox"
                        aria-label={fill(c.select, { name: user.username })}
                        checked={selected.has(user.username)}
                        onChange={(event) => pick([user.username], event.target.checked)}
                      />
                    </td>
                  )}
                  <td>
                    <button
                      className="desk-person"
                      onClick={() => onOpen(user)}
                    >
                      <span aria-hidden>{user.username[0].toUpperCase()}</span>
                      <strong>{user.username}</strong>
                    </button>
                    <small>{[serverCount(user.configuredNodes, language), user.groups?.join(", ")].filter(Boolean).join(" · ")}</small>
                    {networks && <small className="desk-many-networks" title={fill(newLinkCopy(language).networksHint, { count: networks })}>{fill(newLinkCopy(language).networks, { count: networks })}</small>}
                  </td>
                  <td>
                    <Signal text={t[state.key]} tone={state.tone} />
                    <small>
                      {timestamp(
                        live
                          .map((row) => row.accessAt)
                          .filter(Boolean)
                          .sort()[0],
                      )}
                    </small>
                  </td>
                  <td>
                    <Signal
                      text={
                        online === true
                          ? t.connected
                          : online === false
                            ? t.disconnected
                            : t.unknown
                      }
                      tone={online === true ? "ok" : "neutral"}
                    />
                  </td>
                  <td>
                    <strong>{bytes(traffic)}</strong>
                    <small>{t.quotaWindow}</small>
                  </td>
                  <td>
                    <strong>
                      {live.length > 0 &&
                      live.every((row) => row.quotaEnabled === false)
                        ? t.unlimited
                        : bytes(quota?.remainingBytes)}
                    </strong>
                    {quota && (
                      <>
                        <progress
                          data-level={
                            quota.remainingBytes === 0
                              ? "danger"
                              : quota.remainingBytes! / quota.quotaBytes! < 0.1
                                ? "warn"
                                : "ok"
                          }
                          max={quota.quotaBytes!}
                          value={quota.usedBytes ?? 0}
                        />
                        <small>
                          {
                            servers.find(
                              (server) => server.id === quota.serverId,
                            )?.name
                          }{" "}
                          · {t.minRemaining}
                        </small>
                      </>
                    )}
                  </td>
                  <td>
                    <span className={`desk-ends ${ends(user).tone}`}>{ends(user).text}</span>
                    {user.earliestExpiry && <small>{lastDay(user)}</small>}
                  </td>
                  <td>
                    <button
                      className="text-button"
                      aria-label={`${t.viewUser} ${user.username}`}
                      onClick={() => onOpen(user)}
                    >
                      {t.details}
                    </button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        {rows.length > shown && (
          <button ref={more} className="button desk-more" onClick={() => setShown(shown + PAGE)}>{u.showMore}</button>
        )}
        {!rows.length && <p className="desk-panel-empty">{u.noMatches}</p>}
      </div>
      {onMany && chosen.length > 0 && (
        <div className="desk-many" role="region" aria-label={fill(c.selected, { people: peopleCount(chosen.length, language) })}>
          <p role="status">
            <strong>{fill(c.selected, { people: peopleCount(chosen.length, language) })}</strong>
            {chosen.length > inList && <small>{fill(c.selectedHidden, { n: chosen.length - inList })}</small>}
          </p>
          <div>
            {many.map(([kind, text]) => (
              <button key={kind} className={`button ${kind === "remove" ? "destructive" : ""}`} onClick={() => onMany(kind, chosen)}>{text}</button>
            ))}
            <button className="text-button" onClick={() => onSelect(new Set())}>{c.clear}</button>
          </div>
        </div>
      )}
    </section>
  );
}
