(function (root) {
  "use strict";
  function normalizedUrl(value) {
    try { const url = new URL(String(value || ""), root.location?.origin || "https://ofertasincriveis.deab.com.br"); url.hash = ""; url.hostname = url.hostname.toLowerCase(); return url.toString(); }
    catch { return String(value || "").trim().toLowerCase(); }
  }
  function isLogoImage(url, metadata = {}) {
    const image = String(url || "").trim();
    const types = [metadata.imagem_tipo, metadata.imagem_origem, metadata.image_type, metadata.image_origin]
      .map(value => String(value || "").trim().toLowerCase()).filter(Boolean);
    const logoUrl = String(metadata.logo_url || metadata.logoUrl || "").trim();
    if (metadata.imagemEhLogo === true || metadata.isStoreLogo === true) return true;
    if (logoUrl && normalizedUrl(logoUrl) === normalizedUrl(image)) return true;
    if (types.some(type => ["logo_anunciante", "logo_deab", "manual_store_logo", "official_store_logo", "local_store_logo"].includes(type))) return true;
    return /logo_influ_magalu|\/assets\/img\/logos?\/|(?:^|[\/_-])logo(?:[._/?#&-]|$)/i.test(image);
  }
  function applyImageFit(image, url, metadata = {}, preferredFit = "contain") {
    if (!image) return false;
    const isLogo = isLogoImage(url, metadata);
    const preserveWholeImage = isLogo || isTelegramPost({ imagem_url: url });
    image.classList?.toggle("is-store-logo", isLogo);
    image.style.objectFit = preserveWholeImage ? "contain" : (preferredFit === "cover" ? "cover" : "contain");
    image.style.padding = isLogo ? "24px" : "15px";
    return isLogo;
  }
  function isTelegramPost(row) {
    const url = String(row?.imagem_url || row?.imagem || "");
    let host = "";
    try { host = new URL(url).hostname.toLowerCase(); } catch {}
    return /^cdn\d+\.telesco\.pe$/.test(host);
  }
  function preferredOfferImage(curated, publicRow, queueRow) {
    const candidates = [queueRow, curated, publicRow].filter(row => row && row.imagem_url);
    return candidates.find(isTelegramPost)
      || candidates.find(row => !isLogoImage(row.imagem_url, row))
      || candidates[0] || null;
  }
  root.DEABImageFit = Object.freeze({ isLogoImage, applyImageFit, isTelegramPost, preferredOfferImage });
})(window);
