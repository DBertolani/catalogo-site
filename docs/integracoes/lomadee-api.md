# Integração Lomadee — referência técnica da API

> **Status:** documentação de referência; integração ainda não ativada.
> **Fonte primária:** documentação oficial Lomadee, consultada em 14/12/2026.
> **Escopo deste documento:** registrar o contrato público da API e orientar uma futura integração ao catálogo DEAB. Não contém credenciais reais.

## 1. Visão geral e escolha da API

A documentação Lomadee apresenta três superfícies distintas:

| API | Finalidade | Uso no DEAB |
|---|---|---|
| **Affiliate API** (`/affiliate/*`) | Conta do afiliado: marcas, canais próprios, campanhas, produtos, links rastreados, pedidos e comissões | **API principal para integrar como publisher/afiliado** |
| Partner API (`/api/partner/*`) | Catálogo público para parceiros, sem contexto afiliado, links curtos ou comissão | Não substitui a Affiliate API para publicar links com atribuição |
| Brand API (`/brand/network/*`, `/brand/whitelabel/*`) | Operação de programas de anunciantes/marcas | Não usar como credencial de afiliado |

Para o catálogo DEAB, começar pela **Affiliate API**. A Partner API pode servir a uma integração futura de catálogo sem rastreamento, mas não deve ser confundida com a API que gera atribuição/comissão.

## 2. Ambiente, URL base e autenticação

### URL base

- **Produção recomendada:** `https://api.lomadee.com.br`
- **Beta legado:** `https://api-beta.lomadee.com.br` — ainda funciona durante a transição descrita pela Lomadee, mas será descontinuado. Não iniciar uma integração nova nele.
- Alguns exemplos de endpoints nas páginas individuais ainda mostram o host beta. Para novas chamadas, seguir a URL de produção indicada na Introdução.

### Header obrigatório

Toda chamada autenticada da Affiliate API deve enviar:

```http
x-api-key: <LOMADEE_API_KEY>
```

Para JSON, enviar também `Content-Type: application/json` quando houver body.

### Tipos e formatos de chave

- Chave Affiliate: autentica rotas `/affiliate/*`.
- Formato legado v1: string de 32 caracteres; permanece válido durante a transição.
- Formato novo v2: `lmd_{env}_{prefix}_{secret}`; a Lomadee informa que a busca é feita por prefixo + hash e que o segredo não fica armazenado em texto puro.
- Chaves Partner e Brand são de tipos diferentes. Usar uma chave de tipo incorreto em outra superfície retorna `401`.

### Criação e ciclo de vida

A documentação informa que as chaves são criadas no painel da conta, em **Credenciais de API**. Na criação, selecionar nome, escopos e validade:

- 30 dias;
- 90 dias;
- 1 ano;
- sem validade.

A chave completa aparece apenas uma vez, na criação ou rotação. Cada conta pode ter até 10 chaves ativas. Chaves antigas criadas antes da opção de validade continuam sem expiração.

- **Rotacionar:** gera novo segredo para a mesma chave; o anterior deixa de funcionar em até 1 minuto.
- **Revogar:** desativa definitivamente; chamadas passam a retornar `401` em até 1 minuto.
- Chave expirada: `401`.
- Após 20 requisições com chave inválida em 1 minuto a partir do mesmo endereço, esse endereço recebe `429` até o fim do minuto.

**Segurança DEAB:** nunca colocar a chave em HTML, JavaScript do navegador, JSON público, commits, issues ou documentação versionada. Armazenar apenas como GitHub Secret (workflow) ou variável secreta de Cloudflare Pages Function (`context.env`). Não salvar valor real neste arquivo.

## 3. Escopos da Affiliate API

Uma chave deve receber apenas os escopos necessários. Todos os escopos exigidos por uma rota são cumulativos (AND); escopo ausente resulta em `403 Forbidden`.

