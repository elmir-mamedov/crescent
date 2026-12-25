/**
 * How crescent looks: the colours it can be drawn in, and the corner's gear,
 * whose menu switches between them and between light and dark. The two are
 * choices of their own, so every colour has an accent for each theme.
 *
 * What is chosen is `data-theme` and `data-color` on <html>, which THEME_SCRIPT
 * (head.ts) sets before the page paints and saves. To add a colour, add it to
 * ACCENTS: the stylesheet, the menu and the widgets (widgets.ts) all read it
 * from there.
 */

interface Accent {
  /**
   * Buttons, whatever is on or current, and links, but for those in a page's
   * text, which stay blue (--link in styles.ts). Read as text, so it clears 4.5:1.
   */
  accent: string;
  /** Behind the row that is open, with the accent as its ink. */
  active: string;
  /** Behind a row selected for a drag, a step stronger. */
  selected: string;
  ring: string;
  ringSoft: string;
}

const ACCENTS = {
  blue: {
    light: { accent: "#2563eb", active: "#e7efff", selected: "#dbeafe", ring: "#93c5fd", ringSoft: "#bfdbfe" },
    dark: { accent: "#4493f8", active: "#1f2d44", selected: "#253a5e", ring: "#388bfd", ringSoft: "#1f6feb" },
  },
  purple: {
    light: { accent: "#9333ea", active: "#f3e8ff", selected: "#e9d5ff", ring: "#d8b4fe", ringSoft: "#e9d5ff" },
    dark: { accent: "#b987f9", active: "#2f2545", selected: "#402f61", ring: "#a371f7", ringSoft: "#8250df" },
  },
  pink: {
    light: { accent: "#cc1279", active: "#ffedf7", selected: "#ffd6ec", ring: "#ff9fd4", ringSoft: "#ffc9e6" },
    dark: { accent: "#ff7ac8", active: "#421a34", selected: "#5c2448", ring: "#ff5cb8", ringSoft: "#d42a8a" },
  },
  red: {
    light: { accent: "#cb2626", active: "#fdeded", selected: "#fbdada", ring: "#f7a5a5", ringSoft: "#fbcaca" },
    dark: { accent: "#f24a4a", active: "#351519", selected: "#4d2025", ring: "#e54040", ringSoft: "#bd3030" },
  },
  orange: {
    light: { accent: "#c2410c", active: "#fff0e2", selected: "#fee0c3", ring: "#fdba74", ringSoft: "#fed7aa" },
    dark: { accent: "#fb923c", active: "#3d2a1e", selected: "#553923", ring: "#f97316", ringSoft: "#c2570c" },
  },
  yellow: {
    light: { accent: "#996300", active: "#fdf4cd", selected: "#fbe9a2", ring: "#facc15", ringSoft: "#fde68a" },
    dark: { accent: "#e9c13b", active: "#373018", selected: "#4c421d", ring: "#d4a514", ringSoft: "#9a7709" },
  },
  green: {
    light: { accent: "#157f3b", active: "#e8f9ee", selected: "#cdf0d8", ring: "#86efac", ringSoft: "#bbf7d0" },
    dark: { accent: "#46c866", active: "#1b3426", selected: "#234832", ring: "#2ea043", ringSoft: "#238636" },
  },
  sky: {
    light: { accent: "#0c72b5", active: "#e6f4ff", selected: "#cce8ff", ring: "#8fd0ff", ringSoft: "#bfe4ff" },
    dark: { accent: "#7cc8ff", active: "#18334b", selected: "#204563", ring: "#4fb0f5", ringSoft: "#2383c9" },
  },
} satisfies Record<string, { light: Accent; dark: Accent }>;

export type ThemeColor = keyof typeof ACCENTS;

export const THEME_COLORS = Object.keys(ACCENTS) as ThemeColor[];

export const DEFAULT_THEME_COLOR: ThemeColor = "blue";

export function accentOf(color: ThemeColor, theme: "light" | "dark"): Accent {
  return ACCENTS[color][theme];
}

function accentTokens(color: ThemeColor, theme: "light" | "dark"): string {
  const a = accentOf(color, theme);
  return `--${theme}-accent:${a.accent}; --${theme}-active:${a.active}; --${theme}-selected:${a.selected}; --${theme}-ring:${a.ring}; --${theme}-ring-soft:${a.ringSoft};`;
}

