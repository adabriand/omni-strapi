#!/usr/bin/env python3
"""
Gera o vídeo vertical de stories de um post do Omni: o clipe do YouTube recortado
na vertical, com o cartão do player do site por cima, no estilo liquid glass.

O cartão segue o player do omni-next (src/components/AnimatedBackground/BackgroundPlayerCard.tsx
e src/components/ui/liquidGlass.ts), sem os botões: o logo do Omni no topo, ao centro, no lugar
do botão de recolher; a capa, a faixa, o artista e a barra de progresso, que vai de 0:00 até a
duração do vídeo.
Fonte: Jost, a fonte do site.

Sem clipe no YouTube (só o áudio, com a capa parada), use --vortex: o fundo passa a ser a
animação de fundo do site, o GilmoreVortex (omni-next/src/components/Gilmore), e o vídeo
sai sem áudio. Esse modo não baixa nada do YouTube nem precisa de --start.

Formato: 720x1280, 30 fps, H.264 + AAC 44,1 kHz (sem áudio no --vortex), 60 s.

Uso:
  python3 scripts/story-video.py scripts/posts/<slug>.json --analyze
  python3 scripts/story-video.py scripts/posts/<slug>.json --start 49
  python3 scripts/story-video.py scripts/posts/<slug>.json --vortex

  --analyze      baixa o clipe, mostra o volume de cada segundo e sugere o início do trecho
  --start S      segundo do clipe em que o trecho começa (obrigatório sem --analyze)
  --duration S   duração do trecho em segundos (padrão 60)
  --vortex       fundo com a animação do site no lugar do clipe; vídeo sem áudio
  --youtube ID   outro vídeo do YouTube (padrão: youtubeId do JSON)
  --cover URL    outra capa (padrão: cover do JSON ou, sem ele, _current.coverUrl)
  --out ARQUIVO  destino (padrão: ~/Downloads/<slug>-story.mp4)

Usa do JSON: artist, trackTitle, youtubeId, cover e bpm. No --vortex, o youtubeId define a cor
da espiral e o bpm, o pulso do centro, como no site.
Dependências: ffmpeg, yt-dlp (brew install yt-dlp) e Pillow; o --vortex usa também numpy.
O clipe e a fonte Jost (Google Fonts, licença OFL) ficam em cache em $TMPDIR/omni-story.
"""
import argparse
import json
import re
import shutil
import statistics
import subprocess
import sys
import tempfile
import unicodedata
import urllib.request
from pathlib import Path

from PIL import Image, ImageChops, ImageDraw, ImageFilter, ImageFont

CACHE_DIR = Path(tempfile.gettempdir()) / "omni-story"
JOST_URL = "https://github.com/google/fonts/raw/main/ofl/jost/Jost%5Bwght%5D.ttf"
# Logo branco do Omni: campo alternativeLogo do registro setting no Strapi (o que o site usa em fundo escuro).
OMNI_LOGO_URL = "https://res.cloudinary.com/dvuu6uppp/image/upload/v1779040653/omni_logo_dark_alpha_4276971812.webp"

W, H, FPS = 720, 1280, 30
S = 3  # desenha em 3x e reduz, para borda suave
K = 1.3  # escala do cartão do site (px de CSS) para o vídeo

# Medidas do BackgroundPlayerCard, em px de CSS.
CARD_WIDTH = 340
PADDING = 16
GAP = 14
CARD_RADIUS = 24
LOGO_HEIGHT = 24  # logo do Omni no espaço do botão de recolher (26 de altura); dá 31 px no vídeo
COVER_RADIUS = 12
TITLE_SIZE, TITLE_WEIGHT, TITLE_LINE_HEIGHT, TITLE_MAX_LINES = 17, 600, 1.3, 2
TEXT_GAP = 4
ARTIST_SIZE = 14
INNER_PAD_X = 4
BAR_BOX, BAR_HEIGHT, BAR_GAP = 16, 3, 8
TIME_SIZE = 11