| Escopo | Endpoints autorizados |
|---|---|
| `brands:read` | `GET /affiliate/brands`, `GET /affiliate/brands/{brandId}` |
| `campaigns:read` | `GET /affiliate/campaigns`, `GET /affiliate/campaigns/{campaignId}` |
| `channels:read` | `GET /affiliate/channels`, `GET /affiliate/channels/{channelId}` |
| `orders:read` | `GET /affiliate/orders`, `GET /affiliate/orders/{orderId}` |
| `products:read` | `GET /affiliate/products` |
| `shortener:read` | `GET /affiliate/shortener/urls`, `GET /affiliate/shortener/urls/{id}` |
| `shortener:write` | `POST /affiliate/shortener/url` |

**Escopo inicial sugerido para catálogo:** `products:read`, `brands:read`, `campaigns:read`, `channels:read`. Acrescentar `shortener:write` somente se optarmos pelo encurtador autenticado. Acrescentar `orders:read` apenas numa etapa separada de conciliação de conversões/comissões.

## 4. Endpoints Affiliate documentados

Todos os endpoints abaixo usam a base `https://api.lomadee.com.br` e o header `x-api-key`, salvo o Deep Link público descrito na seção 8.

| Recurso | Método e rota | Escopo | Uso |
|---|---|---|---|
| Produtos | `GET /affiliate/products` | `products:read` | Catálogo de produtos, variantes, preço, estoque e imagens |
| Marcas | `GET /affiliate/brands` | `brands:read` | Listar anunciantes/marcas disponíveis |
| Marca | `GET /affiliate/brands/{brandId}` | `brands:read` | Detalhes de uma marca |
| Canais | `GET /affiliate/channels` | `channels:read` | Listar canais do afiliado autenticado |
| Canal | `GET /affiliate/channels/{channelId}` | `channels:read` | Consultar um canal |
| Campanhas | `GET /affiliate/campaigns` | `campaigns:read` | Ofertas e cupons |
| Campanha | `GET /affiliate/campaigns/{campaignId}` | `campaigns:read` | Detalhes de uma campanha |
| Pedidos | `GET /affiliate/orders` | `orders:read` | Consultar pedidos e atribuições |
| Pedido | `GET /affiliate/orders/{orderId}` | `orders:read` | Consultar um pedido |
| URLs encurtadas | `GET /affiliate/shortener/urls` | `shortener:read` | Listar links curtos criados |
| URL encurtada | `GET /affiliate/shortener/urls/{id}` | `shortener:read` | Consultar link curto |
| Criar URL curta | `POST /affiliate/shortener/url` | `shortener:write` | Gerar link rastreado curto |

**Importante:** a rota antiga `/affiliate/offers` foi removida. Ofertas são consultadas em `GET /affiliate/campaigns` com `types=Offer`. Cupons e ofertas compartilham o recurso de campanhas.

## 5. Produtos — catálogo e paginação

### Rota e parâmetros

`GET /affiliate/products`

| Parâmetro | Tipo | Regra |
|---|---|---|
| `page` | inteiro | Paginação offset, começa em 1; não usar no modo cursor |
| `limit` | inteiro | Mínimo 1, máximo 100; padrão 5 |
| `pagination` | string | `offset` (padrão) ou `cursor` |
| `cursor` | string | Token opaco retornado em `meta.nextCursor`; não editar nem fabricar |
| `isAvailable` | boolean | Filtra disponibilidade |
| `search` | string | Busca por nome ou descrição |
| `price` | string | Faixa em centavos, formato `min:max` (ex.: `7400:8000`) |
| `organizationIds` | string | UUIDs de marcas separados por vírgula |

### Paginação: atenção ao limite de profundidade

A documentação registra duas modalidades:

1. **Offset:** `page` + `limit`. A profundidade máxima é 10.000 produtos: se `(page - 1) * limit > 10.000`, retorna `400 max_offset_exceeded`. Com `limit=100`, a última página é 101.
2. **Cursor:** para sincronização integral, iniciar com `pagination=cursor&limit=100`; nas páginas seguintes enviar o `cursor` recebido em `meta.nextCursor`. Continuar até `meta.hasNextPage === false`. O cursor não tem limite de profundidade documentado.

