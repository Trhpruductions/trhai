"use client";

import { useEffect, useRef, useState } from "react";
import { Markdown } from "../../components/Markdown";
import { recallLabel, replyProvenance, unanswered } from "../../components/provenance";
import type { ChatMessage } from "../../hooks/useAssistant";
import { apiGet } from "../../lib/api";
import { followingEnd, toolLabel, workingWords } from "../../lib/chatSteps";
import { madeFilesInText } from "../../lib/files";
import { MadeFiles } from "../ui/FileActions";
import { Icon } from "../ui/Icon";
import { ViewFrame } from "../ui/ViewFrame";
import { useAssistantState, useConversations } from "../state/assistant";
import { useSystem } from "../state/system";
import { ConversationList } from "./ConversationList";
import "./views.css";

// The conversation, in full, beside every other one. The command bar below is
// where you write; this is the record - every reply labelled with how it was
// produced - and the list of conversations to move between.

function Message({ message, last, onConfirm, onRegenerate }: {
  message: ChatMessage;
  last: boolean;
  onConfirm: (answer: string) => void;
  /** Present only on the newest reply, when it can be asked again. */
  onRegenerate?: () => void;
}) {
  const [copied, setCopied] = useState(false);
  if (message.role === "user") {
    return (
      <div className="os-msg user">
        <div className="os-msg-bubble">
          <p>{message.text}</p>
          {message.images ? <span className="os-chip"><Icon name="image" size={12} />{message.images} image{message.images === 1 ? "" : "s"}</span> : null}
        </div>
      </div>
    );
  }
  const credit = replyProvenance(message.strategy, message.model, message.routing);
  // The files this reply made: from the API when it just arrived, from its own text when the conversation was opened again.
  const files = message.streaming ? [] : message.files ?? madeFilesInText(message.text);
  const sending = message.pendingConfirmation?.tool === "send_text" || message.pendingConfirmation?.tool === "send_email";
  const failed = unanswered(message.strategy);
  return (
    <div className={`os-msg assistant${message.strategy === "error" ? " error" : ""}`}>
      <span className="os-msg-mark" aria-hidden="true">AI</span>
      <div className="os-msg-body">
        <Markdown text={message.text || " "} className="os-markdown" />
        {message.streaming ? <span className="os-cursor" aria-label="Still writing" /> : null}
        {!message.streaming && files.length > 0 ? <MadeFiles files={files} /> : null}
        {last && message.pendingConfirmation && !message.streaming ? (
          <div className="os-confirm" role="group" aria-label={message.pendingConfirmation.verb}>
            <button type="button" className="os-btn os-btn-primary" onClick={() => onConfirm(sending ? "send it" : "yes")}>
              <Icon name="check" size={15} />{sending ? "Send" : "Yes, go ahead"}
            </button>
            <button type="button" className="os-btn" onClick={() => onConfirm("no")}>{sending ? "Don't send" : "No"}</button>
          </div>
        ) : null}
        {!message.streaming ? (
          <footer className="os-msg-meta">
            {credit ? <span className="os-faint">{credit}</span> : null}
            {recallLabel(message.recalled) ? <span className="os-chip" title="Given to the model with your question, from your saved memories">{recallLabel(message.recalled)}</span> : null}
            {(message.toolsUsed ?? []).map((tool, index) => (
              <span key={`${tool.name}-${index}`} className={`os-chip ${tool.ok ? "" : "warn"}`} title={tool.name}>{toolLabel(tool.name, tool.ok)}</span>
            ))}
            <button
              type="button"
              className="os-btn os-btn-sm os-btn-ghost"
              onClick={() => void navigator.clipboard?.writeText(message.text).then(() => { setCopied(true); window.setTimeout(() => setCopied(false), 1500); }, () => {})}
            >
              <Icon name={copied ? "check" : "copy"} size={13} />{copied ? "Copied" : "Copy"}
            </button>
            {onRegenerate ? (
              <button type="button" className="os-btn os-btn-sm os-btn-ghost" onClick={onRegenerate}>
                <Icon name="refresh" size={13} />{failed ? "Try again" : "Regenerate"}
              </button>
            ) : null}
          </footer>
        ) : null}
      </div>
    </div>
  );
}

type ModelOption = { name: string; parameterSize: string | null };

const shortName = (model: string) => model.replace(/:latest$/, "");

/**
 * Which model answers this conversation. The installed chat models, with the
 * usual one first; the choice stays with the conversation. Without a model
 * server answering there is nothing to choose, so it shows what the system
 * reports instead.
 */
