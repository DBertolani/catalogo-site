# Painel administrativo de ofertas

## Pré-requisitos de implantação

1. No Cloudflare Pages, configure as variáveis de ambiente:
   - `SUPABASE_URL`: URL do projeto Supabase `Sistemas-Dev`.
   - `SUPABASE_ANON_KEY`: chave pública (anon/publishable) do mesmo projeto.
2. **Não** configure a `SUPABASE_SERVICE_ROLE_KEY` no navegador. O painel não a lê nem a solicita.
3. Em Supabase → Authentication → Users, crie/invite manualmente os usuários autorizados. O painel não oferece cadastro público.
4. Em Supabase → API Settings → Exposed schemas, confirme que `afiliados` está listado. O cliente JS usa `db.schema = afiliados` e as Functions enviam `Accept-Profile: afiliados`.
5. As migrações `20261214141640_admin_ofertas_storage_permissions.sql`, `20261214142146_public_read_curated_offers.sql` e `20261214142243_harden_afiliados_updated_at.sql` criam o bucket público `ofertas-imagens` (5 MB, PNG/JPEG/WEBP), permitem leitura pública dos objetos e upload somente para a role autenticada, concedem os privilégios Data API mínimos, liberam leitura anônima apenas das ofertas curadas ativas via RLS e fixam o `search_path` da trigger function `afiliados.set_updated_at`.
6. Depois do deploy, abra `/admin` e entre com um usuário criado no passo 3.

## Fluxo

- O importador aceita mensagens coladas; cada rascunho é salvo em `afiliados.ofertas_fila`.
- O parser identifica Awin, Magalu, Lomadee, Shopee e Mercado Livre; as regras específicas de parsing cobrem Awin multi-ofertas, Magalu com `Código:` e aviso `TOP ITENS:`, e validade Lomadee de “Válido somente hoje!”.
- O editor salva alterações na fila. A aprovação cria/atualiza `afiliados.ofertas_curadas` com ID público determinístico `oferta-<hash10>`.
- A imagem segue URL manual/upload, imagem da promoção, logo cadastrado da rede e logo DEAB. O enquadramento padrão é `contain`.
- `/api/ofertas-curadas` é uma leitura pública opcional que usa somente a chave anon e retorna apenas registros ativos. Se as variáveis estiverem ausentes ou a API falhar, a vitrine continua usando os JSON estáticos.
- `functions/p/[id].js` consulta as curadas ativas usando a chave anon no servidor e mantém a resolução estática/legada como fallback.

## Segurança

- O login usa Supabase Auth `signInWithPassword` e verifica a sessão com `getSession()`.
- Não há operação de tabela ou Storage antes da sessão autenticada.
- As chaves e tokens de redes afiliadas não fazem parte do cliente. `affiliate_id` e `sub_id_padrao` são identificadores de rastreamento, não credenciais.
- As políticas RLS existentes continuam ativas. Neste estágio, qualquer usuário autenticado com acesso ao projeto pode operar as tabelas do painel; se for necessário restringir a administradores específicos, será preciso definir uma allowlist/claim administrativa antes de convidar outros usuários.

## Testes

Execute com Node.js 24:

```bash
node --test tests/telegram-parser.test.mjs
```

O workflow `.github/workflows/test-admin-parser.yml` também executa os testes e verificações de sintaxe a cada alteração relevante na branch `main`.
