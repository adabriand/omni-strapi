#!/usr/bin/env node
/**
 * Cria no Strapi a playlist de uma edição do Relembre, a partir do JSON da edição.
 *
 * Uso:
 *   node scripts/relembre-playlist.js scripts/relembre/relembre-<N>.json            # cria como rascunho
 *   node scripts/relembre-playlist.js scripts/relembre/relembre-<N>.json --publish  # cria publicada
 *   node scripts/relembre-playlist.js scripts/relembre/relembre-<N>.json --dry-run  # confere e não grava
 *   node scripts/relembre-playlist.js scripts/relembre/relembre-<N>.json --force    # troca a playlist que já existe
 *
 * A playlist recebe:
 *   - title "Relembre #<N>" e slug "relembre-<N>";
 *   - a frase da série em "description";
 *   - um item por faixa, na ordem do JSON, com o post e a frase do slide ("line").
 *
 * Cuidados (ver CLAUDE.md, gotchas 2 a 4):
 *   - O script carrega o Strapi deste repo contra o banco do .env (ou do arquivo em ENV_PATH).
 *     Ao carregar, o Strapi grava no banco o schema do código local. Por isso o script para
 *     se a tabela "playlists" não existir: faça antes o deploy do content type.
 *   - O pooler do Supabase aceita 15 conexões. O script usa pool de no máximo 2.
 *   - Não rode durante um deploy no Render.
 */
const fs = require("fs");
const path = require("path");

const REPO_DIR = path.join(__dirname, "..");
require("dotenv").config({ path: process.env.ENV_PATH || path.join(REPO_DIR, ".env") });
const { Client } = require("pg");
const std = require("./lib/post-standard");

const UID = "api::playlist.playlist";
const TAGLINE = "essa faixa passou batida?";

function parseArgs(argv) {
  const args = argv.slice(2);
  const file = args.find((a) => !a.startsWith("--"));
  if (!file) throw new Error("Informe o JSON da edição: scripts/relembre/relembre-<N>.json");
  return {
    file,
    publish: args.includes("--publish"),
    dryRun: args.includes("--dry-run"),
    force: args.includes("--force"),
  };
}

function readEdition(file) {
  const data = JSON.parse(fs.readFileSync(path.resolve(file), "utf8"));
  if (!Number.isInteger(data.edition)) throw new Error('O JSON não tem "edition" inteiro.');
  if (!Array.isArray(data.tracks) || data.tracks.length === 0) throw new Error('O JSON não tem "tracks".');
  const missing = data.tracks.filter((t) => !t.slug || !(t.line || "").trim()).map((t) => t.trackTitle || "?");
  if (missing.length) throw new Error(`Falta "slug" ou "line" em: ${missing.join(", ")}`);
  return data;
}

// Confere, sem carregar o Strapi, se o content type já está no banco.
async function playlistTableExists() {
  const ssl = /^true$/i.test(process.env.DATABASE_SSL || "") ? { rejectUnauthorized: false } : false;
  const db = new Client({
    host: process.env.DATABASE_HOST,
    port: Number(process.env.DATABASE_PORT || 5432),
    database: process.env.DATABASE_NAME,
    user: process.env.DATABASE_USERNAME,
    password: process.env.DATABASE_PASSWORD,
    ssl,
  });
  await db.connect();
  try {
    const { rows } = await db.query("select to_regclass('public.playlists') is not null as ok");
    return rows[0].ok;
  } finally {
    await db.end();
  }
}

async function main() {
  const opts = parseArgs(process.argv);
  const data = readEdition(opts.file);
  const slug = `relembre-${data.edition}`;

  if (!(await playlistTableExists())) {
    throw new Error(
      'A tabela "playlists" não existe neste banco. Faça o deploy do content type antes de rodar o script.'
    );
  }

  const strapi = await std.loadStrapi();
  try {
    const items = [];
    for (const track of data.tracks) {
      const post = await strapi.db.query("api::post.post").findOne({ where: { slug: track.slug } });
      if (!post) throw new Error(`Post "${track.slug}" não existe.`);
      if (!post.publishedAt) throw new Error(`Post "${track.slug}" é rascunho. Publique o post antes.`);
      items.push({ post: post.id, note: track.line.trim() });
    }

    const existing = await strapi.db.query(UID).findOne({ where: { slug } });
    if (existing && !opts.force) {
      throw new Error(`A playlist "${slug}" já existe (id ${existing.id}). Use --force para trocar.`);
    }

    const admin = await strapi.db.query("admin::user").findOne({ where: { id: 1 } });
    const payload = {
      title: `Relembre #${data.edition}`,
      slug,
      series: "relembre",
      edition: data.edition,
      description: data.description || TAGLINE,
      items,
      publishedAt: opts.publish ? new Date() : null,
      updatedBy: admin?.id,
    };

    console.log(`Playlist ${payload.title} (${slug}), ${opts.publish ? "publicada" : "rascunho"}:`);
    data.tracks.forEach((t, i) => console.log(`  ${i + 1}. ${t.artist} - ${t.trackTitle}`));
    if (opts.dryRun) {
      console.log("\n--dry-run: nada foi gravado.");
      return;
    }

    const saved = existing
      ? await strapi.entityService.update(UID, existing.id, { data: payload })
      : await strapi.entityService.create(UID, { data: { ...payload, createdBy: admin?.id } });
    console.log(`\n${existing ? "Atualizada" : "Criada"}: id ${saved.id}`);
  } finally {
    await strapi.destroy();
  }
}

main().catch((err) => {
  console.error(err.message);
  process.exit(1);
});
