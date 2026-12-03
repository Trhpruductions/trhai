import {
  composeReply,
  type ComposerKnowledge,
  type ComposerMemory,
  type MemoryWriteOutcome
} from "./replyComposer.js";
import type { ForgottenFact } from "./factWording.js";

export type { MemoryWriteOutcome, ComposerKnowledge };

type RouteMode = "general" | "build" | "code" | "debug" | "research" | "plan" | "coding" | "business" | "creator";

export type ModelReply = {
  model: string;
  output: string;
  inputTokens: number;
  outputTokens: number;
  /** How the reply was produced, for provenance and telemetry. */
  strategy: string;
  /** The text a build should be generated from (original + clarifying answer). */
  buildRequest?: string;
  /** Memory ids the reply was actually grounded on. */
  groundedOn: string[];
  /** Conversation turns the reply was actually grounded on. */
  groundedOnHistory: number;
  /** True when a grounded answer covers only part of a multi-part question. */
  partial?: boolean;
  /** For a plan, the kind of work detected. See ComposedReply.planTaskType. */
  planTaskType?: string;
};

export type MemoryContext = {
  id?: string;
  title: string;
  body: string;
  pinned?: boolean;
  createdAt?: string;
};

export type ConversationTurn = {
  role: "user" | "assistant";
  content: string;
};

export type ModelPrompt = {
  mode: RouteMode;
  userMessage: string;
  memoryContext?: MemoryContext[];
  history?: ConversationTurn[];
  /** What actually happened to memory this turn; see MemoryWriteOutcome. */
  memoryWrite?: MemoryWriteOutcome;
  /** Knowledge passages available to ground an answer. */
  knowledge?: ComposerKnowledge[];
  /** Facts the user asked to forget this session; see ComposerInput.forgottenFacts. */
  forgottenFacts?: ForgottenFact[];
};

export class ModelRouter {
  async generate(prompt: ModelPrompt): Promise<ModelReply> {
    const normalized = prompt.userMessage.trim();
    const model = this.pickModel(prompt.mode);
    const composed = composeReply({
      mode: prompt.mode,
      message: normalized,
      memories: toComposerMemories(prompt.memoryContext ?? []),
      history: prompt.history ?? [],
      memoryWrite: prompt.memoryWrite,
      knowledge: prompt.knowledge ?? [],
      forgottenFacts: prompt.forgottenFacts ?? []
    });

    return {
      model,
      output: composed.text,
      inputTokens: estimateTokens(normalized),
      outputTokens: estimateTokens(composed.text),
      strategy: composed.strategy,
      buildRequest: composed.buildRequest,
      groundedOn: composed.groundedOn,
      groundedOnHistory: composed.groundedOnHistory,
      partial: composed.partial,
      planTaskType: composed.planTaskType
    };
  }

  private pickModel(mode: RouteMode): string {
    const codingModes: RouteMode[] = ["build", "code", "debug", "research", "plan", "coding"];
    if (codingModes.includes(mode)) return "coding-core-v1";
    if (mode === "business") return "business-core-v1";
    if (mode === "creator") return "creator-core-v1";
    return "general-core-v1";
  }

}

/** Memory entries reach the router in a few shapes; normalize for scoring. */
function toComposerMemories(entries: MemoryContext[]): ComposerMemory[] {
  return entries.map((entry, index) => ({
    id: entry.id ?? `memory-${index}`,
    title: entry.title,
    body: entry.body,
    pinned: entry.pinned ?? false,
    createdAt: entry.createdAt ?? new Date(0).toISOString()
  }));
}

function estimateTokens(value: string): number {
  if (!value) return 0;
  return Math.ceil(value.length / 4);
}
