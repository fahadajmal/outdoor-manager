/** Which role the current person is viewing as, and action permission checks. */
import { ROLE_TABS } from "../config/constants.js";
import { state } from "../state.js";
import { readLocal } from "../utils/dom.js";

export const effectiveRole = () => {
  const v = readLocal("om-role", "Owner");
  return state.mode === "cloud" && state.currentUser && state.currentUser.role !== "Owner"
    ? state.currentUser.role
    : ROLE_TABS[v] !== undefined
      ? v
      : "Owner";
};

export function can(a) {
  if (!state.rolePermissions) return true;
  const r = state.rolePermissions[state.currentUser && state.currentUser.id];
  return !!(r && r[a]);
}

/** What the current (viewed-as) role may write, mirroring PERMISSIONS.md. */
const WRITES = { Owner: "sbhqyxrip", Sales: "sbhqy", Field: "p", Accounts: "xyri" };
export const roleCan = (t) => (WRITES[effectiveRole()] || "").includes(t);
export const roleCanSettings = () => ["Owner", "Sales", "Accounts"].includes(effectiveRole());
export const isOwnerView = () => effectiveRole() === "Owner";
