/*!
 * SPDX-FileCopyrightText: 2026 Vixestic
 * SPDX-License-Identifier: GPL-3.0-only
 * Additional terms: see LICENSES/SUBVO-ADDITIONAL-TERMS.md in the project root.
 */
import {
  normalizePiperLengthScale,
  PIPER_LENGTH_SCALE_MAX,
  PIPER_LENGTH_SCALE_MIN
} from "../shared/protocol.js";

const RUSSIAN_VOWELS = /[аеёиоуыэюяaeiouy]/giu;
const WORDS = /[\p{L}\p{N}]+(?:[’'-][\p{L}\p{N}]+)*/gu;
const CALIBRATION_MIN_SECONDS_PER_UNIT = 0.08;
const CALIBRATION_MAX_SECONDS_PER_UNIT = 0.3;
const CALIBRATION_SMOOTHING = 0.18;
export const PCM_SPEED_FIT_TOLERANCE_SECONDS = 0.03;

/** Estimate speech effort from syllables, word boundaries, and punctuation. */
export function speechTimingUnits(text) {
  const value = String(text ?? "").trim();
  if (!value) return 0;
  const syllables = (value.match(RUSSIAN_VOWELS) ?? []).length;
  const words = (value.match(WORDS) ?? []).length;
  const commas = (value.match(/[,;]/gu) ?? []).length;
  const clauses = (value.match(/[:—–]/gu) ?? []).length;
  const sentenceEnds = (value.match(/[.!?…]+["'»”’)}\]]*$/u) ?? []).length;
  return Math.max(1, syllables + words * 0.35 + commas * 0.55 + clauses * 0.75 + sentenceEnds * 0.8);
}

export function estimateNaturalSpeechDuration(text, secondsPerUnit = 0.13) {
  const units = speechTimingUnits(text);
  const rate = Number(secondsPerUnit);
  if (!units || !Number.isFinite(rate) || rate <= 0) return 0;
  return units * rate;
}

/** Pick Piper's native phoneme length scale; values below 1 synthesize faster. */
export function choosePiperLengthScale(text, availableSeconds, secondsPerUnit = 0.13, minimumLengthScale = PIPER_LENGTH_SCALE_MIN) {
  const available = Number(availableSeconds);
  const naturalDuration = estimateNaturalSpeechDuration(text, secondsPerUnit);
  if (!Number.isFinite(available) || naturalDuration <= 0) {
    return PIPER_LENGTH_SCALE_MAX;
  }
  if (available <= 0) {
    return normalizePiperLengthScale(minimumLengthScale, PIPER_LENGTH_SCALE_MIN);
  }
  return Math.max(normalizePiperLengthScale(minimumLengthScale, PIPER_LENGTH_SCALE_MIN), normalizePiperLengthScale(available / naturalDuration));
}

/** Recalculate the synthesis speed against the time still available before the next caption. */
export function choosePiperLengthScaleForCue(
  cue,
  currentTime,
  secondsPerUnit = 0.13,
  baselineVideoRate = 1,
  minimumLengthScale = PIPER_LENGTH_SCALE_MIN
) {
  const start = Number(cue?.start);
  const nextStart = cue?.nextStart !== null && cue?.nextStart !== undefined && Number.isFinite(Number(cue.nextStart))
    ? Number(cue.nextStart)
    : Number(cue?.end);
  const now = Number(currentTime);
  if (!Number.isFinite(start) || !Number.isFinite(nextStart)) {
    return choosePiperLengthScale(cue?.text, Number.NaN, secondsPerUnit, minimumLengthScale);
  }
  const deadlineBase = Number.isFinite(now) ? Math.max(start, now) : start;
  const rate = Number(baselineVideoRate);
  const pace = Number.isFinite(rate) && rate > 0
    ? Math.max(0.0625, Math.min(16, rate))
    : 1;
  return choosePiperLengthScale(
    cue?.text,
    (nextStart - deadlineBase) / pace,
    secondsPerUnit,
    minimumLengthScale
  );
}

/** Use the PCM duration just generated to correct a voice-specific estimate before playback. */
export function choosePiperLengthScaleForMeasuredPcm(
  currentLengthScale,
  actualDurationSeconds,
  availableSeconds,
  minimumLengthScale = PIPER_LENGTH_SCALE_MIN
) {
  const scale = normalizePiperLengthScale(currentLengthScale);
  const duration = Number(actualDurationSeconds);
  const available = Number(availableSeconds);
  if (!Number.isFinite(duration) || duration <= 0 || !Number.isFinite(available)) return null;
  if (duration <= available + PCM_SPEED_FIT_TOLERANCE_SECONDS) return null;
  if (scale <= normalizePiperLengthScale(minimumLengthScale, PIPER_LENGTH_SCALE_MIN)) return null;

  const target = normalizePiperLengthScale(
    available <= 0 ? minimumLengthScale : scale * available / duration,
    minimumLengthScale
  );
  return target < scale - 0.005 ? target : null;
}

/** Calibrate the text-duration estimate from real Piper output, per voice. */
export function updateSpeechDurationCalibration(
  currentSecondsPerUnit,
  text,
  actualDurationSeconds,
  lengthScale
) {
  const units = speechTimingUnits(text);
  const duration = Number(actualDurationSeconds);
  const scale = normalizePiperLengthScale(lengthScale);
  const current = Number(currentSecondsPerUnit);
  if (!units || !Number.isFinite(duration) || duration <= 0) {
    return Number.isFinite(current) && current > 0 ? current : 0.13;
  }
  const observed = duration / scale / units;
  if (!Number.isFinite(observed)) return Number.isFinite(current) && current > 0 ? current : 0.13;
  const baseline = Number.isFinite(current) && current > 0 ? current : 0.13;
  return Math.max(
    CALIBRATION_MIN_SECONDS_PER_UNIT,
    Math.min(
      CALIBRATION_MAX_SECONDS_PER_UNIT,
      baseline + (observed - baseline) * CALIBRATION_SMOOTHING
    )
  );
}

export function missesSpeechWindow(actualDurationSeconds, availableSeconds, toleranceSeconds = 0.03) {
  const duration = Number(actualDurationSeconds);
  const available = Number(availableSeconds);
  return !Number.isFinite(duration) || !Number.isFinite(available) ||
    available <= 0 || duration > available + toleranceSeconds;
}
