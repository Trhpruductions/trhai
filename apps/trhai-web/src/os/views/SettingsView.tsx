"use client";

import { useEffect, useRef, useState } from "react";
import { defaultPersonality, type PersonalityId } from "@ascend/shared";
import { AccountPanel } from "../../components/AccountPanel";
import { ActivityPanel } from "../../components/ActivityPanel";
import { AccessPanel } from "../../components/AccessPanel";
import { AdminPanel } from "../../components/AdminPanel";
import { BillingPanel } from "../../components/BillingPanel";
import { UpdatesPanel } from "../../components/UpdatesPanel";
import { SetupPanel } from "../../components/SetupPanel";
import { MessagingPanel } from "../../components/MessagingPanel";
import { DatabasesPanel } from "../../components/DatabasesPanel";
import { VoicePicker } from "../../components/VoicePicker";
import { PersonalityPicker } from "../../components/PersonalityPicker";
import { AgentPicker } from "../../components/AgentPicker";
import { PrivacyPanel } from "../../components/PrivacyPanel";
import { LegalPanel } from "../../components/LegalPanel";
import { LegalLink } from "../../components/LegalDialog";
import { isLegalDocId, type LegalDocId } from "@ascend/shared";
import { useAccount } from "../../components/AppGate";
import { apiGet } from "../../lib/api";
import { mayManagePeople } from "../../lib/access";
import { useEntitlements } from "../../hooks/useEntitlements";
import { formatBytes } from "../../lib/files";
import { readStoredPersonality, writeStoredPersonality } from "../../lib/personality";
import { aboutVersion, filterSections, isSectionId, sectionNeedsBringingIntoView, sections, type SectionId } from "../../lib/settings";
import { KeyboardPanel } from "../../components/KeyboardPanel";
import {
  applyTheme, defaultAccent, defaultBackdrop, defaultTheme, readStoredAccent, readStoredBackdrop, readStoredTheme, resolveTheme, writeStoredAccent,
  writeStoredBackdrop, writeStoredTheme, type Accent, type BackdropMode, type Theme, type ThemeChoice
} from "../../lib/theme";
import { chooseAgent } from "../../lib/agents";
import { Icon } from "../ui/Icon";
import { ViewFrame } from "../ui/ViewFrame";
import { useAssistantState, useVoice } from "../state/assistant";
import { useNav } from "../state/nav";
import { useNotify } from "../state/notify";
import { useSystem } from "../state/system";
import { detailFromHash } from "../views";
import "./views.css";
import { PermissionsPanel } from "./PermissionsPanel";
import { optionalStorage } from "../../lib/storageConsent";
import { Waiting } from "../ui/Waiting";

// Settings as an app: the sections down the side, one open beside them, its
// place in the address (#settings/voice) so a link or the command palette can
// open it. Everything that was here stays; Notifications, Data and privacy,
// and About are new, and every one of their facts is read from where it is
// true - the browser's own permission, the files on disk, the build itself.

const backgrounds: Array<{ id: BackdropMode; label: string; detail: string }> = [
  { id: "living", label: "Living scene", detail: "The key art, with stars, light and the pedestal following what AETHQORIN is doing." },
  { id: "still", label: "Still scene", detail: "The key art with nothing moving over it." },
  { id: "plain", label: "Plain", detail: "A quiet dark field. Lightest on a slower machine." }
];

const themes: Array<{ id: ThemeChoice; label: string; detail: string }> = [
  { id: "dark", label: "Dark", detail: "The system as it was drawn: light words on a dark field." },
  { id: "light", label: "Light", detail: "Dark words on a pale field, for a bright room or easier reading. The background is a plain light field." },
  { id: "system", label: "Match Windows", detail: "Light or dark as Windows is set, and it changes when Windows does." }
];

