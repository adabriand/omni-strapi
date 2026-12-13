// Libera ações de leitura para o papel Public do users-permissions.
// Idempotente: só cria a permissão que falta. Um erro aqui não impede o boot.
// Assim, o deploy de um content type novo não depende de um clique no admin.
async function grantPublicRead(strapi, uid: string, actions: string[]) {
  try {
    const role = await strapi.db
      .query("plugin::users-permissions.role")
      .findOne({ where: { type: "public" } });
    if (!role) return;
    for (const action of actions.map(a => `${uid}.${a}`)) {
      const permissions = strapi.db.query("plugin::users-permissions.permission");
      const existing = await permissions.findOne({ where: { action, role: role.id } });
      if (existing) continue;
      await permissions.create({ data: { action, role: role.id } });
      strapi.log.info(`[permissions] Public pode ${action}`);
    }
  } catch (err) {
    strapi.log.warn(`[permissions] não foi possível liberar ${uid} para Public: ${err.message}`);
  }
}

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
    await grantPublicRead(strapi, "api::playlist.playlist", ["find", "findOne"]);

    // Garante a extensão `unaccent` (Postgres) para a busca acento-insensível
    // (override de GET /api/posts quando há ?q=). Idempotente. Em Supabase a
    // convenção é a schema `extensions`; cai para o create simples se preciso.
    // A ação usada é o `find` padrão (já público) — não precisa setar permissão.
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
            `[search] não foi possível criar a extensão unaccent (busca cai no modo acento-sensível): ${err.message}`
          );
        }
      }
    }
  },
};
