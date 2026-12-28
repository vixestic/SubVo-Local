/*!
 * SPDX-FileCopyrightText: 2026 Vixestic
 * SPDX-License-Identifier: GPL-3.0-only
 * Additional terms: see LICENSES/SUBVO-ADDITIONAL-TERMS.md in the project root.
 */
import ru from "./locales/ru.js";
import uk from "./locales/uk.js";
import en from "./locales/en.js";
import { readMessage } from "./ui-message.js";
export { message, messageKey } from "./ui-message.js";
export const catalogs = Object.freeze({ ru, uk, en });
export const UI_LANGUAGE_KEY = "uiLanguage";
export const UI_LANGUAGES = Object.freeze({ ru: "Русский", uk: "Українська", en: "English" });
let locale = "ru";
export function validLocale(value) { return typeof value === "string" && Object.hasOwn(catalogs, value) ? value : null; }
export function initialLocale(browserLanguage) {
  return validLocale(String(browserLanguage ?? "").trim().toLowerCase().split(/[-_]/)[0]) ?? "en";
}
export function getLocale() { return locale; }
export function setLocale(value) { locale = validLocale(value) ?? "ru"; return locale; }
export function t(key, params = {}, language = locale) {
  params = params && typeof params === "object" ? params : {};
  let template = catalogs[validLocale(language) ?? "ru"]?.[key];
  if (typeof template !== "string" || !template.trim()) template = ru[key];
  if (typeof template !== "string") return ru["error.unexpected"];
  return template.replace(/\{(\w+)\}/g, (_, name) => {
    const value = Object.hasOwn(params, name) ? params[name] : "";
    // Parameters may be filenames or other user text; never interpret them as message keys.
    return typeof value === "number" ? new Intl.NumberFormat(validLocale(language) ?? "ru").format(value) : String(value);
  });
}
export function displayMessage(value, { allowPlain = false } = {}) {
  const descriptor = readMessage(value);
  return descriptor ? t(descriptor.key, descriptor.params) : allowPlain ? String(value ?? "") : t("error.unexpected");
}
export function formatNumber(value, options = {}) { return new Intl.NumberFormat(locale, options).format(value); }
export function countLabel(kind, value) {
  const count = Math.max(0, Math.trunc(Number(value) || 0));
  const form = new Intl.PluralRules(locale).select(count);
  return t(`${kind}.${form}`, { count: formatNumber(count) });
}
export function privacyDocument(language = locale) {
  const selected = validLocale(language) ?? "ru";
  return selected === "ru" ? "PRIVACY.md" : `PRIVACY.${selected}.md`;
}
export async function loadUiLanguage(storage, browserLanguage) {
  const fallback = initialLocale(browserLanguage);
  setLocale(fallback);
  const saved = (await storage.get(UI_LANGUAGE_KEY))?.[UI_LANGUAGE_KEY];
  if (validLocale(saved)) return setLocale(saved);
  await storage.set({ [UI_LANGUAGE_KEY]: fallback });
  return fallback;
}
export function localizeDom(root) {
  for (const node of root.querySelectorAll("[data-i18n]")) node.textContent = t(node.dataset.i18n);
  for (const attribute of ["title", "aria-label", "placeholder"]) {
    for (const node of root.querySelectorAll(`[data-i18n-${attribute}]`)) {
      node.setAttribute(attribute, t(node.getAttribute(`data-i18n-${attribute}`)));
    }
  }
  if (root.documentElement) { root.documentElement.lang = locale; root.documentElement.dir = "ltr"; }
}
export function voiceDisplayName(model) {
  const names = { "ru_RU-igm3804-medium": ["Igm3804", "male"], "ru_RU-april420-medium": ["April420", "female"], "ru_RU-nara426-medium": ["Nara426", "male"] };
  const known = names[model?.id];
  return known ? `${known[0]} · ${t(`gender.${known[1]}`)}` : model?.name ?? "";
}