# liquidGlassStyle
GLASS_FILL = (0, 0, 0, 89)  # rgba(0, 0, 0, 0.35)
GLASS_BORDER = (255, 255, 255, 26)  # 1px solid rgba(255, 255, 255, 0.10)
GLASS_TOP_HIGHLIGHT = (255, 255, 255, 31)  # inset 0 1px 0 rgba(255, 255, 255, 0.12)
GLASS_BOTTOM_SHADE = (0, 0, 0, 51)  # inset 0 -1px 0 rgba(0, 0, 0, 0.20)
SHADOW_ALPHA, SHADOW_Y, SHADOW_BLUR = 0.30, 8, 32  # 0 8px 32px rgba(0, 0, 0, 0.30)
BACKDROP_BLUR, BACKDROP_SATURATE, BACKDROP_BRIGHTNESS = 24, 1.8, 1.05  # blur(24px) saturate(180%) brightness(1.05)

WHITE = (255, 255, 255, 255)
WHITE_70 = (255, 255, 255, 179)
BAR_TRACK = (255, 255, 255, 46)  # rgba(255, 255, 255, 0.18)

AUDIO_FADE_IN = 0.3
AUDIO_FADE_OUT = 1.5

# GilmoreVortex: DEFAULT_VORTEX e o tema "dark" de omni-next/src/components/Gilmore/types.ts.
VORTEX = dict(
    num_wedges=32, twist_base=-1.0, twist_amp=0.34, base_speed=0.20,
    core_radius=0.07, outer_radius=0.32, outer_fade=0.20,
    saturation=0.66, value_gamma=3.0, horizon_glow=0.46,
    halo_width=0.3, halo_intensity=2.5, pulse_size=0.20,
    sharp_color=(1.0, 0.96, 0.85), halo_color=(1.0, 0.55, 0.18), value_floor=0.55,
)
VORTEX_DEFAULT_BPM = 100  # o site usa 100 quando o post não tem bpm
VORTEX_DEFAULT_SEED = "gilmore-vortex"  # DEFAULT_SEED do site, para post sem youtubeId


def run(cmd, **kwargs):
    return subprocess.run(cmd, check=True, **kwargs)


def slugify(value):
    value = unicodedata.normalize("NFKD", value).encode("ascii", "ignore").decode()
    return re.sub(r"[^a-z0-9]+", "-", value.lower()).strip("-")


def require_tools(tools):
    missing = [tool for tool in tools if not shutil.which(tool)]
    if missing:
        sys.exit(f"Faltam ferramentas: {', '.join(missing)}. Instale com: brew install {' '.join(missing)}")


def cached_download(url, name):
    CACHE_DIR.mkdir(parents=True, exist_ok=True)
    target = CACHE_DIR / name
    if not target.exists():
        with urllib.request.urlopen(url, timeout=60) as res:
            target.write_bytes(res.read())
    return target


def download_clip(youtube_id):
    CACHE_DIR.mkdir(parents=True, exist_ok=True)
    target = CACHE_DIR / f"{youtube_id}.mp4"
    if not target.exists():
        run([
            "yt-dlp", "-q", "--no-playlist",
            "-f", "bv*[height<=1080][ext=mp4]+ba[ext=m4a]/b[ext=mp4]/b",
            "--merge-output-format", "mp4",
            "-o", str(target),
            f"https://www.youtube.com/watch?v={youtube_id}",
        ])
    return target


def duration_of(path):
    out = run(
        ["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", str(path)],
        capture_output=True, text=True,
    ).stdout
    return float(out.strip())


def loudness_per_second(path):
    """Volume RMS (dB) de cada segundo do áudio."""
    with tempfile.NamedTemporaryFile(suffix=".txt") as tmp:
        run([
            "ffmpeg", "-v", "error", "-i", str(path), "-vn",
            "-af", f"aresample=8000,asetnsamples=n=8000,astats=metadata=1:reset=1,"
                   f"ametadata=print:key=lavfi.astats.Overall.RMS_level:file={tmp.name}",
            "-f", "null", "-",
        ])
        raw = Path(tmp.name).read_text()
    return [-90.0 if v == "-inf" else float(v) for v in re.findall(r"RMS_level=(\S+)", raw)]


