#!/usr/bin/env node
/**
 * Escolhe as faixas de uma edição do Relembre, a série de carrossel de domingo do @omnimusics.
 * Só lê o banco, com uma conexão.
 *
 * Uso:
 *   node scripts/relembre-candidatas.js                     # faixas que podem entrar na próxima edição
 *   node scripts/relembre-candidatas.js --group Rock        # só as faixas de um grupo de gênero
 *   node scripts/relembre-candidatas.js --months 18         # tempo mínimo no acervo (padrão: 12 meses)
 *   node scripts/relembre-candidatas.js --edition 2 <slug1> <slug2> <slug3> <slug4> <slug5>
 *
 * --edition confere as regras, grava scripts/relembre/relembre-<N>.json e mostra o texto de cada post,
 * para escrever a frase do slide. Os campos "line" e "captionArtist" saem vazios.
 * O JSON é a entrada de scripts/relembre-slides.py.
 *
 * Regras de seleção:
 *   - a faixa está publicada e entrou no acervo há mais de 12 meses (posts.published_at);
 *   - a faixa não está em nenhuma edição anterior (scripts/relembre/relembre-*.json);
 *   - são 5 faixas, e nenhum gênero se repete entre elas;
 *   - as 5 faixas cobrem pelo menos 4 grupos de gênero, e nenhum grupo aparece em mais de 2 faixas.
 * Ter vídeo no site não é critério.
 */
const fs = require("fs");
const path = require("path");

const REPO_DIR = path.join(__dirname, "..");
const EDITIONS_DIR = path.join(__dirname, "relembre");
require("dotenv").config({ path: path.join(REPO_DIR, ".env") });
const { Client } = require("pg");

const TRACKS = 5;
const MIN_GROUPS = 4;
const MAX_PER_GROUP = 2;

const QUERY = `
  select p.slug, p.artist, p.track_title, p.year, p.youtube_id, p.bpm, p.published_at, p.body,
         f.url as cover,
         coalesce((select json_agg(g.name order by l.genre_order)
                   from posts_genres_links l join genres g on g.id = l.genre_id
                   where l.post_id = p.id), '[]') as genres,
         coalesce((select json_agg(distinct gg.name)
                   from posts_genres_links l
                   join genre_groups_genres_links gl on gl.genre_id = l.genre_id
                   join genre_groups gg on gg.id = gl.genre_group_id
                   where l.post_id = p.id), '[]') as groups
  from posts p
  left join files_related_morphs m
         on m.related_id = p.id and m.related_type = 'api::post.post' and m.field = 'artworkImage'
  left join files f on f.id = m.file_id
  where p.published_at is not null`;

function parseArgs(argv) {
  const opts = { months: 12, slugs: [], force: argv.includes("--force") };
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === "--months") opts.months = Number(argv[++i]);
    else if (argv[i] === "--group") opts.group = argv[++i];
    else if (argv[i] === "--edition") opts.edition = Number(argv[++i]);
    else if (!argv[i].startsWith("--")) opts.slugs.push(argv[i]);
  }
  return opts;
}

/** Faixas das edições já gravadas em scripts/relembre/, por slug. */
function usedTracks() {
  const used = new Map();
  if (!fs.existsSync(EDITIONS_DIR)) return used;
  for (const file of fs.readdirSync(EDITIONS_DIR).filter((f) => /^relembre-\d+\.json$/.test(f))) {
    const data = JSON.parse(fs.readFileSync(path.join(EDITIONS_DIR, file), "utf8"));
    for (const t of data.tracks) used.set(t.slug, data.edition);
  }
  return used;
}

function cutoff(months) {
  const d = new Date();
  d.setMonth(d.getMonth() - months);
  return d;
}

const day = (d) => new Date(d).toISOString().slice(0, 10);
const label = (p) => `${p.artist} — ${p.track_title} (${p.year})`;

/** Texto corrido do campo body (tipo blocks do Strapi): um parágrafo por linha. */
function bodyText(blocks) {
  const walk = (node) => (node.text ?? "") + (node.children || []).map(walk).join("");
  return (blocks || []).map(walk).filter(Boolean).join("\n\n");
}

function listCandidates(rows, used, opts) {
  const limit = cutoff(opts.months);
  const free = rows.filter((p) => new Date(p.published_at) < limit && !used.has(p.slug));
  const byGroup = new Map();
  for (const p of free) {
    const groups = p.groups.length ? p.groups : ["Sem grupo"];
    for (const g of groups) {
      if (opts.group && g.toLowerCase() !== opts.group.toLowerCase()) continue;
      if (!byGroup.has(g)) byGroup.set(g, []);
      byGroup.get(g).push(p);
    }
  }
  console.log(`${free.length} faixas no acervo antes de ${day(limit)}, fora das edições anteriores.`);
  console.log("Uma faixa com gêneros de vários grupos aparece em cada um deles.\n");
  for (const [g, posts] of [...byGroup].sort((a, b) => a[0].localeCompare(b[0]))) {
    console.log(`## ${g} (${posts.length})`);
    for (const p of posts.sort((a, b) => new Date(a.published_at) - new Date(b.published_at))) {
      console.log(`  ${day(p.published_at)}  ${p.slug}\n              ${label(p)}  [${p.genres.join(", ")}]`);
    }
    console.log();
  }
}

