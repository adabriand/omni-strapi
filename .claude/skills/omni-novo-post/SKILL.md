---
name: omni-novo-post
description: Cria post novo no Omni a partir de artista, música e álbum. Gatilhos - "novo post", "postar a música X".
---

# Novo post

O script grava no banco de **produção**. Antes de rodar, leia os gotchas 2 a 4 do CLAUDE.md.

Cada dado do post tem uma **fonte** que você consultou. Guarde a fonte de cada dado para o passo 7.

## Passos

1. **Conferir duplicidade.** Rode `node scripts/review-posts.js <slug>`, com o slug artista + música
   (ex.: `mo-fire-rides`). Pronto quando o script responde "Nenhum post encontrado".
   Se o post existir, pare e avise o usuário.

2. **Levantar os metadados.**
   - Álbum, ano e capa: `findReleasesOnItunes(artista, música, álbum)` em `scripts/lib/post-standard.js`.
     Use a grafia da Apple no nome do álbum. Baixe a capa e abra a imagem. Se a Apple só tiver
     edição Deluxe ou de aniversário, confira se a arte é a do álbum original.
     Se o iTunes não achar, peça ao usuário a URL da capa no Apple Music (botão direito > copiar endereço).
   - YouTube: o clipe oficial. Sem clipe, o "Official Audio" do canal do artista ou VEVO.
     Confira título e canal em `https://www.youtube.com/oembed?format=json&url=https://www.youtube.com/watch?v=<id>`.
   - BPM: `https://songbpm.com/@<artista>/<música>`.
   - Gêneros: 3 nomes de `node scripts/review-posts.js --genres`.
   - Autor: o usuário que pediu, salvo indicação dele.
   - Instagram: o @ do artista principal, tirado do link no site oficial ou do perfil verificado.
   Pronto quando cada campo do JSON tem valor e fonte.

3. **Pesquisar.** Leia a Wikipedia do artista e do álbum e pelo menos uma crítica.
   Pronto quando você tem fatos da carreira do artista e fatos da música: posição no disco,
   produção, letra, recepção.

4. **Escrever** com o prompt abaixo, usando só os fatos do passo 3. São 2 parágrafos:
   o 1º sobre o artista, e a música entra só no 2º. Marque com `*asteriscos*` os nomes de artista,
   música, álbum, pessoas e veículos, que viram itálico no Strapi.
   O texto conta a **trajetória musical**: formação, grupos, discos, parcerias, recepção.
   Vida pessoal sensível fica fora: dependência química, reabilitação, saúde, prisão, morte, conflito familiar.
   Esse tema entra só quando é o assunto da própria música, e então com tom factual e sem juízo.
   Tom sóbrio: sem piada, metáfora nem frase curta de efeito ("Deu certo.", "Faltava o topo.").
   O 2º parágrafo termina numa frase factual com fonte, como a recepção da crítica.

   > Você é meu especialista pessoal em comunicação para um blog de críticas musicais.
   > Escreva dois parágrafos de alta conversão para um blog musical, onde o 1o parágrafo é sobre
   > <ARTISTA> e somente no 2o parágrafo fale sobre a música "<MÚSICA>" do album "<ÁLBUM>", usando
   > um tom humano, persuasivo e envolvente. Utilize técnicas de storytelling para prender atenção.
   > O texto deve ser mais envolvente e persuasivo do que um redator comum escreveria, porém sem o
   > tom de comunicação para rede social e mantendo um tom jornalístico. Ajuste para soar 100%
   > natural e sem parecer IA.

5. **Escrever a legenda das redes sociais** neste formato:

   ```
   🎵 @artista — Faixa (ano)
   [1 frase: por que essa faixa / o que ouvir nela]
   🎧 Gêneros: #genero1 #genero2 #genero3
   Ouça no site 👉 link na bio
   Você já conhecia? Qual outra faixa do gênero você recomenda?
   ```

   - `@artista`: o Instagram do passo 2. Sem Instagram confirmado, use o nome do artista sem @.
   - Faixa e ano: os campos `trackTitle` e `year` do JSON.
   - Frase: até 25 palavras, com um fato que já está no texto do post. Mesmo tom do passo 4: sem piada nem metáfora.
     Ao citar um veículo, diga o tipo dele ("o site Overblown", "a revista Uncut").
   - Hashtags: os 3 gêneros do JSON em minúsculas, sem acento, espaço, hífen nem barra.
     O `&` vira `n`. Exemplos: `Post-punk Revival` vira `#postpunkrevival`, `R&B` vira `#rnb`.
   - As linhas 4 e 5 são fixas.
   Pronto quando a legenda tem as 5 linhas e a frase tem fonte no texto do post.

6. **Montar o JSON** em `scripts/posts/<slug>.json`, no formato de `scripts/posts/example.json`.
   Grave a legenda no campo `"social"`, com `\n` entre as linhas. O `new-post.js` ignora esse campo.
   Rode `node scripts/new-post.js scripts/posts/<slug>.json --dry-run`.
   Pronto quando o dry-run termina com "nada foi gravado".

7. **Pedir aprovação.** Mostre a tabela de metadados com as fontes, o texto completo, a legenda,
   os trechos do texto sem fonte direta e os trechos que tocam vida pessoal do artista.
   Pergunte também se o usuário quer o vídeo de stories do passo 9.
   Espere o ok do usuário.

8. **Criar.** Rode `node scripts/new-post.js scripts/posts/<slug>.json`. O post nasce como rascunho;
   `--publish` só a pedido do usuário. Pronto quando `node scripts/review-posts.js <slug>` mostra 0 erro.

9. **Gerar o vídeo de stories.** Faça este passo só se o usuário disse sim no passo 7.
   O vídeo tem 720x1280 e 60 s: o clipe do `youtubeId` recortado na vertical, com o cartão do player
   do site por cima, no estilo liquid glass (`BackgroundPlayerCard` do omni-next), sem os botões.
   O cartão mostra o logo do Omni no topo, ao centro, no lugar do botão de recolher; a capa,
   a faixa, o artista e a barra de progresso, que vai de 0:00 até a duração do vídeo.
   A fonte é a Jost, a mesma do site.
   Precisa de ffmpeg, yt-dlp (`brew install yt-dlp`) e Pillow. O script baixa a Jost do Google Fonts.
   Se o `youtubeId` não tiver imagem em movimento, use o modo `--vortex` do item 4. Exemplos de vídeo
   sem imagem em movimento: o áudio do canal "Topic" e o "Official Audio" com a capa parada.
   1. Rode `python3 scripts/story-video.py scripts/posts/<slug>.json --analyze`.
      O script sugere o início do trecho: 2 s antes do primeiro pico de volume, em geral o refrão.
   2. Rode `python3 scripts/story-video.py scripts/posts/<slug>.json --start <segundo>`.
      O vídeo sai em `~/Downloads/<slug>-story.mp4`.
   3. Extraia um quadro do vídeo com o ffmpeg e abra a imagem para conferir o cartão.
   4. Modo `--vortex`: rode `python3 scripts/story-video.py scripts/posts/<slug>.json --vortex`.
      O fundo é a animação de fundo do site (`GilmoreVortex`), com a cor do `youtubeId` e o pulso do `bpm`.
      O vídeo sai sem áudio, e esse modo dispensa os itens 1 e 2. Precisa também de numpy.
      A geração leva cerca de 3 minutos.
   Pronto quando o cartão mostra a capa, a faixa e o artista certos.
   Informe ao usuário o caminho do vídeo. Com clipe, informe também o trecho usado, com minuto inicial e final.

Post existente usa a skill `omni-revisar-post`.
