# Proteção de arquivos críticos

Este arquivo registra hashes SHA-1 do conteúdo atual dos arquivos críticos. Os hashes são uma referência de integridade, não autorização para atualização automática.

## Regra obrigatória para agentes

**Nenhum agente deve editar qualquer arquivo listado abaixo sem autorização expressa do responsável pelo repositório.** A autorização deve identificar o arquivo e o escopo da mudança. Antes de qualquer edição autorizada, é obrigatório preparar e executar um teste dedicado de regressão da página dinâmica de produto e da prévia/compartilhamento do WhatsApp (Open Graph, URL canônica, imagem e redirecionamentos), além de confirmar novamente os hashes dos demais arquivos protegidos.

Se uma alteração autorizada modificar um destes arquivos, atualize o hash neste documento somente no mesmo commit da mudança aprovada e após os testes dedicados passarem. Nunca substitua um hash por um valor presumido.

## Arquivos protegidos e SHA-1

Hashes calculados sobre os bytes do conteúdo versionado na branch `main`, em 18/12/2026, usando SHA-1 (equivalente a `sha1sum`):

| Caminho | SHA-1 |
|---|---|
| `shared/product-url.mjs` | `19c88b2357064b8762be46dfc9556fe5e7ab1f5c` |
| `functions/api/reprocess-magalu-images.js` | `40efb5977e09ffc855a8d055791a5cfaef72a3e5` |
| `functions/_utils/affiliate-links.js` | `f1ef74d117d44b07fa3882cade466a35dab9ba59` |
| `functions/_utils/telegram.js` | `2b09079b4e961ede68c9ded6ec9d789b5b0a8f29` |
| `functions/p/[id].js` | `6bffb4ea79f31bf65cb25487c7b1c37099cae59c` |
| `functions/_utils/sheets.js` | `3cef19f5f28e3c8c65c99e9876c2047630cab815` |

## Observação

Os quatro arquivos da auditoria anterior foram identificados com precisão: `shared/product-url.mjs`, `functions/api/reprocess-magalu-images.js`, `functions/_utils/affiliate-links.js` e `functions/_utils/telegram.js`. Também foram incluídos `functions/p/[id].js` e `functions/_utils/sheets.js`, conforme a proteção adicional desta fase.
