# SPDX-License-Identifier: GPL-3.0-only
"""Fetch pinned upstream source archives into the isolated experiment directory."""
import hashlib
import json
import pathlib
import posixpath
import shutil
import tarfile
import urllib.request

ROOT = pathlib.Path(__file__).resolve().parent
WORK = ROOT / "work"
SOURCES = {
    "espeak-ng": ("rhasspy/espeak-ng", "0f65aa301e0d6bae5e172cc74197d32a6182200f"),
    "piper-phonemize": ("wide-video/piper-phonemize", "bfc2e7549957829b0227c66a305d11cc88167bda"),
    "emsdk": ("emscripten-core/emsdk", "37b85e9eaee5be090569d018cca77a15cacc11b7"),
}
SHA256 = {
    "espeak-ng": "37ebbabb010200be8ec26c61b770e93f964f4503a329d7d74c239a1a40051e43",
    "piper-phonemize": "cb72dd5564b292e043129d1c34b74f064dcc9ff0f713aebb3c6e44c5607de724",
    "emsdk": "327e4ba041b4b86e4861c41692a504516e79d0a7486668003c7fb047d66b7ef3",
}

def main():
    WORK.mkdir(parents=True, exist_ok=True)
    manifest = {}
    for name, (repo, revision) in SOURCES.items():
        url = f"https://codeload.github.com/{repo}/tar.gz/{revision}"
        archive = WORK / f"{name}-{revision}.tar.gz"
        if not archive.exists():
            request = urllib.request.Request(url, headers={"User-Agent": "SubVo-Piper-experiment"})
            with urllib.request.urlopen(request, timeout=120) as response:
                archive.write_bytes(response.read())
        digest = hashlib.sha256(archive.read_bytes()).hexdigest()
        if digest != SHA256[name]:
            raise ValueError(f"Archive checksum mismatch: {name}")
        target = WORK / name
        if not target.exists():
            target.mkdir()
            with tarfile.open(archive) as source:
                members = source.getmembers()
                links = []
                for member in members:
                    parts = pathlib.PurePosixPath(member.name).parts[1:]
                    if not parts:
                        continue
                    if ".." in parts or member.islnk():
                        raise ValueError(f"Unexpected archive member: {member.name}")
                    if member.issym():
                        link = posixpath.normpath(posixpath.join(posixpath.dirname(member.name), member.linkname))
                        if not link.startswith(members[0].name.rstrip("/") + "/"):
                            raise ValueError("Link outside archive")
                        destination = target.joinpath(*parts)
                        destination.parent.mkdir(parents=True, exist_ok=True)
                        links.append((destination, target.joinpath(*pathlib.PurePosixPath(link).parts[1:])))
                        continue
                    member.name = str(pathlib.PurePosixPath(*parts))
                    source.extract(member, target, filter="data")
                for destination, original in links:
                    shutil.copyfile(original, destination)
        manifest[name] = {"repository": repo, "commit": revision, "url": url, "sha256": digest}
        print(name, digest, flush=True)
    (WORK / "sources.json").write_text(json.dumps(manifest, indent=2) + "\n", encoding="utf-8")

if __name__ == "__main__":
    main()
