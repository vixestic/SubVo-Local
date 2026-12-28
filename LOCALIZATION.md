# Локализация SubVo Local

Интерфейс использует `src/shared/i18n.js` и три словаря `src/shared/locales/{ru,uk,en}.js`. Словари включаются esbuild в локальный пакет. Сетевых запросов для перевода нет. Ключи `mNNN` (динамические сообщения) и `hNNN` (HTML) закреплены за значением; их нельзя перенумеровывать. Новым сообщениям можно давать именованные ключи. Параметры именуются одинаково во всех переводах.

`uiLanguage` хранится отдельным ключом `chrome.storage.local`, вне настроек озвучки. Корректный сохранённый выбор имеет приоритет над локалью браузера. Если выбора ещё нет, popup использует `chrome.i18n.getUILanguage()` (а при недоступности API — `navigator.language`): `ru` и региональные варианты выбирают RU, `uk` — UK, `en` — EN; отсутствующая или неподдерживаемая локаль выбирает EN. Первый выбор сохраняется отдельно. Если чтение/запись хранилища завершается ошибкой, popup остаётся на определённой локали браузера, показывает существующее сообщение об ошибке и не заменяет недоступные настройки.

Описание расширения в `manifest.json` локализуется независимо от ручного выбора языка popup. Браузер ищет перевод для своей UI-локали, затем для базового языка без региона, затем использует `default_locale: "en"`. Локализованные описания находятся в `_locales/en/messages.json`, `_locales/uk/messages.json` и `_locales/ru/messages.json`; `scripts/build.mjs` копирует их все в пакет. Переключатель popup хранит собственный `uiLanguage` и не меняет описание в менеджере расширений.

Целевые браузеры — Chrome, Microsoft Edge и Opera GX. Эта запись описывает намеренные цели, но сама по себе не подтверждает ручную проверку в них.

Статический HTML помечен `data-i18n` и `data-i18n-title/aria-label/placeholder`. При выборе языка обновляются HTML, атрибуты, динамические состояния, числовое форматирование и локальные ссылки на политику. Заголовок кнопки языка расположен между About и Telegram. В модальном согласии есть отдельный native select. Управление меню: стрелки, Home/End, Enter/Space, Escape с возвратом фокуса; Tab закрывает меню.

Фоновые модули отправляют строки протокола `@subvo-ui:{key,params}` через `src/shared/ui-message.js`. Это стабильные ключи, а не перевод русских фраз поиском и заменой. Popup переводит их только при отображении. Неожиданные ошибки получают понятный общий перевод; техническая причина остаётся в подробностях. Offscreen не читает chrome.storage. Выбор языка не отправляется в Piper и не перезапускает сессию.

`Intl.NumberFormat`, `Intl.PluralRules` и `Intl.DisplayNames` используют выбранную локаль. `languageCode` моделей определяет группы, `getVoicePreviewText` сохраняет язык самой модели. Названия/пол голосов переведены только в слое отображения; реестр, ID, speakerId, файлы, параметры, URL, SHA-256 и порядок не менялись.

Русская политика `PRIVACY.md` сохранена. Переводы — `PRIVACY.uk.md`, `PRIVACY.en.md`; все три с UTF-8 BOM включены в сборку и открываются локально. Условия LICENSE, §7 и сторонних лицензий не переводились и не менялись. About поясняет язык оригиналов юридических документов. Описание manifest теперь использует `_locales`, независимо от ручного переключателя popup. Переводы карточки Chrome Web Store заполняются отдельно в Dashboard.

## Области, намеренно исключённые из перевода

- Бренд, имена голосов, пользовательские имена файлов, названия видео, содержимое субтитров и экспорта.
- Регистрационные метаданные моделей, примеры предпрослушивания, фонемы и их ID, таблицы преобразования речи в piper-text и словари parser.
- Метки дорожек, полученные от YouTube, и прежние технические значения fallback-имени файла/дорожки в content bridge: они используются в экспорте и сохраняются как данные. Локализованы описание источника и названия языков в UI.
- Низкоуровневые сообщения Emscripten/ONNX/браузера. Основное уведомление локализовано, исходная причина может быть показана в подробностях.
- Русские имена цветов в старой таблице темы являются совместимыми метаданными; UI берёт подписи из `accent.*`.
- Обоснование Offscreen API показывается браузером и остаётся техническим служебным текстом.

## Инвентаризация ключей

Проверены popup, его помощники, service worker, content bridge/controller, восстановление сессий, offscreen и оба worker, parser/subtitle-file/captions, export/subtitles, audio-context-gate, piper-text (только исключение), piper-phoneme-ids (только исключения). Источники ниже показывают первоначальную область сообщения. Часть ключей общая для нескольких контекстов.

