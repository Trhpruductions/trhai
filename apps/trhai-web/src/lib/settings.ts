// The Settings app's sections, and what a search of them keeps. Pure, so it
// is testable without a screen.

export type SectionId = "account" | "billing" | "people" | "updates" | "models" | "assistant" | "voice" | "appearance" | "keyboard" | "messaging" | "databases" | "notifications" | "activity" | "permissions" | "data" | "privacy" | "legal" | "about";

export type Section = { id: SectionId; label: string; summary: string; keywords: string };

export const sections: Section[] = [
  { id: "account", label: "Account", summary: "Sign in, out, and your password.", keywords: "sign in out password recovery codes email login" },
  { id: "billing", label: "Plan", summary: "AETHQORIN is free. An owner or administrator key goes here.", keywords: "plan free billing payment pay buy purchase license licence key trial subscription upgrade price paywall" },
  // Listed for everyone but shown only to the owner and the administrators (SettingsView): the service refuses anyone else anyway.
  { id: "people", label: "People and access", summary: "The accounts on this copy, and who may do what.", keywords: "people accounts users administrator admin owner roles suspend audit record permissions" },
  { id: "updates", label: "Updates", summary: "What is new, and newer versions to download.", keywords: "updates update new version release notes changelog download upgrade whats new" },
  { id: "models", label: "Engine and models", summary: "The engine that runs the AI, and the models it runs.", keywords: "engine model models download install llama gguf ai setup first run qwen remove disk" },
  { id: "assistant", label: "Assistant", summary: "Personality, accent colour and agent.", keywords: "personality tone agent model accent colour color" },
  { id: "voice", label: "Voice", summary: "The voice AETHQORIN speaks with.", keywords: "voice speech speak piper sound" },
  { id: "appearance", label: "Appearance", summary: "Light or dark, and what stands behind everything.", keywords: "background scene theme look plain still living light dark mode bright windows" },
  { id: "keyboard", label: "Keyboard", summary: "Every shortcut, and the switch for the single-key one.", keywords: "keyboard shortcuts keys hotkeys slash accessibility" },
  { id: "messaging", label: "Texts and email", summary: "Your email account and Phone Link.", keywords: "email smtp texts sms phone link mail" },
  { id: "databases", label: "Databases", summary: "The MySQL and MariaDB servers the assistant may look at.", keywords: "database databases mysql mariadb sql server connection host port query tables" },
  { id: "notifications", label: "Notifications", summary: "Desktop notifications for reminders and schedules.", keywords: "notifications reminders desktop alerts" },
  { id: "activity", label: "Activity", summary: "What AETHQORIN did for you, and when.", keywords: "activity history log record audit what did tools ran run held asked approved declined yes no schedules unattended" },
  { id: "permissions", label: "Permissions", summary: "What AETHQORIN may do on this PC, and what it asks first.", keywords: "permissions permission machine access commands allow asks first confirm approval levels safety tools" },
  { id: "data", label: "Data and privacy", summary: "Where your data is kept, and how.", keywords: "data privacy encryption encrypted storage files backup folder key" },
  { id: "privacy", label: "Privacy and consent", summary: "What you agreed to, a copy of your data, and erasing it.", keywords: "privacy consent agree terms policy export copy download delete erase remove account gdpr cookies storage remember choices" },
  { id: "legal", label: "Legal", summary: "The Terms, the Privacy Policy, refunds, and who makes AETHQORIN.", keywords: "legal terms service privacy policy refund refunds cookies business information company contact licence license ai disclaimer" },
  { id: "about", label: "About", summary: "Versions and build.", keywords: "about version build commit" }
];

export function isSectionId(value: unknown): value is SectionId {
  return typeof value === "string" && sections.some((section) => section.id === value);
}

/** Sections a search keeps: every word in the label, the summary or the keywords. */
export function filterSections(query: string): Section[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  return sections.filter((section) => {
    const text = `${section.label} ${section.summary} ${section.keywords}`.toLowerCase();
    return words.every((word) => text.includes(word));
  });
}

/**
 * Whether a section's body, just opened, has to be brought into view: its top is above the
 * visible part of the page, or below it. Found 2026-12-08: a section low in the list (Databases,
 * Legal) scrolled the page down with the list, and the body - at the top beside it - opened out
 * of sight, so a click seemed to do nothing. On a narrow window, where the body sits under the
 * list, it opened below the bottom edge instead.
 */
export function sectionNeedsBringingIntoView(bodyTop: number, viewTop: number, viewBottom: number): boolean {
  return bodyTop < viewTop || bodyTop > viewBottom - 40;
}

/**
 * Settings > About's version: one number, the app's - what an update names and
 * what a person quotes (KNOWN_ISSUES #12: it showed three). An installed copy
 * stamps all three parts with it; only a copy running from source has parts
 * that differ, and only then are they listed, so a mismatch is never hidden.
 */
export function aboutVersion(build: { apiVersion: string; webVersion: string; desktopVersion: string }): {
  version: string;
  parts: string | null;
} {
  const version = build.desktopVersion || build.apiVersion || build.webVersion;
  const differing = [
    ["service", build.apiVersion],
    ["interface", build.webVersion]
  ].filter(([, part]) => part && part !== version);
  return {
    version: `v${version}`,
    parts: differing.length > 0 ? differing.map(([name, part]) => `${name} v${part}`).join(", ") : null
  };
}
