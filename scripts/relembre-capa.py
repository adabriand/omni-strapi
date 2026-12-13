#!/usr/bin/env python3
"""
Gera a capa parada de uma edição do Relembre: o último quadro da capa animada, em PNG de 1080x1350.

O carrossel do TikTok não aceita vídeo junto com imagens. Lá, a capa entra como imagem parada.
O MP4 exportado do Motion pode sair com resolução menor que 1080x1350, então a imagem não sai do vídeo:
o script monta a cena da capa numa página e fotografa o último quadro no Chrome sem interface.

A pasta scripts/relembre-capa/ guarda cópias dos documentos modules/* do artefato Motion
"Relembre – capa animada do carrossel" (slug 06bd4876-3d40-4a5b-8d22-8bdd219fdc8d):
scene-capa.js, shared.js, base.css, scenes.json e retyped.json. O kit.js é o kit mínimo do Motion
e não vem do artefato. Para atualizar uma cópia, ponha nela o campo "text" do documento.

O script troca "EDIÇÃO #<n>" pelo número da edição e aplica as linhas de retyped.json
(o texto que o usuário redigitou no Motion). A fonte Jost (a mesma do Motion) e o logo ficam no cache de scripts/story-video.py.

Se a pasta da edição tiver um MP4, o script compara a capa parada com o último quadro do vídeo:
grava uma folha com os dois lado a lado e mostra a diferença média dos pixels (0 a 255).
Acima de DIFF_MAX, a cópia da cena provavelmente está desatualizada.

Uso:
  python3 scripts/relembre-capa.py scripts/relembre/relembre-<N>.json [--out PASTA] [--chrome CAMINHO]

Saída em <PASTA> (padrão: ~/Downloads/omni/relembre/relembre-<N>): relembre-<N>-0-capa.png.
Dependências: Pillow, numpy, Google Chrome e ffmpeg (só para a comparação com o MP4).
"""
import argparse
import base64
import importlib.util
import json
import re
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

import numpy as np
from PIL import Image

spec = importlib.util.spec_from_file_location("story", Path(__file__).with_name("story-video.py"))
sv = importlib.util.module_from_spec(spec)
spec.loader.exec_module(sv)

SCENE_DIR = Path(__file__).with_name("relembre-capa")
SCENE_ID = "capa"
CHROME_MAC = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
# Diferença média aceita entre a capa parada e o último quadro do MP4, em níveis de 0 a 255.
# Na edição #1, a cena certa dá 2,4 (compressão do vídeo e escala para 720x900). Cenas alteradas de
# propósito deram 7,0 (aparelhos com as cores antigas), 8,5 (painel 20 px abaixo) e 10,2 (painel 40 px abaixo).
DIFF_MAX = 4.5
# A mesma Jost que o Motion carrega (modules/fetched-fonts.json). A Jost em TTF do story-video
# tem outras métricas de altura de linha, e o painel da capa sairia mais alto que no vídeo.
JOST_MOTION_URL = "https://fonts.gstatic.com/s/jost/v20/92zatBhPNqw73oTd4jQmfxI.woff2"
# Altura de linha que o palco herda da página do Motion. Não está nos documentos da cena: foi medida
# contra o último quadro do vídeo da edição #1. Com 1,25, a diferença média foi a menor (2,4);
# com a altura normal da fonte, as linhas de baixo do painel desciam até 20 px.
STAGE_LINE_HEIGHT = "1.25"


def data_url(path, mime):
    return f"data:{mime};base64," + base64.b64encode(Path(path).read_bytes()).decode()


def scene_code(edition):
    code = (SCENE_DIR / "scene-capa.js").read_text()
    code, count = re.subn(r"EDIÇÃO #\d+", f"EDIÇÃO #{edition}", code)
    if count != 1:
        sys.exit(f"Erro: a cena deveria ter um rótulo 'EDIÇÃO #<n>' e tem {count}.")
    retyped = json.loads((SCENE_DIR / "retyped.json").read_text())
    for line in retyped.get("lines", []):
        if line["was"] not in code:
            sys.exit(f"Erro: a linha redigitada {line['was']!r} não está na cena. Atualize a cópia da cena.")
        code = code.replace(line["was"], line["v"])
    return code


