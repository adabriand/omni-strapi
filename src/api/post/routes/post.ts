/**
 * post router
 */

import { factories } from "@strapi/strapi";

const defaultRouter = factories.createCoreRouter("api::post.post");

const customRouter = (innerRouter, extraRoutes = []) => {
  let routes;
  return {
    get prefix() {
      return innerRouter.prefix;
    },
    get routes() {
      if (!routes) routes = innerRouter.routes.concat(extraRoutes);
      return routes;
    },
  };
};

const myExtraRoutes = [
  {
    method: "GET",
    path: "/posts/find-by-slug/:slug",
    handler: "api::post.post.findBySlug",
  },
];

module.exports = customRouter(defaultRouter, myExtraRoutes);
