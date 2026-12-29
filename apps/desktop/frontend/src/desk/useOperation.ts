import { useEffect, useRef, useState } from "react";
import { useAccessQuestion } from "./AccessQuestion";
import { desk } from "./api";
import type { ActionRequest, Job, Plan, Result } from "./api";
import { requestKey } from "./model";
import type { PanelHost } from "./panelJobs";
import { usePanelJobs } from "./usePanelJobs";

/** An operation that ended without success, with the lines that it printed. */
export class OperationFailure extends Error {
  constructor(code: string, readonly text: string, readonly result?: Result) {
    super(code);
  }
}

/**
 * Runs an operation from a small dialog: plan, start, wait and read the result. The dialog has
 * asked the person before it calls run for something that changes a server. When the plan also changes
 * who can use a server, the hook asks about that: the dialog shows `asked`, and only a yes starts the plan.
 */
export function useOperation(panel: PanelHost | undefined, onStarted: (job?: Job) => void) {
  const shown = usePanelJobs(panel);
  const { asked, confirm } = useAccessQuestion();
  const alive = useRef(true);
  /** Set at once, while `busy` reaches the buttons with the next picture: a second click must not start it again. */
  const working = useRef(false);
  const [job, setJob] = useState<Job | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);
  const run = (request: ActionRequest, compared = false) =>
    follow(async () => {
      const plan = await desk.plan(request);
      await confirm(plan);
      return desk.start(plan, requestKey(), compared);
    });
  /** Starts a plan that the person has seen. The same key again does not start it twice. */
  const start = (plan: Plan, key: string) => follow(() => desk.start(plan, key));
  /** Goes on with a job. When that is refused, the job and its steps stay, so it can be tried again. */
  const resume = (id: string) => follow(() => desk.resume(id), true);
  function begun() {
    if (working.current) return false;
    working.current = true;
    setBusy(true);
    setError(null);
    return true;
  }
  function finished() {
    working.current = false;
    if (alive.current) setBusy(false);
  }
  async function follow(begin: () => Promise<Job>, keepsJob = false): Promise<Result | null> {
    if (!begun()) return null;
    if (!keepsJob) setJob(null);
    try {
      const started = await begin();
      if (alive.current) setJob(started);
      shown.started(started);
      onStarted(started);
      for (;;) {
        const current = (await desk.jobs()).find((row) => row.id === started.id);
        // The dialog is closed: the end comes as a notification.
        if (!alive.current) return null;
        if (current) setJob(current);
        if (current && !["queued", "running"].includes(current.state)) {
          const result = await desk.result(current.id).catch(() => null);
          if (!alive.current) return null;
          shown.ended(current.id);
          onStarted();
          // An empty answer would look like empty settings, and saving would then remove them.
          if (current.state === "succeeded" && !result) throw new Error("OPERATION_RESULT_UNAVAILABLE");
          if (current.state === "succeeded") return result;
          const code = current.steps.find((step) => step.code)?.code || current.code || "APPLY_UNVERIFIED";
          throw new OperationFailure(code, result?.text ?? "", result ?? undefined);
        }
        await new Promise((resolve) => setTimeout(resolve, 500));
      }
    } catch (failure) {
      if (alive.current) setError(failure);
      return null;
    } finally {
      finished();
    }
  }
  /** A question between two operations: the dialog stays busy, and a failure is shown the same way. */
  async function read<T>(ask: () => Promise<T>): Promise<T | null> {
    if (!begun()) return null;
    try {
      return await ask();
    } catch (failure) {
      if (alive.current) setError(failure);
      return null;
    } finally {
      finished();
    }
  }
  return { run, start, resume, read, forget: () => setJob(null), job, busy, error, setError, asked };
}
