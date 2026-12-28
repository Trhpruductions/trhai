// What the person signed in may do, as the screens say it.
//
// The API decides every bit of it - the role from its own records, the plan from
// the license or the subscription on record - and its routes enforce it. Nothing
// here grants or withholds anything, so nothing here can be edited to change what
// is allowed: a screen that hid a button the API would have allowed, or showed
// one it would refuse, is a wrong screen, not a wrong permission.

import { apiDelete, apiGet, apiPatch, apiPost, apiPut } from "./api";

export type Role = "owner" | "admin" | "user";

export type FeatureView = {
  id: string;
  label: string;
  description: string;
  allowed: boolean;
  via?: "owner" | "admin" | "paywall_off" | "plan";
  reason?: string;
};

export type EntitlementView = {
  signedIn: boolean;
  role: Role;
  status: "active" | "suspended";
  /** AETHQORIN is free on this copy: no trial, no key, nothing to buy. */
  free: boolean;
  plan: string;
  planLabel: string;
  lockReason: string | null;
  accountRequired: boolean;
  /** True on a copy that is the system of record for its accounts. */
  authority: boolean;
  /** Owners and administrators: no plan, payment or expiry locks them out. */
  exempt: boolean;
  features: FeatureView[];
  permissions: string[];
};

export const readEntitlements = () => apiGet<EntitlementView>("/v1/entitlements");

export function roleLabel(role: Role): string {
  return role === "owner" ? "Owner" : role === "admin" ? "Administrator" : "Member";
}

/** What the account button says under the name. The role is the service's answer, never guessed for an account. */
export function accountRole(signedIn: boolean, view: Pick<EntitlementView, "signedIn" | "role"> | null): string {
  if (!signedIn) return "Owner";
  return view?.signedIn ? roleLabel(view.role) : "Signed in";
}

const lapseWords: Record<string, string> = {
  trial_ended: "Your free trial has ended.",
  license_expired: "Your license has expired.",
  subscription_ended: "Your subscription has ended.",
  payment_failed: "Your last payment did not go through."
};

/** One line saying where things stand, for the top of the panel. */
export function describeAccess(view: Pick<EntitlementView, "role" | "status" | "lockReason" | "planLabel"> & { free?: boolean }): string {
  if (view.status === "suspended") return "This account is suspended. Ask whoever runs this copy of AETHQORIN.";
  if (view.free) {
    if (view.role === "owner") return "You are the owner. AETHQORIN is free, so everything is open to you, and you look after the accounts on this copy.";
    if (view.role === "admin") return "You are an administrator. AETHQORIN is free, so everything is open to you, and you can look after accounts.";
    return "AETHQORIN is free: everything in it is open to you.";
  }
  if (view.role === "owner") {
    return "You are the owner. Everything in AETHQORIN is open to you, whatever the plan, the payments or the trial - that is never taken away.";
  }
  if (view.role === "admin") {
    return "You are an administrator. Everything in AETHQORIN is open to you, whatever the plan or the payments, and you can look after accounts.";
  }
  if (view.lockReason) return `${lapseWords[view.lockReason] ?? "Your plan has run out."} What is already here is still yours to read.`;
  return `You are on the ${view.planLabel} plan.`;
}

/** Why one feature is open or shut, in a few words. */
export function featureStatus(feature: Pick<FeatureView, "allowed" | "via" | "reason">): string {
  if (feature.allowed) {
    switch (feature.via) {
      case "owner": return "Open to you as the owner";
      case "admin": return "Open to you as an administrator";
      case "paywall_off": return "Open: AETHQORIN is free";
      default: return "In your plan";
    }
  }
  switch (feature.reason) {
    case "not_signed_in": return "Sign in to use this";
    case "suspended": return "This account is suspended";
    case "not_in_plan": return "Not in your plan";
    default: return lapseWords[feature.reason ?? ""] ?? "Not available right now";
  }
}

/**
 * Whether to offer a button that changes an account with this role. This
 * mirrors the service's own rule only to decide what to SHOW; the service
 * decides again on every request, and its answer is the one that counts.
 */
export function mayManage(actor: Role, target: Role): boolean {
  if (actor === "owner") return target !== "owner";
  return actor === "admin" && target === "user";
}

// ------------------------------------------------------------ looking after accounts

export type AdminUser = {
  id: string;
  email: string;
  displayName: string;
  createdAt: string;
  status: "active" | "suspended";
  emailVerified: boolean;
  lastLoginAt: string | null;
  sessionCount: number;
  role: Role;
  plan: string;
};

export function listUsers(query: string) {
  const search = query.trim() ? `&query=${encodeURIComponent(query.trim())}` : "";
  return apiGet<{ total: number; users: AdminUser[] }>(`/v1/admin/users?limit=100${search}`);
}

export const setUserStatus = (id: string, status: "active" | "suspended") =>
  apiPatch<{ user: AdminUser }>(`/v1/admin/users/${encodeURIComponent(id)}/status`, { status });