| Ключ | Русский текст | Источник |
|---|---|---|
| `m003` | Для SRT и WebVTT временные метки обязательны. | `popup/popup.js` |
| `m004` | Добавлять временные метки в TXT и JSON. | `popup/popup.js` |
| `m005` | Громкость видео во время речи Piper | `popup/popup.js` |
| `m006` | Приглушение выключено. Включите его в настройках. | `popup/popup.js` |
| `m007` | Подробнее | `popup/popup.js` |
| `m008` | Не удалось перезагрузить страницу YouTube. | `popup/popup.js` |
| `m010` |  МБ | `popup/popup.js`, `src/popup/model-menu.js` |
| `m011` |  КБ | `popup/popup.js`, `src/popup/model-menu.js` |
| `m012` | Доступно | `popup/popup.js` |
| `m013` | Недоступно | `popup/popup.js` |
| `m014` | Модель готова | `popup/popup.js` |
| `m015` | Загрузка модели | `popup/popup.js` |
| `m016` | Ошибка модели | `popup/popup.js` |
| `m017` | Модель не загружена | `popup/popup.js` |
| `m018` | Ошибка загрузки | `popup/popup.js`, `src/popup/model-menu.js` |
| `m019` | Сначала выберите другой голос и остановите его использование | `popup/popup.js` |
| `m020` | Удалить модель {p0} | `popup/popup.js` |
| `m021` | Загрузить модель {p0} | `popup/popup.js` |
| `m023` | Русские | `popup/popup.js` |
| `m024` | Украинские | `popup/popup.js` |
| `m025` | Английские | `popup/popup.js` |
| `m027` | Удалить модель {p0} | `popup/popup.js` |
| `m028` | Загрузить модель {p0} | `popup/popup.js` |
| `m029` | Сначала загрузите выбранную модель Piper. | `popup/popup.js` |
| `m030` | Сначала выберите другую модель Piper, затем удалите эту. | `popup/popup.js`, `src/background/service-worker.js` |
| `m031` | Действие не выполнено. | `popup/popup.js` |
| `m032` | Не удалось удалить файлы модели. Остановите её использование и повторите попытку. | `popup/popup.js` |
| `m033` | Не удалось выполнить действие с моделью. Повторите попытку. | `popup/popup.js` |
| `m034` | Ожидание данных | `popup/popup.js` |
| `m035` | Файл | `popup/popup.js` |
| `m036` | Получение… | `popup/popup.js` |
| `m037` | Нет данных | `popup/popup.js` |
| `m038` | Подготовка… | `popup/popup.js` |
| `m040` | Ожидание видео | `popup/popup.js` |
| `m041` | Нет активной реплики | `popup/popup.js` |
| `m042` | Получаются и обрабатываются | `popup/popup.js` |
| `m043` | Готовы | `popup/popup.js` |
| `m044` | Подготавливаются | `popup/popup.js` |
| `m045` | Файл пока не готов | `popup/popup.js` |
| `m046` | Ожидается дорожка YouTube | `popup/popup.js` |
| `m047` | Проверка состояния модели заняла слишком долго. Откройте список голосов, чтобы повторить проверку. | `popup/popup.js` |
| `m048` | Не удалось проверить состояние модели. | `popup/popup.js` |
| `m049` | Включена | `popup/popup.js` |
| `m050` | Выключена | `popup/popup.js` |
| `m051` | Выключить озвучку | `popup/popup.js` |
| `m052` | Включить озвучку | `popup/popup.js` |
| `m053` | YouTube не подключён | `popup/popup.js` |
| `m054` | Откройте youtube.com/watch | `popup/popup.js` |
| `m055` | {p0} из {p1} | `popup/popup.js` |
| `m056` | Нет связи | `popup/popup.js` |
| `m057` | Загрузка | `popup/popup.js` |
| `m058` | Готово: {p0} | `popup/popup.js` |
| `m059` | Ошибка | `popup/popup.js` |
| `m060` | Ожидание | `popup/popup.js` |
| `m061` | Выбранная дорожка | `popup/popup.js` |
| `m062` | Текущий источник — YouTube | `popup/popup.js` |
| `m063` | Переключить на субтитры YouTube | `popup/popup.js` |
| `m064` | Использовать файл «{p0}» | `popup/popup.js` |
| `m065` | Сначала загрузите файл SRT или VTT | `popup/popup.js` |
| `m066` | Заменить | `popup/popup.js` |
| `m067` | Загрузить | `popup/popup.js`, `src/popup/model-menu.js` |
| `m068` | Заменить файл субтитров | `popup/popup.js` |
| `m069` | Загрузить файл субтитров SRT или VTT | `popup/popup.js` |
| `m070` | Файл не выбран (SRT, VTT) | `popup/popup.js` |
| `m071` | YouTube · Автоопределение | `popup/popup.js` |
| `m072` | Экспорт субтитров из файла {p0} | `popup/popup.js` |
| `m073` | Экспорт субтитров YouTube | `popup/popup.js` |
| `m074` | Воспроизводится проверочная фраза | `popup/popup.js` |
| `m075` | Прослушать выбранный голос | `popup/popup.js` |
| `m076` | Сейчас звучит проверочная фраза | `popup/popup.js` |
| `m078` | Сначала загрузите модель выбранного голоса | `popup/popup.js` |
| `m079` | Свернуть | `popup/popup.js` |
| `m081` | Не удалось связаться со вкладкой. Откройте видео YouTube. | `popup/popup.js` |
| `m082` | Не удалось воспроизвести проверочную фразу. | `popup/popup.js`, `src/content/youtube-content.js`, `src/offscreen/offscreen.js` |
| `m083` | Не удалось воспроизвести выбранный голос. | `popup/popup.js` |
| `m084` | Файл субтитров | `popup/popup.js` |
| `m086` | Подготавливаем файл… | `popup/popup.js` |
| `m087` | Не удалось получить выбранную дорожку. | `popup/popup.js` |
| `m088` | Скачивание субтитров начато. | `popup/popup.js` |
| `m089` | Не удалось скачать субтитры. | `popup/popup.js` |
| `m091` | Не удалось переключить источник субтитров. | `popup/popup.js` |
| `m092` | Выбраны субтитры из файла. | `popup/popup.js` |
| `m093` | Выбраны субтитры YouTube. | `popup/popup.js` |
| `m095` | Откройте видео YouTube перед выбором файла. | `popup/popup.js` |
| `m096` | Проверяем файл субтитров… | `popup/popup.js` |
| `m097` | Поддерживаются только файлы SRT и VTT. | `popup/popup.js`, `src/parser/subtitle-file.js` |
| `m098` | Файл слишком большой. Максимальный размер — 5 МБ. | `popup/popup.js`, `src/parser/subtitle-file.js` |
| `m099` | Не удалось загрузить файл субтитров. | `popup/popup.js` |
| `m100` | Файл субтитров загружен. | `popup/popup.js` |
| `m101` | Не удалось прочитать файл субтитров. Попробуйте выбрать файл ещё раз. | `popup/popup.js` |
| `m102` | Не удалось передать файл расширению. Проверьте подключение к YouTube. | `popup/popup.js` |
| `m104` | Текущий браузер не поддерживает сохранение субтитров | `popup/popup.js` |
| `m105` | Не удалось сохранить согласие. Проверьте хранилище расширения и повторите. | `popup/popup.js` |
| `m106` | Отозвать согласие? SubVo остановит озвучку и удалит текущие данные субтитров и временную запись сессии. | `popup/popup.js` |
| `m107` | Не удалось отозвать согласие. | `popup/popup.js` |
| `m108` | Повторите действие. | `popup/popup.js` |
| `m109` | Сбросить настройки к значениям по умолчанию? | `popup/popup.js` |
| `m112` | Недостаточно места для загрузки модели. | `src/popup/model-menu.js` |
| `m113` | Файл модели не прошёл проверку. Загрузите его ещё раз. | `src/popup/model-menu.js` |
| `m114` | Не удалось загрузить модель. Проверьте соединение и повторите попытку. | `src/popup/model-menu.js` |
| `m115` | Запускаем действие… | `src/popup/model-menu.js` |
| `m116` | Загрузка · {p0} | `src/popup/model-menu.js` |
| `m117` | Проверка · {p0} / {p1} | `src/popup/model-menu.js` |
| `m118` | Проверяем полученные данные… | `src/popup/model-menu.js` |
| `m119` | {p0} · выберите другой голос перед удалением | `src/popup/model-menu.js` |
| `m120` | Удалить | `src/popup/model-menu.js` |
| `m123` | Повторить | `src/popup/model-menu.js` |
| `m124` | Проверяем модель… | `src/popup/model-menu.js` |
| `m126` | Перезагрузите вкладку YouTube, чтобы применить обновление. | `src/popup/status-message.js` |
| `m127` | Откройте страницу видео YouTube. | `src/popup/status-message.js` |
| `m128` | Не удалось подключиться к YouTube. Перезагрузите вкладку. | `src/popup/status-message.js` |
| `m129` | Восстанавливаем озвучку этого видео… | `src/popup/status-message.js` |
| `m130` | Не удалось подготовить голос Piper. Повторите загрузку модели. | `src/popup/status-message.js` |
| `m131` | Для работы SubVo нужно подтвердить описанную обработку данных. | `src/popup/status-message.js`, `src/shared/data-consent.js` |
| `m132` | Подключаемся к текущей вкладке… | `src/popup/status-message.js` |
| `m133` | Откройте видео YouTube, чтобы начать. | `src/popup/status-message.js` |
| `m134` | Чтобы получить включённую дорожку, выполните | `src/popup/status-message.js` |
| `m135` | Включите субтитры в плеере YouTube и дождитесь загрузки дорожки. | `src/popup/status-message.js` |
| `m136` | Загрузите и выберите файл субтитров для этого видео. | `src/popup/status-message.js` |
| `m137` | Выберите дорожку YouTube и дождитесь загрузки её данных. | `src/popup/status-message.js` |
| `m138` | Загрузите локальную модель Piper, чтобы начать озвучку. | `src/popup/status-message.js` |
| `m139` | Получаем данные выбранной дорожки… | `src/popup/status-message.js` |
| `m140` | Воспроизводится проверочная фраза. | `src/popup/status-message.js` |
| `m141` | Загружаем голос Piper… | `src/popup/status-message.js` |
| `m142` | Проверяем готовность голоса Piper… | `src/popup/status-message.js` |
| `m143` | Видео на паузе. Озвучка продолжится после нажатия Play. | `src/popup/status-message.js` |
| `m144` | Готовим ближайшие фразы для озвучки… | `src/popup/status-message.js` |
| `m145` | Озвучка отстаёт от видео. | `src/popup/status-message.js` |
| `m146` | Озвучка работает. | `src/popup/status-message.js` |
| `m147` | Субтитры готовы. Включите озвучку, когда будете готовы. | `src/popup/status-message.js` |
| `m148` | Проверка состояния модели заняла слишком долго. | `src/popup/model-state-request.js` |
| `m149` | Браузер не предоставляет ни Offscreen API, ни создание фоновой страницы расширения. | `src/background/service-worker.js` |
| `m150` | Фоновая страница Piper открылась, но не ответила. Проверьте ошибки расширения и повторите запуск. | `src/background/service-worker.js` |
| `m152` |  Ошибка Offscreen API:  | `src/background/service-worker.js` |
| `m153` | Не удалось запустить локальный Piper:  | `src/background/service-worker.js` |
| `m154` | Не удалось получить состояние расширения с этой вкладки YouTube. Перезагрузите её и повторите. | `src/background/service-worker.js` |
| `m155` | Текущая вкладка использует старую версию SubVo. Перезагрузите страницу YouTube, чтобы применить обновление. | `src/background/service-worker.js` |
| `m156` | Content-script не подключился к YouTube. Перезагрузите вкладку после установки или обновления расширения. | `src/background/service-worker.js` |
| `m157` | Эта вкладка не является youtube.com. Откройте страницу видео YouTube. | `src/background/service-worker.js` |
| `m158` | Перезагрузить можно только открытую страницу видео YouTube. | `src/background/service-worker.js` |
| `m159` | Состояние видео изменилось. Перезагрузка не выполнена. | `src/background/service-worker.js` |
| `m160` | Не удалось проверить или перезагрузить страницу видео YouTube. | `src/background/service-worker.js` |
| `m161` | Откройте видео YouTube с распознанными субтитрами. | `src/background/service-worker.js` |
| `m162` | Не удалось получить дорожку со страницы. Обновите вкладку YouTube и повторите. | `src/background/service-worker.js` |
| `m163` | Откройте видео YouTube перед выбором источника субтитров. | `src/background/service-worker.js` |
| `m164` | Не удалось связаться со страницей YouTube. Обновите вкладку и повторите. | `src/background/service-worker.js` |
| `m165` | Откройте видео YouTube, чтобы проверить выбранный голос. | `src/background/service-worker.js` |
| `m166` | Не удалось начать проверку голоса. | `src/background/service-worker.js`, `src/content/youtube-content.js`, `src/offscreen/offscreen.js` |
| `m168` | Откройте YouTube в активной вкладке. | `src/background/service-worker.js` |
| `m169` | Content-script не ответил. Перезагрузите вкладку YouTube и повторите действие. | `src/background/service-worker.js` |
| `m172` | Не удалось связаться с Piper. | `src/background/service-worker.js` |
| `m173` | Не удалось обновить SubVo Local. | `src/content/youtube-content.js` |
| `m174` | Не подключился скрипт чтения дорожки YouTube. Обновите страницу видео и проверьте ошибки расширения. | `src/content/youtube-content.js` |
| `m175` | Не удалось связаться с фоновым модулем расширения. | `src/content/youtube-content.js` |
| `m177` | Проверка голоса отменена. | `src/content/youtube-content.js`, `src/offscreen/offscreen.js` |
| `m178` | Проверка другого голоса уже выполняется. | `src/content/youtube-content.js`, `src/offscreen/offscreen.js` |
| `m179` | Для проверки голоса откройте видео YouTube. | `src/content/youtube-content.js` |
| `m180` | Не удалось проверить модель Piper. | `src/content/youtube-content.js` |
| `m182` | Модель выбранного голоса не загружена. Нажмите «Загрузить» в блоке «Озвучка». | `src/content/youtube-content.js`, `src/offscreen/offscreen.js` |
| `m183` | Видео изменилось до начала проверки голоса. | `src/content/youtube-content.js` |
| `m184` | Проверка голоса остановлена по тайм-ауту. | `src/content/youtube-content.js`, `src/offscreen/offscreen.js` |
| `m188` | Сначала включите субтитры и дождитесь, пока SubVo распознает выбранную дорожку. | `src/content/youtube-content.js` |
| `m189` | В выбранной дорожке пока нет фраз для скачивания. | `src/content/youtube-content.js`, `src/export/subtitles.js` |
| `m190` | Озвучка перенесена в другую вкладку YouTube. | `src/content/youtube-content.js` |
| `m191` | Не удалось подготовить речь Piper. | `src/content/youtube-content.js` |
| `m192` | Не удалось применить настройки к текущей очереди. | `src/content/youtube-content.js` |
| `m194` | Видео изменилось во время переключения источника. | `src/content/youtube-content.js` |
| `m195` | Не удалось остановить очередь озвучки. | `src/content/youtube-content.js` |
| `m196` | Не удалось переключить субтитры. Прежний источник сохранён. | `src/content/youtube-content.js` |
| `m197` | Откройте видео YouTube перед загрузкой субтитров. | `src/content/youtube-content.js` |
| `m198` | Видео изменилось. Выберите файл ещё раз для текущего ролика. | `src/content/youtube-content.js` |
| `m199` | В файле не найдено пригодных для озвучивания реплик. | `src/content/youtube-content.js` |
| `m202` | Видео изменилось во время проверки. Загрузите файл ещё раз. | `src/content/youtube-content.js` |
| `m203` | Загружен файл «{p0}». Найдено фраз: {p1}. | `src/content/youtube-content.js` |
| `m204` | Файл «{p0}» загружен. Длительность видео пока неизвестна, поэтому совместимость таймкодов не проверена. | `src/content/youtube-content.js` |
| `m205` | Не удалось подготовить субтитры. | `src/content/youtube-content.js` |
| `m206` | Не удалось сохранить субтитры для обновления страницы. Текущий файл продолжит работать. | `src/content/youtube-content.js` |
| `m207` | Не удалось восстановить сохранённые субтитры. Выберите файл заново. | `src/content/youtube-content.js` |
| `m208` | Не удалось восстановить файл субтитров. Выберите файл заново. | `src/content/youtube-content.js` |
| `m209` | Файл восстановлен, но не удалось выбрать его для озвучки. | `src/content/youtube-content.js` |
| `m210` | Проверка остановлена: открылось другое видео. | `src/content/youtube-content.js` |
| `m212` | Не удалось разобрать ответ субтитров YouTube. Возможно, формат повреждён или не поддерживается. | `src/content/youtube-content.js` |
| `m215` | Откройте видео YouTube в формате youtube.com/watch. | `src/content/youtube-content.js` |
| `m216` | Загрузите корректный файл субтитров для этого видео. | `src/content/youtube-content.js` |
| `m217` | Дорожка YouTube ещё загружается. Подождите завершения загрузки. | `src/content/youtube-content.js` |
| `m218` | Сначала выберите дорожку в YouTube и дождитесь загрузки её данных. | `src/content/youtube-content.js` |
| `m219` | Не удалось запустить очередь Piper. | `src/content/youtube-content.js` |
| `m221` | Не удалось сбросить очередь Piper. | `src/content/youtube-content.js` |
| `m223` | Не удалось передать фразы в очередь Piper. | `src/content/youtube-content.js` |
| `m225` | Не удалось сохранить готовую очередь после перемотки. | `src/content/youtube-content.js` |
| `m227` | Не удалось применить позицию перемотки. | `src/content/youtube-content.js` |
| `m229` | Видео завершено. | `src/content/youtube-content.js` |
| `m230` | YouTube не смог воспроизвести видео. Проверьте подключение и попробуйте снова. | `src/content/youtube-content.js` |
| `m231` | Аудиоконтекст Piper перезапустился. Очередь восстанавливается с текущей позиции. | `src/content/youtube-content.js` |
| `m232` | Не удалось передать состояние видео в Piper. | `src/content/youtube-content.js` |
| `m234` | Браузер заблокировал продолжение видео. Нажмите Play в плеере. | `src/content/youtube-content.js` |
| `m235` | Не удалось продолжить видео. Нажмите Play в плеере. | `src/content/youtube-content.js` |
| `m236` | Вкладка закрыта. | `src/content/youtube-content.js` |
| `m237` | YouTube временно ограничил запрос субтитров (HTTP 429). Повторите позже. | `src/content/timed-text.js` |
| `m238` | YouTube вернул ошибку HTTP {p0} при загрузке субтитров. | `src/content/timed-text.js` |
| `m239` | YouTube вернул страницу ошибки вместо данных субтитров. | `src/content/timed-text.js` |
| `m240` | Ответ субтитров YouTube слишком большой для обработки. | `src/content/timed-text.js` |
| `m241` | Формат ответа YouTube с субтитрами не поддерживается. | `src/content/timed-text.js`, `src/parser/captions.js` |
| `m242` | В ответе выбранной дорожки пока недостаточно корректных фраз. | `src/content/timed-text.js` |
| `m243` | Ответ YouTube получен, но в нём не найдено корректных фраз субтитров. | `src/content/timed-text.js` |
| `m244` | Загрузка выбранной дорожки была прервана. Выберите её ещё раз. | `src/content/timed-text.js` |
| `m245` | Не удалось загрузить субтитры от YouTube. Проверьте соединение и повторите. | `src/content/timed-text.js` |
| `m246` | Загрузка модели отменена. | `src/offscreen/offscreen.js` |
| `m247` | Недостаточно места для загрузки модели Piper. | `src/offscreen/offscreen.js` |
| `m248` | Piper не смог подготовить фразу. Выключите и снова включите озвучку. | `src/offscreen/offscreen.js` |
| `m249` | Не удалось проверить согласие на обработку данных. Загрузка модели не начата. Повторите действие. | `src/offscreen/offscreen.js` |
| `m250` | Offscreen-контекст Piper потерял сессию. Она будет восстановлена с текущей позиции. | `src/offscreen/offscreen.js` |
| `m251` | Контрольная сумма сохранённой модели не совпала. Повторите загрузку. | `src/offscreen/offscreen.js` |
| `m252` | Дождитесь завершения удаления модели и повторите загрузку. | `src/offscreen/offscreen.js` |
| `m254` | Неизвестная модель Piper. | `src/offscreen/offscreen.js` |
| `m255` | Удаление этой модели уже выполняется. | `src/offscreen/offscreen.js` |
| `m256` | Дождитесь завершения загрузки модели. | `src/offscreen/offscreen.js` |
| `m257` | Эта модель используется озвучкой. Выберите другой голос и остановите её перед удалением. | `src/offscreen/offscreen.js` |
| `m258` | Не удалось удалить файлы модели. Закройте озвучку и повторите попытку. | `src/offscreen/offscreen.js` |
| `m259` | Сервер модели Piper не ответил. Проверьте интернет и повторите загрузку. | `src/offscreen/offscreen.js` |
| `m260` | Размер модели на сервере изменился. Загрузка остановлена для проверки. | `src/offscreen/offscreen.js` |
| `m261` | Получен файл больше ожидаемого размера. | `src/offscreen/offscreen.js` |
| `m262` | Загруженный файл неполный. Повторите загрузку модели. | `src/offscreen/offscreen.js` |
| `m263` | Контрольная сумма не совпала. Повторите загрузку модели. | `src/offscreen/offscreen.js` |
| `m264` | Не удалось подготовить выбранный голос. | `src/offscreen/offscreen.js` |
| `m265` | Поколение перемотки некорректно. | `src/offscreen/offscreen.js` |
| `m266` | Сессия озвучки уже изменилась. | `src/offscreen/offscreen.js` |
| `m267` | Очередь получила некорректную реплику субтитров. | `src/offscreen/offscreen.js` |
| `m268` | Не удалось приостановить озвучку. | `src/offscreen/offscreen.js` |
| `m269` | Не удалось продолжить озвучку. | `src/offscreen/offscreen.js` |
| `m270` | Модель удаляется. Повторите запуск озвучки через мгновение. | `src/offscreen/offscreen.js` |
| `m271` | Сначала дождитесь применения выбранного голоса к текущему видео. | `src/offscreen/offscreen.js` |
| `m273` | Дождитесь завершения текущей фразы перед сменой модели Piper. | `src/offscreen/offscreen.js` |
| `m274` | Ошибка рабочего процесса Piper. | `src/offscreen/offscreen.js` |
| `m277` | Модель удаляется. Повторите проверку через мгновение. | `src/offscreen/offscreen.js` |
| `m284` | Текущая фраза Piper не завершила подготовку. Повторите проверку. | `src/offscreen/offscreen.js` |
| `m287` | Piper вернул пустой или слишком большой аудиофайл для проверки. | `src/offscreen/offscreen.js` |
| `m288` | Браузер не разрешил звук проверки. | `src/offscreen/offscreen.js` |
| `m291` | Ошибка синтеза Piper. | `src/offscreen/offscreen.js`, `src/offscreen/piper-worker.js` |
| `m292` | Фраза превышает допустимый размер аудиобуфера. | `src/offscreen/offscreen.js` |
| `m293` | Не удалось подготовить PCM для воспроизведения. | `src/offscreen/offscreen.js` |
| `m294` | Не удалось освободить место в памяти для аудиобуфера. | `src/offscreen/offscreen.js` |
| `m295` | Браузер не разрешил воспроизведение речи. | `src/offscreen/offscreen.js` |
| `m296` | Обычная озвучка остановлена. | `src/offscreen/offscreen.js` |
| `m297` | Выбранная модель Piper не поддерживается. | `src/offscreen/piper-worker.js` |
| `m298` | Не выбрана модель Piper. | `src/offscreen/piper-worker.js` |
| `m299` | Размер модели не совпадает с проверенным. | `src/offscreen/piper-worker.js` |
| `m300` | Контрольная сумма модели не совпала. Загрузите модель ещё раз. | `src/offscreen/piper-worker.js` |
| `m301` | Не удалось прочитать конфигурацию Piper. | `src/offscreen/piper-worker.js` |
| `m302` | Контрольная сумма конфигурации Piper не совпала. | `src/offscreen/piper-worker.js` |
| `m303` | Конфигурация выбранной модели Piper некорректна. | `src/offscreen/piper-worker.js` |
| `m304` | ONNX Runtime Web не загрузился из пакета расширения. | `src/offscreen/piper-worker.js` |
| `m305` | Фонемизатор не вернул результат. | `src/offscreen/piper-worker.js` |
| `m306` | Сбой фонемизатора. | `src/offscreen/piper-worker.js` |
| `m307` | Piper не вернул аудиосигнал. | `src/offscreen/piper-worker.js` |
| `m308` | Фраза слишком длинная для ограниченного аудиобуфера. | `src/offscreen/piper-worker.js` |
| `m310` | Не удалось выбрать модель Piper. | `src/offscreen/piper-worker.js` |
| `m311` | Не удалось запустить Piper. | `src/offscreen/piper-worker.js` |
| `m314` | Не удалось прочитать файл субтитров. | `src/parser/subtitle-file.js` |
| `m316` | Файл субтитров пуст. | `src/parser/subtitle-file.js` |
| `m317` | Расширение и содержимое файла не совпадают. Переименуйте файл в SRT или выберите VTT. | `src/parser/subtitle-file.js` |
| `m318` | Файл повреждён или его содержимое не соответствует формату WebVTT. | `src/parser/subtitle-file.js` |
| `m319` | Расширение и содержимое файла не совпадают. Переименуйте файл в VTT или выберите SRT. | `src/parser/subtitle-file.js` |
| `m320` | Файл повреждён или его содержимое не соответствует формату SRT. | `src/parser/subtitle-file.js` |
| `m321` | Файл повреждён или его формат не поддерживается. | `src/parser/subtitle-file.js` |
| `m322` | Файл повреждён: не найдены корректные субтитры с таймкодами. | `src/parser/subtitle-file.js` |
| `m324` | В файле не найдено ни одной непустой реплики. | `src/parser/subtitle-file.js` |
| `m325` | Таймкоды файла выходят за длительность текущего видео. | `src/parser/subtitle-file.js` |
| `m326` | YouTube вернул HTML-страницу ошибки вместо данных субтитров. | `src/parser/captions.js` |
| `m328` | Формат субтитров YouTube не поддерживается | `src/parser/captions.js` |
| `m329` | Выберите формат TXT, JSON, SRT или WebVTT. | `src/export/subtitles.js` |
| `m332` | Аудиоконтекст уже закрыт браузером. | `src/audio/audio-context-gate.js` |
| `m333` | Фонемизатор вернул некорректные границы предложения. | `src/shared/piper-phoneme-ids.js` |
| `m334` | Фонемизатор вернул некорректные разделители фонем. | `src/shared/piper-phoneme-ids.js` |
| `m335` | Фонемизатор не завершил предложение. | `src/shared/piper-phoneme-ids.js` |
| `m336` | В карте Piper отсутствует фонема «{p0}». | `src/shared/piper-phoneme-ids.js` |
| `m337` | Фонемизатор вернул некорректные идентификаторы. | `src/shared/piper-phoneme-ids.js` |
| `m338` | Фонемизатор вернул некорректные фонемы. | `src/shared/piper-phoneme-ids.js` |
| `m339` | Конфигурация фонем Piper неполная. | `src/shared/piper-phoneme-ids.js` |
| `m340` | Число фонем не совпадает с результатом фонемизатора. | `src/shared/piper-phoneme-ids.js` |
| `m341` | Некорректная карта символов Piper. | `src/shared/piper-text.js` |
| `h000` | О проекте | `popup/popup.html` |
| `h001` | О проекте SubVo Local | `popup/popup.html` |
| `h002` | Открыть Telegram SubVo | `popup/popup.html` |
| `h003` | Разделы SubVo Local | `popup/popup.html` |
| `h004` | Нет видео | `popup/popup.html` |
| `h005` | Включить озвучку | `popup/popup.html` |
| `h006` | Выбор голоса Piper | `popup/popup.html` |
| `h007` | Прослушать выбранный голос | `popup/popup.html` |
| `h008` | Сначала загрузите модель выбранного голоса | `popup/popup.html` |
| `h009` | Громкость голоса Piper | `popup/popup.html` |
| `h010` | Громкость видео во время озвучки | `popup/popup.html` |
| `h011` | Источник субтитров | `popup/popup.html` |
| `h012` | Загрузить файл субтитров SRT или VTT | `popup/popup.html` |
| `h013` | Экспорт субтитров | `popup/popup.html` |
| `h014` | Открыть экспорт субтитров | `popup/popup.html` |
| `h015` | Выберите файл SRT или VTT | `popup/popup.html` |
| `h016` | 1,00× — обычный темп; значение ниже 1,00× означает ускоренную речь. | `popup/popup.html` |
| `h017` | Порог предупреждения об отставании | `popup/popup.html` |
| `h018` | Акцентный цвет | `popup/popup.html` |
| `h019` | Закрыть экспорт | `popup/popup.html` |
| `h020` | Закрыть | `popup/popup.html` |
| `h021` | Формат файла субтитров | `popup/popup.html` |
| `h022` | Добавлять временные метки в TXT и JSON. | `popup/popup.html` |
| `h023` | Закрыть окно «О проекте» | `popup/popup.html` |
| `h024` | О SubVo Local | `popup/popup.html` |
| `h025` | Ссылки о проекте | `popup/popup.html` |
| `h026` | Лицензии | `popup/popup.html` |
| `h027` | Закрыть окно согласия | `popup/popup.html` |
| `h028` | Перезагрузить страницу текущего видео YouTube | `popup/popup.html` |
| `h029` | Скрыть ошибку | `popup/popup.html` |
| `h030` | Главная | `popup/popup.html` |
| `h031` | Настройки | `popup/popup.html` |
| `h032` | Статистика | `popup/popup.html` |
| `h033` | Текущее видео | `popup/popup.html` |
| `h034` | Откройте видео YouTube | `popup/popup.html` |
| `h035` | Готово фраз | `popup/popup.html` |
| `h036` | Озвучка | `popup/popup.html` |
| `h037` | Проверка модели | `popup/popup.html` |
| `h038` | Выключена | `popup/popup.html` |
| `h039` | Igm3804 · мужской | `popup/popup.html` |
| `h040` | Громкость озвучки | `popup/popup.html` |
| `h041` | Громкость видео | `popup/popup.html` |
| `h042` | Субтитры | `popup/popup.html` |
| `h043` | Ожидание | `popup/popup.html` |
| `h044` | YouTube · Автоопределение | `popup/popup.html` |
| `h045` | Файл не выбран (SRT, VTT) | `popup/popup.html` |
| `h046` | Загрузить | `popup/popup.html` |
| `h047` | Нет текущего видео | `popup/popup.html` |
| `h048` | Откройте видео YouTube, чтобы увидеть его показатели. | `popup/popup.html` |
| `h049` | Название | `popup/popup.html` |
| `h050` | Текущая скорость видео | `popup/popup.html` |
| `h051` | Субтитры и озвучка | `popup/popup.html` |
| `h052` | Скорость текущей реплики | `popup/popup.html` |
| `h053` | Нет активной реплики | `popup/popup.html` |
| `h054` | Реплики до обработки | `popup/popup.html` |
| `h055` | Фразы для озвучки | `popup/popup.html` |
| `h056` | Полностью озвучено | `popup/popup.html` |
| `h057` | Активный голос | `popup/popup.html` |
| `h058` | Статус субтитров | `popup/popup.html` |
| `h059` | Ожидание данных | `popup/popup.html` |
| `h060` | Воспроизведение | `popup/popup.html` |
| `h061` | Подготовить заранее | `popup/popup.html` |
| `h062` | Сколько фраз держать в очереди | `popup/popup.html` |
| `h063` | 3 фразы | `popup/popup.html` |
| `h064` | 5 фраз | `popup/popup.html` |
| `h065` | 8 фраз | `popup/popup.html` |
| `h066` | 10 фраз | `popup/popup.html` |
| `h067` | 15 фраз | `popup/popup.html` |
| `h068` | Подготавливать реплики на паузе | `popup/popup.html` |
| `h069` | Готовит реплики, даже когда видео на паузе. Полезно на слабых компьютерах | `popup/popup.html` |
| `h070` | Приглушать оригинал | `popup/popup.html` |
| `h071` | Только пока звучит голос Piper | `popup/popup.html` |
| `h072` | Минимальная скорость видео | `popup/popup.html` |
| `h073` | Меньше значение — сильнее замедление | `popup/popup.html` |
| `h074` | Текст для озвучки | `popup/popup.html` |
| `h075` | Пропускать квадратные скобки | `popup/popup.html` |
| `h076` | Например, [музыка]; влияет только на речь | `popup/popup.html` |
| `h077` | Пропускать круглые скобки | `popup/popup.html` |
| `h078` | Вставки в (скобках) не озвучиваются | `popup/popup.html` |
| `h079` | Нормализация субтитров | `popup/popup.html` |
| `h080` | Восстанавливает разорванные предложения и перераспределяет время между их частями. | `popup/popup.html` |
| `h081` | Сохранять субтитры при обновлении страницы | `popup/popup.html` |
| `h082` | Восстанавливает загруженный файл и выбранный источник после обновления страницы этого видео. Данные хранятся временно в памяти браузера. | `popup/popup.html` |
| `h083` | Уведомления | `popup/popup.html` |
| `h084` | Показывать уведомления | `popup/popup.html` |
| `h085` | Скрывает сообщения, но не останавливает озвучку | `popup/popup.html` |
| `h086` | Предупреждать об отставании | `popup/popup.html` |
| `h087` | Порог перед показом сообщения | `popup/popup.html` |
| `h088` | 1 секунда | `popup/popup.html` |
| `h089` | 2 секунды | `popup/popup.html` |
| `h090` | 3 секунды | `popup/popup.html` |
| `h091` | 4 секунды | `popup/popup.html` |
| `h092` | 5 секунд | `popup/popup.html` |
| `h093` | Внешний вид | `popup/popup.html` |
| `h094` | Цвет выделений и элементов управления | `popup/popup.html` |
| `h095` | Сбросить настройки | `popup/popup.html` |
| `h096` | Отозвать согласие на обработку данных | `popup/popup.html` |
| `h097` | Текст и речь обрабатываются локально. Фрагменты речи удаляются после воспроизведения. | `popup/popup.html` |
| `h098` | Источник | `popup/popup.html` |
| `h099` | Формат файла | `popup/popup.html` |
| `h100` | Добавить временные метки | `popup/popup.html` |
| `h101` | Время начала и окончания каждой реплики | `popup/popup.html` |
| `h102` | Нормализовать субтитры | `popup/popup.html` |
| `h103` | Восстановить предложения и перераспределить время | `popup/popup.html` |
| `h104` | Скачать исходные реплики | `popup/popup.html` |
| `h105` | Сохранить HTML-теги, скобки и исходное деление реплик | `popup/popup.html` |
| `h106` | Отмена | `popup/popup.html` |
| `h107` | Скачать субтитры | `popup/popup.html` |
| `h108` | Лицензия SubVo | `popup/popup.html` |
| `h109` | Текст GPL | `popup/popup.html` |
| `h110` | Лицензирование | `popup/popup.html` |
| `h111` | Условия §7 | `popup/popup.html` |
| `h112` | Сторонние компоненты сохраняют отдельные лицензии. | `popup/popup.html` |
| `h113` | Уведомления о сторонних компонентах → | `popup/popup.html` |
| `h114` | Обработка данных | `popup/popup.html` |
| `h115` | SubVo читает текст и таймкоды выбранной дорожки YouTube или выбранного вами файла SRT/VTT. Эти данные и нужные для синхронизации сведения о видео используются для подготовки и синхронизации речи. | `popup/popup.html` |
| `h116` | Обработка и синтез выполняются локально. Текст субтитров не отправляется разработчику, на сервер проекта или в облачный TTS. Голосовая модель начинает скачиваться только после согласия; запрос к Hugging Face не содержит текста субтитров, а при отзыве согласия незавершённые загрузки отменяются. | `popup/popup.html` |
| `h117` | Если включено сохранение субтитров, файл и связанные с видео сведения могут временно храниться в памяти браузера в | `popup/popup.html` |
| `h118` | Я прочитал и согласен на описанную обработку данных | `popup/popup.html` |
| `h119` | Отказаться | `popup/popup.html` |
| `h120` | Продолжить | `popup/popup.html` |
| `h121` | Для работы SubVo нужно подтвердить описанную обработку данных. | `popup/popup.html` |
| `h122` | Открыть согласие | `popup/popup.html` |
| `h123` | Подключаемся к текущей вкладке… | `popup/popup.html` |
| `h124` | перезагрузка | `popup/popup.html` |
| `h125` | Подробнее | `popup/popup.html` |
| `h126` | Голос: | `popup/popup.html` |
| `h127` | Фиолетовый | `popup/popup.html` |
| `h128` | Локальная озвучка видео YouTube | `popup/popup.html` |
| `h129` | Автор: | `popup/popup.html` |
| `h130` | Исходный код на GitHub | `popup/popup.html` |
| `h131` | Конфиденциальность | `popup/popup.html` |
| `h132` | Подробности в политике конфиденциальности → | `popup/popup.html` |
| `error.unexpected` | Не удалось выполнить действие. Подробности доступны ниже. | `src/shared/i18n.js / popup` |
| `language.choose` | Язык интерфейса | `src/shared/i18n.js / popup` |
| `language.saveError` | Не удалось сохранить язык интерфейса. Повторите выбор. | `src/shared/i18n.js / popup` |
| `gender.male` | мужской | `src/shared/i18n.js / popup` |
| `gender.female` | женский | `src/shared/i18n.js / popup` |
| `action` | Действие | `src/shared/i18n.js / popup` |
| `cue.one` | {count} реплика | `src/shared/i18n.js / popup` |
| `cue.few` | {count} реплики | `src/shared/i18n.js / popup` |
| `cue.many` | {count} реплик | `src/shared/i18n.js / popup` |
| `cue.other` | {count} реплики | `src/shared/i18n.js / popup` |
| `phrase.one` | {count} фраза | `src/shared/i18n.js / popup` |
| `phrase.few` | {count} фразы | `src/shared/i18n.js / popup` |
| `phrase.many` | {count} фраз | `src/shared/i18n.js / popup` |
| `phrase.other` | {count} фразы | `src/shared/i18n.js / popup` |
| `second.one` | {count} секунда | `src/shared/i18n.js / popup` |
| `second.few` | {count} секунды | `src/shared/i18n.js / popup` |
| `second.many` | {count} секунд | `src/shared/i18n.js / popup` |
| `second.other` | {count} секунды | `src/shared/i18n.js / popup` |
| `accent.purple` | Фиолетовый | `popup/popup.js` |
| `accent.orange` | Оранжевый | `popup/popup.js` |
| `accent.gray` | Серый | `popup/popup.js` |
| `accent.green` | Зелёный | `popup/popup.js` |
| `accent.red` | Красный | `popup/popup.js` |
| `accent.blue` | Синий | `popup/popup.js` |
| `accent.yellow` | Жёлтый | `popup/popup.js` |
| `accent.turquoise` | Бирюзовый | `popup/popup.js` |
| `accent.pink` | Розовый | `popup/popup.js` |
| `resume.timeout` | Не удалось вовремя восстановить озвучку. Включите её вручную. | `src/content/voice-resume-gate.js` |
| `resume.failed` | Не удалось восстановить озвучку. Проверьте субтитры и модель Piper. | `src/content/voice-resume-gate.js` |
| `resume.check` | Не удалось проверить готовность озвучки. | `src/content/voice-resume-gate.js` |
| `source.unknown` | Неизвестный источник субтитров. | `src/content/subtitle-sources.js` |
| `source.fileRequired` | Сначала загрузите файл SRT или VTT. | `src/content/subtitle-sources.js` |
| `source.invalidFile` | Нельзя заменить файл: его субтитры не прошли проверку. | `src/content/subtitle-sources.js` |
| `phonemizer.invalidText` | Пустая или слишком длинная фраза для фонемизатора. | `src/offscreen/phonemizer-worker.js` |
| `phonemizer.noText` | Фонемизатор не вернул текстовый результат. | `src/offscreen/phonemizer-worker.js` |
| `phonemizer.invalidIds` | Фонемизатор не вернул корректные идентификаторы звуков. | `src/offscreen/phonemizer-worker.js` |
| `phonemizer.invalidPhones` | Фонемизатор не вернул корректный список фонем. | `src/offscreen/phonemizer-worker.js` |
| `phonemizer.failed` | Ошибка русского фонемизатора. | `src/offscreen/phonemizer-worker.js` |
| `captions.invalidJSON` | JSON3-субтитры не содержат событий. | `src/shared/i18n.js / popup` |
| `captions.invalidXML` | Некорректный XML субтитров. | `src/shared/i18n.js / popup` |
| `license.originals` | Документы об условиях §7 и лицензировании доступны в русском оригинале. Текст GPL — английский оригинал. | `src/shared/i18n.js / popup` |

