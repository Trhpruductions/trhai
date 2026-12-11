/**
 * Which microphone and which speaker, as a person would pick them.
 *
 * The browser lists every input and output it knows, including two copies of the default ("default" and
 * "communications") and, until microphone access has been allowed once, devices with no name at all. This turns that
 * into a short list a person can choose from, and decides whether a remembered choice is still plugged in.
 */

export type RawDevice = { deviceId: string; kind: string; label: string };
export type DeviceKind = "audioinput" | "audiooutput";
export type DeviceChoice = { id: string; label: string };

/** The id the browser uses for "whatever the system says". Stored as an empty choice, not as this word. */
export const systemDefault = "";

function cleanLabel(label: string): string {
  // Chrome and Edge write "Default - Speakers (Realtek)"; the first part says nothing a person needs.
  return label.replace(/^(default|communications)\s*-\s*/i, "").trim();
}

/** The devices of one kind, with the system default first, duplicates gone and every one named. */
export function describeDevices(devices: RawDevice[], kind: DeviceKind): DeviceChoice[] {
  const noun = kind === "audioinput" ? "Microphone" : "Speaker";
  const seen = new Set<string>();
  const choices: DeviceChoice[] = [{ id: systemDefault, label: "System default" }];
  let unnamed = 0;
  for (const device of devices) {
    if (device.kind !== kind) continue;
    // "default" and "communications" repeat a real device the list already carries.
    if (device.deviceId === "default" || device.deviceId === "communications" || device.deviceId === "") continue;
    if (seen.has(device.deviceId)) continue;
    seen.add(device.deviceId);
    const named = cleanLabel(device.label);
    unnamed += named ? 0 : 1;
    choices.push({ id: device.deviceId, label: named || `${noun} ${unnamed}` });
  }
  return choices;
}

/** Whether a remembered choice can still be used: the system default always can; a named one only while plugged in. */
export function choiceAvailable(choice: string, choices: DeviceChoice[]): boolean {
  return choice === systemDefault || choices.some((item) => item.id === choice);
}

/**
 * What to ask the browser for: any microphone for the default, exactly that one otherwise. Echo cancellation and noise
 * suppression are asked for either way, so the reply coming out of the speakers is not heard as the person talking.
 */
export function audioConstraint(choice: string): MediaTrackConstraints {
  const base: MediaTrackConstraints = { echoCancellation: true, noiseSuppression: true };
  return choice === systemDefault ? base : { ...base, deviceId: { exact: choice } };
}