function ModelPicker() {
  const { conversationModel, chooseModel } = useConversations();
  const { busy } = useAssistantState();
  const { modelName } = useSystem();
  const [catalogue, setCatalogue] = useState<{ models: ModelOption[]; defaultModel: string | null } | null>(null);

  useEffect(() => {
    let cancelled = false;
    void apiGet<{ models: ModelOption[]; defaultModel: string | null }>("/v1/models").then((result) => {
      if (!cancelled && result.ok) setCatalogue(result.data);
    });
    return () => { cancelled = true; };
  }, []);

  if (!catalogue || catalogue.models.length === 0) {
    return <span className={`os-chip ${modelName ? "accent" : "warn"}`}>{modelName ?? "No model"}</span>;
  }

  // A conversation whose model has since been uninstalled is answered by the
  // usual one, so that is what the picker says.
  const installed = catalogue.models.some((model) => model.name === conversationModel);
  const value = conversationModel && installed && conversationModel !== catalogue.defaultModel ? conversationModel : "";
  return (
    <label className="os-model-pick" data-tip="Which model answers this conversation" data-tip-pos="below">
      <select value={value} disabled={busy} aria-label="Model for this conversation" onChange={(event) => chooseModel(event.target.value || null)}>
        <option value="">{catalogue.defaultModel ? `${shortName(catalogue.defaultModel)} · default` : "Default model"}</option>
        {catalogue.models.filter((model) => model.name !== catalogue.defaultModel).map((model) => (
          <option key={model.name} value={model.name}>{shortName(model.name)}{model.parameterSize ? ` · ${model.parameterSize}` : ""}</option>
        ))}
      </select>
      <Icon name="chevronDown" size={13} />
    </label>
  );
}

const thousands = (tokens: number) => (tokens >= 1000 ? `${(tokens / 1000).toFixed(1)}k` : String(tokens));

/**
 * How full the model's context window was for the newest reply a model wrote:
 * the prompt as the API measured it before sending - the rules, the tools,
 * the memories and the recent messages, not just what is on screen.
 */
function ContextMeter({ messages }: { messages: ChatMessage[] }) {
  const measured = [...messages].reverse().find((message) => message.role === "assistant" && message.context)?.context;
  if (!measured) return null;
  const share = Math.min(1, measured.promptTokens / measured.windowTokens);
  const percent = Math.round(share * 100);
  const detail = `About ${thousands(measured.promptTokens)} of ${thousands(measured.windowTokens)} tokens in context for the last reply`;
  return (
    <span className={`os-context${share >= 0.85 ? " warn" : ""}`} data-tip={detail} data-tip-pos="below" aria-label={detail}>
      <span className="os-context-bar" aria-hidden="true"><span style={{ width: `${percent}%` }} /></span>
      <span className="os-mono">{percent}%</span>
    </span>
  );
}

/** The name the API gives a conversation from its first question, before the list has it. */
function provisionalTitle(messages: ChatMessage[]): string {
  const asked = messages.find((message) => message.role === "user")?.text.split(/\r?\n/)[0]?.trim() ?? "";
  if (!asked) return "New conversation";
  return asked.length > 60 ? `${asked.slice(0, 59).trimEnd()}…` : asked;
}

