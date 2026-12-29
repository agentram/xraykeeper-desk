import { useRef, useState } from "react";
import type { ReactNode } from "react";
import type { Server } from "../api";
import type { ActionRequest, Job } from "./api";
import { asksToCompare, sendsSubscriptions } from "./copyModel";
import { HeldConfirm } from "./HeldSubscriptions";
import { OperationNotes } from "./OperationNotes";
import { asksForDeploy, changedServers, portNotes, profileWarnings } from "./profileModel";
import type { PortNote } from "./profileModel";
import type { ServerTaskProps } from "./ServerSettings";
import { cardAction, poolTargets } from "./serversModel";
import { operationNotes } from "./serverTasksModel";
import { fill, methodsCopy, serversCopy, serverTasksCopy } from "./strings";
import { TaskDialog } from "./TaskDialog";
import { OperationFailure, useOperation } from "./useOperation";

type Step = "review" | "certificate" | "save" | "warned" | "deploy" | "done" | "undo" | "stays" | "back" | "undone";

/**
 * How a saved change gets to a server. A server of a pool is applied through its entry, except for a change
 * that waits for the deploy of the server itself: `waiting` is true for one that is not saved yet.
 */
export function wayToApply(server: Server | undefined, servers: Server[], waiting = false) {
  const apply = server ? cardAction({ ...server, deploy: server.deploy === "never" ? "never" : "pending", waitsFor: waiting ? ["ports"] : server.waitsFor }, servers) : null;
  // The entry has to bring its pool up to date before it gets its own change.
  const poolFirst = waiting && apply?.id === "server.ha-apply";
  const deploys = apply?.kind === "apply" && apply.id && apply.via?.kind !== "entryFirst" && !poolFirst ? apply.id : null;
  const waits = apply?.kind === "apply" && !deploys ? apply.via?.entry ?? (poolFirst ? apply.target : "") : "";
  const targets = !apply ? [] : apply.id === "server.ha-apply" ? poolTargets(apply.target, servers) : [apply.target];
  return { apply, deploys, waits, targets };
}

/** What happens after the change is saved, in one sentence. */
export function applyText(server: Server, servers: Server[], language: ServerTaskProps["language"], waiting = false) {
  const c = methodsCopy(language);
  const { apply, deploys, waits } = wayToApply(server, servers, waiting);
  if (deploys) return apply!.id === "server.ha-apply" ? fill(c.effectPool, { entry: apply!.target }) : c.effectDeploy;
  return waits ? fill(c.effectWaits, { entry: waits }) : server.deploy === "never" ? c.effectNotInstalled : c.doneSaved;
}

/**
 * The dialog of a change that is saved and then applied to the server. Taking a change back also applies
 * the former settings, unless Core said that every server works again as before.
 */
