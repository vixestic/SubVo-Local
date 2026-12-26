/*!
 * SPDX-FileCopyrightText: 2026 Vixestic
 * SPDX-License-Identifier: GPL-3.0-only
 * Additional terms: see LICENSES/SUBVO-ADDITIONAL-TERMS.md in the project root.
 */
export function formatModelBytes(value) {
  const bytes = Math.max(0, Number(value) || 0);
  return bytes >= 1_000_000
    ? (bytes / 1_000_000).toLocaleString("ru-RU", { maximumFractionDigits: 1 }) + " МБ"
    : Math.round(bytes / 1_000) + " КБ";
}

export function shortVoiceModelName(model) {
  const name = String(model?.name ?? "").split("·")[0].trim();
  return name.toLowerCase() === "igm3804" ? "igm3804" : name;
}

export function voiceLanguageLabel(model) {
  const code = String(model?.languageCode ?? "").trim();
  return /^[a-z]{2,3}(?:[-_][a-z0-9]+)*$/i.test(code) ? code.split(/[-_]/)[0].toUpperCase() : "";
}

function formatTransferBytes(value, total) {
  const unit = total >= 1_000_000 ? 1_000_000 : 1_000;
  const amount = (Math.max(0, Number(value) || 0) / unit).toLocaleString("ru-RU", { maximumFractionDigits: 1 });
  return `${amount} / ${formatModelBytes(total)}`;
}

export function userFacingModelError(value) {
  const error = String(value ?? "");
  if (/недостаточно места|quota/i.test(error)) return "Недостаточно места для загрузки модели.";
  if (/контрольн|checksum|целостност|размер модели/i.test(error)) {
    return "Файл модели не прошёл проверку. Загрузите его ещё раз.";
  }
  return "Не удалось загрузить модель. Проверьте соединение и повторите попытку.";
}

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
    return { kind: "processing", detail: "Запускаем действие…", action: "", actionLabel: "", actionDisabled: true };
  }
  if (kind === "downloading") {
    const detail = totalKnown
      ? `${Math.round(Math.max(0, Math.min(total, loaded)) / total * 100)}% · ${formatTransferBytes(loaded, total)}`
      : `Загрузка · ${formatModelBytes(loaded)}`;
    return { kind, detail, action: "", actionLabel: "", actionDisabled: true };
  }
  if (kind === "verifying") {
    const detail = totalKnown
      ? `Проверка · ${formatModelBytes(Math.min(loaded, total))} / ${formatModelBytes(total)}`
      : "Проверяем полученные данные…";
    return { kind, detail, action: "", actionLabel: "", actionDisabled: true };
  }
  if (kind === "ready") {
    if (selected || inUse) {
      return {
        kind,
        detail: `${size} · выберите другой голос перед удалением`,
        action: "delete",
        actionLabel: "Удалить",
        actionDisabled: true
      };
    }
    return { kind, detail: size, action: "delete", actionLabel: "Удалить", actionDisabled: false };
  }
  if (kind === "error") {
    return {
      kind,
      detail: "Ошибка загрузки",
      action: "download",
      actionLabel: "Повторить",
      actionDisabled: false
    };
  }
  if (kind === "checking") {
    return { kind, detail: "Проверяем модель…", action: "", actionLabel: "", actionDisabled: true };
  }
  return {
    kind: "not_loaded",
    detail: size,
    action: "download",
    actionLabel: "Загрузить",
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
