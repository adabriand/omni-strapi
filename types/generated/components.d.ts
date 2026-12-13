import type { Schema, Attribute } from '@strapi/strapi';

export interface PlaylistItem extends Schema.Component {
  collectionName: 'components_playlist_items';
  info: {
    displayName: 'Item';
    description: 'Faixa de uma playlist, com a frase da edi\u00E7\u00E3o';
  };
  attributes: {
    post: Attribute.Relation<'playlist.item', 'oneToOne', 'api::post.post'>;
    note: Attribute.Text;
  };
}

declare module '@strapi/types' {
  export module Shared {
    export interface Components {
      'playlist.item': PlaylistItem;
    }
  }
}
