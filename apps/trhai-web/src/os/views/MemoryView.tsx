"use client";

import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import { DocumentsPanel } from "../../components/DocumentsPanel";
import { MemoryStatus } from "../../components/CommandPanels";
import { apiDelete, apiGet, apiPatch, apiPost, sessionId } from "../../lib/api";
import { whenUsed } from "../../lib/conversationGroups";
import {
  auditDetail, auditVerb, categoryChoiceFrom, categoryChoiceValue, countByCategory, countByKind, everyCategory, filterMemories,
  howFiled, howLearned, inCategory, kindLabel, memoryKinds, noCategoryLabel,
  type CategoryChoice, type MemoryAuditRow, type MemoryKind, type MemoryRow
} from "../../lib/memoryLabels";
import { Icon } from "../ui/Icon";
import { ViewFrame } from "../ui/ViewFrame";
import { useNotify } from "../state/notify";
import { useSystem } from "../state/system";
import "./views.css";
import { Waiting, useWhenBack } from "../ui/Waiting";

// What AETHQORIN remembers about you, all of it, and what you can do about it:
// search it, sort it by kind and by category (the three that come with the app,
// and your own - a project, a place), pin what matters, rename what it got slightly
// wrong, forget what it should not keep - and tell it something on purpose.
// The documents it can read sit below. Nothing here is a copy: every change
// is made by the same store the assistant reads from.

const kindTone: Record<MemoryKind, string> = { fact: "accent", preference: "ok", decision: "violet", constraint: "warn" };
/** The three that come with the app; they cannot be removed. The API orders them first. */
const builtInCategories = new Set(["personal", "business", "technical configuration"]);

/** The `<select>` value that asks for a new category's name instead of choosing one. */
const newCategoryValue = "+";

