import type { Group, Server } from "../api";
import type { GroupKind } from "./GroupDialog";
import { Flag } from "./primitives";
import { fill, peopleCopy, peopleCount } from "./strings";
import type { Language } from "./strings";

/** Who can use which servers, on the Users screen. Without groups it is one line. */
export function Groups({ groups, servers, language, onChange, onShow }: {
  groups: Group[];
  servers: Server[];
  language: Language;
  onChange: (kind: GroupKind, group?: Group) => void;
  /** Shows only the people of a group in the list. */
  onShow: (name: string) => void;
}) {
  const c = peopleCopy(language);
  const actions: [GroupKind, string][] = [["people", c.groupEditPeople], ["servers", c.groupEditServers], ["rename", c.groupRename], ["removeGroup", c.groupRemove]];
  return (
    <section className="panel desk-subscriptions desk-groups" aria-labelledby="desk-groups-title">
      <header>
        <div>
          <h2 id="desk-groups-title">{c.groups}</h2>
          <p>{groups.length ? c.groupsHint : c.groupsNone}</p>
        </div>
        <button className="button" onClick={() => onChange("make")}>{c.groupMake}</button>
      </header>
      {groups.length > 0 && (
        <div className="table-scroll">
          <table className="desk-table">
            <thead>
              <tr>
                <th>{c.chooseGroup}</th>
                <th>{c.groupServers}</th>
                <th>{c.groupPeople}</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {groups.map((group) => (
                <tr key={group.name}>
                  <th scope="row">{group.name}</th>
                  <td>
                    {group.servers.filter((server) => !server.follows).map((server, index) => (
                      <span key={server.serverId}>
                        {index > 0 && ", "}
                        <Flag country={servers.find((item) => item.id === server.serverId)?.country} />
                        {server.inUse ? server.name : fill(c.groupOff, { name: server.name })}
                      </span>
                    ))}
                    {!group.servers.length && <span className="desk-ends warn">{c.groupNoServers}</span>}
                  </td>
                  <td>
                    <button className="text-button" aria-label={fill(c.groupShow, { name: group.name })} onClick={() => onShow(group.name)}>
                      {peopleCount(group.peopleTotal, language)}
                    </button>
                  </td>
                  <td className="desk-group-actions">
                    {actions.map(([kind, action]) => (
                      <button key={kind} className="text-button" aria-label={fill(c.groupOf, { action, name: group.name })} onClick={() => onChange(kind, group)}>{action}</button>
                    ))}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
