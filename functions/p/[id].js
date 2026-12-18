import { fetchProductById } from "../_utils/sheets.js";
import { gerarUrlProduto, extrairCodigoProduto, candidatosIdProduto, buildShortShareUrl } from "../../shared/product-url.mjs";
import { storeLogoUrl } from "../../shared/store-logos.mjs";

// URL 1: Gestor de Ofertas (Manual)
const API_MANUAL = "https://script.google.com/macros/s/AKfycbxfjjVm4HkUnQfUXv8U6iZx1lcJbkxwyVkLyYRjhHpap8_MunaY7goBE_Fwc-_UeNTi8w/exec";

// URL 2: Feeds Automáticos (Catálogo Antigo - Backup de Segurança)
// (Recuperado do seu index antigo)
const API_FEED = "https://script.google.com/macros/s/AKfycbzsLa-esaH96QQnIeQltFvgI2xFOFytbYZwOqW-w565ILJvIBUmI5RNNbNm8-_9S0IaXA/exec";


const texto = (value) => String(value ?? "").trim();

export function sanitizeConsumerDescription(value) {
    return String(value ?? "")
        .replace(/<[^>]*>/g, " ")
        .replace(/👇/g, " ")
        .split(/(?<=[.!?])\s+|[\r\n]+/)
        .filter((part) => !/(?:receber o kit desta postagem|seu link pronto no chat|clique no bot[aã]o abaixo|pegar meu link|gere seu link|gerar seu link|c[oó]digo\s*:)/i.test(part))
        .join(" ")
        .replace(/\s+/g, " ")
        .trim();
}

function descricaoComercialProduto(loja, categoria) {
    const nomeLoja = texto(loja) || "loja parceira";
    const nomeCategoria = texto(categoria);
    const categoriaValida = nomeCategoria && !/^produtos$/i.test(nomeCategoria);
    return "Oferta verificada na loja oficial " + nomeLoja + (categoriaValida ? " na categoria " + nomeCategoria : "") + ". Confira especificações completas, disponibilidade e condições de entrega diretamente no site parceiro.";
}

function normalizarIdRecebido(value) {
    let id = String(value ?? "").trim();
    try { id = decodeURIComponent(id); } catch { /* mantém o valor original se a codificação estiver incompleta */ }
    return id.trim();
}

function idsEquivalentes(a, b) {
    return normalizarIdRecebido(a).toLowerCase() === normalizarIdRecebido(b).toLowerCase();
}

async function buscarAssetPublico(pathname, request, env) {
    const headers = { Accept: "application/json" };
    if (env?.ASSETS?.fetch) {
        try {
            const assetRequest = new Request("https://assets.local" + pathname, { headers });
            const assetResponse = await env.ASSETS.fetch(assetRequest);
            if (assetResponse.ok) return assetResponse;
        } catch (error) {
            console.warn("Leitura pelo binding ASSETS indisponível:", error?.message || error);
        }
    }

    const fallbackUrl = new URL(pathname, request.url);
    return fetch(new Request(fallbackUrl.toString(), { headers }));
}

function normalizarProdutoV2(row = {}) {
    const titulo = texto(row.titulo || row.title || row.nome || row.product_name);
    const precoAtual = row.preco_atual ?? row.preco ?? row.por ?? row.price ?? row.valor;
    const precoOriginal = row.preco_original ?? row.preco_de ?? row.de ?? row.original_price;
    return {
        id: String(row.id ?? row.product_id ?? ""),
        rede: texto(row.rede || row.network || row.origem) || "supabase",
        nome: titulo,
        rating: row.rating,
        review_count: row.review_count,
        preco: precoAtual,
        precoOriginal,
        imagem: texto(row.imagem || row.imagem_url || row.image_url || row.foto),
        imagem_url: texto(row.imagem_url || row.imagem || row.image_url || row.foto),
        logo_url: texto(row.logo_url || row.logo_anunciante_url),
        logo_anunciante_url: texto(row.logo_anunciante_url),
        imagem_origem: texto(row.imagem_origem || row.imagem_tipo || row.image_origin),
        imagem_tipo: texto(row.imagem_tipo || row.imagem_origem || row.image_type),
        banner_promocao_url: texto(row.banner_promocao_url || row.imagem_promocao_url || row.promotion_image_url || row.banner_url || row.imagem_banner),
        imagem_promocao_url: texto(row.imagem_promocao_url || row.banner_promocao_url || row.promotion_image_url || row.banner_url || row.imagem_banner),
        imagem_banner: texto(row.imagem_banner || row.banner_promocao_url || row.imagem_promocao_url || row.promotion_image_url || row.banner_url),
        nome_promocao: texto(row.nome_promocao || row.titulo_promocao || row.promotion_name || row.campaign_name || row.offer_title),
        titulo_produto: texto(row.titulo_produto || row.product_title || row.nome_produto || row.product_name),
        grupo_produto: texto(row.grupo_produto || row.tipo_produto || row.product_type),
        badge: texto(row.badge),
        origem_chave: texto(row.origem_chave),
        anunciante: texto(row.anunciante || row.loja || row.merchant || row.loja_nome),
        lojaParceira: texto(row.anunciante || row.loja || row.merchant || row.loja_nome) || "Loja Parceira",
        marca: texto(row.marca),
        categoria: texto(row.categoria || row.category),
        descricao: sanitizeConsumerDescription(row.descricao || row.detalhes || row.description),
        cupom: texto(row.cupom),
        frete: row.frete ?? row.shipping_rate ?? row.shippingRate,
        shipping_rate: row.shipping_rate ?? row.shippingRate,
        frete_gratis: row.frete_gratis ?? row.freteGratis ?? row.free_shipping ?? row.freeShipping,
        shipping_text: texto(row.shipping_text || row.shippingText || row.shipping_details || row.shippingDetails),
        validadeDe: texto(row.validade_de || row.validadeDe),
        validadeAte: texto(row.validade_ate || row.validadeAte || row.priceValidUntil),
        linkAfiliado: texto(row.link_afiliado || row.link || row.url || row.affiliate_url),
        facebookLink: texto(row.link_afiliado || row.link || row.url || row.affiliate_url),
        origemV2: true
    };
}

async function buscarOfertaCurada(codigoPublico, env = {}) {
    const baseUrl = texto(env.SUPABASE_URL).replace(/\/+$/, "");
    const apiKey = texto(env.SUPABASE_ANON_KEY);
    if (!baseUrl || !apiKey || !codigoPublico) return null;
    try {
        const endpoint = new URL(baseUrl + "/rest/v1/ofertas_curadas");
        endpoint.searchParams.set("select", "*");
        endpoint.searchParams.set("codigo_publico", "eq." + codigoPublico);
        endpoint.searchParams.set("ativo", "eq.true");
        endpoint.searchParams.set("limit", "1");
        const response = await fetch(endpoint, {
            headers: { apikey: apiKey, Authorization: "Bearer " + apiKey, Accept: "application/json", "Accept-Profile": "afiliados" }
        });
        if (!response.ok) return null;
        const rows = await response.json();
        const row = Array.isArray(rows) ? rows.find((item) => item.ativo === true) : null;
        if (!row || !texto(row.titulo) || !texto(row.url_destino)) return null;
        return normalizarProdutoV2({
            ...row, id: row.codigo_publico, rede: row.rede, logo_url: row.logo_url || row.logo_anunciante_url, titulo: row.titulo, descricao: row.descricao || row.detalhes, detalhes: row.detalhes,
            categoria: row.categoria, anunciante: row.anunciante, cupom: row.cupom, preco_atual: row.preco_atual,
            preco_original: row.preco_original, validade_ate: row.validade_ate,
            imagem_url: row.imagem_url, link_afiliado: row.url_destino,
            frete: row.frete, shipping_rate: row.shipping_rate,
            frete_gratis: row.frete_gratis, shipping_text: row.shipping_text
        });
    } catch (error) {
        console.warn("Falha ao consultar oferta curada:", error?.message || error);
        return null;
    }
}

