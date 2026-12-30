// A question about what was said in an earlier chat is answered by searching the saved chats here,
// not left to the model to pick the search tool. Live on 0.1.21: "What code word did I mention in an
// earlier chat?" - the small model read the saved memories, found none, and said so, with the
// sentence sitting in the chat before. The answer is a quote with its date, never a retelling.

import { selectRelevantMemories } from "./memoryRelevance.js";

export type RecallQuestion = {
  /** What is being asked about; empty for "what did we talk about last week". */
  topic: string;
  whose: "user" | "assistant" | "both";
  /** The question names an earlier chat outright, so finding nothing is the answer. */
  namesAChat: boolean;
};

export type RecallConversation = {
  title: string;
  turns: Array<{ role: string; content: string; createdAt: string }>;
};

const opensAsAQuestion = /^(?:(?:and|so|ok|okay|hey)[,\s]+)?(?:what|which|when|where|who|how|did|have we|do you (?:remember|recall)|can you (?:remember|recall|remind me|tell me (?:what|which|when))|remind me (?:what|which|when))\b/i;
const anEarlierChat = /\b(?:earlier|previous|past|last|another|other|different|older|prior)\s+(?:chats?|conversations?)\b/i;
/** Saying is what is asked about, not something else done: "did you run the tests I asked for" is not this. */
const whatWasSaid = /\b(?:(?:did|have)\s+(?:i|we|you)\s+(?:ever\s+|already\s+)?(?:say|said|tell|told|mention(?:ed)?|ask(?:ed)?|give|gave|talk(?:ed)?|speak|spoken|discuss(?:ed)?|decided?|chat(?:ted)?)|(?:i|we|you)\s+(?:said|told|mentioned|asked|gave|talked|spoke|discussed|decided))\b/i;
const opensWithDid = /^(?:(?:and|so|ok|okay|hey)[,\s]+)?(?:did|have)\b/i;
const didSay = /^(?:(?:and|so|ok|okay|hey)[,\s]+)?(?:did|have)\s+(?:i|we|you)\s+(?:ever\s+|already\s+)?(?:say|tell|told|mention|ask|give|talk|speak|spoken|discuss|decide|chat)/i;
const inAnEarlierChat = /\b(?:in|from|during)\s+(?:an?|the|our|my|that)\s+(?:earlier|previous|past|last|another|other|different|older|prior)\s+(?:chats?|conversations?)\b/i;
const aPeriod = /\b(?:last\s+(?:time|week|night|month)|yesterday|the other day|(?:days?|weeks?)\s+ago)\b/i;
const inThePast = /\b(?:earlier|before|previously|last\s+(?:time|week|night|month)|yesterday|the other day|(?:days?|weeks?)\s+ago)\b/i;

/** The words that frame the question, which say nothing about what it is about. */
const framing = new Set(("a about an and are ago ask asked at before can chat chats chatted conversation conversations could day days decide decided did different discuss discussed "
  + "do does earlier few for gave give had has have hey how i in is it last me mention mentioned month my night of ok okay older on one ones other our past previous previously prior "
  + "recall remember remind said say so speak spoke spoken talk talked tell that the thing things this time to told us was we week weeks were what when where which who with yesterday you your").split(" "));

export function parseChatRecall(message: string): RecallQuestion | null {
  const text = (message ?? "").trim();
  if (!text || text.length > 200 || /\n|```/.test(text)) return null;
  if (!opensAsAQuestion.test(text)) return null;
  // This conversation is read as it is; what was asked to be remembered is in saved memory.
  if (/\bthis (?:chat|conversation)\b|\bto remember\b|\bjust (?:now|said|say|asked|ask|told|tell)\b/i.test(text)) return null;
  // "How do I start another chat?" is about the app.
  if (/^how (?:do|can|would|to)\b|\bwhat did you mean\b/i.test(text)) return null;
  if (opensWithDid.test(text) && !didSay.test(text) && !inAnEarlierChat.test(text)) return null;
  const namesAChat = anEarlierChat.test(text) && (whatWasSaid.test(text) || inAnEarlierChat.test(text));
  if (!namesAChat && !(whatWasSaid.test(text) && inThePast.test(text))) return null;

  const whose = /\b(?:did i|i (?:said|told|mentioned|asked|gave|say|tell|mention))\b/i.test(text) ? "user"
    : /\b(?:did you|you (?:said|told|mentioned|gave))\b/i.test(text) ? "assistant"
      : "both";
  const topic = (text.toLowerCase().match(/[\p{L}\p{N}][\p{L}\p{N}'_-]*/gu) ?? []).filter((word) => !framing.has(word)).join(" ");
  // "What did you say before?" means the reply above, which the ordinary path reads.
  if (!topic && !namesAChat && !aPeriod.test(text)) return null;
  return { topic, whose, namesAChat };
}

const longestQuote = 300;
const listedChats = 5;

function onDay(createdAt: string): string {
  const at = new Date(createdAt);
  return Number.isNaN(at.getTime()) ? "" : at.toLocaleDateString("en-US", { year: "numeric", month: "short", day: "numeric" });
}

function quoted(text: string): string {
  const line = text.replace(/\s+/g, " ").trim();
  return line.length > longestQuote ? `${line.slice(0, longestQuote - 1)}…` : line;
}

/** The turns that can answer: not the question itself, nor an earlier asking of it and its reply. */
function withoutRecallQuestions(turns: RecallConversation["turns"], asking: string): RecallConversation["turns"] {
  const kept: RecallConversation["turns"] = [];
  let answeringOne = false;
  for (const turn of turns) {
    const asked = turn.role === "user" && (turn.content.trim() === asking || parseChatRecall(turn.content) !== null);
    if (asked) { answeringOne = true; continue; }
    if (answeringOne && turn.role === "assistant") { answeringOne = false; continue; }
    answeringOne = false;
    kept.push(turn);
  }
  return kept;
}

/**
 * The reply, or null to let the ordinary path take the question: nothing matched a question that did
 * not name an earlier chat, so saved memory may hold the answer. `conversations` come newest first.
 */
export function recallReply(question: RecallQuestion, conversations: RecallConversation[], asking: string): string | null {
  const searched = conversations
    .map((conversation) => ({ title: conversation.title, turns: withoutRecallQuestions(conversation.turns, asking.trim()) }))
    .filter((conversation) => conversation.turns.length > 0);

  if (!question.topic) {
    if (searched.length === 0) return question.namesAChat ? "There are no earlier chats saved yet." : null;
    const lines = searched.slice(0, listedChats).map((conversation) =>
      `- "${quoted(conversation.title)}" (${onDay(conversation.turns[conversation.turns.length - 1].createdAt)})`);
    return `Your most recent saved chats:\n\n${lines.join("\n")}\n\nAsk about something in one of them and I will quote it.`;
  }

  const turns = searched.flatMap((conversation) => conversation.turns.filter((turn) => question.whose === "both" || turn.role === question.whose));
  const matches = selectRelevantMemories(question.topic, turns.map((turn, index) => ({
    id: String(index), title: "", body: turn.content, pinned: false, createdAt: turn.createdAt
  })), 3);
  if (matches.length === 0) {
    return question.namesAChat ? `I searched your saved chats and found nothing about "${question.topic}".` : null;
  }
  const lines = matches.map((match) => {
    const turn = turns[Number(match.memory.id)];
    return `- ${turn.role === "user" ? "You said" : "I said"} on ${onDay(turn.createdAt)}: "${quoted(turn.content)}"`;
  });
  return `From your saved chats:\n\n${lines.join("\n")}`;
}
