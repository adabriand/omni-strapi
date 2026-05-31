export default {
  /**
   * An asynchronous register function that runs before
   * your application is initialized.
   *
   * This gives you an opportunity to extend code.
   */
  register(/*{ strapi }*/) {},

  /**
   * An asynchronous bootstrap function that runs before
   * your application gets started.
   *
   * This gives you an opportunity to set up your data model,
   * run jobs, or perform some special logic.
   */
  async bootstrap({ strapi }) {
    // 1) Garante a extensão `unaccent` (Postgres) para busca acento-insensível
    //    em /api/posts/search. Idempotente. Em Supabase a convenção é a schema
    //    `extensions`; caímos para o create simples se não for permitido.
    const client =
      strapi.db?.config?.connection?.client ??
      strapi.config?.get?.("database.connection.client");
    if (client === "postgres") {
      const knex = strapi.db.connection;
      try {
        await knex.raw(
          "CREATE EXTENSION IF NOT EXISTS unaccent WITH SCHEMA extensions"
        );
        strapi.log.info("[search] extensão unaccent garantida (schema extensions)");
      } catch (errSchema) {
        try {
          await knex.raw("CREATE EXTENSION IF NOT EXISTS unaccent");
          strapi.log.info("[search] extensão unaccent garantida");
        } catch (err) {
          strapi.log.warn(
            `[search] não foi possível criar a extensão unaccent (a busca cai no modo acento-sensível): ${err.message}`
          );
        }
      }
    }

    // 2) Garante que o papel público pode chamar a ação custom `search`
    //    (ações custom não são públicas por padrão). Idempotente.
    try {
      const publicRole = await strapi.db
        .query("plugin::users-permissions.role")
        .findOne({ where: { type: "public" } });

      if (publicRole) {
        const action = "api::post.post.search";
        const existing = await strapi.db
          .query("plugin::users-permissions.permission")
          .findOne({ where: { action, role: publicRole.id } });
        if (!existing) {
          await strapi.db
            .query("plugin::users-permissions.permission")
            .create({ data: { action, role: publicRole.id, enabled: true } });
          strapi.log.info("[search] permissão pública de /posts/search criada");
        }
      }
    } catch (err) {
      strapi.log.warn(
        `[search] não foi possível garantir a permissão pública de busca: ${err.message}`
      );
    }
  },
};
