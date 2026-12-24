import importlib.util
import io
import os
import stat
import tarfile
import tempfile
import unittest
from pathlib import Path

spec = importlib.util.spec_from_file_location("extract_update", Path(__file__).with_name("extract-linux-update.py"))
extract_update = importlib.util.module_from_spec(spec)
spec.loader.exec_module(extract_update)


class UpdateExtractionTest(unittest.TestCase):
    def archive(self, directory, entries):
        archive = directory / "update.tar"
        with tarfile.open(archive, "w") as output:
            for name, kind, data in entries:
                item = tarfile.TarInfo(name)
                if kind == "file":
                    item.size = len(data)
                    item.mode = 0o6777
                    output.addfile(item, io.BytesIO(data))
                else:
                    item.type = tarfile.SYMTYPE if kind == "link" else tarfile.FIFOTYPE
                    item.linkname = data
                    output.addfile(item)
        return archive

    def test_real_executable_and_relative_link_preserved_without_write_or_setid(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            stage = root / "stage"
            stage.mkdir()
            archive = self.archive(root, [("./bin/agent", "file", b"complete executable"), ("agent", "link", "bin/agent")])
            self.assertEqual(2, extract_update.extract(archive, stage))
            self.assertEqual(b"complete executable", (stage / "agent").read_bytes())
            self.assertEqual(0o755, stat.S_IMODE((stage / "bin/agent").stat().st_mode))

    def test_rejects_traversal_duplicate_special_and_link_parent(self):
        cases = [
            [("../outside", "file", b"bad")],
            [("/absolute", "file", b"bad")],
            [("bin/agent", "file", b"one"), ("./bin/agent", "file", b"two")],
            [("fifo", "special", "")],
            [("escape", "link", "../outside")],
            [("alias", "link", "real"), ("alias/overwrite", "file", b"bad")],
        ]
        for entries in cases:
            with self.subTest(entries=entries), tempfile.TemporaryDirectory() as directory:
                root = Path(directory)
                stage = root / "stage"
                stage.mkdir()
                archive = self.archive(root, entries)
                with self.assertRaises((ValueError, FileExistsError)):
                    extract_update.extract(archive, stage)
                self.assertFalse((root / "outside").exists())

    def test_rejects_nonempty_staging_without_modifying_existing_file(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            stage = root / "stage"
            stage.mkdir()
            (stage / "original").write_bytes(b"keep")
            archive = self.archive(root, [("original", "file", b"replace")])
            with self.assertRaises(ValueError):
                extract_update.extract(archive, stage)
            self.assertEqual(b"keep", (stage / "original").read_bytes())


if __name__ == "__main__":
    unittest.main()
