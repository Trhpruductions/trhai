"use client";

// Every page's "not here yet": it says what is being read, and says instead that nothing is being read
// when the service has gone - a page never sits on "Reading…" for an answer that cannot come.

import { useEffect, useRef, type ReactNode } from "react";
import { useSystem } from "../state/system";

export const NOT_ANSWERING = "Not read: AETHQORIN's local service is not answering.";

export function Waiting({ children, className }: { children: ReactNode; className?: string }) {
  const { online } = useSystem();
  return <p className={`os-faint${className ? ` ${className}` : ""}`}>{online === false ? NOT_ANSWERING : children}</p>;
}

/** Reads again once the service is back. The page stays as it is, so nothing typed into it is lost. */
export function useWhenBack(read: () => unknown) {
  const { online } = useSystem();
  const away = useRef(false);
  useEffect(() => {
    if (online === false) away.current = true;
    else if (online && away.current) {
      away.current = false;
      read();
    }
  }, [online, read]);
}
