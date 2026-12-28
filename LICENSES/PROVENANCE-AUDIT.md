# Историческая проверка происхождения прежних сторонних файлов

Проверка 19 декабря 2026 года. Результаты ниже относятся к прежней сборке
SubVo Local, использовавшей npm Piper WASM и прежние SVG. Они не описывают
текущий Piper runtime и не отменяют последующие проверки. Для нынешней сборки
см. [PIPER-SOURCE.md](PIPER-SOURCE.md), [SOURCE-AVAILABILITY.md](SOURCE-AVAILABILITY.md),
[GRAPHICS-PROVENANCE.md](GRAPHICS-PROVENANCE.md) и [VOICE-LICENSE-AUDIT.md](VOICE-LICENSE-AUDIT.md).
Совпадение с npm или Hugging Face подтверждает идентичность
поставленных байтов, но само по себе не доказывает происхождение исходников
или права на обучающие данные.

## Piper WASM и eSpeak-NG

[Метаданные npm 1.0.0](https://registry.npmjs.org/%40diffusionstudio%2fpiper-wasm/1.0.0)
указывают MIT и gitHead
[69522c832bd52d7c16389e9a8aee568065027689](https://github.com/diffusionstudio/piper-wasm/tree/69522c832bd52d7c16389e9a8aee568065027689).
Скачанный официальный tarball совпал с SHA-512 integrity реестра.
SHA-256 файлов внутри tarball и в node_modules совпали. Проверено также
содержимое dist/extension/vendor/piper.

| Файл build/ в npm | SHA-256 npm | Результат |
| --- | --- | --- |
| piper_phonemize.js | fef0c2fc442d24fdef5c7c7cc37d5da2314407640fe11ab1bfe347c723dff19b | node_modules совпадает; в dist ожидаемая замена фабрики |
| piper_phonemize.wasm | b777cd107a91d2bcc6a1ea46f2c26a662a7407394fe84589198aeaa83dd7a9d6 | npm, node_modules и dist совпадают |
| piper_phonemize.data | 29f1025eb23a5b5c192cd14a6efbce4509402ff265405072ee6f7d1a09b78f8c | npm, node_modules и dist совпадают |

В dist JS SHA-256 равен
47745314852b0fd16e21f9c91ebc2b4356b7720c86c6e94b1447443794fe9b.
SHA-256 результата замены «var createPiperPhonemize =» на
«globalThis.createPiperPhonemize =» совпал с dist. Замена выполняется
в scripts/build.mjs. Git blob SHA-1 трёх исходных npm-файлов совпали с деревом
указанного gitHead: JS 60f82ae8b6449973fff0b4ee73d0096912c8485b,
WASM a5cb3b51b11d9a52319841bf99701d42f2c62fb0,
DATA b193ff2a88bd16cd687b3117310a2613ad7749df.

[README сборки](https://github.com/diffusionstudio/piper-wasm/blob/69522c832bd52d7c16389e9a8aee568065027689/README.md)
описывает Emscripten 3.1.47, клонирование rhasspy/espeak-ng и
wide-video/piper-phonemize, предварительную компиляцию данных, правку wchar.h,
сгенерированного Makefile2 и speechWaveGenerator.cpp. Это рецепт из README,
версия фактически использованного компилятора и выполнение патчей независимо
не подтверждены. У репозитория оболочки два коммита, тегов нет. Второй
[коммит](https://github.com/diffusionstudio/piper-wasm/commit/022edba0455ef024574747e1134ef893f1d71b76)
добавляет package.json.

В [CMakeLists.txt](https://github.com/wide-video/piper-phonemize/blob/cfff8e52ebaea37c7e953ae2d06b174acb827ac4/CMakeLists.txt)
доступной ветки wide.video указан eSpeak-NG
[0f65aa301e0d6bae5e172cc74197d32a6182200f](https://github.com/rhasspy/espeak-ng/commit/0f65aa301e0d6bae5e172cc74197d32a6182200f)
для ExternalProject при отсутствии ESPEAK_NG_DIR. Это кандидат для библиотеки
в рецепте, а не доказанная ревизия бинарника. README оболочки не закрепляет
ревизию Piper Phonemize и отдельного клона eSpeak для предварительно загружаемых
данных. Журнал сборки и полный набор фактически применённых патчей не найдены.
У [wide-video/piper-wasm](https://github.com/wide-video/piper-wasm) есть
рецепт сборки и тег 0.0.0, но привязки его запуска к npm 1.0.0 не найдено.
Ревизию Piper, точные исходники WASM и соответствие данных исходникам установить
однозначно не удалось.

В JS присутствуют 494 записи предзагруженных файлов eSpeak, включая
/espeak-ng-data/lang/zle/ru и /espeak-ng-data/ru_dict. Их исходные ревизии
и полный состав прав на языковые данные не установлены. Отдельных файлов
license, copying или notice в списке предзагрузки не обнаружено.

Основной код [Piper Phonemize](https://github.com/wide-video/piper-phonemize/blob/cfff8e52ebaea37c7e953ae2d06b174acb827ac4/LICENSE.md)
имеет MIT. [eSpeak-NG](https://github.com/espeak-ng/espeak-ng#license-information)
использует GPL-3.0-or-later, с отдельными условиями для части файлов.
MIT в npm относится к оболочке и не заменяет GPL. Справочные тексты
COPYING.APACHE, COPYING.BSD2 и COPYING.UCD в LICENSES получены из
[форка eSpeak](https://github.com/rhasspy/espeak-ng/tree/8593723f10cfd9befd50de447f14bf0a9d2a14a4);
эта ревизия не доказана как источник бинарника.
Три справочных текста eSpeak также совпали по SHA-256 с файлами ревизии
0f65aa30 из CMake. Текст MIT Piper совпал с LICENSE.md ревизии cfff8e52
форка wide-video.

Соответствующий исходный код поставляемого WASM пока не установлен.
Для выпуска запросите у сопровождающего журнал сборки, commit ID, патчи и
исходные языковые данные. Если их нет, минимальный проверяемый путь — отдельно
собрать тот же интерфейс из закреплённых ревизий, зафиксировать Emscripten,
патчи, команды и хеши исходных данных, проверить фонемы и озвучку всех голосов.
Распространять такую сборку вместе с соответствующими исходниками по GPLv3 §6.
Замену runtime в рамках аудита не выполняли.

## ONNX Runtime Web

[Релиз v1.18.0](https://github.com/microsoft/onnxruntime/tree/45737400a2f3015c11f005ed7603611eaed306a6)
и [npm 1.18.0](https://registry.npmjs.org/onnxruntime-web/1.18.0).
SHA-512 архива совпал с integrity реестра. Оба файла совпали побайтово
в npm, node_modules и dist.

| npm dist/ и dist/extension/vendor/ort/ | SHA-256 |
| --- | --- |
| ort.min.js | 74945866728300a05746a37387ac48863a8be5cdc3760304b47d0136d7d0dc5b |
| ort-wasm-simd.wasm | f533b5f21790563d7556c611c3835ac65848ee326da2689aac54ed7d9cc8c6a4 |

[LICENSE](https://github.com/microsoft/onnxruntime/blob/v1.18.0/LICENSE) — MIT.
Локальные ONNX-RUNTIME-MIT.txt и ONNX-RUNTIME-THIRD-PARTY-NOTICES.txt
побайтово совпали с LICENSE и
[ThirdPartyNotices.txt](https://github.com/microsoft/onnxruntime/blob/v1.18.0/ThirdPartyNotices.txt).
Их SHA-256 соответственно
2f07c72751aed99790b8a4869cf2311df85a860b22ded05fa22803587a48922c и
10fc98a2f4d478e981813d594e23d7e31b0430e66501a658c1ecab2a226a4b52.

В самом ort.min.js сохранено уведомление long.js об Apache-2.0 и авторстве
Closure Library Authors и Daniel Wirtz / long.js Authors. Оно также дословно
сохранено в ONNX-LONG-JS-NOTICE.txt. Текст Apache-2.0 находится в LICENSES.
Полный ThirdPartyNotices относится ко всему upstream и содержит материалы
для разных сборок. Полный состав конкретного WASM по бинарнику не установлен.
Для уточнения нужен перечень зависимостей и журнал сборки именно этого артефакта.

## Голосовые модели

[Карточка rraaww/ru_piper](https://huggingface.co/rraaww/ru_piper) и API
каждой закреплённой ревизии указывают Apache-2.0. Веса были скачаны потоком
и проверены SHA-256 в памяти, на диск не сохранялись. Каждый вес содержит
63 516 201 байт и совпал с LFS SHA-256 и src/shared/protocol.js.
Веса не включены в ZIP, конфигурации включены.

| Голос | Ревизия | SHA-256 весов |
| --- | --- | --- |
| Igm3804 | [affecdce](https://huggingface.co/rraaww/ru_piper/tree/affecdceb9b2ff3e5e2f7bfdfe1461b7a617bcc0) | 083551f346303f76872eb5f1d324683ee6aa4e948f6cc28526a6c35aa60abb63 |
| April420 | [3077e02a](https://huggingface.co/rraaww/ru_piper/tree/3077e02a3c253db294b1b02dd6680d8296c7a348) | ad4d87a0c259a33d4afce03aa961e1f2c2d5c14ac769876729a91dab98184634 |
| Nara426 | [98356245](https://huggingface.co/rraaww/ru_piper/tree/98356245fb856caa2b972493f001cd68d3876178) | a312f04cab83449fad0b92a8ec4b50271be264dc28568f34a58a86431b691a09 |
| Kat580 | [98356245](https://huggingface.co/rraaww/ru_piper/tree/98356245fb856caa2b972493f001cd68d3876178) | 7d5de54a44bd6df461d1abf3a3c2ca9f31ad1eda7207112b29b399a4487205dc |

Конфигурации assets/model/ сравнивались с соответствующими файлами этих
ревизий. SHA-256 локальных файлов

| Конфигурация | SHA-256 | Сравнение |
| --- | --- | --- |
| ru_RU-igm3804-medium.onnx.json | 67f1ea8d21a2ddcb7cf60a4f60f8e35a613cc33f0378dff093a7aa8c2b85c13e | побайтово |
| ru_RU-april420-medium.onnx.json | f8acc866461195575dea7d15164ab4f6fd3965708d99542a97172d18fd2f707f | исходный JSON плюс один LF |
| ru_RU-nara426-medium.onnx.json | dd8369fc866268211807d119215033a4189113bc7384df34075e03c8bed1bb01 | побайтово |
| ru_RU-kat580-medium.onnx.json | dd8369fc866268211807d119215033a4189113bc7384df34075e03c8bed1bb01 | побайтово |

Удалённая конфигурация April420 имеет SHA-256
dd8369fc866268211807d119215033a4189113bc7384df34075e03c8bed1bb01.
В проверенных деревьях есть README.md с метаданными автора rraaww,
отдельных LICENSE, NOTICE или COPYING не найдено. Карточка ссылается на
[mitrokun/espeak-ng-data](https://github.com/mitrokun/espeak-ng-data).
Его README описывает изменённые русские правила и фонемы; в корне отдельной
лицензии не обнаружено. Это не доказывает включение этих данных в WASM SubVo
или использование конкретной ревизии при обучении каждой модели.
Не подтверждены права на все записи, обучающие данные и изменённые словари.
Для уточнения запросите у авторов весов и данных разрешения и точные версии
фонемизатора для обучения.

## Графика

assets/icons/settings.svg содержит 13 символов, popup/popup.html содержит
13 символов и повторяемые inline-крестики. В scripts/build.mjs PNG создаются
из пиксельной сетки программно. В доступной истории Git есть только начальный
снимок, более раннее происхождение иконок он не устанавливает.

Пути символов сравнивались с выбранными похожими иконками
[Lucide](https://github.com/lucide-icons/lucide/tree/800d7ece06c5849706e449a2de95437cdc769bf8/icons),
[Feather](https://github.com/feathericons/feather/tree/3dc050d97405062eba78aa57115c0a15c63abdaa/icons)
и [Tabler](https://github.com/tabler/tabler-icons/tree/62682a5124e8b38c14378f07d3410b9b59ecda65/icons/outline).
После нормализации пробелов найден один точный путь — i-chevron совпадает
с Lucide chevron-down. Такой простой путь не доказывает заимствование.
Сравнение не охватывает все версии наборов и геометрически эквивалентные
записи. Источник остальных символов не установлен. Права на графику следует
подтвердить у автора проекта. Лицензии наборов не приписываются иконкам
без подтверждения источника.

## Решение о выпуске

Хеши и метаданные подтверждены в указанных пределах. Для уверенного публичного
выпуска остаются соответствующие исходники GPL-компонентов, полный состав
вложенных данных/runtime и права на графику и обучающие данные. Наличие
лицензионных текстов само по себе эти вопросы не закрывает.
