"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { asksAboutTheScreen, speakableText } from "@ascend/shared";
import {
  useAssistant, type AssistantStatus, type ChatMessage, type ConversationFilter, type ConversationSummary, type FoundSources
} from "../../hooks/useAssistant";
import { useMicrophone } from "../../hooks/useMicrophone";
import { useSpeech } from "../../hooks/useSpeech";
import { finished, spokenStart, withTool, type StepLine } from "../../lib/stepWords";
import { sceneWanted } from "../../lib/sceneRules";
import { optionalStorage } from "../../lib/storageConsent";
import { useCues } from "../../hooks/useCues";
import { useReminders } from "../../hooks/useReminders";
import { useExecutionEvents, type ExecutionEvent } from "../../hooks/useExecutionEvents";
import { presence } from "../../components/corePresence";
import type { CoreState } from "../../components/Core";
import { initialVoiceActivity, stepVoiceActivity, type VoiceActivityState } from "../../lib/voiceActivity";
import { defaultBargeIn, holdOutcome, initialBargeIn, stepBargeIn, voiceCommand } from "../../lib/voiceControl";
import { defaultVoiceSetup, readVoiceSetup, voiceSetupKey, writeVoiceSetup, type VoiceSetup } from "../../lib/voiceSetup";
import { useAudioDevices, type AudioDevices } from "../../hooks/useAudioDevices";
import {
  acceptedImageTypes, defaultImageQuestion, maxAttachments, prepareImage, refuseImage, type Attachment
} from "../../lib/imageAttach";
import { canShareScreen, shareScreen } from "../../lib/screenShare";
import { uploadSong } from "../../lib/musicVideo";
import { acceptedSongTypes, handSongOver, refuseSong, sortGiven, strayNote } from "../../lib/songAttach";
import { apiPost } from "../../lib/api";
import { whyNotListen } from "../../lib/speechInput";
import { readActiveAgent } from "../../lib/agents";
import type { Agent } from "@ascend/shared";
import { useNotify } from "./notify";
import { useNav } from "./nav";
import { useSystem } from "./system";

// The conversation, the composer and the voice - everything that was the old
// page's own state, moved here so every workspace shares one of each.
//
// Split into contexts by how often they change. The microphone's level moves
// every animation frame; only the core and the waveforms read it (LevelContext).
// Everything else would re-render the whole app sixty times a second if it
// lived in the same value.

export type ActivityEntry = {
  id: string;
  at: number;
  source: string;
  text: string;
  tone: "info" | "ok" | "warn" | "danger" | "accent";
};

type AssistantApi = {
  messages: ChatMessage[];
  status: AssistantStatus;
  /** What AETHQORIN is doing this turn, one line per tool as it really started. */
  steps: StepLine[];
  /** The web pages a search found this turn and the one being read. */
  found: FoundSources;
  /** The core's full scene: open while tools are really working; Esc or Minimize holds it shut for the turn. */
  scene: { visible: boolean; enabled: boolean; setEnabled: (on: boolean) => void; minimize: () => void };
  restored: boolean;
  busy: boolean;
  /** The core's state and its words, from real state alone - see corePresence. */
  core: CoreState;
  label: string;
  send: (text: string, images?: Array<{ name: string; data: string }>) => Promise<void>;
  stop: () => void;
  clear: () => Promise<void>;
  /** Asks the newest question again, replacing the answer it got. */
  regenerate: () => void;
  // The composer, shared: the command bar on every workspace is the same one.
  draft: string;
  setDraft: (next: string | ((prior: string) => string)) => void;
  attachments: Attachment[];
  attachNote: string | null;
  sharing: boolean;
  screenShareable: boolean;
  /** Send the draft (or the given words) with any attachments. */
  ask: (text: string) => void;
  addImages: (files: File[]) => Promise<void>;
  /** Whatever was picked or dropped: pictures go with the next message, a song opens the music video maker. */
  addFiles: (files: File[]) => Promise<void>;
  /** Share the screen into the next message's attachments. */
  attachScreen: () => void;
  removeAttachment: (id: string) => void;
  openImagePicker: () => void;
  /** The command field has focus - the core leans in. */
  attentive: boolean;
  setAttentive: (attentive: boolean) => void;
  /** The newest exchange, for the stage. */
  lastAsked: ChatMessage | null;
  lastReply: ChatMessage | null;
  /** True when the newest reply was produced in this run, not restored from disk. */
  replyFromThisRun: boolean;
  dismissedReplyId: string | null;
  dismissReply: (id: string) => void;
  agent: Agent | null;
  setAgent: (agent: Agent | null) => void;
  executionEvents: ExecutionEvent[];
};

