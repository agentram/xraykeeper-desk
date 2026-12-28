import { useEffect, useState } from "react";
import type { ReactNode } from "react";
import { desk } from "./api";
import type { AccessNote, ActionRequest } from "./api";
import { Names } from "./AccessPreview";
import { AppliedChange, applyText, wayToApply } from "./AppliedChange";
import { accessNotes } from "./peopleModel";
import { HYSTERIA2, portOf, portProblem, randomPort, runningProfiles, sharedPort } from "./profileModel";
import type { CoreProfile } from "./profileModel";
import type { ServerTaskProps } from "./ServerSettings";
import { errorMessage, fill, methodsCopy, peopleCopy, profileName } from "./strings";
import { useProfiles } from "./useProfiles";

export type ServerChangeKind = "port" | "keys" | "obfuscation";

/** What Core says about people before the change; null until it answered. */
function usePlanNotes(request: ActionRequest | null) {
  const key = request ? JSON.stringify(request) : "";
  const [answer, setAnswer] = useState<{ notes: AccessNote[] | null; error: unknown }>({ notes: null, error: null });
  useEffect(() => {
    if (!key) return;
    let alive = true;
    // This plan is never started: the change makes one of its own.
    desk.plan(JSON.parse(key))
      .then((plan) => alive && setAnswer({ notes: accessNotes(plan.access), error: null }))
      .catch((error) => alive && setAnswer({ notes: null, error }));
    return () => {
      alive = false;
    };
  }, [key]);
  return answer;
}

