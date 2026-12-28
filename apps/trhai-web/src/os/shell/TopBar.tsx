"use client";

import { useEffect, useRef, useState } from "react";
import { Icon } from "../ui/Icon";
import { useNav } from "../state/nav";
import { useSystem } from "../state/system";
import { useNotices } from "../state/notify";
import { useVoice } from "../state/assistant";
import { useAccount } from "../../components/AppGate";
import { useMenuKeys } from "../../hooks/useMenuKeys";
import { useEntitlements } from "../../hooks/useEntitlements";
import { accountRole } from "../../lib/access";
import { viewById } from "../views";

/** An account name as a person is addressed - read from the OS, never invented. */
function displayName(username: string): string {
  const trimmed = username.trim();
  return trimmed ? trimmed.charAt(0).toUpperCase() + trimmed.slice(1) : "";
}

export function TopBar() {
  const { view, go, setPaletteOpen, noticesOpen, setNoticesOpen } = useNav();
  const { online, modelName, identity, capabilities } = useSystem();
  const { unread } = useNotices();
  const { mic, speech } = useVoice();
  const account = useAccount();
  const access = useEntitlements(account.account?.id ?? null);
  const current = viewById(view);

  // The clock fills in on the client; a server-rendered time disagrees a second later.
  const [clock, setClock] = useState<Date | null>(null);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- client-only clock
    setClock(new Date());
    const ticker = window.setInterval(() => setClock(new Date()), 15_000);
    return () => window.clearInterval(ticker);
  }, []);

  const [menuOpen, setMenuOpen] = useState(false);
  const menu = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!menuOpen) return;
    const close = (event: PointerEvent) => {
      if (!menu.current?.contains(event.target as Node)) setMenuOpen(false);
    };
    window.addEventListener("pointerdown", close);
    return () => window.removeEventListener("pointerdown", close);
  }, [menuOpen]);
  // The arrows move through it; Escape closes it and puts the keyboard back on the button.
  const menuList = useMenuKeys<HTMLDivElement>(menuOpen, () => setMenuOpen(false));

  const signedIn = account.account;
  const name = signedIn ? signedIn.displayName : identity ? displayName(identity.username) : "";
  const initials = (name || "?").split(/\s+/).map((part) => part.charAt(0)).join("").slice(0, 2).toUpperCase();

  return (
    <header className="os-topbar">
      <div className="os-topbar-title">
        <span className="os-label">{current.group}</span>
        <h2>{current.label}</h2>
      </div>

      <button type="button" className="os-search-trigger" onClick={() => setPaletteOpen(true)} aria-label="Search or run a command (Ctrl+K)">
        <Icon name="search" size={16} />
        <span>Search, or run a command…</span>
        <span className="os-search-keys"><kbd className="os-kbd">Ctrl</kbd><kbd className="os-kbd">K</kbd></span>
      </button>

      <div className="os-topbar-right">
        <div className="os-status-cluster" aria-label="System status">
          <button type="button" className={`os-chip ${online ? "ok" : online === false ? "danger" : ""}`} onClick={() => go("network")} title={`${online ? "The local API is answering" : online === false ? "The local API is not answering" : "Asking the local API"}. Opens Network.`}>
            <span className={`os-dot ${online ? "ok" : online === false ? "danger" : "warn"}`} aria-hidden="true" />
            {online === null ? "Connecting" : online ? "Online" : "Offline"}
          </button>
          <button type="button" className={`os-chip ${modelName ? "accent" : "warn"} os-chip-model`} onClick={() => go("system")} title={`${modelName ? `Chat model: ${modelName}` : online === false ? "The model is not known while the local API is away" : "No local model is loaded"}. Opens System.`}>
            <span className="os-chip-model-name">{modelName ?? (online === false ? "Model unknown" : "No model")}</span>
          </button>
          {/* Said only when it is on: that is the state worth knowing from any screen. */}
          {capabilities?.codeExecution ? (
            <button type="button" className="os-chip warn" onClick={() => go("settings")} title="AETHQORIN may run commands on this PC. Opens Settings.">Machine control</button>
          ) : null}
          {mic.listening ? <button type="button" className="os-chip accent" onClick={() => go("voice")}><span className="os-dot accent live" aria-hidden="true" />Listening</button> : null}
          {speech.speaking ? <button type="button" className="os-chip violet" onClick={() => go("voice")}>Speaking</button> : null}
        </div>

        {/* Mute, from every screen: replies and reminders stop being read aloud, and anything being
            read now stops at once. The same switch as "Read replies aloud" on the Voice screen. */}
        {speech.engine !== "none" || speech.speaking ? (
          <button
            type="button"
            className={`os-btn os-btn-ghost os-btn-icon os-mute${speech.enabled ? "" : " on"}`}
            aria-label={speech.enabled ? "Mute voice playback" : "Unmute voice playback"}
            aria-pressed={!speech.enabled}
            data-tip={speech.enabled ? "Mute voice" : "Voice muted - click to unmute"}
            data-tip-pos="below"
            onClick={() => speech.setEnabled(!speech.enabled)}
          >
            <Icon name={speech.enabled ? "speaker" : "speakerOff"} size={18} />
          </button>
        ) : null}

        <button
          type="button"
          className={`os-btn os-btn-ghost os-btn-icon os-bell${noticesOpen ? " on" : ""}`}
          aria-label={unread > 0 ? `Notifications, ${unread} unread` : "Notifications"}
          aria-expanded={noticesOpen}
          data-tip="Notifications"
          data-tip-pos="below"
          onClick={() => setNoticesOpen(!noticesOpen)}
        >
          <Icon name="bell" size={18} />
          {unread > 0 ? <span className="os-bell-count">{unread > 9 ? "9+" : unread}</span> : null}
        </button>

        <span className="os-clock os-mono" aria-label="Time" title={clock?.toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "long", year: "numeric" })}>
          {clock ? clock.toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" }) : "--:--"}
        </span>

        <div className="os-identity" ref={menu}>
          <button type="button" className="os-identity-btn" onClick={() => setMenuOpen(!menuOpen)} aria-expanded={menuOpen} aria-haspopup="menu">
            {/* The name and role are hidden on a narrow window (shell.css); this keeps the button named. */}
            <span className="sr-only">Account menu</span>
            <span className="os-avatar" aria-hidden="true">{initials}</span>
            <span className="os-identity-text">
              <span className="os-identity-name">{name || "…"}</span>
              <span className="os-identity-role">{accountRole(Boolean(signedIn), access)}</span>
            </span>
            <Icon name="chevronDown" size={14} />
          </button>
          {menuOpen ? (
            <div className="os-menu" role="menu" ref={menuList}>
              <div className="os-menu-head">
                <strong>{name || "This PC"}</strong>
                <span>{signedIn ? signedIn.email : identity ? `${identity.username} on ${identity.hostname}` : "Local owner access"}</span>
              </div>
              <button type="button" role="menuitem" onClick={() => { setMenuOpen(false); go("settings"); }}>
                <Icon name="sliders" size={16} />Settings
              </button>
              {signedIn ? (
                <button type="button" role="menuitem" onClick={() => { setMenuOpen(false); void account.signOut(); }}>
                  <Icon name="logout" size={16} />Sign out
                </button>
              ) : (
                <button type="button" role="menuitem" onClick={() => { setMenuOpen(false); account.openSignIn(); }}>
                  <Icon name="user" size={16} />Sign in to an account
                </button>
              )}
            </div>
          ) : null}
        </div>
      </div>
    </header>
  );
}