def analyze(clip, duration):
    levels = loudness_per_second(clip)
    print(f"Clipe: {clip} ({duration:.0f} s)\n\nVolume por segundo (dB RMS):")
    for i in range(0, len(levels), 10):
        print(f"{i // 60}:{i % 60:02d}  " + " ".join(f"{v:5.1f}" for v in levels[i:i + 10]))
    music = [v for v in levels if v > -40]
    if music and len(levels) > 60:
        threshold = sorted(music)[int(len(music) * 0.9)]
        first_peak = next(i for i, v in enumerate(levels) if v >= threshold)
        start = max(0, min(first_peak - 2, int(duration) - 60))
        strongest = max(range(0, len(levels) - 60), key=lambda s: sum(levels[s:s + 60]))
        print(f"\nMediana do trecho com música: {statistics.median(music):.1f} dB; picos a partir de {threshold:.1f} dB.")
        print(f"Sugestão: --start {start} (2 s antes do primeiro pico, em {first_peak // 60}:{first_peak % 60:02d}).")
        print(f"Janela de 60 s com mais volume: --start {strongest}.")


def fetch_cover(url, folder):
    # A capa do Apple Music vem em .webp; a Apple serve a mesma imagem em .jpg.
    # Outras URLs (como a do Cloudinary) seguem como estão: o Pillow lê WebP.
    url = re.sub(r"bb\.webp$", "bb.jpg", url)
    target = folder / "cover"
    with urllib.request.urlopen(url, timeout=30) as res:
        target.write_bytes(res.read())
    return target


def fnv1a(text):
    """hashString de omni-next/src/components/Kaleidoscope/seed.ts (FNV-1a de 32 bits)."""
    h = 2166136261
    for ch in text:
        h = ((h ^ ord(ch)) * 16777619) & 0xFFFFFFFF
    return h


class Vortex:
    """
    Porte em numpy do shader VORTEX_FRAGMENT (omni-next/src/components/Gilmore/shaders.ts).

    O site normaliza pela menor dimensão da tela. Aqui a normalização é pela altura,
    para a espiral ocupar o quadro vertical inteiro, como no site em tela deitada.
    O fwidth do GLSL vira a derivada analítica de cada termo, em pixels.
    """

    def __init__(self, seed, bpm):
        import numpy as np

        self.np = np
        v = VORTEX
        self.v = v
        # A cor de cada faixa depende do youtubeId, como no site.
        self.hue_offset = (fnv1a(seed) % 10000) / 10000
        self.beat = 60 / bpm
        f32 = np.float32
        ys, xs = np.mgrid[0:H, 0:W].astype(f32)
        scale = f32(H)
        # gl_FragCoord: centro do pixel, com o eixo y para cima.
        self.x = (xs + 0.5 - 0.5 * W) / scale
        self.y = ((H - ys) - 0.5 - 0.5 * H) / scale
        r = np.hypot(self.x, self.y)
        self.r = r
        self.r2 = np.maximum(r * r, f32(1e-12))
        self.scale = scale
        self.theta = np.arctan2(self.y, self.x)
        self.log_r = np.log(r + f32(0.0001))
        self.fw_r = (np.abs(self.x) + np.abs(self.y)) / np.maximum(r, f32(1e-9)) / scale
        value = v["value_floor"] + (1 - v["value_floor"]) * self.smoothstep(v["core_radius"], v["outer_radius"], r)
        self.value = (value ** v["value_gamma"]).astype(f32)
        self.outer = (1 - self.smoothstep(v["outer_radius"], v["outer_radius"] + v["outer_fade"], r)).astype(f32)
        self.sharp_color = np.array(v["sharp_color"], f32)
        self.halo_color = np.array(v["halo_color"], f32)
        self.hsv_k = np.array([1.0, 2 / 3, 1 / 3], f32)

    def smoothstep(self, e0, e1, x):
        t = self.np.clip((x - e0) / (e1 - e0), 0.0, 1.0)
        return t * t * (3 - 2 * t)

    def frame(self, t):
        """Quadro RGB (H, W, 3) no segundo t; o núcleo pulsa no bpm, como o useBeat do site."""
        np, v, r = self.np, self.v, self.r
        phase = (t % self.beat) / self.beat
        pulse = (1 - phase) ** 2

        twist = v["twist_base"] + v["twist_amp"] * np.sin(t * 0.2)
        theta_tw = self.theta + twist * self.log_r + t * v["base_speed"]
        theta_norm = np.mod(theta_tw / (2 * np.pi) + self.hue_offset, 1.0)
        wedge = theta_norm * v["num_wedges"]
        wp = wedge - np.floor(wedge)
        dist = np.minimum(wp, 1 - wp)
        # Gradiente de theta + twist·log r: ((-y, x) + twist·(x, y)) / r².
        dx = (-self.y + twist * self.x) / self.r2
        dy = (self.x + twist * self.y) / self.r2
        aa = v["num_wedges"] / (2 * np.pi) * (np.abs(dx) + np.abs(dy)) / self.scale
        band = 1 - self.smoothstep(aa * 0.5, aa * 2.0, dist)

        p = np.abs(np.mod(theta_norm[..., None] + self.hsv_k, 1.0) * 6 - 3)
        col = self.value[..., None] * (1 + v["saturation"] * (np.clip(p - 1, 0, 1) - 1))
        col *= (1 - 0.58 * band)[..., None]

        core_r = v["core_radius"] * (1 + pulse * v["pulse_size"])
        fw = self.fw_r
        core_edge = np.maximum(fw * 1.5, 0.002)
        core_mask = self.smoothstep(core_r - core_edge, core_r + core_edge, r)
        horizon = 1 - self.smoothstep(core_r, core_r + (v["outer_radius"] - core_r) * 0.22, r)
        col *= (1 + horizon * v["horizon_glow"] * 2.4)[..., None]

        sharp = np.exp(-((r - (core_r + np.maximum(fw, 0.0015))) / np.maximum(fw * 1.2, 0.003)) ** 2)
        halo_r = core_r + np.maximum(fw * 4 * v["halo_width"], 0.014 * v["halo_width"])
        halo_w = np.maximum(fw * 9 * v["halo_width"], 0.028 * v["halo_width"])
        halo = np.exp(-((r - halo_r) / halo_w) ** 2)
        veil_w = max((v["outer_radius"] - core_r) * 0.55, 0.05)
        veil = np.exp(-((r - core_r) / veil_w) ** 2)
        glow = v["horizon_glow"]
        col += self.sharp_color * (sharp * glow * 1.5)[..., None]
        col += self.halo_color * ((halo + veil * 0.18) * glow * v["halo_intensity"])[..., None]

        col *= (core_mask * self.outer)[..., None]  # núcleo e fundo pretos (tema dark)
        return (np.clip(col, 0, 1) * 255 + 0.5).astype(np.uint8)


