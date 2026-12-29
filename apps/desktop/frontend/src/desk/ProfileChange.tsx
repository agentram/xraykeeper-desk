import { useState } from "react";
import { savedServer } from "../api";
import { Names } from "./AccessPreview";
import { AppliedChange, applyText, wayToApply } from "./AppliedChange";
import { PLAIN_XHTTP, isBlocked, isRelease, methodStates, portOf, profileEffect, profilesAfter, runningProfiles, undoSteps, withoutChange, withoutWaitingPorts } from "./profileModel";
import type { MethodAction } from "./profileModel";
import type { ServerTaskProps } from "./ServerSettings";
import { errorMessage, fill, methodsCopy, peopleCopy, profileName, reasonText } from "./strings";
import { usePlanNotes } from "./usePlanNotes";
import { useProfileLists, useProfiles } from "./useProfiles";

/**
 * Turns a connection method on or off, or makes it the default: shows what that does to people,
 * looks for the certificate, saves the change and applies it to the server.
 */
export function ProfileChange({ language, servers, server: name = "", profile = "", action: wanted, onNext, ...rest }: ServerTaskProps & { action: MethodAction["action"] }) {
  const c = methodsCopy(language);
  // The server as it was: the list of servers changes while the dialog works.
  const [server] = useState(() => servers.find((item) => item.name === name));
  const was = server?.profiles ?? [];
  const ports = server?.profilePorts;
  const before = useProfiles(was, ports);
  const state = server && before.profiles && methodStates(server, before.profiles).find((row) => row.profile.name === profile);
  // After a certificate the same method can be asked for again, and then it may have to take the place of another one.
  const action = state && (state.actions.find((item) => item.action === wanted) ??
    (wanted === "server.profile.enable" ? state.actions.find((item) => item.kind === "replace443") : undefined));
  const will = action ? profilesAfter(was, action.action, profile) : was;
  const after = useProfileLists([{ enabled: will, ports }]);
  const label = profileName(profile) === profile ? state?.profile.label ?? profile : profileName(profile);
  const nameOf = (id: string) => before.profiles?.find((row) => row.name === id && profileName(id) === id)?.label ?? profileName(id);
  const { deploys, targets } = wayToApply(server, servers);
  // Applying a pool leaves these waiting.
  const waitsFor = deploys === "server.ha-apply" ? [] : server?.waitsFor ?? [];
  const effect = server && action && after.current ? profileEffect(runningProfiles(server), after.profiles![0], will, waitsFor) : null;
  // New keys and other settings that wait come with the same deploy, and Core names the people.
  const { notes, error } = usePlanNotes(waitsFor.length ? { action: "deploy", values: {}, arguments: [name] } : null);
  // The same deploy brings the saved methods to the other servers of the pool.
  const others = !deploys ? [] : servers.filter((item) => item.name !== name && targets.includes(item.name) && item.deploy !== "current");
  const othersSaved = useProfileLists(others.map((item) => ({ enabled: item.profiles, ports: item.profilePorts })));
  const otherEffects = others.map((item, index) => ({ server: item.name, will: item.profiles, effect: othersSaved.current ? profileEffect(runningProfiles(item), withoutWaitingPorts(item, othersSaved.profiles![index]), item.profiles) : null }));
  const newDefault = action && action.action === "server.profile.switch" && !state!.primary;
  // The workspace needs the release already when one server has a method of it or of a later one.
  const needed = state?.enabled ? undefined : state?.release;
  const release = needed && servers.some((item) => item.profileOptions?.some((option) =>
    option.needsRelease && item.profiles.includes(option.name) && isRelease(option.needsRelease, needed))) ? undefined : needed;
  const startsPlain = [effect, ...otherEffects.map((other) => other.effect)].some((item) => item?.starts.includes(PLAIN_XHTTP));
  const turnsOnPlain = startsPlain || (profile === PLAIN_XHTTP && !!state && !state.enabled);

  async function restore() {
    const saved = await savedServer(name);
    const old = { profiles: was, primaryProfile: server!.primaryProfile };
    const primaryProfile = action!.action === "server.profile.switch" ? profile : old.primaryProfile;
    return undoSteps(withoutChange(saved, old, { profiles: will, primaryProfile }), saved)
      .map((next) => ({ action: next.action, values: {}, arguments: [name, next.profile] }));
  }
  const title = fill(wanted === "server.profile.disable" ? c.titleDisable : action?.kind === "makePrimary" ? c.titlePrimary : c.titleEnable, { name: label });
  return (
    <AppliedChange
      {...rest}
      language={language}
      servers={servers}
      server={name}
      profile={profile}
      was={server}
      onNext={onNext}
      title={title}
      go={action?.kind === "disable" ? c.goDisable : action?.kind === "makePrimary" ? c.goPrimary : c.goEnable}
      done={fill(action?.kind === "disable" ? c.doneDisable : action?.kind === "makePrimary" ? c.donePrimary : c.doneEnable, { name: label })}
      request={action ? { action: action.action, values: {}, arguments: [name, profile] } : null}
      ready={!!effect && othersSaved.current && (!waitsFor.length || notes !== null)}
      comesToo={waitsFor.length > 0}
      restore={restore}
      certificate={state?.notes.includes("needsCertificate") ? { missing: fill(c.noCertificate, { name: label }) } : undefined}
      portOwner={(port) => nameOf(after.profiles?.[0].find((row) => will.includes(row.name) && portOf(row) === port)?.name ?? profile)}
      instead={
        state && isBlocked(state, "XRAY_TOO_OLD") ? <button type="button" className="button primary" onClick={() => onNext("update.apply", name)}>{c.updateServer}</button>
        : state && isBlocked(state, "DOMAIN_REQUIRED") ? <button type="button" className="button primary" onClick={() => onNext("server.set-domain", name)}>{c.setDomain}</button>
        : null
      }
    >
      {(before.failed || after.failed || othersSaved.failed) && <p className="desk-alert warn" role="status">{c.unreadable}</p>}
      {error !== null && <p className="desk-alert danger" role="alert">{errorMessage(error, language)}</p>}
      {!action && state?.blocked.map((reason) => <p key={reason.code} className="desk-alert warn">{reasonText(reason, language)}</p>)}
      {effect && action && (
        <>
          <h3>{c.whatChanges}</h3>
          <ul className="desk-effects">
            {!effect.known && <li className="danger">{fill(c.effectUnknown, { names: will.map(nameOf).join(", ") })}</li>}
            {waitsFor.includes("keys") && <li className="danger">{c.keysToo}</li>}
            {effect.stops.map((id) => <li key={id} className="danger">{fill(c.effectStops, { name: nameOf(id) })}</li>)}
            {effect.moves.map((move) => <li key={move.name} className="danger">{fill(c.effectMoves, { ...move, name: nameOf(move.name) })}</li>)}
            {effect.keeps.length > 0 && <li>{effect.stops.length || effect.moves.length ? c.effectKeeps : c.effectKeepsAll}</li>}
            {effect.known && server!.deploy !== "never" && effect.starts.filter((id) => id !== profile).map((id) => <li key={id}>{fill(c.effectStarts, { name: nameOf(id) })}</li>)}
            {newDefault && <li>{fill(c.effectDefault, { name: label })}</li>}
            {(!effect.known || effect.stops.length > 0 || effect.moves.length > 0) && <li>{turnsOnPlain ? c.effectStoppedLinks : c.effectSubscriptions}</li>}
            {notes?.map((row) => {
              const text = row.code === "LINKS_UPDATE" ? peopleCopy(language).linksUpdate : row.code === "LINKS_END" ? peopleCopy(language).linksEnd : "";
              return text && <li key={row.code}><Names text={fill(text, { total: row.peopleTotal ?? 0 })} names={row.people ?? []} total={row.peopleTotal} language={language} /></li>;
            })}
            {effect.opens.map((port) => <li key={port}>{fill(c.effectOpens, { port })}</li>)}
            {!state!.enabled && !effect.stops.length && profile !== PLAIN_XHTTP && <li>{fill(c.effectNewLink, { name: label })}</li>}
            {turnsOnPlain && <li>{fill(c.effectNewLinkPlain, { name: nameOf(PLAIN_XHTTP) })}</li>}
          </ul>
          {release && <p className="desk-alert warn">{fill(c.noWayBack, { name: label, release })}</p>}
          {state!.notes.filter((note) => note !== "needsPort").map((note) => <p key={note} className="desk-method-note">{c[note]}</p>)}
          <p>{applyText(server!, servers, language)}</p>
          {deploys && server!.deploy === "pending" && <p>{c.effectPending}</p>}
          {otherEffects.map((other) => other.effect && (
            <div key={other.server}>
              <p>{fill(c.effectOther, { server: other.server })}</p>
              <ul className="desk-effects">
                {!other.effect.known && <li className="danger">{fill(c.effectUnknown, { names: other.will.map(nameOf).join(", ") })}</li>}
                {other.effect.stops.map((id) => <li key={id} className="danger">{fill(c.effectStops, { name: nameOf(id) })}</li>)}
                {other.effect.moves.map((move) => <li key={move.name} className="danger">{fill(c.effectMoves, { ...move, name: nameOf(move.name) })}</li>)}
                {other.effect.known && other.effect.starts.map((id) => <li key={id}>{fill(c.effectTurnsOn, { name: nameOf(id) })}</li>)}
                {other.effect.opens.map((port) => <li key={port}>{fill(c.effectOpens, { port })}</li>)}
              </ul>
            </div>
          ))}
        </>
      )}
    </AppliedChange>
  );
}
