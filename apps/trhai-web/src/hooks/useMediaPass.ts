"use client";

import { useEffect, useState } from "react";
import { mediaPass } from "../lib/mediaPass";

/**
 * The pass for picture, video and sound addresses (lib/mediaPass.ts), or null until it arrives and
 * where none is needed. A screen showing media builds its addresses with withMediaPass(url, pass).
 */
export function useMediaPass(): string | null {
  const [pass, setPass] = useState<string | null>(null);
  useEffect(() => {
    let cancelled = false;
    void mediaPass().then((ticket) => { if (!cancelled) setPass(ticket); });
    return () => { cancelled = true; };
  }, []);
  return pass;
}
