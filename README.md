# Arquivo RamonMods

Catálogo pessoal de filmes, séries e animes — capas, temporadas, episódios, elenco e progresso.

- Site: https://ramonmods.pages.dev/
- Visual: shell e home do opencode (MIT), com CSS próprio para o catálogo.
- Dados: `data/animes.json`.
- Progresso: salvo no `localStorage` do navegador; botão **Exportar progresso** gera um JSON.
- Status: verde = assistido, laranja = em andamento, vermelho = não começou.

## Estrutura

```
index.html             home e dossiê (SPA por hash)
404.html               página de erro
data/animes.json       títulos, temporadas, episódios, elenco
assets/app.js          busca, filtros, dossiê, progresso e dialog
assets/opencode/       shell.css e home.css do opencode
assets/catalog.css     base do catálogo
assets/arquivo.css     cards, capas e status
assets/dossie.css      dossiê, elenco e episódios
assets/ui.css          dialog, toast e responsividade
assets/covers/         capas dos títulos
assets/fonts/          Inter e OpenMono
_headers               CSP e cache do Cloudflare Pages
tools/serve.js         servidor local de teste
```

## Rodar local

```sh
node tools/serve.js . 4173
```

Abrir `http://127.0.0.1:4173/`.

## Deploy

```sh
npx wrangler pages deploy . --project-name ramonmods --branch=main --commit-dirty=true
```

## Adicionar um título

Use o botão **+ Adicionar título** no catálogo. Para dados completos (sinopse, elenco, capa e episódios reais), edite `data/animes.json`:

```json
{
  "id": "meu-titulo",
  "type": "serie",
  "title": "Meu título",
  "year": 2024,
  "studio": "Estúdio",
  "genres": ["Drama"],
  "synopsis": "Sinopse em português.",
  "cover": "assets/covers/meu-titulo.jpg",
  "cast": [{ "name": "Personagem", "va": "Ator" }],
  "seasons": [
    {
      "id": "t1",
      "title": "Temporada 1",
      "episodes": [
        { "n": 1, "title": "Episódio 1", "aired": "2024-01-01", "watched": false, "duration": 45 }
      ]
    }
  ],
  "specials": []
}
```

`type` aceita `anime`, `serie` ou `filme`. Filmes podem usar `runtime` em minutos e um único episódio.