Resposta cursor documentada:

```json
{
  "data": [],
  "meta": {
    "hasNextPage": true,
    "nextCursor": "TOKEN_OPACO"
  }
}
```

A documentação de dezembro/2026 informa que a resposta de produtos não contém `count`; os campos de paginação cursor são `meta.hasNextPage` e `meta.nextCursor`. Não presumir `meta.total` ou `count` para esse endpoint.

### Limites específicos de produtos

- **10 requisições por minuto por API key**, limite separado do limite global de 60/minuto. Chamadas de produtos não consomem o limite geral.
- Ao exceder, responderá `429` com `Retry-After`.
- Consultas lentas podem responder `503` com `database_query_timeout` ou `database_busy` e `Retry-After`; aguardar e repetir a mesma requisição.
- A própria documentação recomenda sincronização diária: com 100 itens por página e 10 requisições/minuto, o catálogo pode ser lido em algumas horas.

### Estrutura do produto

Campos documentados no produto:

- `organizationId`: UUID da marca/anunciante.
- `id`: identificador do produto.
- `available`: disponibilidade.
- `createdAt`, `updatedAt`: datas ISO 8601.
- `name`, `description`: nome e descrição (descrição em HTML).
- `url`: URL da página do produto.
- `images[]`: imagens, cada uma com `url`.
- `options[]`: variantes/opções; cada uma pode conter `id`, `ean`, `name`, `available`, `seller`, `images[]`, `categories[]`, `brands[]`, `pricing[]`, `stocks[]` e `metadata[]`.
- `pricing[].listPrice`: preço original em centavos.
- `pricing[].price`: preço atual em centavos.
- `stocks[].value`: quantidade disponível.
- `metadata[]`: dados adicionais, cuja estrutura depende da origem.

**Normalização monetária:** os preços do exemplo de produto são inteiros em centavos. Converter para reais dividindo por 100, após validar tipo e valor. Não misturar esse formato com fontes que já retornam decimal em reais. Variantes podem ter preços e estoques próprios; a integração deverá escolher uma regra explícita para representar preço mínimo/variante principal.

## 6. Marcas

`GET /affiliate/brands` aceita:

- `search`: busca textual pelo nome;
- `page`, `limit`: padrão 1/20, máximo 20;
- `categories`: categorias separadas por vírgula;
- `isExclusive`, `isFavorite`, `isHighlight`, `isPublic`: filtros booleanos;
- `startAt`, `endAt`: intervalo ISO 8601 de criação.

A resposta usa `data[]` e `pagination` (`total`, `page`, `limit`, `totalPages`). Dados de marca incluem `id`, `name`, `logo`, `slug`, `site`, `segment`, informações de rede/atividade/visibilidade, características, avaliações, comissão e canais disponíveis.

A documentação informa comissão com `value` e modelo `transfer`; o modelo atualmente é principalmente CPA. Não assumir que taxa estimada de comissão seja garantida para cada produto.

## 7. Campanhas, ofertas e cupons

`GET /affiliate/campaigns` exige `campaigns:read`.

Parâmetros documentados:

| Parâmetro | Descrição |
|---|---|
| `page` | Página; padrão 1 |
| `limit` | Padrão 10; máximo 20 |
| `types` | Lista separada por vírgula: `PersonalCoupon`, `GenericCoupon`, `Offer` |
| `offerType` | `Spreadsheet` ou `Url` |
| `organizationId` | UUID de uma marca |
| `organizationIds` | UUIDs separados por vírgula |
| `name` | Pesquisa pelo nome |
| `isHighlight` | Filtra destaques |
| `categories` | Categorias separadas por vírgula |
| `status` | `onTime`, `expired`, `scheduled` |
| `startAt`, `endAt` | Filtro por período |

Resposta paginada: `data[]` + `meta.total`, `meta.page`, `meta.limit`, `meta.totalPages`.

