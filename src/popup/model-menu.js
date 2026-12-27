/*!
 * SPDX-FileCopyrightText: 2026 Vixestic
 * SPDX-License-Identifier: GPL-3.0-only
 * Additional terms: see LICENSES/SUBVO-ADDITIONAL-TERMS.md in the project root.
 */
import { t, message, displayMessage, formatNumber, countLabel, getLocale, messageKey, voiceDisplayName } from "../shared/i18n.js";
export function formatModelBytes(value) {
  const bytes = Math.max(0, Number(value) || 0);
  return bytes >= 1_000_000
    ? (bytes / 1_000_000).toLocaleString(getLocale(), { maximumFractionDigits: 1 }) + t("m010")
    : Math.round(bytes / 1_000) + t("m011");
}

export function shortVoiceModelName(model) {
  const name = String(model?.name ?? "").split("·")[0].trim();
  return name.toLowerCase() === "igm3804" ? "igm3804" : name;
}

export function voiceLanguageLabel(model) {
  const code = String(model?.languageCode ?? "").trim();
  return /^[a-z]{2,3}(?:[-_][a-z0-9]+)*$/i.test(code) ? code.split(/[-_]/)[0].toUpperCase() : "";
}

export function groupVoiceModelsByLanguage(models = []) {
  const groups = new Map();
  for (const model of models) {
    const language = voiceLanguageLabel(model) || "other";
    if (!groups.has(language)) groups.set(language, []);
    groups.get(language).push(model);
  }
  return [...groups].map(([language, voices]) => ({ language, voices }));
}

function formatTransferBytes(value, total) {
  const unit = total >= 1_000_000 ? 1_000_000 : 1_000;
  const amount = (Math.max(0, Number(value) || 0) / unit).toLocaleString(getLocale(), { maximumFractionDigits: 1 });
  return `${amount} / ${formatModelBytes(total)}`;
}

export function modelErrorMessage(value) {
  const key = messageKey(value);
  if (["m247", "m112"].includes(key)) return message("m112");
  if (["m251", "m260", "m261", "m262", "m263", "m299", "m300", "m302"].includes(key)) return message("m113");
  return key ? value : message("error.unexpected");
}
export function userFacingModelError(value) { return displayMessage(modelErrorMessage(value)); }

export function describeVoiceModelRow(model, state, {
  selected = false,
  inUse = false,
  operationPending = false
} = {}) {
  const kind = String(state?.status ?? "checking");
  const loaded = Math.max(0, Number(state?.loaded) || 0);
  const total = Number(state?.total);
  const totalKnown = Number.isFinite(total) && total > 0;
  const size = formatModelBytes(model?.sizeBytes);

  if (operationPending && kind !== "downloading" && kind !== "verifying") {
    return { kind: "processing", detail: t("m115"), action: "", actionLabel: "", actionDisabled: true };
  }
  if (kind === "downloading") {
    const detail = totalKnown
      ? `${Math.round(Math.max(0, Math.min(total, loaded)) / total * 100)}% · ${formatTransferBytes(loaded, total)}`
      : t("m116", {p0: formatModelBytes(loaded)});
    return { kind, detail, action: "", actionLabel: "", actionDisabled: true };
  }
  if (kind === "verifying") {
    const detail = totalKnown
      ? t("m117", {p0: formatModelBytes(Math.min(loaded, total)), p1: formatModelBytes(total)})
      : t("m118");
    return { kind, detail, action: "", actionLabel: "", actionDisabled: true };
  }
  if (kind === "ready") {
    if (selected || inUse) {
      return {
        kind,
        detail: t("m119", {p0: size}),
        action: "delete",
        actionLabel: t("m120"),
        actionDisabled: true
      };
    }
    return { kind, detail: size, action: "delete", actionLabel: t("m120"), actionDisabled: false };
  }
  if (kind === "error") {
    return {
      kind,
      detail: t("m018"),
      action: "download",
      actionLabel: t("m123"),
      actionDisabled: false
    };
  }
  if (kind === "checking") {
    return { kind, detail: t("m124"), action: "", actionLabel: "", actionDisabled: true };
  }
  return {
    kind: "not_loaded",
    detail: size,
    action: "download",
    actionLabel: t("m067"),
    actionDisabled: false
  };
}

export function truncateSubtitleFilename(value, maxLength = 34) {
  const name = String(value ?? "").trim();
  if (name.length <= maxLength) return name;
  const extension = name.match(/\.(srt|vtt)$/i)?.[0] ?? "";
  if (extension && maxLength > extension.length + 1) {
    return name.slice(0, maxLength - extension.length - 1) + "…" + extension;
  }
  return name.slice(0, Math.max(1, maxLength - 1)) + "…";
}
