# Chrome Web Store listing draft — 1.0.0

Prepared 2026-12-28 from the version 1.0.0 source tree; not submitted. Release checks remain separate from this public listing draft. Store materials stay outside the extension runtime package.

## English

Short description (also `_locales/en/messages.json`, limit 132 characters):

Reads selected YouTube subtitles and SRT/VTT files aloud locally with Russian, Ukrainian, and English Piper voices.

Full description:

SubVo Local reads the YouTube subtitle track you select, or an SRT/WebVTT file you choose, aloud with local Piper voices. You enable subtitles and select a track in the YouTube player; the extension does not translate speech, transcribe audio, or identify speakers.

Available voices:
- Russian: Igm3804, April420, Nara426 and Kat580 — about 63.5 MB each.
- Ukrainian: Lada, Mykyta and Tetiana — about 76.7 MB per separate installation.
- English: Kristin — about 63.5 MB; Joe and Mike — about 63.2 MB each.

Before subtitle processing or model download, SubVo asks for explicit consent. Accepting it does not turn on voiceover or begin a model download by itself. Choose a voice and download its model from the voice list, or turn on voiceover to download the selected model if needed. Models come from pinned Hugging Face revisions and are checked by size and SHA-256. They are not included in the extension download.

Lada, Mykyta and Tetiana are speaker IDs 0, 1 and 2 of one source Ukrainian TTS Medium ONNX model. Each has its own local copy and separate install/remove action. Downloading or removing one does not install or remove the others. To remove the selected voice, choose another voice first.

Subtitle parsing and speech synthesis run locally. Subtitle text and speech audio are not sent to the developer, a project server or cloud TTS. Model downloads require HTTPS requests to Hugging Face and its download hosts; those requests do not include subtitle text. The hosts receive the usual request metadata. GitHub and Telegram links open those external websites when clicked.

SubVo uses subtitle text, timings and video information to prepare and synchronize speech. It can lower the video's original sound while speaking and adjust video speed when needed. A bounded audio queue/cache stays in RAM. The popup offers Russian, Ukrainian and English UI, settings, session statistics and TXT/JSON/SRT/WebVTT export.

If subtitle restoration is enabled, imported text, filename, video ID and selected source may be stored temporarily in browser session storage. Withdraw consent in Settings to stop processing, clear temporary subtitles and speech buffers, and cancel unfinished downloads. Installed voice models and other settings are kept; models can be removed manually from the voice list.

Read the privacy policy and model provenance for details and licensing limitations. This description makes no claim of independent verification of every training recording or guaranteed pronunciation quality.

## Українська

Короткий опис (також `_locales/uk/messages.json`, до 132 символів):

Локально озвучує вибрані субтитри YouTube та файли SRT/VTT голосами Piper російською, українською й англійською.

Повний опис:

SubVo Local озвучує вибрану вами доріжку субтитрів YouTube або вибраний файл SRT/WebVTT локальними голосами Piper. Субтитри потрібно ввімкнути й вибрати доріжку в плеєрі YouTube. Розширення не перекладає мовлення, не розпізнає аудіо й не визначає, хто говорить.

Доступні голоси:
- Російські: Igm3804, April420, Nara426 і Kat580 — приблизно 63,5 МБ кожен.
- Українські: Lada, Mykyta й Tetiana — приблизно 76,7 МБ на окреме встановлення.
- Англійські: Kristin — приблизно 63,5 МБ; Joe та Mike — приблизно 63,2 МБ кожен.

Перед обробкою субтитрів або завантаженням моделі SubVo запитує явну згоду. Її прийняття саме по собі не вмикає озвучення й не запускає завантаження. Виберіть голос і завантажте його зі списку або ввімкніть озвучення, щоб за потреби завантажити вибрану модель. Файли надходять із закріплених ревізій Hugging Face та перевіряються за розміром і SHA-256. Вони не входять до пакета розширення.

Lada, Mykyta й Tetiana — диктори з ID 0, 1 і 2 однієї вихідної ONNX-моделі Ukrainian TTS Medium. Кожен має окрему локальну копію та власні дії встановлення й видалення. Операція з одним голосом не встановлює й не видаляє інші. Перед видаленням поточного голосу виберіть інший.

Розбір субтитрів і синтез мовлення відбуваються локально. Текст субтитрів та аудіо не надсилаються розробнику, серверу проєкту чи хмарному TTS. Для моделей потрібні HTTPS-запити до Hugging Face та його хостів завантаження. Запити не містять тексту субтитрів; хости отримують звичайні технічні дані запиту. Посилання GitHub і Telegram відкривають відповідні зовнішні сайти після натискання.

Текст, таймкоди й відомості про відео потрібні для підготовки та синхронізації мовлення. Розширення може приглушувати оригінальний звук і за потреби змінювати швидкість відео. Обмежена аудіочерга та кеш зберігаються в RAM. Popup має російську, українську й англійську мови, налаштування, статистику сесії та експорт TXT/JSON/SRT/WebVTT.

Якщо ввімкнено відновлення субтитрів, імпортований текст, ім’я файла, ID відео й вибране джерело можуть тимчасово зберігатися в сховищі браузерної сесії. Відкликання згоди в налаштуваннях зупиняє обробку, очищує тимчасові субтитри й аудіобуфери та скасовує незавершені завантаження. Встановлені моделі й інші налаштування зберігаються; моделі можна видалити вручну зі списку голосів.

Докладніше — у політиці конфіденційності та документах походження й ліцензування моделей. Незалежна перевірка прав на кожен навчальний запис і гарантована якість вимови тут не заявляються.

## Русский

Краткое описание (также `_locales/ru/messages.json`, до 132 символов):

