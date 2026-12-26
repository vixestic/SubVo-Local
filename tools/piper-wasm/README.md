# Piper WASM — сборка из исходников

Основной runtime находится в `vendor/piper/`. В расширении используются
только эти JS, WASM и DATA. Исходники и рецепт распространяются в
`third_party/piper/source.zip`, который сборка копирует в
`LICENSES/SUBVO-PIPER-CORRESPONDING-SOURCE.zip`.

Для пересборки на Windows x64 нужны Python 3.12+, интернет и PowerShell.
Запустите `tools/piper-wasm/bootstrap.ps1`. Скрипт скачивает закреплённые
исходники и инструменты, собирает файлы в `tools/piper-wasm/work/out/`.
После проверки перенесите три файла в `vendor/piper/` и обновите сведения
о контрольных суммах и архив исходников. Для распаковки исходного архива
скопируйте содержащиеся в нём work/*.tar.gz в рабочую папку скриптов.

Закреплены eSpeak-NG 0f65aa301e0d6bae5e172cc74197d32a6182200f,
Piper Phonemize bfc2e7549957829b0227c66a305d11cc88167bda и
emsdk 37b85e9eaee5be090569d018cca77a15cacc11b7.
Emscripten 3.1.47 использует SDK release
39ade279e75e6d17dd6b7eb9fba2006e61fe966b. Ревизии LLVM и Binaryen
сохранены в toolchain.DEPS. Патчи выполняются build.py.
CMake 3.27.9, Ninja 1.11.1.1 и Zig 0.13.0 устанавливаются локально.
Побитовая воспроизводимость между машинами не проверена.

Проверки совместимости и измерения сохранены в
`third_party/piper/validation.json`. Воспроизведение на слух и YouTube
требует ручной проверки.
