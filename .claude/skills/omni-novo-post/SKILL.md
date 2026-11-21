---
name: omni-novo-post
description: Cria post novo no Omni a partir de artista, música e álbum. Gatilhos - "novo post", "postar a música X".
---

# Novo post

O script grava no banco de **produção**. Antes de rodar, leia os gotchas 2 a 4 do CLAUDE.md.

Cada dado do post tem uma **fonte** que você consultou. Guarde a fonte de cada dado para o passo 6.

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

5. **Montar o JSON** em `scripts/posts/<slug>.json`, no formato de `scripts/posts/example.json`.
   Rode `node scripts/new-post.js scripts/posts/<slug>.json --dry-run`.
   Pronto quando o dry-run termina com "nada foi gravado".

6. **Pedir aprovação.** Mostre a tabela de metadados com as fontes, o texto completo, os trechos
   do texto sem fonte direta e os trechos que tocam vida pessoal do artista. Espere o ok do usuário.

7. **Criar.** Rode `node scripts/new-post.js scripts/posts/<slug>.json`. O post nasce como rascunho;
   `--publish` só a pedido do usuário. Pronto quando `node scripts/review-posts.js <slug>` mostra 0 erro.

Post existente usa a skill `omni-revisar-post`.
