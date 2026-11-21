#!/usr/bin/env node
/**
 * Audita posts contra o padrão do Omni (ver scripts/lib/post-standard.js). Só lê o banco.
 *
 * Uso:
 *   node scripts/review-posts.js                       # todos os rascunhos
 *   node scripts/review-posts.js 335 mo-fire-rides     # posts por id ou slug
 *   node scripts/review-posts.js --author "Gustavo Jansen" --since 2026-10-01
 *   node scripts/review-posts.js 335 --online          # confere álbum/ano no iTunes e o vídeo no YouTube
 *   node scripts/review-posts.js 335 --export          # grava scripts/posts/<slug>.json para corrigir
 *   node scripts/review-posts.js --genres              # lista os gêneros cadastrados
 *
 * O JSON exportado é a entrada de scripts/update-post.js.
 * Níveis: ERRO quebra o padrão e deve ser corrigido antes de publicar. AVISO pede conferência.
 * TEXTO aponta desvio no texto de outro colaborador. Não conta como erro. O revisor corrige
 * com update-post.js --edit-text, só no que o padrão pede, ou repassa ao autor.
 * O revisor é o admin 1, ou o nome passado em --as "Nome".
 */
const fs = require("fs");
const path = require("path");
const std = require("./lib/post-standard");

require("dotenv").config({ path: path.join(std.REPO_DIR, ".env") });
const { Client } = require("pg");

const POST_QUERY = `
  select p.id, p.artist, p.track_title, p.album_name, p.year, p.slug, p.youtube_id, p.bpm, p.body,
         p.published_at, p.created_at, p.updated_at,
         a.name as author,
         f.id as file_id, f.name as file_name, f.alternative_text as file_alt, f.url as file_url,
         f.width as file_width, f.height as file_height, f.formats as file_formats,
         coalesce((select json_agg(g.name order by l.genre_order)
                   from posts_genres_links l join genres g on g.id = l.genre_id
                   where l.post_id = p.id), '[]') as genres
  from posts p
  left join posts_author_links al on al.post_id = p.id
  left join authors a on a.id = al.author_id
  left join files_related_morphs m
         on m.related_id = p.id and m.related_type = 'api::post.post' and m.field = 'artworkImage'
  left join files f on f.id = m.file_id`;

function parseArgs(argv) {
  const opts = { refs: [], online: argv.includes("--online"), exportJson: argv.includes("--export") };
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === "--author") opts.author = argv[++i];
    else if (argv[i] === "--as") opts.reviewer = argv[++i];
    else if (argv[i] === "--since") opts.since = argv[++i];
    else if (!argv[i].startsWith("--")) opts.refs.push(argv[i]);
  }
  return opts;
}

async function fetchPosts(db, { refs, author, since }) {
  const where = [];
  const params = [];
  if (refs.length) {
    params.push(refs.filter((r) => /^\d+$/.test(r)).map(Number), refs);
    where.push(`(p.id = any($${params.length - 1}) or p.slug = any($${params.length}))`);
  }
  if (author) {
    params.push(author);
    where.push(`a.name ilike $${params.length}`);
  }
  if (since) {
    params.push(since);
    where.push(`p.created_at >= $${params.length}`);
  }
  // Sem filtro: revisa os rascunhos, que são os posts ainda não conferidos.
  if (!where.length) where.push("p.published_at is null");
  const { rows } = await db.query(`${POST_QUERY} where ${where.join(" and ")} order by p.id`, params);
  return rows;
}

const contains = (text, name) => name && text.toLowerCase().includes(name.toLowerCase());