def format_time(seconds):
    seconds = int(seconds)
    return f"{seconds // 60}:{seconds % 60:02d}"


class Fonts:
    def __init__(self):
        self.path = str(cached_download(JOST_URL, "Jost[wght].ttf"))

    def get(self, css_size, weight=400):
        """Jost no tamanho de CSS informado, já na escala do vídeo e do desenho em 3x."""
        font = ImageFont.truetype(self.path, round(css_size * K * S))
        font.set_variation_by_axes([weight])
        return font


def line_box(font, line_height):
    """Linha de base de um texto centrado numa caixa de linha, como o CSS faz."""
    ascent, descent = font.getmetrics()
    return (line_height - (ascent + descent)) / 2 + ascent


def fit(text, font, max_width):
    """Corta o texto com reticências se passar da largura."""
    if font.getlength(text) <= max_width:
        return text
    while text and font.getlength(text + "…") > max_width:
        text = text[:-1]
    return text.rstrip() + "…"


def wrap(text, font, max_width, max_lines):
    """Quebra o título em até max_lines linhas; a última leva reticências se sobrar texto."""
    words, lines = text.split(), []
    while words and len(lines) < max_lines:
        line = words.pop(0)
        while words and font.getlength(f"{line} {words[0]}") <= max_width:
            line += f" {words.pop(0)}"
        lines.append(line)
    if words:
        lines[-1] = fit(f"{lines[-1]} {' '.join(words)}", font, max_width)
    return [fit(line, font, max_width) for line in lines]