/** Settings > Appearance: light or dark, then what stands behind the whole shell. */
function AppearancePanel() {
  const [choice, setChoice] = useState<ThemeChoice>(defaultTheme);
  const [showing, setShowing] = useState<Theme>("dark");
  const chosen = useRef<ThemeChoice>(defaultTheme);
  useEffect(() => {
    const stored = readStoredTheme(optionalStorage());
    chosen.current = stored;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- a stored preference, unknowable on the server
    setChoice(stored);
    setShowing(document.documentElement.getAttribute("data-theme") === "light" ? "light" : "dark");
    // While "Match Windows" is chosen the page follows Windows (applyTheme's own watch); this keeps the words
    // here in step. Worked out from the change itself, not read off the page: the two watches fire in no set order.
    const watch = window.matchMedia?.("(prefers-color-scheme: light)");
    const follow = (event: MediaQueryListEvent) => {
      if (chosen.current === "system") setShowing(resolveTheme("system", event.matches));
    };
    watch?.addEventListener("change", follow);
    return () => watch?.removeEventListener("change", follow);
  }, []);
  const current = themes.find((option) => option.id === choice) ?? themes[0];
  return (
    <>
      <section className="os-panel">
        <header className="os-panel-head"><h3 className="os-panel-title">Theme</h3>
          {choice === "system" ? <span className="os-chip">Now {showing}</span> : null}
        </header>
        <div className="os-panel-body os-stack">
          <div className="os-choice" role="radiogroup" aria-label="Theme">
            {themes.map((option) => (
              <button key={option.id} type="button" role="radio" aria-checked={choice === option.id} className={choice === option.id ? "on" : ""}
                onClick={() => {
                  setChoice(option.id);
                  chosen.current = option.id;
                  writeStoredTheme(optionalStorage(), option.id);
                  setShowing(applyTheme(option.id));
                }}>
                {option.label}
              </button>
            ))}
          </div>
          <p className="os-faint os-small">{current.detail}</p>
        </div>
      </section>
      <BackgroundPanel light={showing === "light"} />
    </>
  );
}

/** Settings > Appearance: what stands behind the whole shell. */
function BackgroundPanel({ light }: { light: boolean }) {
  const [mode, setMode] = useState<BackdropMode>(defaultBackdrop);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- a stored preference, unknowable on the server
    setMode(readStoredBackdrop(optionalStorage()));
  }, []);
  const current = backgrounds.find((option) => option.id === mode) ?? backgrounds[0];
  return (
    <section className="os-panel">
      <header className="os-panel-head"><h3 className="os-panel-title">Background</h3></header>
      <div className="os-panel-body os-stack">
        <div className="os-choice" role="radiogroup" aria-label="Background">
          {backgrounds.map((option) => (
            <button key={option.id} type="button" role="radio" aria-checked={mode === option.id} className={mode === option.id ? "on" : ""}
              onClick={() => {
                setMode(option.id);
                writeStoredBackdrop(optionalStorage(), option.id);
                document.documentElement.setAttribute("data-backdrop", option.id);
              }}>
              {option.label}
            </button>
          ))}
        </div>
        <p className="os-faint os-small">{light ? "Used when the theme is dark. The light theme always stands on a plain light field." : current.detail}</p>
      </div>
    </section>
  );
}

/** Settings > Notifications: the browser's own permission, as it stands. */
function NotificationsPanel() {
  const [permission, setPermission] = useState<NotificationPermission | "unsupported" | null>(null);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the browser's permission, unknowable on the server
    setPermission(typeof Notification === "undefined" ? "unsupported" : Notification.permission);
  }, []);
  const ask = async () => setPermission(await Notification.requestPermission());
  return (
    <section className="os-panel">
      <header className="os-panel-head"><h3 className="os-panel-title">Desktop notifications</h3>
        {permission && permission !== "unsupported" ? <span className={`os-chip ${permission === "granted" ? "ok" : permission === "denied" ? "warn" : ""}`}>{permission === "granted" ? "On" : permission === "denied" ? "Blocked" : "Not asked yet"}</span> : null}
      </header>
      <div className="os-panel-body os-stack">
        <p className="os-small os-dim">Reminders, and the result of every scheduled run, show inside AETHQORIN either way. With this on they also reach the desktop, so you see them while AETHQORIN is in the background.</p>
        {permission === "default" ? <button type="button" className="os-btn os-btn-sm os-btn-primary" onClick={() => void ask()}><Icon name="bell" size={14} />Allow desktop notifications</button> : null}
        {permission === "denied" ? <p className="os-faint os-small">Blocked for this page. Allow notifications for it in the browser&rsquo;s site settings, then come back.</p> : null}
        {permission === "unsupported" ? <p className="os-faint os-small">This browser cannot show desktop notifications.</p> : null}
      </div>
    </section>
  );
}

