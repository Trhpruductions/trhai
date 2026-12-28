// What the chat says about the tools behind a reply, in words rather than tool names, and whether the reader has
// scrolled away from the end.
import { stepSentence } from "./stepWords";

/** A finished step under a reply. Said in words when it did not work, so it does not rest on colour. */
export function toolLabel(name: string, ok: boolean): string {
  return ok ? stepSentence(name) : `${stepSentence(name)} - did not succeed`;
}

/** What is happening while a reply is being made. Only ever what the service reported. */
export function workingWords(status: { state: string; tool?: string; stage?: string }): string {
  if (status.state === "executing" && status.tool) return status.stage ? `${stepSentence(status.tool)} - ${status.stage}` : stepSentence(status.tool);
  if (status.state === "thinking") return status.stage ?? "Thinking";
  return "Working";
}

/** Within this many pixels of the end still counts as following along. */
export function followingEnd(box: { scrollHeight: number; scrollTop: number; clientHeight: number }, slack = 240): boolean {
  return box.scrollHeight - box.scrollTop - box.clientHeight < slack;
}
