#!/usr/bin/env python3
"""
Gera os slides e a legenda de uma edição do Relembre, a série de carrossel de domingo do @omnimusics.

Cada slide é uma imagem parada de 1080x1350 (4:5, o formato do carrossel do Instagram):
o vórtice do site ao fundo e o cartão do player do site por cima.
- Um slide por faixa: capa, faixa, artista, ano, gêneros e uma frase curta.
- Um slide final: a pergunta, a lista numerada das faixas com o gênero de cada uma,
  o convite para comentar e o convite para ouvir no site.
A capa animada da edição não sai daqui: ela é o artefato Motion "Relembre – capa animada do carrossel".
A capa parada (para o TikTok) sai de scripts/relembre-capa.py.

O vórtice, o vidro do cartão, o logo e a fonte vêm de scripts/story-video.py, que segue
o omni-next (GilmoreVortex, BackgroundPlayerCard e liquidGlass).

Uso:
  python3 scripts/relembre-slides.py scripts/relembre/relembre-<N>.json [--out PASTA]

O JSON sai de scripts/relembre-candidatas.js --edition e tem a forma:
  {"edition": 1, "tracks": [{"slug", "artist", "trackTitle", "year", "genres": [...],
    "cover", "youtubeId", "bpm", "line", "captionArtist"}, ...]}
- "line" é a frase curta do slide, com até 3 linhas no cartão. Se passar disso, o script para com erro.
- "captionArtist" é o crédito da legenda com os @ conferidos (ex.: "@nas, @mslaurynhill").
  Vazio: a legenda usa o nome do artista, sem @.
- "question" (opcional, no nível da edição) troca a pergunta do slide final e da legenda.
A ordem de "tracks" é a ordem dos slides.

Saída em <PASTA> (padrão: ~/Downloads/omni/relembre/relembre-<N>):
  relembre-<N>-<i>-<slug>.png, relembre-<N>-<total+1>-pergunta.png e relembre-<N>-legenda.txt.
Dependências: Pillow e numpy.
"""
import argparse
import importlib.util
import json
import re
import tempfile
import unicodedata
from pathlib import Path

from PIL import Image, ImageChops, ImageDraw, ImageEnhance, ImageFilter

spec = importlib.util.spec_from_file_location("story", Path(__file__).with_name("story-video.py"))
sv = importlib.util.module_from_spec(spec)
spec.loader.exec_module(sv)

W, H = 1080, 1350
K = 2.0  # escala do cartão do site (px de CSS) para o slide
S = sv.S
U = K * S  # 1 px de CSS em px de desenho (o cartão é desenhado em S vezes e reduzido)
# O Vortex e as Fonts do story-video leem W, H e K do módulo.
sv.W, sv.H, sv.K = W, H, K

CARD_W = 340
PAD = 16
GAP = 14
INNER = CARD_W - 2 * PAD
LOGO_H = 22
COVER_R = 12
CARD_R = 24
TITLE_SIZE, TITLE_LINE, TITLE_LINES = 19, 1.25, 2
ARTIST_SIZE = 14
META_SIZE, META_TRACK = 9.5, 0.1  # rótulo em caixa alta com tracking-wider, como os chips de gênero
LINE_SIZE, LINE_WEIGHT, LINE_LH, LINE_LINES = 16, 400, 1.35, 3
TOP_SIZE = 10  # "RELEMBRE #1" e "1/5", acima do cartão

# Slide final.
QUESTION = "Qual dessas passou batida por você?"
QUESTION_SIZE, QUESTION_LH, QUESTION_LINES = 26, 1.12, 3
ROW_NUM_W, ROW_NUM_SIZE = 22, 20
THUMB, THUMB_R, THUMB_GAP, ROW_GAP = 52, 6, 12, 10
ROW_TITLE_SIZE, ROW_ARTIST_SIZE = 13.5, 11.5
# Cada linha da lista mostra o gênero da faixa acima do título: o primeiro gênero, o mesmo da hashtag da legenda.
ROW_GENRE_SIZE = META_SIZE
REPLY = "Compartilhe conosco aqui nos comentários."
REPLY_SIZE, REPLY_LH = 14, 1.35
CTA = "OUÇA NO SITE - LINK NA BIO"
CTA_SIZE = 10.5

