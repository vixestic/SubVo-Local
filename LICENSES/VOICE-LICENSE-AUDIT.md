# Аудит голосов

Повторная проверка карточек 2026-12-28: три закреплённые README rraaww/ru_piper
доступны и указывают Apache-2.0; закреплённая украинская карточка указывает
три диктора и CC0 в разделе Dataset; Kristin — public domain/LibriVox;
Joe и Mike — CC0/OHF Voice Datasets и дообучение от CC0 rdh.
Ссылки и ревизии перечислены ниже и в MODEL_PROVENANCE.md. У Piper поле
License карточки описывает набор записей и само по себе не является
новой лицензией на веса от проекта Piper. Это не отменяет отдельного
заявления Apache-2.0 владельца русских файлов. Независимые права на каждую
обучающую запись/голос не проверены; отсутствие подтверждений не доказывает
нарушение. Весовые ONNX в этой повторной проверке не скачивались.

Проверены файлы трёх закреплённых ревизий rraaww/ru_piper.
Все четыре ONNX скачаны и их SHA-256 совпал с реестром.
SHA-256 локальных JSON приведены ниже. Размер каждого ONNX 63 516 201 байт.

| Голос | Ревизия и карточка | SHA-256 ONNX | SHA-256 локального JSON |
| --- | --- | --- | --- |
| Igm3804 | [affecdce](https://huggingface.co/rraaww/ru_piper/tree/affecdceb9b2ff3e5e2f7bfdfe1461b7a617bcc0) | 083551f346303f76872eb5f1d324683ee6aa4e948f6cc28526a6c35aa60abb63 | 67f1ea8d21a2ddcb7cf60a4f60f8e35a613cc33f0378dff093a7aa8c2b85c13e |
| April420 | [3077e02a](https://huggingface.co/rraaww/ru_piper/tree/3077e02a3c253db294b1b02dd6680d8296c7a348) | ad4d87a0c259a33d4afce03aa961e1f2c2d5c14ac769876729a91dab98184634 | f8acc866461195575dea7d15164ab4f6fd3965708d99542a97172d18fd2f707f |
| Nara426 | [98356245](https://huggingface.co/rraaww/ru_piper/tree/98356245fb856caa2b972493f001cd68d3876178) | a312f04cab83449fad0b92a8ec4b50271be264dc28568f34a58a86431b691a09 | dd8369fc866268211807d119215033a4189113bc7384df34075e03c8bed1bb01 |
| Kat580 | [98356245](https://huggingface.co/rraaww/ru_piper/tree/98356245fb856caa2b972493f001cd68d3876178) | 7d5de54a44bd6df461d1abf3a3c2ca9f31ad1eda7207112b29b399a4487205dc | dd8369fc866268211807d119215033a4189113bc7384df34075e03c8bed1bb01 |

Все четыре — требуется уточнение происхождения обучающих данных.
Карточки объявляют Apache-2.0 для файлов моделей. Igm, Nara и Kat JSON
совпадают побайтово. У April удалённый JSON имеет SHA-256
dd8369fc866268211807d119215033a4189113bc7384df34075e03c8bed1bb01,
локальный содержит дополнительный LF, значения JSON совпадают.

Карточки сообщают об обучении на записях, для igm упоминаются два часа,
и ссылаются на [словарь автора](https://github.com/mitrokun/espeak-ng-data).
Публичные сведения не устанавливают конкретные записи и согласия дикторов
для каждого голоса. Репозиторий словаря не имеет обнаруженной общей лицензии
в метаданных GitHub. Это не доказывает нарушение и не отменяет заявленную
лицензию файлов моделей. Права на записи, личность и голос человека могут
регулироваться отдельно и зависят от юрисдикции.

[Apache-2.0](https://www.apache.org/licenses/LICENSE-2.0) допускает личное
и коммерческое использование, копирование, распространение и изменения,
включая закрытые и открытые проекты. При распространении приложите лицензию,
сохраните применимые уведомления об авторстве, патентах и товарных знаках,
отметьте изменённые файлы. Если upstream содержит NOTICE, сохраните применимые
уведомления. В проверенных деревьях отдельный NOTICE не найден.
Права на товарные знаки автоматически не предоставляются.

Веса загружаются отдельно с Hugging Face. Для распространения вместе с
расширением приложите Apache-2.0, этот документ и исходные уведомления.
Конфигурация April420 отличается завершающим LF. Остальные конфигурации
совпадают побайтово.

Вопрос автору при желании — можете ли вы уточнить источники записей и
условия использования голосов и словарей для каждой из четырёх моделей,
включая коммерческое распространение весов?

## Английские голоса

Три отдельные voice ID указывают на три ONNX-файла из одной закреплённой
ревизии [`rhasspy/piper-voices@0ca208afc2a2ee102b1e961e72e0a7e4907be3d0`](https://huggingface.co/rhasspy/piper-voices/commit/0ca208afc2a2ee102b1e961e72e0a7e4907be3d0). Размеры и контрольные суммы ONNX видны в Xet-метаданных Hugging Face, а JSON-конфигурации загружены по тем же закреплённым URL и локально проверены по размеру и SHA-256.

| Модель | Карточка / сведения о данных | Лицензия, заявленная источниками | Проверенный локальный JSON |
| --- | --- | --- | --- |
| Kristin | [MODEL_CARD](https://huggingface.co/rhasspy/piper-voices/blob/0ca208afc2a2ee102b1e961e72e0a7e4907be3d0/en/en_US/kristin/medium/MODEL_CARD): один голос, English US, 22 050 Гц; обучена с нуля на наборе LibriVox. | Public domain по карточке. | 4 968 байт; `5681426d4aead22195de70531eeeeddb46493cfaffc5764b2ea3db73428b651c` |
| Joe | [MODEL_CARD](https://huggingface.co/rhasspy/piper-voices/blob/0ca208afc2a2ee102b1e961e72e0a7e4907be3d0/en/en_US/joe/medium/MODEL_CARD): English US, 22 050 Гц; OHF Voice Datasets, затем fine-tune от rdh (CC0). | CC0 для цепочки по [Piper COMMERCIAL_USE.md](https://github.com/OHF-Voice/piper1-gpl/blob/main/docs/COMMERCIAL_USE.md). | 6 284 байта; `9b91a652090ffa8a49e36569afa9acc8ead2b3a22a950e8e6ca11914f3e85d56` |
| Mike | [MODEL_CARD](https://huggingface.co/rhasspy/piper-voices/blob/0ca208afc2a2ee102b1e961e72e0a7e4907be3d0/en/en_US/mike/medium/MODEL_CARD): English US, 22 050 Гц; OHF Voice Datasets, затем fine-tune от rdh (CC0). | CC0 для цепочки по [Piper COMMERCIAL_USE.md](https://github.com/OHF-Voice/piper1-gpl/blob/main/docs/COMMERCIAL_USE.md). | 6 282 байта; `8c6e040667a91624501e4b30c460ef389ad3c995164788c89dd9522151ecbc4c` |

Исходные карточки перечисляют метаданные обучения, но не устанавливают публично
для каждой записи личность диктора, форму согласия и все возможные права на
человеческий голос. Это не является доказательством нарушения; это граница
публично проверяемых сведений. [Piper LICENSING.md](https://github.com/OHF-Voice/piper1-gpl/blob/main/docs/LICENSING.md)
также предупреждает, что связь обученной модели с правами на обучающую запись
не получила универсального юридического разрешения.

Joe и Mike указывают `piper_version: 1.5.0` и пять объединяемых
`vowel_clusters`. Текущий фонемизатор SubVo проверен на `en` и `en-us`; до
ONNX передаются ID, собранные по этим кластерам и их `phoneme_id_map`.
Kristin указывает `piper_version: 1.0.0` и не требует кластерного слияния.
Эти версии — поля конкретных конфигураций моделей, не версия собственного
runtime SubVo.

## Ukrainian TTS Medium

[Lada, Mykyta и Tetiana](https://huggingface.co/rhasspy/piper-voices/blob/f91ed70ea42ea6cd64ed84e69e1d005dade0b9d7/uk/uk_UA/ukrainian_tts/medium/MODEL_CARD) — три диктора одной модели. Карточка указывает CC0 для набора [Nabu Casa Voice Datasets](https://github.com/OHF-Voice/voice-datasets); [перечень Piper](https://github.com/OHF-Voice/piper1-gpl/blob/main/docs/COMMERCIAL_USE.md) также указывает CC0 для модели. Отдельные согласия дикторов независимо не проверены. Размеры, ревизия и SHA-256 приведены в [MODEL_PROVENANCE.md](../MODEL_PROVENANCE.md).
