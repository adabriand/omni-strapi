/**
 * post controller
 */

import { factories } from "@strapi/strapi";
import { sanitize } from "@strapi/utils";

module.exports = factories.createCoreController(
  "api::post.post",
  ({ strapi }) => ({
    async findBySlug(ctx) {
      const { slug } = ctx.params;
      // O entityService não filtra rascunho por padrão (o core controller filtra).
      // "live" vem depois do ctx.query para o cliente não pedir "preview".
      const query = {
        ...ctx.query,
        filters: { slug },
        publicationState: "live" as const,
      };

      const post = await strapi.entityService.findMany("api::post.post", query);
      const schema = strapi.getModel("api::post.post");
      const sanitizedEntity = await sanitize.contentAPI.output(post, schema);

      return this.transformResponse(sanitizedEntity[0]);
    },

    /**
     * Sobrescreve o `find` do core (GET /api/posts). Usar a rota padrão evita a
     * colisão de `/posts/search` com `GET /posts/:id` (que tratava "search" como
     * id) — fonte das falhas em produção.
     *
     * Sem `q`: comportamento padrão (super.find). Com `q`: busca acento/pontuação/
     * espaçamento-insensível em trackTitle + artist (forma por token + colapsada)
     * via extensão `unaccent` (Postgres), com fallback acento-sensível. Aceita
     * `populate`/`fields` e paginação `pagination[start|limit]`.
     */
    async find(ctx) {
      // Sem termo de busca → comportamento padrão de listagem do core.
      if (!ctx.query.q) {
        return await super.find(ctx);
      }
      // Normaliza o termo: NFD + remove acentos + minúsculas. Daí derivamos
      // DUAS formas (insensível a pontuação/espaçamento, sem fuzzy):
      //  - tokens: pontuação E espaço viram separador → multi-palavra em
      //    qualquer ordem e pontuação-no-lugar-do-espaço ("st.vincent");
      //  - colapsada: remove tudo que não é alfanumérico → palavras "grudadas"
      //    ("dangelo"→D'Angelo, "mrbrightside"→Mr. Brightside).
      const raw = (ctx.query.q ?? "")
        .toString()
        .normalize("NFD")
        .replace(/\p{Diacritic}/gu, "")
        .toLowerCase();
      const tokens = raw
        .replace(/[^a-z0-9]+/g, " ")
        .trim()
        .split(/\s+/)
        .filter(Boolean);
      const collapsed = raw.replace(/[^a-z0-9]+/g, "");

      const pagination = (ctx.query.pagination ?? {}) as Record<string, unknown>;
      const limit = Math.min(
        Number(pagination.limit ?? ctx.query.limit ?? 25) || 25,
        100
      );
      const start = Math.max(
        Number(pagination.start ?? ctx.query.start ?? 0) || 0,
        0
      );

      // Mínimo de 2 caracteres alfanuméricos.
      if (collapsed.length < 2) {
        return this.transformResponse([], {
          pagination: { start, limit, total: 0 },
        });
      }

      const knex = strapi.db.connection;
      const fold = (expr: string, useUnaccent: boolean) =>
        useUnaccent ? `unaccent(lower(${expr}))` : `lower(${expr})`;
      // "título + artista" com pontuação→espaço (para o casamento por token).
      const spaced = (useUnaccent: boolean) =>
        `regexp_replace(${fold(
          "coalesce(track_title, '') || ' ' || coalesce(artist, '')",
          useUnaccent
        )}, '[^a-z0-9]+', ' ', 'g')`;
      // campo com pontuação E espaços removidos (para palavras "grudadas").
      const collapsedCol = (col: string, useUnaccent: boolean) =>
        `regexp_replace(${fold(
          `coalesce(${col}, '')`,
          useUnaccent
        )}, '[^a-z0-9]+', '', 'g')`;

      const buildBase = (useUnaccent: boolean) => {
        const sp = spaced(useUnaccent);
        const ct = collapsedCol("track_title", useUnaccent);
        const ca = collapsedCol("artist", useUnaccent);
        return knex("posts")
          .whereNotNull("published_at")
          .andWhere((outer) => {
            // Forma por token: todos os tokens presentes em "título + artista".
            outer.where((b) => {
              for (const token of tokens) {
                b.whereRaw(`${sp} like ?`, [`%${token}%`]);
              }
            });
            // OU forma colapsada: o termo grudado aparece no título OU no artista.
            outer.orWhere((b) => {
              b.whereRaw(`${ct} like ?`, [`%${collapsed}%`]).orWhereRaw(
                `${ca} like ?`,
                [`%${collapsed}%`]
              );
            });
          });
      };

      // Tenta com unaccent; se a extensão não existir, refaz acento-sensível.
      let total = 0;
      let ids: number[] = [];
      for (const useUnaccent of [true, false]) {
        try {
          const countRow = await buildBase(useUnaccent)
            .count<{ c: string }[]>({ c: "*" })
            .first();
          total = Number(countRow?.c ?? 0);
          const rows = await buildBase(useUnaccent)
            .orderBy("published_at", "desc")
            .limit(limit)
            .offset(start)
            .select("id");
          ids = rows.map((row: { id: number }) => row.id);
          break;
        } catch (err) {
          if (!useUnaccent) throw err;
          strapi.log.warn(
            `[search] unaccent indisponível, usando busca acento-sensível: ${err.message}`
          );
        }
      }

      let entities: unknown[] = [];
      if (ids.length) {
        entities = await strapi.entityService.findMany("api::post.post", {
          filters: { id: { $in: ids } },
          populate: ctx.query.populate,
          fields: ctx.query.fields,
          sort: { publishedAt: "desc" },
          pagination: { limit: ids.length },
        });
      }

      const schema = strapi.getModel("api::post.post");
      const sanitized = await sanitize.contentAPI.output(entities, schema);
      return this.transformResponse(sanitized, {
        pagination: { start, limit, total },
      });
    },
  })
);