## Проверка

`tests/i18n.test.js` проверяет каталоги, параметры, fallback, форматирование, сохранение выбора, DOM и атрибуты, клавиатуру меню, независимость настроек/согласия, передачу сообщений и BOM политик. Старые сценарии проверяются полным `npm test`. Для ручной проверки нужны все три локали, окно согласия до подтверждения, три вкладки, About, меню моделей, уведомления, локальные политики и работа с реальным видео. Автотесты не подтверждают качество речи и не заменяют браузерную проверку.

## Файлы этой задачи

Список относится к локализации. Другие ранее существовавшие незакоммиченные правки сохранены.

- `LOCALIZATION.md`
- `PRIVACY.en.md`
- `PRIVACY.uk.md`
- `popup/popup.css`
- `popup/popup.html`
- `popup/popup.js`
- `scripts/build.mjs`
- `src/audio/audio-context-gate.js`
- `src/background/service-worker.js`
- `src/content/subtitle-sources.js`
- `src/content/timed-text.js`
- `src/content/voice-resume-gate.js`
- `src/content/youtube-content.js`
- `src/export/subtitles.js`
- `src/offscreen/offscreen.html`
- `src/offscreen/offscreen.js`
- `src/offscreen/phonemizer-worker.js`
- `src/offscreen/piper-worker.js`
- `src/parser/captions.js`
- `src/parser/subtitle-file.js`
- `src/popup/language-switcher.js`
- `src/popup/model-menu.js`
- `src/popup/model-state-request.js`
- `src/popup/status-message.js`
- `src/popup/subtitle-source-label.js`
- `src/shared/data-consent.js`
- `src/shared/i18n.js`
- `src/shared/locales/en.js`
- `src/shared/locales/ru.js`
- `src/shared/locales/uk.js`
- `src/shared/piper-phoneme-ids.js`
- `src/shared/piper-text.js`
- `src/shared/subtitle-language.js`
- `src/shared/ui-message.js`
- `tests/about-dialog.test.js`
- `tests/data-consent.test.js`
- `tests/export-route.test.js`
- `tests/i18n.test.js`
- `tests/main-screen-redesign.test.js`
- `tests/phonemizer-worker-adapter.test.js`
- `tests/settings-ui.test.js`
- `tests/settings-update.test.js`
- `tests/statistics.test.js`
- `tests/status-message.test.js`
- `tests/status-ui.test.js`
- `tests/subtitle-file.test.js`
- `tests/subtitle-import-transition.test.js`
- `tests/timed-text.test.js`
- `tests/voice-models.test.js`

