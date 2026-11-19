"""Check SDK packaging, library selection, and failed-build preservation."""

import importlib.util
import json
import tempfile
import unittest
from pathlib import Path

spec = importlib.util.spec_from_file_location("ide_build", Path(__file__).resolve().parents[1] / "scripts/build.py")
ide_build = importlib.util.module_from_spec(spec)
spec.loader.exec_module(ide_build)


class BuildTests(unittest.TestCase):
    def setUp(self):
        parent = Path(__file__).parent / ".tmp"
        parent.mkdir(exist_ok=True)
        self.temp = tempfile.TemporaryDirectory(dir=parent)
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name).resolve()
        (self.root / "src").mkdir()
        (self.root / "src/index.html").write_text("IDE")
        (self.root / "src/INTEGRATION.md").write_text("Instructions")
        for name in ["LICENSE", "THIRD_PARTY.md"]:
            (self.root / name).write_text(name)
        self.sdk = self.root / "sdk"
        self.sdk.mkdir()
        (self.sdk / "manifest.json").write_text('{"version":"1"}')
        (self.sdk / "index.js").write_text("SDK entry")
        (self.sdk / "rascal_wasm_interpreter.wasm").write_bytes(b"SDK wasm")
        (self.sdk / "NOTICE").write_text("SDK notice")

    def pack(self, name, dependencies=()):
        pack = self.root / name
        pack.mkdir()
        for directory in ["src", "assets", "project"]:
            (pack / directory).mkdir()
        (pack / "src/Example.rsc").write_text("module Example")
        (pack / "NOTICE").write_text("Library notice")
        manifest = dict(name=name, version="1", dependencies=list(dependencies), moduleRoot="src/",
                        assetRoots={f"/{name}/": "assets/"}, projectRoots={name: "project/"})
        (pack / "library.json").write_text(json.dumps(manifest))
        return pack

    def build(self, packs=()):
        return ide_build.build(self.sdk, packs, self.root)

    def test_default_and_rebuild_remove_old_packs(self):
        pack = self.pack("sample")
        dist = self.build([pack])
        self.assertTrue((dist / "libraries/sample/NOTICE").is_file())
        self.build()
        self.assertEqual(json.loads((dist / "libraries.json").read_text()), [])
        self.assertFalse((dist / "libraries").exists())
        self.assertTrue((dist / "runtime/NOTICE").is_file())
        self.assertTrue((dist / "LICENSE").is_file())
        self.assertFalse((self.root / "src/runtime").exists())
        self.assertFalse((dist / "INTEGRATION.md").exists())

    def test_selected_dependency_and_manifest(self):
        base = self.pack("base")
        app = self.pack("app", ["base"])
        dist = self.build([app, base])
        manifests = json.loads((dist / "libraries.json").read_text())
        self.assertEqual([entry["name"] for entry in manifests], ["app", "base"])
        self.assertEqual(manifests[0]["dependencies"], ["base"])
        self.assertTrue((dist / "libraries/base/src/Example.rsc").is_file())

    def test_missing_dependency_preserves_previous_build(self):
        dist = self.build()
        with self.assertRaisesRegex(ValueError, "required libraries: base"):
            self.build([self.pack("app", ["base"])])
        self.assertEqual((dist / "index.html").read_text(), "IDE")

    def test_duplicate_library(self):
        pack = self.pack("sample")
        with self.assertRaisesRegex(ValueError, "more than once"):
            self.build([pack, pack])

    def test_conflicting_roots(self):
        first, second = self.pack("first"), self.pack("second")
        manifest = json.loads((second / "library.json").read_text())
        manifest["projectRoots"] = {"first": "project/"}
        (second / "library.json").write_text(json.dumps(manifest))
        with self.assertRaisesRegex(ValueError, "occurs in both"):
            self.build([first, second])

    def test_absolute_asset_prefix(self):
        pack = self.pack("sample")
        manifest = json.loads((pack / "library.json").read_text())
        manifest["assetRoots"] = {"https://cdn.example.org/package/": "assets/"}
        (pack / "library.json").write_text(json.dumps(manifest))
        dist = self.build([pack])
        self.assertEqual(json.loads((dist / "libraries.json").read_text())[0]["assetRoots"], manifest["assetRoots"])

    def test_invalid_library_root(self):
        pack = self.pack("sample")
        for value in ["../", "/tmp/", "https://example.org/", "missing/"]:
            with self.subTest(value=value):
                manifest = json.loads((pack / "library.json").read_text())
                manifest["moduleRoot"] = value
                (pack / "library.json").write_text(json.dumps(manifest))
                with self.assertRaises(ValueError):
                    self.build([pack])

    def test_sdk_validation(self):
        for name in ["manifest.json", "index.js", "rascal_wasm_interpreter.wasm"]:
            with self.subTest(name=name):
                path = self.sdk / name
                content = path.read_bytes()
                path.unlink()
                with self.assertRaises((OSError, ValueError)):
                    self.build()
                path.write_bytes(content)

    def test_input_in_dist_is_rejected(self):
        dist = self.build()
        with self.assertRaisesRegex(ValueError, "outside dist"):
            ide_build.build(dist / "runtime", [], self.root)
        self.assertTrue((dist / "index.html").is_file())


if __name__ == "__main__":
    unittest.main()