type DataInventory = {
  directory: string; keyFile: string; workspace: string;
  files: Array<{ name: string; about: string; bytes: number; modifiedAt: number; encrypted: boolean }>;
};

/** Settings > Data and privacy: every store on disk, and whether it is really encrypted. */
function DataPanel() {
  const { notify } = useNotify();
  const { go } = useNav();
  const [inventory, setInventory] = useState<DataInventory | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  useEffect(() => {
    void apiGet<DataInventory>("/v1/system/data").then((result) => {
      if (result.ok) setInventory(result.data);
      else setProblem(result.reason);
    });
  }, []);
  const copy = async (value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      notify({ level: "success", title: "Copied", body: value, source: "SETTINGS" });
    } catch {
      notify({ level: "error", title: "Could not copy", body: "The clipboard is not available here.", source: "SETTINGS" });
    }
  };
  const plain = inventory?.files.filter((file) => !file.encrypted) ?? [];
  return (
    <>
      <section className="os-panel">
        <header className="os-panel-head"><h3 className="os-panel-title">Where it is kept</h3></header>
        <div className="os-panel-body os-stack">
          <p className="os-small os-dim">Everything AETHQORIN keeps is on this PC. Replies are written here, by the model here; nothing is kept anywhere else.</p>
          {problem ? <p className="os-task-alert"><Icon name="alert" size={14} />{problem}</p> : null}
          {inventory ? (
            <dl className="os-kv os-data-paths">
              {[["Your data", inventory.directory], ["The key that encrypts it", inventory.keyFile], ["The workspace", inventory.workspace]].map(([label, value]) => (
                <div key={label}>
                  <dt>{label}</dt>
                  <dd><span className="os-mono">{value}</span>
                    <button type="button" className="os-btn os-btn-ghost os-btn-icon os-btn-sm" aria-label={`Copy ${label}`} onClick={() => void copy(value)}><Icon name="copy" size={13} /></button>
                  </dd>
                </div>
              ))}
            </dl>
          ) : !problem ? <Waiting>Reading…</Waiting> : null}
        </div>
      </section>
      <section className="os-panel">
        <header className="os-panel-head">
          <h3 className="os-panel-title">What is stored</h3>
          {inventory ? <span className={`os-chip ${plain.length ? "warn" : "ok"}`}>{plain.length ? `${plain.length} not encrypted` : "All encrypted"}</span> : null}
        </header>
        <div className="os-panel-body os-stack">
          {inventory ? (
            <ul className="os-data-files">
              {inventory.files.map((file) => (
                <li key={file.name}>
                  <div className="os-data-file-text">
                    <strong>{file.about}</strong>
                    <span className="os-faint os-small"><span className="os-mono">{file.name}</span> · {formatBytes(file.bytes)} · changed {new Date(file.modifiedAt).toLocaleDateString()}</span>
                  </div>
                  <span className={`os-chip ${file.encrypted ? "ok" : "warn"}`}>{file.encrypted ? "Encrypted" : "Not encrypted"}</span>
                </li>
              ))}
            </ul>
          ) : null}
          <p className="os-faint os-small">Read from each file&rsquo;s own first bytes, not assumed. Encrypted files use AES-256-GCM with the key above; anyone with this PC&rsquo;s login can read that key, so it guards against a copied folder, not against someone at the keyboard.</p>
          <div className="os-data-links">
            <button type="button" className="os-btn os-btn-sm" onClick={() => go("memory")}><Icon name="pin" size={13} />Memories</button>
            <button type="button" className="os-btn os-btn-sm" onClick={() => go("chat")}><Icon name="message" size={13} />Conversations</button>
            <button type="button" className="os-btn os-btn-sm" onClick={() => go("tasks")}><Icon name="check" size={13} />Finished work</button>
            <button type="button" className="os-btn os-btn-sm os-btn-primary" onClick={() => go("settings", "privacy")}>Copy or erase my data</button>
          </div>
          <p className="os-faint os-small">What is kept, what leaves this PC and for how long: the <LegalLink id="privacy" />.</p>
        </div>
      </section>
    </>
  );
}

type BuildInfo = {
  apiVersion: string; webVersion: string; desktopVersion: string; environment: string;
  gitCommitShort: string | null; gitBranch: string | null; gitCommitDate: string | null; gitDirty: boolean | null; serverStartedAt: string;
};

