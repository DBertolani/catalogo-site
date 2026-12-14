(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  if (root) root.DEABCatalogUtils = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";
  function sanitizarNomeLoja(valor) {
    const nome = String(valor ?? "").replace(/<[^>]*>/g, " ").replace(/&nbsp;/gi, " ").replace(/\s+/g, " ").trim();
    if (!nome || nome.length > 50 || !/^[A-ZÀ-ÖØ-Þ0-9]/.test(nome)) return "";
    if (/[.!?;:\n\r]/.test(nome)) return "";
    if (/\b(acabamento|reforcad[oa]|apelo decorativo|ideal para|perfeito para|indicado para|possui|inclui|cont[eé]m|fabricado|feito em|design moderno|alta qualidade|dur[aá]vel|resistente|funcionalidade|especifica[cç][oõ]es)\b/i.test(nome)) return "";
    if (nome.split(/\s+/).length > 6) return "";
    return nome;
  }
  function descricaoComercial({ loja, anunciante, categoria } = {}) {
    const nomeLoja = sanitizarNomeLoja(loja || anunciante) || "loja parceira";
    const nomeCategoria = String(categoria || "").replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim() || "produtos";
    return "Oferta verificada na loja oficial " + nomeLoja + " (categoria " + nomeCategoria + "). Confira especificações completas, disponibilidade e condições de entrega diretamente no site parceiro.";
  }
  function mapearDescricaoProduto(produto = {}) {
    const descricao = String(produto.descricao || produto.detalhes || produto.description || "").replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim();
    return descricao || descricaoComercial({ loja: produto.anunciante || produto.loja, categoria: produto.categoria });
  }
  function deduplicarProdutosCatalogo(produtos = []) {
    const resultado = [], indices = new Map();
    const chaves = (produto) => {
      const origem = String(produto.origem_chave || "").trim().toLowerCase();
      let destino = "";
      try {
        const url = new URL(String(produto.link_afiliado || produto.url_destino || produto.link || ""));
        url.hash = ""; url.hostname = url.hostname.toLowerCase();
        url.pathname = url.pathname.replace(/\/+$/, "") || "/";
        destino = url.toString();
      } catch {}
      return [origem && "origem:" + origem, destino && "url:" + destino, produto.id && "id:" + String(produto.id)].filter(Boolean);
    };
    produtos.forEach((produto) => {
      const keys = chaves(produto);
      const existingIndex = keys.map((key) => indices.get(key)).find((index) => index !== undefined);
      if (existingIndex !== undefined) {
        const current = resultado[existingIndex];
        resultado[existingIndex] = { ...produto, ...current,
          descricao: String(current.descricao || current.detalhes || produto.descricao || produto.detalhes || "").trim(),
          detalhes: current.detalhes || produto.detalhes || null,
          imagem_url: current.imagem_url || current.imagem || produto.imagem_url || produto.imagem || null,
          link_afiliado: current.link_afiliado || current.link || produto.link_afiliado || produto.link || null,
          preco_atual: current.preco_atual ?? produto.preco_atual ?? null,
          preco_original: current.preco_original ?? produto.preco_original ?? null };
        keys.forEach((key) => indices.set(key, existingIndex));
        chaves(resultado[existingIndex]).forEach((key) => indices.set(key, existingIndex));
        return;
      }
      const index = resultado.push({ ...produto, descricao: String(produto.descricao || produto.detalhes || "").trim() }) - 1;
      keys.forEach((key) => indices.set(key, index));
    });
    return resultado;
  }
  function lerLojaDaUrl(search = "") {
    try { return new URLSearchParams(search).get("loja") || ""; } catch { return ""; }
  }
  function urlComFiltroLoja(urlValue, loja) {
    const url = new URL(urlValue);
    if (String(loja || "").trim()) url.searchParams.set("loja", String(loja).trim());
    else url.searchParams.delete("loja");
    return url.toString();
  }
  return { sanitizarNomeLoja, descricaoComercial, mapearDescricaoProduto, deduplicarProdutosCatalogo, lerLojaDaUrl, urlComFiltroLoja };
});
