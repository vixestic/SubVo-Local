# SPDX-License-Identifier: GPL-3.0-only
import hashlib
import json
import pathlib
import zipfile

root = pathlib.Path(__file__).resolve().parent
project = root.parent.parent
archive = project / "third_party/piper/source.zip"
temporary = archive.with_suffix(".tmp")
with zipfile.ZipFile(archive) as previous, zipfile.ZipFile(temporary, "w", zipfile.ZIP_DEFLATED) as output:
    manifest = json.loads(previous.read("work/sources.json"))
    for name, item in manifest.items():
        if name == "build":
            continue
        filename = f"work/{name}-{item['commit']}.tar.gz"
        data = previous.read(filename)
        if hashlib.sha256(data).hexdigest() != item["sha256"]:
            raise ValueError(f"Invalid source archive: {name}")
        output.writestr(filename, data)
    output.writestr("work/sources.json", json.dumps(manifest, indent=2) + "\n")
    for name in ("fetch.py", "build.py", "bootstrap.ps1", "adapter.cpp", "toolchain.DEPS",
                 "README.md", "package-source.py"):
        output.write(root / name, name)
    for file in sorted((project / "LICENSES").glob("PIPER-SOURCE-*.txt")):
        output.write(file, f"LICENSES/{file.name}")
temporary.replace(archive)