export const endUserSessions = (id: string) => apiDelete(`/v1/admin/users/${encodeURIComponent(id)}/sessions`);

// ------------------------------------------------------------ invitations (a copy other people sign in to)

export type InvitationView = {
  id: string;
  email: string | null;
  createdAt: string;
  expiresAt: string;
  createdBy: string;
  state: "waiting" | "used" | "withdrawn" | "expired";
  redeemedAt: string | null;
  redeemedBy: string | null;
};

export const readInvitations = () =>
  apiGet<{ shared: boolean; policy: "open" | "invitation"; invitations: InvitationView[] }>("/v1/admin/invitations");

/** A one-time invitation code, shown once. Empty email: anyone holding the code may use it. */
export const makeInvitation = (email: string) =>
  apiPost<{ invitation: InvitationView; code: string }>("/v1/admin/invitations", email.trim() ? { email: email.trim() } : {});

export const withdrawInvitation = (id: string) => apiDelete(`/v1/admin/invitations/${encodeURIComponent(id)}`);

export const setSignUpPolicy = (policy: "open" | "invitation") =>
  apiPut<{ policy: "open" | "invitation" }>("/v1/admin/registration", { policy });

/** What an invitation's state reads as in the list. */
export function invitationState(entry: Pick<InvitationView, "state" | "redeemedBy">): string {
  switch (entry.state) {
    case "used": return entry.redeemedBy ? `used by ${entry.redeemedBy}` : "used";
    case "withdrawn": return "withdrawn";
    case "expired": return "ran out";
    default: return "waiting";
  }
}

/** What to send the person: where the code goes, that it works once, until when, and for which address. */
export function invitationMessage(code: string, email: string | null, expiresAt: string): string {
  const until = new Date(expiresAt).toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "short" });
  const forWhom = email ? ` with the email address ${email}` : "";
  return `You're invited to AETHQORIN. On the sign-in screen choose "Create account"${forWhom}, and enter this invitation code: ${code}. `
    + `It works once, until ${until}.`;
}

/** A one-time code for someone locked out (KNOWN_ISSUES #9): shown once, here, to hand over. */
export const giveResetCode = (id: string) =>
  apiPost<{ code: string; expiresAt: string }>(`/v1/admin/users/${encodeURIComponent(id)}/password-reset`, {});

/**
 * What to tell the person, ready to copy into a message. There is no mail service, so the owner or
 * administrator passes it on themselves; it says where the code goes and that it works once, for a day.
 */
export function resetCodeMessage(email: string, code: string, expiresAt: string, now = new Date()): string {
  const until = new Date(expiresAt);
  const sameDay = until.toDateString() === now.toDateString();
  const time = until.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
  const day = sameDay ? "today" : until.toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "short" });
  return `To get back into your account (${email}): on the sign-in screen choose "Forgot it? Use a recovery code", `
    + `enter your email, this code and a new password. Code: ${code}. It works once, until ${time} ${day}.`;
}

export const setUserRole = (id: string, role: "admin" | "user") =>
  apiPut<{ user: AdminUser }>(`/v1/admin/users/${encodeURIComponent(id)}/role`, { role });

export type AuditEntryView = {
  seq: number;
  at: string;
  actor: { kind: "account"; id: string; email: string; role: string } | { kind: "system"; name: string };
  action: string;
  target: { id: string; email: string } | null;
  detail: string;
};

export type AuditView = {
  entries: AuditEntryView[];
  total: number;
  chain: { ok: true; count: number } | { ok: false; brokenAtSeq: number };
};

export const readAudit = () => apiGet<AuditView>("/v1/admin/audit?limit=50");

const actionWords: Record<string, string> = {
  "account.suspended": "suspended",
  "account.reactivated": "reactivated",
  "account.sessions_revoked": "signed out everywhere",
  "account.password_reset_issued": "given a password reset",
  "role.admin_granted": "made an administrator",
  "role.admin_revoked": "no longer an administrator",
  "role.owner_assigned": "made the owner",
  "role.owner_transferred": "ownership handed over",
  "invitation.created": "invited",
  "invitation.revoked": "invitation withdrawn",
  "invitation.redeemed": "accepted an invitation",
  "registration.policy_changed": "changed who may sign up",
  "access.granted": "given access",
  "access.revoked": "access removed"
};

/** One line of the audit log: who, what, to whom. */
export function auditLine(entry: AuditEntryView): string {
  const who = entry.actor.kind === "account" ? entry.actor.email : entry.actor.name;
  const what = actionWords[entry.action] ?? entry.action;
  const detail = entry.detail ? ` (${entry.detail})` : "";
  return entry.target ? `${who}: ${entry.target.email} ${what}${detail}` : `${who}: ${what}${detail}`;
}

/** The settings section only the people who may look after accounts are shown. */
export function mayManagePeople(view: Pick<EntitlementView, "permissions"> | null): boolean {
  return view?.permissions.includes("users.read") ?? false;
}
