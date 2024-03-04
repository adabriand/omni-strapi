/**
 * genre router
 */

import { factories } from "@strapi/strapi";

import { customRouter } from "../../../utils/custom-router";

const defaultRouter = factories.createCoreRouter("api::genre.genre");

const myExtraRoutes = [
  {
    method: "GET",
    path: "/genres/find-by-slug/:slug",
    handler: "api::genre.genre.findBySlug",
  },
];

module.exports = customRouter(defaultRouter, myExtraRoutes);
