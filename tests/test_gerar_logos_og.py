import json
import runpy
import sys
import types
import unittest
from io import BytesIO
from pathlib import Path
from unittest.mock import Mock

from PIL import Image

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "scripts"))
g = types.SimpleNamespace(**runpy.run_path(str(ROOT / "scripts" / "gerar-logos-og.py")))


class Tests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.data = json.loads((ROOT / "config/logos-og.json").read_text(encoding="utf-8"))

    def image_bytes(self, mode="RGBA", size=(320, 160), fmt="PNG"):
        image = Image.new(mode, size)
        if mode == "P":
            image.putpalette([20, 40, 60] * 256)
            image.paste(1, (0, 0, *size))
        elif mode == "LA":
            image.putdata([(80, 255)] * (size[0] * size[1]))
        elif mode == "CMYK":
            image.paste((20, 40, 60, 0), (0, 0, *size))
        elif mode in ("RGBA", "RGB"):
            image.paste((20, 40, 60, 255) if mode == "RGBA" else (20, 40, 60), (0, 0, *size))
        stream = BytesIO()
        image.save(stream, format=fmt)
        return stream.getvalue()

    def response(self, content, mime="image/png", status=200, url="https://cdn.example/logo", text=""):
        return Mock(
            status_code=status, url=url, content=content, text=text,
            headers={"Content-Type": mime},
        )

    def test_01_manifest_50(self):
        g.validate_manifest(self.data)
        self.assertEqual(len(self.data["lojas"]), 50)

    def test_02_colombo_malwee_urls(self):
        stores = {item["slug"]: item for item in self.data["lojas"]}
        self.assertEqual(
            stores["camisaria-colombo"]["urls_candidatas"][0],
            "https://cdn.lomadee.com.br/logos/6b5363cb-94b8-42ee-8938-b71a1234eb08/logo",
        )
        self.assertEqual(
            stores["malwee"]["urls_candidatas"][0],
            "https://cdn.lomadee.com.br/logos/c364d4e3-56e2-4da9-a6ea-195716da559a/logo",
        )

    def test_03_no_mitiendanube_or_faviconv2(self):
        urls = " ".join(url for item in self.data["lojas"] for url in item["urls_candidatas"]).lower()
        self.assertNotIn("mitiendanube", urls)
        self.assertNotIn("faviconv2", urls)

    def test_04_http_candidate_rejected(self):
        with self.assertRaisesRegex(ValueError, "URL inválida"):
            g.validate_manifest({"total": 1, "lojas": [{"slug": "x", "urls_candidatas": ["http://x/a"]}]})

    def test_05_http_403_has_diagnostics(self):
        response = self.response(b"denied", status=403, text="access denied")
        with self.assertRaises(g.LogoError) as caught:
            g.fetch_logo("https://cdn.example/logo", Mock(get=Mock(return_value=response)))
        self.assertEqual(caught.exception.diagnostics["http_status"], 403)
        self.assertEqual(caught.exception.diagnostics["content_type"], "image/png")
        self.assertTrue(caught.exception.diagnostics["primeiros_bytes_hex"])

    def test_06_html_svg_gif_rejected_as_octet_stream(self):
        for payload in (b"<html>bad</html>", b"<svg></svg>", b"GIF89a" + b"\x00" * 20):
            response = self.response(payload, "application/octet-stream")
            with self.subTest(payload=payload[:8]):
                with self.assertRaises(g.LogoError):
                    g.fetch_logo("https://cdn.example/logo", Mock(get=Mock(return_value=response)))

    def test_07_jpeg_real_accepted_when_png_mime_declared(self):
        payload = self.image_bytes(mode="RGB", size=(168, 64), fmt="JPEG")
        response = self.response(payload, "image/png")
        image = g.fetch_logo("https://cdn.example/logo", Mock(get=Mock(return_value=response)))
        self.assertEqual(image.mode, "RGBA")
        self.assertEqual(image.size, (168, 64))
        self.assertEqual(image.info["avisos"], ["MIME_DIVERGENTE:image/png->JPEG"])

    def test_08_html_svg_gif_rejected_even_with_png_mime(self):
        for payload in (b"<html><title>bad</title></html>", b"<svg></svg>", b"GIF89a" + b"\x00" * 20):
            response = self.response(payload, "image/png")
            with self.subTest(payload=payload[:8]):
                with self.assertRaises(g.LogoError):
                    g.fetch_logo("https://cdn.example/logo", Mock(get=Mock(return_value=response)))

    def test_09_factor5_dark_square_keeps_white_outer_margin(self):
        source = Image.new("RGBA", (1024, 1024), (37, 37, 37, 255))
        result = g.compose_square(source, "#252525")
        self.assertEqual(result.size, (600, 600))
        self.assertEqual(result.getpixel((0, 300)), (255, 255, 255))
        self.assertEqual(result.getpixel((95, 300)), (255, 255, 255))
        self.assertEqual(result.getpixel((96, 300)), (37, 37, 37))
        self.assertEqual(result.getpixel((503, 300)), (37, 37, 37))
        self.assertEqual(result.getpixel((504, 300)), (255, 255, 255))

    def test_07_octet_stream_png_accepted(self):
        payload = self.image_bytes()
        response = self.response(payload, "application/octet-stream")
        image = g.fetch_logo("https://cdn.example/logo", Mock(get=Mock(return_value=response)))
        self.assertEqual(image.mode, "RGBA")
        self.assertEqual(image.size, (320, 160))

    def test_08_missing_mime_png_accepted(self):
        payload = self.image_bytes()
        response = self.response(payload, "")
        image = g.fetch_logo("https://cdn.example/logo", Mock(get=Mock(return_value=response)))
        self.assertEqual(image.mode, "RGBA")

    def test_09_http_redirect_rejected(self):
        response = self.response(self.image_bytes(), url="http://cdn.example/logo")
        with self.assertRaisesRegex(g.LogoError, "URL_FINAL_NAO_HTTPS"):
            g.fetch_logo("https://cdn.example/logo", Mock(get=Mock(return_value=response)))

    def test_10_palette_mode_converts_to_rgba(self):
        image = g.fetch_logo(
            "https://cdn.example/logo",
            Mock(get=Mock(return_value=self.response(self.image_bytes("P")))),
        )
        self.assertEqual(image.mode, "RGBA")
        self.assertEqual(g.compose_square(image).size, (600, 600))

    def test_11_la_mode_converts_to_rgba(self):
        image = g.fetch_logo(
            "https://cdn.example/logo",
            Mock(get=Mock(return_value=self.response(self.image_bytes("LA")))),
        )
        self.assertEqual(image.mode, "RGBA")
        self.assertEqual(g.compose_square(image).size, (600, 600))

    def test_12_cmyk_mode_converts_to_rgba(self):
        image = g.fetch_logo(
            "https://cdn.example/logo",
            Mock(get=Mock(return_value=self.response(self.image_bytes("CMYK", fmt="JPEG"), "image/jpeg"))),
        )
        self.assertEqual(image.mode, "RGBA")
        self.assertEqual(g.compose_square(image).size, (600, 600))

    def test_13_168x32_upscaled_and_flagged(self):
        source = Image.new("RGBA", (168, 32), (20, 40, 60, 255))
        factor = g.upscale_factor(source)
        square = g.compose_square(source)
        self.assertAlmostEqual(factor, 408 / 168, places=4)
        self.assertEqual(square.size, (600, 600))
        self.assertTrue(factor > 1.8)
        self.assertLess(square.getpixel((96, 300)), (255, 255, 255))

    def test_14_1024_square_downscaled_with_margin(self):
        square = g.compose_square(Image.new("RGBA", (1024, 1024), (20, 40, 60, 255)))
        self.assertEqual(square.size, (600, 600))
        self.assertEqual(square.getpixel((0, 300)), (255, 255, 255))
        self.assertEqual(square.getpixel((95, 300)), (255, 255, 255))
        self.assertEqual(square.getpixel((96, 300)), (20, 40, 60))

    def test_15_pale_transparent_detection(self):
        self.assertTrue(g.pale_transparent(Image.new("RGBA", (80, 80), (250, 250, 250, 180))))
        self.assertFalse(g.pale_transparent(Image.new("RGB", (80, 80), "white")))

    def test_16_user_agent_and_accept_headers(self):
        session = Mock(get=Mock(return_value=self.response(self.image_bytes())))
        g.fetch_logo("https://cdn.example/logo", session)
        headers = session.get.call_args.kwargs["headers"]
        self.assertIn("CatalogoSiteLogoBuilder/1.0", headers["User-Agent"])
        self.assertIn("image/png", headers["Accept"])

    def test_17_http_400_diagnostic_includes_body(self):
        response = self.response(b"bad request", status=400, text="Wikimedia says bad request")
        with self.assertRaises(g.LogoError) as caught:
            g.fetch_logo("https://cdn.example/logo", Mock(get=Mock(return_value=response)))
        self.assertEqual(caught.exception.diagnostics["http_status"], 400)
        self.assertIn("Wikimedia", caught.exception.diagnostics["corpo_erro_resumido"])


if __name__ == "__main__":
    unittest.main()
