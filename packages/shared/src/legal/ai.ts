import { legalVersions, type LegalFacts } from "../legalFacts.js";
import { fact, type LegalDocument } from "./model.js";

// "How AETHQORIN uses AI": the notice that says where the AI runs, what can leave the PC,
// what it can get wrong, and which parts are still early. Shown in Settings, linked from
// the chat, the Terms and the Privacy Policy.
//
// Every claim about where something runs or what is sent is one the code can be shown to
// keep; the Privacy Policy and the services list carry the detail and cite the same facts.

export function aiDocument(facts: LegalFacts): LegalDocument {
  const product = facts.productName;
  const operator = facts.operatorName;
  return {
    id: "ai",
    title: "How AETHQORIN uses AI",
    summary: "Where the AI runs, what leaves your PC, what the AI can get wrong, and which parts are still early.",
    version: legalVersions.ai,
    effective: facts.effectiveDate,
    sections: [
      {
        id: "where",
        heading: "Where the AI runs",
        blocks: [
          { kind: "p", text: `The AI that writes ${product}'s answers is a language model that runs on your own PC, in an engine that ${product} starts and stops itself (llama.cpp). The model files are stored on your PC. Speech is made and recognised on your PC too (Piper and whisper.cpp).` },
          { kind: "p", text: `What you type to the assistant, the files it reads and the answers it writes are not sent to ${operator} or to any AI company's service. There is no account with an AI provider and no key for one.` },
          { kind: "note", tone: "info", text: "The one thing that is not local is what you ask it to fetch from the internet. The list below is every case." }
        ]
      },
      {
        id: "leaves",
        heading: "What can leave your PC when you use the assistant",
        blocks: [
          { kind: "list", items: [
            "**A web search**, when you ask AETHQORIN to search the web. The words searched are sent to DuckDuckGo, which sees them and your internet address.",
            "**Reading a web page**, when you ask it to read one. The address you gave is requested from that site, which sees your internet address.",
            "**An email or a text link**, when you ask it to send one. An email goes through the account you connected, to your email provider's server. A text opens Windows Phone Link; nothing is sent by AETHQORIN.",
            "**Pushing commits**, when you ask it to push a project and say yes to the question that names the remote and the branch. The commits go to that git host (GitHub, for example) using the sign-in your own git already holds; AETHQORIN never asks for or stores that password or token, never forces a push and never pushes on its own.",
            "**Opening a website or a music service**, when you ask. Your browser opens the page; AETHQORIN cannot press play or sign in for you.",
            "**Downloads you start**: the engine, models, voices and tools come from GitHub, Hugging Face and similar sites. They are requests for a file; no conversation goes with them."
          ] },
          { kind: "p", text: "The [Privacy Policy](#legal-privacy) and [Services AETHQORIN can contact](#legal-services) give the details, including the background check for updates." }
        ]
      },
      {
        id: "wrong",
        heading: "What the AI can get wrong",
        blocks: [
          { kind: "p", text: "A language model predicts likely words. It does not look facts up, and it cannot tell when it is wrong. Expect it to:" },
          { kind: "list", items: [
            "state something false with confidence, or invent names, numbers, quotations and links;",
            "be out of date: a model knows only what it was trained on, up to a date well before today;",
            "misread a file or a question, or leave something out, and answer differently when asked twice;",
            "write code or commands that do not work, or that do more than you meant;",
            "be weaker on a small model or a slow PC. Which models are installed, and how large they are, changes how good the answers are."
          ] },
          { kind: "p", text: `${product} is built to say so when something it tried did not work, and not to claim work that did not happen. That makes mistakes easier to catch. It does not make the AI right. Check what matters.` }
        ]
      },
      {
        id: "advice",
        heading: "It is not advice",
        blocks: [
          { kind: "p", text: "Nothing the AI says is medical, legal, financial, tax, safety or other professional advice, and it is no substitute for a qualified person who knows your situation. Do not delay getting help, or act against advice you have been given, because of something it said." }
        ]
      },
      {
        id: "acts",
        heading: "When it acts for you",
        blocks: [
          { kind: "p", text: "The assistant can do things as well as say them: make and edit files, build small apps, set schedules and reminders, make documents, spreadsheets, presentations and videos, and run commands. These changes are real." },
          { kind: "list", items: [
            "**Machine access is on by default in this version.** While it is on, the assistant can read and write files anywhere your Windows account can, and run commands as you, when you ask it to. While it is off, it works only inside its own **workspace folder** and cannot run commands. Switch it off or on at any time in **Tools**; the Code screen shows every command it has run.",
            "Because it reads text from files, documents and web pages, text in any of them can try to steer it. Keep machine access off when you are working with material you do not trust.",
            "Work that runs while you are away, such as a schedule, never runs commands and stays inside the workspace folder.",
            "Other devices on your network cannot reach AETHQORIN unless you turn on network access, and then each needs the access key shown in the app.",
            "A change you did not mean to ask for can still happen. Keep copies of files you cannot afford to lose."
          ] },
          { kind: "note", tone: "review", text: "Machine access is on by default in the code today, although docs/15 and docs/25 said it was off. Whether it should start off is a decision for the owner (it affects every new user); this text says what the code does. If the default changes, change this section with it." }
        ]
      },
      {
        id: "early",
        heading: "Parts that are still early",
        blocks: [
          { kind: "p", text: `${product} is early software: its version numbers begin with 0, and it has been used on few PCs. Treat every feature as early. Some are earlier than others:` },
          { kind: "list", items: [
            "**Hands-free voice.** Speech recognition and speech were tried end to end with recorded speech made on the same PC. Real microphones, speakers and background noise in real rooms have had little testing.",
            "**Documents it makes** (Word, Excel and PowerPoint files). They are written by AETHQORIN itself and read back to check them, and were checked with open-source readers. They have not been opened in Microsoft Office. Open one and look before you send it.",
            "**Video and music-video making.** Slow on a PC without a graphics card, and the result depends on the PC's video tools."
          ] },
          { kind: "note", tone: "review", text: "This list is taken from the project's own notes as they stood on 2026-11-01. The owner should confirm it, and add or remove features, before release." }
        ]
      },
      {
        id: "licenses",
        heading: "Models and voices have their own licenses",
        blocks: [
          { kind: "p", text: `The models and voices ${product} can run are made by other companies and communities. Some may be used for any purpose; some only for non-commercial use; a few have no stated license. **Settings, Engine and models** shows the license of each. You are responsible for using a model or voice within its license, especially if you use ${product} for work.` }
        ]
      },
      {
        id: "yours",
        heading: "What stays your responsibility",
        blocks: [
          { kind: "list", items: [
            "What you ask the AI to do, and whether you have the right to do it.",
            "Checking its work before you use, publish or rely on it, and saying so where the law or a rule requires you to say something was made with AI.",
            "Not putting into it information you are not allowed to share, including other people's private information. It stays on your PC, but anyone who uses your PC or account can read it."
          ] },
          { kind: "p", text: `Report a mistake or a concern to ${fact(facts.supportEmail, "support email address")}.` }
        ]
      }
    ]
  };
}