Campos exemplificados: `id`, `name`, `period.startAt/endAt`, `type`, `offerType`, `categories[]`, `description`, `code`, `url`, `organizationId`, `isHighlight`, `status`, `createdAt`, `channels[]`, `mediaKit`.

Tipos:
- `PersonalCoupon`: cupom exclusivo/pessoal.
- `GenericCoupon`: cupom público.
- `Offer`: oferta promocional.

Status:
- `onTime`: campanha ativa dentro do período.
- `expired`: período encerrado.
- `scheduled`: campanha ainda não começou.

**Diferença operacional de oferta:**
- `offerType=Url`: link é gerado automaticamente.
- `offerType=Spreadsheet`: não há geração automática do link; gerar pelo endpoint `POST /affiliate/shortener/url`, passando o ID da campanha em `featureId`.

Exemplo de consulta de ofertas:

```http
GET /affiliate/campaigns?types=Offer&page=1&limit=10
```

## 8. Canais, deep links e atribuição

### Canais

`GET /affiliate/channels` lista os canais pertencentes ao afiliado autenticado, sem filtrar por rede/organização e excluindo canais White Label. A resposta informa no máximo 20 canais, com `id`, `name`, `active`, `createdAt` e `count`.

A documentação também disponibiliza `GET /affiliate/channels/{channelId}`. A criação/gestão de canais é descrita no guia de afiliados/painel; não presumir que a API de leitura documentada permita criar canais.

### Deep link público

Formato:

```text
https://lmdee.link/deep/{channel}?url={destination}&mdasc={sub-id}
```

Também aceito nos domínios `compre.vc` e `oferta.vc`.

- `channel`: endereço/slug do canal ou UUID; canal precisa estar ativo.
- `url`: URL absoluta HTTP/HTTPS de domínio registrado por uma marca no programa do canal; codificar com percent-encoding.
- `mdasc`: sub-ID opcional de clique.

Não exige API key: é uma URL pública para compartilhamento. A primeira requisição para um canal/destino cria o link; requisições seguintes reutilizam. Links válidos são armazenados em cache por 24 horas por canal/destino; recusas podem ficar em cache por até 15 minutos.

Respostas comuns: `302` redireciona para a loja; `400` link inválido; `404` canal/domínio não encontrado ou canal não aprovado/rejeitado/bloqueado; `503` indisponibilidade temporária.

### Sub-ID (`mdasc`)

É um identificador livre escolhido pela integração para separar post, campanha ou posição de divulgação. É armazenado com o clique e retorna no pedido. Não é o canal; um canal pode usar vários sub-IDs.

- Adicionar ao deep link como `&mdasc=...`.
- No encurtador autenticado, enviar no body.
- Codificar valores com caracteres fora de letras, números, hífen e underscore.
- **Nunca inserir dados pessoais** (nome, e-mail, telefone) no sub-ID.

Para o DEAB, usar IDs técnicos curtos e não pessoais, por exemplo `site-home`, `telegram-oferta`, `campanha-blackfriday`.

## 9. Encurtador autenticado

Criar link:

```http
POST https://api.lomadee.com.br/affiliate/shortener/url
x-api-key: <LOMADEE_API_KEY>
Content-Type: application/json
```

Body documentado:

```json
{
  "organizationId": "UUID_DA_MARCA",
  "featureId": "ID_DA_CAMPANHA_OU_RECURSO",
  "url": "https://loja.example/produto",
  "mdasc": "site-home"
}
```

A resposta documentada contém uma lista de canais com `id`, `name`, `availableChannel`, `shortUrls[]` e `message`. O body é validado estritamente: campos não reconhecidos podem gerar `400`. Não enviar propriedades extras.

Para `Spreadsheet`, a documentação exige usar o ID da campanha em `featureId`. Para ofertas `Url`, o link é gerado automaticamente. Consultar a página oficial do endpoint antes de implementar regras adicionais sobre `organizationId` e `url`.

## 10. Pedidos e atribuição

A Affiliate API possui:
- `GET /affiliate/orders`
- `GET /affiliate/orders/{orderId}`