class Card:
    """Posições do cartão no vídeo, em px de 1x, calculadas a partir das medidas de CSS."""

    def __init__(self, fonts, title):
        self.fonts = fonts
        self.title_font = fonts.get(TITLE_SIZE, TITLE_WEIGHT)
        self.text_width = (CARD_WIDTH - 2 * PADDING - 2 * INNER_PAD_X) * K
        self.title_lines = wrap(title, self.title_font, self.text_width * S, TITLE_MAX_LINES)

        def normal_line(size):  # line-height: normal da Jost
            ascent, descent = fonts.get(size).getmetrics()
            return (ascent + descent) / S

        cover = CARD_WIDTH - 2 * PADDING
        y = PADDING * K
        self.logo_top = y
        y += (LOGO_HEIGHT + GAP) * K
        self.cover_top, self.cover_size = y, cover * K
        y += (cover + GAP) * K
        self.title_top, self.title_line = y, TITLE_SIZE * TITLE_LINE_HEIGHT * K
        y += self.title_line * len(self.title_lines) + TEXT_GAP * K
        self.artist_top, self.artist_line = y, normal_line(ARTIST_SIZE)
        y += self.artist_line + GAP * K
        self.bar_top = y
        y += (BAR_BOX + BAR_GAP) * K
        self.time_top, self.time_line = y, normal_line(TIME_SIZE)
        y += self.time_line + PADDING * K

        self.width, self.height = round(CARD_WIDTH * K), round(y)
        self.x0, self.y0 = (W - self.width) // 2, (H - self.height) // 2
        self.text_x = (PADDING + INNER_PAD_X) * K

    def rect(self):
        return self.x0, self.y0, self.width, self.height

    def progress_box(self):
        """Área da barra e dos tempos, que muda a cada quadro (x, y, largura, altura)."""
        x = self.x0 + round(self.text_x)
        y = self.y0 + int(self.bar_top)
        return x, y, round(self.text_width), round(self.time_top + self.time_line) - int(self.bar_top) + 1


def rounded_mask(size, radius):
    mask = Image.new("L", size, 0)
    ImageDraw.Draw(mask).rounded_rectangle((0, 0, size[0] - 1, size[1] - 1), radius=radius, fill=255)
    return mask