/** Confere as regras de seleção. Devolve a lista de erros. */
function checkEdition(picked, slugs, used, opts) {
  const errors = [];
  const limit = cutoff(opts.months);
  if (slugs.length !== TRACKS) errors.push(`A edição tem ${TRACKS} faixas; vieram ${slugs.length}.`);
  for (const slug of slugs) {
    const p = picked.get(slug);
    if (!p) errors.push(`${slug}: não existe post publicado com esse slug.`);
    else if (new Date(p.published_at) >= limit) errors.push(`${slug}: entrou no acervo em ${day(p.published_at)}, há menos de ${opts.months} meses.`);
    if (used.has(slug)) errors.push(`${slug}: já saiu na edição #${used.get(slug)}.`);
  }
  const posts = slugs.map((s) => picked.get(s)).filter(Boolean);
  const genreCount = new Map();
  const groupCount = new Map();
  for (const p of posts) {
    for (const g of p.genres) genreCount.set(g, (genreCount.get(g) || 0) + 1);
    for (const g of p.groups) groupCount.set(g, (groupCount.get(g) || 0) + 1);
  }
  for (const [g, n] of genreCount) if (n > 1) errors.push(`O gênero ${g} aparece em ${n} faixas.`);
  for (const [g, n] of groupCount) if (n > MAX_PER_GROUP) errors.push(`O grupo ${g} aparece em ${n} faixas; o máximo é ${MAX_PER_GROUP}.`);
  if (groupCount.size < MIN_GROUPS) errors.push(`As faixas cobrem ${groupCount.size} grupos de gênero; o mínimo é ${MIN_GROUPS}.`);
  return { errors, groupCount };
}

function writeEdition(rows, used, opts) {
  const picked = new Map(rows.map((p) => [p.slug, p]));
  const { errors, groupCount } = checkEdition(picked, opts.slugs, used, opts);
  if (errors.length) {
    console.error("A edição não segue as regras de seleção:\n- " + errors.join("\n- "));
    process.exit(1);
  }
  const target = path.join(EDITIONS_DIR, `relembre-${opts.edition}.json`);
  if (fs.existsSync(target) && !opts.force) {
    console.error(`${path.relative(REPO_DIR, target)} já existe. Use --force para gravar por cima.`);
    process.exit(1);
  }
  const posts = opts.slugs.map((s) => picked.get(s));
  const data = {
    edition: opts.edition,
    tracks: posts.map((p) => ({
      slug: p.slug,
      artist: p.artist,
      trackTitle: p.track_title,
      year: p.year,
      genres: p.genres,
      cover: p.cover,
      youtubeId: p.youtube_id,
      bpm: p.bpm,
      line: "",
      captionArtist: "",
    })),
  };
  fs.mkdirSync(EDITIONS_DIR, { recursive: true });
  fs.writeFileSync(target, JSON.stringify(data, null, 2) + "\n");
  console.log(`Gravado: ${path.relative(REPO_DIR, target)}`);
  console.log(`Grupos: ${[...groupCount].map(([g, n]) => `${g} ${n}`).join(", ")}\n`);
  for (const p of posts) {
    console.log(`## ${label(p)}  [${p.genres.join(", ")}]  no acervo desde ${day(p.published_at)}`);
    if (!p.cover) console.log("AVISO: o post não tem capa.");
    console.log(bodyText(p.body) + "\n");
  }
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  const used = usedTracks();
  // Ao refazer uma edição (--force), as faixas dela mesma não contam como usadas.
  for (const [slug, edition] of used) if (edition === opts.edition) used.delete(slug);
  const db = new Client({
    host: process.env.DATABASE_HOST,
    port: Number(process.env.DATABASE_PORT || 5432),
    database: process.env.DATABASE_NAME,
    user: process.env.DATABASE_USERNAME,
    password: process.env.DATABASE_PASSWORD,
  });
  await db.connect();
  let rows;
  try {
    ({ rows } = await db.query(QUERY));
  } finally {
    await db.end();
  }
  if (opts.edition) writeEdition(rows, used, opts);
  else listCandidates(rows, used, opts);
}

main().catch((err) => {
  console.error(err.message);
  process.exit(1);
});
