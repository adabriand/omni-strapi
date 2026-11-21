---
name: omni-revisar-post
description: Revisa e padroniza post já existente do Omni. Gatilhos - "revisar post", "revisar os rascunhos", post de outro colaborador.
---

# Revisar post

Os scripts gravam no banco de **produção**. Antes de rodar, leia os gotchas 2 a 4 do CLAUDE.md.

**Texto do colaborador: só correção de padrão.** O revisor tem autonomia para corrigir o texto de
outro autor, mas não reescreve o conteúdo. Corrija só o que o achado `TEXTO` aponta e erro objetivo:
- nome de artista, música, álbum e pessoas em itálico (`*Nome*`);
- a música citada no 2º parágrafo, com o nome como está no post;
- ortografia, acentuação e grafia de nomes próprios.

Mantenha as frases, a ordem, as opiniões e o tom do autor. A mudança mínima resolve o achado.
Se o achado pedir reescrita (ex.: parágrafo a mais, música só no 1º parágrafo), não corrija:
leve ao usuário, que fala com o autor.

Em post do próprio revisor (admin 1, ou `--as "Nome"`), o texto pode ser reescrito.
Nesse caso, siga o tom da skill `omni-novo-post`: sem piada, metáfora nem frase curta de efeito,
e o texto termina numa frase factual com fonte.

## Passos

1. **Auditar.** Rode `node scripts/review-posts.js <id|slug> --online --export`. Sem argumento,
   o script audita todos os rascunhos. Outros filtros estão no cabeçalho do script.
   Pronto quando cada post tem a lista de achados e o JSON em `scripts/posts/<slug>.json`.

2. **Investigar cada ERRO e AVISO** numa fonte externa:
   - Álbum ou ano: confirme na Apple (a linha `INFO` traz o que o iTunes devolveu).
   - Capa: baixe a atual e a do iTunes e abra as duas imagens. Elas devem ter a mesma arte.
     Se o iTunes não achar o álbum, peça ao usuário a URL da capa no Apple Music
     (botão direito na capa > copiar endereço).
   - BPM: songbpm.com. Gêneros: `node scripts/review-posts.js --genres`.
   - Slug: troque só em rascunho, porque post publicado perde a URL.
   Pronto quando cada ERRO e AVISO tem uma correção com fonte, ou uma justificativa para ficar como está.

3. **Editar o JSON** só nos campos a corrigir. Para trocar a capa, adicione `"cover": "<url>"`.
   Para corrigir o texto, edite `body`: um item por parágrafo, itálico entre `*asteriscos*`.

4. **Simular.** Rode `node scripts/update-post.js scripts/posts/<slug>.json --dry-run`.
   Se o JSON muda o texto de outro autor, acrescente `--edit-text`.
   Mostre ao usuário o diff, os parágrafos antes e depois, os achados `TEXTO` não corrigidos
   e as fontes. Espere a aprovação.

5. **Aplicar.** Rode o mesmo comando sem `--dry-run`. Use `--publish` só a pedido do usuário.
   Pronto quando `node scripts/review-posts.js <id>` mostra 0 erro.

Post novo usa a skill `omni-novo-post`.
