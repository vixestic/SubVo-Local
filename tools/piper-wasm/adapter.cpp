// SPDX-License-Identifier: GPL-3.0-only
// Isolated C ABI for the upstream Piper eSpeak phonemizer and ID mapper.
#include <espeak-ng/speak_lib.h>
#include "phonemize.hpp"
#include "phoneme_ids.hpp"
#include "json.hpp"
#include <string>

extern "C" const char *subvo_phonemize(const char *text, const char *voice) {
  static std::string result;
  static bool initialized = false;
  try {
    if (!initialized) {
      if (espeak_Initialize(AUDIO_OUTPUT_SYNCHRONOUS, 0, "/espeak-ng-data", 0) < 0)
        throw std::runtime_error("eSpeak initialization failed");
      initialized = true;
    }
    piper::eSpeakPhonemeConfig config;
    config.voice = voice;
    std::vector<std::vector<piper::Phoneme>> sentences;
    piper::phonemize_eSpeak(text, config, sentences);
    nlohmann::json output;
    output["phonemes"] = nlohmann::json::array();
    output["phoneme_ids"] = nlohmann::json::array();
    output["missing"] = nlohmann::json::array();
    for (const auto &sentence : sentences) {
      piper::PhonemeIdConfig idsConfig;
      std::vector<piper::PhonemeId> ids;
      std::map<piper::Phoneme, std::size_t> missing;
      piper::phonemes_to_ids(sentence, idsConfig, ids, missing);
      for (auto p : sentence) output["phonemes"].push_back(static_cast<uint32_t>(p));
      for (auto id : ids) output["phoneme_ids"].push_back(id);
      for (auto entry : missing) output["missing"].push_back(static_cast<uint32_t>(entry.first));
    }
    result = output.dump();
  } catch (const std::exception &error) {
    result = nlohmann::json{{"error", error.what()}}.dump();
    return result.c_str();
  }
  return result.c_str();
}