type VoiceApi = {
  mic: {
    supported: boolean;
    listening: boolean;
    transcribing: boolean;
    error: string | null;
    transcriptionAvailable: boolean | null;
    transcriptionReason: string | null;
  };
  speech: Omit<ReturnType<typeof useSpeech>, "amplitude">;
  /** Tap: start listening, or stop and send what was said. */
  toggleMic: () => Promise<void>;
  handsFree: boolean;
  setHandsFree: (on: boolean) => void;
  /** The remembered way of talking: which microphone and speaker, push to talk, letting it be interrupted. */
  setup: VoiceSetup;
  setSetup: (patch: Partial<VoiceSetup>) => void;
  devices: AudioDevices;
  /** Paused: AETHQORIN is quiet and ignores everything but "resume" (or a press of the microphone). */
  paused: boolean;
  setPaused: (on: boolean) => void;
  /** The last thing heard, and what was done about it when it was a command rather than a request. */
  heard: { text: string; note: string | null } | null;
  /** The key or button the person holds to talk (push to talk), or the one that toggles (otherwise). */
  micDown: () => Promise<void>;
  micUp: () => Promise<void>;
};

type Levels = {
  micAmplitude: number;
  speechAmplitude: number | undefined;
  /** The room while listening, the voice while speaking, the work otherwise. */
  level: number;
};

/** Every conversation, and the one on screen. Its own context: the list changes rarely. */
type ConversationsApi = {
  conversationId: string | null;
  conversations: ConversationSummary[];
  loadConversations: (filter?: ConversationFilter) => Promise<void>;
  newConversation: () => void;
  openConversation: (id: string) => Promise<void>;
  renameConversation: (id: string, title: string) => Promise<boolean>;
  pinConversation: (id: string, pinned: boolean) => Promise<boolean>;
  archiveConversation: (id: string, archived: boolean) => Promise<boolean>;
  deleteConversation: (id: string) => Promise<void>;
  /** The model answering the open conversation; null means the usual one. */
  conversationModel: string | null;
  chooseModel: (model: string | null) => void;
};

const AssistantContext = createContext<AssistantApi | null>(null);
const ConversationsContext = createContext<ConversationsApi | null>(null);
const VoiceContext = createContext<VoiceApi | null>(null);
const LevelContext = createContext<Levels>({ micAmplitude: 0, speechAmplitude: undefined, level: 0 });
const ActivityContext = createContext<ActivityEntry[]>([]);

const activityLimit = 80;
const sceneKey = "trhai.scene.v1";

