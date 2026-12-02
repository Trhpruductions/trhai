"use client";

import { useEffect, useState, type FormEvent } from "react";
import { Icon } from "../os/ui/Icon";
import {
  activateKey, describeLicense, licenseEvent, openCheckout, planLabel, readLicense, removeKey, type LicenseStatus
} from "../lib/license";
import "./paywall.css";

// Plan, in settings: where things stand and the key. AETHQORIN is free, so on an
// ordinary copy that is the word Free and a box for the one kind of key still
// worth having. With the paywall switched back on it is where to buy as well,
// and the form is the one the paywall screen uses, so a key can be entered from
// either place.

export function LicenseKeyForm({ onActivated, autoFocus = false, free = false }: { onActivated?: (status: LicenseStatus) => void; autoFocus?: boolean; free?: boolean }) {
  const [key, setKey] = useState("");
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ tone: "ok" | "bad"; text: string } | null>(null);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!key.trim()) {
      setNote({ tone: "bad", text: "Paste the key first." });
      return;
    }
    setBusy(true);
    setNote(null);
    const result = await activateKey(key);
    setBusy(false);
    if (!result.ok) {
      setNote({ tone: "bad", text: result.reason });
      return;
    }
    setKey("");
    setNote({ tone: "ok", text: result.status.paywallDisabled ? "The key is on this PC." : `Thank you. ${planLabel(result.status.plan)} plan is active on this PC.` });
    onActivated?.(result.status);
  };

  return (
    <form className="paywall-key" onSubmit={submit}>
      <label className="paywall-key-label" htmlFor="license-key">{free ? "Owner or administrator key" : "License key"}</label>
      <div className="paywall-key-row">
        <input
          id="license-key"
          className="paywall-key-input"
          value={key}
          onChange={(event) => setKey(event.target.value)}
          placeholder="TRHAI-…"
          spellCheck={false}
          autoComplete="off"
          autoFocus={autoFocus}
          aria-describedby={note ? "license-key-note" : undefined}
        />
        <button type="submit" className="os-btn os-btn-primary" disabled={busy}>
          <Icon name="check" size={15} />{busy ? "Checking…" : "Activate"}
        </button>
      </div>
      {note ? <p id="license-key-note" className={`paywall-note ${note.tone}`} role={note.tone === "bad" ? "alert" : "status"}>{note.text}</p> : null}
    </form>
  );
}

export function BuyButton({ status, primary = true }: { status: LicenseStatus; primary?: boolean }) {
  if (!status.checkoutUrl) {
    return <p className="os-faint os-small">Where to buy has not been set up on this copy yet. Ask whoever gave you AETHQORIN for a license key.</p>;
  }
  const label = status.state === "licensed" ? "Buy another seat" : status.state === "license_expired" ? "Renew" : "Buy a license";
  return (
    <button type="button" className={`os-btn ${primary ? "os-btn-primary" : ""}`} onClick={() => openCheckout(status.checkoutUrl as string)}>
      <Icon name="external" size={15} />{label}{status.priceText ? ` · ${status.priceText}` : ""}
    </button>
  );
}

/** A copy with no paywall: nothing to pay, nothing to count down, and the key only if there is a reason for one. */
function FreePlan({ status, onRemove }: { status: LicenseStatus; onRemove: () => void }) {
  return (
    <>
      <div className="billing-status">
        <span className="os-label">Current plan</span>
        <strong className="billing-plan">Free</strong>
        <p>{describeLicense(status)}</p>
      </div>
      {status.license ? (
        <>
          <dl className="os-kv">
            <div><dt>Key issued to</dt><dd className="os-mono">{status.license.email}</dd></div>
            <div><dt>Key id</dt><dd className="os-mono">{status.license.id}</dd></div>
            {status.license.role ? <div><dt>It makes that account</dt><dd>{status.license.role === "owner" ? "The owner" : "An administrator"}</dd></div> : null}
          </dl>
          <div className="os-view-actions">
            <button type="button" className="os-btn os-btn-danger" onClick={onRemove}><Icon name="trash" size={15} />Remove key from this PC</button>
          </div>
        </>
      ) : null}
      <p className="os-faint os-small">
        You do not need a key to use anything in AETHQORIN. If you were given an owner or administrator key, enter it here: it lets the
        account with that email look after the other accounts on this copy.
      </p>
      <LicenseKeyForm free />
    </>
  );
}

export function BillingPanel() {
  const [status, setStatus] = useState<LicenseStatus | null>(null);
  const [failed, setFailed] = useState(false);

  // Read on open, and again whenever a key is activated or removed anywhere
  // in the app (both announce it).
  useEffect(() => {
    let alive = true;
    const read = () => {
      void readLicense().then((next) => {
        if (!alive) return;
        setStatus(next);
        setFailed(next === null);
      });
    };
    read();
    window.addEventListener(licenseEvent, read);
    return () => { alive = false; window.removeEventListener(licenseEvent, read); };
  }, []);

  const remove = async () => {
    if (!window.confirm("Remove the key from this PC? You can enter it again at any time.")) return;
    await removeKey();
  };

  return (
    <section className="os-panel billing-panel">
      <header className="os-panel-head"><h3 className="os-panel-title">Plan</h3></header>
      <div className="os-panel-body">
        {failed ? <p className="paywall-note bad">AETHQORIN&rsquo;s service is not answering, so the plan cannot be read right now.</p> : null}
        {!status && !failed ? <p className="os-faint">Reading…</p> : null}
        {status?.paywallDisabled ? <FreePlan status={status} onRemove={() => void remove()} /> : null}
        {status && !status.paywallDisabled ? (
          <>
            <div className={`billing-status ${status.locked ? "locked" : ""}`}>
              <span className="os-label">{status.locked ? "Locked" : "Current plan"}</span>
              <strong className="billing-plan">{planLabel(status.plan)}</strong>
              <p>{describeLicense(status)}</p>
            </div>

            <dl className="os-kv">
              {status.trialStartedAt ? <div><dt>Trial began</dt><dd className="os-mono">{new Date(status.trialStartedAt).toLocaleDateString()}</dd></div> : null}
              {status.trialEndsAt ? <div><dt>Trial ends</dt><dd className="os-mono">{new Date(status.trialEndsAt).toLocaleDateString()}</dd></div> : null}
              {status.license ? <div><dt>Licensed to</dt><dd className="os-mono">{status.license.email}</dd></div> : null}
              {status.license ? <div><dt>Key id</dt><dd className="os-mono">{status.license.id}</dd></div> : null}
              {status.license?.seats ? <div><dt>Seats</dt><dd className="os-mono">{status.license.seats}</dd></div> : null}
            </dl>

            <div className="os-view-actions">
              <BuyButton status={status} primary={status.state !== "licensed"} />
              {status.license ? <button type="button" className="os-btn os-btn-danger" onClick={() => void remove()}><Icon name="trash" size={15} />Remove key from this PC</button> : null}
            </div>

            <p className="os-faint os-small">
              Paying happens on a web page, in your browser; AETHQORIN itself never sees a card. What you get back is a license key.
              Paste it below and this PC is unlocked, with no account and no internet needed afterwards.
            </p>
            <LicenseKeyForm />
          </>
        ) : null}
      </div>
    </section>
  );
}
