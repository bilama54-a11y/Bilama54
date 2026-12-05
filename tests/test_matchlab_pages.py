"""Construction statique : conserver les apps déjà en ligne, sans publier le serveur."""
import io
import sys
import tarfile
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'scripts'))
from build_matchlab_pages import build


class PagesTests(unittest.TestCase):
    def test_import_as_package_in_actions(self):
        import subprocess
        subprocess.run([sys.executable, '-c', 'from scripts.build_matchlab_pages import public_free, build'],
                       cwd=Path(__file__).resolve().parents[1], check=True, capture_output=True)

    def archive(self, folder, files):
        archive = folder / 'site.tar.gz'
        with tarfile.open(archive, 'w:gz') as tar:
            for name, content in files.items():
                data = content.encode()
                entry = tarfile.TarInfo(name)
                entry.size = len(data)
                tar.addfile(entry, io.BytesIO(data))
        return archive

    def test_preserves_existing_apps_and_adds_only_public_files(self):
        with tempfile.TemporaryDirectory() as temp:
            folder = Path(temp)
            archive = self.archive(folder, {'repo-sha/index.html': 'PL homepage',
                'repo-sha/h2h/index.html': 'H2H', 'repo-sha/data/pl.json': '{}',
                'repo-sha/.github/workflows/old.yml': 'not public'})
            output = folder / 'out'
            build(archive, output)
            self.assertEqual((output / 'index.html').read_text(), 'PL homepage')
            self.assertEqual((output / 'h2h/index.html').read_text(), 'H2H')
            self.assertTrue((output / 'data/pl.json').exists())
            self.assertTrue((output / 'matchlab/data/demo.json').exists())
            self.assertTrue((output / 'matchlab/data/free.json').exists())
            self.assertTrue((output / 'matchlab/data/goals.json').exists())
            self.assertTrue((output / 'matchlab/free-data.mjs').exists())
            self.assertTrue((output / 'matchlab/local-data.mjs').exists())
            for name in ('similarity.html', 'similarity.mjs', 'similarity-ui.mjs', 'similarity.css'):
                self.assertTrue((output / 'matchlab' / name).exists())
            self.assertFalse(list((output / 'matchlab').rglob('*.csv')))
            self.assertTrue((output / 'matchlab/app.mjs').exists())
            self.assertFalse((output / '.github').exists())
            self.assertFalse((output / 'scripts').exists())
            self.assertFalse((output / 'matchlab/.env').exists())
            self.assertTrue((output / '.nojekyll').exists())

    def test_rejects_traversal(self):
        with tempfile.TemporaryDirectory() as temp:
            folder = Path(temp)
            archive = self.archive(folder, {'repo-sha/../escape.txt':'bad'})
            with self.assertRaises(ValueError):
                build(archive, folder / 'out')
            self.assertFalse((folder / 'escape.txt').exists())

    def test_requires_existing_homepage(self):
        with tempfile.TemporaryDirectory() as temp:
            folder = Path(temp)
            archive = self.archive(folder, {'repo-sha/other.html':'other'})
            with self.assertRaises(ValueError):
                build(archive, folder / 'out')

    def test_rejects_nonempty_destination(self):
        with tempfile.TemporaryDirectory() as temp:
            folder = Path(temp)
            output = folder / 'out'
            output.mkdir()
            (output / 'keep.txt').write_text('keep')
            with self.assertRaises(ValueError):
                build(folder / 'unused.tar.gz', output)
            self.assertEqual((output / 'keep.txt').read_text(), 'keep')
