"use client";

import { useAssistantState, useVoice } from "../state/assistant";
import "./views.css";
import "./voiceSetup.css";

// How to talk to AETHQORIN, and what has been said so far: the controls and the conversation that sit beside the
// orb on the Voice screen. Everything here is a choice the person makes; nothing is recorded or sent anywhere, and the
// choices are remembered only where the browser-storage answer allows it.

function Row({ label, hint, control }: { label: string; hint: string; control: React.ReactNode }) {
  return (
    <div className="os-vs-row">
      <div className="os-vs-text">
        <span className="os-vs-label">{label}</span>
        <span className="os-faint os-small">{hint}</span>
      </div>
      {control}
    </div>
  );
}

function Switch({ on, label, onChange }: { on: boolean; label: string; onChange: (next: boolean) => void }) {
  return (
    <button type="button" role="switch" aria-checked={on} aria-label={label} className="os-switch" onClick={() => onChange(!on)}>
      <span className="os-switch-knob" />
    </button>
  );
}

export function VoiceSetupPanel() {
  const { setup, setSetup, devices, handsFree, speech } = useVoice();
  const neural = speech.engine === "neural";

  return (
    <section className="os-panel" aria-label="How you talk">
      <header className="os-panel-head"><h3 className="os-panel-title">How you talk</h3></header>
      <div className="os-panel-body os-vs">
        <Row
          label="Hold to talk"
          hint="Hold Alt+M, or the button, while you speak; let go to send. A quick tap sends nothing."
          control={<Switch on={setup.pushToTalk} label="Hold to talk" onChange={(next) => setSetup({ pushToTalk: next })} />}
        />
        <Row
          label="Let me interrupt"
          hint={handsFree
            ? "Talk over a reply and it stops. Headphones work best: a speaker next to the microphone can make it cut itself off."
            : "Needs hands-free. Talk over a reply and it stops. Headphones work best."}
          control={<Switch on={setup.interrupt} label="Let me interrupt" onChange={(next) => setSetup({ interrupt: next })} />}
        />
        <label className="os-field">
          <span className="os-vs-label">Microphone</span>
          <select className="os-input" value={setup.micId} onChange={(event) => setSetup({ micId: event.target.value })} aria-label="Microphone">
            {devices.inputs.map((device) => <option key={device.id || "default"} value={device.id}>{device.label}</option>)}
            {setup.micId && !devices.inputs.some((device) => device.id === setup.micId)
              ? <option value={setup.micId}>Chosen microphone (not plugged in)</option> : null}
          </select>
        </label>
        {devices.canPickSpeaker ? (
          <label className="os-field">
            <span className="os-vs-label">Speaker</span>
            <select className="os-input" value={setup.speakerId} onChange={(event) => setSetup({ speakerId: event.target.value })} aria-label="Speaker">
              {devices.outputs.map((device) => <option key={device.id || "default"} value={device.id}>{device.label}</option>)}
              {setup.speakerId && !devices.outputs.some((device) => device.id === setup.speakerId)
                ? <option value={setup.speakerId}>Chosen speaker (not plugged in)</option> : null}
            </select>
            {!neural ? <span className="os-faint os-small">Only the neural voice can be moved to another speaker; the browser&apos;s voice follows the system.</span> : null}
          </label>
        ) : (
          <p className="os-faint os-small os-vs-note">This browser cannot choose where sound plays. Use Windows&apos; sound settings to pick the speaker.</p>
        )}
        <p className="os-faint os-small os-vs-note">
          Say <strong>stop</strong> to quiet it, <strong>pause</strong> to have it ignore everything, and <strong>resume</strong> (or <strong>I&apos;m back</strong>) to bring it back. In hands-free it listens for these between your requests.
        </p>
      </div>
    </section>
  );
}

/** The last few turns, as they happen: what was heard, and the reply as it is written. */
export function VoiceTranscript() {
  const { messages } = useAssistantState();
  const { heard } = useVoice();
  const recent = messages.slice(-8);

  return (
    <section className="os-panel" aria-label="Conversation">
      <header className="os-panel-head"><h3 className="os-panel-title">Conversation</h3></header>
      <div className="os-panel-body os-vt">
        {heard ? (
          <p className="os-vt-heard">
            <span className="os-label">Just heard</span>
            <span>&ldquo;{heard.text}&rdquo;</span>
            {heard.note ? <span className="os-faint os-small">{heard.note}</span> : null}
          </p>
        ) : null}
        {recent.length === 0 ? <p className="os-faint">Nothing said yet.</p> : (
          <ol className="os-vt-list" aria-live="polite" aria-label="Conversation so far">
            {recent.map((message) => (
              <li key={message.id} className={message.role === "user" ? "you" : "ai"}>
                <span className="os-label">{message.role === "user" ? "You" : "AETHQORIN"}</span>
                <span>{message.text.replace(/[*_`#>]/g, "").slice(0, 400)}{message.streaming ? "…" : ""}</span>
              </li>
            ))}
          </ol>
        )}
      </div>
    </section>
  );
}
