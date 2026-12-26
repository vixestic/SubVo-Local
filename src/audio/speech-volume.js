/*!
 * SPDX-FileCopyrightText: 2026 Vixestic
 * SPDX-License-Identifier: GPL-3.0-only
 * Additional terms: see LICENSES/SUBVO-ADDITIONAL-TERMS.md in the project root.
 */
export const SPEECH_VOLUME_RAMP_SECONDS = 0.045;

export function scheduleSpeechVolume(gainNode, audioContext, value) {
  const requested = Number(value);
  const percent = Number.isFinite(requested)
    ? Math.max(0, Math.min(100, Math.round(requested)))
    : 100;
  const parameter = gainNode?.gain;
  const now = Number(audioContext?.currentTime);
  if (!parameter || !Number.isFinite(now)) return percent;

  if (typeof parameter.cancelAndHoldAtTime === "function") {
    parameter.cancelAndHoldAtTime(now);
  } else {
    const current = Number(parameter.value);
    parameter.cancelScheduledValues?.(now);
    parameter.setValueAtTime?.(Number.isFinite(current) ? current : 1, now);
  }
  parameter.linearRampToValueAtTime?.(percent / 100, now + SPEECH_VOLUME_RAMP_SECONDS);
  return percent;
}