/** Settings > About: the build, from the build itself. */
function AboutPanel() {
  const { modelName } = useSystem();
  const [build, setBuild] = useState<BuildInfo | null>(null);
  useEffect(() => {
    void apiGet<BuildInfo>("/v1/build-info").then((result) => { if (result.ok) setBuild(result.data); });
  }, []);
  const version = build ? aboutVersion(build) : null;
  return (
    <section className="os-panel">
      <header className="os-panel-head"><h3 className="os-panel-title">About AETHQORIN</h3></header>
      <div className="os-panel-body">
        {!build || !version ? <Waiting>Reading…</Waiting> : (
          <dl className="os-kv">
            <div><dt>Version</dt><dd className="os-mono">{version.version}</dd></div>
            {version.parts ? <div><dt>Parts that differ</dt><dd className="os-mono">{version.parts} (running from source)</dd></div> : null}
            {build.gitCommitShort ? <div><dt>Build</dt><dd className="os-mono">{build.gitCommitShort}{build.gitBranch ? ` on ${build.gitBranch}` : ""}{build.gitDirty ? " · with changes not yet committed" : ""}</dd></div> : null}
            {build.gitCommitDate ? <div><dt>Built from a commit of</dt><dd className="os-mono">{new Date(build.gitCommitDate).toLocaleString()}</dd></div> : null}
            <div><dt>Running as</dt><dd className="os-mono">{build.environment}</dd></div>
            <div><dt>Service started</dt><dd className="os-mono">{new Date(build.serverStartedAt).toLocaleString()}</dd></div>
            <div><dt>Model</dt><dd className="os-mono">{modelName ?? "none answering"}</dd></div>
          </dl>
        )}
      </div>
    </section>
  );
}