def render_card(card, cover_path, title, artist, out_path, mask_path):
    """Grava a camada fixa do cartão (720x1280 transparente) e a máscara usada no desfoque do fundo."""
    f = card.fonts
    sz = (card.width * S, card.height * S)
    mask = rounded_mask(sz, round(CARD_RADIUS * K * S))
    layer = Image.new("RGBA", sz, (0, 0, 0, 0))
    layer.paste(Image.new("RGBA", sz, GLASS_FILL), (0, 0), mask)

    # Reflexos internos de 1px: claro no topo, escuro na base.
    edge = round(K * S)
    for color, dy in ((GLASS_TOP_HIGHLIGHT, edge), (GLASS_BOTTOM_SHADE, -edge)):
        band = ImageChops.subtract(mask, ImageChops.offset(mask, 0, dy))
        layer.alpha_composite(Image.composite(Image.new("RGBA", sz, color), Image.new("RGBA", sz, (0, 0, 0, 0)), band))
    draw = ImageDraw.Draw(layer)
    draw.rounded_rectangle((0, 0, sz[0] - 1, sz[1] - 1), radius=round(CARD_RADIUS * K * S), outline=GLASS_BORDER, width=edge)

    # Logo do Omni no topo, ao centro, no lugar do botão de recolher do player.
    logo = Image.open(cached_download(OMNI_LOGO_URL, "omni-logo-white.webp")).convert("RGBA")
    logo_h = round(LOGO_HEIGHT * K * S)
    logo = logo.resize((round(logo.width * logo_h / logo.height), logo_h), Image.LANCZOS)
    layer.alpha_composite(logo, ((sz[0] - logo.width) // 2, round(card.logo_top * S)))

    side = round(card.cover_size * S)
    cover = Image.open(cover_path).convert("RGBA").resize((side, side), Image.LANCZOS)
    layer.paste(cover, (round(PADDING * K * S), round(card.cover_top * S)), rounded_mask(cover.size, round(COVER_RADIUS * K * S)))

    tx = card.text_x * S
    for i, line in enumerate(card.title_lines):
        top = (card.title_top + i * card.title_line) * S
        draw.text((tx, top + line_box(card.title_font, card.title_line * S)), line, font=card.title_font, fill=WHITE, anchor="ls")
    artist_font = f.get(ARTIST_SIZE)
    draw.text((tx, card.artist_top * S + line_box(artist_font, card.artist_line * S)),
              fit(artist, artist_font, card.text_width * S), font=artist_font, fill=WHITE_70, anchor="ls")

    card_1x = layer.resize((card.width, card.height), Image.LANCZOS)
    mask_1x = mask.resize((card.width, card.height), Image.LANCZOS)
    mask_1x.save(mask_path)

    # Sombra externa, fora do cartão.
    frame_mask = Image.new("L", (W, H), 0)
    frame_mask.paste(mask_1x, (card.x0, card.y0))
    shadow = Image.new("L", (W, H), 0)
    shadow.paste(mask_1x, (card.x0, card.y0 + round(SHADOW_Y * K)))
    shadow = shadow.filter(ImageFilter.GaussianBlur(SHADOW_BLUR * K / 2)).point(lambda v: round(v * SHADOW_ALPHA))
    shadow = ImageChops.multiply(shadow, ImageChops.invert(frame_mask))
    frame = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    frame.putalpha(shadow)
    frame.alpha_composite(card_1x, (card.x0, card.y0))
    frame.save(out_path)


def render_progress(card, folder, duration):
    """Um PNG por quadro com a barra de progresso e os tempos, de 0:00 até a duração do vídeo."""
    x, y, w, h = card.progress_box()
    font = card.fonts.get(TIME_SIZE)
    bar_h = BAR_HEIGHT * K * S
    bar_y = (card.bar_top - int(card.bar_top) + BAR_BOX * K / 2) * S - bar_h / 2
    time_y = (card.time_top - int(card.bar_top)) * S + line_box(font, card.time_line * S)
    total_text = format_time(duration)
    track = rounded_mask((w * S, round(bar_h)), round(bar_h / 2))
    frames = round(duration * FPS)
    for i in range(frames):
        # O último quadro mostra o total (1:00) e a barra cheia.
        now = duration * i / (frames - 1)
        img = Image.new("RGBA", (w * S, h * S), (0, 0, 0, 0))
        fill_w = round(w * S * now / duration)
        bar = Image.new("RGBA", track.size, BAR_TRACK)
        bar.paste(Image.new("RGBA", (fill_w, track.size[1]), WHITE), (0, 0))
        img.paste(bar, (0, round(bar_y)), track)
        draw = ImageDraw.Draw(img)
        draw.text((0, time_y), format_time(now), font=font, fill=WHITE_70, anchor="ls")
        draw.text((w * S, time_y), total_text, font=font, fill=WHITE_70, anchor="rs")
        img.resize((w, h), Image.LANCZOS).save(folder / f"p_{i:05d}.png", compress_level=1)
    return x, y


def render_video(card, card_png, mask_png, progress_dir, progress_xy, duration, out, clip=None, start=0, vortex=None):
    """
    Monta o vídeo no ffmpeg. Entradas: 0 o fundo, 1 o cartão, 2 a máscara do cartão e
    3 a barra de progresso. Com clip, o fundo e o áudio vêm do clipe. Com vortex, o fundo
    chega pelo stdin, um quadro RGB por vez, e o vídeo sai sem áudio.
    """
    x0, y0, cw, ch = card.rect()
    px, py = progress_xy
    if vortex:
        background = ["-f", "rawvideo", "-pix_fmt", "rgb24", "-s", f"{W}x{H}", "-framerate", str(FPS), "-i", "pipe:0"]
        background_chain = "[0:v]setsar=1"
    else:
        background = ["-ss", str(start), "-t", str(duration), "-i", str(clip)]
        background_chain = f"[0:v]scale={W}:{H}:force_original_aspect_ratio=increase,crop={W}:{H},setsar=1,fps={FPS}"
    graph = (
        # RGBA antes do recorte: em YUV o ffmpeg arredonda largura e posição ímpares.
        f"{background_chain},format=rgba,split[bg][under];"
        # Vidro: desfoque, saturação e brilho só no pedaço do fundo atrás do cartão.
        f"[under]crop={cw}:{ch}:{x0}:{y0},gblur=sigma={BACKDROP_BLUR * K},eq=saturation={BACKDROP_SATURATE},"
        f"colorchannelmixer=rr={BACKDROP_BRIGHTNESS}:gg={BACKDROP_BRIGHTNESS}:bb={BACKDROP_BRIGHTNESS},format=rgba[blur];"
        f"[2:v]format=gray[mask];[blur][mask]alphamerge[glass];"
        f"[bg][glass]overlay={x0}:{y0}[b1];"
        f"[b1][1:v]overlay=0:0[b2];"
        f"[b2][3:v]overlay={px}:{py}:eof_action=repeat,format=yuv420p[v]"
    )
    audio = []
    if not vortex:
        fade_out = max(0, duration - AUDIO_FADE_OUT)
        graph += f";[0:a]aresample=44100,afade=t=in:d={AUDIO_FADE_IN},afade=t=out:st={fade_out}:d={AUDIO_FADE_OUT}[a]"
        audio = ["-map", "[a]", "-c:a", "aac", "-b:a", "192k", "-ac", "2"]
    cmd = [
        "ffmpeg", "-v", "error", "-y",
        *background,
        "-i", str(card_png),
        "-loop", "1", "-i", str(mask_png),
        "-framerate", str(FPS), "-i", str(progress_dir / "p_%05d.png"),
        "-filter_complex", graph,
        "-map", "[v]", *audio, "-t", str(duration),
        "-c:v", "libx264", "-preset", "slow", "-crf", "18", "-profile:v", "high",
        "-movflags", "+faststart",
        str(out),
    ]
    if not vortex:
        run(cmd)
        return
    frames = round(duration * FPS)
    proc = subprocess.Popen(cmd, stdin=subprocess.PIPE)
    try:
        for i in range(frames):
            proc.stdin.write(vortex.frame(i / FPS).tobytes())
            if (i + 1) % (FPS * 10) == 0:
                print(f"Fundo: {(i + 1) // FPS} de {duration:.0f} s", flush=True)
        proc.stdin.close()
    except BrokenPipeError:
        pass
    if proc.wait() != 0:
        sys.exit(f"O ffmpeg falhou (código {proc.returncode}).")


def main():
    parser = argparse.ArgumentParser(description="Gera o vídeo de stories de um post do Omni.")
    parser.add_argument("post_json")
    parser.add_argument("--analyze", action="store_true")
    parser.add_argument("--start", type=float)
    parser.add_argument("--duration", type=float, default=60)
    parser.add_argument("--vortex", action="store_true")
    parser.add_argument("--youtube")
    parser.add_argument("--cover")
    parser.add_argument("--out")
    args = parser.parse_args()

    post = json.loads(Path(args.post_json).read_text())
    current = post.get("_current") or {}  # bloco que o review-posts.js grava num post já criado
    cover_url = args.cover or post.get("cover") or current.get("coverUrl")
    if not cover_url:
        sys.exit('O JSON não tem "cover" nem "_current.coverUrl". Informe --cover.')
    slug = post.get("slug") or current.get("slug") or slugify(f"{post['artist']} {post['trackTitle']}")
    out = Path(args.out).expanduser() if args.out else Path.home() / "Downloads" / f"{slug}-story.mp4"

    clip, vortex = None, None
    if args.vortex:
        if args.analyze:
            sys.exit("O --analyze escolhe o trecho do clipe; o --vortex não usa clipe.")
        require_tools(("ffmpeg",))
        # A semente da cor é o youtubeId do post, a mesma que o site usa.
        vortex = Vortex(post.get("youtubeId") or VORTEX_DEFAULT_SEED, post.get("bpm") or VORTEX_DEFAULT_BPM)
    else:
        youtube_id = args.youtube or post.get("youtubeId")
        if not youtube_id:
            sys.exit('O JSON não tem "youtubeId". Informe --youtube.')
        require_tools(("ffmpeg", "ffprobe", "yt-dlp"))
        clip = download_clip(youtube_id)
        total = duration_of(clip)
        if args.analyze:
            analyze(clip, total)
            return
        if args.start is None:
            sys.exit("Informe --start (rode antes com --analyze para escolher o trecho).")
        if args.start + args.duration > total:
            sys.exit(f"O trecho {args.start:.0f}+{args.duration:.0f} s passa do fim do clipe ({total:.0f} s).")

    with tempfile.TemporaryDirectory() as tmp:
        tmp = Path(tmp)
        card = Card(Fonts(), post["trackTitle"])
        cover = fetch_cover(cover_url, tmp)
        card_png, mask_png = tmp / "card.png", tmp / "card-mask.png"
        render_card(card, cover, post["trackTitle"], post["artist"], card_png, mask_png)
        progress_dir = tmp / "progress"
        progress_dir.mkdir()
        progress_xy = render_progress(card, progress_dir, args.duration)
        render_video(card, card_png, mask_png, progress_dir, progress_xy, args.duration, out,
                     clip=clip, start=args.start, vortex=vortex)
    print(f"Vídeo gerado: {out}")


if __name__ == "__main__":
    main()
