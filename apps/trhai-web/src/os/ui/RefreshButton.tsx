"use client";

// A "Refresh" that shows it was pressed. The service is on this PC and answers at once, so with nothing new
// to show, the press looked like it did nothing.

import { useState } from "react";
import { Icon } from "./Icon";

const shownAtLeast = 500;

export function RefreshButton({ load, className = "os-btn os-btn-sm", size = 14 }: { load: () => unknown; className?: string; size?: number }) {
  const [busy, setBusy] = useState(false);
  const press = () => {
    setBusy(true);
    void Promise.allSettled([Promise.resolve(load()), new Promise((resolve) => window.setTimeout(resolve, shownAtLeast))])
      .then(() => setBusy(false));
  };
  return (
    <button type="button" className={className} disabled={busy} onClick={press}>
      <Icon name="refresh" size={size} />{busy ? "Refreshing…" : "Refresh"}
    </button>
  );
}