async function buscarOfertaSupabase(id, env = {}) {
    const baseUrl = texto(env.SUPABASE_URL).replace(/\/+$/, "");
    const apiKey = texto(env.SUPABASE_SERVICE_ROLE_KEY || env.SUPABASE_ANON_KEY);
    if (!baseUrl || !apiKey) return null;

    try {
        const endpoint = new URL(baseUrl + "/rest/v1/ofertas");
        endpoint.searchParams.set("select", "*");
        if (/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id)) {
            endpoint.searchParams.set("id", "eq." + id);
        } else {
            const external = id.match(/^(awin|magalu|lomadee|shopee|mercadolivre|amazon)[-_](.+)$/i);
            if (external) endpoint.searchParams.set("rede", "eq." + external[1].toLowerCase());
            endpoint.searchParams.set("produto_id_externo", "eq." + (external ? external[2] : id));
        }
        endpoint.searchParams.set("limit", "1");
        const response = await fetch(endpoint.toString(), {
            headers: {
                apikey: apiKey,
                Authorization: "Bearer " + apiKey,
                Accept: "application/json",
                "Accept-Profile": "afiliados"
            }
        });
        if (!response.ok) {
            console.warn("Busca V2 no Supabase indisponível: HTTP " + response.status);
            return null;
        }
        let rows = await response.json();
        const external = id.match(/^(awin|magalu|lomadee|shopee|mercadolivre|amazon)[-_](.+)$/i);
        if ((!Array.isArray(rows) || !rows.length) && external) {
            const alternate = new URL(baseUrl + "/rest/v1/ofertas");
            alternate.searchParams.set("select", "*");
            alternate.searchParams.set("produto_id_externo", "eq." + id);
            alternate.searchParams.set("limit", "1");
            const alternateResponse = await fetch(alternate.toString(), {
                headers: {
                    apikey: apiKey,
                    Authorization: "Bearer " + apiKey,
                    Accept: "application/json",
                    "Accept-Profile": "afiliados"
                }
            });
            if (alternateResponse.ok) rows = await alternateResponse.json();
        }
        if ((!Array.isArray(rows) || !rows.length) && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id)) { const q = new URL(baseUrl + "/rest/v1/ofertas_fila"); q.searchParams.set("select","*"); q.searchParams.set("id","eq."+id); q.searchParams.set("limit","1"); const qr = await fetch(q.toString(),{headers:{apikey:apiKey,Authorization:"Bearer "+apiKey,Accept:"application/json","Accept-Profile":"afiliados"}}); if(qr.ok){const queue=await qr.json();if(Array.isArray(queue)&&queue.length)rows=queue.map(item=>({...item,ativo:item.ativo!==false}));} }
        if (!Array.isArray(rows) || !rows.length) return null;
        const externalId = external ? external[2] : id;
        const row = rows.find((item) => idsEquivalentes(item.id, id)
            || String(item.produto_id_externo || "") === externalId
            || String(item.produto_id_externo || "") === id);
        if (!row || row.ativo === false) return null;
        const product = normalizarProdutoV2(row);
        return product.nome ? product : null;
    } catch (error) {
        console.warn("Falha na busca V2 do Supabase:", error?.message || error);
        return null;
    }
}

function decodificarIndiceV2(data) {
    if (Array.isArray(data)) return data;
    const rows = Array.isArray(data?.itens) ? data.itens : [];
    const dict = data?.dicionarios;
    if (dict) {
        const hasBrands = Array.isArray(dict.marcas);
        return rows.map((row) => ({
            id: row[0],
            titulo: row[1],
            anunciante: dict.anunciantes?.[row[2]] || "",
            categoria: dict.categorias?.[row[3]] || "",
            marca: hasBrands && row[4] >= 0 ? (dict.marcas?.[row[4]] || "") : "",
            preco_atual: row[hasBrands ? 5 : 4],
            preco_original: row[hasBrands ? 6 : 5],
            desconto_percentual: row[hasBrands ? 7 : 6],
            rede: dict.redes?.[row[hasBrands ? 8 : 7]] || "awin",
            bloco: dict.blocos?.[row[hasBrands ? 9 : 8]] || ""
        }));
    }
    const fields = Array.isArray(data?.campos) ? data.campos : [];
    return rows.map((row) => Object.fromEntries(fields.map((field, index) => [field, row[index]])));
}

async function buscarCupomEstatico(id, request, env) {
    try {
        const response = await buscarAssetPublico("/data/cupons.json", request, env);
        if (!response.ok) return null;
        const dados = await response.json();
        if (!Array.isArray(dados)) return null;
        const cupom = dados.find((item) => idsEquivalentes(item.id, id));
        if (!cupom || !texto(cupom.cupom) || !texto(cupom.link_afiliado)) return null;
        return {
            id: texto(cupom.id),
            loja: texto(cupom.loja) || "Loja parceira",
            categoria: texto(cupom.categoria),
            descricao: texto(cupom.descricao) || "Cupom de desconto",
            codigo: texto(cupom.cupom),
            link: texto(cupom.link_afiliado),
            dataFim: texto(cupom.data_fim),
            imagem: texto(cupom.imagem_url || cupom.imagem || cupom.image_url)
        };
    } catch (error) {
        console.warn("Falha na busca do cupom estático:", error?.message || error);
        return null;
    }
}

function gerarHtmlCupom(cupom, currentUrl) {
    const loja = texto(cupom.loja) || "Loja parceira";
    const codigo = texto(cupom.codigo);
    const descricaoPromocao = texto(cupom.descricao);
    const validade = cupom.dataFim
        ? new Date(cupom.dataFim + "T12:00:00").toLocaleDateString("pt-BR")
        : "";
    const titulo = descricaoPromocao
        ? descricaoPromocao + " — Cupom " + loja
        : "Cupom " + loja + ": " + codigo;
    const descricaoOg = [
        descricaoPromocao,
        "Use o código " + codigo + " na " + loja,
        validade ? "Válido até " + validade : ""
    ].filter(Boolean).join(" • ");
    const idCupom = texto(cupom.id).replace(/^cupom-/i, "");
    const canonicalUrl = "https://ofertasincriveis.deab.com.br/p/cupom-" + encodeURIComponent(idCupom);
    const imagemPadrao = "https://ofertasincriveis.deab.com.br/logo.png";
    const imagem = urlImagemOpenGraph(cupom.imagem, { lojaParceira: loja });
    const linkSeguro = escapeHtmlAttribute(cupom.link);
    const shortUrl = buildShortShareUrl({ id: cupom.id, tipo: "cupom" });
    const mensagem = [
        "Olha esse cupom da *" + loja + "*!",
        "",
        ...(descricaoPromocao ? ["*" + descricaoPromocao + "*"] : []),
        "Código: *" + codigo + "*",
        ...(validade ? ["Válido até: _" + validade + "_"] : []),
        "",
        "Link: " + shortUrl
    ].join("\n");

    return `<!DOCTYPE html>
<html lang="pt-br">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtmlAttribute(titulo)} | DEAB Ofertas Incríveis</title>
<meta name="description" content="${escapeHtmlAttribute(descricaoOg)}">
<link rel="canonical" href="${escapeHtmlAttribute(canonicalUrl)}">
<meta name="robots" content="index, follow, max-image-preview:large">
<meta property="og:type" content="website">
<meta property="og:site_name" content="DEAB Ofertas Incríveis">
<meta property="og:locale" content="pt_BR">
<meta property="og:title" content="${escapeHtmlAttribute(titulo)}">
<meta property="og:description" content="${escapeHtmlAttribute(descricaoOg)}">
<meta property="og:image" content="${escapeHtmlAttribute(imagem)}">
<meta property="og:image:secure_url" content="${escapeHtmlAttribute(imagem)}">
<meta property="og:image:alt" content="${escapeHtmlAttribute(titulo)}">
<meta property="og:url" content="${escapeHtmlAttribute(canonicalUrl)}">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="${escapeHtmlAttribute(titulo)}">
<meta name="twitter:description" content="${escapeHtmlAttribute(descricaoOg)}">
<meta name="twitter:image" content="${escapeHtmlAttribute(imagem)}">
<style>
*{box-sizing:border-box}body{margin:0;padding:24px;background:#f0f2f5;color:#333;font-family:Arial,sans-serif;min-height:100vh;display:grid;place-items:center}.card{width:100%;max-width:560px;background:#fff;border-radius:16px;padding:30px;box-shadow:0 5px 24px rgba(0,0,0,.08);text-align:center}.store{color:#667085;font-weight:700;text-transform:uppercase;font-size:.85rem}h1{font-size:1.55rem;line-height:1.35}.code{margin:22px 0;padding:18px;border:2px dashed #2196f3;background:#e3f2fd;border-radius:9px;color:#0d47a1;font:bold 1.8rem monospace;overflow-wrap:anywhere;cursor:pointer}.code:focus-visible{outline:3px solid #0d47a1;outline-offset:3px}.copy-feedback{min-height:1.3em;margin:-12px 0 14px;color:#16803c;font-size:.9rem;font-weight:700}.validity{color:#667085;font-size:.9rem;margin:14px 0 22px}.button{display:block;padding:15px;border-radius:9px;background:#007bff;color:#fff;text-decoration:none;font-weight:700}.share{display:inline-block;margin-top:18px;color:#007bff;text-decoration:none;font-weight:700}
</style>
</head>
<body><main class="card">
<div class="store">${escapeHtml(cupom.loja)}</div>
<h1>${escapeHtml(descricaoPromocao || "Cupom de desconto")}</h1>
<div>Use o código:</div><div class="code" id="couponCode" role="button" tabindex="0" aria-label="Copiar código do cupom">${escapeHtml(cupom.codigo)}</div>
<div class="copy-feedback" id="copyFeedback" role="status" aria-live="polite"></div>
${validade ? `<div class="validity">Válido até ${escapeHtml(validade)}</div>` : ""}
<a class="button" id="goStore" href="${linkSeguro}" target="_blank" rel="noopener">Ir para a loja e aproveitar</a>
<a class="share" href="https://wa.me/?text=${encodeURIComponent(mensagem)}" target="_blank" rel="noopener">Compartilhar no WhatsApp</a>
</main>
<script>
(() => {
    const codigo = ${JSON.stringify(cupom.codigo).replace(/</g, "\\u003c")};
    const caixa = document.getElementById("couponCode");
    const botao = document.getElementById("goStore");
    const feedback = document.getElementById("copyFeedback");
    let redirecionamentoPendente = false;
    async function copiarCupom(redirecionar) {
        if (redirecionamentoPendente) return;
        try {
            await navigator.clipboard.writeText(codigo);
            feedback.textContent = "Cupom copiado!";
        } catch (error) {
            feedback.textContent = "Não foi possível copiar automaticamente.";
        }
        if (redirecionar) {
            redirecionamentoPendente = true;
            window.setTimeout(() => { window.location.href = botao.href; }, 650);
        } else {
            window.setTimeout(() => { feedback.textContent = ""; }, 2200);
        }
    }
    caixa.addEventListener("click", () => copiarCupom(false));
    caixa.addEventListener("keydown", (event) => {
        if (event.key === "Enter" || event.key === " ") {
            event.preventDefault();
            copiarCupom(false);
        }
    });
    botao.addEventListener("click", (event) => {
        event.preventDefault();
        copiarCupom(true);
    });
})();
</script>
</body></html>`;
}
function htmlErroCupom(id) {
    return `<!DOCTYPE html><html lang="pt-br"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Cupom indisponível</title></head><body style="font-family:Arial,sans-serif;text-align:center;padding:48px;color:#333"><h1>Cupom indisponível</h1><p>Este cupom não está mais disponível ou não foi encontrado.</p><p><a href="/Cupons">Ver cupons ativos</a></p></body></html>`;
}