/**
 * Each colour's accents for both themes, under names of their own, which the
 * stylesheet's light and dark blocks take theirs from. So a block that is
 * always dark (the chat drawer) or always light (print) wears the chosen
 * colour too, with no rule per colour of its own. The attribute goes on a
 * menu's dot as well as on <html>, to show a colour that is not the one on.
 */
export const THEME_COLOR_RULES = THEME_COLORS.map(
  (color) => `${color === DEFAULT_THEME_COLOR ? ":root," : ""}[data-color="${color}"]{
  ${accentTokens(color, "light")}
  ${accentTokens(color, "dark")}
}`
).join("\n");

const ICON = `viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"`;

/**
 * The corner's gear and the menu it opens: light or dark, and the colour.
 * THEME_SCRIPT wears and saves what is picked; SETTINGS_SCRIPT, below, opens
 * and closes the menu.
 */
export function settingsMenu(): string {
  const swatches = THEME_COLORS.map((color) => {
    const name = color[0].toUpperCase() + color.slice(1);
    return `<label class="color-swatch" title="${name}"><input type="radio" name="theme-color" value="${color}" data-theme-color /><span class="color-dot" data-color="${color}"></span><span class="sr-only">${name}</span></label>`;
  }).join("");
  return `<details class="settings-menu" data-settings-menu>
    <summary aria-label="Settings" title="Settings — light or dark theme, and its color"><svg ${ICON} width="18" height="18"><path d="M10.4 4.9L10.7 2.1A10 10 0 0 1 13.3 2.1L13.6 4.9A7.3 7.3 0 0 1 15.9 5.8L18.1 4.1A10 10 0 0 1 19.9 5.9L18.2 8.1A7.3 7.3 0 0 1 19.1 10.4L21.9 10.7A10 10 0 0 1 21.9 13.3L19.1 13.6A7.3 7.3 0 0 1 18.2 15.9L19.9 18.1A10 10 0 0 1 18.1 19.9L15.9 18.2A7.3 7.3 0 0 1 13.6 19.1L13.3 21.9A10 10 0 0 1 10.7 21.9L10.4 19.1A7.3 7.3 0 0 1 8.1 18.2L5.9 19.9A10 10 0 0 1 4.1 18.1L5.8 15.9A7.3 7.3 0 0 1 4.9 13.6L2.1 13.3A10 10 0 0 1 2.1 10.7L4.9 10.4A7.3 7.3 0 0 1 5.8 8.1L4.1 5.9A10 10 0 0 1 5.9 4.1L8.1 5.8A7.3 7.3 0 0 1 10.4 4.9z" /><circle cx="12" cy="12" r="2.8" /></svg></summary>
    <div class="settings-menu-pop">
      <fieldset>
        <legend>Theme</legend>
        <div class="theme-choices">
          <label class="theme-choice"><input type="radio" name="theme" value="light" data-theme-choice /><svg ${ICON} width="15" height="15"><circle cx="12" cy="12" r="4" /><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" /></svg>Light</label>
          <label class="theme-choice"><input type="radio" name="theme" value="dark" data-theme-choice /><svg ${ICON} width="15" height="15"><path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z" /></svg>Dark</label>
        </div>
      </fieldset>
      <fieldset>
        <legend>Color</legend>
        <div class="color-choices">${swatches}</div>
      </fieldset>
    </div>
  </details>`;
}

/**
 * The menu stays open as things are picked, so several can be tried on the
 * page behind it, and closes on a click outside it and on Escape. What is
 * checked is read off the page each time it opens, since the theme may have
 * been switched on another page that Back came from.
 */
export const SETTINGS_SCRIPT = `
(() => {
  const menu = document.querySelector("[data-settings-menu]");
  if (!menu) return;
  const worn = document.documentElement.dataset;
  menu.addEventListener("toggle", () => {
    if (!menu.open) return;
    for (const input of menu.querySelectorAll("[data-theme-choice]")) input.checked = input.value === worn.theme;
    for (const input of menu.querySelectorAll("[data-theme-color]")) input.checked = input.value === worn.color;
  });
  document.addEventListener("click", (event) => {
    if (menu.open && !menu.contains(event.target)) menu.open = false;
  });
  menu.addEventListener("keydown", (event) => {
    if (event.key !== "Escape" || !menu.open) return;
    event.stopPropagation();
    menu.open = false;
    menu.querySelector("summary").focus();
  });
})();
`;