function MemoryItem({ memory, categories, now, onChanged }: { memory: MemoryRow; categories: string[]; now: Date; onChanged: () => void }) {
  const { notify } = useNotify();
  const [renaming, setRenaming] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [naming, setNaming] = useState(false);

  const change = async (patch: { pinned?: boolean; title?: string; category?: string | null }) => {
    const result = await apiPatch(`/v1/assist/memory/${encodeURIComponent(memory.id)}`, { sessionId: sessionId(), ...patch });
    if (!result.ok) notify({ level: "error", title: "That change did not save", body: result.reason, source: "MEMORY" });
    onChanged();
  };

  const forget = async () => {
    setConfirming(false);
    const result = await apiDelete(`/v1/assist/memory/${encodeURIComponent(memory.id)}?sessionId=${encodeURIComponent(sessionId())}`);
    if (result.ok) notify({ level: "success", title: "Forgotten", body: memory.title, source: "MEMORY" });
    else notify({ level: "error", title: "Could not forget that", body: result.reason, source: "MEMORY" });
    onChanged();
  };

  const rename = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const title = new FormData(event.currentTarget).get("title");
    setRenaming(false);
    if (typeof title === "string" && title.trim() && title.trim() !== memory.title) void change({ title: title.trim() });
  };

  const fileUnderNew = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const name = new FormData(event.currentTarget).get("category");
    setNaming(false);
    if (typeof name === "string" && name.trim()) void change({ category: name.trim() });
  };

  const under = memory.category ?? "";
  // The category it is under is always one of the choices, even before the list has caught up with it.
  const choices = under && !categories.some((name) => name.toLowerCase() === under.toLowerCase()) ? [...categories, under] : categories;

  return (
    <li className={`os-mem${memory.pinned ? " pinned" : ""}`}>
      <div className="os-mem-head">
        <span className={`os-chip ${kindTone[memory.kind] ?? ""}`}>{kindLabel(memory.kind)}</span>
        {renaming ? (
          <form className="os-mem-rename" onSubmit={rename}>
            <input name="title" className="os-input" defaultValue={memory.title} maxLength={120} aria-label="Memory name" autoFocus
              onFocus={(event) => event.currentTarget.select()}
              onKeyDown={(event) => { if (event.key === "Escape") setRenaming(false); }}
              onBlur={(event) => event.currentTarget.form?.requestSubmit()} />
          </form>
        ) : (
          <strong className="os-mem-title">
            {memory.pinned ? <Icon name="pin" size={13} className="os-convo-pin" /> : null}
            {memory.title}
            {memory.archived ? <span className="os-chip" data-tip="Kept and searched; not read with every reply. Pin, rename or file it to bring it back." data-tip-pos="below"> archived</span> : null}
          </strong>
        )}
        <div className="os-mem-actions">
          <button type="button" className="os-btn os-btn-ghost os-btn-icon os-btn-sm" aria-pressed={memory.pinned}
            aria-label={memory.pinned ? `Unpin ${memory.title}` : `Pin ${memory.title}`} data-tip={memory.pinned ? "Unpin" : "Pin - always kept, used first"} data-tip-pos="below"
            onClick={() => void change({ pinned: !memory.pinned })}>
            <Icon name="pin" size={14} />
          </button>
          <button type="button" className="os-btn os-btn-ghost os-btn-icon os-btn-sm" aria-label={`Rename ${memory.title}`} data-tip="Rename" data-tip-pos="below"
            onClick={() => setRenaming(true)}>
            <Icon name="pencil" size={14} />
          </button>
          <button type="button" className="os-btn os-btn-ghost os-btn-icon os-btn-sm" aria-label={`Forget ${memory.title}`} data-tip="Forget" data-tip-pos="below"
            onClick={() => setConfirming(true)}>
            <Icon name="trash" size={14} />
          </button>
        </div>
      </div>
      {memory.body && memory.body !== memory.title ? <p className="os-mem-body">{memory.body}</p> : null}
      <footer className="os-mem-meta">
        <span>{howLearned(memory.rule)}</span>
        <span aria-hidden="true">·</span>
        <span title={new Date(memory.createdAt).toLocaleString()}>{whenUsed(memory.createdAt, now) === "now" ? "just now" : whenUsed(memory.createdAt, now)}</span>
        {memory.editedAt ? <><span aria-hidden="true">·</span><span>renamed</span></> : null}
        <span aria-hidden="true">·</span>
        {naming ? (
          <form className="os-mem-file" onSubmit={fileUnderNew}>
            <input name="category" className="os-input" maxLength={40} placeholder="New category" aria-label={`A new category for ${memory.title}`} autoFocus
              onKeyDown={(event) => { if (event.key === "Escape") setNaming(false); }}
              onBlur={(event) => event.currentTarget.form?.requestSubmit()} />
          </form>
        ) : (
          <select className="os-mem-cat" value={under} title={howFiled(memory)} aria-label={`Category of ${memory.title}`}
            onChange={(event) => {
              if (event.target.value === newCategoryValue) setNaming(true);
              else void change({ category: event.target.value || null });
            }}>
            <option value="">{noCategoryLabel}</option>
            {choices.map((name) => <option key={name} value={name}>{name}</option>)}
            <option value={newCategoryValue}>New category…</option>
          </select>
        )}
      </footer>
      {confirming ? (
        <div className="os-mem-confirm" role="group" aria-label={`Forget ${memory.title}`}>
          <span>Forget this? AETHQORIN will stop using it straight away.</span>
          <button type="button" className="os-btn os-btn-sm os-btn-danger" onClick={() => void forget()}>Forget</button>
          <button type="button" className="os-btn os-btn-sm" onClick={() => setConfirming(false)}>Keep</button>
        </div>
      ) : null}
    </li>
  );
}

/** How many memories the list draws at a time. */
const memoryPage = 200;

