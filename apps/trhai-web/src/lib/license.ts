// The paywall, from the interface's side: what the API says about the trial
// or license, and the one event that opens the paywall screen when a request
// is refused for want of one.
//
// Nothing here knows about money. Buying happens on the owner's checkout
// page, opened in the browser; what comes back is a key, pasted in here.
//
// AETHQORIN is free (the owner's decision of 2026-11-05), so on an ordinary copy the
// API reports paywallDisabled and nothing locks. A key then does one job: an owner
// or administrator key says who looks after the accounts on the copy.

import { apiBaseUrl, apiDelete, apiFetch, apiGet, licenseEventName, requestHeaders } from "./api";

export type Plan = "personal" | "pro" | "team";
export type LicenseState = "free" | "trial" | "licensed" | "trial_expired" | "license_expired";

export type LicenseStatus = {
  state: LicenseState;
  locked: boolean;
  plan: Plan | "trial" | "free";
  /** Null where there is no trial: AETHQORIN is free on this copy. */
  trialStartedAt: string | null;
  trialEndsAt: string | null;
  trialDaysLeft: number;
  license: { id: string; plan: Plan; email: string; issuedAt: string; expiresAt?: string | null; seats?: number; role?: "owner" | "admin" } | null;
  checkoutUrl: string | null;
  priceText: string | null;
  paywallDisabled: boolean;
  /** The trial record on this PC had been changed by hand, which ends the trial. */
  trialTampered?: boolean;
};

/** Fired on window when the API answers 402, and after a key is activated or removed. */
export const licenseEvent = licenseEventName;

export function announceLicenseChange(detail: "locked" | "changed"): void {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent(licenseEvent, { detail }));
}

export async function readLicense(): Promise<LicenseStatus | null> {
  const result = await apiGet<LicenseStatus>("/v1/license");
  return result.ok ? result.data : null;
}

export type ActivateOutcome = { ok: true; status: LicenseStatus } | { ok: false; reason: string };

export async function activateKey(key: string): Promise<ActivateOutcome> {
  try {
    const response = await apiFetch(`${apiBaseUrl}/v1/license/activate`, {
      method: "POST",
      headers: requestHeaders({ "Content-Type": "application/json" }),
      body: JSON.stringify({ key })
    });
    const payload = await response.json().catch(() => null) as { data?: LicenseStatus; message?: string } | null;
    if (!response.ok || !payload?.data) {
      return { ok: false, reason: payload?.message ?? `The service answered ${response.status}.` };
    }
    announceLicenseChange("changed");
    return { ok: true, status: payload.data };
  } catch {
    return { ok: false, reason: "AETHQORIN's service could not be reached." };
  }
}

export async function removeKey(): Promise<boolean> {
  const result = await apiDelete("/v1/license");
  if (result.ok) announceLicenseChange("changed");
  return result.ok;
}

/** The plan's name as people see it. */
export function planLabel(plan: Plan | "trial" | "free"): string {
  switch (plan) {
    case "personal": return "Personal";
    case "pro": return "Pro";
    case "team": return "Team";
    case "free": return "Free";
    default: return "Free trial";
  }
}

/** One line saying where things stand, for the settings section and the top of the paywall. */
export function describeLicense(status: LicenseStatus): string {
  if (status.paywallDisabled) return "AETHQORIN is free: no trial, no key and nothing to pay. Everything in it is open.";
  const trialEnd = status.trialEndsAt ? new Date(status.trialEndsAt).toLocaleDateString() : "an earlier date";
  switch (status.state) {
    case "licensed":
      return status.license?.expiresAt
        ? `${planLabel(status.plan)} plan, licensed to ${status.license.email}, until ${new Date(status.license.expiresAt).toLocaleDateString()}.`
        : `${planLabel(status.plan)} plan, licensed to ${status.license?.email ?? "you"}. It does not expire.`;
    case "license_expired":
      return `Your ${planLabel(status.plan)} license expired on ${status.license?.expiresAt ? new Date(status.license.expiresAt).toLocaleDateString() : "an earlier date"}.`;
    case "trial_expired":
      return status.trialTampered
        ? "The trial record on this PC had been changed by hand, so the free trial has ended. A license key unlocks AETHQORIN."
        : `Your free trial ended on ${trialEnd}.`;
    default:
      return status.trialDaysLeft === 1
        ? "Free trial: this is the last day."
        : `Free trial: ${status.trialDaysLeft} days left, until ${trialEnd}.`;
  }
}

/** Opens the owner's checkout page in the browser (the desktop shell hands web links to the OS). */
export function openCheckout(url: string): void {
  if (!/^https?:\/\//i.test(url)) return;
  window.open(url, "_blank", "noopener,noreferrer");
}