## Историческая проверка локализации, 2026-12-27

Ниже сохранён отчёт прежней задачи. Это не повторная проверка нынешнего кандидата на выпуск; перед выпуском выполните проверки из `QA_CHECKLIST.md` заново.

В установленной распакованной сборке Chrome проверены главная, настройки, статистика (пустое состояние) и About на русском, украинском и английском; украинское меню всех групп голосов с кнопками загрузки/удаления и форматированием размеров; наличие текущей отметки в меню языков; закрытие диалогов Escape; локальные пути политик; сохранение English при перезагрузке popup при русском языке браузера. Это проверка отображения кнопок моделей, а не повторное скачивание или удаление моделей.

Основная проверка выполнялась на странице popup, открытой во вкладке Chrome с прежней шириной 390 px. Дополнительно в настоящем компактном popup из панели Chrome проверено окно согласия на всех трёх языках: текст помещается, переключение native select работает с клавиатуры, ссылка выбирает соответствующую политику, галочка снята, «Продолжить» недоступна. Escape закрывает окно без согласия. После проверки выбран русский, согласие не выдавалось.

Проверка активного видео, всех редких ошибок, всех экспортных состояний, смены языка во время реального синтеза и прослушивание речи в этом проходе не проводились. Эти границы ручной проверки не заменяются автоматическими тестами. Низкоуровневый заголовок offscreen/fallback-страницы теперь содержит только бренд SubVo Local и не требует выбора языка в offscreen.

Итоговая автоматическая проверка: `npm test` — 284/284, без пропусков; `npm run build` — успешно. В `dist/extension` 72 файла (57 666 336 байт). Все три политики начинаются с UTF-8 BOM и совпадают с исходниками по SHA-256. Проверено совпадение 49 файлов прежней и новой сборки, включая runtime, конфигурации моделей, LICENSE, сторонние уведомления и архив соответствующих исходников. Прежняя сборка сохранена в `.scratch/dist-before-localization-20261227-205439/dist`.
