import { useCallback, useEffect, useRef, useState } from "react";
import { backend, emptyObserver, observerBackend } from "../api";
import type { Group, Server, User } from "../api";
import { desk, emptySnapshot } from "./api";
import type { Action, Job, Snapshot } from "./api";
import { readMonitors } from "./problemsModel";
import type { MonitorRow } from "./problemsModel";
import { dueReads, readFailure } from "./reads";
import type { ReadSource } from "./reads";

// useWorkspace owns every read from the worker: one schedule, one retry rule
// and one place that knows which source failed.
export function useWorkspace() {
  const [servers, setServers] = useState<Server[]>([]);
  const [users, setUsers] = useState<User[]>([]);
  const [groups, setGroups] = useState<Group[]>([]);
  const [catalog, setCatalog] = useState<Action[]>([]);
  const [jobs, setJobs] = useState<Job[]>([]);
  const [observation, setObservation] = useState(emptyObserver);
  const [snapshot, setSnapshot] = useState<Snapshot>(emptySnapshot);
  const [monitors, setMonitors] = useState<MonitorRow[] | null>(null);
  const [busy, setBusy] = useState(true);
  const [readErrors, setReadErrors] = useState<Partial<Record<ReadSource, unknown>>>({});
  const [snapshotReady, setSnapshotReady] = useState(false);
  const [inventoryReady, setInventoryReady] = useState(false);
  const [version, setVersion] = useState("");
  const [workerVersion, setWorkerVersion] = useState("");
  const mounted = useRef(true);
  const pendingReads = useRef(new Set<ReadSource>());
  const readFailures = useRef<Partial<Record<ReadSource, number>>>({});
  const lastRead = useRef<Partial<Record<ReadSource, number>>>({});
  const jobRevision = useRef(0);

  const read = useCallback(async function attempt(source: ReadSource, task: () => Promise<void>): Promise<void> {
    if (pendingReads.current.has(source)) return;
    pendingReads.current.add(source);
    lastRead.current[source] = Date.now();
    try {
      await task();
      readFailures.current[source] = 0;
      if (mounted.current) setReadErrors((current) => {
        if (!(source in current)) return current;
        const next = { ...current };
        delete next[source];
        return next;
      });
    } catch (failure) {
      const next = readFailure(readFailures.current[source] ?? 0);
      readFailures.current[source] = next.failures;
      if (next.retryAfterMs !== null) {
        setTimeout(() => {
          if (mounted.current) void attempt(source, task);
        }, next.retryAfterMs);
      } else if (mounted.current) {
        setReadErrors((current) => ({ ...current, [source]: failure }));
      }
    } finally {
      pendingReads.current.delete(source);
    }
  }, []);

  // Two reads can overlap: the one that began later wins.
  const inventoryTurn = useRef({ last: 0, shown: 0 });
  /** Reads servers, people and groups now, and fails when that is not possible. */
  const readInventory = useCallback(async () => {
    const turn = ++inventoryTurn.current.last;
    const nodes: Server[] = [];
    let cursor = "";
    do {
      const page = await backend.servers(cursor);
      nodes.push(...page.items);
      cursor = page.nextCursor ?? "";
    } while (cursor);
    const people: User[] = [];
    cursor = "";
    do {
      const page = await backend.users(cursor);
      people.push(...page.items);
      cursor = page.nextCursor ?? "";
    } while (cursor);
    const known = await backend.groups();
    if (!mounted.current || turn < inventoryTurn.current.shown) return;
    inventoryTurn.current.shown = turn;
    setGroups(known ?? []);
    setServers(nodes);
    setUsers(people);
    setInventoryReady(true);
  }, []);
  const refresh = useCallback(() => read("inventory", async () => {
    try {
      await readInventory();
    } finally {
      if (mounted.current) setBusy(false);
    }
  }), [read, readInventory]);
  const refreshCatalog = useCallback(() => read("catalog", async () => {
    const next = await desk.catalog();
    if (mounted.current) setCatalog(next);
    void backend.hello().then(({ engineVersion }) => {
      if (mounted.current) setWorkerVersion(engineVersion);
    }).catch(() => {
      if (mounted.current) setWorkerVersion("");
    });
  }), [read]);
  const refreshJobs = useCallback(() => read("jobs", async () => {
    const revision = jobRevision.current;
    const next = await desk.jobs();
    if (mounted.current && revision === jobRevision.current) setJobs(next);
  }), [read]);
  const refreshSnapshot = useCallback(() => read("telemetry", async () => {
    const next = await desk.snapshot();
    if (mounted.current) {
      setSnapshot(next);
      setSnapshotReady(true);
    }
  }), [read]);
  const refreshHistory = useCallback(() => read("history", async () => {
    const next = await observerBackend.status();
    if (mounted.current) setObservation(next);
  }), [read]);
  // Core answers with a failure when no server in use has XrayKeeper.
  const watched = servers.some((server) => server.enabled && server.deploy !== "never");
  const asks = useRef(false);
  asks.current = watched;
  const refreshProblems = useCallback(async () => {
    if (asks.current) await read("problems", async () => {
      const next = readMonitors(await desk.problems());
      if (mounted.current) setMonitors(next);
    });
  }, [read]);
  const retry: Record<ReadSource, () => Promise<void>> = {
    inventory: refresh,
    catalog: refreshCatalog,
    jobs: refreshJobs,
    telemetry: refreshSnapshot,
    history: refreshHistory,
    problems: refreshProblems,
  };
  const refreshAll = useCallback(() => {
    void refresh();
    void refreshCatalog();
    void refreshJobs();
    void refreshSnapshot();
    void refreshHistory();
  }, [refresh, refreshCatalog, refreshJobs, refreshSnapshot, refreshHistory]);
  /** What the button does. Problems are read also while the window is hidden, so showing it needs no question to the servers. */
  const refreshEverything = useCallback(() => {
    refreshAll();
    void refreshProblems();
  }, [refreshAll, refreshProblems]);

  useEffect(() => {
    mounted.current = true;
    void backend.appVersion().then((appVersion) => {
      if (mounted.current) setVersion(appVersion);
    }).catch(() => {});
    const readers: Record<ReadSource, () => Promise<void>> = {
      inventory: refresh,
      catalog: refreshCatalog,
      jobs: refreshJobs,
      telemetry: refreshSnapshot,
      history: refreshHistory,
      problems: refreshProblems,
    };
    refreshAll();
    const tick = setInterval(() => {
      for (const source of dueReads(Date.now(), lastRead.current, document.visibilityState === "hidden"))
        void readers[source]();
    }, 1000);
    function wake() {
      if (document.visibilityState === "visible") refreshAll();
    }
    document.addEventListener("visibilitychange", wake);
    return () => {
      mounted.current = false;
      clearInterval(tick);
      document.removeEventListener("visibilitychange", wake);
    };
  }, [refresh, refreshCatalog, refreshJobs, refreshSnapshot, refreshHistory, refreshProblems, refreshAll]);

  // A finished operation can change servers and users.
  const completed = jobs
    .filter((job) => job.finishedAt)
    .map((job) => `${job.id}/${job.finishedAt}`)
    .join("|");
  useEffect(() => {
    if (completed) void refresh();
  }, [completed, refresh]);
  const monitored = jobs.filter((job) => job.finishedAt && /^monitor\.(on|off)$/.test(job.action)).map((job) => `${job.id}/${job.finishedAt}`).join("|");
  useEffect(() => {
    if (monitored) void refreshProblems();
  }, [monitored, refreshProblems]);

  function onJobChange(job?: Job) {
    if (job) {
      jobRevision.current++;
      setJobs((old) => [job, ...old.filter((item) => item.id !== job.id)]);
    }
    void refreshJobs();
  }

  return {
    servers, users, groups, catalog, jobs, observation, snapshot, busy, readErrors,
    watched, monitors: watched ? monitors : null, snapshotReady, inventoryReady, version, workerVersion,
    setSnapshot, setObservation,
    refresh, readInventory, refreshCatalog, refreshJobs, refreshSnapshot, refreshHistory, refreshAll: refreshEverything,
    retry, onJobChange,
  };
}
