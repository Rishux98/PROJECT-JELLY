// Light and dark themes. The choice is kept in localStorage; with none saved, the system setting
// decides. Shared by the root layout (a server component) and the theme toggle, so no "use client".

export type Theme = "light" | "dark";
export const THEME_KEY = "jellyflow:theme";
export const DARK_QUERY = "(prefers-color-scheme: dark)";

// Runs in <head> while the page is parsed, before the first paint, so a dark page never flashes light.
export const THEME_SCRIPT = `(function(){try{var t=localStorage.getItem("${THEME_KEY}");if(t!=="light"&&t!=="dark")t=matchMedia("${DARK_QUERY}").matches?"dark":"light";document.documentElement.setAttribute("data-theme",t)}catch(e){}})()`;
