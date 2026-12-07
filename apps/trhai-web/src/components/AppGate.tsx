"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { BootScreen, type BootResult } from "./BootScreen";
import { SignInScreen } from "./SignInScreen";
import { apiBaseUrl } from "../lib/api";
import {
  browserStores, chooseGuest, clearGuest, clearStoredAuth, isGuestThisSession, readStoredAuth, renewStoredAuth, signOutRequest,
  writeStoredAuth, type SignedInAccount, type StoredAuth
} from "../lib/auth";
import { forgetMediaPass } from "../lib/mediaPass";
import { trackWindowFront } from "../lib/frameRate";
import "./gate.css";

// What stands between opening the app and the dashboard: the loading screen,
// then - unless a saved session is still good, or "continue without an
// account" was already chosen this session - the sign-in screen.
//
// The dashboard is not mounted until the gate opens. Every request it makes
// carries the account's token from the first one, rather than some going out
// anonymous while sign-in was still on screen.

type Stage = "boot" | "signin" | "app";

export type AccountControls = {
  /** The signed-in account, or null when using the app without one. */
  account: SignedInAccount | null;
  signOut: () => Promise<void>;
  /** Back to the sign-in screen, from a session without an account. */
  openSignIn: () => void;
};

const AccountContext = createContext<AccountControls>({
  account: null,
  signOut: async () => {},
  openSignIn: () => {}
});

export function useAccount(): AccountControls {
  return useContext(AccountContext);
}

export function AppGate({ children }: { children: ReactNode }) {
  const [stage, setStage] = useState<Stage>("boot");
  // Behind another program the page's endless decoration pauses (frameRate.ts): every screen, from the start.
  useEffect(() => trackWindowFront(), []);
  const [account, setAccount] = useState<SignedInAccount | null>(null);
  // Bumped on every arrival at the dashboard, so it mounts fresh for whoever
  // is now signed in rather than carrying the last account's state.
  const [visit, setVisit] = useState(0);
  // A copy that answers only a signed-in account (TRHAI_AUTHORITY): no going on without one.
  const [signInRequired, setSignInRequired] = useState(false);

  const enter = useCallback((next: SignedInAccount | null) => {
    setAccount(next);
    setVisit((count) => count + 1);
    setStage("app");
  }, []);

  const booted = useCallback((result: BootResult) => {
    const { local, session } = browserStores();
    setSignInRequired(result.signInRequired === true);
    if (result.sessionExpired) clearStoredAuth(local, session);
    if (result.account && result.sessionExpiresAt) renewStoredAuth(local, session, result.sessionExpiresAt);
    if (result.account) {
      enter(result.account);
      return;
    }
    // An earlier "continue without an account" does not stand on a copy that
    // answers only an account: every request after it would be refused.
    if (isGuestThisSession(session) && !result.signInRequired) {
      enter(null);
      return;
    }
    setStage("signin");
  }, [enter]);

  const signedIn = useCallback((auth: StoredAuth) => {
    const { local, session } = browserStores();
    writeStoredAuth(local, session, auth);
    // A pass belongs to the account it was given to.
    forgetMediaPass();
    enter(auth.account);
  }, [enter]);

  const guest = useCallback(() => {
    chooseGuest(browserStores().session);
    enter(null);
  }, [enter]);

  const signOut = useCallback(async () => {
    const { local, session } = browserStores();
    const current = readStoredAuth(local, session);
    clearStoredAuth(local, session);
    forgetMediaPass();
    clearGuest(session);
    setAccount(null);
    setStage("signin");
    if (current) await signOutRequest(apiBaseUrl, current.token);
  }, []);

  const openSignIn = useCallback(() => {
    clearGuest(browserStores().session);
    setStage("signin");
  }, []);

  const controls = useMemo(() => ({ account, signOut, openSignIn }), [account, signOut, openSignIn]);

  return (
    <AccountContext.Provider value={controls}>
      {stage === "app" ? <div key={visit} className="gate-app">{children}</div> : null}
      {stage === "boot" ? <BootScreen onReady={booted} /> : null}
      {stage === "signin" ? <SignInScreen onSignedIn={signedIn} onGuest={guest} allowGuest={!signInRequired} /> : null}
    </AccountContext.Provider>
  );
}
