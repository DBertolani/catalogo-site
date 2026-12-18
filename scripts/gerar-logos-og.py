#!/usr/bin/env python3
"""Gera PNG OG 600x600 sem redesenhar logos."""
import argparse,json,re,sys
from io import BytesIO
from pathlib import Path
from urllib.parse import urlparse
import requests
from PIL import Image,ImageDraw
MIMES={"image/png":"PNG","image/jpeg":"JPEG","image/webp":"WEBP"}
def validate_manifest(data):
    if len(data.get("lojas",[]))!=data.get("total"): raise ValueError("total inválido")
    seen=set()
    for s in data["lojas"]:
        if not s.get("slug") or s["slug"] in seen: raise ValueError("slug ausente/duplicado")
        seen.add(s["slug"])
        for u in s.get("urls_candidatas",[]):
            p=urlparse(u)
            if p.scheme!="https" or not p.netloc: raise ValueError("URL inválida: "+u)
            if re.search(r"favicon|apple-touch-icon|site-icon|faviconv2",u,re.I): raise ValueError("favicon proibido")
            if "mitiendanube" in u.lower(): raise ValueError("mitiendanube proibido")
def fetch_logo(url,session=requests):
    r=session.get(url,timeout=(8,20),allow_redirects=True,headers={"User-Agent":"DEAB-OG/1.0"})
    if r.status_code!=200: raise ValueError("HTTP_"+str(r.status_code))
    if urlparse(r.url).scheme!="https": raise ValueError("URL_FINAL_NAO_HTTPS")
    if len(r.content)>12*1024*1024: raise ValueError("ARQUIVO_MUITO_GRANDE")
    mime=r.headers.get("Content-Type","").split(";")[0].lower().strip()
    if mime not in MIMES: raise ValueError("MIME_NAO_PERMITIDO:"+mime)
    try:
        im=Image.open(BytesIO(r.content))
        if im.format!=MIMES[mime]: raise ValueError("FORMATO_REAL_DIVERGE_DO_MIME")
        im.load()
    except Exception as e: raise ValueError("IMAGEM_INVALIDA:"+type(e).__name__) from e
    return im.convert("RGBA")
def trim_transparent(im):
    bbox=im.getchannel("A").getbbox()
    return im.crop(bbox) if bbox else im
def pale_transparent(im):
    if im.mode!="RGBA" or im.getchannel("A").getextrema()[0]>=255: return False
    px=[p for p in im.getdata() if p[3]>32]
    return bool(px) and sum(1 for r,g,b,a in px if min(r,g,b)>220 and max(r,g,b)-min(r,g,b)<25)/len(px)>.65
def compose_square(im,fundo="auto"):
    im=trim_transparent(im); bg=(255,255,255,255)
    if fundo!="auto":
        h=fundo.lstrip("#"); bg=tuple(int(h[i:i+2],16) for i in (0,2,4))+(255,)
    out=Image.new("RGBA",(600,600),bg); im.thumbnail((408,408),Image.Resampling.LANCZOS)
    out.alpha_composite(im,((600-im.width)//2,(600-im.height)//2))
    return out.convert("RGB")
def run(manifest,output,dry=False):
    data=json.loads(Path(manifest).read_text(encoding="utf-8")); validate_manifest(data)
    if dry: print("DRY-RUN: manifesto válido; %d lojas; sem rede/gravação."%len(data["lojas"])); return 0
    out=Path(output); out.mkdir(parents=True,exist_ok=True)
    report={"total":len(data["lojas"]),"gerados":0,"falhas":0,"lojas":[]}; thumbs=[]
    for s in data["lojas"]:
        row={"slug":s["slug"],"nome":s["nome"],"status":"FALHA","avisos":[],"tentativas_falhas":[]}
        for u in s["urls_candidatas"]:
            try:
                im=fetch_logo(u)
                if pale_transparent(im): row["avisos"].append("POSSIVEL_LOGO_CLARO_EM_FUNDO_BRANCO")
                scale=min(408/im.width,408/im.height)
                if max(im.size)<250 or scale>2.2: row["avisos"].append("BAIXA_RESOLUCAO")
                square=compose_square(im,s.get("fundo","auto")); fn=s["slug"]+"-og.png"
                square.save(out/fn,format="PNG",optimize=True)
                row.update(status="GERADO",url_utilizada=u,arquivo=fn,dimensoes_origem=list(im.size))
                thumbs.append((s["nome"],square.copy())); report["gerados"]+=1; break
            except Exception as e:
                row["tentativas_falhas"].append({"url":u,"erro":str(e)})
        if row["status"]!="GERADO":
            report["falhas"]+=1; row["erro"]=row["tentativas_falhas"][-1]["erro"] if row["tentativas_falhas"] else "SEM_URL"
        report["lojas"].append(row)
    (out/"relatorio-logos.json").write_text(json.dumps(report,ensure_ascii=False,indent=2)+"\n",encoding="utf-8")
    lines=["# Relatório de logos OG","","| Loja | Status | URL utilizada | Avisos/erro |","|---|---|---|---|"]
    for x in report["lojas"]: lines.append("| %s | %s | %s | %s |"%(x["nome"],x["status"],x.get("url_utilizada","—"),", ".join(x["avisos"]) or x.get("erro","—")))
    (out/"relatorio-logos.md").write_text("\n".join(lines)+"\n",encoding="utf-8")
    if thumbs:
        grade=Image.new("RGB",(700,((len(thumbs)+4)//5)*140),"white"); draw=ImageDraw.Draw(grade)
        for i,(name,im) in enumerate(thumbs):
            x=(i%5)*140;y=(i//5)*140; im.thumbnail((100,100));grade.paste(im,(x+20,y+4));draw.text((x+3,y+110),name[:22],fill="black")
        grade.save(out/"preview-grade.png")
    print("Gerados: %d; falhas: %d; total: %d"%(report["gerados"],report["falhas"],report["total"]))
    return 0 if report["falhas"]==0 else 1
if __name__=="__main__":
    p=argparse.ArgumentParser();p.add_argument("--manifest",default="config/logos-og.json");p.add_argument("--output",default="saida-logos-og");p.add_argument("--dry-run",action="store_true");a=p.parse_args();sys.exit(run(a.manifest,a.output,a.dry_run))
