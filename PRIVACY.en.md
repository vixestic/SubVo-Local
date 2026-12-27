# SubVo Local Privacy Policy

SubVo Local is a local browser extension that reads a selected YouTube caption track or user-provided SRT/VTT files aloud using Russian, Ukrainian and English Piper voices.

## Data processing consent

Before reading or processing subtitle text for the first time, the extension asks the user to select a checkbox that is unchecked by default and click Continue. Closing the dialog, pressing Escape or declining does not grant consent: track loading, file reading, export, synthesis and starting a voice model download remain blocked. Consent is stored separately from subtitles in the extension's local storage and is tied to the version of the processing description. A substantial change to that description will require new consent. Consent can be withdrawn in Settings. Withdrawal clears current subtitles, their temporary copy, the intention to resume voiceover and speech buffers; unfinished model downloads are canceled and their temporary files are removed. Fully downloaded models and other settings are kept.

## Data processed

After consent, the extension reads timedtext responses for the selected YouTube caption track or the contents of an SRT/VTT file selected manually by the user. Text, timestamps, videoId and the current video's title are used to prepare speech, synchronize it and show status in the popup. Track and file contents are processed locally; subtitle text and PCM audio are not sent to the developer, cloud TTS or a project server. No analytics or telemetry are used. Clicking a Telegram or GitHub link opens that external website in the browser.

## Network requests

When downloading a selected model, the extension requests a pinned Hugging Face revision. Russian voices Igm3804, April420, Nara426 and Kat580 (about 63.5 MB per model), Ukrainian voices Lada, Mykyta and Tetiana (about 76.7 MB per separate local installation), and English voices Kristin (about 63.5 MB), Joe and Mike (about 63.2 MB each) are available. The Ukrainian voices use one source ONNX model with different speaker IDs but are downloaded and stored separately. The network request transfers the model file, not subtitle text; Hugging Face receives the usual technical information from an HTTPS request. Executable JavaScript and WASM files are included in the extension package and are not downloaded as code at runtime.

## Storage

- Model files are stored in the extension origin's OPFS until extension or browser data is deleted. A downloaded model can also be removed manually from the voice list; to remove the currently selected model, select another voice first.
- The selected voice, buffer, ducking and other settings are kept in extension local storage.
- If Restore subtitles after reload is enabled, `chrome.storage.session` temporarily stores the uploaded file's source text, filename, videoId and selected source for that tab. It also stores a brief intention to resume voiceover for the same video. These data do not survive the end of the browser session; the record is removed when the video changes, the tab closes or the setting is disabled.
- Prepared phrases and PCM for the queue/cache are kept only in RAM. They are cleared on seeking, video or track changes, or when voiceover is turned off; they are not retained after the tab closes.
- Consent is stored separately in extension local storage and contains no subtitle text.

## Permissions

`offscreen` is needed for the local Piper worker and playback outside the popup; `storage` for settings and temporary state; `unlimitedStorage` for large model files in OPFS. Host permissions cover YouTube and the Hugging Face hosts used to download pinned models. Content scripts run on `youtube.com` and `www.youtube.com`.

## Contact

For extension questions, use the project's issue page: https://github.com/vixestic/SubVo-Local/issues. Before publication, verify that this link is available and complete the privacy fields in the Chrome Web Store Developer Dashboard according to the extension's actual data processing.
