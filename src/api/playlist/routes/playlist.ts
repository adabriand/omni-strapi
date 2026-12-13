/**
 * playlist router
 *
 * Só as rotas padrão (GET /api/playlists e GET /api/playlists/:id).
 * Não crie rota de 2 segmentos aqui: ver a gotcha 1 do CLAUDE.md.
 */

import { factories } from "@strapi/strapi";

export default factories.createCoreRouter("api::playlist.playlist");
