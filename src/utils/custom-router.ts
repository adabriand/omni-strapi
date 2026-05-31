export const customRouter = (innerRouter, extraRoutes = []) => {
  let routes;
  return {
    get prefix() {
      return innerRouter.prefix;
    },
    get routes() {
      // Extras ANTES dos core: rotas custom de 2 segmentos (ex.: /posts/search)
      // precisam ser avaliadas antes do core GET /posts/:id, que casaria
      // "search" como :id. Rotas de 3 segmentos (find-by-slug) não colidem.
      if (!routes) routes = extraRoutes.concat(innerRouter.routes);
      return routes;
    },
  };
};
