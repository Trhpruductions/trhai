
import type { NextFunction, Request, Response } from "express";
import { accountForToken, bearerToken, findAccount, storedRoleOf, type Account } from "./accounts.js";
import { accountIdForMediaTicket } from "./mediaTicket.js";
import {
  decide, decideAll, defaultPlans, featureCatalogue, featureIds, hasPermission, permissionList,
  type AccessFacts, type AccountStatus, type Decision, type EffectivePlan, type FeatureId, type LockReason,
  type Permission, type Role
} from "./entitlements.js";
import { licenseStatus, trialDays } from "./licensing.js";

// Applies the rules in entitlements.ts to a request: works out who is asking,
// what role the SERVER knows them to have, what plan they are on, and either
// lets the request through or answers with the reason it did not.
//
// Nothing the caller sends decides any of it. The role is read from this
// service's own records (and, on someone's own PC, from a license key whose
// signature is checked on every request); the plan from the license or the
// subscription on record. A header, a field in the body, a value in the page's
// storage - none of them is consulted.

/**
 * Whether this copy is the system of record for its accounts: the one whose
 * stored roles, grants and subscriptions are believed. Off on an ordinary
 * install, where whoever sits at the PC can edit every file on it, so a role
 * written into a file proves nothing and only a signed key counts. On for a copy
 * that other people sign in to and that its owner looks after.
 */
export function authorityMode(): boolean {
  return process.env.TRHAI_AUTHORITY === "on";
}

export type Principal = {
  /** The account behind the request's token, or null: no token, an unknown one, an expired or ended one. */
  account: Account | null;
  signedIn: boolean;
  role: Role;
  status: AccountStatus;
};

const rank: Record<Role, number> = { owner: 3, admin: 2, user: 1 };

function higher(a: Role, b: Role): Role {
  return rank[a] >= rank[b] ? a : b;
}

/**
 * The role an account holds on this copy.
 *
 * On an ordinary install that is whatever the activated license key says about
 * the account's email - owner, administrator, or neither. The key is signed, so
 * the role cannot be added to it, and it is checked again on every request,
 * not remembered. On a copy that is the system of record, the role this service
 * recorded for the account counts as well, and the higher of the two wins.
 */
export function effectiveRole(account: Account | null): Role {
  if (!account) return "user";
  let role: Role = "user";
  const license = licenseStatus();
  const key = license.license;
  if (key?.role && license.state === "licensed" && key.email.trim().toLowerCase() === account.email) role = key.role;
  if (authorityMode()) role = higher(role, storedRoleOf(account.id));
  return role;
}

export function principalFor(account: Account | null): Principal {
  return {
    account,
    signedIn: account !== null,
    role: effectiveRole(account),
    status: account?.status ?? "active"
  };
}

export function resolvePrincipal(req: { headers: Request["headers"] }): Principal {
  return principalFor(accountForToken(bearerToken(req.headers.authorization)));
}

/** The principal an earlier middleware on this request settled on, if one did. */
export function principalOf(res: Response): Principal | null {
  return (res.locals.principal as Principal | undefined) ?? null;
}

// ------------------------------------------------------------------- the facts

/**
 * What the person is on right now.
 *
 * On an ordinary install the plan belongs to the PC: its trial, or the license
 * key on it, shared by whoever uses it - as it always has been. On a copy that
 * is the system of record, the plan belongs to the account, and a new account
 * gets the same free trial a new PC does, counted from the day it was made.
 */
export function accessFacts(principal: Principal, at: Date = new Date()): AccessFacts {
  const status = licenseStatus(at);
  const paywallOff = status.paywallDisabled;

  // A copy with no paywall - every copy, since AETHQORIN became free. Nothing has lapsed or can,
  // for anyone, on a PC of one's own or on a copy other people share: a lock reason here would
  // put the paywall screen in front of a person the gate lets through.
  if (paywallOff) {
    const plan: EffectivePlan = status.state === "licensed" && !authorityMode() ? status.plan as EffectivePlan : "free";
    return { plan, lockReason: null, paywallOff, accountRequired: authorityMode() };
  }

  if (authorityMode()) {
    const started = principal.account ? Date.parse(principal.account.createdAt) : NaN;
    const inTrial = Number.isFinite(started) && at.getTime() < started + trialDays * 24 * 60 * 60 * 1000;
    return {
      plan: inTrial ? "trial" : "free",
      lockReason: inTrial ? null : "trial_ended",
      paywallOff,
      accountRequired: true
    };
  }

  switch (status.state) {
    case "licensed":
      return { plan: status.plan as EffectivePlan, lockReason: null, paywallOff, accountRequired: false };
    case "trial":
      return { plan: "trial", lockReason: null, paywallOff, accountRequired: false };
    case "license_expired":
      return { plan: "free", lockReason: "license_expired", paywallOff, accountRequired: false };
    default:
      return { plan: "free", lockReason: "trial_ended", paywallOff, accountRequired: false };
  }
}