Ambos exigem `orders:read`. A documentação de sub-ID confirma que os pedidos preservam o `mdasc` do clique e permitem filtrar por esse campo. A introdução informa que pedidos permitem acompanhar status de comissão, ganhos, itens, valores de transação e taxas, além de exportar relatórios.

Paginação de pedidos: envelope `data` + `meta`, padrão 10 e máximo 100. Limite global de API se aplica. Implementar conciliação de pedidos em etapa separada, sem misturar com o processo de coleta do catálogo.

## 11. Limites globais, paginação e erros

### Rate limit global

- 60 requisições por 60 segundos por combinação de API key e IP do cliente.
- Headers de resposta: `X-RateLimit-Limit`, `X-RateLimit-Remaining`, `X-RateLimit-Reset`.
- Ao exceder: `429`, header `Retry-After` e `X-RateLimit-Remaining: 0`.
- Exceção de produtos: 10/minuto por chave, em contador separado.

### Paginação por recurso

| Recurso | Envelope | Padrão | Máximo |
|---|---|---:|---:|
| Marcas | `pagination` | 20 | 20 |
| Campanhas | `meta` | 10 | 20 |
| Pedidos | `meta` | 10 | 100 |
| URLs encurtadas | `meta` | 10 | 100 |
| Produtos | `data` + cursor `meta` quando cursor | 5 | 100 |
| Canais | `count` | — | 20 |

Não assumir um único formato de paginação para todos os recursos.

### Códigos HTTP

| Código | Significado |
|---|---|
| `200` | Sucesso |
| `400` | Parâmetros inválidos/body malformado |
| `401` | Chave ausente, inválida, expirada ou de tipo incorreto |
| `403` | Chave válida sem o escopo necessário |
| `404` | Recurso não encontrado |
| `429` | Limite excedido |
| `500` | Erro interno |
| `503` | Serviço/consulta temporariamente indisponível |

Formato padrão de erro documentado:

```json
{
  "success": false,
  "message": "Descrição legível",
  "code": "ERROR_CODE"
}
```

Tratamento recomendado:
1. Em `401`, revisar segredo, tipo, validade e rotação.
2. Em `403`, revisar escopos concedidos.
3. Em `429`, respeitar `Retry-After`; não repetir em loop apertado.
4. Em `503`, aguardar e repetir a mesma consulta com backoff.
5. Em `400`, registrar parâmetros e corrigir antes de tentar novamente.

### Limites adicionais

- Payload máximo: 1 MB por requisição.
- Timeout informado pela introdução: 60 segundos.
- Validar parâmetros, usar paginação, cachear respostas adequadamente e monitorar os headers de limite.

## 12. Estratégia recomendada para o catálogo DEAB

Esta seção é uma recomendação de arquitetura para o nosso repositório, não uma configuração já executada na Lomadee.

1. Criar uma chave do tipo Affiliate no painel Lomadee, com validade definida e escopos mínimos.
2. Guardar a chave como GitHub Secret `LOMADEE_API_KEY`; nunca em arquivos versionados.
3. Criar sincronizador separado, por exemplo `scripts/sync-lomadee.js`, sem modificar o sincronizador Awin existente.
4. Consultar marcas/canais para identificar anunciantes elegíveis e canais ativos.
5. Coletar produtos com cursor, `limit=100`, respeitando 10 chamadas/minuto e persistindo o cursor de forma segura durante a execução.
6. Coletar campanhas em fluxo separado, usando `types=Offer,PersonalCoupon,GenericCoupon` conforme a necessidade e filtrando `status=onTime`.
7. Normalizar os produtos no schema unificado já adotado pelo DEAB:
   - `id`: prefixar com `lomadee:` para evitar colisão entre redes;
   - `rede`: `Lomadee`;
   - `anunciante`: marca resolvida por `organizationId`;
   - `titulo`: `name`;
   - `categoria`: categoria/metadata da opção, quando disponível;
   - `imagem_url`: primeira imagem válida do produto ou da variante;
   - `preco_original`: `listPrice / 100`;
   - `preco_atual`: `price / 100`;
   - `desconto_percentual`: calcular somente se os dois preços forem positivos e o original for maior;
   - `comissao_estimada`: preencher apenas se houver regra confiável aplicável; não inventar taxa;
   - `link_afiliado`: deep link ou short URL gerada;
   - `sub_id`: identificador técnico não pessoal;
   - `atualizado_em`: timestamp da sincronização.
