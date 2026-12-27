import { useEffect, useRef } from "react";
import { desk } from "./api";
import { newProblems, noticeText } from "./problemsModel";
import type { MonitorRow, SeenProblems } from "./problemsModel";
import type { Language } from "./strings";

/** Shows a notification of the system for each problem that begins while Desk is open. */
export function useProblemNotices(rows: MonitorRow[] | null, language: Language) {
  const seen = useRef<SeenProblems>(new Map());
  const asked = useRef(false);
  useEffect(() => {
    if (!rows) return;
    // The system asks the person for a permission, so the question waits until there is something to watch.
    if (!asked.current && rows.some((row) => row.state === "works" || row.state === "silent")) {
      asked.current = true;
      void desk.notifyReady().catch(() => {});
    }
    for (const problem of newProblems(seen.current, rows)) {
      const { title, body } = noticeText(problem, language);
      void desk.notify(crypto.randomUUID(), title, body).catch(() => {});
    }
  }, [rows]);
}
