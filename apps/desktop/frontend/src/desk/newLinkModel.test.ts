import assert from "node:assert/strict";
import test from "node:test";
import { emptySnapshot } from "./api.ts";
import type { Snapshot, UserLive } from "./api.ts";
import { manyNetworks, newLinkNotes, newLinkRequest, newLinkResult, textForPerson } from "./newLinkModel.ts";

test("only a person with more than 10 networks on one server is marked", () => {
  const live = (username: string, sourceNetworks?: number) => ({ username, sourceNetworks }) as UserLive;
  const snapshot = { ...emptySnapshot(), servers: [
    { serverId: "a", users: [live("anna", 10), live("boris", 11), live("clara")] },
    { serverId: "b", users: [live("anna", 9), live("boris", 2)] },
  ] } as Snapshot;
  assert.deepEqual(["anna", "boris", "clara", "nobody"].map((name) => manyNetworks(snapshot, name)), [undefined, 11, undefined, undefined]);
});

test("a request names the address only after the choice, and another ID only when it is wanted", () => {
  assert.deepEqual(newLinkRequest("anna", "ru").values, { username: "anna", lang: "ru" });
  assert.deepEqual(newLinkRequest("anna", "en", "new", true).values, { username: "anna", lang: "en", address: "new", again: "true" });
});

test("the notes of Core say what ends", () => {
  const notes = newLinkNotes({ noteDetails: [
    { code: "ADDRESS_ENDS", text: "", phones: 3, codes: 1, addressSaved: true },
    { code: "OPEN_CONNECTIONS", text: "", servers: ["main"] },
  ] });
  assert.deepEqual(notes, { waits: undefined, ends: true, stays: false, phones: 3, codes: 1, open: ["main"] });
  assert.deepEqual(newLinkNotes({ noteDetails: [{ code: "NEW_LINK_WAITS", text: "", servers: ["main"] }] }).waits, ["main"]);
  assert.equal(newLinkNotes(undefined).ends, false);
});

test("the text for a person has the link only when the person needs it", () => {
  const data = { username: "anna", address: "new", sendLink: true, waiting: ["main"], message: "Hello" };
  const result = newLinkResult({ data })!;
  assert.deepEqual(result, { ...data, deliveryWaits: false });
  assert.equal(textForPerson(result, "https://vpn.example.com/s/one"), "Hello\n\nhttps://vpn.example.com/s/one");
  assert.equal(textForPerson({ ...result, sendLink: false }, "https://vpn.example.com/s/one"), "Hello");
  // Another operation, or one that failed before it had a result.
  assert.equal(newLinkResult({ text: "output" }), null);
  assert.equal(newLinkResult({ data: { username: "anna" } }), null);
});