export function MemoryView() {
  const { memories: stats, documents, workspace, refresh, online } = useSystem();
  const { notify } = useNotify();
  const [list, setList] = useState<MemoryRow[] | null>(null);
  const [audit, setAudit] = useState<MemoryAuditRow[]>([]);
  const [limit, setLimit] = useState<number | null>(null);
  const [query, setQuery] = useState("");
  const [kind, setKind] = useState<MemoryKind | "all">("all");
  const [categories, setCategories] = useState<string[]>([]);
  const [category, setCategory] = useState<CategoryChoice>(everyCategory);
  const [draft, setDraft] = useState("");
  const [draftCategory, setDraftCategory] = useState("");
  const [newCategory, setNewCategory] = useState("");
  const [saving, setSaving] = useState(false);
  const [confirmAll, setConfirmAll] = useState(false);
  const [now, setNow] = useState(() => new Date());

  const load = useCallback(async () => {
    const result = await apiGet<{ memories: MemoryRow[]; categories?: string[]; audit: MemoryAuditRow[]; limit?: number }>(`/v1/assist/memory?sessionId=${encodeURIComponent(sessionId())}`);
    if (!result.ok) return;
    setList(result.data.memories);
    setCategories(result.data.categories ?? []);
    setAudit(result.data.audit ?? []);
    if (typeof result.data.limit === "number") setLimit(result.data.limit);
    setNow(new Date());
  }, []);

  // After any change: this list, and the counts the rest of the app shows.
  const changed = useCallback(() => {
    void load();
    void refresh();
  }, [load, refresh]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- load() sets state only after its request returns
    void load();
  }, [load]);
  useWhenBack(load);

  const shown = useMemo(() => filterMemories(list ?? [], query, kind, category), [list, query, kind, category]);
  // Nothing is deleted any more, so the list only grows: drawn a page at a time, not thousands of rows
  // at once (2,474 memories were 67,000 elements on screen). A new search or filter starts at the top.
  const filterKey = `${query}|${kind}|${categoryChoiceValue(category)}`;
  const [paging, setPaging] = useState({ key: filterKey, count: memoryPage });
  const drawn = paging.key === filterKey ? paging.count : memoryPage;
  // The kind buttons count within the chosen category, so a count is what pressing it will show.
  const counts = useMemo(() => countByKind((list ?? []).filter((memory) => inCategory(memory, category))), [list, category]);
  const filed = useMemo(() => countByCategory(list ?? [], categories), [list, categories]);
  // A category that was removed while it was the filter: back to every memory.
  const chosen: CategoryChoice = "name" in category && !filed.named.some((entry) => entry.name.toLowerCase() === category.name.toLowerCase()) ? everyCategory : category;

  const addCategory = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const name = newCategory.trim();
    if (!name) return;
    const result = await apiPost<{ status: "added" | "exists"; name: string }>("/v1/assist/memory/categories", { sessionId: sessionId(), name });
    if (!result.ok) {
      notify({ level: "error", title: "Could not add that category", body: result.reason, source: "MEMORY" });
      return;
    }
    setNewCategory("");
    setCategory({ name: result.data.name });
    if (result.data.status === "exists") notify({ level: "info", title: "Already a category", body: result.data.name, source: "MEMORY" });
    changed();
  };

  const removeCategory = async (name: string) => {
    const result = await apiDelete(`/v1/assist/memory/categories/${encodeURIComponent(name)}?sessionId=${encodeURIComponent(sessionId())}`);
    if (result.ok) notify({ level: "success", title: "Category removed", body: `${name}. Its memories are kept.`, source: "MEMORY" });
    else notify({ level: "error", title: "Could not remove that category", body: result.reason, source: "MEMORY" });
    if ("name" in category && category.name.toLowerCase() === name.toLowerCase()) setCategory(everyCategory);
    changed();
  };

  const remember = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const text = draft.trim();
    if (!text || saving) return;
    setSaving(true);
    const result = await apiPost<{ status: "saved" | "duplicate" }>("/v1/assist/memory", { sessionId: sessionId(), text, ...(draftCategory ? { category: draftCategory } : {}) });
    setSaving(false);
    if (!result.ok) {
      notify({ level: "error", title: "Could not remember that", body: result.reason, source: "MEMORY" });
      return;
    }
    setDraft("");
    notify(result.data.status === "saved"
      ? { level: "success", title: "Remembered", body: text, source: "MEMORY" }
      : { level: "info", title: "Already remembered", body: "AETHQORIN already has that.", source: "MEMORY" });
    changed();
  };

  const forgetEverything = async () => {
    setConfirmAll(false);
    const result = await apiDelete(`/v1/assist/memory/all?sessionId=${encodeURIComponent(sessionId())}`);
    if (result.ok) notify({ level: "success", title: "Forgot everything", body: "Every memory is gone. Documents are kept.", source: "MEMORY" });
    changed();
  };

  const total = list?.length ?? stats?.total ?? null;
  const archivedCount = list?.filter((memory) => memory.archived).length ?? 0;

  return (
    <ViewFrame
      id="memory"
      actions={(
        <>
          <span className="os-chip accent">{total === null ? (online === false ? "Not read" : "Loading…") : `${total} memor${total === 1 ? "y" : "ies"}`}</span>
          {confirmAll ? (
            <>
              <span className="os-faint os-small">Forget every memory? Documents stay. This cannot be undone.</span>
              <button type="button" className="os-btn os-btn-sm os-btn-danger" onClick={() => void forgetEverything()}>Forget everything</button>
              <button type="button" className="os-btn os-btn-sm" onClick={() => setConfirmAll(false)}>Keep</button>
            </>
          ) : (
            <button type="button" className="os-btn os-btn-sm" disabled={!list?.length} onClick={() => setConfirmAll(true)}>
              <Icon name="trash" size={14} />Forget everything
            </button>
          )}
        </>
      )}
    >
      <div className="os-memory-layout">
        {/* Memories, and under them the documents; the taller side column leaves no hole this way. */}
        <div className="os-memory-column">
        <section className="os-panel os-memory-main" aria-label="What AETHQORIN remembers">
          <header className="os-panel-head">
            <h3 className="os-panel-title">What AETHQORIN remembers</h3>
            {limit && total !== null ? (
              <span className="os-faint os-small">
                Nothing is deleted unless you forget it{archivedCount ? ` · ${archivedCount} archived: past the newest ${limit}, still searched` : ""}
              </span>
            ) : null}
          </header>
          <div className="os-panel-body os-stack">
            <form className="os-mem-add" onSubmit={(event) => void remember(event)}>
              <span className="os-mem-add-lead">Remember that</span>
              <input className="os-input" value={draft} onChange={(event) => setDraft(event.target.value)} maxLength={500}
                placeholder="the server restarts at 4am every night" aria-label="Something for AETHQORIN to remember" />
              <select className="os-input os-mem-add-cat" value={draftCategory} onChange={(event) => setDraftCategory(event.target.value)} aria-label="Category for the new memory">
                <option value="">Category: by what it says</option>
                {categories.map((name) => <option key={name} value={name}>{name}</option>)}
              </select>
              <button type="submit" className="os-btn os-btn-primary" disabled={!draft.trim() || saving}>
                <Icon name="plus" size={15} />{saving ? "Saving…" : "Remember"}
              </button>
            </form>

            <div className="os-mem-toolbar">
              <label className="os-convos-search os-mem-search">
                <Icon name="search" size={15} />
                <input value={query} onChange={(event) => setQuery(event.target.value)} onKeyDown={(event) => { if (event.key === "Escape") setQuery(""); }}
                  placeholder="Search memories" aria-label="Search memories" />
              </label>
              <select className="os-input os-mem-cat-filter" value={categoryChoiceValue(chosen)} onChange={(event) => setCategory(categoryChoiceFrom(event.target.value))} aria-label="Category">
                <option value="*">All categories ({list?.length ?? 0})</option>
                {filed.named.map((entry) => <option key={entry.name} value={`=${entry.name}`}>{entry.name} ({entry.count})</option>)}
                <option value="">{noCategoryLabel} ({filed.none})</option>
              </select>
              <div className="os-choice" role="radiogroup" aria-label="Kind of memory">
                {[{ id: "all" as const, plural: "All" }, ...memoryKinds].map((option) => (
                  <button key={option.id} type="button" role="radio" aria-checked={kind === option.id} className={kind === option.id ? "on" : ""}
                    onClick={() => setKind(option.id)}>
                    {option.plural} <span className="os-faint">{counts[option.id]}</span>
                  </button>
                ))}
              </div>
            </div>

            {list === null ? (
              <Waiting>Reading memory…</Waiting>
            ) : shown.length === 0 ? (
              <div className="os-empty">
                <strong>{list.length === 0 ? "Nothing remembered yet" : "Nothing matches"}</strong>
                <p>{list.length === 0
                  ? "Tell AETHQORIN something above, or say \"remember that…\" in chat. Preferences and facts you mention are picked up too."
                  : "Try fewer words, another kind, or another category."}</p>
              </div>
            ) : (
              <ul className="os-mem-list">
                {shown.slice(0, drawn).map((memory) => <MemoryItem key={memory.id} memory={memory} categories={categories} now={now} onChanged={changed} />)}
              </ul>
            )}
            {list !== null && shown.length > drawn ? (
              <button type="button" className="os-btn os-btn-ghost os-btn-sm" onClick={() => setPaging({ key: filterKey, count: drawn + memoryPage })}>
                Show {Math.min(memoryPage, shown.length - drawn)} more of {shown.length - drawn}
              </button>
            ) : null}
          </div>
        </section>

        <DocumentsPanel onChange={() => void refresh()} />
        </div>

        <aside className="os-memory-side">
          <MemoryStatus
            entries={stats?.total ?? null}
            pinned={stats?.pinned ?? null}
            documents={documents}
            workspaceBytes={workspace?.bytes ?? null}
            workspaceFiles={workspace?.files ?? null}
          />
          <section className="os-panel" aria-label="Memory categories">
            <header className="os-panel-head"><h3 className="os-panel-title">Categories</h3></header>
            <div className="os-panel-body os-stack">
              <ul className="os-mem-cats">
                {filed.named.map((entry) => {
                  const own = !builtInCategories.has(entry.name.toLowerCase());
                  const on = "name" in chosen && chosen.name.toLowerCase() === entry.name.toLowerCase();
                  return (
                    <li key={entry.name}>
                      <button type="button" className={`os-mem-cat-row${on ? " on" : ""}`} aria-pressed={on}
                        onClick={() => setCategory(on ? everyCategory : { name: entry.name })}>
                        <span>{entry.name}</span><span className="os-faint os-mono os-small">{entry.count}</span>
                      </button>
                      {own ? (
                        <button type="button" className="os-btn os-btn-ghost os-btn-icon os-btn-sm" aria-label={`Remove the category ${entry.name}`}
                          data-tip="Remove - its memories are kept" data-tip-pos="below" onClick={() => void removeCategory(entry.name)}>
                          <Icon name="trash" size={13} />
                        </button>
                      ) : null}
                    </li>
                  );
                })}
              </ul>
              <form className="os-mem-cat-add" onSubmit={(event) => void addCategory(event)}>
                <input className="os-input" value={newCategory} onChange={(event) => setNewCategory(event.target.value)} maxLength={40}
                  placeholder="A project, a place…" aria-label="Name of a new category" />
                <button type="submit" className="os-btn os-btn-sm" disabled={!newCategory.trim()}><Icon name="plus" size={14} />Add</button>
              </form>
              <p className="os-faint os-small">A memory that names one of your categories is listed under it by itself. Choose another on any memory to move it.</p>
            </div>
          </section>
          <section className="os-panel" aria-label="Memory history">
            <header className="os-panel-head"><h3 className="os-panel-title">History</h3></header>
            <div className="os-panel-body">
              {audit.length === 0 ? (
                <p className="os-faint os-small">Every memory saved, pinned, renamed or forgotten is listed here.</p>
              ) : (
                <ol className="os-mem-history">
                  {audit.map((entry) => (
                    <li key={entry.id}>
                      <span className={`os-mem-verb ${entry.action}`}>{auditVerb(entry.action)}</span>
                      <span className="os-mem-history-detail">{auditDetail(entry)}</span>
                      <span className="os-faint os-mono os-small">{whenUsed(entry.createdAt, now)}</span>
                    </li>
                  ))}
                </ol>
              )}
            </div>
          </section>
        </aside>
      </div>
    </ViewFrame>
  );
}
