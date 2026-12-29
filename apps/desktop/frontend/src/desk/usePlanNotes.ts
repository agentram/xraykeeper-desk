import { useEffect, useState } from "react";
import { desk } from "./api";
import type { AccessNote, ActionRequest } from "./api";
import { accessNotes } from "./peopleModel";

/** What Core says about people before the change; null until it answered. */
export function usePlanNotes(request: ActionRequest | null) {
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