export function AssistantProvider({ children }: { children: ReactNode }) {
  const {
    messages, status, writing, found, restored, send, stop, clear, regenerate,
    conversationId, conversations, loadConversations, newConversation, openConversation,
    renameConversation, pinConversation, archiveConversation, deleteConversation, conversationModel, chooseModel
  } = useAssistant();
  // How the person likes to talk: remembered only where choices may be kept (see storageConsent).
  const [setup, setSetupState] = useState<VoiceSetup>(defaultVoiceSetup);
  const setupRef = useRef<VoiceSetup>(defaultVoiceSetup);
  useEffect(() => {
    try {
      const saved = readVoiceSetup(optionalStorage().getItem(voiceSetupKey));
      setupRef.current = saved;
      // eslint-disable-next-line react-hooks/set-state-in-effect -- the saved choice, read after mount
      setSetupState(saved);
    } catch { /* not stored: the plain default */ }
  }, []);
  const mic = useMicrophone(setup.micId);
  const speech = useSpeech(setup.speakerId);
  const devices = useAudioDevices();
  const cues = useCues();
  const { notify } = useNotify();
  const { view, go } = useNav();
  const { online, refresh } = useSystem();

  const busy = status.state === "thinking" || status.state === "executing";
  const { core, label } = presence(status, mic.listening, speech.speaking, online, writing);
  const executionEvents = useExecutionEvents(busy);
  // A reply that has just finished is what changes the counts the rest of
  // the app shows - a memory saved, a file written, a rendering made, a task
  // done - so everything is read again the moment one ends, rather than
  // waiting for the slower poll.
  const wasBusy = useRef(false);
  useEffect(() => {
    if (wasBusy.current && !busy) void refresh();
    wasBusy.current = busy;
  }, [busy, refresh]);

  // ---------------------------------------------------------------- activity
  const [log, setLog] = useState<ActivityEntry[]>([]);
  const record = useCallback((source: string, text: string, tone: ActivityEntry["tone"] = "info") => {
    setLog((prior) => [{ id: crypto.randomUUID(), at: Date.now(), source, text, tone }, ...prior].slice(0, activityLimit));
  }, []);

  // ---------------------------------------------------------------- reminders
  useReminders((reminder) => {
    cues.play(reminder.failed ? "warn" : "done");
    if (speech.enabled && !reminder.failed) speech.speak(`${reminder.title}. ${reminder.body}`);
    notify({
      level: reminder.failed ? "warning" : "info",
      title: reminder.failed ? `Schedule failed: ${reminder.title}` : reminder.title === reminder.body ? "Reminder" : reminder.title,
      body: reminder.body,
      source: "SCHEDULER",
      sticky: true
    });
    record("SCHEDULER", reminder.failed ? `${reminder.title} failed` : `Reminder: ${reminder.body}`, reminder.failed ? "warn" : "accent");
  });

  // ---------------------------------------------------------------- composer
  const [draft, setDraft] = useState("");
  const [attachments, setAttachments] = useState<Attachment[]>([]);
  const [attachNote, setAttachNote] = useState<string | null>(null);
  const [sharing, setSharing] = useState(false);
  const [screenShareable, setScreenShareable] = useState(false);
  const [attentive, setAttentive] = useState(false);
  const [agent, setAgent] = useState<Agent | null>(null);
  const imagePicker = useRef<HTMLInputElement>(null);
  const warmedAt = useRef(0);

  // Someone is about to type a question: the model reads the start of its
  // prompt meanwhile, so the question does not wait for that (see the API's
  // warmUp.ts). The API answers at once and does nothing when the model
  // already holds it; at most once a minute from here.
  useEffect(() => {
    if (!attentive || Date.now() - warmedAt.current < 60_000) return;
    warmedAt.current = Date.now();
    void apiPost("/v1/warm-up", {});
  }, [attentive]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- browser capabilities and stored choices, unknowable on the server
    setScreenShareable(canShareScreen());
    setAgent(readActiveAgent(optionalStorage()));
  }, []);

  const addImages = useCallback(async (files: File[]) => {
    const images = files.filter((file) => file.type.startsWith("image/"));
    if (images.length === 0) return;
    const room = maxAttachments - attachments.length;
    const refused = images.map(refuseImage).find(Boolean) ?? null;
    const usable = images.filter((file) => !refuseImage(file)).slice(0, Math.max(0, room));
    try {
      const prepared = await Promise.all(usable.map(prepareImage));
      setAttachments((prior) => [...prior, ...prepared].slice(0, maxAttachments));
      setAttachNote(refused ?? (images.length > room ? `Up to ${maxAttachments} images can go with one message.` : null));
      // The vision model loads while the question is typed rather than after Send.
      if (prepared.length > 0) void apiPost("/v1/vision/warm", {});
    } catch {
      setAttachNote("That image could not be read.");
    }
  }, [attachments.length]);

  /**
   * Whatever was picked or dropped. Pictures go with the next message. A song goes
   * to the music video maker - the chat has no use for one itself, and ignoring it
   * without a word was the bug: it is loaded into the workspace and the maker opens
   * with it ready. Anything else is said so, once.
   */
  const addFiles = useCallback(async (files: File[]) => {
    const { images, songs, other } = sortGiven(files);
    if (images.length > 0) await addImages(images);
    const song = songs[0];
    if (song) {
      const refused = refuseSong(song);
      if (refused) {
        setAttachNote(refused);
        return;
      }
      setAttachNote(`Loading ${song.name} for the music video maker...`);
      const loaded = await uploadSong(song);
      if (!loaded.ok) {
        setAttachNote(loaded.reason);
        return;
      }
      setAttachNote(null);
      handSongOver({ name: song.name, bytes: loaded.data.bytes, path: loaded.data.path });
      if (songs.length > 1) {
        notify({
          level: "info", title: "One song at a time", source: "MUSIC VIDEO",
          body: `${song.name} is open in the music video maker. Add the others one after another.`
        });
      }
      go("music");
      return;
    }
    if (images.length === 0) setAttachNote(strayNote(other));
  }, [addImages, notify, go]);

  /** The screen, for the next message; null when it was not shared, with the reason shown. */
  const captureScreen = useCallback(async (): Promise<Attachment[] | null> => {
    setSharing(true);
    try {
      const shared = await shareScreen();
      if (!shared.ok) {
        setAttachNote(shared.reason);
        return null;
      }
      const room = Math.max(0, maxAttachments - attachments.length);
      for (const extra of shared.shots.slice(room)) URL.revokeObjectURL(extra.previewUrl);
      const shots = shared.shots.slice(0, room);
      setAttachNote(shots.length < shared.shots.length ? `Up to ${maxAttachments} images can go with one message.` : null);
      if (shots.length === 0) return null;
      void apiPost("/v1/vision/warm", {});
      return shots;
    } finally {
      setSharing(false);
    }
  }, [attachments.length]);

  const attachScreen = useCallback(() => {
    void captureScreen().then((shots) => {
      if (shots) setAttachments((prior) => [...prior, ...shots].slice(0, maxAttachments));
    });
  }, [captureScreen]);

  const removeAttachment = useCallback((id: string) => {
    setAttachments((prior) => {
      const gone = prior.find((attachment) => attachment.id === id);
      if (gone) URL.revokeObjectURL(gone.previewUrl);
      return prior.filter((attachment) => attachment.id !== id);
    });
  }, []);

  const ask = useCallback((text: string) => {
    const trimmed = text.trim();
    if ((!trimmed && attachments.length === 0) || busy || sharing) return;
    // A question about the screen with no picture of it: share the screen,
    // then send the two together. The words stay in the box until then.
    if (attachments.length === 0 && asksAboutTheScreen(trimmed)) {
      void captureScreen().then((shots) => {
        if (!shots) {
          setDraft((existing) => (existing.trim() ? existing : trimmed));
          return;
        }
        setDraft("");
        cues.play("send");
        for (const shot of shots) URL.revokeObjectURL(shot.previewUrl);
        void send(trimmed, shots.map(({ name, data }) => ({ name, data })));
      });
      return;
    }
    setDraft("");
    cues.play("send");
    const images = attachments.map(({ name, data }) => ({ name, data }));
    for (const attachment of attachments) URL.revokeObjectURL(attachment.previewUrl);
    setAttachments([]);
    setAttachNote(null);
    void send(trimmed || defaultImageQuestion, images);
  }, [attachments, busy, sharing, captureScreen, cues, send]);

  const openImagePicker = useCallback(() => imagePicker.current?.click(), []);

  // ---------------------------------------------------------------- voice
  const [handsFree, setHandsFree] = useState(false);
  const handsFreeRef = useRef(false);
  useEffect(() => { handsFreeRef.current = handsFree; }, [handsFree]);
  // The turn's steps for the Voice screen, and whether this turn was spoken (so one short line is said when work starts).
  const [steps, setSteps] = useState<StepLine[]>([]);
  const stepCounter = useRef(0);
  const spokenTurn = useRef(false);
  const turnCounter = useRef(0);
  // The scene: on unless turned off (remembered only where choices may be stored), minimized per turn.
  const [sceneEnabled, setSceneEnabledState] = useState(true);
  const [minimizedTurn, setMinimizedTurn] = useState<number | null>(null);
  useEffect(() => {
    try {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- the saved choice, read after mount
      if (optionalStorage().getItem(sceneKey) === "off") setSceneEnabledState(false);
    } catch { /* not stored: stays on */ }
  }, []);
  const setSceneEnabled = useCallback((on: boolean) => {
    setSceneEnabledState(on);
    try { optionalStorage().setItem(sceneKey, on ? "on" : "off"); } catch { /* not worth failing over */ }
  }, []);
  const requestsMade = useMemo(() => messages.filter((message) => message.role === "user").length, [messages]);
  const sceneVisible = sceneWanted({
    enabled: sceneEnabled, minimizedTurn, turn: requestsMade, state: status.state, steps: steps.length, speaking: speech.speaking || speech.preparing
  });
  const minimizeScene = useCallback(() => setMinimizedTurn(requestsMade), [requestsMade]);
  const vad = useRef<VoiceActivityState>(initialVoiceActivity(0));

  // Read through refs: the microphone's state object changes every frame
  // while it is open, and a toggle rebuilt that often would change the voice
  // context - and re-render everything reading it - sixty times a second.
  const live = useRef({ mic, speech, cues, busy, ask, stop });
  useEffect(() => { live.current = { mic, speech, cues, busy, ask, stop }; });
  const askRef = useRef(ask);
  useEffect(() => { askRef.current = ask; }, [ask]);

  // Paused, and the last thing heard. Paused is read inside callbacks and effects that must not be rebuilt each time it
  // changes, so it lives in a ref as well.
  const [paused, setPausedState] = useState(false);
  const pausedRef = useRef(false);
  const setPaused = useCallback((on: boolean) => {
    pausedRef.current = on;
    setPausedState(on);
    if (on) live.current.speech.stop();
  }, []);
  const [heard, setHeard] = useState<{ text: string; note: string | null } | null>(null);

  /**
   * What was said, as far as the voice itself is concerned. "Stop", "pause" and "I'm back" are for the voice, never
   * sent to the model as requests; a request that merely begins with such a word is not mistaken for one (see
   * voiceControl.voiceCommand). Returns whether the words were used up here or are a request for the assistant.
   */
  const handleSaid = useCallback((said: string): "sent" | "consumed" => {
    const command = voiceCommand(said);
    if (pausedRef.current) {
      if (command === "resume") {
        setPaused(false);
        live.current.cues.play("listen");
        setHeard({ text: said, note: "Listening again." });
      } else {
        setHeard({ text: said, note: "Paused. Say resume, or press the microphone." });
      }
      return "consumed";
    }
    if (command === "stop") {
      live.current.speech.stop();
      if (live.current.busy) live.current.stop();
      setHeard({ text: said, note: "Stopped." });
      return "consumed";
    }
    if (command === "pause") {
      setPaused(true);
      setHeard({ text: said, note: "Paused. Say resume, or press the microphone." });
      return "consumed";
    }
    if (command === "resume") {
      setHeard({ text: said, note: "Already listening." });
      return "consumed";
    }
    setHeard({ text: said, note: null });
    return "sent";
  }, [setPaused]);

  /** Words from the microphone become a request: run straight through, or wait in the box during a long answer. */
  const deliver = useCallback((said: string) => {
    if (handleSaid(said) === "consumed") return;
    // Spoken requests run straight through; during a long answer the words
    // wait in the box rather than being dropped.
    if (live.current.busy) {
      setDraft((existing) => (existing.trim() ? `${existing.trim()} ${said}` : said));
      return;
    }
    spokenTurn.current = true;
    live.current.ask(said);
  }, [handleSaid]);

  /** Opens the microphone, or says why it cannot be. Returns whether it was opened. */
  const openMicrophone = useCallback(async (): Promise<boolean> => {
    const current = live.current;
    // Said where the button was pressed: the microphone's own message shows
    // only on the Voice screen, and nothing else would answer the press.
    const refused = whyNotListen({ available: current.mic.transcriptionAvailable, reason: current.mic.transcriptionReason });
    if (refused) {
      notify({ level: "warning", title: "AETHQORIN cannot hear you yet", body: refused, source: "VOICE" });
      return false;
    }
    // Pressing the microphone is asking to be heard, so it also ends a pause.
    setPaused(false);
    // Stop any reply being read, or the microphone transcribes AETHQORIN's own voice.
    current.speech.stop();
    current.cues.play("listen");
    await current.mic.start();
    return true;
  }, [notify, setPaused]);

  const toggleMic = useCallback(async () => {
    if (!live.current.mic.listening) {
      await openMicrophone();
      return;
    }
    // Hands-free holds only the last moments between sentences, so there is nothing to "stop and send": the press
    // turns hands-free off.
    if (handsFreeRef.current) {
      setHandsFree(false);
      return;
    }
    const said = await live.current.mic.stop();
    if (said) deliver(said);
  }, [openMicrophone, deliver]);

  // Push to talk: the microphone is open exactly while the key or button is held. Let go quickly and it was a tap, not
  // speech, and nothing is sent. Without push to talk the same key and button simply toggle.
  const pttHeld = useRef(false);
  const pttSince = useRef(0);
  const micDown = useCallback(async () => {
    if (!setupRef.current.pushToTalk) {
      await toggleMic();
      return;
    }
    if (pttHeld.current) return;
    pttHeld.current = true;
    pttSince.current = performance.now();
    const opened = await openMicrophone();
    if (!opened) {
      pttHeld.current = false;
      return;
    }
    // Let go before the microphone had finished opening (the first time, the browser asks permission first).
    if (!pttHeld.current) void live.current.mic.stop();
  }, [toggleMic, openMicrophone]);
  const micUp = useCallback(async () => {
    if (!setupRef.current.pushToTalk || !pttHeld.current) return;
    pttHeld.current = false;
    const outcome = holdOutcome(performance.now() - pttSince.current);
    if (!live.current.mic.listening) return;
    const said = await live.current.mic.stop();
    if (outcome === "send" && said) deliver(said);
  }, [deliver]);

  // The hands-free loop: decides where each utterance ends from the
  // microphone's own level, and never listens while AETHQORIN talks or works - unless the person has said it may be
  // interrupted, in which case it listens for them talking over the reply, and only then.
  const barge = useRef(initialBargeIn);
  useEffect(() => {
    if (!handsFree || !mic.listening) return;
    if (speech.speaking && setup.interrupt && !paused) {
      const step = stepBargeIn(barge.current, mic.amplitude, true, performance.now());
      barge.current = step.state;
      if (step.interrupt) {
        // They are already part way into the sentence: carry on from there, from slightly before it was noticed.
        live.current.speech.stop();
        const now = performance.now();
        vad.current = { ...initialVoiceActivity(now), speaking: true, utteranceStartedAt: now - defaultBargeIn.holdMs };
        mic.markUtteranceStart(defaultBargeIn.holdMs + 250);
      }
      return;
    }
    barge.current = initialBargeIn;
    if (speech.speaking || busy || mic.transcribing) return;
    const { state, event } = stepVoiceActivity(vad.current, mic.amplitude, performance.now());
    vad.current = state;
    if (event.type === "started") {
      // The detector is sure a moment after speech began; the sentence started a little before that.
      mic.markUtteranceStart(250);
      return;
    }
    if (event.type === "ended") {
      void mic.takeUtterance().then((said) => {
        if (said) deliver(said);
      });
    }
  }, [handsFree, mic, speech.speaking, busy, setup.interrupt, paused, deliver]);

  // Turning hands-free on opens the microphone; off closes it.
  useEffect(() => {
    if (handsFree && !mic.listening) {
      speech.stop();
      cues.play("listen");
      vad.current = initialVoiceActivity(performance.now());
      // Hands-free listens for as long as it is on: only the last moments are kept until a sentence starts.
      mic.setContinuous(true);
      void mic.start();
    }
    if (!handsFree) {
      mic.setContinuous(false);
      if (mic.listening) void mic.stop();
    }
    // Only on the toggle itself.
    // eslint-disable-next-line react-hooks/exhaustive-deps -- see above
  }, [handsFree]);

  // Names appear in the device lists only once the browser has let the page use a microphone.
  useEffect(() => {
    if (mic.listening) devices.refresh();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- refresh is stable; the listening edge is the trigger
  }, [mic.listening]);

  // Choosing another microphone while hands-free is on reopens it on that one.
  const setSetup = useCallback((patch: Partial<VoiceSetup>) => {
    const next = { ...setupRef.current, ...patch };
    setupRef.current = next;
    setSetupState(next);
    try { optionalStorage().setItem(voiceSetupKey, writeVoiceSetup(next)); } catch { /* not worth failing over */ }
    if (patch.micId !== undefined && handsFreeRef.current) {
      setHandsFree(false);
      window.setTimeout(() => setHandsFree(true), 450);
    }
  }, []);

  // ---------------------------------------------------------------- replies
  // A reply restored from disk is history, not news: useAssistant gives every
  // restored turn a "restored-" id, which is what keeps a days-old answer off
  // the stage the moment the app opens.
  const [dismissedReplyId, setDismissedReplyId] = useState<string | null>(null);
  const lastReply = useMemo(() => [...messages].reverse().find((message) => message.role === "assistant") ?? null, [messages]);
  const lastAsked = useMemo(() => [...messages].reverse().find((message) => message.role === "user") ?? null, [messages]);
  const replyFromThisRun = lastReply !== null && !lastReply.id.startsWith("restored-");

  // Read the newest reply aloud when voice is on - never restored history,
  // never mid-stream, never twice, never into an open microphone.
  const lastSpokenId = useRef<string | null>(null);
  useEffect(() => {
    if (!speech.enabled) return;
    const newest = messages[messages.length - 1];
    if (!newest || newest.role !== "assistant" || newest.id.startsWith("restored-") || newest.streaming) return;
    if (lastSpokenId.current === newest.id) return;
    lastSpokenId.current = newest.id;
    if (mic.listening && !handsFree) return;
    if (pausedRef.current) return; // paused: written, not read aloud
    speech.speak(speakableText(newest.text));
  }, [messages, speech, mic.listening, handsFree]);

  // Cues, notices and activity on the transitions themselves, not the states.
  const previous = useRef<AssistantStatus>(status);
  const viewRef = useRef(view);
  useEffect(() => { viewRef.current = view; }, [view]);
  useEffect(() => {
    const was = previous.current;
    previous.current = status;
    if (was.state === status.state && (status.state !== "executing" || (was.state === "executing" && was.tool === status.tool))) return;
    // The status arrives from useAssistant's own polling of the API; logging
    // each change as it lands is copying that stream into the activity log.
    if (status.state === "thinking" && was.state !== "executing") record("AI CORE", "Processing request", "accent");
    // A new turn starts from nothing; each tool that really starts adds a line, and the end finishes them all.
    if (status.state === "thinking" && was.state !== "executing" && was.state !== "thinking") setSteps([]);
    if (status.state === "executing") {
      const tool = status.tool;
      stepCounter.current += 1;
      const id = stepCounter.current;
      setSteps((existing) => withTool(existing, tool, id));
      // One short spoken line, only for a spoken request, only once, never for a tool that is over in a moment.
      const { speech: voiceOut } = live.current;
      if (spokenTurn.current) {
        spokenTurn.current = false;
        turnCounter.current += 1;
        const line = spokenStart(tool, turnCounter.current);
        if (line && voiceOut.enabled) voiceOut.speak(line);
      }
    }
    if (status.state === "success" || status.state === "error" || status.state === "interrupted" || status.state === "idle") {
      spokenTurn.current = false;
      setSteps((existing) => finished(existing));
    }
    if (status.state === "executing") record("TOOL EXECUTOR", `Running ${status.tool.replace(/_/g, " ")}`, "accent");
    if (status.state === "success") {
      cues.play("done");
      record("AETHQORIN", "Response generated", "ok");
      if (viewRef.current !== "chat" && viewRef.current !== "home") {
        const newest = messages[messages.length - 1];
        notify({
          level: "success", title: "AETHQORIN replied", source: "AETHQORIN",
          body: newest?.role === "assistant" ? speakableText(newest.text).slice(0, 140) : undefined,
          action: { label: "Open chat", run: () => go("chat") }
        });
      }
    }
    if (status.state === "interrupted") record("AI CORE", "Reply stopped", "warn");
    if (status.state === "error") {
      cues.play("error");
      record("AI CORE", status.detail, "danger");
      notify({ level: "error", title: "AETHQORIN could not answer", body: status.detail, source: "AI CORE" });
    }
  }, [status, cues, record, notify, go, messages]);

  const wasListening = useRef(false);
  useEffect(() => {
    if (mic.listening && !wasListening.current) record("VOICE ENGINE", handsFree ? "Listening (hands-free)" : "Listening", "accent");
    if (!mic.listening && wasListening.current) record("VOICE ENGINE", "Microphone closed");
    wasListening.current = mic.listening;
  }, [mic.listening, handsFree, record]);
  const wasTranscribing = useRef(false);
  useEffect(() => {
    if (mic.transcribing && !wasTranscribing.current) record("VOICE ENGINE", "Transcribing on this PC", "accent");
    wasTranscribing.current = mic.transcribing;
  }, [mic.transcribing, record]);
  const wasSpeaking = useRef(false);
  useEffect(() => {
    if (speech.speaking && !wasSpeaking.current) record("VOICE OUTPUT", "Speaking", "accent");
    wasSpeaking.current = speech.speaking;
  }, [speech.speaking, record]);
  const wasOnline = useRef<boolean | null>(null);
  useEffect(() => {
    if (wasOnline.current !== null && online !== null && wasOnline.current !== online) {
      record("SYSTEM", online ? "Local API online" : "Local API not responding", online ? "ok" : "danger");
    }
    if (online !== null) wasOnline.current = online;
  }, [online, record]);

  // The tool steps the API logged, merged into the same stream.
  const activity = useMemo<ActivityEntry[]>(() => {
    const steps: ActivityEntry[] = executionEvents.map((event) => ({
      id: `step-${event.id}`,
      at: Date.parse(event.startedAt) || 0,
      source: "TOOL EXECUTOR",
      text: event.label,
      tone: event.status === "failed" ? "danger" : event.status === "running" ? "warn" : "ok"
    }));
    return [...log, ...steps].sort((a, b) => b.at - a.at).slice(0, activityLimit);
  }, [log, executionEvents]);

  // ---------------------------------------------------------------- values
  const level = mic.listening
    ? mic.amplitude
    : speech.speaking && speech.amplitude !== undefined
      ? speech.amplitude
      : status.state === "executing" ? 1 : status.state === "thinking" ? 0.6 : 0;

  const assistant = useMemo<AssistantApi>(() => ({
    messages, status, steps, found, scene: { visible: sceneVisible, enabled: sceneEnabled, setEnabled: setSceneEnabled, minimize: minimizeScene },
    restored, busy, core, label, send, stop, clear, regenerate,
    draft, setDraft, attachments, attachNote, sharing, screenShareable, ask, addImages, addFiles, attachScreen,
    removeAttachment, openImagePicker, attentive, setAttentive, lastAsked, lastReply, replyFromThisRun,
    dismissedReplyId, dismissReply: setDismissedReplyId, agent, setAgent, executionEvents
  }), [messages, status, steps, found, sceneVisible, sceneEnabled, setSceneEnabled, minimizeScene, restored, busy, core, label, send, stop, clear, regenerate, draft, attachments, attachNote, sharing,
    screenShareable, ask, addImages, addFiles, attachScreen, removeAttachment, openImagePicker, attentive, lastAsked, lastReply,
    replyFromThisRun, dismissedReplyId, agent, executionEvents]);

  const conversationsApi = useMemo<ConversationsApi>(() => ({
    conversationId, conversations, loadConversations, newConversation, openConversation,
    renameConversation, pinConversation, archiveConversation, deleteConversation, conversationModel, chooseModel
  }), [conversationId, conversations, loadConversations, newConversation, openConversation,
    renameConversation, pinConversation, archiveConversation, deleteConversation, conversationModel, chooseModel]);

  const voice = useMemo<VoiceApi>(() => ({
    mic: {
      supported: mic.supported,
      listening: mic.listening,
      transcribing: mic.transcribing,
      error: mic.error,
      transcriptionAvailable: mic.transcriptionAvailable,
      transcriptionReason: mic.transcriptionReason
    },
    speech: {
      enabled: speech.enabled, setEnabled: speech.setEnabled, engine: speech.engine, neural: speech.neural, recheck: speech.recheck,
      speaking: speech.speaking, preparing: speech.preparing, error: speech.error, speak: speech.speak, stop: speech.stop,
      voice: speech.voice, setVoice: speech.setVoice, installedVoices: speech.installedVoices
    },
    toggleMic,
    handsFree,
    setHandsFree,
    setup, setSetup, devices, paused, setPaused, heard, micDown, micUp
  }), [setup, setSetup, devices, paused, setPaused, heard, micDown, micUp, mic.supported, mic.listening, mic.transcribing, mic.error, mic.transcriptionAvailable, mic.transcriptionReason,
    speech.enabled, speech.setEnabled, speech.engine, speech.neural, speech.recheck, speech.speaking, speech.preparing, speech.error,
    speech.speak, speech.stop, speech.voice, speech.setVoice, speech.installedVoices, toggleMic, handsFree]);

  const levels = useMemo<Levels>(() => ({ micAmplitude: mic.amplitude, speechAmplitude: speech.amplitude, level }),
    [mic.amplitude, speech.amplitude, level]);

  return (
    <AssistantContext.Provider value={assistant}>
      <ConversationsContext.Provider value={conversationsApi}>
        <VoiceContext.Provider value={voice}>
          <LevelContext.Provider value={levels}>
            <ActivityContext.Provider value={activity}>
              {children}
              <input
                ref={imagePicker}
                type="file"
                accept={`${acceptedImageTypes},${acceptedSongTypes}`}
                multiple
                hidden
                onChange={(event) => {
                  const files = [...(event.target.files ?? [])];
                  event.target.value = "";
                  void addFiles(files);
                }}
              />
            </ActivityContext.Provider>
          </LevelContext.Provider>
        </VoiceContext.Provider>
      </ConversationsContext.Provider>
    </AssistantContext.Provider>
  );
}

/** Every conversation, the one on screen, and what can be done with them. */
export function useConversations(): ConversationsApi {
  const conversations = useContext(ConversationsContext);
  if (!conversations) throw new Error("useConversations needs AssistantProvider");
  return conversations;
}

export function useAssistantState(): AssistantApi {
  const assistant = useContext(AssistantContext);
  if (!assistant) throw new Error("useAssistantState needs AssistantProvider");
  return assistant;
}

export function useVoice(): VoiceApi {
  const voice = useContext(VoiceContext);
  if (!voice) throw new Error("useVoice needs AssistantProvider");
  return voice;
}

/** The live levels. Read only where something draws them - they change every frame. */
export function useLevels(): Levels {
  return useContext(LevelContext);
}

export function useActivity(): ActivityEntry[] {
  return useContext(ActivityContext);
}
