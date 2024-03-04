/**
 * author router
 */

import { factories } from "@strapi/strapi";
import { customRouter } from "../../../utils/custom-router";

const defaultRouter = factories.createCoreRouter("api::author.author");

const myExtraRoutes = [
  {
    method: "GET",
    path: "/authors/find-by-slug/:slug",
    handler: "api::author.author.findBySlug",
  },
];

module.exports = customRouter(defaultRouter, myExtraRoutes);
