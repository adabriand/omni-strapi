#!/usr/bin/env node
/**
 * Cria um post no banco de PRODUÇÃO no mesmo padrão dos posts feitos pelo admin.
 *
 * Carrega o Strapi deste repo (sem servidor HTTP) contra o banco do .env e usa os
 * services do próprio Strapi:
 *   - upload da capa pelo provider Cloudinary, com os formatos thumbnail/small/medium/large;
 *   - post criado pelo entityService, com gêneros, autor e createdBy/updatedBy.
 *
 * Uso:
 *   node scripts/new-post.js scripts/posts/<arquivo>.json            # cria como rascunho
 *   node scripts/new-post.js scripts/posts/<arquivo>.json --publish  # cria publicado
 *   node scripts/new-post.js scripts/posts/<arquivo>.json --dry-run  # valida e não grava
 *
 * Formato do JSON: veja scripts/posts/example.json.
 *   - cover: URL da capa no Apple Music (botão direito > copiar endereço da imagem).
 *     O script troca o sufixo de tamanho para 1200x1200bb.webp. Sem `cover`, o
 *     script busca a música na iTunes Search API e usa a capa do álbum informado.
 *   - body: um item por parágrafo. Trecho entre *asteriscos* vira itálico
 *     (padrão: nome de artista, música, álbum e pessoas).
 *   - genres e author: nomes exatos cadastrados no Strapi.
 *
 * O passo a passo completo (metadados, prompt do texto, aprovação) está na skill
 * .claude/skills/omni-novo-post/SKILL.md.
 *
 * Cuidados (ver CLAUDE.md, gotchas 2 a 4):
 *   - O pooler do Supabase aceita 15 conexões. O script usa pool de no máximo 2.
 *   - Não rode durante um deploy no Render.
 */
const fs = require("fs");
const os = require("os");
const path = require("path");
const std = require("./lib/post-standard");

function readInput(file) {
  const input = JSON.parse(fs.readFileSync(path.resolve(file), "utf8"));
  const required = ["artist", "trackTitle", "albumName", "year", "youtubeId", "bpm", "genres", "author", "body"];
  const missing = required.filter((key) => input[key] === undefined || input[key] === "");
  if (missing.length) throw new Error(`Campos obrigatórios ausentes no JSON: ${missing.join(", ")}`);
  if (!Array.isArray(input.body) || input.body.length === 0) throw new Error('"body" deve ser uma lista de parágrafos.');
  return input;
}

async function main() {
  const args = process.argv.slice(2);
  const file = args.find((arg) => !arg.startsWith("--"));
  const publish = args.includes("--publish");
  const dryRun = args.includes("--dry-run");
  if (!file) throw new Error("Uso: node scripts/new-post.js <post.json> [--publish] [--dry-run]");

  const input = readInput(file);
  const slug = input.slug || std.postSlug(input);
  let coverUrl = input.cover && std.toCoverUrl(input.cover);
  if (!coverUrl) {
    const [album] = await std.findReleasesOnItunes(input.artist, input.trackTitle, input.albumName);
    if (!album || std.normalizeAlbum(album.albumName) !== std.normalizeAlbum(input.albumName)) {
      throw new Error(`Álbum "${input.albumName}" não encontrado no iTunes. Informe "cover" no JSON.`);
    }
    coverUrl = album.coverUrl;
  }
  const coverName = std.coverNameOf(input);
  const coverAlt = std.coverAltOf(input);

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "omni-post-"));
  // Baixa antes de carregar o Strapi: URL de capa errada falha cedo.
  await std.download(coverUrl, path.join(tmpDir, "check"));

  const strapi = await std.loadStrapi();
  let uploaded;

  try {
    const existing = await strapi.db.query("api::post.post").findOne({ where: { slug } });
    if (existing) throw new Error(`Já existe post com slug "${slug}" (id ${existing.id}).`);

    const genres = await std.genreIds(strapi, input.genres);
    const author = await std.authorByName(strapi, input.author);
    // createdBy/updatedBy: usuário do admin com o mesmo nome do autor (como no cadastro manual).
    const admin = await std.adminByName(strapi, author.name);

    const data = {
      artist: input.artist,
      trackTitle: input.trackTitle,
      albumName: input.albumName,
      year: input.year,
      slug,
      youtubeId: input.youtubeId,
      bpm: input.bpm,
      body: std.toBlocks(input.body),
      genres: genres.map((g) => g.id),
      author: author.id,
      publishedAt: publish ? new Date() : null,
      createdBy: admin.id,
      updatedBy: admin.id,
    };

    console.log(JSON.stringify({ ...data, body: `${data.body.length} parágrafos`, coverUrl, coverName, coverAlt }, null, 2));
    console.log(`Gêneros: ${genres.map((g) => `${g.name} (${g.id})`).join(", ")}`);
    console.log(`Autor: ${author.name} (${author.id}) | admin: ${admin.firstname} ${admin.lastname} (${admin.id})`);

    if (dryRun) {
      console.log("\n--dry-run: nada foi gravado.");
      return;
    }

    uploaded = await std.uploadCover(strapi, { coverUrl, fileName: coverName, alt: coverAlt, adminId: admin.id, tmpDir });

    const post = await strapi.entityService.create("api::post.post", {
      data: { ...data, artworkImage: uploaded.id },
    });

    console.log(`\nPost criado: id ${post.id}, slug ${post.slug}, ${publish ? "publicado" : "rascunho"}.`);
    console.log(`Capa: ${uploaded.url}`);
  } catch (err) {
    // Sem post, a capa enviada fica órfã na Media Library: remove do Cloudinary e do banco.
    if (uploaded) await strapi.plugin("upload").service("upload").remove(uploaded);
    throw err;
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
    await strapi.destroy();
  }
}

main()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error(`\nErro: ${err.message}`);
    process.exit(1);
  });
