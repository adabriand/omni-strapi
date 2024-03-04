/**
 * genre controller
 */

import { factories } from "@strapi/strapi";
import { sanitize } from "@strapi/utils";

module.exports = factories.createCoreController(
  "api::genre.genre",
  ({ strapi }) => ({
    async findBySlug(ctx) {
      const { slug } = ctx.params;
      const query = {
        filters: { slug },
        ...ctx.query,
      };

      const post = await strapi.entityService.findMany(
        "api::genre.genre",
        query
      );
      const schema = strapi.getModel("api::genre.genre");
      const sanitizedEntity = await sanitize.contentAPI.output(post, schema);

      return this.transformResponse(sanitizedEntity[0]);
    },
  })
);
