/*!
 * SPDX-FileCopyrightText: 2026 Vixestic
 * SPDX-License-Identifier: GPL-3.0-only
 * Additional terms: see LICENSES/SUBVO-ADDITIONAL-TERMS.md in the project root.
 */
const YOUTUBE_HOSTS = new Set(["youtube.com", "www.youtube.com"]);

export function isSupportedYouTubeUrl(value) {
  try {
    const url = value instanceof URL ? value : new URL(String(value));
    return url.protocol === "https:" && YOUTUBE_HOSTS.has(url.hostname);
  } catch {
    return false;
  }
}

export function youtubeVideoId(value) {
  try {
    const url = value instanceof URL ? value : new URL(String(value));
    if (!isSupportedYouTubeUrl(url) || url.pathname !== "/watch") return "";
    return url.searchParams.get("v") ?? "";
  } catch {
    return "";
  }
}
