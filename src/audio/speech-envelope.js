/*!
 * SPDX-FileCopyrightText: 2026 Vixestic
 * SPDX-License-Identifier: GPL-3.0-only
 * Additional terms: see LICENSES/SUBVO-ADDITIONAL-TERMS.md in the project root.
 */
export const SPEECH_FADE_IN_SECONDS = 0.012;
export const SPEECH_FADE_OUT_SECONDS = 0.035;

export function scheduleSpeechEnvelope(audioContext, gainNode, durationSeconds) {
  const duration = Number(durationSeconds);
  const param = gainNode?.gain;
  if (!param || !Number.isFinite(duration) || duration <= 0) return false;
  const now = Number(audioContext?.currentTime);
  if (!Number.isFinite(now)) return false;

  const fadeIn = Math.min(SPEECH_FADE_IN_SECONDS, duration * 0.18);
  const fadeOut = Math.min(SPEECH_FADE_OUT_SECONDS, duration * 0.2);
  const fadeOutStart = Math.max(fadeIn, duration - fadeOut);
  param.cancelScheduledValues(now);
  param.setValueAtTime(0, now);
  param.linearRampToValueAtTime(1, now + fadeIn);
  param.setValueAtTime(1, now + fadeOutStart);
  param.linearRampToValueAtTime(0, now + duration);
  return true;
}
