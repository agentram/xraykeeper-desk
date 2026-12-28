import type { Action } from "./api";
import type { Server, User } from "../api";
export const actionGroups = [
  "access",
  "delivery",
  "connections",
  "ha",
  "monitoring",
  "diagnostics",
  "maintenance",
  "danger",
  "system",
] as const;
export type ActionGroup = (typeof actionGroups)[number];
export function actionGroup(action: Action): ActionGroup {
  // It ends the old link, but people look for it where links are.
  if (action.id === "user.new-link") return "delivery";
  if (action.destructive) return "danger";
  const id = action.id;
  if (id.startsWith("server.backend.") || id === "server.ha-apply") return "ha";
  if (["server.set-xray-version", "server.settings", "server.set-settings", "server.take-over"].includes(id)) return "maintenance";
  if (id === "server.certificate") return "connections";
  if (id.startsWith("server.profile.") || id.startsWith("server.set-") || id === "server.rotate-keys")
    return "connections";
  if (
    id.startsWith("server.monitor.") ||
    id.startsWith("monitor.") ||
    id.startsWith("observe.policy.") ||
    id === "observe.run"
  )
    return "monitoring";
  if (
    id.startsWith("observe.") ||
    id.startsWith("user.debug.") ||
    [
      "doctor",
      "user.probe",
      "user.diagnose",
      "server.logs",
      "logs",
      "server.test",
      "server.status",
    ].includes(id)
  )
    return "diagnostics";
  if (
    id.startsWith("subscription.") ||
    /subscription|invite|link|qr|export/.test(id)
  )
    return "delivery";
  if (id.startsWith("user.") || id.startsWith("group.")) return "access";
  if (
    [
      "server.init",
      "deploy",
      "restart",
      "server.backup",
      "config.render",
      "config.validate",
    ].includes(id)
  )
    return "maintenance";
  return "system";
}
/**
 * The fields that a form shows. Desk asks about people without a server itself, with their names, and never
 * offers to overrule a newer version. The address of a subscription is asked for only when Core does not know it. Without groups there is no group to choose.
 */
export function offeredFields(action: Action, hasGroups: boolean) {
  return action.fields.filter(({ name }) => !["allow-no-server", "allow-older-version", "present-address", "new-address"].includes(name) && (name !== "group" || hasGroups));
}
export function contextualActions(
  catalog: Action[],
  user?: User,
  server?: Server,
): Action[] {
  return catalog.filter((action) => {
    if (user) {
      if (action.area !== "users" && action.id !== "observe.diagnose")
        return false;
      if (/^(group|user\.many)\./.test(action.id)) return false;
      if (
        [
          "user.add",
          "user.subscription.create",
          "subscription.sync",
          "subscription.info",
          "subscription.set-info",
          "user.list",
          "user.top",
          "user.reconcile",
          "user.plan",
          "subscription.serve",
          "subscription.invite",
        ].includes(action.id)
      )
        return false;
      if (action.id === "user.enable" && !user.disabledNodes) return false;
      if (action.id === "user.disable" && !user.enabledNodes) return false;
      if (action.id === "user.expiry-clear" && !user.earliestExpiry)
        return false;
      return true;
    }
    if (server) {
      if (
        action.area !== "servers" ||
        ["server.add", "server.list", "server.inspect", "server.set-settings", "logs", "monitor.status"].includes(action.id)
      )
        return false;
      if (actionGroup(action) === "ha" && server.role !== "proxy") return false;
      if (action.id === "server.set-xray-version" && server.role === "proxy") return false;
      return true;
    }
    return true;
  });
}
