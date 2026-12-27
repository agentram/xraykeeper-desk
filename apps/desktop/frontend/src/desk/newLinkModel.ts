import type { ActionRequest, PlanAccess, Result, Snapshot } from "./api";
import type { Language } from "./strings/messages.ts";
import { liveRows } from "./model.ts";

/** Above this number of networks in a day Core marks a person in `user list`. It is a first guess of Core. */
export const MANY_NETWORKS = 10;

/** The largest number of networks that a server saw for a person in 24 hours, when it is unusual. */
export function manyNetworks(snapshot: Snapshot, username: string): number | undefined {
  const most = Math.max(0, ...liveRows(snapshot, username).map((row) => row.sourceNetworks ?? 0));
  return most > MANY_NETWORKS ? most : undefined;
}

export type AddressChoice = "keep" | "new";
export function newLinkRequest(username: string, lang: Language, address?: AddressChoice, again = false): ActionRequest {
  return { action: "user.new-link", values: { username, lang, ...(address && { address }), ...(again && { again: "true" }) }, arguments: [] };
}

/** What Core says before the change. */
export function newLinkNotes(access: PlanAccess | undefined) {
  const note = (code: string) => access?.noteDetails?.find((item) => item.code === code);
  const waits = note("NEW_LINK_WAITS");
  const address = note("ADDRESS_ENDS") ?? note("ADDRESS_STAYS");
  return {
    /** Servers of an earlier new link; the operation finishes that one. */
    waits: waits && (waits.servers ?? []),
    ends: address?.code === "ADDRESS_ENDS",
    stays: address?.code === "ADDRESS_STAYS",
    phones: address?.phones ?? 0,
    codes: address?.codes ?? 0,
    open: note("OPEN_CONNECTIONS")?.servers ?? [],
  };
}

export interface NewLinkResult {
  username: string;
  address: AddressChoice | "none";
  sendLink: boolean;
  waiting: string[];
  deliveryWaits: boolean;
  message: string;
}
/** The data of a finished new link; a job in the state `partial` has it too. */
export function newLinkResult(result: Result | null | undefined): NewLinkResult | null {
  const data = result?.data as Partial<NewLinkResult> | null | undefined;
  if (!data || typeof data !== "object" || typeof data.username !== "string" || typeof data.sendLink !== "boolean") return null;
  return {
    username: data.username,
    address: data.address ?? "none",
    sendLink: data.sendLink,
    waiting: data.waiting ?? [],
    deliveryWaits: data.deliveryWaits ?? false,
    message: data.message ?? "",
  };
}

/** What the operator sends: the words for the person, and below them the link when they need it. */
export function textForPerson({ message, sendLink }: NewLinkResult, content?: string): string {
  return [message, sendLink ? content : undefined].filter(Boolean).join("\n\n");
}
