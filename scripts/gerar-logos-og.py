#!/usr/bin/env python3
"""Gera PNG OG 600x600, validando os bytes reais e registrando diagnósticos."""
import argparse
import json
import re
import sys
from io import BytesIO
from pathlib import Path
from urllib.parse import urlparse

import requests
from PIL import Image, ImageDraw, ImageFont

MIMES = {"image/png": "PNG", "image/jpeg": "JPEG", "image/webp": "WEBP"}
FORMATOS_PERMITIDOS = {"PNG", "JPEG", "WEBP"}
USER_AGENT = "CatalogoSiteLogoBuilder/1.0 (+https://ofertasincriveis.deab.com.br)"
ACCEPT = "image/png,image/webp,image/jpeg,image/*;q=0.8"


class LogoError(ValueError):
    def __init__(self, message, diagnostics=None):
        super().__init__(message)
        self.diagnostics = diagnostics or {}


def validate_manifest(data):
    if len(data.get("lojas", [])) != data.get("total"):
        raise ValueError("total inválido")
    seen = set()
    for store in data["lojas"]:
        if not store.get("slug") or store["slug"] in seen:
            raise ValueError("slug ausente/duplicado")
        seen.add(store["slug"])
        for url in store.get("urls_candidatas", []):
            parsed = urlparse(url)
            if parsed.scheme != "https" or not parsed.netloc:
                raise ValueError("URL inválida: " + url)
            if re.search(r"favicon|apple-touch-icon|site-icon|faviconv2", url, re.I):
                raise ValueError("favicon proibido")
            if "mitiendanube" in url.lower():
                raise ValueError("mitiendanube proibido")


def _image_diagnostics(content, mime, status=None):
    info = {
        "http_status": status,
        "content_type": mime or None,
        "primeiros_bytes_hex": content[:24].hex(" ") if content else "",
    }
    if not content:
        return info
    try:
        with Image.open(BytesIO(content)) as im:
            info.update(
                formato_origem=im.format,
                modo_origem=im.mode,
                dimensoes_origem=list(im.size),
            )
    except Exception:
        pass
    return info


def _signature_format(content):
    if content.startswith(b"\x89PNG\r\n\x1a\n"):
        return "PNG"
    if content.startswith(b"\xff\xd8\xff"):
        return "JPEG"
    if content.startswith(b"RIFF") and content[8:12] == b"WEBP":
        return "WEBP"
    return None


def fetch_logo(url, session=requests):
    headers = {"User-Agent": USER_AGENT, "Accept": ACCEPT}
    try:
        response = session.get(
            url, timeout=(8, 20), allow_redirects=True, headers=headers
        )
    except Exception as exc:
        raise LogoError(f"{type(exc).__name__}: {exc}") from exc

    content = response.content or b""
    mime = response.headers.get("Content-Type", "").split(";")[0].lower().strip()
    diagnostics = _image_diagnostics(content, mime, response.status_code)
    if response.status_code != 200:
        raw_body = getattr(response, "text", "") or ""
        readable = re.sub(r"(?is)<(style|script)\b[^>]*>.*?</\1>", " ", raw_body)
        title = re.search(r"(?is)<title[^>]*>(.*?)</title>", readable)
        readable = re.sub(r"(?is)<[^>]+>", " ", readable)
        readable = re.sub(r"\s+", " ", readable).strip()
        body = (f"{title.group(1).strip()} — " if title else "") + readable
        body = body[:1000] or "sem corpo"
        diagnostics["corpo_erro_resumido"] = body
        raise LogoError(f"HTTP_{response.status_code}: {body}", diagnostics)
    if urlparse(response.url).scheme != "https":
        raise LogoError("URL_FINAL_NAO_HTTPS", diagnostics)
    if len(content) > 12 * 1024 * 1024:
        raise LogoError("ARQUIVO_MUITO_GRANDE", diagnostics)

    signature = _signature_format(content)
    # A assinatura dos bytes prevalece sobre o MIME declarado pelo servidor.
    if mime not in MIMES and mime not in ("", "application/octet-stream"):
        raise LogoError("MIME_NAO_PERMITIDO:" + mime, diagnostics)
    if signature not in FORMATOS_PERMITIDOS:
        raise LogoError("ASSINATURA_REAL_NAO_PERMITIDA", diagnostics)
    avisos = []
    if mime in MIMES and MIMES[mime] != signature:
        aviso = f"MIME_DIVERGENTE:{mime}->{signature}"
        avisos.append(aviso)
        diagnostics["avisos"] = avisos

    try:
        with Image.open(BytesIO(content)) as source:
            actual_format = source.format
            diagnostics.update(
                formato_origem=actual_format,
                modo_origem=source.mode,
                dimensoes_origem=list(source.size),
            )
            if actual_format not in FORMATOS_PERMITIDOS or actual_format != signature:
                raise ValueError("formato raster real não permitido")
            source.load()
            # Normaliza P/PA/L/LA/1/CMYK/RGB e demais modos raster antes
            # de qualquer operação de alpha, recorte, luminância ou composição.
            normalized = source.convert("RGBA")
            normalized.load()
            normalized.info["avisos"] = avisos
            return normalized
    except Exception as exc:
        diagnostics.update(_image_diagnostics(content, mime, response.status_code))
        raise LogoError(f"IMAGEM_INVALIDA:{type(exc).__name__}: {exc}", diagnostics) from exc


