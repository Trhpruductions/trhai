// When a hardware reading is worth pointing at. A reading that could not be taken has no level: it is shown as
// unavailable, never as fine.

export type VitalLevel = "normal" | "high" | "critical";

/** A share in use, 0..1: processor, memory, graphics or disk space. */
export function loadLevel(fraction: number | null | undefined): VitalLevel | null {
  if (fraction === null || fraction === undefined || !Number.isFinite(fraction)) return null;
  return fraction >= 0.95 ? "critical" : fraction >= 0.85 ? "high" : "normal";
}

/** A graphics card's temperature in Celsius. Cards of this kind start slowing themselves in the upper 80s. */
export function temperatureLevel(celsius: number | null | undefined): VitalLevel | null {
  if (celsius === null || celsius === undefined || !Number.isFinite(celsius)) return null;
  return celsius >= 87 ? "critical" : celsius >= 80 ? "high" : "normal";
}

/** In words, so the warning does not rest on colour alone. Nothing is said about a normal reading. */
export function levelWord(level: VitalLevel | null): string {
  return level === "critical" ? "Very high" : level === "high" ? "High" : "";
}
