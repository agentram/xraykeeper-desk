import type { Observation, ObservationTarget } from "../api";
export interface Field {
  options?: string[];
  name: string;
  label: string;
  type: string;
  default?: string;
  required: boolean;
  secret: boolean;
  advanced: boolean;
}
export interface Action {
  id: string;
  title: string;
  area: string;
  description: string;
  mutation: boolean;
  destructive: boolean;
  fields: Field[];
  arguments: Field[];
}
export interface ActionRequest {
  action: string;
  values: Record<string, string>;
  arguments: string[];
}
export interface Plan {
  id: string;
  action: string;
  title: string;
  digest: string;
  targets: { id: string; name: string; xrayImage?: string }[];
  destructive: boolean;
  stopOnFailure?: boolean;
  mutation: boolean;
  createdAt: string;
  /** Who gets or loses a server; absent when nobody does. */
  access?: PlanAccess;
}
export interface PlanAccess {
  gains?: ServerAccess[];
  losses?: ServerAccess[];
  /** People without any server after the change. */
  withoutServer?: string[];
  withoutServerTotal?: number;
  notes?: string[];
  /** The same notes in the same order, for a program. */
  noteDetails?: AccessNote[];
}
/** One note of Core. A code keeps its meaning; Desk shows the text of a code that it does not know. */
export interface AccessNote {
  code: string;
  text: string;
  /** PEOPLE_COUNT: how many people the list has, and for how many something changes. */
  total?: number;
  changed?: number;
  /** WORKSPACE_RELEASE */
  release?: string;
  /** ACCESS_TURNED_ON, LINKS_UPDATE and LINKS_END: a hundred names at most. */
  people?: string[];
  peopleTotal?: number;
  /** SERVER_WAITS, NEW_LINK_WAITS and OPEN_CONNECTIONS */
  servers?: string[];
  /** ADDRESS_ENDS and ADDRESS_STAYS: phones that were set up with a code, and codes that nobody used yet. */
  phones?: number;
  codes?: number;
  addressSaved?: boolean;
}
export interface ServerAccess {
  serverId: string;
  server: string;
  inUse: boolean;
  /** Core names a hundred people at most. */
  people: string[];
  total: number;
}
/** A plan, or why Core refused: what is wrong with a list, or the names of PERSON_WITHOUT_SERVER. */
export interface Review {
  plan?: Plan;
  code?: string;
  problems?: string[];
}
/** What Desk knows about a newer version. */
export interface ReleaseStatus {
  /** False for a build without a version of its own. */
  available: boolean;
  on: boolean;
  /** Empty when there is nothing newer. */
  latest?: string;
  news?: string[] | null;
  /** Whether the servers need a deploy after the update; empty when the release does not say it. */
  servers?: "yes" | "no" | "";
  installed: "homebrew" | "scoop" | "download" | "";
}
export interface Job {
  cancellable?: boolean;
  id: string;
  planId: string;
  action: string;
  title: string;
  state: string;
  code?: string;
  startedAt: string;
  finishedAt?: string;
  steps: {
    target: { id: string; name: string };
    state: string;
    code?: string;
  }[];
  /** What Core is doing inside its steps (Core 1.20, capability `operations.progress`). */
  progress?: ProgressEvent[];
}
export interface ProgressEvent {
  server?: string;
  step: string;
  state: "started" | "retrying" | "succeeded" | "failed" | string;
  attempt?: number;
  at: string;
  durationMs?: number;
  message?: string;
}
export interface Result {
  data?: unknown;
  text?: string;
  content?: string;
  mediaType?: string;
  qrData?: string;
}
export interface UserLive {
  accessAt?: string;
  nextCheckAt?: string;
  serverId: string;
  username: string;
  connected: boolean | null;
  blockedByQuota?: boolean | null;
  presenceAt?: string;
  presenceCode?: string;
  trafficAt?: string;
  usedBytes: number | null;
  quotaBytes: number | null;
  remainingBytes: number | null;
  quotaEnabled: boolean | null;
  runtimeApplied: boolean | null;
  /** Networks of the last 24 hours; absent when the server does not say it. */
  sourceNetworks?: number;
  routesTotal: number;
  routesPassed: number;
  routesFailed: number;
}
export interface HAStatus {
  supported: boolean;
  state: string;
  code?: string;
  checkedAt: string;
  backends: { serverId: string; available: boolean | null }[];
}
/** Today's usage of one transport profile on one server; aggregates only. */
export interface ProfileUsage {
  /** Empty when the inbound tag is not a known profile. */
  profile?: string;
  inboundTag: string;
  uplinkBytes: number;
  downlinkBytes: number;
  totalUplinkBytes: number;
  totalDownlinkBytes: number;
  /** Null when connection diagnostics are off on the server. */
  acceptedConnections: number | null;
  blockedConnections: number | null;
  activeUsers: number | null;
}
/** A server's usage per profile for one UTC day; code is set when it has no report. */
export interface ProfileUsageLive {
  date?: string;
  connectionsAvailable: boolean;
  code?: string;
  profiles: ProfileUsage[];
}
export interface ServerLive {
  ha?: HAStatus;
  serverId: string;
  state: string;
  code?: string;
  checkedAt?: string;
  agentVersion?: string;
  users: UserLive[];
  /** Absent when the agent did not answer or the worker predates Core 1.19.0. */
  profileUsage?: ProfileUsageLive;
}
export interface Route {
  target: ObservationTarget;
  state: string;
  sample?: Observation;
  nextAt: string;
}
export interface Snapshot {
  enabled: boolean;
  running: boolean;
  servers: ServerLive[];
  routes: Route[];
  checked: number;
  total: number;
  active: number;
}
type WireSnapshot = Omit<Snapshot, "servers"> & {
  servers: (Omit<ServerLive, "users" | "profileUsage"> & {
    users: UserLive[] | null;
    profileUsage?: Omit<ProfileUsageLive, "profiles"> & { profiles: ProfileUsage[] | null };
  })[];
};