function checkPost(post, reviewer) {
  const issues = [];
  const erro = (msg) => issues.push({ level: "ERRO", msg });
  const aviso = (msg) => issues.push({ level: "AVISO", msg });
  const input = { artist: post.artist || "", trackTitle: post.track_title || "", albumName: post.album_name || "" };

  const required = {
    artista: post.artist,
    música: post.track_title,
    álbum: post.album_name,
    ano: post.year,
    youtubeId: post.youtube_id,
    autor: post.author,
  };
  for (const [field, value] of Object.entries(required)) {
    if (value === null || value === undefined || value === "") erro(`Campo vazio: ${field}.`);
  }
  if (!post.genres.length) erro("Post sem gênero.");
  else if (post.genres.length !== 3) aviso(`Post com ${post.genres.length} gênero(s). O padrão é 3.`);
  if (post.bpm === null) aviso("BPM vazio.");

  if (post.artist && post.track_title && post.slug !== std.postSlug(input)) {
    aviso(`Slug "${post.slug}" fora do padrão "${std.postSlug(input)}". Só troque em rascunho: post publicado perde a URL.`);
  }

  // Capa
  if (!post.file_id) {
    erro("Post sem capa.");
  } else {
    if (post.file_width < std.COVER_SIZE || post.file_width !== post.file_height) {
      erro(`Capa com ${post.file_width}x${post.file_height}. O padrão é ${std.COVER_SIZE}x${std.COVER_SIZE}.`);
    }
    if (!post.file_alt) erro("Capa sem texto alternativo.");
    else if (post.album_name && post.file_alt !== std.coverAltOf(input)) {
      aviso(`Texto alternativo "${post.file_alt}" fora do padrão "${std.coverAltOf(input)}".`);
    }
    if (post.album_name && post.file_name !== std.coverNameOf(input)) {
      aviso(`Arquivo da capa "${post.file_name}" fora do padrão "${std.coverNameOf(input)}".`);
    }
  }

  // Texto. Em post de outro colaborador, os achados saem como TEXTO e não contam como erro.
  // O revisor decide se corrige (update-post.js --edit-text) ou repassa ao autor.
  const ownText = post.author === reviewer;
  const textoErro = ownText ? erro : (msg) => issues.push({ level: "TEXTO", msg });
  const textoAviso = ownText ? aviso : (msg) => issues.push({ level: "TEXTO", msg });
  const blocks = post.body || [];
  const paragraphs = std.fromBlocks(blocks);
  const filled = paragraphs.filter((p) => p.trim());
  if (blocks.some((b) => b.type !== "paragraph")) textoAviso("Texto com bloco que não é parágrafo (título, lista ou citação).");
  if (filled.length !== paragraphs.length) textoAviso(`Texto com ${paragraphs.length - filled.length} parágrafo(s) vazio(s).`);
  if (filled.length !== 2) {
    textoErro(`Texto com ${filled.length} parágrafo(s). O padrão é 2: o 1º sobre o artista, o 2º sobre a música.`);
  }
  if (filled.length >= 2) {
    const [first, second] = filled;
    if (!contains(second, post.track_title)) textoErro(`O 2º parágrafo não cita a música "${post.track_title}".`);
    if (contains(first, post.track_title)) textoAviso(`O 1º parágrafo cita a música "${post.track_title}". O padrão deixa a música para o 2º.`);
    if (!contains(first, std.mainArtistOf(input.artist))) textoAviso(`O 1º parágrafo não cita o artista "${std.mainArtistOf(input.artist)}".`);
  }

  // Nomes fora do itálico: procura o nome nos trechos de texto sem itálico.
  const plainText = blocks
    .flatMap((b) => b.children || [])
    .filter((c) => !c.italic)
    .map((c) => c.text || "")
    .join(" ");
  for (const name of [std.mainArtistOf(input.artist), post.track_title, post.album_name]) {
    if (name && contains(plainText, name)) textoAviso(`"${name}" aparece no texto sem itálico.`);
  }

  return issues;
}

