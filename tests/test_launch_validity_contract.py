from pathlib import Path
import unittest

ROOT = Path(__file__).resolve().parents[1]


class LaunchValidityContractTests(unittest.TestCase):
    def test_public_offers_page_has_visible_filters_and_shared_ordering(self):
        html = (ROOT / "Ofertas.html").read_text(encoding="utf-8")
        self.assertIn('<label for="storeFilter">Loja</label>', html)
        self.assertIn('<label for="brandFilter">Marca</label>', html)
        self.assertNotIn('class="sr-only" for="storeFilter"', html)
        self.assertNotIn('class="sr-only" for="brandFilter"', html)
        self.assertIn("ordenarOfertasVitrine(base, getPrioridade)", html)
        self.assertIn("Preço e disponibilidade sujeitos a alteração", html)
        self.assertNotIn("Atualizado em", html)

    def test_expiry_api_uses_both_fields_and_returns_operational_expiry(self):
        source = (ROOT / "functions/api/ofertas-curadas.js").read_text(encoding="utf-8")
        self.assertIn("filtrarOfertasVigentes(rows, Date.now())", source)
        self.assertIn('T23:59:59.999-03:00', source)
        self.assertIn("row.expira_em", source)
        self.assertIn("expira_em: row.expira_em", source)

    def test_admin_search_and_mirror_warning_are_connected(self):
        html = (ROOT / "admin.html").read_text(encoding="utf-8")
        js = (ROOT / "admin/admin.js").read_text(encoding="utf-8")
        helper = (ROOT / "admin/published-offers.mjs").read_text(encoding="utf-8")
        self.assertIn('id="publishedSearch"', html)
        self.assertIn('id="publishedStatusFilter"', html)
        self.assertIn('id="publishedCount"', html)
        self.assertIn('id="queueSearch"', html)
        self.assertIn('id="queueCount"', html)
        self.assertIn('addEventListener("input", renderPublishedOffers)', js)
        self.assertIn('addEventListener("input", renderQueue)', js)
        self.assertIn('.order("updated_at", { ascending: false }).limit(200)', js)
        self.assertIn('.select("id")', helper)
        self.assertIn("0 linhas atualizadas", helper)
        save_body = js[js.index("async function savePublishedOffer()"):js.index("async function saveEditorDraft()")]
        for field in ("categoria: payload.categoria", "ativo: $(\"offerActive\").checked", "expira_em: payload.expira_em", "link_afiliado: payload.url_afiliado", "url_destino: payload.url_afiliado"):
            self.assertIn(field, save_body)


if __name__ == "__main__":
    unittest.main()