function normalizeSnapshot(snapshot: WireSnapshot): Snapshot {
  return {
    ...snapshot,
    servers: snapshot.servers.map(({ profileUsage, ...server }) => ({
      ...server,
      users: server.users ?? [],
      ...(profileUsage && {
        profileUsage: { ...profileUsage, profiles: profileUsage.profiles ?? [] },
      }),
    })),
  };
}

async function invoke<T>(method: string, ...args: unknown[]): Promise<T> {
  const runtime = await import("@wailsio/runtime");
  return runtime.Call.ByName(
    `main.DeskService.${method}`,
    ...args,
  ) as Promise<T>;
}
export interface AccessRequest {
  host: string;
  port: number;
  user: string;
  /** Used for one login and never saved. */
  password: string;
  /** The host key that the operator compared. */
  fingerprint: string;
}
/** How Desk makes encrypted copies of the workspace. */
export interface CopySettings {
  folder: string;
  every: "off" | "daily" | "weekly" | "monthly";
  keep: number;
  withKeys: boolean;
}
export interface CopyStatus {
  settings: CopySettings;
  /** The password is in the keychain of the system. */
  remembered: boolean;
  /** The chosen folder is not there now, for example a drive that is not connected. */
  folderMissing: boolean;
  running: boolean;
  /** The last copy by anybody, also from the terminal; lastFile is the last file of Desk. */
  lastAt?: string;
  /** There was a copy, and a wrong clock wrote its time. */
  lastUnknown: boolean;
  lastFile?: string;
  lastFileAt?: string;
  due: boolean;
  /** The choices were lost, so there are no automatic copies. */
  settingsUnreadable: boolean;
  /** A password that nobody uses is still in the keychain. */
  oldPassword: boolean;
  /** A copy is put in the place of the workspace now; the rest is not known. */
  restoring: boolean;
  /** The last automatic copy did not work. */
  failure?: { code: string; detail?: string; at: string };
  /** Subscriptions wait until the person compared the list of users after a restore. */
  deliveryHeld: boolean;
}
export interface CopyResult {
  code?: string;
  detail?: string;
  file?: string;
  size?: string;
  servers: number;
  users: number;
  missing: string[] | null;
  warnings: string[] | null;
  keychainFailed: boolean;
  oldPassword: boolean;
}
export interface RestoreResult {
  code?: string;
  detail?: string;
  servers: number;
  users: number;
  todo: string[] | null;
  previous?: string;
  deliveryHeld: boolean;
}
export const copies = {
  status: () => invoke<CopyStatus>("CopyStatus"),
  keychain: () => invoke<boolean>("CopyKeychain"),
  configure: (settings: CopySettings) => invoke<void>("CopyConfigure", settings),
  /** The password goes to the worker once. Without one Desk takes it from the keychain. */
  make: (settings: CopySettings, password = "", remember = false) =>
    invoke<CopyResult>("CopyMake", { settings, password, remember }),
  forget: () => invoke<void>("CopyForget"),
  chooseFolder: (title: string) => invoke<string>("CopyChooseFolder", title),
  chooseFile: (title: string) => invoke<string>("CopyChooseFile", title),
  restore: (file: string, password: string) => invoke<RestoreResult>("WorkspaceRestore", { file, password }),
};
/** Calls back when somebody tries to close Desk during a restore; the host refuses it then. */
export function onRestoreRunning(callback: () => void): () => void {
  let stop = () => {};
  let ended = false;
  void import("@wailsio/runtime").then(({ Events }) => {
    if (!ended) stop = Events.On("desk:restore-running", callback);
  }).catch(() => {});
  return () => {
    ended = true;
    stop();
  };
}
export const releases = {
  status: () => invoke<ReleaseStatus>("ReleaseStatus"),
  configure: (on: boolean) => invoke<void>("ReleaseConfigure", on),
  open: () => invoke<void>("ReleaseOpen"),
};
export const desk = {
  /** The `data` of `monitor status` for all servers in use. */
  problems: () => invoke<unknown>("Problems"),
  notifyReady: () => invoke<void>("NotifyReady"),
  notify: (id: string, title: string, body: string) => invoke<void>("Notify", id, title, body),
  installAccess: (request: AccessRequest) => invoke<{ identity: string }>("InstallAccess", request),
  catalog: () => invoke<Action[]>("Catalog"),
  plan: (request: ActionRequest) => invoke<Plan>("OperationPlan", request),
  review: (request: ActionRequest) => invoke<Review>("OperationReview", request),
  /** `compared`: the person compared the list of users, so subscriptions that wait may go. */
  start: (plan: Plan, key: string, compared = false) =>
    invoke<Job>("OperationStart", {
      planId: plan.id,
      digest: plan.digest,
      key,
      confirmed: true,
    }, compared),
  jobs: () => invoke<Job[]>("OperationList"),
  resume: (id: string, compared = false) => invoke<Job>("OperationResume", id, compared),
  cancel: (id: string) => invoke<void>("OperationCancel", id),
  result: (id: string) => invoke<Result>("OperationResult", id),
  snapshot: () => invoke<WireSnapshot>("DeskSnapshot").then(normalizeSnapshot),
  configure: (enabled: boolean) =>
    invoke<WireSnapshot>("DeskConfigure", {
      enabled,
      trafficConfirmed: enabled,
    }).then(normalizeSnapshot),
  routes: (serverId: string, username: string, cursor = "") =>
    invoke<{ items: Route[]; nextCursor?: string }>("DeskRoutes", {
      serverId,
      username,
      cursor,
      limit: 100,
    }),
  pause: () => invoke<void>("DeskPause"),
};
export function emptySnapshot(): Snapshot {
  return {
    enabled: false,
    running: false,
    servers: [],
    routes: [],
    checked: 0,
    total: 0,
    active: 0,
  };
}
