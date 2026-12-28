# Уведомления о сторонних компонентах

Условия Vixestic распространяются на собственный код согласно
[SUBVO-LICENSING.md](SUBVO-LICENSING.md). Они не заменяют лицензии ниже.
Историческое сравнение прежнего npm-runtime приведено в [PROVENANCE-AUDIT.md](PROVENANCE-AUDIT.md).
Текущая сборка Piper описана в [PIPER-SOURCE.md](PIPER-SOURCE.md).

## ONNX Runtime Web 1.18.0

Copyright Microsoft Corporation. Основная лицензия MIT.
[Текст MIT](ONNX-RUNTIME-MIT.txt) и
[уведомления upstream v1.18.0](ONNX-RUNTIME-THIRD-PARTY-NOTICES.txt).
В поставляемом JS также есть [уведомление long.js](ONNX-LONG-JS-NOTICE.txt)
по Apache-2.0.
Источник — [Microsoft ONNX Runtime v1.18.0](https://github.com/microsoft/onnxruntime/tree/v1.18.0).
В пакет копируются `ort.min.js` и `ort-wasm-simd.wasm`.
Upstream-уведомления включают материалы для разных вариантов сборки.
Полнота соответствия уведомлений именно этим бинарным файлам требует проверки.

## Piper WASM и eSpeak-NG

Собственная сборка из закреплённых исходников. См.
[PIPER-SOURCE.md](PIPER-SOURCE.md) и
[соответствующие исходники в репозитории](https://github.com/vixestic/SubVo-Local/blob/main/third_party/piper/source.zip).
В пакете расширения этот же архив находится рядом с уведомлениями под именем
`LICENSES/SUBVO-PIPER-CORRESPONDING-SOURCE.zip`.
Лицензии и уведомления находятся в PIPER-SOURCE-*.

## Русские модели

Igm3804, April420, Nara426 и Kat580 опубликованы в
[rraaww/ru_piper](https://huggingface.co/rraaww/ru_piper) с метаданными
Apache-2.0. Закреплённые ревизии и контрольные суммы приведены в
[MODEL_PROVENANCE.md](../MODEL_PROVENANCE.md). Конфигурации входят в пакет,
веса загружаются отдельно. См. [Apache-2.0](Apache-2.0.txt).
Публикатор файлов — rraaww. Отдельные файлы NOTICE в проверенных ревизиях не обнаружены. Конфигурация April420 содержит добавленный завершающий LF; JSON-значения сохранены. Происхождение
обучающих данных и полномочия на лицензирование весов независимо не подтверждены.

## Графика

SVG-иконки интерфейса заново построены для SubVo Local. Перечень и границы
этого утверждения приведены в [GRAPHICS-PROVENANCE.md](GRAPHICS-PROVENANCE.md).


## Английские модели Piper

Kristin, Joe и Mike — внешние модели из [`rhasspy/piper-voices`](https://huggingface.co/rhasspy/piper-voices), закреплённые на ревизии [`0ca208afc2a2ee102b1e961e72e0a7e4907be3d0`](https://huggingface.co/rhasspy/piper-voices/commit/0ca208afc2a2ee102b1e961e72e0a7e4907be3d0). ONNX-веса пользователь скачивает отдельно; в пакет включены их JSON-конфигурации, URL и контрольные суммы. Это не материалы собственного кода SubVo.

- [Kristin MODEL_CARD](https://huggingface.co/rhasspy/piper-voices/blob/0ca208afc2a2ee102b1e961e72e0a7e4907be3d0/en/en_US/kristin/medium/MODEL_CARD) указывает набор LibriVox и public domain.
- [Joe MODEL_CARD](https://huggingface.co/rhasspy/piper-voices/blob/0ca208afc2a2ee102b1e961e72e0a7e4907be3d0/en/en_US/joe/medium/MODEL_CARD) и [Mike MODEL_CARD](https://huggingface.co/rhasspy/piper-voices/blob/0ca208afc2a2ee102b1e961e72e0a7e4907be3d0/en/en_US/mike/medium/MODEL_CARD) указывают CC0 для OHF Voice Datasets и дообучение от CC0-модели rdh. Piper включает обе версии в [COMMERCIAL_USE.md](https://github.com/OHF-Voice/piper1-gpl/blob/main/docs/COMMERCIAL_USE.md).
- Для Joe и Mike опубликованные JSON требуют Piper 1.5-поведение с объединением пяти `vowel_clusters`. Текущий eSpeak WASM даёт фонемы `en-us`; SubVo сопоставляет кластеры с ID модели отдельным JS-адаптером. WASM не заменяется.

Текст [CC0-1.0](CC0-1.0.txt) уже входит в пакет. В карточках этих голосов нет отдельных файлов `LICENSE` или `NOTICE`. Piper [поясняет](https://github.com/OHF-Voice/piper1-gpl/blob/main/docs/LICENSING.md), что сам проект не лицензирует веса, а публичное поле `License` карточки относится к датасету; правовой статус модели как производного произведения не разрешён этим уведомлением. Сведения о согласиях записанных дикторов и полной истории исходных записей публичные документы не устанавливают. Контрольные суммы, размеры, поля конфигураций и точные карточки приведены в [MODEL_PROVENANCE.md](../MODEL_PROVENANCE.md) и [VOICE-LICENSE-AUDIT.md](VOICE-LICENSE-AUDIT.md).

## Украинская модель Piper

Ukrainian TTS Medium содержит Lada, Mykyta и Tetiana. [Карточка модели](https://huggingface.co/rhasspy/piper-voices/blob/f91ed70ea42ea6cd64ed84e69e1d005dade0b9d7/uk/uk_UA/ukrainian_tts/medium/MODEL_CARD) указывает CC0 для [Nabu Casa Voice Datasets](https://github.com/OHF-Voice/voice-datasets). Текст [CC0-1.0](CC0-1.0.txt) включён в пакет. Piper также указывает CC0 в [перечне лицензий](https://github.com/OHF-Voice/piper1-gpl/blob/main/docs/COMMERCIAL_USE.md). Подробности и контрольные суммы — в [MODEL_PROVENANCE.md](../MODEL_PROVENANCE.md). Веса скачиваются отдельно.