export function ChatView() {
  const { messages, busy, status, send, restored, ask, screenShareable, regenerate } = useAssistantState();
  const { conversationId, conversations, deleteConversation, newConversation } = useConversations();
  const { online } = useSystem();
  const [listOpen, setListOpen] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const end = useRef<HTMLDivElement>(null);

  // Follow the conversation as it grows, unless the reader has scrolled up.
  useEffect(() => {
    const scroller = document.getElementById("os-workspace");
    if (scroller && followingEnd(scroller)) end.current?.scrollIntoView({ block: "end" });
  }, [messages]);

  // A way back down, offered only to someone who has scrolled away.
  const [away, setAway] = useState(false);
  useEffect(() => {
    const scroller = document.getElementById("os-workspace");
    if (!scroller) return;
    const look = () => setAway(!followingEnd(scroller));
    look();
    scroller.addEventListener("scroll", look, { passive: true });
    return () => scroller.removeEventListener("scroll", look);
  }, [messages, conversationId]);

  // Land at the newest message on opening, and on switching conversation.
  useEffect(() => {
    end.current?.scrollIntoView({ block: "end" });
  }, [restored, conversationId]);

  const listed = conversations.find((conversation) => conversation.id === conversationId);
  const title = listed?.title ?? provisionalTitle(messages);
  const fresh = messages.length === 0;

  // The newest reply can be asked again - unless images came with the question,
  // which are not kept and so could not be sent a second time.
  const newest = messages[messages.length - 1];
  const asked = messages[messages.length - 2];
  const canRegenerate = !busy && newest?.role === "assistant" && !newest.streaming && asked?.role === "user" && !asked.images;

  const starters = ["How is my PC doing?", ...(screenShareable ? ["What's on my screen?"] : []), "What do you know about me?", "Summarize my documents"];

  return (
    <div className={`os-chat-shell${listOpen ? " list-open" : ""}`}>
      <aside className="os-convos" aria-label="Conversations">
        <ConversationList onPicked={() => setListOpen(false)} />
      </aside>
      {listOpen ? <div className="os-convos-scrim" aria-hidden="true" onClick={() => setListOpen(false)} /> : null}

      <ViewFrame
        id="chat"
        className="os-chat"
        title={fresh ? "New conversation" : title}
        blurb={fresh
          ? "Talk to AETHQORIN - every reply is written on this PC."
          : `${messages.length} message${messages.length === 1 ? "" : "s"}${listed?.pinned ? " · pinned" : ""}${listed?.archived ? " · archived" : ""}`}
        actions={(
          <>
            <button type="button" className="os-btn os-btn-sm os-chat-list-toggle" aria-expanded={listOpen} onClick={() => setListOpen(!listOpen)}>
              <Icon name="panel" size={14} />Conversations
            </button>
            <ContextMeter messages={messages} />
            <ModelPicker />
            <button type="button" className="os-btn os-btn-sm" disabled={busy || fresh} onClick={newConversation}>
              <Icon name="plus" size={14} />New
            </button>
            {confirmDelete ? (
              <>
                <span className="os-faint os-small">Delete this conversation? It cannot be undone.</span>
                <button type="button" className="os-btn os-btn-danger os-btn-sm"
                  onClick={() => { setConfirmDelete(false); if (conversationId) void deleteConversation(conversationId); else newConversation(); }}>
                  Delete
                </button>
                <button type="button" className="os-btn os-btn-sm" onClick={() => setConfirmDelete(false)}>Keep</button>
              </>
            ) : (
              <button type="button" className="os-btn os-btn-sm" disabled={fresh || busy} onClick={() => setConfirmDelete(true)}>
                <Icon name="trash" size={14} />Delete
              </button>
            )}
          </>
        )}
      >
        <div className="os-transcript" role="log" aria-label="Conversation" aria-live="polite">
          {fresh ? (
            <div className="os-empty os-chat-empty">
              <strong>{restored ? "Start a conversation" : "Loading the conversation…"}</strong>
              <p>Ask anything in the command bar below - type, speak, attach an image, or drop in a song to make a music video. Replies are written on this PC.</p>
              {restored ? (
                <div className="os-starters">
                  {starters.map((starter) => (
                    <button key={starter} type="button" className="os-starter" disabled={!online} onClick={() => ask(starter)}>{starter}</button>
                  ))}
                </div>
              ) : null}
            </div>
          ) : messages.map((message, index) => (
            <Message
              key={message.id}
              message={message}
              last={index === messages.length - 1 && !busy}
              onConfirm={(answer) => void send(answer)}
              onRegenerate={index === messages.length - 1 && canRegenerate ? regenerate : undefined}
            />
          ))}
          {busy && messages[messages.length - 1]?.role === "user" ? (
            <div className="os-msg assistant thinking">
              <span className="os-msg-mark" aria-hidden="true">AI</span>
              <div className="os-msg-body">
                <span className="os-thinking"><span /><span /><span /></span>
                <span className="os-faint os-small">
                  {workingWords(status)}
                </span>
              </div>
            </div>
          ) : null}
          {/* A tool can start after the reply has begun: said here too, not only before the first word. */}
          {busy && status.state === "executing" && messages[messages.length - 1]?.role === "assistant" ? (
            <p className="os-faint os-small os-chat-running" role="status">{workingWords(status)}</p>
          ) : null}
          <div ref={end} />
          {away && !fresh ? (
            <button type="button" className="os-btn os-btn-sm os-chat-jump" onClick={() => end.current?.scrollIntoView({ block: "end", behavior: "smooth" })}>
              <Icon name="chevronDown" size={14} />Latest
            </button>
          ) : null}
        </div>
      </ViewFrame>
    </div>
  );
}