export function AppliedChange({ language, servers, server: name = "", profile, was: server, held, panel, onStarted, onClose, onNext, title, go, done, request, ready, saved: savedBefore, waiting = false, comesToo = false, restore, certificate, portOwner, instead, children }: ServerTaskProps & {
  /** The server as it was when the dialog opened. */
  was: Server | undefined;
  title: string;
  /** The words of the button, and of the end. */
  go: string;
  done: string;
  /** What saves the change; null when there is nothing to do. */
  request: ActionRequest | null;
  /** False until the dialog could say what the change does. */
  ready: boolean;
  /** The change was saved earlier and only waits. */
  saved?: boolean;
  /** The change waits for the deploy of the server itself. */
  waiting?: boolean;
  /** Other keys, ports or obfuscation waited already. They come with the same deploy, and taking this change back leaves them. */
  comesToo?: boolean;
  /** The operations that take the saved change back; null when the server can have it already and nothing brings the former state back. */
  restore: () => Promise<ActionRequest[] | null>;
  /** Looks for the certificate before the change. */
  certificate?: { missing: string };
  /** The method that uses a port. */
  portOwner: (port: string) => string;
  /** The button of a dialog without a request. */
  instead?: ReactNode;
  children: ReactNode;
}) {
  const c = methodsCopy(language);
  const tasks = serverTasksCopy(language);
  const [step, setStep] = useState<Step>(savedBefore ? "warned" : "review");
  const [saved, setSaved] = useState("");
  const [applied, setApplied] = useState("");
  const [compared, setCompared] = useState(false);
  const [othersCame, setOthersCame] = useState(false);
  // Servers may have the change although the saved methods are as before.
  const changedBefore = useRef<string[]>([]);
  // A server that was changed from another computer. Core refuses to deploy to it, so it is not among the ones above.
  const outdatedBefore = useRef("");
  const { run, read, job, busy, error, setError, asked } = useOperation(panel, onStarted);

  const code = error instanceof Error ? error.message : "";
  const { apply, deploys, waits, targets } = wayToApply(server, servers, waiting);
  const failed = error !== null && !busy;
  const returned = operationNotes(error instanceof OperationFailure ? error.text : "", true).returned.map((item) => item.server);
  const present = servers.find((item) => item.name === name);
  // What the last deploy did, server by server. Without a job nobody knows whether it began, except when the person stopped it.
  const deployEnded = (step === "deploy" || step === "back") && failed && !asksToCompare(error);
  const steps: Job["steps"] = !deployEnded || code === "ACCESS_NOT_CONFIRMED" ? [] : job?.steps ?? targets.map((target) => ({ target: { id: "", name: target }, state: "unknown" }));
  const back = returned.filter((target) => servers.find((item) => item.name === target)?.deployed?.known !== false);
  const outdated = code === "STATE_OUTDATED" ? job?.steps.find((item) => item.code === code)?.target.name ?? name : outdatedBefore.current;
  const changed = changedServers(changedBefore.current, steps, step === "back", back, [name, apply?.target ?? ""]).filter((target) => target !== outdated);
  const undone = step === "undone" || (step === "back" && failed && !changed.length);
  const differs = changed.length > 0 || present?.deploy === "pending" || present?.deploy === "unknown";
  const mustCompare = deploys !== null && (asksToCompare(error) || (held !== "no" && sendsSubscriptions(deploys, targets, servers)));
  const missingCertificate = step === "certificate" && code.startsWith("CERTIFICATE_");
  const warnings = profileWarnings(saved);
  const notes = portNotes(saved);
  const closed = notes.filter((note) => note.state === "closed");

  async function deploy() {
    if (!deploys || !apply) {
      setStep("done");
      return;
    }
    changedBefore.current = changed;
    setStep("deploy");
    const result = await run({ action: deploys, values: {}, arguments: [apply.target] }, compared);
    if (!result) return;
    setApplied(result.text ?? "");
    setStep("done");
  }
  /** Brings the former methods to the servers that may have the change. */
  async function deployBack() {
    changedBefore.current = changed;
    outdatedBefore.current = outdated;
    if (comesToo && changed.includes(name)) setOthersCame(true);
    setStep("back");
    // Core refuses the whole pool because of one outdated server, but it deploys a server behind the entry alone.
    const alone = outdated && !changed.includes(apply!.target);
    for (const request of !changed.length ? [] : alone ? changed.map((target) => ({ action: "deploy", target })) : [{ action: deploys!, target: apply!.target }]) {
      const result = await run({ action: request.action, values: {}, arguments: [request.target] }, compared);
      if (!result) return;
      changedBefore.current = alone ? changedBefore.current.filter((target) => target !== request.target) : [];
      setApplied(result.text ?? "");
    }
    setStep("undone");
  }
  async function change() {
    if (!request) return;
    if (certificate) {
      setStep("certificate");
      // Without the yes to the terms this only looks: it gets nothing and changes nothing.
      if (!(await run({ action: "server.certificate", values: {}, arguments: [name] }))) return;
    }
    setStep("save");
    const result = await run(request);
    if (!result) return;
    setSaved(result.text ?? "");
    const stop = profileWarnings(result.text).some((line) => !(deploys && asksForDeploy(line)));
    if (stop || portNotes(result.text).some((note) => note.state === "closed")) setStep("warned");
    else await deploy();
  }
  async function undo() {
    changedBefore.current = changed;
    outdatedBefore.current = outdated;
    setStep("undo");
    const found = await read(async () => ({ requests: await restore() }));
    if (!found) return;
    const { requests } = found;
    if (!requests) {
      setStep("stays");
      return;
    }
    for (const next of requests) if (!(await run(next))) return;
    await deployBack();
  }

  const blocked = mustCompare && !compared;
  const toServer = <button type="button" className="button primary" onClick={() => onNext("server.show", name)}>{c.toMethods}</button>;
  const difference = <button type="button" className="button primary" onClick={() => onNext("server.take-over", outdated)}>{tasks.seeDifference}</button>;
  const undoButton = <button type="button" className="button" onClick={() => void undo()}>{c.undo}</button>;
  const portNote = ({ port, state: known }: PortNote) => {
    const owner = portOwner(port);
    return (
      <div key={port} className={`desk-alert ${known === "open" ? "" : "warn"}`}>
        {known === "closed" && <p>{fill(c.portClosed, { port, name: owner })}</p>}
        {known === "closed" && <code>ufw allow {port}</code>}
        <p>{fill(known === "unknown" ? c.portUnknown : c.portPanel, { port, name: owner })}</p>
      </div>
    );
  };
  return (
    <TaskDialog
      title={title}
      language={language}
      server={name}
      busy={busy}
      job={job}
      error={missingCertificate && code === "CERTIFICATE_TERMS_REQUIRED" ? null : error}
      asked={asked}
      onClose={onClose}
      actions={
        busy ? null
        : undone && outdated ? difference
        : step === "done" || undone ? (
          step === "done" && waits ? <button type="button" className="button primary" onClick={() => onNext("deploy", name)}>{tasks.applyNext}</button> : toServer
        )
        : missingCertificate ? <button type="button" className="button primary" onClick={() => onNext("server.certificate", name, profile)}>{tasks.certificateOffer}</button>
        : code === "STATE_OUTDATED" && step !== "back" && step !== "undo" ? <>{step === "deploy" && undoButton}{difference}</>
        : step === "stays" ? <button type="button" className="button primary" disabled={blocked} onClick={() => void deploy()}>{c.apply}</button>
        : step === "warned" ? <>{undoButton}<button type="button" className="button primary" disabled={blocked || (!!savedBefore && !ready)} onClick={() => void deploy()}>{deploys ? c.apply : tasks.applyNext}</button></>
        : step === "deploy" && failed ? <>{undoButton}<button type="button" className="button primary" disabled={blocked} onClick={() => void deploy()}>{c.tryAgain}</button></>
        : step === "back" ? <button type="button" className="button primary" disabled={blocked} onClick={() => void deployBack()}>{c.apply}</button>
        : step === "undo" && failed ? (
          <>
            <button type="button" className="button" onClick={() => onNext("server.show", name)}>{c.toMethods}</button>
            {differs && (outdated ? difference : <button type="button" className="button" onClick={() => onNext("deploy", name)}>{c.apply}</button>)}
            <button type="button" className="button primary" onClick={() => void undo()}>{c.tryAgain}</button>
          </>
        )
        : request ? (
          <button type="button" className="button primary" disabled={blocked || !ready} onClick={() => {
            setError(null);
            void change();
          }}>
            {deploys ? go : c.goSave}
          </button>
        )
        : instead ?? null
      }
    >
      {step === "review" || (step === "save" && failed) || (step === "certificate" && failed) ? (
        <>
          {missingCertificate ? <p className="desk-alert warn" role="status">{certificate?.missing}</p> : children}
        </>
      ) : step === "warned" ? (
        <>
          {savedBefore ? children : (
            <div className="desk-alert warn" role="status">
              <p><strong>{c.savedWarnings}</strong></p>
              {warnings.map((line) => <p key={line}>{line}</p>)}
            </div>
          )}
          {closed.map(portNote)}
        </>
      ) : (step === "deploy" || step === "back") && failed && !undone ? (
        <>
          <OperationNotes
            result={{ text: error instanceof OperationFailure ? error.text : "" }}
            failed
            language={language}
            onDeploy={(target) => onNext("deploy", target)}
          />
          <p className="desk-alert warn" role="status">
            {step === "back" ? fill(c.mayDiffer, { names: changed.join(", ") })
              : outdated ? [fill(c.outdated, { name: outdated }), changed.length && fill(c.changeStays, { names: changed.join(", ") })].filter(Boolean).join(" ")
              : c.deployFailed}
          </p>
        </>
      ) : step === "stays" ? (
        <p className="desk-alert warn" role="status">{c.cannotGoBack}</p>
      ) : step === "undo" && failed ? (
        <p className="desk-alert warn" role="status">{differs && !outdated ? `${c.undoFailed} ${c.undoDiffers}` : c.undoFailed}</p>
      ) : undone ? (
        <>
          <OperationNotes result={{ text: applied }} failed={false} language={language} onDeploy={(target) => onNext("deploy", target)} />
          <p className={`desk-alert ${outdated || othersCame ? "warn" : "ok"}`} role="status">{outdated ? fill(c.undoneOutdated, { name: outdated }) : othersCame ? c.undoneOthers : c.undone}</p>
        </>
      ) : step === "done" ? (
        <>
          <p className="desk-alert ok" role="status">
            {deploys ? done : c.doneSaved}
          </p>
          <OperationNotes result={{ text: applied }} failed={false} language={language} onDeploy={(target) => onNext("deploy", target)} />
          {apply?.via?.kind === "entryBlocks" && <p className="desk-alert warn">{fill(serversCopy(language).entryBlocks, { name: apply.via.entry })}</p>}
          {notes.map(portNote)}
        </>
      ) : !asked && (
        <>
          <p><strong>{{ certificate: c.stepCertificate, save: c.stepSave, deploy: c.stepDeploy, undo: c.stepUndo, back: c.stepBack }[step]}</strong></p>
          {step === "back" || (step === "undo" && changed.length > 0) ? <p>{c.keepOpenBack}</p> : step !== "undo" && deploys && <p>{c.keepOpen}</p>}
        </>
      )}
      {mustCompare && !busy && ["review", "warned", "deploy", "stays", "back"].includes(step) && (
        <HeldConfirm language={language} unknown={held !== "yes"} compared={compared} onCompared={setCompared} />
      )}
    </TaskDialog>
  );
}
