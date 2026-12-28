# Модель и Piper runtime

## Модели Piper

Доступны четыре русских, три украинских и три английских голоса Piper. По умолчанию выбран Kat580; остальные голоса пользователь может выбрать в popup. Веса не включены в ZIP. Модель загружается отдельно по запросу и сохраняется в OPFS. Каждый голос устанавливается и удаляется отдельной операцией; Lada, Mykyta и Tetiana также хранятся в отдельных локальных файлах.

| Голос | Параметры | Закреплённый источник | ONNX | Конфигурация | Лицензия |
| --- | --- | --- | --- | --- | --- |
| `ru_RU-igm3804-medium` | Русский, мужской, medium, 22 050 Гц | [rraaww/ru_piper](https://huggingface.co/rraaww/ru_piper/tree/affecdceb9b2ff3e5e2f7bfdfe1461b7a617bcc0), ревизия `affecdceb9b2ff3e5e2f7bfdfe1461b7a617bcc0` | 63 516 201 байт; SHA-256 `083551f346303f76872eb5f1d324683ee6aa4e948f6cc28526a6c35aa60abb63` | `assets/model/ru_RU-igm3804-medium.onnx.json`, 4 896 байт; SHA-256 `67f1ea8d21a2ddcb7cf60a4f60f8e35a613cc33f0378dff093a7aa8c2b85c13e` | Apache-2.0 |
| `ru_RU-april420-medium` | Русский, женский, medium, `ru` eSpeak-фонемы, 22 050 Гц | [PiperHub April420](https://piperhub.org/model/april420-russian-ru-medium/); [закреплённая ревизия](https://huggingface.co/rraaww/ru_piper/tree/3077e02a3c253db294b1b02dd6680d8296c7a348), commit `3077e02a3c253db294b1b02dd6680d8296c7a348` | 63 516 201 байт; SHA-256 `ad4d87a0c259a33d4afce03aa961e1f2c2d5c14ac769876729a91dab98184634` | `assets/model/ru_RU-april420-medium.onnx.json`, 5 075 байт; SHA-256 `f8acc866461195575dea7d15164ab4f6fd3965708d99542a97172d18fd2f707f` | Apache-2.0 |
| `ru_RU-nara426-medium` | Русский, мужской (по звучанию), medium, `ru` eSpeak-фонемы, 22 050 Гц | [PiperHub Nara426](https://piperhub.org/ru/model/nara426-russian-ru-medium/); [rraaww/ru_piper, commit `98356245fb856caa2b972493f001cd68d3876178`](https://huggingface.co/rraaww/ru_piper/tree/98356245fb856caa2b972493f001cd68d3876178) | 63 516 201 байт; SHA-256 `a312f04cab83449fad0b92a8ec4b50271be264dc28568f34a58a86431b691a09` | `assets/model/ru_RU-nara426-medium.onnx.json`, 5 074 байта; SHA-256 `dd8369fc866268211807d119215033a4189113bc7384df34075e03c8bed1bb01` | Apache-2.0 |
| `ru_RU-kat580-medium` | Русский, medium, `ru` eSpeak-фонемы, 22 050 Гц; пол в метаданных не указан | [PiperHub Kat580](https://piperhub.org/ru/model/kat580-russian-ru-medium/); [rraaww/ru_piper, commit `98356245fb856caa2b972493f001cd68d3876178`](https://huggingface.co/rraaww/ru_piper/tree/98356245fb856caa2b972493f001cd68d3876178) | 63 516 201 байт; SHA-256 `7d5de54a44bd6df461d1abf3a3c2ca9f31ad1eda7207112b29b399a4487205dc` | `assets/model/ru_RU-kat580-medium.onnx.json`, 5 074 байта; SHA-256 `dd8369fc866268211807d119215033a4189113bc7384df34075e03c8bed1bb01` | Apache-2.0 |

### Английские модели

Файлы закреплены на ревизии `0ca208afc2a2ee102b1e961e72e0a7e4907be3d0` репозитория [`rhasspy/piper-voices`](https://huggingface.co/rhasspy/piper-voices/commit/0ca208afc2a2ee102b1e961e72e0a7e4907be3d0). ONNX-файлы остаются отдельными загрузками; в расширение входят проверенные JSON-конфигурации. Размеры и SHA-256 ONNX сверены с Xet-метаданными Hugging Face, JSON скачаны с этой закреплённой ревизии и сверены побайтно по размеру и SHA-256.

| Голос | Карточка и данные | Конфигурация | ONNX | Заявленная лицензия модели |
| --- | --- | --- | --- | --- |
| `en_US-kristin-medium` (Kristin) | [Карточка закреплённой ревизии](https://huggingface.co/rhasspy/piper-voices/blob/0ca208afc2a2ee102b1e961e72e0a7e4907be3d0/en/en_US/kristin/medium/MODEL_CARD) указывает один голос, medium, 22 050 Гц, набор LibriVox и public domain; обучена с нуля. | [JSON](https://huggingface.co/rhasspy/piper-voices/blob/0ca208afc2a2ee102b1e961e72e0a7e4907be3d0/en/en_US/kristin/medium/en_US-kristin-medium.onnx.json): `espeak.voice=en`, `phoneme_type=espeak`, версия формата в JSON `1.0.0`, без `vowel_clusters`; 4 968 байт; SHA-256 `5681426d4aead22195de70531eeeeddb46493cfaffc5764b2ea3db73428b651c`. | [ONNX](https://huggingface.co/rhasspy/piper-voices/blob/0ca208afc2a2ee102b1e961e72e0a7e4907be3d0/en/en_US/kristin/medium/en_US-kristin-medium.onnx): 63 531 379 байт; SHA-256 `5849957f929cbf720c258f8458692d6103fff2f0e3d3b19c8259474bb06a18d4`. | Public domain согласно MODEL_CARD; сведения о производных правах модели оцениваются отдельно в документе Piper `LICENSING.md`. |
| `en_US-joe-medium` (Joe) | [Карточка закреплённой ревизии](https://huggingface.co/rhasspy/piper-voices/blob/0ca208afc2a2ee102b1e961e72e0a7e4907be3d0/en/en_US/joe/medium/MODEL_CARD) указывает CC0-набор OHF Voice Datasets и дообучение от rdh, который карточка описывает как CC0. | [JSON](https://huggingface.co/rhasspy/piper-voices/blob/0ca208afc2a2ee102b1e961e72e0a7e4907be3d0/en/en_US/joe/medium/en_US-joe-medium.onnx.json): `espeak.voice=en-us`, `phoneme_type=espeak`, `piper_version=1.5.0`, 5 `vowel_clusters`; 6 284 байта; SHA-256 `9b91a652090ffa8a49e36569afa9acc8ead2b3a22a950e8e6ca11914f3e85d56`. | [ONNX](https://huggingface.co/rhasspy/piper-voices/blob/0ca208afc2a2ee102b1e961e72e0a7e4907be3d0/en/en_US/joe/medium/en_US-joe-medium.onnx): 63 221 984 байта; SHA-256 `abf4b998e34045cbd00eaf050de2de620f81ded6eb8b85a24b022a1c2b3f08d2`. | CC0-1.0 is listed by Piper for the full training chain. |
| `en_US-mike-medium` (Mike) | [Карточка закреплённой ревизии](https://huggingface.co/rhasspy/piper-voices/blob/0ca208afc2a2ee102b1e961e72e0a7e4907be3d0/en/en_US/mike/medium/MODEL_CARD) указывает CC0-набор OHF Voice Datasets и дообучение от rdh, который карточка описывает как CC0. | [JSON](https://huggingface.co/rhasspy/piper-voices/blob/0ca208afc2a2ee102b1e961e72e0a7e4907be3d0/en/en_US/mike/medium/en_US-mike-medium.onnx.json): `espeak.voice=en-us`, `phoneme_type=espeak`, `piper_version=1.5.0`, 5 `vowel_clusters`; 6 282 байта; SHA-256 `8c6e040667a91624501e4b30c460ef389ad3c995164788c89dd9522151ecbc4c`. | [ONNX](https://huggingface.co/rhasspy/piper-voices/blob/0ca208afc2a2ee102b1e961e72e0a7e4907be3d0/en/en_US/mike/medium/en_US-mike-medium.onnx): 63 221 984 байта; SHA-256 `6876866e3dfadc7f044bc5e4fbac16c47b5a1e79eaec04e3bb0c2c6e9da8a857`. | CC0-1.0 is listed by Piper for the full training chain. |

Карточки Kristin, Joe и Mike указывают английский США, `phoneme_type=espeak` и 22 050 Гц. В текущей сборке исходный eSpeak-NG runtime уже фонемизирует `en` и `en-us`. Для Joe и Mike конфигурация дополнительно требует сливать пять соседних пар фонем в многосимвольные токены до поиска ID. SubVo делает это в JS-адаптере по `vowel_clusters` и `phoneme_id_map`; для остальных голосов существующие ID остаются без изменений. Это реализует нужную часть поведения, описанного Piper 1.5, не меняя WASM и не объявляя проектный runtime стандартным релизом Piper 1.5.

Piper указывает, что сам проект не выдаёт лицензию на веса; права зависят от цепочки обучающих данных и автора. Для Joe/Mike карточки и [список коммерческих моделей](https://github.com/OHF-Voice/piper1-gpl/blob/main/docs/COMMERCIAL_USE.md) указывают CC0 для цепочки. Для Kristin карточка указывает public domain для LibriVox-набора и обучение с нуля. Это подтверждает опубликованные заявления и пригодность по указанному Piper критерию; происхождение каждой записи и согласия дикторов отдельно не проверялись. Подробности и осторожные ограничения — в [VOICE-LICENSE-AUDIT.md](LICENSES/VOICE-LICENSE-AUDIT.md) и [THIRD_PARTY_NOTICES.md](LICENSES/THIRD_PARTY_NOTICES.md).

Полный текст Apache License 2.0 включён в пакет. В метаданных указан Apache-2.0; в закреплённой ревизии отдельные файлы `LICENSE` и `NOTICE` отсутствуют. Атрибуция и источники также перечислены в `LICENSES/THIRD_PARTY_NOTICES.md`.

Исторические результаты проверки четырёх русских весов, включая отличие LF в April420, сохранены в [PROVENANCE-AUDIT.md](LICENSES/PROVENANCE-AUDIT.md). Этот старый аудит npm-runtime не описывает нынешний Piper. Текущие сведения всех десяти голосов — в [VOICE-LICENSE-AUDIT.md](LICENSES/VOICE-LICENSE-AUDIT.md).

При загрузке расширение показывает прогресс, пишет модель во временный `.part` файл в OPFS, проверяет точный размер и SHA-256 и только затем переименовывает модель в постоянный файл. Повреждённая или неполная загрузка удаляется. Файлы модели сохраняются в локальном хранилище origin расширения до удаления данных расширения/браузера.

## Runtime

| Компонент | Версия | Роль | Размер в пакете |
| --- | --- | --- | ---: |
| собственный Piper WASM (см. LICENSES/PIPER-SOURCE.md) | 1.0.0 (версия сборки SubVo) | eSpeak фонемизация RU и EN; языковые данные включают `en` и `en-us`. Для Joe/Mike JS-адаптер применяет `vowel_clusters` Piper 1.5 перед ONNX inference. Украинская модель использует собственный текстовый ввод. | 18 604 319 байт |
| `onnxruntime-web` | 1.18.0 | Локальный ONNX inference с WASM SIMD | 11 135 757 байт |
| `esbuild` | 0.25.12 | Только сборка, в ZIP не попадает | 0 байт |

Piper берётся из `vendor/piper/`, а не из npm. Его JS, WASM и DATA занимают в исходном дереве 18 604 312 байт; сборка меняет только объявление JS-фабрики (ещё 7 байт). ONNX Runtime Web 1.18.0 берётся из закреплённой npm-зависимости; в пакет входят только `ort.min.js` и `ort-wasm-simd.wasm`.

`npm run build` печатает суммарный распакованный размер каталога расширения; `npm run package` печатает размер ZIP. Их вывод относится именно к текущей сборке, поэтому здесь не зафиксированы числа от устаревшей версии.

Фактические размеры и SHA-256 пяти включённых runtime-файлов записываются сборкой в `dist/extension/vendor/runtime-manifest.json`; в ZIP этот файл находится по пути `vendor/runtime-manifest.json`. npm integrity ONNX Runtime `sha512-o1UKj4ABIj1gmG7ae0RKJ3/GT+3yoF0RRpfDfeoe0huzRW4FDRLfbkDETmdFAvnJEXuYDE0YT+hhkia0352StQ==`.

Текущий runtime собран Emscripten 3.1.47 из eSpeak-NG `0f65aa301e0d6bae5e172cc74197d32a6182200f` и Piper Phonemize `bfc2e7549957829b0227c66a305d11cc88167bda`. C-адаптер использует `subvo_phonemize`, а не прежний npm JSONL-интерфейс. Рецепт, патчи, toolchain.DEPS и исходные архивы сохранены в `tools/piper-wasm/` и `third_party/piper/source.zip`. Текущие файлы совпали с `third_party/piper/validation.json`; повторная компиляция и побитовая воспроизводимость в аудите выпуска не проверялись.

## Доставка и приватность

Исполняемые JS/WASM-файлы включены в ZIP расширения. Выбранная модель загружается только с закреплённого URL Hugging Face, а синтез идёт в локальном worker. Текст субтитров не покидает устройство. Модели хранятся отдельно, поэтому загрузка одного голоса не заменяет и не удаляет второй. Синтезированные аудиосэмплы живут только в ограниченном RAM-буфере и обнуляются/освобождаются после воспроизведения, seek, смены дорожки, выключения или закрытия вкладки.


## Украинская модель Ukrainian TTS Medium

[Карточка Piper](https://huggingface.co/rhasspy/piper-voices/blob/f91ed70ea42ea6cd64ed84e69e1d005dade0b9d7/uk/uk_UA/ukrainian_tts/medium/MODEL_CARD) указывает CC0 для набора данных [Nabu Casa Voice Datasets](https://github.com/OHF-Voice/voice-datasets). Проект Piper также относит эту модель к CC0 в [перечне коммерческого использования](https://github.com/OHF-Voice/piper1-gpl/blob/main/docs/COMMERCIAL_USE.md). Отдельный автор весов в карточке не указан.

Исходный ONNX содержит три голоса: Lada (ID 0), Mykyta (ID 1), Tetiana (ID 2). SubVo скачивает отдельную локальную копию для каждого выбранного голоса. Локальное имя Lada сохранено для совместимости; Mykyta и Tetiana имеют другие имена. Установка любого из трёх не устанавливает остальные. Модель использует символьный ввод, 22 050 Гц. Ревизия `f91ed70ea42ea6cd64ed84e69e1d005dade0b9d7`.

- [ONNX](https://huggingface.co/rhasspy/piper-voices/resolve/f91ed70ea42ea6cd64ed84e69e1d005dade0b9d7/uk/uk_UA/ukrainian_tts/medium/uk_UA-ukrainian_tts-medium.onnx) — 76 735 663 байта, SHA-256 `7920419ac5f6fd8b6450520f24b52ed5a319cb53dd018fbcd71c9e079cbac84f`.
- [JSON](https://huggingface.co/rhasspy/piper-voices/resolve/f91ed70ea42ea6cd64ed84e69e1d005dade0b9d7/uk/uk_UA/ukrainian_tts/medium/uk_UA-ukrainian_tts-medium.onnx.json) — 2 002 байта, SHA-256 `4e96e72917ca9b94edc77d6ccfee03a73f450ba2fc1ca93c2e562bc014e5aa55`.
