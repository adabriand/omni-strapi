---
name: omni-relembre
description: Monta a edição semanal do Relembre, o carrossel de domingo do @omnimusics que resgata 5 faixas antigas do acervo. Gatilhos - "relembre", "carrossel de domingo".
---

# Relembre

O Relembre é um carrossel do Instagram @omnimusics que sai aos domingos. Cada edição tem 7 itens:
a capa animada, 5 slides de faixas antigas do acervo e um slide final com a pergunta.
O usuário põe o áudio de cada faixa no app do Instagram ou do TikTok.

Os scripts de seleção e de slides só leem o banco de **produção**, com uma conexão. O único que
grava é o `relembre-playlist.js` (passo 7), e ele grava a playlist como rascunho. Nada é publicado
nem agendado sem a aprovação explícita do usuário para o texto e as imagens finais.

A pasta `scripts/relembre/` guarda um JSON por edição. Ela é o registro das faixas já usadas:
o script de seleção recusa uma faixa que já está lá. Se o usuário desistir de uma edição antes de
publicar, apague o JSON dela.

## Passos

1. **Escolher as faixas.**
   A nova edição é a seguinte à do último `scripts/relembre/relembre-<N>.json`.
   Rode `node scripts/relembre-candidatas.js`. O cabeçalho do script tem as regras de seleção.
   Escolha 5 faixas que também variem de época.
   Rode `node scripts/relembre-candidatas.js --edition <N> <5 slugs>`.
   Se o script recusar, troque a faixa que ele apontar e rode de novo.
   Mostre ao usuário artista, faixa, ano, gêneros e data de entrada no acervo de cada uma.
   Se o usuário trocar alguma faixa, rode de novo com `--force`.
   Pronto quando o script grava o JSON e o usuário aprova as 5 faixas.

2. **Escrever a frase de cada faixa** no campo `"line"` do JSON.
   O `--edition` mostra o texto do post de cada faixa: use só fatos desse texto.
   A frase cabe em até 3 linhas no cartão, cerca de 100 caracteres.
   Tom sóbrio e factual, como no texto do post: sem piada, metáfora nem frase de efeito.
   A frase fala da música. Vida pessoal sensível do artista fica fora.
   As frases de `scripts/relembre/relembre-1.json` foram aprovadas e servem de exemplo.
   Pronto quando cada frase tem o trecho do post que a sustenta.

3. **Conferir o @ de cada artista** no campo `"captionArtist"` do JSON.
   Tire o @ do link de Instagram no site oficial do artista ou da gravadora:
   `curl -sL <site> | grep -oiE 'instagram\.com/[A-Za-z0-9_.]+'`.
   Resultado de busca na web não confirma o @. O Beach House, por exemplo, usa `@beaccchhoussse`.
   Faixa com mais de um artista leva um @ por artista confirmado: `"@nas, @mslaurynhill"`.
   Sem @ confirmado, deixe o campo vazio: a legenda usa o nome do artista, sem @.
   Pronto quando cada `"captionArtist"` tem o @ com o site de origem, ou está vazio.

4. **Gerar os slides e a legenda.**
   Rode `python3 scripts/relembre-slides.py scripts/relembre/relembre-<N>.json`.
   Os arquivos saem em `~/Downloads/omni/relembre/relembre-<N>/`: os 6 slides e a `relembre-<N>-legenda.txt`.
   Não passe `--out`: toda edição fica nessa pasta.
   Se uma frase passar de 3 linhas, o script para com erro: encurte a frase e rode de novo.
   Abra o slide final e uma folha com os 5 slides das faixas.
   Pronto quando cada slide mostra a capa, a faixa, o artista e a frase certos.

5. **Atualizar a capa animada.**
   A capa é o artefato Motion de slug `06bd4876-3d40-4a5b-8d22-8bdd219fdc8d`
   (https://claude.ai/artifact/1qGYp6xh795cBqjpokbQ92).
   Com `db_str_replace`, troque `EDIÇÃO #<N-1>` por `EDIÇÃO #<N>` nos documentos
   `modules/scene-capa.js` e `modules/scenes.json`.
   O usuário exporta o MP4 na página do artefato: 10 s, 1080x1350, sem som.
   Peça ao usuário para salvar o MP4 em `~/Downloads/omni/relembre/relembre-<N>/`.
   Pronto quando `db_get` mostra `EDIÇÃO #<N>` nos dois documentos.

6. **Pedir aprovação.** Mostre ao usuário:
   - as 5 faixas, na ordem dos slides;
   - cada frase, com o trecho do post que a sustenta;
   - cada @, com o site de origem, e os artistas que ficaram sem @;
   - a legenda completa;
   - a pasta dos slides e o link da capa animada.
   Pronto quando o usuário aprova o texto e as imagens. Quem publica é o usuário.
   Depois da publicação, sugira um Story que reposte o carrossel com uma enquete simples.

7. **Criar a playlist do site.**
   Só faça este passo se o content type Playlist já estiver em produção.
   Sem ele, o script para com erro e não grava nada.
   Rode `node scripts/relembre-playlist.js scripts/relembre/relembre-<N>.json --dry-run`.
   Se a lista de faixas estiver certa, rode o mesmo comando sem `--dry-run`.
   O script cria a playlist `relembre-<N>` como rascunho, com as faixas na ordem dos slides.
   O usuário publica a playlist no admin do Strapi no domingo, junto com o carrossel.
   A home mostra a playlist publicada mais recente até 60 s depois.
   Pronto quando o script mostra "Criada" e o id da playlist.
