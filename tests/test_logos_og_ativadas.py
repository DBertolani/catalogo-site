import json
import unittest
from pathlib import Path
from PIL import Image

ROOT = Path(__file__).resolve().parents[1]
MANIFEST = ROOT / "config" / "logos-og.json"
LOGO_DIR = ROOT / "assets" / "img" / "logos-og"

class LogosOgAtivadasTest(unittest.TestCase):
    def test_50_logos_png_600_por_600(self):
        manifest = json.loads(MANIFEST.read_text(encoding="utf-8"))
        self.assertEqual(manifest.get("total"), 50)
        slugs = [item["slug"] for item in manifest["lojas"]]
        self.assertEqual(len(slugs), 50)
        expected = {f"{slug}-og.png" for slug in slugs}
        actual = {path.name for path in LOGO_DIR.glob("*-og.png")}
        self.assertEqual(actual, expected)
        for filename in sorted(expected):
            path = LOGO_DIR / filename
            self.assertTrue(path.is_file(), filename)
            self.assertGreater(path.stat().st_size, 0, filename)
            with Image.open(path) as image:
                self.assertEqual(image.format, "PNG", filename)
                self.assertEqual(image.size, (600, 600), filename)
                image.verify()

if __name__ == "__main__":
    unittest.main()