WHITE = (255, 255, 255, 255)
WHITE_85 = (255, 255, 255, 217)
WHITE_70 = (255, 255, 255, 179)
WHITE_50 = (255, 255, 255, 128)
DIVIDER = (255, 255, 255, 26)
# Vidro mais escuro que o do player do site (0.35), igual ao painel da capa animada: o texto fica legível sobre qualquer cor do vórtice.
GLASS_FILL = (6, 6, 10, 150)


def tracked(draw, xy, text, font, fill, tracking, anchor="ls"):
    """Texto com espaço extra entre letras (tracking em em). Devolve a largura."""
    x, y = xy
    extra = tracking * font.size
    for ch in text:
        draw.text((x, y), ch, font=font, fill=fill, anchor=anchor)
        x += font.getlength(ch) + extra
    return x - xy[0] - extra


def tracked_width(text, font, tracking):
    return sum(font.getlength(ch) for ch in text) + tracking * font.size * (len(text) - 1)


def wrap_whole(text, font, max_lines, label):
    """Quebra o texto em linhas. Texto que não cabe para o script: nunca sai cortado com reticências."""
    lines = sv.wrap(text, font, INNER * U, max_lines)
    if " ".join(lines) != " ".join(text.split()):
        raise SystemExit(f'{label} passa de {max_lines} linhas: "{text}". Encurte o texto.')
    return lines


def wrap_balanced(text, font, max_lines, label):
    """Como wrap_whole, mas estreita a largura enquanto o número de linhas não muda: a última linha não fica com uma palavra só."""
    best = wrap_whole(text, font, max_lines, label)
    width = INNER * U
    while len(best) > 1:
        width -= 2 * U
        trial = sv.wrap(text, font, width, max_lines)
        if len(trial) != len(best) or " ".join(trial) != " ".join(text.split()):
            break
        best = trial
    return best


def text_lines(draw, lines, font, top, line_h, fill, x=PAD * U):
    for i, text in enumerate(lines):
        draw.text((x, top + i * line_h + sv.line_box(font, line_h)), text, font=font, fill=fill, anchor="ls")