async function checkOnline(post) {
  const issues = [];
  const aviso = (msg) => issues.push({ level: "AVISO", msg });

  if (post.artist && post.track_title && post.album_name) {
    const releases = await std.findReleasesOnItunes(post.artist, post.track_title, post.album_name);
    const [album] = releases;
    if (!album) {
      aviso(`Música não encontrada no iTunes. Confira os nomes e busque a capa no Apple Music.`);
    } else if (std.normalizeAlbum(album.albumName) !== std.normalizeAlbum(post.album_name)) {
      const list = releases.map((r) => `"${r.albumName}" (${r.year})`).join(", ");
      aviso(`Álbum "${post.album_name}" não confere com o iTunes. A música está em: ${list}.`);
    } else {
      if (album.albumName !== post.album_name) {
        issues.push({ level: "INFO", msg: `No iTunes o álbum se chama "${album.albumName}" (só muda a grafia).` });
      }
      if (album.year !== post.year) aviso(`No iTunes o álbum é de ${album.year}, e o post diz ${post.year}.`);
      issues.push({ level: "INFO", msg: `Capa 1200 do iTunes: ${album.coverUrl}` });
    }
  }

  if (post.youtube_id) {
    const url = `https://www.youtube.com/oembed?format=json&url=https://www.youtube.com/watch?v=${post.youtube_id}`;
    const res = await fetch(url);
    if (!res.ok) aviso(`Vídeo ${post.youtube_id} indisponível no YouTube (HTTP ${res.status}).`);
    else {
      const video = await res.json();
      const info = `Vídeo: "${video.title}" (${video.author_name}).`;
      if (!contains(video.title, post.track_title)) aviso(`${info} O título não cita a música.`);
      else issues.push({ level: "INFO", msg: info });
    }
  }
  return issues;
}

function exportPost(post, reviewer) {
  const file = path.join(std.REPO_DIR, "scripts", "posts", `${post.slug}.json`);
  const data = {
    id: post.id,
    artist: post.artist,
    trackTitle: post.track_title,
    albumName: post.album_name,
    year: post.year,
    youtubeId: post.youtube_id,
    bpm: post.bpm,
    genres: post.genres,
    author: post.author,
    // O texto vai sempre. Em post de outro autor, update-post.js só grava a mudança com --edit-text.
    body: std.fromBlocks(post.body),
    // Campos com "_" são só informativos: update-post.js ignora.
    _current: {
      slug: post.slug,
      published: Boolean(post.published_at),
      coverUrl: post.file_url,
      coverSize: post.file_id ? `${post.file_width}x${post.file_height}` : null,
    },
  };
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, `${JSON.stringify(data, null, 2)}\n`);
  return path.relative(std.REPO_DIR, file);
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  const db = new Client({
    host: process.env.DATABASE_HOST,
    port: Number(process.env.DATABASE_PORT || 5432),
    database: process.env.DATABASE_NAME,
    user: process.env.DATABASE_USERNAME,
    password: process.env.DATABASE_PASSWORD,
  });
  await db.connect();

  // --genres: lista os gêneros cadastrados (nomes aceitos por new-post.js e update-post.js).
  if (process.argv.includes("--genres")) {
    try {
      const { rows } = await db.query("select name from genres order by name");
      console.log(rows.map((r) => r.name).join("\n"));
    } finally {
      await db.end();
    }
    return;
  }

  let posts;
  let reviewer = opts.reviewer;
  try {
    posts = await fetchPosts(db, opts);
    // Sem --as, o revisor é o admin 1 (dono do blog).
    if (!reviewer) {
      const { rows } = await db.query("select firstname || ' ' || lastname as name from admin_users where id = 1");
      reviewer = rows[0].name;
    }
  } finally {
    await db.end();
  }
  if (!posts.length) {
    console.log("Nenhum post encontrado com esse filtro.");
    return;
  }

  let errors = 0;
  for (const post of posts) {
    const issues = checkPost(post, reviewer);
    if (opts.online) issues.push(...(await checkOnline(post)));
    errors += issues.filter((i) => i.level === "ERRO").length;

    const status = post.published_at ? "publicado" : "rascunho";
    console.log(`\n#${post.id} ${post.artist} - ${post.track_title} (${post.author || "sem autor"}, ${status})`);
    console.log(`   slug: ${post.slug}`);
    if (!issues.length) console.log("   OK: segue o padrão.");
    for (const issue of issues) console.log(`   ${issue.level.padEnd(5)} ${issue.msg}`);
    if (opts.exportJson) console.log(`   Exportado: ${exportPost(post, reviewer)}`);
  }

  console.log(`\n${posts.length} post(s) revisado(s), ${errors} erro(s).`);
  process.exitCode = errors ? 2 : 0;
}

main().catch((err) => {
  console.error(`\nErro: ${err.message}`);
  process.exit(1);
});