async function buscarOfertaAwinOfertas(id, request, env) {
    try {
        const response = await buscarAssetPublico("/data/awin-ofertas.json", request, env);
        if (!response.ok) return null;
        const ofertas = await response.json();
        if (!Array.isArray(ofertas)) return null;
        const legado = id.match(/^awin_of_([a-f0-9]{10})$/i);
        const novo = id.match(/^oferta-([a-f0-9]{10})$/i);
        const hash = legado?.[1] || novo?.[1] || "";
        const row = ofertas.find((item) => {
            const itemId = String(item?.id ?? "");
            return itemId === id || (hash && (itemId.toLowerCase() === "oferta-" + hash.toLowerCase() || itemId.toLowerCase() === "awin_of_" + hash.toLowerCase()));
        });
        if (!row) return null;
        const product = normalizarProdutoV2({ ...row, rede: "awin" });
        if (!product.nome || !product.linkAfiliado) return null;
        return product;
    } catch (error) {
        console.warn("Falha na busca direta em data/awin-ofertas.json:", error?.message || error);
        return null;
    }
}

async function buscarProdutoEstaticoV2(id, request, env) {
    try {
        const indexResponse = await buscarAssetPublico("/data/indice-busca.json", request, env);
        if (!indexResponse.ok) return null;
        const indexData = await indexResponse.json();
        const indexed = decodificarIndiceV2(indexData).find((item) => idsEquivalentes(item.id, id));
        if (!indexed) return null;

        let blockName = texto(indexed.bloco);
        if (!blockName && Number.isInteger(indexed.bloco_numero)) {
            blockName = "bloco-" + String(indexed.bloco_numero).padStart(2, "0") + ".json";
        }
        if (!/^bloco-\d+\.json$/i.test(blockName)) return null;

        const blockResponse = await buscarAssetPublico("/data/blocos/" + blockName, request, env);
        if (!blockResponse.ok) return null;
        const products = await blockResponse.json();
        if (!Array.isArray(products)) return null;
        const row = products.find((item) => idsEquivalentes(item.id, id));
        if (!row) return null;
        const product = normalizarProdutoV2(row);
        return product.nome ? product : null;
    } catch (error) {
        console.warn("Falha na busca V2 dos arquivos estáticos:", error?.message || error);
        return null;
    }
}

function escapeHtmlAttribute(value) {
    return String(value ?? "").replace(/[&<>"']/g, (character) => ({
        "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
    })[character]);
}

function escapeHtml(value) {
    return String(value ?? "").replace(/[&<>]/g, (character) => ({
        "&": "&amp;", "<": "&lt;", ">": "&gt;"
    })[character]);
}

export const __test = {
    normalizarProdutoV2, descricaoComercialProduto, imagemCompartilhavelValida,
    validarImagemCompartilhavel, escolherImagemOpenGraph, ofertaEhVitrineOuGrupo,
    logoDiretoMarcaHd, urlImagemOpenGraph, gerarHtmlProduto, buscarImagemFila
};

