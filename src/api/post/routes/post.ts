/**
 * post router
 */

import { factories } from "@strapi/strapi";
import { customRouter } from "../../../utils/custom-router";

const defaultRouter = factories.createCoreRouter("api::post.post");

const myExtraRoutes = [
  {
    method: "GET",
    path: "/posts/find-by-slug/:slug",
    handler: "api::post.post.findBySlug",
  },
  {
    method: "GET",
    path: "/posts/search",
    handler: "api::post.post.search",
  },
];

module.exports = customRouter(defaultRouter, myExtraRoutes);