/** Another port of a method, new keys of a server, or the obfuscation of Hysteria2 (its `profile` is "on" or "off"). */
export function ServerChange({ kind, ...props }: ServerTaskProps & { kind: ServerChangeKind }) {
  const { language, servers, server: name = "", profile: detail = "" } = props;
  const c = methodsCopy(language);
  const pc = peopleCopy(language);
  // The server as it was: the list of servers changes while the dialog works.
  const [server] = useState(() => servers.find((item) => item.name === name));
  const { profiles, failed } = useProfiles(server?.profiles ?? [], server?.profilePorts);
  const enabled = profiles?.filter((row) => server?.profiles.includes(row.name)) ?? [];
  const profile = kind === "port" ? enabled.find((row) => row.name === detail) : undefined;
  const [typed, setTyped] = useState<string | null>(null);
  const suggest = (row: CoreProfile) => String(randomPort([row.port, ...enabled.map((item) => item.port)]));
  // Websites that are not on 443 are most often on 8443.
  const main = profile?.network === "tcp" && profile.port === 443;
  useEffect(() => {
    if (profile && typed === null) setTyped(main && !enabled.some((row) => row.port === 8443) ? "8443" : suggest(profile));
  }, [profile]);

  const nameOf = (id: string) => profiles?.find((row) => row.name === id && profileName(id) === id)?.label ?? profileName(id);
  const on = detail === "on";
  const problem = profile && typed !== null ? portProblem(typed, profile, enabled) : null;
  const port = problem ? "" : (typed ?? "").trim();
  // New keys that wait already are only applied or taken back.
  const waits = kind === "keys" && !!server?.waitsFor?.includes("keys");
  const request: ActionRequest | null =
    !server ? null
    : kind === "keys" ? (waits ? null : { action: "server.rotate-keys", values: {}, arguments: [name] })
    : kind === "obfuscation" ? { action: "server.profile.obfuscation", values: {}, arguments: [name, detail] }
    : profile ? { action: "server.profile.port", values: {}, arguments: [name, profile.name, port || String(profile.port)] }
    : null;
  // The people are the same for every port.
  const { notes, error } = usePlanNotes(server && (kind !== "port" || profile)
    ? { action: request?.action ?? "server.rotate-keys", values: {}, arguments: kind === "port" ? [name, detail, "443"] : request?.arguments ?? [name] }
    : null);
  const note = (code: string) => notes?.find((row) => row.code === code);

  const restore = async (): Promise<ActionRequest[]> =>
    kind === "keys" ? [{ action: "server.rotate-keys", values: { cancel: "true" }, arguments: [name] }]
    : kind === "obfuscation" ? [{ action: "server.profile.obfuscation", values: {}, arguments: [name, on ? "off" : "on"] }]
    : [{ action: "server.profile.port", values: {}, arguments: [name, detail, String(profile!.port)] }];

  const running = server ? runningProfiles(server) : null;
  const moved = profile ? sharedPort(profile, enabled).map((row) => row.name) : [];
  const newPort = profile && port ? `${port}/${profile.network}` : "";
  const present = running?.find((row) => row.name === detail);
  const asNow = kind === "port" && !!present && portOf(present) === newPort;
  const touched = kind === "port" ? moved : kind === "obfuscation" ? [HYSTERIA2] : [];
  const { deploys, targets } = wayToApply(server, servers);
  const others = !deploys ? [] : servers.filter((item) => item.name !== name && targets.includes(item.name) && item.deploy !== "current");
  const updates = note("LINKS_UPDATE");
  const ends = note("LINKS_END");
  const release = note("WORKSPACE_RELEASE")?.release;

  const people = (row: AccessNote | undefined, text: string, more = "") => row && (
    <li className={row === ends ? "danger" : undefined}><Names text={`${fill(text, { total: row.peopleTotal ?? 0 })}${more && ` ${more}`}`} names={row.people ?? []} total={row.peopleTotal} language={language} /></li>
  );
  const words = {
    port: { title: fill(c.titlePort, { name: nameOf(detail) }), go: c.goPort, done: fill(c.donePort, { name: nameOf(detail), port: newPort }) },
    keys: { title: c.titleKeys, go: c.goKeys, done: c.doneKeys },
    obfuscation: on ? { title: c.titleObfuscationOn, go: c.goEnable, done: c.doneObfuscationOn } : { title: c.titleObfuscationOff, go: c.goDisable, done: c.doneObfuscationOff },
  }[kind];
  const problems = { number: c.portNumber, same: c.portSame, used: c.portUsed, taken: fill(c.portTaken, { name: problem?.kind === "taken" ? nameOf(problem.by) : "" }) };
  let first: ReactNode = null;
  if (kind === "port" && profile)
    first = (
      <>
        <label>
          {c.newPort}
          <input type="text" inputMode="numeric" autoComplete="off" value={typed ?? ""} aria-invalid={!!problem} aria-describedby="desk-port-hint" onChange={(event) => setTyped(event.target.value)} />
          <small id="desk-port-hint">{fill(main ? c.portNowMain : c.portNow, { port: profile.port })}</small>
        </label>
        {problem && <p className="desk-alert warn" role="status">{problems[problem.kind]}</p>}
        {!main && <div><button type="button" className="button" onClick={() => setTyped(suggest(profile))}>{c.anotherPort}</button></div>}
        {main && port !== "443" && <p className="desk-alert warn">{c.portMain}</p>}
      </>
    );
  else if (kind === "keys") first = <p>{waits ? c.keysWaitWhat : c.keysWhat}</p>;
  else if (kind === "obfuscation") first = <p>{on ? c.obfuscationWhat : c.obfuscationOffWhat}</p>;

  return (
    <AppliedChange
      {...props}
      was={server}
      title={words.title}
      go={words.go}
      done={words.done}
      request={request}
      ready={notes !== null && (kind !== "port" || !!port)}
      saved={waits}
      restore={restore}
      portOwner={() => nameOf(kind === "port" ? detail : HYSTERIA2)}
    >
      {failed && <p className="desk-alert warn" role="status">{c.unreadable}</p>}
      {error !== null && <p className="desk-alert danger" role="alert">{errorMessage(error, language)}</p>}
      {first}
      {server && notes && (kind !== "port" || port) && (
        <>
          <h3>{c.whatChanges}</h3>
          <ul className="desk-effects">
            {asNow ? <li>{c.portAsNow}</li> : (
              <>
                {touched.map((id) => <li key={id} className="danger">{fill(c.effectStops, { name: nameOf(id) })}</li>)}
                {touched.length > 0 && enabled.length > touched.length && <li>{c.effectKeeps}</li>}
                {people(updates, pc.linksUpdate, kind === "keys" ? c.untilKeys : c.untilMethod)}
                {people(ends, pc.linksEnd)}
                {!updates && !ends && <li>{c.linksNobody}</li>}
                {newPort && newPort !== "443/tcp" && <li>{fill(c.effectOpens, { port: newPort })}</li>}
              </>
            )}
          </ul>
          {kind === "obfuscation" && on && <p className="desk-alert warn">{c.obfuscationTunnel}</p>}
          {release && <p className="desk-alert warn">{fill(c.noWayBackChange, { release })}</p>}
          <p>{applyText(server, servers, language)}</p>
          {deploys && server.deploy === "pending" && !waits && <p>{c.effectPending}</p>}
          {others.map((item) => <p key={item.name}>{fill(c.effectOther, { server: item.name })}</p>)}
        </>
      )}
    </AppliedChange>
  );
}
