# CLAUDE.md — omni-strapi

Backend Strapi 4.19 do Omni. Banco: **Supabase Postgres** (`DATABASE_CLIENT=postgres`).
Front que consome: `../omni-next`. Deploy: Render.

## Gotchas (battle-tested)

### 1. Rota custom de 2 segmentos colide com `GET /posts/:id`

`@koa/router` casa por ordem de registro e `/posts/:id` aceita qualquer segmento.
Uma rota custom `GET /posts/search` é casada pelo core **`/posts/:id`** com
`id="search"` → `invalid input syntax for type integer: "search"` (500).

- **Isso quebrou em PRODUÇÃO** (funcionava no `develop` local com o `customRouter`
  reordenado, mas falhou no `strapi start` em prod — não confie na reordenação).
- **Padrões seguros:**
  - **Override do core action** (preferido): ex. busca = override do `find` em
    `controllers/post.ts` tratando `?q=`, na rota padrão `GET /api/posts`. Sem rota nova.
  - **Rota de 3 segmentos** (como `/posts/find-by-slug/:slug`) — não colide com
    `/posts/:id` (2 segmentos), por isso sempre funcionou.

### 2. NÃO rodar `strapi develop` local contra o Supabase de produção

O session pooler do Supabase tem **15 conexões**; cada Strapi tem pool até
`DATABASE_POOL_MAX` (default 10). Dev-local + deploy concorrentes estouram →
`EMAXCONNSESSION: max clients reached` → **o boot de produção falha**
(`Exited with status 1`). Se precisar rodar local: baixe `DATABASE_POOL_MAX` e
**mate a instância antes de qualquer deploy**.

### 3. `strapi develop` respawna o processo

Matar só o filho faz o watcher reiniciar o server (nova conexão). Use
`pkill -9 -f omni-strapi` (mata o pai também) para realmente liberar conexões.

### 4. Deploys com overlap

Render pode manter a instância velha enquanto a nova sobe (2× pool). Para caber
nos 15 do pooler, configure `DATABASE_POOL_MAX` baixo (ex.: 5) no Render.

### 5. Extensão `unaccent` (busca acento-insensível)

Habilitada idempotentemente no `bootstrap` (`src/index.ts`):
`CREATE EXTENSION IF NOT EXISTS unaccent WITH SCHEMA extensions` (convenção
Supabase; cai para o create simples). O controller usa `unaccent(...)` +
`regexp_replace` para casar por token e na forma colapsada; tem fallback
acento-sensível se a extensão faltar.

## Rotas custom existentes

- `GET /api/posts/find-by-slug/:slug` — `controllers/post.ts#findBySlug`.
- `GET /api/posts?q=<termo>` — override de `find` (busca acento/pontuação-insensível).
- Rotas extras são registradas via `utils/custom-router.ts` (concatena no core router).
