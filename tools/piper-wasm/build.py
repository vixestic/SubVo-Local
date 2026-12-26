# SPDX-License-Identifier: GPL-3.0-only
"""Build an isolated Russian/Ukrainian Piper phonemizer. See README.md."""
import os
import pathlib
import re
import shutil
import subprocess
import sys

ROOT = pathlib.Path(__file__).resolve().parent
W = ROOT / "work"
SDK = W / "emsdk"
TOOLS = W / "tools" / "Lib" / "site-packages"
CMAKE = TOOLS / "cmake" / "data" / "bin" / "cmake.exe"
NINJA = W / "tools" / "Scripts" / "ninja.exe"
ZIG = TOOLS / "ziglang" / "zig.exe"
ENV = os.environ.copy()
ENV.update(EM_CONFIG=str(SDK / ".emscripten"), EMSDK=str(SDK), SUBVO_ZIG=str(ZIG),
           EMSDK_PYTHON=str(SDK / "python/3.9.2-nuget_64bit/python.exe"),
           EMSDK_NODE=str(SDK / "node/16.20.0_64bit/bin/node.exe"))

def run(*args, cwd=None):
    subprocess.run([str(a) for a in args], cwd=cwd, env=ENV, check=True)

def main():
    for path in (CMAKE, NINJA, ZIG, SDK / ".emscripten"):
        if not path.exists():
            raise SystemExit(f"Missing tool: {path}. See README.md.")
    source = W / "espeak-patched"
    if not source.exists():
        shutil.copytree(W / "espeak-ng", source)
    # Upstream unconditionally fetches Sonic even when it is disabled.
    deps = source / "cmake" / "deps.cmake"
    deps_text = ("set(HAVE_LIBSONIC OFF)\nset(HAVE_LIBPCAUDIO OFF)\n"
                 "set(HAVE_PTHREAD OFF)\nset(HAVE_MBROLA OFF)\n")
    if deps.read_text(encoding="utf-8") != deps_text:
        deps.write_text(deps_text, encoding="utf-8")
    wrappers = W / "wrappers"
    wrappers.mkdir(exist_ok=True)
    for name, command in (("cc", "cc"), ("cxx", "c++"), ("ar", "ar"), ("ranlib", "ranlib")):
        (wrappers / (name + ".bat")).write_text(
            f'@echo off\r\n"%SUBVO_ZIG%" {command} %*\r\n', encoding="ascii")
    common = ["-G", "Ninja", f"-DCMAKE_MAKE_PROGRAM={NINJA.as_posix()}",
              "-DBUILD_TESTING=OFF", "-DBUILD_SHARED_LIBS=OFF",
              "-DUSE_ASYNC=OFF", "-DUSE_MBROLA=OFF", "-DUSE_LIBSONIC=OFF",
              "-DUSE_LIBPCAUDIO=OFF", "-DUSE_SPEECHPLAYER=OFF", "-DUSE_KLATT=OFF",
              "-DCMAKE_BUILD_TYPE=Release"]
    native = W / "native"
    run(CMAKE, "-S", source.as_posix(), "-B", native.as_posix(), *common,
        f"-DCMAKE_C_COMPILER={(wrappers / 'cc.bat').as_posix()}",
        f"-DCMAKE_CXX_COMPILER={(wrappers / 'cxx.bat').as_posix()}",
        f"-DCMAKE_AR={(wrappers / 'ar.bat').as_posix()}",
        f"-DCMAKE_RANLIB={(wrappers / 'ranlib.bat').as_posix()}")
    run(CMAKE, "--build", native, "--target", "data", "--parallel", "4")
    # Emscripten 3.1.47 .bat entry points echo commands on Windows.
    # CMake probes capture stdout, so suppress those commands in the local SDK.
    for path in (SDK / "upstream/emscripten").rglob("*.bat"):
        if "cache" in path.parts:
            continue
        content = path.read_text(encoding="utf-8")
        if not content.startswith("@echo off"):
            path.write_text("@echo off\n" + content, encoding="utf-8")
    cross = W / "wasm-clean"
    toolchain = SDK / "upstream/emscripten/cmake/Modules/Platform/Emscripten.cmake"
    run(CMAKE, "-S", source.as_posix(), "-B", cross.as_posix(), *common,
        f"-DCMAKE_TOOLCHAIN_FILE={toolchain.as_posix()}", "-DCMAKE_POLICY_DEFAULT_CMP0056=NEW")
    # The upstream WASM recipe patches these conflicting Emscripten declarations.
    wchar = SDK / "upstream/emscripten/cache/sysroot/include/wchar.h"
    header = wchar.read_text(encoding="utf-8")
    header = re.sub(r"(?m)^(\s*int\s+isw(?:alnum|alpha|blank|cntrl|graph|lower|print|punct|space|upper|xdigit)\(wint_t\);)",
                    r"// SubVo WASM compatibility: \1", header)
    wchar.write_text(header, encoding="utf-8")
    run(CMAKE, "--build", cross, "--target", "espeak-ng", "--parallel", "4")
    emxx = SDK / "upstream/emscripten/em++.bat"
    piper = W / "piper-phonemize/src"
    upstream = (piper / "phonemize.cpp").read_text(encoding="utf-8")
    body = upstream[upstream.index("namespace piper {"):upstream.index("} /* phonemize_eSpeak */")]
    body += "} /* phonemize_eSpeak */\n} // namespace piper\n"
    (W / "phonemize-eSpeak.cpp").write_text(
        '#include <stdexcept>\n#include <espeak-ng/speak_lib.h>\n'
        '#include "phonemize.hpp"\n#include "uni_algo.h"\n' + body, encoding="utf-8")
    out = W / "out"
    out.mkdir(exist_ok=True)
    run(emxx, "-O3", "-fexceptions", "-std=c++17", "-I", source / "src/include",
        "-I", piper, ROOT / "adapter.cpp", W / "phonemize-eSpeak.cpp",
        piper / "phoneme_ids.cpp", cross / "src/libespeak-ng/libespeak-ng.a",
        cross / "src/ucd-tools/libucd.a",
        "-s", "MODULARIZE=1", "-s", "EXPORT_NAME=createPiperPhonemize",
        "-s", "ENVIRONMENT=web,worker,node", "-s", "ALLOW_MEMORY_GROWTH=1",
        "-s", "EXPORTED_FUNCTIONS=['_subvo_phonemize','_malloc','_free']",
        "-s", "EXPORTED_RUNTIME_METHODS=['ccall','UTF8ToString','FS']",
        "--preload-file", f"{native / 'espeak-ng-data'}@/espeak-ng-data",
        "-o", "piper_phonemize.js", cwd=out)

if __name__ == "__main__":
    main()