export function mayUse(principal: Principal, feature: FeatureId, at: Date = new Date()): Decision {
  return decide(principal, accessFacts(principal, at), feature);
}

// ----------------------------------------------------------------- the answers

const lockMessages: Record<LockReason, string> = {
  trial_ended: `Your ${trialDays}-day trial of AETHQORIN has ended. Enter a license key in Settings to keep going.`,
  license_expired: "Your AETHQORIN license has expired. Renew it, or enter a new key, in Settings.",
  subscription_ended: "Your AETHQORIN subscription has ended. Subscribe again to keep going.",
  payment_failed: "Your last AETHQORIN payment did not go through. Update your payment method to keep going."
};

type Refusal = { status: number; body: Record<string, unknown> };

/** The HTTP answer for a refused decision. 402 keeps the shape the screens already listen for. */
export function refusalFor(decision: Extract<Decision, { allowed: false }>, feature: FeatureId): Refusal {
  switch (decision.reason) {
    case "not_signed_in":
      return { status: 401, body: { code: "UNAUTHORIZED", message: "Sign in to use this.", traceId: "trace-local" } };
    case "suspended":
      return {
        status: 403,
        body: { code: "ACCOUNT_SUSPENDED", message: "This account is suspended. Ask whoever runs this copy of AETHQORIN.", traceId: "trace-local" }
      };
    case "not_in_plan":
      return {
        status: 403,
        body: {
          code: "PLAN_DOES_NOT_INCLUDE",
          message: `Your ${defaultPlans[decision.plan].label} plan does not include ${featureCatalogue[feature].label.toLowerCase()}. Upgrade to use it.`,
          feature,
          plan: decision.plan,
          traceId: "trace-local"
        }
      };
    default:
      return {
        status: 402,
        body: {
          code: "PAYMENT_REQUIRED",
          message: lockMessages[decision.reason],
          license: licenseStatus(),
          feature,
          traceId: "trace-local"
        }
      };
  }
}

// ----------------------------------------------------------------- middleware

/**
 * The gate in front of the routes that do the work. Reads stay open, so a locked
 * app still shows what it holds; what is refused is making it do more.
 *
 * Removing is not doing more. A trial or license that has run out locks making
 * new things; it never stands between a person and deleting what they made - a
 * memory, a conversation, a to-do - because the right to take your own data off
 * this PC does not lapse with a payment. (A person who is not signed in where
 * signing in is required, or whose account is suspended, is still refused.)
 */
export function featureGate(feature: FeatureId) {
  return (req: Request, res: Response, next: NextFunction): void => {
    if (req.method === "GET" || req.method === "HEAD" || req.method === "OPTIONS") {
      next();
      return;
    }
    const principal = resolvePrincipal(req);
    const decision = mayUse(principal, feature);
    if (decision.allowed || (req.method === "DELETE" && decision.reason in lockMessages)) {
      res.locals.principal = principal;
      next();
      return;
    }
    const refusal = refusalFor(decision, feature);
    res.status(refusal.status).json(refusal.body);
  };
}

/** The gate in front of the administrator routes: signed in, not suspended, and holding the permission. */
export function requirePermission(permission: Permission) {
  return (req: Request, res: Response, next: NextFunction): void => {
    const principal = resolvePrincipal(req);
    if (!principal.signedIn) {
      res.status(401).json({ code: "UNAUTHORIZED", message: "Sign in to use this.", traceId: "trace-local" });
      return;
    }
    if (principal.status === "suspended" && principal.role !== "owner") {
      res.status(403).json({ code: "ACCOUNT_SUSPENDED", message: "This account is suspended. Ask whoever runs this copy of AETHQORIN.", traceId: "trace-local" });
      return;
    }
    if (!hasPermission(principal.role, permission)) {
      res.status(403).json({ code: "FORBIDDEN", message: "Your account is not allowed to do that.", traceId: "trace-local" });
      return;
    }
    res.locals.principal = principal;
    next();
  };
}

// ------------------------------------------------------------------- the view

export type FeatureView = {
  id: FeatureId;
  label: string;
  description: string;
  allowed: boolean;
  /** Why it is allowed, or why not. */
  via?: Extract<Decision, { allowed: true }>["via"];
  reason?: Extract<Decision, { allowed: false }>["reason"];
};

/** What the screens are told about the caller. Computed here, from the same rules the gate uses, so they cannot disagree. */
export function entitlementView(principal: Principal, at: Date = new Date()) {
  const facts = accessFacts(principal, at);
  const decisions = decideAll(principal, facts);
  const features: FeatureView[] = featureIds.map((id) => {
    const decision = decisions[id];
    return {
      id,
      label: featureCatalogue[id].label,
      description: featureCatalogue[id].description,
      allowed: decision.allowed,
      ...(decision.allowed ? { via: decision.via } : { reason: decision.reason })
    };
  });
  return {
    signedIn: principal.signedIn,
    role: principal.role,
    status: principal.status,
    /** AETHQORIN is free on this copy: no trial, no key, nothing to buy. */
    free: facts.paywallOff,
    plan: facts.plan,
    planLabel: facts.paywallOff ? "Free" : defaultPlans[facts.plan].label,
    lockReason: facts.lockReason,
    accountRequired: facts.accountRequired,
    authority: authorityMode(),
    exempt: principal.role === "owner" || principal.role === "admin",
    features,
    permissions: permissionList.filter((permission) => hasPermission(principal.role, permission))
  };
}