export async function onRequest(context) {
    let recebido = "";

    try {
        const { params = {}, env = {}, request } = context || {};
        recebido = normalizarIdRecebido(params.id);
        const cupomSolicitado = recebido.toLowerCase().startsWith("cupom-");
        const idValido = cupomSolicitado
            ? /^cupom-[a-z0-9][a-z0-9_-]{0,199}$/i.test(recebido)
            : /^[a-z0-9][a-z0-9_-]{0,219}$/i.test(recebido);
        if (!idValido) {
            return new Response(htmlErro(""), {
                status: 404,
                headers: { "Content-Type": "text/html; charset=utf-8" }
            });
        }
        if (recebido.toLowerCase().startsWith("cupom-")) {
            const cupom = await buscarCupomEstatico(recebido, request, env);
            if (!cupom) return new Response(htmlErroCupom(recebido), {
                status: 404,
                headers: { "Content-Type": "text/html; charset=utf-8" }
            });
            cupom.imagem = (await escolherImagemOpenGraph({ imagem: cupom.imagem, lojaParceira: cupom.loja }, env)).url;
            return new Response(gerarHtmlCupom(cupom, request.url), {
                headers: { "Content-Type": "text/html; charset=utf-8" }
            });
        }

        const codigoExtraido = extrairCodigoProduto(recebido);
        const codigoDaRotaCurta = /^oferta-(.+)$/i.exec(recebido)?.[1] || "";
        const matchOferta = recebido.match(/(?:^|-)((?:oferta-[a-f0-9]{10}|awin_of_[a-f0-9]{10}))$/i);
        const idOfertaAwin = matchOferta ? matchOferta[1] : (/^(?:oferta-[a-f0-9]{10}|awin_of_[a-f0-9]{10})$/i.test(codigoExtraido) ? codigoExtraido : "");
        const codigo = idOfertaAwin || codigoDaRotaCurta || codigoExtraido;
        const candidatos = [...new Set(candidatosIdProduto(codigo))];
        let produto = null;
        let idEncontrado = "";
        let origemProduto = "";

        if (idOfertaAwin) {
            produto = await buscarOfertaAwinOfertas(idOfertaAwin, request, env);
            if (produto) origemProduto = "awin-ofertas";
            if (!produto) {
                produto = await buscarOfertaCurada(idOfertaAwin, env);
                if (produto) origemProduto = "supabase-curadas";
            }
            if (!produto) {
                produto = await buscarProdutoEstaticoV2(idOfertaAwin, request, env);
                if (produto) origemProduto = "catalogo-estatico";
            }
            if (produto) idEncontrado = String(produto.id || idOfertaAwin);
        }

        if (!produto) for (const candidato of candidatos) {
            try {
                produto = await buscarOfertaCurada(candidato, env);
                if (produto) origemProduto = "supabase-curadas";
                if (!produto) {
                    produto = await buscarOfertaSupabase(candidato, env);
                    if (produto) origemProduto = "supabase";
                }
                if (!produto) {
                    produto = await buscarProdutoEstaticoV2(candidato, request, env);
                    if (produto) origemProduto = "catalogo-estatico";
                }
                if (!produto) {
                    const produtoKV = await fetchProductById(env, candidato);
                    if (produtoKV) { produto = produtoKV; origemProduto = "legado-sheets"; }
                }
                if (!produto) {
                    const res = await fetch(`${API_MANUAL}?type=ofertas`);
                    if (res.ok) {
                        const dados = await res.json();
                        const oferta = Array.isArray(dados) ? dados.find(o => String(o.id).trim() === candidato) : null;
                        if (oferta) { produto = converterOfertaParaProduto(oferta); origemProduto = "oferta-manual"; }
                    }
                }
                if (!produto) {
                    const res = await fetch(`${API_FEED}?api=produto&id=${encodeURIComponent(candidato)}`);
                    if (res.ok) {
                        const dados = await res.json();
                        if (dados && dados.id) { produto = dados; origemProduto = "feed-legado"; }
                    }
                }
            } catch (error) {
                console.warn("Falha ao resolver produto pelo identificador", candidato, error?.message || error);
                produto = null;
            }
            if (produto) {
                idEncontrado = String(produto.id || candidato);
                break;
            }
        }

        if (!produto) return new Response(htmlErro(recebido), {
            status: 404,
            headers: { "Content-Type": "text/html; charset=utf-8" }
        });

        const descricaoComplementar = sanitizeConsumerDescription(produto.descricao || produto.detalhes || produto.description || "");
        produto = {
            ...produto,
            id: String(produto.id || idEncontrado || codigo),
            descricao: descricaoComplementar,
            descricaoComplementar,
            rede: produto.rede || produto.network || (origemProduto === "legado-sheets" ? "manual" : (/^awin-/i.test(idEncontrado) || /^\d+$/.test(idEncontrado) ? "awin" : "manual")),
            nome: produto.nome || produto.titulo || produto.title || "Produto"
        };
        if (!produto.descricao) produto.descricao = descricaoComercialProduto(produto.lojaParceira || produto.anunciante, produto.categoria);

        const origin = "https://ofertasincriveis.deab.com.br";
        const idCurado = /^oferta-[a-f0-9]{10}$/i.test(String(produto.id || ""));
        const canonicalUrl = idCurado
            ? origin + "/p/" + String(produto.id).toLowerCase()
            : gerarUrlProduto({ id: produto.id, titulo: produto.nome, rede: produto.rede }, origin);
        const requestPath = new URL(request.url).pathname.replace(/\/$/, "");
        const canonicalPath = new URL(canonicalUrl).pathname;
        if (new URL(request.url).origin !== origin || requestPath !== canonicalPath) {
            const urlRedirecionamento = new URL(canonicalUrl);
            // Mantém parâmetros de rastreamento/compartilhamento ao normalizar o caminho.
            urlRedirecionamento.search = new URL(request.url).search;
            return new Response(null, {
                status: 301,
                headers: {
                    Location: urlRedirecionamento.toString(),
                    "Cache-Control": "public, max-age=3600"
                }
            });
        }

        // Valida a foto/banner e só depois procura uma logo oficial completa do anunciante.
        const imagemMeta = await escolherImagemOpenGraph(produto, env);
        return new Response(gerarHtmlProduto(produto, canonicalUrl, imagemMeta.url, imagemMeta.mime), {
            status: 200,
            headers: { "Content-Type": "text/html; charset=utf-8" }
        });
    } catch (error) {
        console.error("Falha segura ao resolver página dinâmica:", error?.message || error);
        return new Response(htmlErro(""), {
            status: 404,
            headers: { "Content-Type": "text/html; charset=utf-8" }
        });
    }
}

// --- FUNÇÕES AUXILIARES ---

function converterOfertaParaProduto(oferta) {
    return {
        id: String(oferta.id || ""),
        rede: "supabase",
        nome: oferta.titulo,
        preco: oferta.por || oferta.de,
        imagem: oferta.imagem,
        lojaParceira: oferta.loja,
        marca: oferta.marca || "Oferta",
        categoria: "Oferta Relâmpago",
        descricao: oferta.descricao,
        linkAfiliado: oferta.link,
        facebookLink: oferta.link,
        rating: oferta.rating,
        review_count: oferta.review_count
    };
}

function parseMoney(val) {
    if (typeof val === "number") return Number.isFinite(val) ? val : null;
    const raw = String(val ?? "").trim().replaceAll("R$", "").replaceAll(" ", "");
    if (!raw) return null;
    const normalized = raw.includes(",")
        ? raw.replaceAll(".", "").replace(",", ".")
        : raw;
    const number = Number(normalized);
    return Number.isFinite(number) ? number : null;
}

function formatMoney(val) {
    const number = parseMoney(val);
    if (number === null || number <= 0) return "Consulte";
    return number.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
}

function htmlErro(id) {
    return `
    <!DOCTYPE html>
    <html lang="pt-br">
    <head>
	<!-- Google tag (gtag.js) -->
<script async src="https://www.googletagmanager.com/gtag/js?id=G-BFZP55CRFY"></script>
<script>
  window.dataLayer = window.dataLayer || [];
  function gtag(){dataLayer.push(arguments);}
  gtag('js', new Date());

  gtag('config', 'G-BFZP55CRFY');
</script>
        <meta charset="UTF-8">
        <meta name="viewport" content="width=device-width, initial-scale=1.0">
        <title>Produto não encontrado</title>
        <link href="https://fonts.googleapis.com/css2?family=Montserrat:wght@400;700&family=Open+Sans:wght@400;600&display=swap" rel="stylesheet">
        <style>
            body { font-family: 'Open Sans', sans-serif; text-align: center; padding: 50px; color: #333; background: #f8f9fa;}
            h1 { color: #d32f2f; font-family: 'Montserrat', sans-serif; }
            a { color: #007bff; text-decoration: none; font-weight: bold; }
            .container { max-width: 600px; margin: 0 auto; background: white; padding: 40px; border-radius: 12px; box-shadow: 0 4px 15px rgba(0,0,0,0.05); }
        </style>
    </head>
    <body>
        <div class="container">
            <h1>Produto Indisponível</h1>
            <p>O produto solicitado não foi encontrado ou está indisponível.</p>
            <br>
            <p><a href="/catalogo">Ver outras ofertas no Catálogo</a></p>
        </div>
    </body>
    </html>`;
}