8. Produtos com várias opções devem ser tratados explicitamente: preservar variantes ou escolher uma variante disponível com preço válido, sem misturar preço de uma variante com estoque/imagem de outra.
9. Aplicar validação DEAB: título, URL, imagem utilizável, disponibilidade e preço numérico positivo conforme política de catálogo.
10. Gerar arquivos próprios da Lomadee e integrá-los ao manifesto/catálogo apenas depois de homologação e revisão.
11. Não inserir produtos brutos na tabela de curadoria Supabase; manter a separação entre catálogo massivo e ofertas aprovadas manualmente.
12. Registrar contagens de recebidos, válidos, sem preço, sem imagem, indisponíveis, duplicados e falhas de API.

### Decisões ainda necessárias antes de implementar

- Confirmar no painel se a conta DEAB tem acesso à Affiliate API e se a chave Affiliate pode receber os escopos indicados.
- Identificar o canal Lomadee ativo que será usado para rastreamento.
- Definir se a estratégia inicial será deep link público ou encurtador autenticado.
- Verificar como a Lomadee entrega preço/estoque para produtos com múltiplas variantes e qual política de seleção será aplicada.
- Confirmar a cobertura real de marcas/produtos da conta antes de estimar volume e frequência de sincronização.

## 13. Checklist para ativação futura

- [ ] Criar chave Affiliate no painel.
- [ ] Guardar segredo em GitHub Secrets como `LOMADEE_API_KEY`.
- [ ] Confirmar escopos: `products:read`, `brands:read`, `campaigns:read`, `channels:read`.
- [ ] Identificar canal ativo (slug/UUID).
- [ ] Fazer chamada de teste de leitura para marcas, canais, campanhas e primeira página de produtos.
- [ ] Validar conversão de centavos para reais.
- [ ] Validar cursor até `hasNextPage=false`.
- [ ] Testar geração de link e sub-ID sem dados pessoais.
- [ ] Criar homologação isolada e testes automatizados.
- [ ] Só então conectar os JSONs ao catálogo público.

## 14. Fontes oficiais consultadas

- [Introdução da Affiliate API](https://docs.lomadee.com.br/api-reference/introduction)
- [API Keys, tipos e escopos](https://docs.lomadee.com.br/api-reference/api-keys)
- [Produtos — parâmetros, cursor e estrutura](https://docs.lomadee.com.br/api-reference/affiliate/products/all)
- [Marcas](https://docs.lomadee.com.br/api-reference/affiliate/brands/all)
- [Campanhas, ofertas e cupons](https://docs.lomadee.com.br/api-reference/affiliate/campaigns/all)
- [Canais](https://docs.lomadee.com.br/api-reference/affiliate/channels/all)
- [Criar URL curta](https://docs.lomadee.com.br/api-reference/affiliate/shorten/create)
- [Listar URLs curtas](https://docs.lomadee.com.br/api-reference/affiliate/shorten/all)
- [Pedidos](https://docs.lomadee.com.br/api-reference/affiliate/orders/all)
- [Deep link](https://docs.lomadee.com.br/api-reference/redirect/deep-link)
- [Guia de deep links para afiliados](https://docs.lomadee.com.br/docs/affiliates/deep-link)
- [Click sub-ID (mdasc)](https://docs.lomadee.com.br/docs/affiliates/click-sub-id)
- [Changelog oficial](https://docs.lomadee.com.br/api-reference/changelog)

**Nota de manutenção:** a Lomadee atualiza a documentação e o changelog. Antes de cada implementação ou mudança de integração, conferir novamente os limites, schemas, escopos e URLs oficiais.
