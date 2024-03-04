/**
 * author controller
 */

import { factories } from "@strapi/strapi";
import { sanitize } from "@strapi/utils";

module.exports = factories.createCoreController(
  "api::author.author",
  ({ strapi }) => ({
    async findBySlug(ctx) {
      const { slug } = ctx.params;
      const query = {
        filters: { slug },
        ...ctx.query,
      };

      const post = await strapi.entityService.findMany(
        "api::author.author",
        query
      );
      const schema = strapi.getModel("api::author.author");
      const sanitizedEntity = await sanitize.contentAPI.output(post, schema);

      return this.transformResponse(sanitizedEntity[0]);
    },
  })
);
