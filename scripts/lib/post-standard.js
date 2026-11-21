/**
 * Padrão de post do Omni, compartilhado por new-post.js, update-post.js e review-posts.js.
 *
 * O padrão vem dos posts feitos pelo admin:
 *   - slug: artista + música, sem acento;
 *   - capa: 1200x1200 (Apple Music), nome "<artista>-<álbum>-album-cover.webp",
 *     texto alternativo "<Artista> <Álbum> Album Cover", com a grafia do post;
 *   - body: 2 parágrafos. O 1º fala do artista, o 2º fala da música.
 *     Nomes de artista, música, álbum e pessoas ficam em itálico.
 */
const fs = require("fs");
const path = require("path");

const REPO_DIR = path.resolve(__dirname, "..", "..");
const COVER_SIZE = 1200;
const COVER_FORMATS = ["thumbnail", "small", "medium", "large"];

// Letras que o NFD não decompõe (ex.: "MØ" viraria "m").
const TRANSLITERATION = { ø: "o", æ: "ae", å: "a", œ: "oe", ß: "ss", ł: "l", đ: "d", þ: "th" };

const slugify = (value) =>
  value
    .toLowerCase()
    .replace(/[øæåœßłđþ]/g, (c) => TRANSLITERATION[c])
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");

const mainArtistOf = (artist) => artist.split(",")[0].trim();

const postSlug = ({ artist, trackTitle }) => slugify(`${artist} ${trackTitle}`);

const coverNameOf = ({ artist, albumName }) => `${slugify(`${mainArtistOf(artist)} ${albumName}`)}-album-cover.webp`;

// Nomes como estão no post: a grafia do artista faz parte do nome (horsegiirL, MØ).
const coverAltOf = ({ artist, albumName }) => `${mainArtistOf(artist)} ${albumName} Album Cover`;

// "Texto com *Nome*" -> blocos do Strapi, com itálico no trecho entre asteriscos.
const toBlocks = (paragraphs) =>
  paragraphs.map((paragraph) => ({
    type: "paragraph",
    children: paragraph
      .split(/(\*[^*]+\*)/)
      .filter(Boolean)
      .map((part) =>
        part.startsWith("*") && part.endsWith("*")
          ? { text: part.slice(1, -1), type: "text", italic: true }
          : { text: part, type: "text" }
      ),
  }));

// Inverso de toBlocks: blocos do Strapi -> "Texto com *Nome*".
const fromBlocks = (blocks) =>
  (blocks || []).map((block) =>
    (block.children || []).map((c) => (c.italic && c.text.trim() ? `*${c.text}*` : c.text || "")).join("")
  );

// Formatação que fromBlocks/toBlocks não guardam: bloco que não é parágrafo, link, negrito etc.
// Devolve a lista do que se perderia ao regravar o texto a partir do JSON.
const lossyFormatting = (blocks) => {
  const found = new Set();
  for (const block of blocks || []) {
    if (block.type !== "paragraph") found.add(`bloco "${block.type}"`);
    for (const child of block.children || []) {
      if (child.type !== "text") found.add(`"${child.type}"`);
      for (const key of Object.keys(child)) {
        if (!["type", "text", "italic"].includes(key) && child[key]) found.add(key);
      }
    }
  }
  return [...found];
};

// Troca o sufixo de tamanho do mzstatic (ex.: 632x632bb.webp) por 1200x1200bb.webp.
const toCoverUrl = (url) =>
  url.replace(/\/[^/]*\d+x\d+[a-z]*\.(webp|jpe?g|png)$/i, `/${COVER_SIZE}x${COVER_SIZE}bb.webp`);

// "Rina - EP", "RINA EP" e "No Mythologies to Follow (Deluxe)" viram o mesmo nome base.
const normalizeAlbum = (name) =>
  slugify(
    name
      .replace(/\s*[([](feat|with|deluxe|remaster|\d+(th|st|nd|rd) anniversary)[^)\]]*[)\]]/gi, "")
      .replace(/\s+(-\s+)?(Single|EP)$/i, "")
  );

// "Fire Rides (Night Version)" e "Together (feat. ...)" viram o nome base da música.
const normalizeTrack = (name) => slugify(name.replace(/\s*[([][^)\]]*[)\]]/g, ""));

