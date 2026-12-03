// The accent, as a real (if small) working theme system — master spec §4 and
// §15 both name this as core-shell scope. Kept to a fixed set rather than a
// free colour picker: an arbitrary hex cannot be checked for contrast against
// this HUD's near-black surfaces, and a theme system that lets someone pick
// unreadable text is a worse one than a short, considered list.

export type Accent = "cyan" | "violet" | "emerald" | "amber";

export const accents: Accent[] = ["cyan", "violet", "emerald", "amber"];
export const defaultAccent: Accent = "cyan";

const storageKey = "trhai.accent.v1";

export function isAccent(value: unknown): value is Accent {
  return typeof value === "string" && (accents as string[]).includes(value);
}

export function readStoredAccent(storage: Pick<Storage, "getItem"> | undefined): Accent {
  if (!storage) return defaultAccent;
  try {
    const value = storage.getItem(storageKey);
    return isAccent(value) ? value : defaultAccent;
  } catch {
    return defaultAccent;
  }
}

export function writeStoredAccent(storage: Pick<Storage, "setItem"> | undefined, accent: Accent): void {
  try {
    storage?.setItem(storageKey, accent);
  } catch {
    // A theme choice not persisting is not worth failing over.
  }
}

// The room behind the shell (os/shell/Backdrop): the key art with its living
// layer, the art standing still, or a plain dark field - for a slower machine,
// or for anyone who would rather nothing moved behind their work.

export type BackdropMode = "living" | "still" | "plain";

export const backdropModes: BackdropMode[] = ["living", "still", "plain"];
export const defaultBackdrop: BackdropMode = "living";

const backdropKey = "trhai.backdrop.v1";

export function isBackdropMode(value: unknown): value is BackdropMode {
  return typeof value === "string" && (backdropModes as string[]).includes(value);
}

export function readStoredBackdrop(storage: Pick<Storage, "getItem"> | undefined): BackdropMode {
  if (!storage) return defaultBackdrop;
  try {
    const value = storage.getItem(backdropKey);
    return isBackdropMode(value) ? value : defaultBackdrop;
  } catch {
    return defaultBackdrop;
  }
}

export function writeStoredBackdrop(storage: Pick<Storage, "setItem"> | undefined, mode: BackdropMode): void {
  try {
    storage?.setItem(backdropKey, mode);
  } catch {
    // Applied for now even if it cannot be remembered.
  }
}

// Light or dark (Settings > Appearance). Dark is the system as it was drawn and stays the default; light is the
// same shell on a pale field for a bright room or for anyone who reads dark-on-light more easily; "system" follows
// Windows' own light or dark setting, and keeps following it while the app is open.

export type ThemeChoice = "dark" | "light" | "system";
export type Theme = "dark" | "light";

export const themeChoices: ThemeChoice[] = ["dark", "light", "system"];
export const defaultTheme: ThemeChoice = "dark";

const themeKey = "trhai.theme.v1";

export function isThemeChoice(value: unknown): value is ThemeChoice {
  return typeof value === "string" && (themeChoices as string[]).includes(value);
}

export function readStoredTheme(storage: Pick<Storage, "getItem"> | undefined): ThemeChoice {
  if (!storage) return defaultTheme;
  try {
    const value = storage.getItem(themeKey);
    return isThemeChoice(value) ? value : defaultTheme;
  } catch {
    return defaultTheme;
  }
}

export function writeStoredTheme(storage: Pick<Storage, "setItem"> | undefined, choice: ThemeChoice): void {
  try {
    storage?.setItem(themeKey, choice);
  } catch {
    // Applied for now even if it cannot be remembered.
  }
}

/** The theme a choice comes to, given whether Windows (through the browser) prefers light. */
export function resolveTheme(choice: ThemeChoice, prefersLight: boolean): Theme {
  if (choice === "system") return prefersLight ? "light" : "dark";
  return choice;
}

type ThemeWindow = { matchMedia?: (query: string) => MediaQueryList };
let followingSystem: { list: MediaQueryList; listener: () => void } | null = null;

/**
 * Puts a choice on the page: data-theme on <html>, and - for "system" - a watch on the browser's light/dark
 * preference, so turning Windows to light mode turns the app with it. Choosing again drops the old watch.
 * Returns the theme now showing.
 */
export function applyTheme(choice: ThemeChoice, root: HTMLElement = document.documentElement, view: ThemeWindow = window): Theme {
  if (followingSystem) {
    followingSystem.list.removeEventListener("change", followingSystem.listener);
    followingSystem = null;
  }
  const list = view.matchMedia?.("(prefers-color-scheme: light)");
  const set = () => {
    const theme = resolveTheme(choice, Boolean(list?.matches));
    root.setAttribute("data-theme", theme);
    return theme;
  };
  if (choice === "system" && list) {
    const listener = () => { set(); };
    list.addEventListener("change", listener);
    followingSystem = { list, listener };
  }
  return set();
}

/**
 * The inline script that applies the stored accent, background and theme before
 * first paint.
 *
 * Reading localStorage and setting three attributes, nothing else — this exists
 * only to avoid a flash of the defaults while React hydrates (the key art
 * appearing for a moment behind a plain background, say), the same reason a
 * colour-scheme script runs this early in most dark-mode sites. Each value is
 * checked against its fixed list before it is set.
 */
export function themeBootScript(): string {
  return `(function(){try{var a=localStorage.getItem(${JSON.stringify(storageKey)});var valid=${JSON.stringify(accents)};if(valid.indexOf(a)!==-1){document.documentElement.setAttribute("data-accent",a);}`
    + `var b=localStorage.getItem(${JSON.stringify(backdropKey)});var modes=${JSON.stringify(backdropModes)};if(modes.indexOf(b)!==-1){document.documentElement.setAttribute("data-backdrop",b);}`
    + `var t=localStorage.getItem(${JSON.stringify(themeKey)});var light=t==="light"||(t==="system"&&window.matchMedia&&window.matchMedia("(prefers-color-scheme: light)").matches);`
    + `document.documentElement.setAttribute("data-theme",light?"light":"dark");}catch(e){}})();`;
}
