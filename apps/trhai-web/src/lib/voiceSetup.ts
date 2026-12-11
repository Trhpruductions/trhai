/**
 * How the person likes to talk to AETHQORIN, remembered together under one key (only where choices may be kept).
 *
 *  - which microphone and which speaker (empty means whatever the system says);
 *  - push to talk: hold a key or button while speaking, instead of the microphone deciding when a sentence ends;
 *  - let me interrupt: talking over a reply stops it.
 *
 * Read defensively. Storage is whatever a browser, an older copy or a person editing it by hand left there, and a
 * bad value must fall back to the plain default, never stop the Voice screen opening.
 */

export type VoiceSetup = {
  micId: string;
  speakerId: string;
  pushToTalk: boolean;
  interrupt: boolean;
};

export const voiceSetupKey = "trhai.voice.setup.v1";

export const defaultVoiceSetup: VoiceSetup = { micId: "", speakerId: "", pushToTalk: false, interrupt: false };

export function readVoiceSetup(raw: string | null | undefined): VoiceSetup {
  if (!raw) return defaultVoiceSetup;
  try {
    const value = JSON.parse(raw) as Partial<Record<keyof VoiceSetup, unknown>> | null;
    if (!value || typeof value !== "object") return defaultVoiceSetup;
    return {
      micId: typeof value.micId === "string" && value.micId.length <= 300 ? value.micId : "",
      speakerId: typeof value.speakerId === "string" && value.speakerId.length <= 300 ? value.speakerId : "",
      pushToTalk: value.pushToTalk === true,
      interrupt: value.interrupt === true
    };
  } catch {
    return defaultVoiceSetup;
  }
}

export function writeVoiceSetup(setup: VoiceSetup): string {
  return JSON.stringify(setup);
}