def trim_transparent(image):
    image = image.convert("RGBA")
    bbox = image.getchannel("A").getbbox()
    return image.crop(bbox) if bbox else image.copy()


def _flattened_pixels(image):
    if hasattr(image, "get_flattened_data"):
        return image.get_flattened_data()
    return image.getdata()


def pale_transparent(image):
    image = image.convert("RGBA")
    if image.getchannel("A").getextrema()[0] >= 255:
        return False
    pixels = [pixel for pixel in _flattened_pixels(image) if pixel[3] > 32]
    return bool(pixels) and (
        sum(
            1 for red, green, blue, alpha in pixels
            if min(red, green, blue) > 220 and max(red, green, blue) - min(red, green, blue) < 25
        ) / len(pixels) > 0.65
    )


def upscale_factor(image):
    image = trim_transparent(image)
    return min(408 / image.width, 408 / image.height)


def compose_square(image, fundo="auto"):
    image = trim_transparent(image)
    factor = min(408 / image.width, 408 / image.height)
    size = (max(1, round(image.width * factor)), max(1, round(image.height * factor)))
    image = image.resize(size, Image.Resampling.LANCZOS)
    # Canvas branco de 600×600 com margem externa fixa de 96 px.
    # Fundo personalizado fica restrito ao bloco interno de 408×408.
    block_background = (255, 255, 255, 255)
    if fundo != "auto":
        value = fundo.lstrip("#")
        block_background = tuple(int(value[index:index + 2], 16) for index in (0, 2, 4)) + (255,)
    block = Image.new("RGBA", (408, 408), block_background)
    block.alpha_composite(image, ((408 - image.width) // 2, (408 - image.height) // 2))
    canvas = Image.new("RGBA", (600, 600), (255, 255, 255, 255))
    canvas.alpha_composite(block, (96, 96))
    return canvas.convert("RGB")


def _preview_font():
    for candidate in (
        "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf",
        "/usr/share/fonts/truetype/liberation2/LiberationSans-Regular.ttf",
        "/usr/share/fonts/truetype/liberation/LiberationSans-Regular.ttf",
    ):
        if Path(candidate).is_file():
            try:
                return ImageFont.truetype(candidate, 11)
            except OSError:
                pass
    return ImageFont.load_default()


def _write_markdown(report, output):
    lines = [
        "# Relatório de logos OG", "",
        f"- Total: **{report['total']}**",
        f"- Geradas: **{report['gerados']}**",
        f"- Falhas: **{report['falhas']}**", "",
        "| Loja | Status | URL utilizada | Avisos/erro |",
        "|---|---|---|---|",
    ]
    for row in report["lojas"]:
        detail = ", ".join(row["avisos"]) or row.get("erro", "—")
        lines.append(
            "| %s | %s | %s | %s |" % (
                row["nome"], row["status"], row.get("url_utilizada", "—"), detail
            )
        )
    hd = sorted(
        (
            row for row in report["lojas"]
            if row["status"] == "GERADO" and "BAIXA_RESOLUCAO" in row["avisos"]
        ),
        key=lambda row: (row.get("dimensoes_origem", [0, 0])[0] * row.get("dimensoes_origem", [0, 0])[1]),
    )
    lines += ["", "## Lojas que precisam de fonte HD (>= 408px)", ""]
    if not hd:
        lines.append("Nenhuma loja sinalizada.")
    else:
        lines += [
            "| Loja | Resolução de origem | Fator de upscale |",
            "|---|---:|---:|",
        ]
        for row in hd:
            dims = row.get("dimensoes_origem", [0, 0])
            lines.append(
                f"| {row['nome']} | {dims[0]}×{dims[1]} | {row.get('UPSCALE_FATOR', 1):.2f}× |"
            )
    (output / "relatorio-logos.md").write_text("\n".join(lines) + "\n", encoding="utf-8")


def run(manifest, output, dry=False, falhar_se_houver_erro=True):
    data = json.loads(Path(manifest).read_text(encoding="utf-8"))
    validate_manifest(data)
    if dry:
        print("DRY-RUN: manifesto válido; %d lojas; sem rede/gravação." % len(data["lojas"]))
        return 0
    destination = Path(output)
    destination.mkdir(parents=True, exist_ok=True)
    report = {"total": len(data["lojas"]), "gerados": 0, "falhas": 0, "lojas": []}
    thumbnails = []
    for store in data["lojas"]:
        row = {
            "slug": store["slug"], "nome": store["nome"], "status": "FALHA",
            "avisos": [], "tentativas_falhas": [],
        }
        for url in store["urls_candidatas"]:
            try:
                image = fetch_logo(url)
                row["avisos"].extend(image.info.get("avisos", []))
                source_size = list(image.size)
                factor = upscale_factor(image)
                if pale_transparent(image):
                    row["avisos"].append("POSSIVEL_LOGO_CLARO_EM_FUNDO_BRANCO")
                if max(source_size) < 250 or factor > 1.8:
                    row["avisos"].append("BAIXA_RESOLUCAO")
                if factor > 1:
                    row["UPSCALE_FATOR"] = round(factor, 4)
                square = compose_square(image, store.get("fundo", "auto"))
                filename = store["slug"] + "-og.png"
                square.save(destination / filename, format="PNG", optimize=True)
                row.update(
                    status="GERADO", url_utilizada=url, arquivo=filename,
                    dimensoes_origem=source_size,
                )
                thumbnails.append((store["nome"], square.copy()))
                report["gerados"] += 1
                break
            except Exception as exc:
                detail = f"{type(exc).__name__}: {exc}"
                diagnostics = getattr(exc, "diagnostics", {})
                row["tentativas_falhas"].append({
                    "url": url, "erro": detail, **diagnostics,
                })
        if row["status"] != "GERADO":
            report["falhas"] += 1
            row["erro"] = row["tentativas_falhas"][-1]["erro"] if row["tentativas_falhas"] else "SEM_URL"
            if row["tentativas_falhas"]:
                row.update({
                    key: value for key, value in row["tentativas_falhas"][-1].items()
                    if key not in ("url", "erro")
                })
        report["lojas"].append(row)

    (destination / "relatorio-logos.json").write_text(
        json.dumps(report, ensure_ascii=False, indent=2) + "\n", encoding="utf-8"
    )
    _write_markdown(report, destination)
    if thumbnails:
        grade = Image.new("RGB", (700, ((len(thumbnails) + 4) // 5) * 140), "white")
        draw = ImageDraw.Draw(grade)
        font = _preview_font()
        for index, (name, image) in enumerate(thumbnails):
            x, y = (index % 5) * 140, (index // 5) * 140
            image.thumbnail((100, 100), Image.Resampling.LANCZOS)
            grade.paste(image, (x + 20, y + 4))
            draw.text((x + 3, y + 110), name[:22], fill="black", font=font)
        grade.save(destination / "preview-grade.png")
    print("Gerados: %d; falhas: %d; total: %d" % (
        report["gerados"], report["falhas"], report["total"]
    ))
    return 1 if report["falhas"] and falhar_se_houver_erro else 0


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--manifest", default="config/logos-og.json")
    parser.add_argument("--output", default="saida-logos-og")
    parser.add_argument("--dry-run", action="store_true")
    parser.add_argument("--falhar-se-houver-erro", action="store_true")
    args = parser.parse_args()
    sys.exit(run(args.manifest, args.output, args.dry_run, args.falhar_se_houver_erro))
