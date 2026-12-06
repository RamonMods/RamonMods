# Arquivo RamonMods

Catálogo pessoal de filmes, séries e animes — capas, temporadas, episódios, elenco e progresso.

- Site: https://ramonmods.pages.dev/
- Visual: shell e home do opencode (MIT), com CSS próprio para o catálogo.
- Dados: `data/animes.json`.
- Guia completo: `data/guia-attack-on-titan.json`, aberto em `#/guia/attack-on-titan` (spoilers de todas as temporadas).
- Progresso: salvo no `localStorage` do navegador.
- Status: verde = assistido, laranja = em andamento, vermelho = não começou.

## O que tem no arquivo

Um dossiê por título, com tudo que importa para acompanhar a maratona.

- **Capas e fotos** — cada título tem capa, ano, estúdio e sinopse em português.
- **Temporadas e episódios** — séries e animes com todos os episódios; filmes com a duração exata.
- **Elenco** — personagens com dubladores japoneses ou atores e seus papéis.
- **Progresso por episódio** — marque e desmarque cada episódio; o total e o status mudam na hora.
- **Status automático** — verde com 100%, laranja entre 1% e 99%, vermelho com 0%.
- **Filmes, séries e animes** — um só arquivo para os três tipos, com filtro por tipo no catálogo.

## Como funciona o progresso

O arquivo é local: fica salvo neste navegador. Nenhuma conta, nenhum servidor, nenhum episódio perdido.

1. **Abra o dossiê** — clique em qualquer título do catálogo para ver capa, sinopse, ficha técnica, elenco e todos os episódios.
2. **Marque os episódios** — cada checkbox salva o progresso no `localStorage` deste navegador. Pode marcar tudo, desmarcar ou voltar episódio por episódio.
3. **Veja o status** — o cartão e o dossiê mudam de cor sozinhos: verde para 100%, laranja para parcial e vermelho para zero episódios vistos.

Episódios ainda não lançados entram na conta como pendentes. Por isso uma temporada com episódios futuros não fica verde: ela continua em andamento até o último episódio ir ao ar e ser marcado.

## Ficha técnica

Números, estúdios, gêneros e anos do que já entrou no arquivo.

| Item | Valor |
| --- | --- |
| Títulos | 2 (1 anime, 1 série) |
| Episódios | 116 (112 lançados + 4 em breve) |
| Temporadas | 9 |
| Personagens | 24 |
| Tempo de tela | 54 h 13 min |
| Assistidos | 1 |
| Estúdios | WIT Studio · MAPPA, Showtime · Paramount+ |
| Gêneros | Ação, Crime, Drama, Fantasia sombria, Mistério, Suspense |
| Anos | 2013–2026 |

## Sobre o arquivo

O arquivo reúne 2 títulos (1 anime, 1 série), 116 episódios e 9 temporadas, com progresso salvo no navegador.

Os dados ficam em `data/animes.json`. O progresso e os títulos adicionados ficam neste navegador. O código do site fica no [repositório RamonMods](https://github.com/RamonMods/RamonMods).

## Repositório

O código deste arquivo é aberto. Sem build, sem banco de dados, sem conta para usar.

| Item | Valor |
| --- | --- |
| Repositório | [RamonMods/RamonMods](https://github.com/RamonMods/RamonMods) |
| Stack | HTML, CSS e JavaScript puro |
| Dados | `data/animes.json` |
| Progresso | Salvo neste navegador |
| Hospedagem | Cloudflare Pages |
| Licença | Uso pessoal |

## Estrutura

```
index.html             home e dossiê (SPA por hash)
404.html               página de erro
data/animes.json       títulos, temporadas, episódios, elenco
data/guia-*.json       guia completo com spoilers
assets/app.js          busca, filtros, dossiê, progresso, dialog e guia
assets/opencode/       shell.css e home.css do opencode
assets/catalog.css     base do catálogo
assets/arquivo.css     cards, capas, status e ficha do repositório
assets/dossie.css      dossiê, elenco e episódios
assets/guia.css        guia completo (muralhas, facções, titãs e busca)
assets/ui.css          dialog, toast e responsividade
assets/covers/         capas dos títulos
assets/fonts/          Inter e OpenMono
_headers               CSP e cache do Cloudflare Pages
```

## Deploy

```sh
npx wrangler pages deploy . --project-name ramonmods --branch=main --commit-dirty=true
```

## Adicionar um título

Para adicionar um título, edite `data/animes.json` com o registro completo (sinopse, elenco, capa e episódios reais):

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

`type` aceita `anime`, `serie` ou `filme`. Filmes podem usar `runtime` em minutos e um único episódio. Episódios futuros usam `"upcoming": true` e aparecem com data, imagem e selo "EM BREVE" sem contar como assistidos.