// --------------------------------------------------- a copy other people share

/**
 * What anyone may reach on a copy that other people sign in to (authorityMode): what
 * the sign-in screen and the paywall need before there is an account to speak of, and
 * the sign-in itself. Everything else on such a copy is somebody's data or the copy's
 * own settings, and is answered only to a signed-in account. On a person's own PC
 * nothing changes: there, everyone at the keyboard is the one person it belongs to.
 */
const openOnSharedCopy = ["/health", "/v1/build-info", "/v1/auth/", "/v1/entitlements", "/v1/plans", "/v1/capabilities", "/v1/assist/model", "/v1/updates"];

function underAny(path: string, prefixes: readonly string[]): boolean {
  return prefixes.some((prefix) => path === prefix || path === prefix.replace(/\/$/, "") || path.startsWith(prefix.endsWith("/") ? prefix : `${prefix}/`));
}

/** The one route a media pass opens (mediaTicket.ts): reading a workspace file. It changes nothing. */
export const mediaPassRoute = "/v1/files/raw";

/**
 * The account a picture, video or sound address speaks for: its media pass, on the one
 * route a pass opens. Null for anything else, for a pass that is not good, and for an
 * account that is gone - so the request is treated as anyone else's without a sign-in.
 */
export function mediaPassPrincipal(req: { method: string; path: string; query: Request["query"] }): Principal | null {
  if ((req.method !== "GET" && req.method !== "HEAD") || req.path !== mediaPassRoute) return null;
  const accountId = accountIdForMediaTicket(req.query.ticket);
  const account = accountId ? findAccount(accountId) : null;
  return account ? principalFor(account) : null;
}

/** On a shared copy, a sign-in for every route but the ones a sign-in needs. */
export function requireSignInOnSharedCopy() {
  return (req: Request, res: Response, next: NextFunction): void => {
    if (!authorityMode() || req.method === "OPTIONS" || underAny(req.path, openOnSharedCopy)) {
      next();
      return;
    }

    // Only the dedicated bridge middleware may authorize these exact requests.
    if (
      req.method === "POST" &&
      (req.path === "/v1/unreal/bridge/poll" ||
        req.path === "/v1/unreal/bridge/complete" ||
        req.path === "/v1/unreal/changes/poll" ||
        req.path === "/v1/unreal/changes/complete") &&
      res.locals.unrealBridgeAuthenticated === true
    ) {
      next();
      return;
    }

    // The paywall reads the PC's license to know what to say; the key itself is changed by the owner only (below).
    if (req.path === "/v1/license" && req.method === "GET") {
      next();
      return;
    }

    // A picture, video or sound cannot send a header; its address carries a media pass instead.
    const principal = mediaPassPrincipal(req) ?? resolvePrincipal(req);
    if (!principal.signedIn) {
      res.status(401).json({ code: "UNAUTHORIZED", message: "Sign in to use this copy of AETHQORIN.", traceId: "trace-local" });
      return;
    }
    if (principal.status === "suspended" && principal.role !== "owner") {
      res.status(403).json({ code: "ACCOUNT_SUSPENDED", message: "This account is suspended. Ask whoever runs this copy of AETHQORIN.", traceId: "trace-local" });
      return;
    }
    res.locals.principal = principal;
    next();
  };
}

/**
 * The routes that change the copy itself rather than do the work a plan covers: its
 * license, the email account it sends from (and its password), what is installed and
 * loaded, the network check, the preferences everyone shares, opening a file on the
 * host PC, and the database servers it reaches (and their passwords). On a shared copy
 * those are the owner's (settings.manage); on a person's own PC they are, as ever, the
 * person's. The features themselves - the assistant, commands, schedules, the flow, apps - stay what the plan and the role say (entitlements.ts), so
 * an administrator still uses everything in the product.
 */
const managedOnSharedCopy = ["/v1/license", "/v1/messaging", "/v1/setup", "/v1/system/models", "/v1/network", "/v1/preferences", "/v1/files/open", "/v1/databases"];

/** On a shared copy, a change to the copy itself needs the owner. */
export function requireOwnerForCopyChangesOnSharedCopy() {
  return (req: Request, res: Response, next: NextFunction): void => {
    const reads = req.method === "GET" || req.method === "HEAD" || req.method === "OPTIONS";
    if (!authorityMode() || reads || !underAny(req.path, managedOnSharedCopy)) {
      next();
      return;
    }
    requirePermission("settings.manage")(req, res, next);
  };
}
