// The Modules panel: each part of AETHQORIN, what was actually found out about it, and where it is managed.
// A part that has not been asked about yet is "checking", never "offline".

export type ModuleState = "online" | "standby" | "offline" | "checking";

/** standby: there and off duty until asked. */
export type ModuleRow = { name: string; state: ModuleState; detail: string; view: "system" | "voice" | "memory" | "browser" | "settings" };

export type ModuleReadings = {
  online: boolean | null;
  model: { available: boolean; model?: string | null; reason?: string | null } | null;
  /** Which voice would speak now; `neuralAsked` is false until the service has said whether it has one. */
  voice: { engine: "neural" | "browser" | "none"; neuralAsked: boolean };
  micSupported: boolean;
  transcription: { available: boolean; model?: string | null; reason?: string | null } | null;
  memories: { total: number; pinned: number } | null;
  capabilities: { web?: boolean; codeExecution?: boolean } | null;
};

const asking = (name: string, view: ModuleRow["view"]): ModuleRow => ({ name, view, state: "checking", detail: "Asking the service" });

export function moduleRows(readings: ModuleReadings): ModuleRow[] {
  const { online, model, voice, micSupported, transcription, memories, capabilities } = readings;
  const rows: ModuleRow[] = [
    model === null ? asking("Neural processor", "system") : {
      name: "Neural processor", view: "system", state: model.available ? "online" : "offline",
      detail: model.available ? (model.model ?? "local model").replace(/^(?:local|ollama)\//, "") : model.reason ?? "No local model"
    },
    !voice.neuralAsked ? asking("Voice engine", "voice") : {
      name: "Voice engine", view: "voice", state: voice.engine !== "none" ? "online" : "offline",
      detail: voice.engine === "neural" ? "Neural voice (Piper)" : voice.engine === "browser" ? "Browser voice" : "No speech engine"
    },
    transcription === null ? asking("Speech recognition", "voice") : {
      name: "Speech recognition", view: "voice", state: micSupported && transcription.available ? "online" : "offline",
      detail: !transcription.available ? transcription.reason ?? "Not installed"
        : micSupported ? `Whisper ${transcription.model ?? ""}`.trim() : "This window cannot use a microphone"
    },
    // Online only when the memory list itself has answered, and the service is still there.
    online !== false && memories === null ? asking("Memory core", "memory") : {
      name: "Memory core", view: "memory", state: online === false ? "offline" : "online",
      detail: online === false || memories === null ? "The service is not answering" : `${memories.total} remembered, saved on this PC`
    },
    capabilities === null ? asking("Web access", "browser") : {
      name: "Web access", view: "browser", state: capabilities.web ? "standby" : "offline",
      detail: capabilities.web ? "Reads pages and searches when asked" : "Off"
    },
    capabilities === null ? asking("Code executor", "settings") : {
      name: "Code executor", view: "settings", state: capabilities.codeExecution ? "standby" : "offline",
      detail: capabilities.codeExecution ? "Runs commands with your approval" : "Machine control is off"
    }
  ];
  // What was read before the service went is not what is true now: every part of it is behind the service.
  return online === false ? rows.map((row) => ({ ...row, state: "offline", detail: "The service is not answering" })) : rows;
}