/**
 * Busca na iTunes Search API os lançamentos que trazem a música.
 * A busca por música é mais confiável que a busca por álbum, que muitas vezes volta vazia.
 * Devolve [{ albumName, year, coverUrl }]. O álbum que bate com `albumName` vem primeiro.
 */
async function findReleasesOnItunes(artist, trackTitle, albumName = "") {
  const term = encodeURIComponent(`${mainArtistOf(artist)} ${trackTitle}`);
  const res = await fetch(`https://itunes.apple.com/search?term=${term}&entity=song&limit=25`);
  const { results } = await res.json();
  const releases = results
    .filter(
      (r) =>
        slugify(r.artistName).includes(slugify(mainArtistOf(artist))) &&
        normalizeTrack(r.trackName) === normalizeTrack(trackTitle)
    )
    .map((r) => ({
      albumName: r.collectionName,
      year: Number(r.releaseDate.slice(0, 4)),
      coverUrl: toCoverUrl(r.artworkUrl100),
    }));
  const unique = [...new Map(releases.map((r) => [r.albumName, r])).values()];
  const target = normalizeAlbum(albumName);
  return unique.sort((a, b) => (normalizeAlbum(b.albumName) === target) - (normalizeAlbum(a.albumName) === target));
}

async function download(url, filePath) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Falha ao baixar a capa (${res.status}): ${url}`);
  fs.writeFileSync(filePath, Buffer.from(await res.arrayBuffer()));
  return fs.statSync(filePath).size;
}

// Carrega o Strapi do repo (sem servidor HTTP) com pool pequeno.
// O pooler do Supabase aceita 15 conexões (CLAUDE.md, gotchas 2 a 4).
async function loadStrapi() {
  process.env.DATABASE_POOL_MIN = process.env.DATABASE_POOL_MIN || "0";
  process.env.DATABASE_POOL_MAX = process.env.DATABASE_POOL_MAX || "2";
  const createStrapi = require("@strapi/strapi");
  const appContext = await createStrapi.compile({ appDir: REPO_DIR });
  return createStrapi(appContext).load();
}

// Admin com o mesmo nome do autor. Sem correspondência, usa o admin 1.
async function adminByName(strapi, name) {
  const admins = await strapi.db.query("admin::user").findMany({ select: ["id", "firstname", "lastname"] });
  return (
    admins.find((u) => `${u.firstname} ${u.lastname}`.toLowerCase() === (name || "").toLowerCase()) ||
    admins.find((u) => u.id === 1)
  );
}

async function genreIds(strapi, names) {
  return Promise.all(
    names.map(async (name) => {
      const genre = await strapi.db.query("api::genre.genre").findOne({ where: { name: { $eqi: name } } });
      if (!genre) throw new Error(`Gênero "${name}" não cadastrado no Strapi.`);
      return genre;
    })
  );
}

async function authorByName(strapi, name) {
  const author = await strapi.db.query("api::author.author").findOne({ where: { name: { $eqi: name } } });
  if (!author) throw new Error(`Autor "${name}" não cadastrado no Strapi.`);
  return author;
}

// Baixa a capa e envia pelo provider Cloudinary, com os formatos do Strapi.
async function uploadCover(strapi, { coverUrl, fileName, alt, adminId, tmpDir }) {
  const coverPath = path.join(tmpDir, fileName);
  const size = await download(coverUrl, coverPath);
  const [file] = await strapi
    .plugin("upload")
    .service("upload")
    .upload(
      {
        data: { fileInfo: { name: fileName, alternativeText: alt, caption: "" } },
        files: { path: coverPath, name: fileName, type: "image/webp", size },
      },
      { user: { id: adminId } }
    );
  return file;
}

module.exports = {
  REPO_DIR,
  COVER_SIZE,
  COVER_FORMATS,
  slugify,
  mainArtistOf,
  postSlug,
  coverNameOf,
  coverAltOf,
  toBlocks,
  fromBlocks,
  lossyFormatting,
  toCoverUrl,
  normalizeAlbum,
  normalizeTrack,
  findReleasesOnItunes,
  download,
  loadStrapi,
  adminByName,
  genreIds,
  authorByName,
  uploadCover,
};
