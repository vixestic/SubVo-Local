# Уведомления о сторонних компонентах

Условия Vixestic распространяются на собственный код согласно
[SUBVO-LICENSING.md](SUBVO-LICENSING.md). Они не заменяют лицензии ниже.
Результаты сравнения файлов приведены в [PROVENANCE-AUDIT.md](PROVENANCE-AUDIT.md).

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
[соответствующие исходники](SUBVO-PIPER-CORRESPONDING-SOURCE.zip).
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


## Украинская модель Piper

Ukrainian TTS Medium содержит Lada, Mykyta и Tetiana. [Карточка модели](https://huggingface.co/rhasspy/piper-voices/blob/f91ed70ea42ea6cd64ed84e69e1d005dade0b9d7/uk/uk_UA/ukrainian_tts/medium/MODEL_CARD) указывает CC0 для [Nabu Casa Voice Datasets](https://github.com/OHF-Voice/voice-datasets). Текст [CC0-1.0](CC0-1.0.txt) включён в пакет. Piper также указывает CC0 в [перечне лицензий](https://github.com/OHF-Voice/piper1-gpl/blob/main/docs/COMMERCIAL_USE.md). Подробности и контрольные суммы — в [MODEL_PROVENANCE.md](../MODEL_PROVENANCE.md). Веса скачиваются отдельно.
