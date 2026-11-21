#!/usr/bin/env node
/**
 * Padroniza um post que já existe no banco de PRODUÇÃO.
 *
 * Entrada: o JSON exportado por `node scripts/review-posts.js <id> --export`, já corrigido.
 * Só os campos presentes no JSON são comparados. Campos com "_" são ignorados.
 *
 * Uso:
 *   node scripts/update-post.js scripts/posts/<slug>.json --dry-run   # mostra o diff e não grava
 *   node scripts/update-post.js scripts/posts/<slug>.json             # grava
 *   node scripts/update-post.js scripts/posts/<slug>.json --publish   # grava e publica
 *   node scripts/update-post.js scripts/posts/<slug>.json --as "Nome do Admin"
 *   node scripts/update-post.js scripts/posts/<slug>.json --edit-text --dry-run   # corrige o texto de outro autor
 *
 * Regras:
 *   - O texto (body) de outro colaborador só muda com --edit-text. Sem a flag, o script
 *     recusa o JSON que muda o body de um post cujo autor não é o revisor (admin 1 ou --as).
 *   - O script recusa mudar o body que tem formatação além de parágrafo e itálico
 *     (ex.: link, negrito), porque o JSON guarda só texto com *itálico*.
 *   - O autor do post não muda. O updatedBy passa a ser o revisor.
 *   - O slug só muda se o JSON trouxer "slug". Post publicado perde a URL antiga.
 *   - cover: URL do Apple Music. O script envia a capa em 1200x1200 e apaga a
 *     capa antiga se nenhum outro registro usar o arquivo.
 *   - Nome e texto alternativo da capa sempre seguem o padrão do post.
 *
 * Cuidados (ver CLAUDE.md, gotchas 2 a 4): pool de no máximo 2 conexões; não rode durante deploy.
 */
const fs = require("fs");
const os = require("os");
const path = require("path");
const std = require("./lib/post-standard");

const SCALAR_FIELDS = ["artist", "trackTitle", "albumName", "year", "youtubeId", "bpm", "slug"];

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