function urlPublicaSegura(value, fallback = "") {
    const raw = String(value ?? "").trim();
    if (!/^https:\/\//i.test(raw)) return fallback;
    try {
        const url = new URL(raw);
        if (url.protocol !== "https:" || !url.hostname || url.username || url.password) return fallback;
        return url.toString();
    } catch {
        return fallback;
    }
}

// Compatibilidade com o teste legado: logo.clearbit.com foi removido dos fallbacks ativos.
function dominioLogoHd(produto = {}) {
    const contexto = (String(produto.marca || "") + " " + String(produto.lojaParceira || produto.anunciante || "")).normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
    const marcas = [
        [/\bstanley\b/, "stanley1913.com.br"], [/\bmalwee\b/, "malwee.com.br"],
        [/\bcarrefour\b/, "carrefour.com.br"], [/\bkabum\b/, "kabum.com.br"],
        [/\bbelezana\s?web\b|\bbeleza na web\b/, "belezanaweb.com.br"],
        [/\bxiaomi\b|\bmibrasil\b|\bredmi\b|\bpoco\b/, "mi.com"], [/\bcolumbia\b/, "columbiasportswear.com.br"],
        [/\bfast\s?shop\b/, "fastshop.com.br"], [/\bsamsung\b/, "samsung.com"],
        [/\bmotorola\b/, "motorola.com.br"], [/\blg\b/, "lg.com"],
        [/\belectrolux\b/, "electrolux.com.br"], [/\bconsul\b/, "consul.com.br"],
        [/\bbrastemp\b/, "brastemp.com.br"], [/\bmagazine\s?luiza\b|\bmagalu\b/, "magazineluiza.com.br"], [/\bapple\b/, "apple.com"],
        [/\btramontina\b/, "tramontina.com.br"], [/\bphilips\b/, "philips.com"],
        [/\bgazin\b/, "gazin.com.br"], [/\bkappesberg\b/, "kappesberg.com"],
        [/\bcamisaria\s+colombo\b/, "camisariacolombo.com.br"], [/\bshopinfo\b/, "shopinfo.com.br"]
    ];    const match = marcas.find(([pattern]) => pattern.test(contexto));
    if (match) return match[1];
    try {
        const tracked = new URL(String(produto.linkAfiliado || produto.link_afiliado || ""));
        const destination = /^(?:www\.)?awin1?\.com$/i.test(tracked.hostname) && tracked.searchParams.get("ued")
            ? new URL(tracked.searchParams.get("ued")) : tracked;
        const host = destination.hostname.toLowerCase().replace(/^www\./, "");
        if (host && !/(?:awin1?\.com|t\.me|telegram\.me|oi\.deab\.com\.br)/i.test(host)) return host;
    } catch {}
    return "";
}

function logoDiretoMarcaHd(produto = {}) {
    const domain = dominioLogoHd(produto);
    if (domain === "stanley1913.com" || domain === "stanley1913.com.br") {
        return "https://www.stanley1913.com/cdn/shop/files/Stanley_Horizontal_x320_b3ec2ef4-fa76-454a-b900-c4055137902d.webp?height=628&pad_color=fff&v=1706751331&width=1200";
    }
    const logos = {
        "magazineluiza.com.br": "https://ps-core-universo-magalu-storage.magazineluiza.com.br/media/logo_influ_magalu_original_vertical_fundo_claro_b8389d7363.png?w=384&q=75",
        "kappesberg.com": "https://kappesberg.vtexassets.com/assets/vtex.file-manager-graphql/images/fd7a12cf-2a46-4690-9ed3-c9a2eb8d1ba3___6e6ebdc7efc1144ec128539950638d20.png",
        "mi.com": "https://upload.wikimedia.org/wikipedia/commons/thumb/a/ae/Xiaomi_logo_%282021-%29.svg/512px-Xiaomi_logo_%282021-%29.svg.png",
        "gazin.com.br": "https://cdn.lomadee.com.br/logos/bb109aaa-cf69-45ba-8d0f-c3feb6fe8997/logo",
        "mobly.com.br": "https://logodownload.org/wp-content/uploads/2020/02/mobly-logo.png",
        "britania.com.br": "https://logodownload.org/wp-content/uploads/2017/04/britania-logo.png"
    };
    return logos[domain] || "";
}
function logoFaviconMarcaHd(produto = {}) {
    const domain = dominioLogoHd(produto);
    return domain ? "https://t3.gstatic.com/faviconV2?client=SOCIAL&type=FAVICON&fallback_opts=TYPE,SIZE,URL&url=https://" + domain + "&size=256" : "";
}
function urlImagemOpenGraph(value, produto = {}) {
    const fallback = "https://ofertasincriveis.deab.com.br/logo.png";
    const raw = String(value ?? "").trim();
    const baixaResolucao = /\.svg(?:$|[?#])|\.ico(?:$|[?#])|google\.com\/s2\/favicons|favicon(?!v2)|(?:^|[\/_-])(?:16|24|32|48|64|96|128)x(?:16|24|32|48|64|96|128)(?:[\/_?.-]|$)|(?:^|[?&])(?:sz|size|width|height|w|h)=(?:[1-9]?[0-9]|1[0-7][0-9])(?:&|$)/i;
    if (/^https:\/\//i.test(raw) && !baixaResolucao.test(raw)) {
        try {
            const url = new URL(raw);
            if (url.protocol === "https:" && url.hostname && !url.username && !url.password) return url.toString();
        } catch { /* segue para fallback */ }
    }
    return logoDiretoMarcaHd(produto) || logoFaviconMarcaHd(produto) || fallback;
}

function lerDimensoesImagem(bytes, mime) {
    const data = new Uint8Array(bytes);
    const u16 = (offset) => (data[offset] << 8) | data[offset + 1];
    const u32 = (offset) => ((data[offset] * 0x1000000) + (data[offset + 1] << 16) + (data[offset + 2] << 8) + data[offset + 3]) >>> 0;
    if (mime === "image/png" && data.length >= 24 && data[0] === 137 && data[1] === 80) return { width: u32(16), height: u32(20) };
    if (mime === "image/gif" && data.length >= 10) return { width: data[6] | (data[7] << 8), height: data[8] | (data[9] << 8) };
    if (mime === "image/jpeg" && data[0] === 0xff && data[1] === 0xd8) {
        let offset = 2;
        while (offset + 9 < data.length) {
            if (data[offset] !== 0xff) { offset++; continue; }
            const marker = data[offset + 1];
            if (marker === 0xd8 || marker === 0xd9 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) { offset += 2; continue; }
            const length = u16(offset + 2);
            if (length < 2 || offset + 2 + length > data.length) break;
            if ([0xc0,0xc1,0xc2,0xc3,0xc5,0xc6,0xc7,0xc9,0xca,0xcb,0xcd,0xce,0xcf].includes(marker)) {
                return { height: u16(offset + 5), width: u16(offset + 7) };
            }
            offset += 2 + length;
        }
    }
    if (mime === "image/webp" && data.length >= 30 && String.fromCharCode(...data.slice(0, 4)) === "RIFF") {
        const chunk = String.fromCharCode(...data.slice(12, 16));
        if (chunk === "VP8X") {
            const width = 1 + data[24] + (data[25] << 8) + (data[26] << 16);
            const height = 1 + data[27] + (data[28] << 8) + (data[29] << 16);
            return { width, height };
        }
        if (chunk === "VP8 " && data.length >= 30) {
            return { width: (data[26] | (data[27] << 8)) & 0x3fff, height: (data[28] | (data[29] << 8)) & 0x3fff };
        }
        if (chunk === "VP8L" && data.length >= 25 && data[20] === 0x2f) {
            const width = 1 + (((data[22] & 0x3f) << 8) | data[21]);
            const height = 1 + (((data[24] & 0x0f) << 10) | (data[23] << 2) | ((data[22] & 0xc0) >> 6));
            return { width, height };
        }
    }
    return null;
}

async function validarImagemCompartilhavel(value) {
    const url = urlPublicaSegura(value, "");
    if (!url || /\.svg(?:$|[?#])|\.ico(?:$|[?#])|google\.com\/s2\/favicons|favicon(?!v2)|(?:^|[\/_-])(?:16|24|32|48|64|96|128)x(?:16|24|32|48|64|96|128)(?:[\/_?.-]|$)|(?:^|[?&])(?:sz|size|width|height|w|h)=(?:[1-9]?[0-9]|1[0-7][0-9])(?:&|$)/i.test(url)) return null;
    try {
        const response = await fetch(url, {
            headers: { Accept: "image/webp,image/png,image/jpeg", Range: "bytes=0-65535" },
            redirect: "follow", signal: AbortSignal.timeout(4500)
        });
        let finalUrl;
        try { finalUrl = new URL(response.url || url.toString()); } catch { return null; }
        if (finalUrl.protocol !== "https:" || !finalUrl.hostname || finalUrl.username || finalUrl.password) {
            try { await response.body?.cancel(); } catch {}
            return null;
        }
        const mime = String(response.headers.get("content-type") || "").split(";")[0].trim().toLowerCase();
        if (!response.ok || !["image/jpeg", "image/png", "image/webp"].includes(mime) || !response.body) return null;
        const reader = response.body.getReader(), chunks = [];
        let size = 0;
        while (size < 65536) {
            const part = await reader.read();
            if (part.done) break;
            const take = part.value.subarray(0, Math.max(0, 65536 - size));
            chunks.push(take); size += take.length;
            if (take.length < part.value.length) break;
        }
        try { await reader.cancel(); } catch {}
        const bytes = new Uint8Array(size);
        let offset = 0;
        for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.length; }
        const dimensions = lerDimensoesImagem(bytes, mime);
        return dimensions && dimensions.width >= 200 && dimensions.height >= 200
            ? { mime, width: dimensions.width, height: dimensions.height, finalUrl: finalUrl.toString() }
            : null;
    } catch { return null; }
}
async function imagemCompartilhavelValida(value) {
    return Boolean(await validarImagemCompartilhavel(value));
}

function imagemEhTelegram(value, produto = {}) {
    const origem = texto(produto.imagem_origem || produto.imagem_tipo).toLowerCase();
    try {
        if (/telesco\.pe$/i.test(new URL(String(value || "")).hostname)) return true;
    } catch {}
    return origem === "telegram_post" && String(value || "") === texto(produto.imagem_url || produto.imagem);
}
function imagemEhLogo(value, produto = {}) {
    const origem = texto(produto.imagem_origem || produto.imagem_tipo).toLowerCase();
    return /logo|brandmark|icon|sprite|payment|selo|brand/.test(origem)
        || /logo_influ_magalu|companieslogo\.com|favicon/i.test(String(value || ""));
}
function ofertaEhVitrineOuGrupo(produto = {}) {
    const nomePromocao = texto(produto.nome_promocao || produto.titulo_promocao || produto.campaign_name);
    const tipoGrupo = texto(produto.grupo_produto || produto.tipo_produto || produto.product_type);
    if (nomePromocao) return true;
    if (tipoGrupo && !/^(?:produto|individual|item)$/i.test(tipoGrupo)) return true;
    const contexto = [produto.badge, tipoGrupo, produto.categoria, produto.nome, produto.titulo].map(texto).join(" ");
    return /vitrine|sele[cç][aã]o|grupo|campanha|ofertas selecionadas|\bkit\b|\bcombo\b|cole[cç][aã]o|promo[cç][aã]o/i.test(contexto);
}
function chaveAnunciante(value) {
    return String(value || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 180);
}
async function buscarLogoAnunciante(produto, env = {}) {
    const baseUrl = texto(env.SUPABASE_URL).replace(/\/+$/, "");
    const apiKey = texto(env.SUPABASE_SERVICE_ROLE_KEY || env.SUPABASE_SERVICE_KEY || env.SUPABASE_ANON_KEY);
    const nome = texto(produto.lojaParceira || produto.anunciante);
    if (!baseUrl || !apiKey || !nome) return "";
    const normalized = nome.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
    const aliases = {
        magalu: ["magalu", "magazine-luiza"], "magazine luiza": ["magazine-luiza", "magalu"],
        "camisaria colombo": ["camisaria-colombo"], xiaomi: ["xiaomi", "dl-comercio-e-industria-de-produtos-eletronicos-lt"],
        "xiaomi br": ["xiaomi", "dl-comercio-e-industria-de-produtos-eletronicos-lt"]
    };
    const keys = aliases[normalized] || [chaveAnunciante(nome)];
    try {
        const endpoint = new URL(baseUrl + "/rest/v1/lojas_logos");
        endpoint.searchParams.set("select", "anunciante_chave,anunciante_nome,nome_amigavel,logo_url");
        endpoint.searchParams.set("or", "(" + keys.map(key => "anunciante_chave.eq." + key).join(",") + ")");
        endpoint.searchParams.set("limit", "5");
        const response = await fetch(endpoint, { headers: { apikey: apiKey, Authorization: "Bearer " + apiKey, Accept: "application/json", "Accept-Profile": "afiliados" }, signal: AbortSignal.timeout(2500) });
        if (!response.ok) return "";
        const rows = await response.json();
        const row = Array.isArray(rows) ? rows.find(item => texto(item.logo_url)) : null;
        return texto(row?.logo_url);
    } catch { return ""; }
}
async function buscarImagemFila(produto, env = {}) {
    const baseUrl = texto(env.SUPABASE_URL).replace(/\/+$/, "");
    const apiKey = texto(env.SUPABASE_SERVICE_ROLE_KEY || env.SUPABASE_SERVICE_KEY || env.SUPABASE_ANON_KEY);
    if (!baseUrl || !apiKey) return null;
    const origem = texto(produto.origem_chave);
    const id = texto(produto.id);
    if (!origem && !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) return null;
    try {
        const endpoint = new URL(baseUrl + "/rest/v1/ofertas_fila");
        endpoint.searchParams.set("select", "id,origem_chave,imagem_url,imagem_origem");
        endpoint.searchParams.set(origem ? "origem_chave" : "id", "eq." + (origem || id));
        endpoint.searchParams.set("limit", "5");
        const response = await fetch(endpoint, {
            headers: { apikey: apiKey, Authorization: "Bearer " + apiKey, Accept: "application/json", "Accept-Profile": "afiliados" },
            signal: AbortSignal.timeout(2500)
        });
        if (!response.ok) return null;
        const rows = await response.json();
        return Array.isArray(rows) ? rows.find(row => texto(row.imagem_url)) || null : null;
    } catch { return null; }
}
async function escolherImagemOpenGraph(produto, env = {}) {
    const fallback = "https://ofertasincriveis.deab.com.br/logo.png";
    const rawImages = [...new Set([produto.imagem, produto.imagem_url, produto.image_url, produto.foto].map(texto).filter(Boolean))];
    const telegramImages = rawImages.filter(image => imagemEhTelegram(image, produto));
    const promotionOrigin = /^(?:promocao|promotion|campaign)$/i.test(texto(produto.imagem_origem || produto.imagem_tipo));
    const productPhotos = rawImages.filter(image => !imagemEhTelegram(image, produto) && !imagemEhLogo(image, produto) && !(promotionOrigin && image === rawImages[0]));
    const banners = [
        produto.banner_promocao_url, produto.imagem_promocao_url, produto.promotion_image_url,
        produto.banner_url, produto.imagem_banner, produto.imagem_campanha,
        ...(promotionOrigin ? rawImages : [])
    ].map(texto).filter(Boolean);
    const grupo = ofertaEhVitrineOuGrupo(produto);
    const images = [...new Set(grupo
        ? [...banners, ...telegramImages, ...productPhotos]
        : [...productPhotos, ...telegramImages, ...banners])].filter(Boolean);

    for (const candidate of images) {
        const valid = await validarImagemCompartilhavel(candidate);
        if (valid) return { url: urlImagemOpenGraph(candidate, produto), mime: valid.mime };
    }

    // Consulta apenas a fila correspondente à origem/ID deste produto, sem varredura de tabela.
    const queueImage = await buscarImagemFila(produto, env);
    const queueUrl = texto(queueImage?.imagem_url);
    if (queueUrl && !images.includes(queueUrl)) {
        const valid = await validarImagemCompartilhavel(queueUrl);
        if (valid) return { url: urlImagemOpenGraph(queueUrl, { ...produto, imagem_origem: queueImage.imagem_origem }), mime: valid.mime };
    }

    const logoExplicito = texto(produto.logo_url || produto.logo_anunciante_url);
    const logoManual = await buscarLogoAnunciante(produto, env);
    const logoGenerico = value => /companieslogo\.com|MGLU3|t3\.gstatic\.com|favicon|google\.com\/s2\/favicons/i.test(String(value || ""));
    const logos = [];
    if (logoManual && !logoGenerico(logoManual)) logos.push(logoManual);
    logos.push(logoDiretoMarcaHd(produto));
    if (logoExplicito && !logoGenerico(logoExplicito)) logos.push(logoExplicito);
    // Último fallback específico da loja: nunca antecede foto real validada do produto.
    logos.push(storeLogoUrl(produto.lojaParceira) || storeLogoUrl(produto.anunciante) || storeLogoUrl(produto.marca));
    logos.push(fallback);
    for (const candidate of [...new Set(logos.filter(Boolean))]) {
        const valid = await validarImagemCompartilhavel(candidate);
        if (valid) return { url: candidate === fallback ? fallback : urlImagemOpenGraph(candidate, produto), mime: valid.mime };
    }
    return { url: fallback, mime: "image/png" };
}

function linkAfiliadoProduto(value) {
    const link = urlPublicaSegura(value, "#");
    if (link === "#") return link;
    try {
        const url = new URL(link);
        // Preserve rastreadores já definidos; complete apenas quando o formato suporta.
        if (/awin1\.com$/i.test(url.hostname) && !url.searchParams.has("clickref")) {
            url.searchParams.set("clickref", "site_produto");
        } else if (/shopee/i.test(url.hostname)
            && !url.searchParams.has("sub_id")
            && !url.searchParams.has("clickref")) {
            url.searchParams.set("sub_id", "site_produto");
        }
        return url.toString();
    } catch {
        return "#";
    }
}

function precoParaSchema(value) {
    if (typeof value === "number") return Number.isFinite(value) && value > 0 ? value : null;
    let raw = String(value ?? "").replace(/[^\d,.-]/g, "").trim();
    if (!raw) return null;
    if (raw.includes(",") && raw.includes(".")) {
        raw = raw.lastIndexOf(",") > raw.lastIndexOf(".")
            ? raw.replace(/\./g, "").replace(",", ".")
            : raw.replace(/,/g, "");
    } else if (raw.includes(",")) {
        raw = raw.replace(/\./g, "").replace(",", ".");
    }
    const number = Number(raw);
    return Number.isFinite(number) && number > 0 ? number : null;
}

function limitarNomeSchema(value, limite = 150) {
    const nome = String(value || "Produto").replace(/\s+/g, " ").trim();
    if (nome.length <= limite) return nome;
    const trecho = nome.slice(0, limite);
    const ultimoEspaco = trecho.lastIndexOf(" ");
    return (ultimoEspaco > 0 ? trecho.slice(0, ultimoEspaco) : trecho).trim();
}

function numeroPositivo(value) {
    if (typeof value === "string") value = value.trim().replace(",", ".");
    const numero = Number(value);
    return Number.isFinite(numero) && numero > 0 ? numero : null;
}

function indicaFreteGratis(produto) {
    const flags = [
        produto?.frete_gratis, produto?.freteGratis, produto?.free_shipping,
        produto?.freeShipping, produto?.shipping_free, produto?.shippingFree
    ];
    if (flags.some((value) => value === true || value === 1 || /^(?:true|1|sim|yes|gr[aá]tis|gratis)$/i.test(String(value ?? "").trim()))) {
        return true;
    }
    const textos = [
        produto?.frete, produto?.frete_gratis, produto?.freteGratis,
        produto?.shipping, produto?.shipping_text, produto?.shippingText,
        produto?.shipping_details, produto?.shippingDetails, produto?.descricao,
        produto?.detalhes, produto?.observacao, produto?.mensagem
    ];
    return textos.some((value) => /\bfrete\s*(?:gr[aá]tis|gratis|gratuito)\b/i.test(String(value ?? "")));
}

function normalizarDataIso(value) {
    const raw = String(value ?? "").trim();
    if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) return raw;
    const match = raw.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
    return match ? match[3] + "-" + match[2] + "-" + match[1] : "";
}
function dataPtBr(value) {
    const iso = normalizarDataIso(value);
    return iso ? iso.slice(8, 10) + "/" + iso.slice(5, 7) + "/" + iso.slice(0, 4) : "";
}

function gerarHtmlProduto(produto, currentUrl, imagemMetaOverride = "", imagemMimeOverride = "") {
    const precoAtual = parseMoney(produto.preco) || 0;
    const ofertaSemPreco = precoAtual <= 0;
    const precoFormatado = ofertaSemPreco ? "Consulte na loja" : formatMoney(precoAtual);
    const precoOriginal = parseMoney(produto.precoOriginal) || 0;
    const temDesconto = precoOriginal > precoAtual && precoAtual > 0;
    const percentualDesconto = temDesconto ? Math.round((1 - precoAtual / precoOriginal) * 100) : 0;
    const precoHtml = temDesconto ? '<div class="price-original">De <s>' + escapeHtml(formatMoney(precoOriginal)) + '</s></div><div class="price-current">Por ' + escapeHtml(formatMoney(precoAtual)) + '</div><span class="discount-badge">-' + percentualDesconto + '% OFF</span>' : '<div class="price">' + escapeHtml(precoFormatado) + '</div>';
    const validadeIso = normalizarDataIso(produto.validadeAte);
    const validadeDisplay = dataPtBr(validadeIso);
    const validadeHtml = validadeDisplay ? '<div class="validity-badge">Válido até ' + validadeDisplay + '</div>' : '';
    const buyLink = linkAfiliadoProduto(produto.linkAfiliado);
    const lojaOg = produto.lojaParceira || "Loja parceira";
    const current = new URL(currentUrl);
    current.search = "";
    current.hash = "";
    const idOferta = /^(?:oferta-[a-f0-9]{10}|awin_of_[a-f0-9]{10})$/i.test(String(produto.id || ""));
    const idCurado = /^oferta-[a-f0-9]{10}$/i.test(String(produto.id || ""));
    const canonicalUrl = idCurado
        ? current.toString()
        : idOferta ? gerarUrlProduto({ id: produto.id, rede: produto.rede, titulo: produto.nome }) : current.toString();
    const imagemRaw = String(produto.imagem || produto.imagem_url || "").trim();
    const imagemMeta = urlImagemOpenGraph(imagemMetaOverride || imagemRaw, produto);
    const imagemSchemaOriginal = imagemMeta;
    const imagemTipo = ["image/jpeg", "image/png", "image/webp"].includes(imagemMimeOverride) ? imagemMimeOverride : "image/png";
    const imagemOgQuadrada = imagemMeta.includes("/assets/img/logos-og/") && /-og\.png\?v=1/i.test(imagemMeta);
    const imagemOgLargura = imagemOgQuadrada ? 600 : 1200;
    const imagemOgAltura = imagemOgQuadrada ? 600 : 630;
    const descricaoCompleta = sanitizeConsumerDescription(produto.descricao || produto.detalhes || "")
        || descricaoComercialProduto(lojaOg, produto.categoria);
    const resumoOg = descricaoCompleta.replace(/\s*\(\s*categoria\s+produtos\s*\)/ig, "").replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim().slice(0, 240);
    const precoSchema = precoParaSchema(produto.preco);
    const notaReal = numeroPositivo(produto.rating ?? produto.avaliacao ?? produto.nota);
    const quantidadeAvaliacoes = numeroPositivo(
        produto.review_count ?? produto.reviews_count ?? produto.quantidade_avaliacoes
    );
    const reviewCountReal = Math.floor(quantidadeAvaliacoes || 0);
    const aggregateRating = notaReal && reviewCountReal > 0 ? {
        "@type": "AggregateRating",
        "ratingValue": notaReal,
        "reviewCount": reviewCountReal,
        "bestRating": 5,
        "worstRating": 1
    } : undefined;
    const freteGratisExplicito = indicaFreteGratis(produto);
    const freteReal = numeroPositivo(produto.shipping_rate) ?? numeroPositivo(produto.frete);
    const valorFreteSchema = freteGratisExplicito ? 0 : freteReal;
    const shippingDetails = valorFreteSchema !== null ? {
        "@type": "OfferShippingDetails",
        "shippingRate": {
            "@type": "MonetaryAmount",
            "value": valorFreteSchema,
            "currency": "BRL"
        },
        "shippingDestination": {
            "@type": "DefinedRegion",
            "addressCountry": "BR"
        }
    } : undefined;
    const productSchema = {
        "@context": "https://schema.org",
        "@type": "Product",
        "name": limitarNomeSchema(produto.nome),
        "image": [imagemSchemaOriginal],
        "description": resumoOg || "Confira esta oferta na DEAB Ofertas Incríveis.",
        "brand": { "@type": "Brand", "name": String(produto.marca || lojaOg) },
        ...(aggregateRating ? { "aggregateRating": aggregateRating } : {}),
        "offers": precoSchema ? {
            "@type": "Offer",
            "url": canonicalUrl,
            "priceCurrency": "BRL",
            "price": precoSchema,
            "availability": "https://schema.org/InStock",
            ...(validadeIso ? { "priceValidUntil": validadeIso } : {}),
            "seller": { "@type": "Organization", "name": String(lojaOg) },
            "hasMerchantReturnPolicy": {
                "@type": "MerchantReturnPolicy",
                "applicableCountry": "BR",
                "returnPolicyCategory": "https://schema.org/MerchantReturnFiniteReturnWindow",
                "merchantReturnDays": 7,
                "returnMethod": "https://schema.org/ReturnByMail",
                "returnFees": "https://schema.org/FreeReturn"
            },
            ...(shippingDetails ? { "shippingDetails": shippingDetails } : {})
        } : undefined
    };
    const productJsonLd = JSON.stringify(productSchema)
        .replace(/</g, "\\u003c")
        .replace(/>/g, "\\u003e")
        .replace(/&/g, "\\u0026");
    const assinatura = "DEAB Ofertas Incríveis";
    const tituloBase = String(produto.nome || "Oferta").replace(/\s*(?:[|—-])\s*DEAB Ofertas Incríveis\s*$/i, "").trim();
    const ogTitle = tituloBase + " — " + precoFormatado + " | " + assinatura;
    const categoriaOg = texto(produto.categoria);
    const categoriaValida = categoriaOg && !/^produtos$/i.test(categoriaOg);
    const ogDescription = "Indicação DEAB Ofertas Incríveis • Loja oficial " + lojaOg + (categoriaValida ? " (" + categoriaOg + ")" : "") + ". Confira preço, estoque e entrega no site parceiro.";
    
    // Mensagem WhatsApp
    const shortUrl = buildShortShareUrl({ id: produto.id, rede: produto.rede, titulo: produto.nome });
    const textoPrecoWhatsApp = temDesconto
        ? 'De ~' + formatMoney(precoOriginal) + '~ por *' + formatMoney(precoAtual) + '*'
        : (ofertaSemPreco ? 'Preço: _Consulte na loja_' : 'Preço: *' + precoFormatado + '*');
    const textoCupomWhatsApp = texto(produto.cupom) ? "Cupom: *" + texto(produto.cupom) + "*" : "";
    const msgWhatsApp = ["Olha que oferta!", "", "*" + produto.nome + "*", textoPrecoWhatsApp, textoCupomWhatsApp, "Loja: _" + (produto.lojaParceira || "Parceiro") + "_", ...(validadeDisplay ? ["Válido até: _" + validadeDisplay + "_"] : []), "", "Link: " + shortUrl].filter((line, index) => line !== "" || index === 1 || index === 7).join("\n");

    // Lógica de descrição
    const descCompleta = descricaoCompleta;
    const isLongDesc = String(produto.descricaoComplementar || "").length > 200;
    const descCurta = isLongDesc ? descCompleta.substring(0, 200) + '...' : descCompleta;
    const displayReadMore = isLongDesc ? 'inline-block' : 'none';

    return `
<!DOCTYPE html>
<html lang="pt-br">
<head>
	<meta charset="utf-8" />
	<title>${escapeHtmlAttribute(ogTitle)}</title>
	<meta name="viewport" content="width=device-width, initial-scale=1" />
    <meta name="description" content="${escapeHtmlAttribute(ogDescription)}">
    <meta name="robots" content="index, follow, max-image-preview:large, max-snippet:-1, max-video-preview:-1">
    <link rel="canonical" href="${escapeHtmlAttribute(canonicalUrl)}">
    <meta property="og:type" content="product">
    <meta property="og:site_name" content="DEAB Ofertas Incríveis">
    <meta property="og:title" content="${escapeHtmlAttribute(ogTitle)}">
    <meta property="og:description" content="${escapeHtmlAttribute(ogDescription)}">
    <meta property="og:image" content="${escapeHtmlAttribute(imagemMeta)}">
    <meta property="og:image:secure_url" content="${escapeHtmlAttribute(imagemMeta)}">
    <meta property="og:image:width" content="${imagemOgLargura}">
    <meta property="og:image:height" content="${imagemOgAltura}">
    <meta property="og:image:type" content="${imagemTipo}">
    <meta property="og:url" content="${escapeHtmlAttribute(canonicalUrl)}">
    <meta property="og:image:alt" content="${escapeHtmlAttribute(produto.nome)}">
    <meta name="twitter:card" content="summary_large_image">
    <meta name="twitter:title" content="${escapeHtmlAttribute(ogTitle)}">
    <meta name="twitter:description" content="${escapeHtmlAttribute(ogDescription)}">
    <meta name="twitter:image" content="${escapeHtmlAttribute(imagemMeta)}">
    <script type="application/ld+json">${productJsonLd}</script>
    <link href="https://fonts.googleapis.com/css2?family=Montserrat:wght@400;700;900&family=Open+Sans:wght@400;600&display=swap" rel="stylesheet">
	<style>
        * { box-sizing: border-box; }
        body { font-family: 'Open Sans', sans-serif; margin: 0; padding: 0; background-color: #f0f2f5; display: flex; justify-content: center; align-items: center; min-height: 100vh; color: #333; }
        
        .container { background-color: #fff; width: 95%; max-width: 900px; border-radius: 12px; box-shadow: 0 4px 20px rgba(0,0,0,0.1); overflow: hidden; display: flex; flex-direction: row; margin: 20px; }
        .image-col { width: 45%; background-color: #fff; display: flex; align-items: center; justify-content: center; padding: 20px; border-right: 1px solid #eee; }
        .image-col img { max-width: 100%; max-height: 500px; object-fit: contain; }
        
        .details-col { width: 55%; padding: 40px; display: flex; flex-direction: column; justify-content: center; }
        .store-badge { display: inline-block; background-color: #eee; color: #6f42c1; padding: 6px 12px; border-radius: 20px; font-weight: bold; font-size: 0.9em; margin-bottom: 8px; align-self: flex-start; text-transform: uppercase; }
        .deab-signature { color: #667085; font-size: .78rem; font-weight: 600; letter-spacing: .01em; margin: 0 0 12px; align-self: flex-start; }
        h1 { font-size: 1.8em; margin: 0 0 10px 0; line-height: 1.3; font-family: 'Montserrat', sans-serif; }
        .price-original { color: #777; font-size: 1.05em; margin-top: 12px; }
        .price-current { font-size: 2.5em; font-weight: 800; color: #28a745; margin: 4px 0 8px; letter-spacing: -1px; }
        .discount-badge { display: inline-block; background: #dc3545; color: #fff; padding: 6px 10px; border-radius: 6px; font-weight: 800; margin: 4px 0 12px; }
        .validity-badge { color: #667085; font-size: .9em; margin: 8px 0 14px; }
        .price { font-size: 2.5em; font-weight: 800; color: #28a745; margin: 15px 0 20px 0; letter-spacing: -1px; }
        .info-row { margin-bottom: 8px; color: #555; font-size: 1em; }
        .description-box { background-color: #f9f9f9; padding: 15px; border-radius: 8px; margin-top: 20px; color: #555; line-height: 1.6; font-size: 0.95em; text-align: left; }
        .read-more-link { color: #007bff; text-decoration: underline; cursor: pointer; margin-top: 5px; }

        .buttons { display: flex; gap: 15px; margin-top: 30px; }
        .btn { flex: 1; padding: 15px; border: none; border-radius: 8px; font-size: 1.1em; font-weight: bold; text-align: center; text-decoration: none; cursor: pointer; transition: opacity 0.2s; display: flex; align-items: center; justify-content: center; color: white; }
        .btn-buy { background-color: #28a745; text-transform: uppercase; }
        .btn-share { background-color: #6c757d; }
        .back-home { margin-top: 20px; text-align: center; }
        .back-home a { color: #007bff; text-decoration: none; font-size: 0.9em; }

        /* MODAL */
        .modal { display: none; position: fixed; z-index: 2000; inset: 0; background-color: rgba(0,0,0,0.8); align-items: center; justify-content: center; padding: 20px; }
        .modal-content { background-color: white; padding: 20px; border-radius: 10px; max-width: 600px; width: 100%; max-height: 80vh; overflow-y: auto; position: relative; }
        .close-modal { position: absolute; top: 10px; right: 15px; font-size: 24px; cursor: pointer; border: none; background: none; }
        .full-description { white-space: pre-wrap; line-height: 1.6; color: #444; }

        /* MOBILE */
        @media (max-width: 768px) {
            .container { flex-direction: column; width: 95%; margin: 10px auto; }
            .image-col { width: 100%; border-right: none; border-bottom: 1px solid #eee; padding: 20px; height: 300px; }
            .details-col { width: 100%; padding: 20px; text-align: center; align-items: center; }
            .store-badge, .deab-signature { align-self: center; } 
            h1 { font-size: 1.4em; text-align: center; }
            .price { font-size: 2em; margin: 10px 0; }
            .description-box { text-align: left; width: 100%; }
            .buttons { flex-direction: column; width: 100%; margin-bottom: 20px; } 
            .btn { width: 100%; padding: 14px; }
        }
	</style>
</head>
<body>

    <div class="container">
        <div class="image-col">
            <img src="${escapeHtmlAttribute(imagemMeta)}" alt="${escapeHtmlAttribute(produto.nome)}">
        </div>

        <div class="details-col">
            <span class="store-badge">${escapeHtml(produto.lojaParceira || "Loja Parceira")}</span>
            <div class="deab-signature">Indicação DEAB Ofertas Incríveis</div>
            <h1>${escapeHtml(produto.nome)}</h1>
            
            ${precoHtml}
            ${validadeHtml}
            
            <div class="info-row"><strong>Marca:</strong> ${escapeHtml(produto.marca || "-")}</div>
            <div class="info-row"><strong>Categoria:</strong> ${escapeHtml(produto.categoria || "-")}</div>
            
            <div class="description-box">
                ${escapeHtml(descCurta)}
                <br><a id="openModalBtn" class="read-more-link" style="display:${displayReadMore}">Ler completa</a>
            </div>

            <div class="buttons">
                <a href="https://wa.me/?text=${encodeURIComponent(msgWhatsApp)}" target="_blank" class="btn btn-share">
                    Compartilhar
                </a>
                <a href="${escapeHtmlAttribute(buyLink)}" target="_blank" rel="nofollow sponsored noopener" class="btn btn-buy">
                    ${ofertaSemPreco ? "Ver oferta na loja" : "Ir para a Loja"}
                </a>
            </div>
            
            <div class="back-home">
                <a href="/catalogo">Voltar para o catálogo</a>
            </div>
        </div>
    </div>

    <div id="descriptionModal" class="modal">
        <div class="modal-content">
            <button class="close-modal" id="closeModalBtn">&times;</button>
            <h3 style="margin-top:0; font-size:1.4em; margin-bottom:15px;">Detalhes do Produto</h3>
            <div class="full-description">${descCompleta}</div>
        </div>
    </div>

    <script>
        const modal = document.getElementById('descriptionModal');
        const openBtn = document.getElementById('openModalBtn');
        const closeBtn = document.getElementById('closeModalBtn');

        if(openBtn) {
            openBtn.onclick = () => { modal.style.display = 'flex'; document.body.classList.add('no-scroll'); }
        }
        if(closeBtn) {
            closeBtn.onclick = () => { modal.style.display = 'none'; document.body.classList.remove('no-scroll'); }
        }
        window.onclick = (e) => { 
            if(e.target == modal) { modal.style.display = 'none'; document.body.classList.remove('no-scroll'); }
        }
    </script>

	<script src="https://www.dwin2.com/pub.750521.min.js" defer="defer"></script>
</body>
</html>
    `;
}
