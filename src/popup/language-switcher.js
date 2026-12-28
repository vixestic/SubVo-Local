/*!
 * SPDX-FileCopyrightText: 2026 Vixestic
 * SPDX-License-Identifier: GPL-3.0-only
 * Additional terms: see LICENSES/SUBVO-ADDITIONAL-TERMS.md in the project root.
 */
import { getLocale, setLocale, initialLocale, loadUiLanguage, UI_LANGUAGES, UI_LANGUAGE_KEY, validLocale, t, message } from "../shared/i18n.js";
export function installLanguageSwitcher({ document, chrome, navigator = globalThis.navigator, onChange, onError }) {
  const button = document.getElementById("ui-language-toggle");
  const menu = document.getElementById("ui-language-menu");
  const consent = document.getElementById("consent-language");
  button.disabled = true;
  consent.disabled = true;
  const items = [];
  function close(restore = false) {
    menu.hidden = true;
    button.setAttribute("aria-expanded", "false");
    if (restore) button.focus();
  }
  function render() {
    onChange();
    button.textContent = getLocale().toUpperCase();
    button.title = t("language.choose");
    button.setAttribute("aria-label", `${t("language.choose")}: ${UI_LANGUAGES[getLocale()]}`);
    menu.setAttribute("aria-label", t("language.choose"));
    consent.value = getLocale();
    for (const item of items) item.setAttribute("aria-checked", String(item.dataset.locale === getLocale()));
  }
  async function choose(language) {
    if (!validLocale(language)) return;
    setLocale(language);
    render();
    try { await chrome.storage.local.set({ [UI_LANGUAGE_KEY]: language }); }
    catch { onError(message("language.saveError")); }
  }
  for (const [locale, name] of Object.entries(UI_LANGUAGES)) {
    const item = document.createElement("button");
    item.type = "button";
    item.dataset.locale = locale;
    item.setAttribute("role", "menuitemradio");
    item.textContent = name;
    item.addEventListener("click", () => { close(true); void choose(locale); });
    item.addEventListener("keydown", event => {
      const index = items.indexOf(item);
      const next = event.key === "ArrowDown" ? (index + 1) % items.length
        : event.key === "ArrowUp" ? (index + items.length - 1) % items.length
        : event.key === "Home" ? 0 : event.key === "End" ? items.length - 1 : -1;
      if (next >= 0) { event.preventDefault(); items[next].focus(); }
      if (event.key === "Escape") { event.preventDefault(); close(true); }
      if (event.key === "Tab") close();
    });
    menu.append(item);
    items.push(item);
    const option = document.createElement("option");
    option.value = locale; option.textContent = name; consent.append(option);
  }
  function open() {
    menu.hidden = false;
    button.setAttribute("aria-expanded", "true");
    items.find(item => item.dataset.locale === getLocale()).focus();
  }
  button.addEventListener("click", () => menu.hidden ? open() : close(true));
  button.addEventListener("keydown", event => {
    if (["ArrowDown", "ArrowUp"].includes(event.key)) { event.preventDefault(); open(); }
    if (event.key === "Escape") close(true);
  });
  document.addEventListener("pointerdown", event => {
    if (!menu.contains(event.target) && event.target !== button) close();
  });
  consent.addEventListener("change", () => void choose(consent.value));
  chrome.storage.onChanged.addListener((changes, area) => {
    const language = changes[UI_LANGUAGE_KEY]?.newValue;
    if (area === "local" && validLocale(language) && language !== getLocale()) {
      setLocale(language); render();
    }
  });
  let browserLanguage = "";
  try {
    const uiLanguage = chrome.i18n?.getUILanguage?.();
    if (typeof uiLanguage === "string" && uiLanguage.trim()) browserLanguage = uiLanguage;
  } catch {}
  if (!browserLanguage && typeof navigator?.language === "string") browserLanguage = navigator.language;
  setLocale(initialLocale(browserLanguage));
  render();
  return loadUiLanguage(chrome.storage.local, browserLanguage)
    .then(render).catch(() => { render(); onError(message("language.saveError")); return getLocale(); })
    .finally(() => { button.disabled = false; consent.disabled = false; });
}
