/*!
 * SPDX-FileCopyrightText: 2026 Vixestic
 * SPDX-License-Identifier: GPL-3.0-only
 * Additional terms: see LICENSES/SUBVO-ADDITIONAL-TERMS.md in the project root.
 */
export const TELEGRAM_URL = "https://t.me/SubVoHub";
export const ACCENT_THEMES = Object.freeze({
  purple: ["Фиолетовый", "#6546f5", "#c4b8ff"],
  orange: ["Оранжевый", "#a33c00", "#ffc18a"],
  gray: ["Серый", "#626d84", "#d0d6e2"],
  green: ["Зелёный", "#087436", "#8de6ab"],
  red: ["Красный", "#b52c42", "#ffb0bd"],
  blue: ["Синий", "#245cc6", "#a9c7ff"],
  yellow: ["Жёлтый", "#755900", "#f3d96e"],
  turquoise: ["Бирюзовый", "#006b75", "#80e4eb"],
  pink: ["Розовый", "#aa286f", "#ffafd8"]
});

// Very dark companion surfaces. Purple retains the previous interface values;
// the other schemes tint surfaces gently while keeping foreground contrast.
export const ACCENT_SURFACES = Object.freeze({
  purple: { background: "#0e111b", card: "#191e2a", cardTop: "#1b202d", cardBottom: "#161b26", border: "#343b4d", borderStrong: "#5a6077", field: "#191e2a", hover: "#30334c", menu: "#191e2a", badge: "#343152", track: "#4b5166" },
  orange: { background: "#120e0c", card: "#211813", cardTop: "#251a14", cardBottom: "#1c1511", border: "#44352b", borderStrong: "#69503d", field: "#1c140f", hover: "#36251a", menu: "#211813", badge: "#3a2518", track: "#554234" },
  gray: { background: "#0e1014", card: "#191d24", cardTop: "#1b2028", cardBottom: "#161a20", border: "#343b46", borderStrong: "#596274", field: "#15191f", hover: "#30353e", menu: "#191d24", badge: "#30353e", track: "#4b5361" },
  green: { background: "#0c110f", card: "#161e19", cardTop: "#18221c", cardBottom: "#141b17", border: "#304238", borderStrong: "#4c6b57", field: "#121a15", hover: "#24362a", menu: "#161e19", badge: "#20362a", track: "#41574a" },
  red: { background: "#120d10", card: "#21171a", cardTop: "#26191e", cardBottom: "#1b1417", border: "#463238", borderStrong: "#6a4a52", field: "#1c1317", hover: "#39242a", menu: "#21171a", badge: "#3b232a", track: "#594047" },
  blue: { background: "#0c1016", card: "#161d27", cardTop: "#18212d", cardBottom: "#141a23", border: "#303e52", borderStrong: "#4c607b", field: "#121923", hover: "#233248", menu: "#161d27", badge: "#213049", track: "#40516a" },
  yellow: { background: "#121009", card: "#211d12", cardTop: "#262113", cardBottom: "#1b190f", border: "#443b24", borderStrong: "#685a34", field: "#1c190f", hover: "#3a311b", menu: "#211d12", badge: "#3d3219", track: "#574b2d" },
  turquoise: { background: "#0b1214", card: "#151e20", cardTop: "#172225", cardBottom: "#131a1c", border: "#2d4144", borderStrong: "#46666a", field: "#11191b", hover: "#21373a", menu: "#151e20", badge: "#20383b", track: "#3d5659" },
  pink: { background: "#120d12", card: "#21171f", cardTop: "#261923", cardBottom: "#1c141a", border: "#44313e", borderStrong: "#69495e", field: "#1c131a", hover: "#392435", menu: "#21171f", badge: "#3b2335", track: "#584052" }
});

export function applyAccent(style, name) {
  const themeName = ACCENT_THEMES[name] ? name : "purple";
  const [, accent, bright] = ACCENT_THEMES[themeName];
  style.setProperty("--accent", accent);
  style.setProperty("--accent-bright", bright);
  for (const [surface, color] of Object.entries(ACCENT_SURFACES[themeName])) {
    const variable = surface.replace(/[A-Z]/gu, (letter) => `-${letter.toLowerCase()}`);
    style.setProperty(`--${variable}`, color);
  }
}
