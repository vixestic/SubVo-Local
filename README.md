English | [Українська](README.uk.md)

# SubVo Local

SubVo Local is a Manifest V3 browser extension that speaks a YouTube caption track selected by the user or a subtitle file they choose (SRT/VTT) with local Piper voice models.

## What it does

- Reads the selected YouTube caption track after the user enables captions and chooses a track in the player. It does not select a track or change YouTube's caption visibility.
- Imports SRT and WebVTT files chosen by the user.
- Synthesizes speech locally with the bundled Piper phonemizer and ONNX Runtime, then keeps a bounded audio queue and synchronizes playback with the video.
- Can lower the video's original audio while Piper speaks and adjust video playback speed when a phrase needs more time.
- Exports the selected subtitle source as TXT, JSON, SRT, or WebVTT.
- Shows playback and voice status in the popup, with settings and session statistics.

## Voice models

Voice files are not bundled in the extension. After consent, a voice can be downloaded from its row in the voice list; turning voiceover on also loads the selected voice when it is not installed yet. Approximate download sizes are:

| Language | Voices | Approximate size |
| --- | --- | --- |
| Russian (RU) | Igm3804, April420, Nara426, Kat580 | 63.5 MB each |
| Ukrainian (UK) | Lada, Mykyta, Tetiana | 76.7 MB per separately installed voice |
| English (EN) | Kristin | 63.5 MB |
| English (EN) | Joe, Mike | 63.2 MB each |

Lada, Mykyta, and Tetiana are three speakers in one source Ukrainian TTS Medium ONNX model. The extension stores a separate local copy for each voice, so they can be installed and removed independently. Kat580 is the default for users who have no saved valid voice choice; an existing saved choice is kept.

Models are downloaded from pinned Hugging Face revisions, then checked against the expected byte size and SHA-256 before they are marked installed. They are stored in the extension's OPFS storage. To remove a model, use its action in the voice list. The currently selected voice cannot be removed until another voice is selected.

## Subtitles, consent, and network use

Before subtitle text is read or processed, the extension asks for explicit consent. Declining or closing the dialog keeps subtitle processing, export, synthesis, and starting a model download blocked. Accepting consent does not turn on voiceover or start a model download by itself; those actions still require the usual user action.

Subtitle parsing, speech synthesis, and playback run locally in the extension. Subtitle text is not sent to a SubVo server, the developer, or a cloud text-to-speech service. When the user downloads a voice, the extension requests that model file from Hugging Face; the request does not include subtitle text. The usual technical information associated with an HTTPS request is still visible to the file host.

If **Restore subtitles after reload** is enabled, the text of an imported file, its filename, the video ID, and the selected source can be kept temporarily in `chrome.storage.session` for the current browser session. Consent can be withdrawn in Settings; unfinished model downloads are canceled and their temporary files are removed. See the [privacy policy](PRIVACY.en.md) for details.

## Build and load the extension

The repository currently documents installation from source; it does not provide a published store installation link. The manifest declares Chrome 111 as its minimum version. This declaration is not a claim that the extension has been tested in every Chromium-based browser.

1. Install Node.js and npm, then clone this repository.
2. From the repository folder, run:

   ```sh
   npm ci
   npm test
   npm run build
   ```

3. In Chrome, open `chrome://extensions`, turn on **Developer mode**, choose **Load unpacked**, and select `dist/extension`.
4. Open a YouTube video, enable captions, and select a track. In the extension popup, accept the data-processing consent, choose and download a voice if needed, then turn on voiceover.

`npm run package` creates a ZIP under `dist/` for a manual package check. It does not publish the extension. No browser-store approval or speech-quality claim is made here.

## Report a problem

Open an [issue on GitHub](https://github.com/vixestic/SubVo-Local/issues). Include the browser and extension version, steps to reproduce, and relevant console errors. Do not attach subtitle files or other private content unless you have checked and removed information you do not want to share.

## Licensing and source

The SubVo-owned code is licensed under **GPL-3.0-only** with additional terms under section 7. See the [license](LICENSE), [SubVo licensing and authorship](LICENSES/SUBVO-LICENSING.md), and [additional terms](LICENSES/SUBVO-ADDITIONAL-TERMS.md).

Third-party components keep their own licenses; they are not relicensed as SubVo code. Their notices and the remaining licensing questions are documented in [Third-party notices](LICENSES/THIRD_PARTY_NOTICES.md), [voice license audit](LICENSES/VOICE-LICENSE-AUDIT.md), and [model provenance](MODEL_PROVENANCE.md). The Piper/eSpeak corresponding source archive is [third_party/piper/source.zip](https://github.com/vixestic/SubVo-Local/blob/main/third_party/piper/source.zip). Model files are downloaded separately and have model-specific license information in the provenance and voice-audit documents.

See also the [English privacy policy](PRIVACY.en.md) and [Ukrainian privacy policy](PRIVACY.uk.md).