def glass_card(height):
    """O cartão de vidro vazio, em px de desenho, com a altura em px de CSS. Devolve camada, máscara e draw."""
    size = (round(CARD_W * U), round(height * U))
    mask = sv.rounded_mask(size, round(CARD_R * U))
    layer = Image.new("RGBA", size, (0, 0, 0, 0))
    layer.paste(Image.new("RGBA", size, GLASS_FILL), (0, 0), mask)
    edge = round(U)
    for color, dy in ((sv.GLASS_TOP_HIGHLIGHT, edge), (sv.GLASS_BOTTOM_SHADE, -edge)):
        band = ImageChops.subtract(mask, ImageChops.offset(mask, 0, dy))
        layer.alpha_composite(Image.composite(Image.new("RGBA", size, color), Image.new("RGBA", size, (0, 0, 0, 0)), band))
    draw = ImageDraw.Draw(layer)
    draw.rounded_rectangle((0, 0, size[0] - 1, size[1] - 1), radius=round(CARD_R * U), outline=sv.GLASS_BORDER, width=edge)

    logo = Image.open(sv.cached_download(sv.OMNI_LOGO_URL, "omni-logo-white.webp")).convert("RGBA")
    logo_h = round(LOGO_H * U)
    logo = logo.resize((round(logo.width * logo_h / logo.height), logo_h), Image.LANCZOS)
    layer.alpha_composite(logo, ((size[0] - logo.width) // 2, round(PAD * U)))
    return layer, mask, draw


def divider(draw, y):
    draw.line((PAD * U, y * U, (CARD_W - PAD) * U, y * U), fill=DIVIDER, width=round(U))


def compose(seed, layer, mask, fonts, left, right=""):
    """Põe o cartão sobre o vórtice, com desfoque atrás (backdrop-filter do liquidGlass), sombra e os rótulos de cima."""
    top_font = fonts.get(TOP_SIZE, 600)
    top_lh = TOP_SIZE * 1.4 * U
    top_gap = 18 * U
    card_w, card_h = layer.width // S, layer.height // S
    block_h = card_h + (top_lh + top_gap) / S
    x0 = (W - card_w) // 2
    y_top = round((H - block_h) / 2)
    y0 = round(y_top + (top_lh + top_gap) / S)

    labels = Image.new("RGBA", (W * S, round(top_lh)), (0, 0, 0, 0))
    ld = ImageDraw.Draw(labels)
    base = sv.line_box(top_font, top_lh)
    tracked(ld, (x0 * S, base), left, top_font, WHITE_70, META_TRACK)
    if right:
        tracked(ld, ((x0 + card_w) * S - tracked_width(right, top_font, META_TRACK), base), right, top_font, WHITE_50, META_TRACK)
    labels = labels.resize((W, round(top_lh / S)), Image.LANCZOS)

    card_1x = layer.resize((card_w, card_h), Image.LANCZOS)
    mask_1x = mask.resize((card_w, card_h), Image.LANCZOS)

    vortex = sv.Vortex(seed.get("youtubeId") or sv.VORTEX_DEFAULT_SEED, seed.get("bpm") or sv.VORTEX_DEFAULT_BPM)
    bg = Image.fromarray(vortex.frame(3.0)).convert("RGBA")
    blurred = bg.filter(ImageFilter.GaussianBlur(sv.BACKDROP_BLUR * K / 2))
    blurred = ImageEnhance.Brightness(ImageEnhance.Color(blurred).enhance(sv.BACKDROP_SATURATE)).enhance(sv.BACKDROP_BRIGHTNESS)
    frame_mask = Image.new("L", (W, H), 0)
    frame_mask.paste(mask_1x, (x0, y0))
    shadow = Image.new("L", (W, H), 0)
    shadow.paste(mask_1x, (x0, y0 + round(sv.SHADOW_Y * K)))
    shadow = shadow.filter(ImageFilter.GaussianBlur(sv.SHADOW_BLUR * K / 2)).point(lambda v: round(v * sv.SHADOW_ALPHA))
    shadow = ImageChops.multiply(shadow, ImageChops.invert(frame_mask))
    out = bg.copy()
    out.alpha_composite(Image.composite(Image.new("RGBA", (W, H), (0, 0, 0, 255)), Image.new("RGBA", (W, H), (0, 0, 0, 0)), shadow))
    out = Image.composite(blurred, out, frame_mask)
    out.alpha_composite(card_1x, (x0, y0))
    out.alpha_composite(labels, (0, y_top))
    return out.convert("RGB")


def render_track(track, index, total, edition, fonts, cover_path):
    f = fonts.get
    title_font, artist_font = f(TITLE_SIZE, 500), f(ARTIST_SIZE, 400)
    meta_font, line_font = f(META_SIZE, 600), f(LINE_SIZE, LINE_WEIGHT)

    title_lines = sv.wrap(track["trackTitle"], title_font, INNER * U, TITLE_LINES)
    line_lines = wrap_whole(track["line"], line_font, LINE_LINES, f'A frase de "{track["trackTitle"]}"')
    # Ano e gêneros numa linha só: se não couber, sai o último gênero inteiro, nunca um pedaço.
    genres = [g.upper() for g in track["genres"]]
    meta = "  ·  ".join([str(track["year"])] + genres)
    while len(genres) > 1 and tracked_width(meta, meta_font, META_TRACK) > INNER * U:
        genres.pop()
        meta = "  ·  ".join([str(track["year"])] + genres)

    # Posições no cartão, em px de CSS.
    y = PAD + LOGO_H + GAP
    cover_top = y
    y += INNER + GAP
    title_top, title_lh = y, TITLE_SIZE * TITLE_LINE
    y += title_lh * len(title_lines) + 2
    artist_top, artist_lh = y, ARTIST_SIZE * 1.35
    y += artist_lh + GAP
    divider_y = y
    y += GAP
    meta_top, meta_lh = y, META_SIZE * 1.4
    y += meta_lh + 8
    line_top, line_lh = y, LINE_SIZE * LINE_LH
    y += line_lh * len(line_lines) + PAD

    layer, mask, draw = glass_card(y)
    cover_side = round(INNER * U)
    cover = Image.open(cover_path).convert("RGBA").resize((cover_side, cover_side), Image.LANCZOS)
    layer.paste(cover, (round(PAD * U), round(cover_top * U)), sv.rounded_mask(cover.size, round(COVER_R * U)))

    text_lines(draw, title_lines, title_font, title_top * U, title_lh * U, WHITE)
    text_lines(draw, [sv.fit(track["artist"], artist_font, INNER * U)], artist_font, artist_top * U, artist_lh * U, WHITE_70)
    divider(draw, divider_y)
    tracked(draw, (PAD * U, meta_top * U + sv.line_box(meta_font, meta_lh * U)), meta, meta_font, WHITE_50, META_TRACK)
    text_lines(draw, line_lines, line_font, line_top * U, line_lh * U, WHITE_85)
    return compose(track, layer, mask, fonts, f"RELEMBRE #{edition}", f"{index}/{total}")


def render_question(data, fonts, cover_paths):
    f = fonts.get
    q_font, num_font = f(QUESTION_SIZE, 300), f(ROW_NUM_SIZE, 300)
    row_title_font, row_artist_font = f(ROW_TITLE_SIZE, 500), f(ROW_ARTIST_SIZE, 400)
    row_genre_font = f(ROW_GENRE_SIZE, 600)
    reply_font, cta_font = f(REPLY_SIZE, 400), f(CTA_SIZE, 600)
    tracks = data["tracks"]

    q_lines = wrap_balanced(question(data).lower(), q_font, QUESTION_LINES, "A pergunta")
    reply_lines = wrap_balanced(REPLY, reply_font, 2, "A resposta")

    y = PAD + LOGO_H + GAP
    q_top, q_lh = y, QUESTION_SIZE * QUESTION_LH
    y += q_lh * len(q_lines) + GAP + 4
    rows_top = y
    y += len(tracks) * THUMB + (len(tracks) - 1) * ROW_GAP + GAP
    divider_y = y
    y += GAP
    reply_top, reply_lh = y, REPLY_SIZE * REPLY_LH
    y += reply_lh * len(reply_lines) + 8
    cta_top, cta_lh = y, CTA_SIZE * 1.4
    y += cta_lh + PAD

    layer, mask, draw = glass_card(y)
    text_lines(draw, q_lines, q_font, q_top * U, q_lh * U, WHITE)

    thumb_x = PAD + ROW_NUM_W
    text_x = thumb_x + THUMB + THUMB_GAP
    text_w = (CARD_W - PAD - text_x) * U
    genre_lh, title_lh, artist_lh = ROW_GENRE_SIZE * 1.4, ROW_TITLE_SIZE * 1.2, ROW_ARTIST_SIZE * 1.25
    for i, (track, cover_path) in enumerate(zip(tracks, cover_paths)):
        top = rows_top + i * (THUMB + ROW_GAP)
        draw.text((PAD * U, (top + THUMB / 2) * U), str(i + 1), font=num_font, fill=WHITE_70, anchor="lm")
        side = round(THUMB * U)
        thumb = Image.open(cover_path).convert("RGBA").resize((side, side), Image.LANCZOS)
        layer.paste(thumb, (round(thumb_x * U), round(top * U)), sv.rounded_mask(thumb.size, round(THUMB_R * U)))
        genre = track["genres"][0].upper()
        if tracked_width(genre, row_genre_font, META_TRACK) > text_w:
            raise SystemExit(f'O gênero "{track["genres"][0]}" não cabe na lista do slide final.')
        y = top + (THUMB - genre_lh - title_lh - artist_lh) / 2
        tracked(draw, (text_x * U, y * U + sv.line_box(row_genre_font, genre_lh * U)), genre, row_genre_font, WHITE_70, META_TRACK)
        y += genre_lh
        text_lines(draw, [sv.fit(track["trackTitle"], row_title_font, text_w)], row_title_font, y * U, title_lh * U, WHITE, text_x * U)
        y += title_lh
        text_lines(draw, [sv.fit(track["artist"], row_artist_font, text_w)], row_artist_font, y * U, artist_lh * U, WHITE_70, text_x * U)

    divider(draw, divider_y)
    text_lines(draw, reply_lines, reply_font, reply_top * U, reply_lh * U, WHITE_85)
    tracked(draw, (PAD * U, cta_top * U + sv.line_box(cta_font, cta_lh * U)), CTA, cta_font, WHITE_70, META_TRACK)
    return compose({}, layer, mask, fonts, f"RELEMBRE #{data['edition']}")


def question(data):
    return data.get("question") or QUESTION


def hashtag(genre):
    """Regra da legenda do omni-novo-post: minúsculas, sem acento, espaço, hífen nem barra; o & vira n."""
    text = unicodedata.normalize("NFKD", genre.replace("&", "n")).encode("ascii", "ignore").decode()
    return "#" + re.sub(r"[^a-z0-9]", "", text.lower())


def caption(data):
    tracks = data["tracks"]
    # A legenda não usa travessão: artista e faixa ficam separados por hífen.
    rows = [f'{i}. {t.get("captionArtist") or t["artist"]} - {t["trackTitle"]} ({t["year"]})' for i, t in enumerate(tracks, 1)]
    # Uma hashtag por faixa: o primeiro gênero de cada uma.
    tags = list(dict.fromkeys(hashtag(t["genres"][0]) for t in tracks))
    return "\n".join([
        f"RELEMBRE #{data['edition']} 🎶",
        "Essa faixa passou batida?",
        f"{len(tracks)} faixas para ouvir de novo:",
        "",
        *rows,
        "",
        # O 🎶 fica no título; a linha de gêneros usa o 🎧, como a legenda do omni-novo-post.
        "🎧 Gêneros: " + " ".join(tags),
        "Ouça no site 👉 link na bio",
        f"{question(data)} {REPLY}",
    ])


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("edition_json")
    ap.add_argument("--out")
    args = ap.parse_args()

    data = json.loads(Path(args.edition_json).read_text())
    edition, tracks = data["edition"], data["tracks"]
    missing = [t["trackTitle"] for t in tracks if not t.get("line", "").strip()]
    if missing:
        raise SystemExit("Falta a frase (campo \"line\") de: " + ", ".join(missing))
    out_dir = Path(args.out or Path.home() / "Downloads" / "omni" / "relembre" / f"relembre-{edition}")
    out_dir.mkdir(parents=True, exist_ok=True)
    fonts = sv.Fonts()
    with tempfile.TemporaryDirectory() as tmp:
        cover_paths = []
        for i, track in enumerate(tracks, 1):
            folder = Path(tmp) / str(i)
            folder.mkdir()
            cover_paths.append(sv.fetch_cover(track["cover"], folder))
        for i, (track, cover_path) in enumerate(zip(tracks, cover_paths), 1):
            target = out_dir / f"relembre-{edition}-{i}-{track['slug']}.png"
            render_track(track, i, len(tracks), edition, fonts, cover_path).save(target)
            print(target)
        target = out_dir / f"relembre-{edition}-{len(tracks) + 1}-pergunta.png"
        render_question(data, fonts, cover_paths).save(target)
        print(target)
    target = out_dir / f"relembre-{edition}-legenda.txt"
    target.write_text(caption(data) + "\n")
    print(target)
    print()
    print(caption(data))


if __name__ == "__main__":
    main()
