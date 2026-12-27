/*!
 * SPDX-FileCopyrightText: 2026 Vixestic
 * SPDX-License-Identifier: GPL-3.0-only
 * Additional terms: see LICENSES/SUBVO-ADDITIONAL-TERMS.md in the project root.
 */
import { getLocale } from "./i18n.js";
// YouTube uses BCP 47 tags. Keep the full tag in state and shorten only for display.
function languageTag(value) {
  if (typeof value !== "string" || !value || value.length > 35) return "";
  try {
    const locale = new Intl.Locale(value);
    return locale.language && locale.language !== "und" ? locale.toString() : "";
  } catch {
    return "";
  }
}

export function normalizeTrackLanguages(source, target = "") {
  const from = languageTag(source);
  const to = languageTag(target);
  // An unrecognized translation target must not be shown as an original track.
  if (!from || (target && !to)) return null;
  return { source: from, target: to };
}

export function subtitleLanguageBadge(page) {
  if (page?.source !== "youtube" || page.trackFound !== true || page.trackPending === true) return null;
  const languages = normalizeTrackLanguages(page.trackLanguages?.source, page.trackLanguages?.target ?? "");
  if (!languages) return null;
  const from = new Intl.Locale(languages.source);
  const to = languages.target ? new Intl.Locale(languages.target) : null;
  // Retain script distinctions when a translation uses the same language.
  const showScript = to && from.language === to.language && from.script !== to.script;
  const short = locale => (showScript && locale.script ? `${locale.language}-${locale.script}` : locale.language).toUpperCase();
  const names = new Intl.DisplayNames([getLocale()], { type: "language" });
  const name = locale => {
    const value = names.of(locale.baseName) || locale.baseName;
    return value.charAt(0).toLocaleUpperCase(getLocale()) + value.slice(1);
  };
  return {
    text: to ? `${short(from)} > ${short(to)}` : short(from),
    title: to ? `${name(from)} → ${name(to)}` : name(from)
  };
}