Локально озвучивает выбранные субтитры YouTube и файлы SRT/VTT голосами Piper на русском, украинском и английском.

Полное описание:

SubVo Local озвучивает выбранную вами дорожку субтитров YouTube или выбранный файл SRT/WebVTT локальными голосами Piper. Включите субтитры и выберите дорожку в плеере YouTube. Расширение не переводит речь, не распознаёт аудио и не определяет говорящих.

Доступные голоса:
- Русские: Igm3804, April420, Nara426 и Kat580 — около 63,5 МБ каждый.
- Украинские: Lada, Mykyta и Tetiana — около 76,7 МБ на отдельную установку.
- Английские: Kristin — около 63,5 МБ; Joe и Mike — около 63,2 МБ каждый.

Перед обработкой субтитров или загрузкой модели SubVo запрашивает явное согласие. Принятие согласия само по себе не включает озвучку и не запускает скачивание. Выберите и загрузите голос из списка либо включите озвучку, чтобы при необходимости скачать выбранную модель. Файлы приходят с закреплённых ревизий Hugging Face и проверяются по размеру и SHA-256. В пакет расширения веса не входят.

Lada, Mykyta и Tetiana — дикторы с ID 0, 1 и 2 одной исходной ONNX-модели Ukrainian TTS Medium. У каждого отдельная локальная копия и независимые действия установки и удаления. Операция с одним голосом не устанавливает и не удаляет остальные. Перед удалением текущего голоса выберите другой.

Разбор субтитров и синтез речи выполняются локально. Текст субтитров и аудио не отправляются разработчику, серверу проекта или облачному TTS. Загрузка моделей требует HTTPS-запросов к Hugging Face и его хостам загрузки. В запросах нет текста субтитров; хосты получают обычные технические данные запроса. Ссылки GitHub и Telegram открывают внешние сайты после нажатия.

Текст, таймкоды и сведения о видео нужны для подготовки и синхронизации речи. Расширение может приглушать оригинальный звук и при необходимости изменять скорость видео. Ограниченные очередь и аудиокеш остаются в RAM. Popup доступен на русском, украинском и английском, содержит настройки, статистику сессии и экспорт TXT/JSON/SRT/WebVTT.

Если включено восстановление субтитров, импортированный текст, имя файла, ID видео и выбранный источник могут временно храниться в хранилище браузерной сессии. Отзыв согласия в настройках останавливает обработку, очищает временные субтитры и аудиобуферы, отменяет незавершённые загрузки. Готовые модели и остальные настройки сохраняются; модели можно удалить вручную из списка голосов.

Подробности — в политиках конфиденциальности и документах происхождения и лицензирования моделей. Независимая проверка прав на каждую обучающую запись и гарантированное качество произношения здесь не заявляются.

## Dashboard: заполняется отдельно владельцем

Локали manifest выбирают браузерное краткое описание. Полные описания и изображения каждого языка карточки необходимо проверить и заполнить отдельно в Store listing. Не считать их переведёнными автоматически из `_locales`.

- Name: SubVo Local. Category: кандидат Productivity, подтвердить доступную категорию в Dashboard. Language: English, добавить Ukrainian и Russian локализации.
- Single purpose: Local text-to-speech for selected YouTube subtitles and user-selected SRT/VTT files.
- Website/support: https://github.com/vixestic/SubVo-Local и https://github.com/vixestic/SubVo-Local/issues.
- Privacy URL: https://github.com/vixestic/SubVo-Local/blob/main/PRIVACY.en.md (UK: PRIVACY.uk.md, RU: PRIVACY.md). Проверить доступность опубликованных версий перед отправкой.
- Website content: выбранные субтитры, тайминги, заголовок видео; используются локально для TTS и синхронизации.
- Web history / user activity: текущий videoId/URL и позиция/состояние воспроизведения, без сбора истории других сайтов; классификацию этих полей сверить с подсказками актуального Dashboard. Не отмечать «нет данных» только потому, что обработка локальная.
- Не извлекаются специально: логины, пароли, платежи, здоровье, геолокация, личные сообщения. Пользовательский файл может содержать произвольный текст; не обещать, что чувствительных данных никогда не будет.
- Storage: настройки и версия согласия в local; файлы моделей в OPFS; PCM в RAM; импортированные субтитры и связанные сведения в session при включённом восстановлении. Session-записи удаляются при отзыве, смене видео, закрытии вкладки и отключении восстановления. Настройки и модели сохраняются. Экспорт создаёт выбранный пользователем файл.
- Third parties: YouTube как текущий сайт; Hugging Face/CDN получают обычные HTTPS-метаданные при загрузке выбранной модели, без субтитров; GitHub/Telegram после клика. Нет сервера проекта, аналитики, рекламы или облачного TTS.
- Permissions: offscreen — worker/аудио вне popup; storage — настройки, согласие, временный статус; unlimitedStorage — крупные OPFS-модели; YouTube hosts — bridge/синхронизация; Hugging Face/CDN hosts — файлы моделей и редиректы.
- Remote code question: JS/WASM локальны, ONNX загружается отдельно. Не ставить уверенное «нет удалённого кода» до ответа поддержки о классификации ONNX-графа.
- Privacy certifications: продажа/реклама/кредитоспособность не реализованы. Подтвердить актуальные формулировки формы лично; Dashboard не проверялся и не заполнялся.
- Изображения: значок 128×128; минимум один настоящий снимок Chrome 1280×800 или 640×400. Снимок должен показывать актуальный интерфейс без личных данных.
- Требуются учётная запись разработчика, двухэтапная проверка и ручной QA. ZIP в этой задаче не загружается.