def build_page(edition, meta, last_t):
    font = sv.cached_download(JOST_MOTION_URL, "Jost-motion.woff2")
    logo = sv.cached_download(sv.OMNI_LOGO_URL, "omni-logo-white.webp")
    family = meta["fonts"]["sans"]["family"]
    width, height = meta["width"], meta["height"]
    assets = {"omni-logo.webp": data_url(logo, "image/webp")}
    # A cena é avaliada com "kit" no escopo, como no Motion.
    scene = "(function (kit) {\n" + scene_code(edition) + "\n})(window.kit);"
    return f"""<!DOCTYPE html>
<html lang="pt-BR"><head><meta charset="utf-8">
<style>
@font-face {{ font-family: '{family}'; src: url('{data_url(font, "font/woff2")}') format('woff2'); font-weight: 100 900; }}
html, body {{ margin: 0; background: {meta["background"]}; }}
#stage {{ position: relative; width: {width}px; height: {height}px; overflow: hidden; --sans: '{family}'; line-height: {STAGE_LINE_HEIGHT}; }}
{(SCENE_DIR / "base.css").read_text()}
</style></head>
<body><div id="stage"></div>
<script>window.CAPA_ASSETS = {json.dumps(assets)};</script>
<script>{(SCENE_DIR / "kit.js").read_text()}</script>
<script>{(SCENE_DIR / "shared.js").read_text()}</script>
<script>{scene}</script>
<script>
try {{
  kit.run({json.dumps(SCENE_ID)}, {last_t!r});
  document.body.dataset.capa = 'ok';
}} catch (err) {{
  document.body.dataset.capa = 'erro';
  document.body.insertAdjacentHTML('afterbegin', '<pre id="capa-erro" style="color:#f55;font-size:40px">' + err + '</pre>');
}}
</script></body></html>"""


def chrome(binary, args, profile):
    cmd = [binary, "--headless=new", "--disable-gpu", "--hide-scrollbars", "--no-first-run",
           f"--user-data-dir={profile}", "--force-device-scale-factor=1", "--virtual-time-budget=5000", *args]
    return subprocess.run(cmd, capture_output=True, text=True, timeout=120)


def compare_with_video(png, folder, work):
    videos = sorted(folder.glob("*.mp4"))
    if not videos or not shutil.which("ffmpeg"):
        print("Sem MP4 na pasta da edição (ou sem ffmpeg): comparação com o vídeo não foi feita.")
        return
    last = work / "ultimo-quadro.png"
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-sseof", "-0.2", "-i", str(videos[0]),
                    "-update", "1", str(last)], check=True)
    frame = Image.open(last).convert("RGB")
    still = Image.open(png).convert("RGB").resize(frame.size, Image.LANCZOS)
    diff = float(np.abs(np.asarray(still, dtype=np.int16) - np.asarray(frame, dtype=np.int16)).mean())
    sheet = Image.new("RGB", (frame.width * 2 + 20, frame.height), "white")
    sheet.paste(frame, (0, 0))
    sheet.paste(still, (frame.width + 20, 0))
    sheet_path = Path(tempfile.gettempdir()) / f"{png.stem}-comparacao.png"
    sheet.save(sheet_path)
    print(f"Comparação com {videos[0].name} ({frame.width}x{frame.height}): diferença média {diff:.1f}.")
    print(f"Folha (vídeo à esquerda, capa parada à direita): {sheet_path}")
    if diff > DIFF_MAX:
        print(f"Atenção: a diferença passa de {DIFF_MAX}. A cópia da cena pode estar desatualizada.")


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("edition_json")
    parser.add_argument("--out", type=Path)
    parser.add_argument("--chrome", default=shutil.which("google-chrome") or CHROME_MAC)
    args = parser.parse_args()

    edition = json.loads(Path(args.edition_json).read_text())["edition"]
    out = args.out or Path.home() / "Downloads" / "omni" / "relembre" / f"relembre-{edition}"
    out.mkdir(parents=True, exist_ok=True)
    if not Path(args.chrome).exists():
        sys.exit(f"Erro: Chrome não encontrado em {args.chrome}. Passe o caminho com --chrome.")

    meta = json.loads((SCENE_DIR / "scenes.json").read_text())
    scene = next(s for s in meta["scenes"] if s["id"] == SCENE_ID)
    frames = round(scene["dur"] * meta["fps"])
    last_t = (frames - 1) / meta["fps"]  # o tempo do último quadro do vídeo

    with tempfile.TemporaryDirectory() as tmp:
        work = Path(tmp)
        page = work / "capa.html"
        page.write_text(build_page(edition, meta, last_t))
        url = page.as_uri()

        dom = chrome(args.chrome, ["--dump-dom", url], work / "perfil-dom")
        if 'data-capa="ok"' not in dom.stdout:
            erro = re.search(r'<pre id="capa-erro"[^>]*>(.*?)</pre>', dom.stdout, re.S)
            sys.exit("Erro ao montar a cena: " + (erro.group(1) if erro else dom.stderr.strip()[-500:]))

        shot = work / "capa.png"
        res = chrome(args.chrome, [f"--window-size={meta['width']},{meta['height']}", f"--screenshot={shot}", url],
                     work / "perfil-foto")
        if not shot.exists():
            sys.exit("Erro: o Chrome não gravou a imagem. " + res.stderr.strip()[-500:])
        img = Image.open(shot).convert("RGB")
        if img.size != (meta["width"], meta["height"]):
            sys.exit(f"Erro: a imagem saiu com {img.size[0]}x{img.size[1]}, e não {meta['width']}x{meta['height']}.")

        png = out / f"relembre-{edition}-0-capa.png"
        img.save(png, optimize=True)
        print(f"Capa parada da edição #{edition} (quadro de {last_t:.3f} s): {png}")
        compare_with_video(png, out, work)


if __name__ == "__main__":
    main()
