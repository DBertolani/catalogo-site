import test from "node:test";
import assert from "node:assert/strict";
import { __test } from "../functions/api/store-logos.js";

test("valida URLs HTTPS diretas e bloqueia data/base64, SVG, ICO, AVIF, GIF e Google Imagens", () => {
  assert.equal(__test.validateLogoUrl("https://cdn.loja.com.br/logo.png").ok, true);
  assert.equal(__test.validateLogoUrl("http://cdn.loja.com.br/logo.png").ok, false);
  assert.equal(__test.validateLogoUrl("data:image/png;base64,AAAA").ok, false);
  for (const ext of ["svg","ico","avif","gif"]) {
    assert.equal(__test.validateLogoUrl("https://cdn.loja.com.br/logo." + ext).ok, false);
  }
  assert.equal(__test.validateLogoUrl("https://www.google.com/imgres?imgurl=https://loja.com/logo.png").ok, false);
});
test("aceita PNG/JPG/WebP raster de até 500 KB e confere assinatura binária", () => {
  for (const [name,type,bytes] of [
    ["logo.png","image/png",[137,80,78,71,13,10,26,10]],
    ["logo.jpg","image/jpeg",[255,216,255]],
    ["logo.webp","image/webp",[82,73,70,70,0,0,0,0,87,69,66,80]]
  ]) {
    const meta = __test.validateLogoFileMetadata({name,type,size:500*1024});
    assert.equal(meta.ok,true);
    assert.equal(__test.validateLogoBuffer(new Uint8Array(bytes),type),true);
  }
  assert.equal(__test.validateLogoFileMetadata({name:"logo.png",type:"image/png",size:500*1024+1}).ok,false);
  assert.equal(__test.validateLogoFileMetadata({name:"logo.svg",type:"image/svg+xml",size:100}).ok,false);
  assert.equal(__test.validateLogoFileMetadata({name:"logo.avif",type:"image/avif",size:100}).ok,false);
  assert.equal(__test.validateLogoBuffer(new Uint8Array([1,2,3,4]),"image/png"),false);
});
test("chave normalizada do anunciante é estável e sem acentos", () => {
  assert.equal(__test.normalizeAdvertiserKey("Dl Comércio / Xiaomi"), "dl-comercio-xiaomi");
});
test("aplicação automática não substitui foto real nem imagem telegram_post", () => {
  assert.equal(__test.replaceableImage({imagem_url:null}, "fila"), true);
  assert.equal(__test.replaceableImage({imagem_url:"https://ofertasincriveis.deab.com.br/logo.png"}, "ofertas"), true);
  assert.equal(__test.replaceableImage({imagem_url:"https://cdn1.telesco.pe/file/post.jpg",imagem_origem:"telegram_post"}, "fila"), false);
  assert.equal(__test.replaceableImage({imagem_url:"https://a-static.mlcdn.com.br/produto.jpg"}, "ofertas"), false);
  assert.equal(__test.replaceableImage({imagem_url:"https://a-static.mlcdn.com.br/produto.jpg",imagem_origem:"logo_deab"}, "fila"), false);
  assert.equal(__test.needsManualLogo({imagem_url:"https://a-static.mlcdn.com.br/produto.jpg",imagem_origem:"logo_deab"}, "fila"), false);
});