export function SettingsView() {
  const account = useAccount();
  const { speech } = useVoice();
  const { agent, setAgent } = useAssistantState();
  const { go } = useNav();
  const [personalityId, setPersonalityId] = useState<PersonalityId>(defaultPersonality);
  const [accent, setAccent] = useState<Accent>(defaultAccent);
  const [section, setSection] = useState<SectionId>("account");
  // What is open within a section: for Legal, which text ("#settings/legal/privacy").
  const [subsection, setSubsection] = useState<string | null>(null);
  const [query, setQuery] = useState("");

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- stored preferences, unknowable on the server
    setPersonalityId(readStoredPersonality(optionalStorage()));
    setAccent(readStoredAccent(optionalStorage()));
  }, []);

  // The open section is whatever the address says.
  useEffect(() => {
    const read = () => {
      const detail = detailFromHash(window.location.hash);
      const [head, ...rest] = (detail ?? "").split("/");
      setSection(isSectionId(head) ? head : "account");
      setSubsection(rest.length ? rest.join("/") : null);
    };
    read();
    window.addEventListener("hashchange", read);
    return () => window.removeEventListener("hashchange", read);
  }, []);

  // Who may look after accounts is read from the service, which refuses anyone else
  // whatever the screen shows: this only decides whether the section is offered.
  const entitlements = useEntitlements(account.account?.id ?? null);
  const canManagePeople = mayManagePeople(entitlements);
  const shown = filterSections(query).filter((entry) => entry.id !== "people" || canManagePeople);
  const shownSection: SectionId = section === "people" && !canManagePeople ? "account" : section;
  const open = (id: SectionId) => go("settings", id === "account" ? null : id);
  const current = sections.find((entry) => entry.id === shownSection) ?? sections[0];

  // A section opened from low in the list is brought into view; otherwise its body opened out of
  // sight above (or, on a narrow window, below) and the click seemed to do nothing. Not on the
  // first showing: arriving at Settings leaves the page where it is.
  const body = useRef<HTMLDivElement>(null);
  const shownOnce = useRef(false);
  useEffect(() => {
    if (!shownOnce.current) {
      shownOnce.current = true;
      return;
    }
    const element = body.current;
    if (!element) return;
    const view = element.closest("main")?.getBoundingClientRect() ?? { top: 0, bottom: window.innerHeight };
    if (!sectionNeedsBringingIntoView(element.getBoundingClientRect().top, view.top, view.bottom)) return;
    const still = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
    element.scrollIntoView({ block: "start", behavior: still ? "auto" : "smooth" });
  }, [shownSection]);

  return (
    <ViewFrame id="settings">
      <div className="os-settings-app">
        <nav className="os-panel os-settings-nav" aria-label="Settings sections">
          <label className="os-convos-search">
            <Icon name="search" size={15} />
            <input value={query} onChange={(event) => setQuery(event.target.value)} onKeyDown={(event) => { if (event.key === "Escape") setQuery(""); }}
              placeholder="Search settings" aria-label="Search settings" />
          </label>
          <ul>
            {shown.map((entry) => (
              <li key={entry.id}>
                <button type="button" className={entry.id === shownSection ? "on" : ""} aria-current={entry.id === shownSection ? "page" : undefined} aria-label={entry.label} onClick={() => open(entry.id)}>
                  <strong>{entry.label}</strong>
                  <span>{entry.summary}</span>
                </button>
              </li>
            ))}
          </ul>
          {shown.length === 0 ? <p className="os-faint os-small os-settings-none">No setting matches &ldquo;{query}&rdquo;.</p> : null}
        </nav>

        <div className="os-settings-body" aria-label={current.label} ref={body}>
          <h3 className="os-settings-heading">{current.label}</h3>
          {shownSection === "account" ? <AccountPanel account={account.account} onSignOut={() => void account.signOut()} onSignIn={account.openSignIn} /> : null}
          {/* On a copy that holds its own accounts the plan belongs to the account, not to this PC's trial and license box. */}
          {shownSection === "billing" ? (
            <>
              {entitlements?.authority ? null : <BillingPanel />}
              <AccessPanel />
              {/* Only where there is something to buy. */}
              {entitlements && !entitlements.free ? <p className="os-faint os-small">Before you buy: the <LegalLink id="refunds" /> and the <LegalLink id="terms" />. Paying happens on a checkout page in your browser; AETHQORIN never handles the card.</p> : null}
            </>
          ) : null}
          {shownSection === "people" ? <AdminPanel /> : null}
          {shownSection === "updates" ? <UpdatesPanel /> : null}
          {shownSection === "models" ? (
            <section className="os-panel">
              <header className="os-panel-head"><h3 className="os-panel-title">Engine and models</h3></header>
              <div className="os-panel-body"><SetupPanel mode="settings" /></div>
            </section>
          ) : null}
          {shownSection === "assistant" ? (
            <>
              <PersonalityPicker
                accent={accent}
                onAccentChange={(next) => {
                  setAccent(next);
                  writeStoredAccent(optionalStorage(), next);
                  document.documentElement.setAttribute("data-accent", next);
                }}
                active={personalityId}
                onChange={(id) => {
                  setPersonalityId(id);
                  writeStoredPersonality(optionalStorage(), id);
                }}
              />
              <AgentPicker active={agent} onChange={(id) => setAgent(chooseAgent(optionalStorage(), id))} />
              <p className="os-faint os-small">Each conversation can use its own model - pick it at the top of Chat.</p>
            </>
          ) : null}
          {shownSection === "voice" ? (
            <VoicePicker choice={speech.voice} voices={speech.installedVoices} speaking={speech.speaking || speech.preparing}
              onChange={speech.setVoice} onPreview={(line) => speech.speak(line)} />
          ) : null}
          {shownSection === "appearance" ? <AppearancePanel /> : null}
          {shownSection === "keyboard" ? <KeyboardPanel /> : null}
          {shownSection === "messaging" ? <MessagingPanel /> : null}
          {shownSection === "databases" ? <DatabasesPanel /> : null}
          {shownSection === "notifications" ? <NotificationsPanel /> : null}
          {shownSection === "activity" ? <ActivityPanel /> : null}
          {shownSection === "permissions" ? <PermissionsPanel /> : null}
          {shownSection === "data" ? <DataPanel /> : null}
          {shownSection === "privacy" ? <PrivacyPanel /> : null}
          {shownSection === "legal" ? <LegalPanel docId={isLegalDocId(subsection) ? subsection : null} onOpen={(id: LegalDocId | null) => go("settings", id ? `legal/${id}` : "legal")} /> : null}
          {shownSection === "about" ? <AboutPanel /> : null}
        </div>
      </div>
    </ViewFrame>
  );
}
