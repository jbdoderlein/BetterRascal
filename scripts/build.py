#!/usr/bin/env python3
"""Build the IDE from an explicit runtime SDK and optional library packs."""

import argparse
import json
import re
import shutil
from pathlib import Path, PurePosixPath
from urllib.parse import urlsplit

ROOT = Path(__file__).resolve().parent.parent


def read_manifest(path):
    value = json.loads(path.read_text())
    if not isinstance(value, dict):
        raise ValueError(f"{path}: the manifest must be an object.")
    if not isinstance(value.get("version"), str) or not value["version"]:
        raise ValueError(f"{path}: version must be a nonempty string.")
    return value


def directory(pack, value):
    if not isinstance(value, str) or not value.endswith("/"):
        raise ValueError(f"{pack}: each root must be a relative directory with a final slash.")
    path = PurePosixPath(value)
    if path.is_absolute() or ".." in path.parts or any(c in value for c in "\\:?#"):
        raise ValueError(f"{pack}: invalid root {value!r}.")
    resolved = (pack / value).resolve()
    if not resolved.is_relative_to(pack) or not resolved.is_dir():
        raise ValueError(f"{pack}: root {value!r} is not a directory inside the pack.")


def build(sdk, libraries, root=ROOT):
    sdk = sdk.resolve()
    libraries = [path.resolve() for path in libraries]
    dist = root / "dist"
    for source in [sdk, *libraries]:
        if source.is_relative_to(dist.resolve()):
            raise ValueError("Build inputs must be outside dist/.")
    read_manifest(sdk / "manifest.json")
    for name in ["index.js", "rascal_wasm_interpreter.wasm"]:
        if not (sdk / name).is_file():
            raise ValueError(f"The SDK file is missing: {sdk / name}")
    selected = {}
    owners = {"assetRoots": {}, "projectRoots": {}}
    for pack in libraries:
        manifest = read_manifest(pack / "library.json")
        name = manifest.get("name")
        if not isinstance(name, str) or not re.fullmatch(r"[A-Za-z0-9_-]+", name):
            raise ValueError(f"{pack}: invalid library name.")
        if name in selected:
            raise ValueError(f"The library is selected more than once: {name}")
        dependencies = manifest.get("dependencies")
        if not isinstance(dependencies, list) or any(not isinstance(dep, str) for dep in dependencies):
            raise ValueError(f"{pack}: dependencies must be a list of names.")
        directory(pack, manifest.get("moduleRoot"))
        for field in owners:
            roots = manifest.get(field)
            if not isinstance(roots, dict):
                raise ValueError(f"{pack}: {field} must be an object.")
            for key, value in roots.items():
                if not key:
                    raise ValueError(f"{pack}: invalid {field} key {key!r}.")
                if field == "assetRoots":
                    url = urlsplit(key)
                    if not key.endswith("/") or url.query or url.fragment or not (
                        (key.startswith("/") and not key.startswith("//"))
                        or (url.scheme in ("http", "https") and url.netloc)
                    ):
                        raise ValueError(f"{pack}: invalid asset prefix {key!r}.")
                if field == "projectRoots" and not re.fullmatch(r"[A-Za-z0-9_-]+", key):
                    raise ValueError(f"{pack}: invalid project name {key!r}.")
                if key in owners[field]:
                    raise ValueError(f"{field} key {key!r} occurs in both {owners[field][key]} and {name}.")
                owners[field][key] = name
                directory(pack, value)
        selected[name] = (pack, manifest)
    for name, (_, manifest) in selected.items():
        missing = set(manifest["dependencies"]) - selected.keys()
        if missing:
            raise ValueError(f"{name}: select the required libraries: {', '.join(sorted(missing))}")
    # Validate all inputs before replacing the previous build.
    if dist.exists():
        shutil.rmtree(dist)
    shutil.copytree(root / "src", dist, ignore=shutil.ignore_patterns("INTEGRATION.md"))
    shutil.copytree(sdk, dist / "runtime")
    for name, (pack, _) in selected.items():
        shutil.copytree(pack, dist / "libraries" / name)
    (dist / "libraries.json").write_text(json.dumps([manifest for _, manifest in selected.values()], indent=2) + "\n")
    for name in ["LICENSE", "THIRD_PARTY.md"]:
        shutil.copy2(root / name, dist / name)
    return dist


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("sdk", type=Path, help="Directory with the built runtime SDK.")
    parser.add_argument("--library", type=Path, action="append", default=[], help="Library pack directory. Repeat for each pack.")
    args = parser.parse_args()
    try:
        dist = build(args.sdk, args.library)
    except (OSError, ValueError) as error:
        parser.exit(1, f"Build failed: {error}\n")
    print(f"Built {dist}")


if __name__ == "__main__":
    main()
