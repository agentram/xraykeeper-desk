import { test } from "node:test";
import { strict as assert } from "node:assert";
import { allLogs, logServices, logsRequest, logsText, logTime, readLogs } from "./logsModel.ts";

const line = { server: "north", service: "xray", at: "2026-12-27T10:33:19.120Z", text: "<b>ready</b>", error: false };

test("a request names only the filters that the person chose", () => {
  assert.deepEqual(logsRequest(allLogs), { action: "logs", arguments: [], values: {} });
  assert.deepEqual(logsRequest({ errors: true, service: "xray", since: "24h" }).values, { errors: "true", service: "xray", since: "24h" });
});

test("an answer without failed servers is read, and something else is not", () => {
  assert.deepEqual(readLogs({ lines: [line] }), { lines: [line], older: false, failed: [] });
  for (const other of [undefined, null, "text", { output: "" }]) assert.equal(readLogs(other), null);
});

test("services that were seen can be chosen", () => {
  assert.deepEqual(logServices(["haproxy"], [line, { ...line, service: "xraykeeper-web" }]), ["haproxy", "xray", "xraykeeper-agent", "xraykeeper-web"]);
});

test("copied lines keep the exact time, the server and the service", () => {
  assert.equal(logsText([line, line]), "2026-12-27T10:33:19.120Z north xray <b>ready</b>\n".repeat(2));
  assert.equal(logTime(line.at), "2026-12-27 10:33:19");
});
