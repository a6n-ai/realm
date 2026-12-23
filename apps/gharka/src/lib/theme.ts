// Dark unless the user picked light or system.
export type ThemePref = "dark" | "light" | "system";

export const THEME_KEY = "gharka-theme";

export const isThemePref = (v: string | null): v is ThemePref => v === "dark" || v === "light" || v === "system";

export const resolveTheme = (pref: ThemePref, prefersDark: boolean): "dark" | "light" =>
  pref === "system" ? (prefersDark ? "dark" : "light") : pref;

export const THEME_ORDER: readonly ThemePref[] = ["system", "light", "dark"];

// Arrow-key move inside the segmented control; wraps at both ends.
export const stepTheme = (pref: ThemePref, dir: 1 | -1): ThemePref =>
  THEME_ORDER[(THEME_ORDER.indexOf(pref) + dir + THEME_ORDER.length) % THEME_ORDER.length]!;

// Runs before paint so a dark page never flashes light. Storage errors (private mode) fall back to dark.
export const themeBootScript = `(function(){try{var p=localStorage.getItem(${JSON.stringify(THEME_KEY)});var d=p==="light"?false:p==="system"?matchMedia("(prefers-color-scheme: dark)").matches:true;document.documentElement.classList.toggle("dark",d)}catch(e){document.documentElement.classList.add("dark")}})()`;

// The customer app has its own choice: its design is light, so nothing changes until the customer picks.
export const APP_THEME_KEY = "gharka-app-theme";

export function applyAppTheme(pref: ThemePref) {
  document.documentElement.classList.toggle("app-dark", resolveTheme(pref, matchMedia("(prefers-color-scheme: dark)").matches) === "dark");
}

export const appThemeBootScript = `(function(){try{var p=localStorage.getItem(${JSON.stringify(APP_THEME_KEY)});if(p==="dark"||(p==="system"&&matchMedia("(prefers-color-scheme: dark)").matches))document.documentElement.classList.add("app-dark")}catch(e){}})()`;