async function main() {
  const args = process.argv.slice(2);
  const file = args.find((arg, i) => !arg.startsWith("--") && args[i - 1] !== "--as");
  const asIndex = args.indexOf("--as");
  const reviewerName = asIndex >= 0 ? args[asIndex + 1] : null;
  const publish = args.includes("--publish");
  const dryRun = args.includes("--dry-run");
  const editText = args.includes("--edit-text");
  if (!file) {
    throw new Error('Uso: node scripts/update-post.js <post.json> [--dry-run] [--publish] [--edit-text] [--as "Nome"]');
  }

  const input = JSON.parse(fs.readFileSync(path.resolve(file), "utf8"));
  if (!input.id) throw new Error('O JSON precisa do campo "id" do post.');

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "omni-post-"));
  const strapi = await std.loadStrapi();
  const upload = strapi.plugin("upload").service("upload");
  let uploaded;

  try {
    const post = await strapi.entityService.findOne("api::post.post", input.id, {
      populate: { artworkImage: true, genres: true, author: true },
    });
    if (!post) throw new Error(`Post ${input.id} não encontrado.`);

    const reviewer = await std.adminByName(strapi, reviewerName);
    const reviewerFullName = `${reviewer.firstname} ${reviewer.lastname}`;
    const authorName = post.author?.name;
    if (input.author && input.author !== authorName) {
      throw new Error(`O JSON troca o autor de "${authorName}" para "${input.author}". O autor do post não muda.`);
    }

    const data = {};
    const changes = [];
    for (const field of SCALAR_FIELDS) {
      if (field in input && !same(input[field], post[field])) {
        data[field] = input[field];
        changes.push(`${field}: ${JSON.stringify(post[field])} -> ${JSON.stringify(input[field])}`);
      }
    }

    if (input.genres) {
      const current = (post.genres || []).map((g) => g.name);
      if (!same(input.genres, current)) {
        data.genres = (await std.genreIds(strapi, input.genres)).map((g) => g.id);
        changes.push(`genres: ${current.join(", ")} -> ${input.genres.join(", ")}`);
      }
    }

    if (input.body) {
      const body = std.toBlocks(input.body);
      const currentText = std.fromBlocks(post.body);
      if (!same(input.body, currentText)) {
        if (authorName !== reviewerFullName && !editText) {
          throw new Error(
            `O JSON altera o texto de ${authorName}. Para corrigir o texto de outro colaborador, use --edit-text.`
          );
        }
        const lossy = std.lossyFormatting(post.body);
        if (lossy.length) {
          throw new Error(`O texto atual tem formatação que a conversão perderia: ${lossy.join(", ")}. Corrija no admin.`);
        }
        data.body = body;
        changes.push(`body: ${currentText.length} -> ${input.body.length} parágrafo(s), texto alterado`);
        const total = Math.max(currentText.length, input.body.length);
        for (let i = 0; i < total; i++) {
          if (currentText[i] === input.body[i]) continue;
          changes.push(`  § ${i + 1} antes:  ${currentText[i] ?? "(vazio)"}`);
          changes.push(`  § ${i + 1} depois: ${input.body[i] ?? "(vazio)"}`);
        }
      }
    }

    // Capa: nome e texto alternativo seguem o post já com as mudanças acima.
    const merged = { artist: data.artist ?? post.artist, albumName: data.albumName ?? post.albumName };
    const coverName = std.coverNameOf(merged);
    const coverAlt = std.coverAltOf(merged);
    const oldCover = post.artworkImage;
    const coverUrl = input.cover && std.toCoverUrl(input.cover);

    if (coverUrl) {
      changes.push(`capa: ${oldCover ? `${oldCover.width}x${oldCover.height}` : "sem capa"} -> nova capa de ${coverUrl}`);
    } else if (oldCover) {
      if (oldCover.name !== coverName) changes.push(`capa (nome): "${oldCover.name}" -> "${coverName}"`);
      if (oldCover.alternativeText !== coverAlt) {
        changes.push(`capa (texto alternativo): ${JSON.stringify(oldCover.alternativeText)} -> "${coverAlt}"`);
      }
    }
    if (publish && !post.publishedAt) changes.push("publicação: rascunho -> publicado");

    console.log(`#${post.id} ${post.artist} - ${post.trackTitle} (${authorName}, revisor: ${reviewerFullName})`);
    if (!changes.length) {
      console.log("Nada a mudar: o post já está igual ao JSON.");
      return;
    }
    for (const change of changes) console.log(`  ${change}`);

    if (dryRun) {
      console.log("\n--dry-run: nada foi gravado.");
      return;
    }

    if (coverUrl) {
      uploaded = await std.uploadCover(strapi, { coverUrl, fileName: coverName, alt: coverAlt, adminId: reviewer.id, tmpDir });
      data.artworkImage = uploaded.id;
    } else if (oldCover && (oldCover.name !== coverName || oldCover.alternativeText !== coverAlt)) {
      // update() grava só estes campos. updateFileInfo() zeraria o folderPath das capas do Cloudinary.
      await upload.update(oldCover.id, { name: coverName, alternativeText: coverAlt }, { user: { id: reviewer.id } });
    }

    if (publish && !post.publishedAt) data.publishedAt = new Date();
    await strapi.entityService.update("api::post.post", post.id, { data: { ...data, updatedBy: reviewer.id } });

    // Capa antiga: apaga do Cloudinary e do banco se nenhum outro registro usa o arquivo.
    if (uploaded && oldCover) {
      const uses = await strapi.db.connection("files_related_morphs").where({ file_id: oldCover.id }).count({ n: "*" });
      if (Number(uses[0].n) === 0) {
        await upload.remove(oldCover);
        console.log(`\nCapa antiga apagada: ${oldCover.url}`);
      } else {
        console.log(`\nCapa antiga mantida: outro registro usa o arquivo ${oldCover.id}.`);
      }
    }

    console.log(`\nPost ${post.id} atualizado.`);
    if (uploaded) console.log(`Capa: ${uploaded.url}`);
  } catch (err) {
    // A capa nova não chegou a ser ligada ao post: remove para não ficar órfã.
    if (uploaded) {
      const linked = await strapi.db.connection("files_related_morphs").where({ file_id: uploaded.id }).first();
      if (!linked) await upload.remove(uploaded);
    }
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
