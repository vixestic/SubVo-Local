# Модель и Piper runtime

## Модели Piper

Доступны четыре русских и три украинских голоса Piper. По умолчанию выбран Igm3804; остальные голоса пользователь может выбрать в popup. Веса не включены в ZIP. Модель загружается по запросу и сохраняется в OPFS. Каждый украинский голос хранится в отдельном файле весов.

| Голос | Параметры | Закреплённый источник | ONNX | Конфигурация | Лицензия |
| --- | --- | --- | --- | --- | --- |
| `ru_RU-igm3804-medium` | Русский, мужской, medium, 22 050 Гц | [rraaww/ru_piper](https://huggingface.co/rraaww/ru_piper/tree/affecdceb9b2ff3e5e2f7bfdfe1461b7a617bcc0), ревизия `affecdceb9b2ff3e5e2f7bfdfe1461b7a617bcc0` | 63 516 201 байт; SHA-256 `083551f346303f76872eb5f1d324683ee6aa4e948f6cc28526a6c35aa60abb63` | `assets/model/ru_RU-igm3804-medium.onnx.json`, 4 896 байт; SHA-256 `67f1ea8d21a2ddcb7cf60a4f60f8e35a613cc33f0378dff093a7aa8c2b85c13e` | Apache-2.0 |
| `ru_RU-april420-medium` | Русский, женский, medium, `ru` eSpeak-фонемы, 22 050 Гц | [PiperHub April420](https://piperhub.org/model/april420-russian-ru-medium/); [закреплённая ревизия](https://huggingface.co/rraaww/ru_piper/tree/3077e02a3c253db294b1b02dd6680d8296c7a348), commit `3077e02a3c253db294b1b02dd6680d8296c7a348` | 63 516 201 байт; SHA-256 `ad4d87a0c259a33d4afce03aa961e1f2c2d5c14ac769876729a91dab98184634` | `assets/model/ru_RU-april420-medium.onnx.json`, 5 075 байт; SHA-256 `f8acc866461195575dea7d15164ab4f6fd3965708d99542a97172d18fd2f707f` | Apache-2.0 |
| `ru_RU-nara426-medium` | Русский, мужской (по звучанию), medium, `ru` eSpeak-фонемы, 22 050 Гц | [PiperHub Nara426](https://piperhub.org/ru/model/nara426-russian-ru-medium/); [rraaww/ru_piper, commit `98356245fb856caa2b972493f001cd68d3876178`](https://huggingface.co/rraaww/ru_piper/tree/98356245fb856caa2b972493f001cd68d3876178) | 63 516 201 байт; SHA-256 `a312f04cab83449fad0b92a8ec4b50271be264dc28568f34a58a86431b691a09` | `assets/model/ru_RU-nara426-medium.onnx.json`, 5 074 байта; SHA-256 `dd8369fc866268211807d119215033a4189113bc7384df34075e03c8bed1bb01` | Apache-2.0 |
| `ru_RU-kat580-medium` | Русский, medium, `ru` eSpeak-фонемы, 22 050 Гц; пол в метаданных не указан | [PiperHub Kat580](https://piperhub.org/ru/model/kat580-russian-ru-medium/); [rraaww/ru_piper, commit `98356245fb856caa2b972493f001cd68d3876178`](https://huggingface.co/rraaww/ru_piper/tree/98356245fb856caa2b972493f001cd68d3876178) | 63 516 201 байт; SHA-256 `7d5de54a44bd6df461d1abf3a3c2ca9f31ad1eda7207112b29b399a4487205dc` | `assets/model/ru_RU-kat580-medium.onnx.json`, 5 074 байта; SHA-256 `dd8369fc866268211807d119215033a4189113bc7384df34075e03c8bed1bb01` | Apache-2.0 |

Полный текст Apache License 2.0 включён в пакет. В метаданных указан Apache-2.0; в закреплённой ревизии отдельные файлы `LICENSE` и `NOTICE` отсутствуют. Атрибуция и источники также перечислены в `LICENSES/THIRD_PARTY_NOTICES.md`.

Результаты повторной проверки весов и конфигураций, включая отличие одного
перевода строки в April420 и ограничения сведений об обучающих данных,
приведены в [PROVENANCE-AUDIT.md](LICENSES/PROVENANCE-AUDIT.md).

При загрузке расширение показывает прогресс, пишет модель во временный `.part` файл в OPFS, проверяет точный размер и SHA-256 и только затем переименовывает модель в постоянный файл. Повреждённая или неполная загрузка удаляется. Файлы модели сохраняются в локальном хранилище origin расширения до удаления данных расширения/браузера.

## Runtime

| Компонент | Версия | Роль | Размер в пакете |
| --- | --- | --- | ---: |
| собственный Piper WASM (см. LICENSES/PIPER-SOURCE.md) | 1.0.0 | Русская фонемизация eSpeak-NG/Piper | 18 833 182 байта |
| `onnxruntime-web` | 1.18.0 | Локальный ONNX inference с WASM SIMD | 11 135 757 байт |
| `esbuild` | 0.25.12 | Только сборка, в ZIP не попадает | 0 байт |

Установленные npm-архивы, измеренные при подготовке: Piper WASM — 9 204 429 байт архив / 18 835 839 байт распаковано; ONNX Runtime Web — 36 155 916 байт архив / 151 377 357 байт распаковано. Расширение копирует только перечисленные runtime-файлы, без неиспользуемых backend-ов.

`npm run build` печатает суммарный распакованный размер каталога расширения; `npm run package` печатает размер ZIP. Их вывод относится именно к текущей сборке, поэтому здесь не зафиксированы числа от устаревшей версии.

Фактические размеры и SHA-256 пяти включённых runtime-файлов записываются сборкой в `dist/extension/vendor/runtime-manifest.json`; в ZIP этот файл находится по пути `vendor/runtime-manifest.json`. npm integrity: Piper `sha512-4Hgh7wJ1PuGEVgVi1CpducESnyXwjFRJN4zXjYRpxgquM+Zh6Eqq8ZaiGpCKm4yXvT1Y2SPQXbv0dEckFD9NaQ==`; ONNX Runtime `sha512-o1UKj4ABIj1gmG7ae0RKJ3/GT+3yoF0RRpfDfeoe0huzRW4FDRLfbkDETmdFAvnJEXuYDE0YT+hhkia0352StQ==`.

В источнике `piper-wasm` команды сборки указана версия Emscripten 3.1.47. Источник описывает `piper-phonemize` JSONL stdin-интерфейс. Распространяемые runtime-файлы проверяются по SHA-256 в локальном build manifest; точный upstream commit, использованный автором бинарного npm-пакета для eSpeak-NG, в метаданных пакета не закреплён.

## Доставка и приватность

Исполняемые JS/WASM-файлы включены в ZIP расширения. Выбранная модель загружается только с закреплённого URL Hugging Face, а синтез идёт в локальном worker. Текст субтитров не покидает устройство. Модели хранятся отдельно, поэтому загрузка одного голоса не заменяет и не удаляет второй. Синтезированные аудиосэмплы живут только в ограниченном RAM-буфере и обнуляются/освобождаются после воспроизведения, seek, смены дорожки, выключения или закрытия вкладки.


## Украинская модель Ukrainian TTS Medium

[Карточка Piper](https://huggingface.co/rhasspy/piper-voices/blob/f91ed70ea42ea6cd64ed84e69e1d005dade0b9d7/uk/uk_UA/ukrainian_tts/medium/MODEL_CARD) указывает CC0 для набора данных [Nabu Casa Voice Datasets](https://github.com/OHF-Voice/voice-datasets). Проект Piper также относит эту модель к CC0 в [перечне коммерческого использования](https://github.com/OHF-Voice/piper1-gpl/blob/main/docs/COMMERCIAL_USE.md). Отдельный автор весов в карточке не указан.

Исходный ONNX содержит три голоса: Lada (ID 0), Mykyta (ID 1), Tetiana (ID 2). SubVo скачивает отдельную локальную копию для каждого выбранного голоса. Уже скачанный общий файл используется для Lada. Модель использует символьный ввод, 22 050 Гц. Ревизия `f91ed70ea42ea6cd64ed84e69e1d005dade0b9d7`.

- [ONNX](https://huggingface.co/rhasspy/piper-voices/resolve/f91ed70ea42ea6cd64ed84e69e1d005dade0b9d7/uk/uk_UA/ukrainian_tts/medium/uk_UA-ukrainian_tts-medium.onnx) — 76 735 663 байта, SHA-256 `7920419ac5f6fd8b6450520f24b52ed5a319cb53dd018fbcd71c9e079cbac84f`.
- [JSON](https://huggingface.co/rhasspy/piper-voices/resolve/f91ed70ea42ea6cd64ed84e69e1d005dade0b9d7/uk/uk_UA/ukrainian_tts/medium/uk_UA-ukrainian_tts-medium.onnx.json) — 2 002 байта, SHA-256 `4e96e72917ca9b94edc77d6ccfee03a73f450ba2fc1ca93c2e562bc014e5aa55`.
