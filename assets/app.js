/* Arquivo de filmes, séries e animes — comportamento em JS puro.
   Depende de data/animes.json servido por HTTP. */
(() => {
  "use strict";

  const site = document.querySelector("[data-site]");
  if (!site) return;

  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

  const STATUS = {
    seen: "Assistido",
    watching: "Em andamento",
    unseen: "Não comecei"
  };

  const TIPOS = {
    anime: "Anime",
    serie: "Série",
    filme: "Filme"
  };

  const PAGINA = 24;
  const STORAGE = {
    custom: "rm:custom-animes:v1",
    overrides: "rm:watched-overrides:v1"
  };

  const estado = {
    animes: [],
    base: [],
    custom: [],
    overrides: {},
    status: "all",
    tipo: "all",
    genero: "all",
    q: "",
    visiveis: PAGINA,
    carregando: true,
    erro: null
  };

  let observadorSecoes = null;
  let ultimoRender = { chave: null, quantidade: 0 };
  let timerBusca = null;
  let detalheLigado = false;
  let carrosselLigado = false;

  /* ---------------- utilidades ---------------- */
  const normalizarTexto = (s) =>
    String(s ?? "")
      .toLowerCase()
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/[-_]+/g, " ")
      .trim();

  const slug = (s) => normalizarTexto(s).replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");

  function escapar(texto) {
    return String(texto ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function lerJSON(chave, fallback) {
    try {
      const raw = localStorage.getItem(chave);
      return raw ? JSON.parse(raw) : fallback;
    } catch {
      return fallback;
    }
  }

  function salvarJSON(chave, valor) {
    try {
      localStorage.setItem(chave, JSON.stringify(valor));
    } catch {
      toast("Não consegui salvar neste navegador");
    }
  }

  function formatarData(iso) {
    if (!iso) return "";
    const [ano, mes, dia] = String(iso).split("-");
    if (!ano || !mes || !dia) return "";
    return `${dia}/${mes}/${ano}`;
  }

  function formatarMinutos(min) {
    const total = Math.max(0, Math.round(Number(min) || 0));
    if (!total) return "0 min";
    const h = Math.floor(total / 60);
    const m = total % 60;
    if (!h) return `${m} min`;
    return m ? `${h} h ${m} min` : `${h} h`;
  }

  function iniciais(titulo) {
    return (
      String(titulo || "?")
        .split(/\s+/)
        .filter(Boolean)
        .slice(0, 2)
        .map((parte) => parte[0])
        .join("")
        .toUpperCase() || "?"
    );
  }

  function anoLabel(anime) {
    if (!anime.year) return "";
    return anime.yearEnd && anime.yearEnd !== anime.year
      ? `${anime.year}—${anime.yearEnd}`
      : String(anime.year);
  }

  function capaSegura(url) {
    const c = String(url || "").trim();
    if (!c) return "";
    if (/^https?:\/\//i.test(c)) return c;
    if (/^data:image\//i.test(c)) return c;
    if (/^(?:\.\/)?(?:assets\/)?[\w./%\-]+\.(?:jpg|jpeg|png|webp|avif|gif|svg)(?:\?.*)?$/i.test(c)) return c;
    return "";
  }

  function tipoDe(anime) {
    return TIPOS[anime.type] ? anime.type : "anime";
  }

  function chaveEpisodio(anime, seasonId, n) {
    return `${anime.id}:${seasonId}:${n}`;
  }

  function episodiosDe(anime) {
    const lista = [];
    for (const season of anime.seasons || []) {
      for (const ep of season.episodes || []) {
        lista.push({ ...ep, _seasonId: season.id, _seasonTitle: season.title });
      }
    }
    for (const ep of anime.specials || []) {
      lista.push({ ...ep, _seasonId: "specials", _seasonTitle: "Especiais" });
    }
    return lista;
  }

  function progresso(anime) {
    const eps = episodiosDe(anime);
    const total = eps.length;
    const vistos = eps.filter((ep) => ep.watched).length;
    const pct = total ? Math.round((vistos / total) * 100) : 0;
    return { vistos, total, pct };
  }

  function statusDe(anime) {
    const { vistos, total } = progresso(anime);
    if (!total || vistos === 0) return "unseen";
    if (vistos === total) return "seen";
    return "watching";
  }

  function generoSlugs(anime) {
    return (anime.genres || []).map(slug).filter(Boolean);
  }

  function duracaoTotal(anime) {
    return episodiosDe(anime).reduce(
      (soma, ep) => soma + (Number(ep.duration) || (tipoDe(anime) === "filme" ? 0 : 24)),
      0
    );
  }

  function estatisticas() {
    const itens = estado.animes;
    let eps = 0;
    let temporadas = 0;
    let minutos = 0;
    let personagens = 0;
    for (const anime of itens) {
      const lista = episodiosDe(anime);
      eps += lista.length;
      temporadas += (anime.seasons || []).length;
      minutos += duracaoTotal(anime);
      personagens += (anime.cast || []).length;
    }
    return {
      itens: itens.length,
      eps,
      temporadas,
      minutos,
      personagens,
      vistos: itens.filter((anime) => statusDe(anime) === "seen").length
    };
  }

  function topGeneros(limite) {
    const mapa = new Map();
    for (const anime of estado.animes) {
      for (const genero of anime.genres || []) {
        const s = slug(genero);
        if (!s) continue;
        const atual = mapa.get(s) || { label: genero, count: 0 };
        atual.count += 1;
        mapa.set(s, atual);
      }
    }
    return [...mapa.entries()]
      .map(([chave, info]) => ({ slug: chave, label: info.label, count: info.count }))
      .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label, "pt-BR"))
      .slice(0, limite);
  }

  function aplicarOverrides(anime) {
    for (const season of anime.seasons || []) {
      for (const ep of season.episodes || []) {
        const chave = chaveEpisodio(anime, season.id, ep.n);
        if (Object.prototype.hasOwnProperty.call(estado.overrides, chave)) {
          ep.watched = Boolean(estado.overrides[chave]);
        }
      }
    }
    for (const ep of anime.specials || []) {
      const chave = chaveEpisodio(anime, "specials", ep.n);
      if (Object.prototype.hasOwnProperty.call(estado.overrides, chave)) {
        ep.watched = Boolean(estado.overrides[chave]);
      }
    }
  }

  function normalizarItem(item, custom = false) {
    if (!item || typeof item !== "object") return item;
    if (custom) item.custom = true;
    if (!item.id) item.id = `${slug(item.title || "item")}-${Date.now().toString(36)}`;
    if (!TIPOS[item.type]) item.type = "anime";
    if (!Array.isArray(item.genres)) item.genres = [];
    if (!Array.isArray(item.cast)) item.cast = [];
    if (!Array.isArray(item.seasons)) item.seasons = [];
    if (!Array.isArray(item.specials)) item.specials = [];

    if (item.type === "filme") {
      const temEpisodio = item.seasons.some((season) => (season.episodes || []).length);
      if (!temEpisodio) {
        item.seasons = [{
          id: "filme",
          title: "Filme",
          episodes: [{
            n: 1,
            title: item.title || "Filme",
            aired: null,
            watched: Boolean(item.watched),
            duration: Number(item.runtime) || 0
          }]
        }];
      }
      item.totalEpisodes = 1;
    } else if (!item.seasons.length) {
      const total = Math.max(1, Math.min(2000, Number(item.totalEpisodes) || 12));
      item.seasons = [{
        id: "t1",
        title: "Temporada 1",
        episodes: Array.from({ length: total }, (_, i) => ({
          n: i + 1,
          title: `Episódio ${i + 1}`,
          aired: null,
          watched: false,
          duration: 24
        }))
      }];
      item.totalEpisodes = total;
    }

    for (const season of item.seasons) {
      if (!season.id) season.id = slug(season.title || "temporada");
      if (!Array.isArray(season.episodes)) season.episodes = [];
      for (const ep of season.episodes) {
        if (typeof ep.watched !== "boolean") ep.watched = false;
        if (!ep.duration) ep.duration = item.type === "filme" ? (Number(item.runtime) || 0) : 24;
      }
    }
    for (const ep of item.specials) {
      if (typeof ep.watched !== "boolean") ep.watched = false;
      if (!ep.duration) ep.duration = 24;
    }
    return item;
  }

  function todosAnimes() {
    return [...estado.base, ...estado.custom];
  }

  /* ---------------- tema ---------------- */
  const THEMES = ["system", "light", "dark"];
  const THEME_LABEL = { system: "Tema do sistema", light: "Tema claro", dark: "Tema escuro" };

  function lerTemaSalvo() {
    try {
      return localStorage.getItem("opencode-theme");
    } catch {
      return null;
    }
  }

  function temaAtual() {
    const q = new URLSearchParams(location.search).get("tema");
    if (THEMES.includes(q)) return q;
    const t = lerTemaSalvo();
    return THEMES.includes(t) ? t : "system";
  }

  function aplicarTema(t, persistir = true) {
    site.dataset.theme = t;
    if (persistir) {
      try {
        localStorage.setItem("opencode-theme", t);
      } catch {
        /* armazenamento bloqueado */
      }
    }
    document.querySelectorAll('meta[name="theme-color"]').forEach((m) => {
      const escuro = t === "dark" || (t !== "light" && m.media.includes("dark"));
      m.content = escuro ? "#0c0c0c" : "#fbfbfb";
    });
    const toggle = $("[data-component='theme-toggle'] [data-slot='cycle']");
    if (toggle) {
      const proximo = THEMES[(THEMES.indexOf(t) + 1) % THEMES.length];
      toggle.setAttribute("aria-label", `${THEME_LABEL[t]}. Mudar para ${THEME_LABEL[proximo].toLowerCase()}`);
      $$("[data-slot='icon']", toggle).forEach((el, i) => {
        if (i === THEMES.indexOf(t)) el.setAttribute("data-current", "");
        else el.removeAttribute("data-current");
      });
    }
  }

  function ligarTema() {
    const toggle = $("[data-component='theme-toggle'] [data-slot='cycle']");
    if (toggle) {
      toggle.addEventListener("click", () => {
        const atual = THEMES.includes(site.dataset.theme) ? site.dataset.theme : temaAtual();
        aplicarTema(THEMES[(THEMES.indexOf(atual) + 1) % THEMES.length]);
      });
    }
    aplicarTema(temaAtual(), false);
  }

  /* ---------------- menu mobile ---------------- */
  function ligarMenu() {
    const botao = $("[data-component='menu-toggle']");
    const sheet = $("#site-menu");
    if (!botao || !sheet) return;

    const frame = $("main");
    const footer = $("footer");
    const skip = $("[data-component='skip-link']");
    const topbarLogo = $("[data-component='topbar'] [data-slot='logo']");
    const topbarGithub = $("[data-component='topbar'] [data-component='github-link']");
    const foraDoPainel = [frame, footer, skip, topbarLogo, topbarGithub].filter(Boolean);

    function abrir(aberto, devolverFoco = false) {
      botao.setAttribute("aria-expanded", String(aberto));
      botao.setAttribute("aria-label", aberto ? "Fechar menu" : "Abrir menu");
      if (aberto) {
        sheet.setAttribute("data-open", "");
        document.documentElement.style.overflow = "hidden";
        foraDoPainel.forEach((el) => el.setAttribute("inert", ""));
        const primeiro = sheet.querySelector("a");
        if (primeiro) primeiro.focus();
      } else {
        sheet.removeAttribute("data-open");
        document.documentElement.style.overflow = "";
        foraDoPainel.forEach((el) => el.removeAttribute("inert"));
        if (devolverFoco) botao.focus();
      }
    }

    botao.addEventListener("click", () => abrir(botao.getAttribute("aria-expanded") !== "true"));
    sheet.addEventListener("click", (e) => {
      if (e.target.closest("a")) {
        abrir(false);
        return;
      }
      if (!e.target.closest('[data-slot="panel"]')) abrir(false, true);
    });
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape" && botao.getAttribute("aria-expanded") === "true") {
        abrir(false, true);
        return;
      }
      if (e.key !== "Tab" || botao.getAttribute("aria-expanded") !== "true") return;
      const focaveis = $$(
        'a[href], button:not([disabled]), input:not([disabled]), [tabindex]:not([tabindex="-1"])',
        sheet
      ).filter((el) => el.offsetParent !== null);
      if (!focaveis.length) return;
      const primeiro = focaveis[0];
      const ultimo = focaveis[focaveis.length - 1];
      if (e.shiftKey && document.activeElement === primeiro) {
        e.preventDefault();
        ultimo.focus();
      } else if (!e.shiftKey && document.activeElement === ultimo) {
        e.preventDefault();
        primeiro.focus();
      }
    });
    window.matchMedia("(min-width: 60rem)").addEventListener("change", (e) => {
      if (e.matches) abrir(false, true);
    });
  }

  /* ---------------- navegação ---------------- */
  const movimento = () =>
    window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth";

  function definirAtivo(id) {
    $$('[data-component="nav"] a[href^="#"], [data-component="site-menu-sheet"] a[href^="#"]').forEach((link) => {
      const href = link.getAttribute("href") || "";
      if (href === `#${id}` || href.startsWith(`#${id}?`) || href.startsWith(`#${id}/`)) {
        link.setAttribute("aria-current", "location");
      } else {
        link.removeAttribute("aria-current");
      }
    });
  }

  function ligarScrollspy() {
    const secoes = ["catalogo", "como-funciona", "ficha"]
      .map((id) => document.getElementById(id))
      .filter(Boolean);
    if (!secoes.length || typeof IntersectionObserver !== "function") return;
    const ativas = new Set();
    observadorSecoes = new IntersectionObserver(
      (entradas) => {
        entradas.forEach((entrada) => {
          if (entrada.isIntersecting) ativas.add(entrada.target.id);
          else ativas.delete(entrada.target.id);
        });
        const secao = secoes.find((s) => ativas.has(s.id));
        if (secao) definirAtivo(secao.id);
      },
      { rootMargin: "-40% 0px -55% 0px", threshold: 0 }
    );
    secoes.forEach((secao) => observadorSecoes.observe(secao));
  }

  function aplicarQuery(query) {
    const params = new URLSearchParams(query || "");
    const status = params.get("status");
    const tipo = params.get("tipo");
    const genero = params.get("genero");
    const q = params.get("q");
    if (status && (status === "all" || Object.hasOwn(STATUS, status))) estado.status = status;
    if (tipo && (tipo === "all" || Object.hasOwn(TIPOS, tipo))) estado.tipo = tipo;
    if (genero) estado.genero = genero === "all" ? "all" : slug(genero);
    if (q !== null) {
      estado.q = q;
      const input = $("#catalog-search");
      if (input) input.value = q;
    }
    estado.visiveis = PAGINA;
  }

  function navegarPara(hash) {
    const raw = String(hash || "").replace(/^#/, "");
    if (!raw) return false;
    const [rota, query] = raw.split("?");

    if (rota === "catalogo") {
      estado.status = "all";
      estado.tipo = "all";
      estado.genero = "all";
      estado.q = "";
      const input = $("#catalog-search");
      if (input) input.value = "";
      if (query) aplicarQuery(query);
      renderCartoes();
      definirAtivo("catalogo");
      const destino = document.getElementById("catalogo");
      if (destino) {
        destino.scrollIntoView({ behavior: movimento(), block: "start" });
        const alvo = destino.querySelector("h2") || destino;
        if (!alvo.hasAttribute("tabindex")) alvo.setAttribute("tabindex", "-1");
        alvo.focus({ preventScroll: true });
      }
      const novoHash = `#catalogo${query ? `?${query}` : ""}`;
      history.replaceState(null, "", location.pathname + location.search + novoHash);
      return true;
    }

    if (rota === "ficha" || rota === "como-funciona") {
      definirAtivo(rota);
      const destino = document.getElementById(rota);
      if (destino) {
        destino.scrollIntoView({ behavior: movimento(), block: "start" });
        const alvo = destino.querySelector("h2") || destino;
        if (!alvo.hasAttribute("tabindex")) alvo.setAttribute("tabindex", "-1");
        alvo.focus({ preventScroll: true });
      }
      history.replaceState(null, "", `${location.pathname}${location.search}#${rota}`);
      return true;
    }

    return false;
  }

  function ligarNavegacao() {
    document.addEventListener("click", (e) => {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const link = e.target.closest('a[href^="#"]');
      if (!link) return;
      if (link.getAttribute("data-component") === "skip-link") return;
      const href = link.getAttribute("href");
      if (!href || href === "#") return;
      if (href.startsWith("#/")) return;
      e.preventDefault();
      navegarPara(href);
    });
  }

  /* ---------------- dados ---------------- */
  async function carregarDados() {
    estado.carregando = true;
    estado.erro = null;
    renderCartoes();

    try {
      const resposta = await fetch("/data/animes.json", { cache: "no-store" });
      if (!resposta.ok) throw new Error(`HTTP ${resposta.status}`);
      const dados = await resposta.json();
      if (!dados || !Array.isArray(dados.animes)) throw new Error("formato inesperado");

      estado.base = dados.animes.map((item) => normalizarItem(item, false));
      estado.custom = lerJSON(STORAGE.custom, []).map((item) => normalizarItem(item, true));
      estado.overrides = lerJSON(STORAGE.overrides, {});

      for (const anime of estado.base) aplicarOverrides(anime);

      estado.animes = todosAnimes();
      estado.carregando = false;
      renderTudo();
    } catch (erro) {
      estado.carregando = false;
      estado.erro = erro;
      renderCartoes();
      console.error("Arquivo:", erro);
    }
  }

  /* ---------------- filtros ---------------- */
  function buscar(anime, termo) {
    if (!termo) return true;
    const alvo = normalizarTexto(
      [
        anime.title,
        anime.titleJp,
        anime.titleRomaji,
        anime.titleOriginal,
        anime.studio,
        anime.creator,
        TIPOS[tipoDe(anime)],
        ...(anime.genres || []),
        ...(anime.cast || []).map((p) => `${p.name} ${p.va || ""} ${p.role || ""}`)
      ].join(" ")
    );
    return normalizarTexto(termo)
      .split(/\s+/)
      .filter(Boolean)
      .every((parte) => alvo.includes(parte));
  }

  function filtrar() {
    return estado.animes.filter((anime) => {
      if (estado.status !== "all" && statusDe(anime) !== estado.status) return false;
      if (estado.tipo !== "all" && tipoDe(anime) !== estado.tipo) return false;
      if (estado.genero !== "all" && !generoSlugs(anime).includes(estado.genero)) return false;
      return buscar(anime, estado.q);
    });
  }

  /* ---------------- cards ---------------- */
  function cardHTML(anime) {
    const p = progresso(anime);
    const status = statusDe(anime);
    const tipo = tipoDe(anime);
    const capa = capaSegura(anime.cover);
    const tags = (anime.genres || [])
      .slice(0, 5)
      .map((g) => `<span title="${escapar(g)}">${escapar(g)}</span>`)
      .join("");
    const sinopse = anime.synopsis ? anime.synopsis.split(/(?<=\.)\s/)[0] : "";
    const rotulo = `${anime.title} — ${TIPOS[tipo]}, ${STATUS[status]}, ${p.vistos} de ${p.total} episódios`;
    const coverHTML = capa
      ? `<img src="${escapar(capa)}" alt="" loading="lazy" decoding="async">`
      : `<span class="anime-cover-fallback" aria-hidden="true"><span>${escapar(iniciais(anime.title))}</span></span>`;
    return `<li class="catalog-card anime-card" data-status="${status}" data-tipo="${tipo}" data-genero="${generoSlugs(anime).join(" ")}">
<a href="#/item/${encodeURIComponent(anime.id)}" aria-label="${escapar(rotulo)}">
<div class="anime-cover">${coverHTML}<span class="anime-status status-${status}"><span class="status-dot" aria-hidden="true"></span>${STATUS[status]}</span></div>
<div class="anime-card-body">
<div class="catalog-card-head"><span class="catalog-card-tipo">${TIPOS[tipo]}</span><span class="catalog-card-origem">${escapar(anoLabel(anime))}</span></div>
<h3>${escapar(anime.title)}</h3>
${sinopse ? `<p>${escapar(sinopse)}</p>` : ""}
${tags ? `<div class="catalog-card-tags">${tags}</div>` : ""}
<div class="anime-card-progress"><span class="anime-progress-bar"><span style="width:${p.pct}%"></span></span><span class="anime-progress-text">${p.vistos}/${p.total} ep · ${p.pct}%</span></div>
<div class="catalog-card-meta"><span class="catalog-card-cat">${escapar(anime.studio || "—")}</span><span class="catalog-card-arrow" aria-hidden="true">abrir dossiê →</span></div>
</div>
</a></li>`;
  }

  const skeletonHTML = Array.from({ length: 3 }, () => '<li class="catalog-skeleton" aria-hidden="true"></li>').join("");

  function chaveFiltro() {
    return JSON.stringify([estado.status, estado.tipo, estado.genero, estado.q]);
  }

  function renderCartoes() {
    const grid = $("#catalog-grid");
    const statusEl = $("#catalog-status");
    const more = $("#catalog-more");
    if (!grid) return false;

    if (estado.carregando) {
      grid.setAttribute("aria-busy", "true");
      grid.innerHTML = skeletonHTML;
      if (statusEl) statusEl.textContent = "Carregando arquivo…";
      if (more) more.hidden = true;
      return false;
    }

    if (estado.erro) {
      grid.removeAttribute("aria-busy");
      const dica =
        location.protocol === "file:"
          ? " Abra o site por um servidor HTTP, não por file://."
          : " Verifique sua conexão e tente de novo.";
      grid.innerHTML = `<li class="catalog-empty" role="alert">Não foi possível carregar o arquivo.${dica}</li>`;
      if (statusEl) statusEl.textContent = "Falha ao carregar";
      if (more) more.hidden = true;
      return false;
    }

    grid.removeAttribute("aria-busy");
    const resultado = filtrar();
    const limite = Math.min(estado.visiveis, resultado.length);
    const chave = chaveFiltro();
    const cardsNoGrid = grid.querySelectorAll(".anime-card").length;
    const podeAnexar =
      ultimoRender.chave === chave &&
      ultimoRender.quantidade > 0 &&
      ultimoRender.quantidade === cardsNoGrid &&
      ultimoRender.quantidade <= limite;

    if (!limite) {
      grid.innerHTML = `<li class="catalog-empty">Nenhum título encontrado. Tente outro termo ou limpe os filtros.</li>`;
      ultimoRender = { chave, quantidade: 0 };
    } else if (podeAnexar && limite > ultimoRender.quantidade) {
      grid.insertAdjacentHTML(
        "beforeend",
        resultado.slice(ultimoRender.quantidade, limite).map(cardHTML).join("")
      );
      ultimoRender = { chave, quantidade: limite };
    } else if (!podeAnexar) {
      grid.innerHTML = resultado.slice(0, limite).map(cardHTML).join("");
      ultimoRender = { chave, quantidade: limite };
    }

    if (statusEl) {
      const total = estado.animes.length;
      statusEl.innerHTML =
        resultado.length === total
          ? `<strong>${total}</strong> ${total === 1 ? "título" : "títulos"}`
          : `<strong>${resultado.length}</strong> de ${total} títulos`;
    }

    atualizarContadores();

    const limpar = $("#limpar-filtros");
    if (limpar) {
      limpar.hidden = !(estado.status !== "all" || estado.tipo !== "all" || estado.genero !== "all" || estado.q);
    }

    if (more) {
      more.hidden = resultado.length <= estado.visiveis;
      more.textContent = `Mostrar mais (${Math.max(0, resultado.length - estado.visiveis)})`;
    }

    $$("#filtro-status button").forEach((b) => {
      b.setAttribute("aria-pressed", String(b.dataset.status === estado.status));
    });
    $$("#filtro-tipo button").forEach((b) => {
      b.setAttribute("aria-pressed", String(b.dataset.tipo === estado.tipo));
    });
    $$("#filtro-genero button").forEach((b) => {
      b.setAttribute("aria-pressed", String(b.dataset.genero === estado.genero));
    });
    return true;
  }

  function atualizarContadores() {
    const lista = estado.animes;
    const contagens = {
      all: lista.length,
      seen: lista.filter((a) => statusDe(a) === "seen").length,
      watching: lista.filter((a) => statusDe(a) === "watching").length,
      unseen: lista.filter((a) => statusDe(a) === "unseen").length,
      "tipo-all": lista.length,
      "tipo-anime": lista.filter((a) => tipoDe(a) === "anime").length,
      "tipo-serie": lista.filter((a) => tipoDe(a) === "serie").length,
      "tipo-filme": lista.filter((a) => tipoDe(a) === "filme").length
    };
    $$("[data-count]").forEach((el) => {
      const chave = el.dataset.count;
      if (Object.hasOwn(contagens, chave)) el.textContent = String(contagens[chave]);
    });
  }

  /* ---------------- seções dinâmicas ---------------- */
  function renderHero() {
    const el = $("#hero-stats");
    if (!el) return;
    const s = estatisticas();
    el.textContent = `${s.itens} ${s.itens === 1 ? "título" : "títulos"}, ${s.eps} ${s.eps === 1 ? "episódio" : "episódios"}, ${s.temporadas} ${s.temporadas === 1 ? "temporada" : "temporadas"} e ${s.personagens} ${s.personagens === 1 ? "personagem" : "personagens"}.`;
  }

  function renderLogoWall() {
    const s = estatisticas();
    const longo = $("#logo-wall-label-long");
    const curto = $("#logo-wall-label-short");
    if (longo) longo.innerHTML = `Montado a partir de <span data-slot="number">${s.itens}</span> ${s.itens === 1 ? "título" : "títulos"}`;
    if (curto) curto.innerHTML = `<span data-slot="number">${s.itens}</span> ${s.itens === 1 ? "título" : "títulos"}`;
    const logos = $("#logo-wall-logos");
    if (!logos) return;
    const nomes = [];
    for (const anime of estado.animes.slice(0, 4)) nomes.push(anime.title);
    const estudios = [...new Set(estado.animes.map((a) => a.studio).filter(Boolean))].slice(0, 4);
    nomes.push(...estudios);
    nomes.push(`${s.eps} episódios`);
    logos.innerHTML = nomes
      .map((nome, i) => `<div data-slot="slot" style="--index:${i}"><span data-slot="brand"><span data-slot="mark" data-nome="${escapar(nome)}"></span></span></div>`)
      .join("");
  }

  function renderProdutos() {
    const track = $("#products-track");
    if (!track) return;
    const s = estatisticas();
    const cards = [];
    const capaDe = (predicado) => {
      const item = estado.animes.find((a) => predicado(a) && capaSegura(a.cover));
      return item ? capaSegura(item.cover) : "";
    };
    const capaPadrao = capaDe(() => true);
    const fotoHTML = (capa) =>
      capa ? `<img class="cat-media-img" src="${escapar(capa)}" alt="" loading="lazy" decoding="async">` : "";
    const statusCards = [
      { key: "seen", label: "Assistidos", desc: "Terminados. Verde episódio por episódio.", count: s.vistos, verbo: "assistido" },
      { key: "watching", label: "Em andamento", desc: "Começados, mas ainda incompletos. O status fica laranja até o último episódio.", count: estado.animes.filter((a) => statusDe(a) === "watching").length, verbo: "em andamento" },
      { key: "unseen", label: "Não comecei", desc: "Na fila. Vermelho até você marcar o primeiro episódio.", count: estado.animes.filter((a) => statusDe(a) === "unseen").length, verbo: "na fila" }
    ];
    for (const c of statusCards) {
      const capa = capaDe((a) => statusDe(a) === c.key) || capaPadrao;
      cards.push(`<article data-component="product-card">
<a href="#catalogo?status=${c.key}" data-slot="media" data-product="${c.key}" aria-label="${c.label}"><span class="cat-media cat-media-${c.key}" aria-hidden="true">${fotoHTML(capa)}<span class="cat-media-veil"></span><span class="cat-media-num">${c.count}</span></span></a>
<h3><a href="#catalogo?status=${c.key}">${c.label}</a></h3>
<p>${c.desc}</p>
<a href="#catalogo?status=${c.key}" data-component="site-button">Ver ${c.count} ${c.verbo}</a>
</article>`);
    }
    for (const g of topGeneros(6)) {
      const capa = capaDe((a) => generoSlugs(a).includes(g.slug)) || capaPadrao;
      cards.push(`<article data-component="product-card">
<a href="#catalogo?genero=${encodeURIComponent(g.slug)}" data-slot="media" data-product="${escapar(g.slug)}" aria-label="${escapar(g.label)}"><span class="cat-media cat-media-genero" aria-hidden="true">${fotoHTML(capa)}<span class="cat-media-veil"></span><span class="cat-media-num">${g.count}</span></span></a>
<h3><a href="#catalogo?genero=${encodeURIComponent(g.slug)}">${escapar(g.label)}</a></h3>
<p>Títulos marcados como ${escapar(g.label.toLowerCase())}.</p>
<a href="#catalogo?genero=${encodeURIComponent(g.slug)}" data-component="site-button">Ver ${g.count} ${g.count === 1 ? "título" : "títulos"}</a>
</article>`);
    }
    track.innerHTML = cards.join("");
  }

  function renderGeneros() {
    const wrap = $("#filtro-genero");
    if (!wrap) return;
    const mapa = new Map();
    for (const anime of estado.animes) {
      for (const genero of anime.genres || []) {
        const s = slug(genero);
        if (!s) continue;
        const atual = mapa.get(s) || { label: genero, count: 0 };
        atual.count += 1;
        mapa.set(s, atual);
      }
    }
    const itens = [...mapa.entries()].sort((a, b) => b[1].count - a[1].count || a[1].label.localeCompare(b[1].label, "pt-BR"));
    const botoes = [`<button type="button" data-genero="all" aria-pressed="${estado.genero === "all"}">Todos <span class="catalog-count">${estado.animes.length}</span></button>`];
    for (const [chave, info] of itens) {
      botoes.push(`<button type="button" data-genero="${chave}" aria-pressed="${estado.genero === chave}">${escapar(info.label)} <span class="catalog-count">${info.count}</span></button>`);
    }
    wrap.innerHTML = botoes.join("");
  }

  function renderFicha() {
    const grid = $("#ficha-grid");
    if (!grid) return;
    const s = estatisticas();
    const chips = [
      `${s.itens} ${s.itens === 1 ? "título" : "títulos"}`,
      `${s.eps} ${s.eps === 1 ? "episódio" : "episódios"}`,
      `${s.temporadas} ${s.temporadas === 1 ? "temporada" : "temporadas"}`,
      `${formatarMinutos(s.minutos)} de tela`,
      `${s.vistos} ${s.vistos === 1 ? "assistido" : "assistidos"}`,
      `${s.personagens} ${s.personagens === 1 ? "personagem" : "personagens"}`
    ];
    for (const [tipo, label] of Object.entries(TIPOS)) {
      const n = estado.animes.filter((a) => tipoDe(a) === tipo).length;
      if (n) chips.push(`${n} ${label.toLowerCase()}${n > 1 ? "s" : ""}`);
    }
    const estudios = [...new Set(estado.animes.map((a) => a.studio).filter(Boolean))].slice(0, 6);
    chips.push(...estudios);
    chips.push(...topGeneros(6).map((g) => g.label));
    const anos = [...new Set(estado.animes.map((a) => Number(a.year)).filter(Boolean))].sort((a, b) => a - b);
    if (anos.length) chips.push(anos.length === 1 ? String(anos[0]) : `${anos[0]}—${anos[anos.length - 1]}`);
    grid.innerHTML = chips
      .map((nome) => `<li><span data-slot="brand"><span data-slot="mark"><span data-slot="name">${escapar(nome)}</span></span></span></li>`)
      .join("");
  }

  function renderSobre() {
    const s = estatisticas();
    const texto = $("#sobre-texto");
    if (texto) {
      const tipos = Object.entries(TIPOS)
        .map(([tipo, label]) => {
          const n = estado.animes.filter((a) => tipoDe(a) === tipo).length;
          return n ? `${n} ${n === 1 ? label.toLowerCase() : `${label.toLowerCase()}s`}` : "";
        })
        .filter(Boolean);
      texto.innerHTML = `O arquivo reúne <strong>${s.itens}</strong> ${s.itens === 1 ? "título" : "títulos"}${tipos.length ? ` (${tipos.join(", ")})` : ""}, <strong>${s.eps}</strong> episódios e <strong>${s.temporadas}</strong> temporadas, com progresso salvo no navegador.`;
    }
    const stats = $("#sobre-stats");
    if (stats) {
      stats.innerHTML = `<div><dt>Títulos</dt><dd>${s.itens}</dd></div><div><dt>Episódios</dt><dd>${s.eps}</dd></div><div><dt>Temporadas</dt><dd>${s.temporadas}</dd></div><div><dt>Assistidos</dt><dd>${s.vistos}</dd></div>`;
    }
    const generosEl = $("#sobre-generos");
    if (generosEl) {
      generosEl.innerHTML = topGeneros(8)
        .map((g) => `<li><a href="#catalogo?genero=${encodeURIComponent(g.slug)}" title="${escapar(g.label)}" aria-label="${escapar(g.label)}"><span data-slot="brand"><span class="oss-chip">${escapar(g.label.slice(0, 2).toUpperCase())}</span></span></a></li>`)
        .join("");
    }
  }

  function renderTudo() {
    renderHero();
    renderLogoWall();
    renderProdutos();
    renderGeneros();
    renderFicha();
    renderSobre();
    renderCartoes();
  }

  /* ---------------- dossiê ---------------- */
  function episodioHTML(seasonId, ep, opts = {}) {
    const numero = opts.filme ? "FILME" : opts.especial ? `SP${opts.numeroEspecial ?? ep.n}` : String(ep.n).padStart(2, "0");
    return `<div class="ep-row ${ep.watched ? "is-watched" : ""}" data-ep-row="${escapar(seasonId)}:${ep.n}">
<label class="ep-check-wrap"><input class="ep-check" type="checkbox" ${ep.watched ? "checked" : ""} data-season="${escapar(seasonId)}" data-ep="${ep.n}" aria-label="Marcar ${escapar(ep.title)} como assistido"><span class="ep-tick" aria-hidden="true"><svg viewBox="0 0 16 16"><path d="M3 8.5 6.5 12 13 4.5"/></svg></span></label>
<span class="ep-num ${opts.especial ? "ep-special" : ""}">${numero}</span>
<span class="ep-title">${escapar(ep.title)}</span>
<span class="ep-date">${formatarData(ep.aired)}</span>
</div>`;
  }

  function temporadaHTML(season, aberta = false) {
    const eps = season.episodes || [];
    const especiais = season.id === "specials";
    const vistos = eps.filter((ep) => ep.watched).length;
    return `<details class="season" data-season="${escapar(season.id)}" ${aberta ? "open" : ""}>
<summary>
<span class="season-title">${escapar(season.title)}</span>
<span class="season-count">${eps.length} eps</span>
<span class="season-progress js-season-progress">${vistos}/${eps.length}</span>
</summary>
<div class="season-body">${eps.map((ep, i) => episodioHTML(season.id, ep, { especial: especiais, numeroEspecial: i + 1 })).join("")}</div>
</details>`;
  }

  function detalheHTML(anime) {
    const p = progresso(anime);
    const status = statusDe(anime);
    const tipo = tipoDe(anime);
    const ehFilme = tipo === "filme";
    const normal = (anime.seasons || []).reduce((soma, season) => soma + (season.episodes || []).length, 0);
    const especiais = (anime.specials || []).length;
    const totalLabel = ehFilme
      ? Number(anime.runtime)
        ? `${anime.runtime} min`
        : "Filme"
      : `${normal} episódios${especiais ? ` + ${especiais} especiais` : ""}`;
    const temporadas = [
      ...(anime.seasons || []),
      ...(especiais ? [{ id: "specials", title: "Especiais", episodes: anime.specials }] : [])
    ];
    const generos = (anime.genres || [])
      .map((g) => `<span class="detail-tag">${escapar(g)}</span>`)
      .join("");
    const elenco = (anime.cast || [])
      .map((pessoa) => `<li class="cast-chip"><span class="cast-name">${escapar(pessoa.name)}</span><span class="cast-va">${escapar(pessoa.va || pessoa.role || "")}</span></li>`)
      .join("");
    const capa = capaSegura(anime.cover);
    const poster = capa
      ? `<img src="${escapar(capa)}" alt="Capa de ${escapar(anime.title)}" loading="eager" decoding="async">`
      : `<div class="detail-poster-fallback" aria-hidden="true"><span class="detail-poster-year">${escapar(anoLabel(anime))}</span><span class="detail-poster-num">${p.total}</span><span class="detail-poster-label">${ehFilme ? "minutos" : "episódios"}</span><span class="detail-poster-mark">${escapar(iniciais(anime.title))}</span></div>`;
    const primeiroEp = (anime.seasons[0]?.episodes || [])[0] || { n: 1, title: anime.title, watched: false, aired: null };
    const listaTemporadas = ehFilme
      ? `<div class="movie-box">${episodioHTML("filme", primeiroEp, { filme: true })}</div>`
      : `<div class="season-list">${temporadas.map((season, i) => temporadaHTML(season, i === 0)).join("")}</div>`;
    const meta = ehFilme
      ? `<div><dt>Tipo</dt><dd>${TIPOS[tipo]}</dd></div>${anime.year ? `<div><dt>Ano</dt><dd>${escapar(anoLabel(anime))}</dd></div>` : ""}${anime.studio ? `<div><dt>Estúdio</dt><dd>${escapar(anime.studio)}</dd></div>` : ""}${Number(anime.runtime) ? `<div><dt>Duração</dt><dd>${anime.runtime} min</dd></div>` : ""}<div><dt>Progresso</dt><dd id="detail-progress-text">${p.vistos} de ${p.total} · ${p.pct}%</dd></div>`
      : `<div><dt>Tipo</dt><dd>${TIPOS[tipo]}</dd></div>${anime.creator ? `<div><dt>Criador</dt><dd>${escapar(anime.creator)}</dd></div>` : ""}<div><dt>Episódios</dt><dd>${totalLabel}</dd></div><div><dt>Temporadas</dt><dd>${anime.seasons?.length || 1}</dd></div><div><dt>Duração</dt><dd>${formatarMinutos(duracaoTotal(anime))}</dd></div><div><dt>Progresso</dt><dd id="detail-progress-text">${p.vistos} de ${p.total} · ${p.pct}%</dd></div>`;

    return `<div class="anime-detail" data-item-id="${escapar(anime.id)}">
<a class="detail-back" href="#catalogo">← Voltar ao catálogo</a>

<header class="detail-hero">
  <div class="detail-poster">${poster}</div>

  <div class="detail-head">
    <div class="detail-kicker">
      <span class="detail-type">${TIPOS[tipo]}</span>
      <span class="detail-status status-${status}"><span class="status-dot" aria-hidden="true"></span>${STATUS[status]}</span>
      ${anime.year ? `<span>${escapar(anoLabel(anime))}</span>` : ""}
      ${anime.studio ? `<span>${escapar(anime.studio)}</span>` : ""}
    </div>

    <h1 class="detail-title">${escapar(anime.title)}</h1>
    ${anime.titleJp || anime.titleRomaji ? `<p class="detail-jp">${escapar([anime.titleJp, anime.titleRomaji].filter(Boolean).join(" · "))}</p>` : ""}
    ${anime.synopsis ? `<p class="detail-synopsis">${escapar(anime.synopsis)}</p>` : ""}
    ${generos ? `<div class="detail-tags">${generos}</div>` : ""}

    <dl class="detail-meta">${meta}</dl>

    <div class="detail-progress" data-status="${status}">
      <div class="detail-progress-bar" role="progressbar" aria-valuemin="0" aria-valuemax="${p.total}" aria-valuenow="${p.vistos}" aria-label="Progresso"><span id="detail-progress-bar" style="width:${p.pct}%"></span></div>
      <div class="detail-progress-labels"><span id="detail-status-label">${STATUS[status]}</span><span id="detail-percent">${p.pct}%</span></div>
    </div>
  </div>
</header>

${elenco ? `<section class="detail-cast"><h2>Elenco principal</h2><ul class="detail-cast-list">${elenco}</ul></section>` : ""}

<section class="detail-seasons">
  <div class="detail-seasons-head"><h2>${ehFilme ? "Filme" : "Temporadas e episódios"}</h2><span class="js-season-hint">${p.vistos}/${p.total} marcados</span></div>
  ${listaTemporadas}
</section>
</div>`;
  }

  function renderDetalhe(id) {
    const anime = todosAnimes().find((a) => a.id === id);
    const home = $("#home-sections");
    const detalhe = $("#anime-detail");

    if (!anime) {
      if (home) home.hidden = true;
      if (detalhe) {
        detalhe.hidden = false;
        detalhe.innerHTML = `<div class="anime-detail"><a class="detail-back" href="#catalogo">← Voltar ao catálogo</a><div class="catalog-empty">Título não encontrado. Volte ao catálogo para escolher outro.</div></div>`;
      }
      document.title = "Não encontrado — Arquivo";
      return;
    }

    if (home) home.hidden = true;
    if (detalhe) {
      detalhe.hidden = false;
      detalhe.innerHTML = detalheHTML(anime);
    }
    document.title = `${anime.title} — Arquivo`;
    window.scrollTo(0, 0);
    definirAtivo("catalogo");
    ligarDetalhe();
  }

  function renderHome() {
    const home = $("#home-sections");
    const detalhe = $("#anime-detail");
    if (home) home.hidden = false;
    if (detalhe) detalhe.hidden = true;
    document.title = "Arquivo de filmes, séries e animes — RamonMods";
    renderCartoes();
  }

  function atualizarProgressoDetalhe(anime) {
    const p = progresso(anime);
    const status = statusDe(anime);
    const barra = $("#detail-progress-bar");
    if (barra) barra.style.width = `${p.pct}%`;
    const wrap = $(".detail-progress-bar");
    if (wrap) wrap.setAttribute("aria-valuenow", String(p.vistos));
    const prog = $(".detail-progress");
    if (prog) prog.dataset.status = status;
    const texto = $("#detail-progress-text");
    if (texto) texto.textContent = `${p.vistos} de ${p.total} · ${p.pct}%`;
    const pct = $("#detail-percent");
    if (pct) pct.textContent = `${p.pct}%`;
    const label = $("#detail-status-label");
    if (label) label.textContent = STATUS[status];
    const pill = $(".detail-kicker .detail-status");
    if (pill) {
      pill.className = `detail-status status-${status}`;
      pill.innerHTML = `<span class="status-dot" aria-hidden="true"></span>${STATUS[status]}`;
    }
    $$(".js-season-progress").forEach((el) => {
      const seasonId = el.closest(".season")?.dataset.season;
      const season =
        seasonId === "specials"
          ? { episodes: anime.specials || [] }
          : (anime.seasons || []).find((s) => s.id === seasonId);
      if (season) el.textContent = `${season.episodes.filter((ep) => ep.watched).length}/${season.episodes.length}`;
    });
    const hint = $(".js-season-hint");
    if (hint) hint.textContent = `${p.vistos}/${p.total} marcados`;
    atualizarContadores();
  }

  function salvarProgresso(anime, seasonId, n, watched) {
    const ep =
      seasonId === "specials"
        ? (anime.specials || []).find((e) => String(e.n) === String(n))
        : (anime.seasons || []).find((s) => s.id === seasonId)?.episodes.find((e) => String(e.n) === String(n));
    if (!ep) return;
    ep.watched = watched;
    if (anime.custom) {
      salvarJSON(STORAGE.custom, estado.custom);
    } else {
      estado.overrides[chaveEpisodio(anime, seasonId, n)] = watched;
      salvarJSON(STORAGE.overrides, estado.overrides);
    }
  }

  function ligarDetalhe() {
    if (detalheLigado) return;
    const detalhe = $("#anime-detail");
    if (!detalhe) return;
    detalheLigado = true;

    detalhe.addEventListener("change", (e) => {
      const check = e.target.closest(".ep-check");
      if (!check) return;
      const id = detalhe.querySelector("[data-item-id]")?.dataset.itemId;
      const anime = todosAnimes().find((a) => a.id === id);
      if (!anime) return;
      const seasonId = check.dataset.season;
      const n = check.dataset.ep;
      check.closest(".ep-row")?.classList.toggle("is-watched", check.checked);
      salvarProgresso(anime, seasonId, n, check.checked);
      atualizarProgressoDetalhe(anime);
    });
  }

  /* ---------------- dialog e exportação ---------------- */
  function toast(mensagem) {
    const el = $("#toast");
    if (!el) return;
    el.textContent = mensagem;
    el.classList.add("show");
    clearTimeout(toast.timer);
    toast.timer = setTimeout(() => el.classList.remove("show"), 2400);
  }

  function ligarDialogo() {
    const dialog = $("#add-dialog");
    const form = $("#add-form");
    const titulo = $("#add-title-input");
    const tipoSelect = $("#add-type");
    if (!dialog || !form || !titulo) return;

    const atualizarCampos = () => {
      const tipo = tipoSelect?.value || "anime";
      const seasonsRow = $("#add-seasons-row");
      const runtime = $("#add-runtime-field");
      if (seasonsRow) seasonsRow.hidden = tipo === "filme";
      if (runtime) runtime.hidden = tipo !== "filme";
    };

    tipoSelect?.addEventListener("change", atualizarCampos);

    const abrir = () => {
      form.reset();
      titulo.setCustomValidity("");
      atualizarCampos();
      dialog.showModal();
      setTimeout(() => titulo.focus(), 0);
    };

    document.addEventListener("click", (e) => {
      if (e.target.closest("#add-btn")) {
        e.preventDefault();
        abrir();
      }
      if (e.target.closest("[data-close]")) {
        e.preventDefault();
        dialog.close();
      }
    });

    dialog.addEventListener("click", (e) => {
      if (e.target === dialog) dialog.close();
    });

    titulo.addEventListener("input", () => titulo.setCustomValidity(""));

    form.addEventListener("submit", (e) => {
      e.preventDefault();
      const data = new FormData(form);
      const nome = String(data.get("title") || "").trim();
      if (!nome) {
        titulo.setCustomValidity("Informe o título.");
        titulo.reportValidity();
        return;
      }
      const tipo = String(data.get("type") || "anime");
      const viuTudo = data.get("watchedAll") === "on";
      const id = `${slug(nome)}-${Date.now().toString(36)}`;
      const item = {
        id,
        type: TIPOS[tipo] ? tipo : "anime",
        title: nome,
        titleJp: "",
        titleRomaji: "",
        titleOriginal: "",
        year: Number(data.get("year")) || null,
        yearEnd: null,
        studio: String(data.get("studio") || "").trim(),
        creator: "",
        genres: [],
        synopsis: "",
        cast: [],
        cover: String(data.get("cover") || "").trim(),
        seasons: [],
        specials: [],
        totalEpisodes: 0,
        totalSpecials: 0,
        custom: true
      };

      if (item.type === "filme") {
        item.runtime = Math.max(1, Math.min(600, Number(data.get("runtime")) || 120));
        item.watched = viuTudo;
      } else {
        const temporadas = Math.max(1, Math.min(50, Number(data.get("seasons")) || 1));
        const epsPorTemporada = Math.max(1, Math.min(500, Number(data.get("episodes")) || 12));
        const lista = [];
        let numero = 1;
        for (let t = 1; t <= temporadas; t++) {
          const episodios = Array.from({ length: epsPorTemporada }, (_, i) => ({
            n: numero++,
            title: `Episódio ${i + 1}`,
            aired: null,
            watched: viuTudo,
            duration: 24
          }));
          lista.push({
            id: `t${t}`,
            title: temporadas === 1 ? (item.type === "serie" ? "Temporada 1" : "Temporada única") : `Temporada ${t}`,
            episodes: episodios
          });
        }
        item.totalEpisodes = temporadas * epsPorTemporada;
        item.seasons = lista;
      }

      normalizarItem(item, true);
      estado.custom.push(item);
      estado.animes = todosAnimes();
      salvarJSON(STORAGE.custom, estado.custom);
      renderTudo();
      dialog.close();
      toast(`${TIPOS[item.type]} adicionado`);
      location.hash = `#/item/${encodeURIComponent(id)}`;
    });
  }

  function ligarExportacao() {
    document.addEventListener("click", (e) => {
      if (!e.target.closest("#export-btn")) return;
      e.preventDefault();
      const payload = {
        app: "Arquivo de filmes, séries e animes — RamonMods",
        version: 1,
        exportedAt: new Date().toISOString(),
        custom: estado.custom,
        overrides: estado.overrides
      };
      const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `ramonmods-arquivo-${new Date().toISOString().slice(0, 10)}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      toast("Progresso exportado");
    });
  }

  /* ---------------- controles do catálogo ---------------- */
  function ligarControles() {
    const input = $("#catalog-search");
    const limpar = $(".catalog-clear");
    const atualizarLimpar = () => {
      if (!input) return;
      const caixa = input.closest(".catalog-search");
      if (caixa) caixa.toggleAttribute("data-preenchida", Boolean(input.value));
      if (limpar) limpar.hidden = !input.value;
    };

    if (input) {
      input.addEventListener("input", () => {
        atualizarLimpar();
        clearTimeout(timerBusca);
        timerBusca = setTimeout(() => {
          estado.q = input.value;
          estado.visiveis = PAGINA;
          renderCartoes();
        }, 120);
      });
      input.addEventListener("keydown", (e) => {
        if (e.key === "Escape") {
          input.value = "";
          estado.q = "";
          estado.visiveis = PAGINA;
          renderCartoes();
          atualizarLimpar();
        }
      });
    }

    if (limpar && input) {
      limpar.addEventListener("click", () => {
        clearTimeout(timerBusca);
        input.value = "";
        estado.q = "";
        estado.visiveis = PAGINA;
        renderCartoes();
        atualizarLimpar();
        input.focus();
      });
    }

    const limparFiltros = $("#limpar-filtros");
    if (limparFiltros) {
      limparFiltros.addEventListener("click", () => {
        clearTimeout(timerBusca);
        estado.q = "";
        estado.status = "all";
        estado.tipo = "all";
        estado.genero = "all";
        estado.visiveis = PAGINA;
        if (input) input.value = "";
        renderCartoes();
        atualizarLimpar();
        if (input) input.focus();
      });
    }

    $("#filtro-status")?.addEventListener("click", (e) => {
      const botao = e.target.closest("button[data-status]");
      if (!botao) return;
      estado.status = botao.dataset.status;
      estado.visiveis = PAGINA;
      renderCartoes();
    });

    $("#filtro-tipo")?.addEventListener("click", (e) => {
      const botao = e.target.closest("button[data-tipo]");
      if (!botao) return;
      estado.tipo = botao.dataset.tipo;
      estado.visiveis = PAGINA;
      renderCartoes();
    });

    $("#filtro-genero")?.addEventListener("click", (e) => {
      const botao = e.target.closest("button[data-genero]");
      if (!botao) return;
      estado.genero = botao.dataset.genero;
      estado.visiveis = PAGINA;
      renderCartoes();
    });

    const more = $("#catalog-more");
    if (more) {
      more.addEventListener("click", () => {
        if (input && input.value !== estado.q) {
          estado.q = input.value;
          estado.visiveis = PAGINA;
        }
        estado.visiveis += PAGINA;
        renderCartoes();
      });
    }

    document.addEventListener("keydown", (e) => {
      const alvo = e.target;
      const digitando =
        alvo instanceof HTMLElement &&
        (alvo.tagName === "INPUT" || alvo.tagName === "TEXTAREA" || alvo.tagName === "SELECT" || alvo.isContentEditable);
      if (digitando) return;
      const menu = $("[data-component='menu-toggle']");
      if (menu && menu.getAttribute("aria-expanded") === "true") return;
      if (e.key === "/" || ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k")) {
        const busca = $("#catalog-search");
        if (busca) {
          e.preventDefault();
          if (location.hash.startsWith("#/")) {
            location.hash = "#catalogo";
            setTimeout(() => busca.focus({ preventScroll: true }), 50);
          } else {
            document.getElementById("catalogo")?.scrollIntoView({ behavior: movimento(), block: "start" });
            busca.focus({ preventScroll: true });
          }
        }
      }
    });
  }

  function ligarCarrossel() {
    if (carrosselLigado) return;
    const botoes = $$("[data-component='carousel-arrows'] button");
    if (botoes.length < 2) return;
    carrosselLigado = true;
    const [prev, next] = botoes;
    const passo = () => {
      const track = $("#products-track");
      const card = track?.querySelector("[data-component='product-card']");
      return card ? card.getBoundingClientRect().width + 16 : 320;
    };
    prev.addEventListener("click", () => {
      $("#products-track")?.scrollBy({ left: -passo(), behavior: movimento() });
    });
    next.addEventListener("click", () => {
      $("#products-track")?.scrollBy({ left: passo(), behavior: movimento() });
    });
  }

  /* ---------------- rotas ---------------- */
  function route() {
    const hash = location.hash || "";
    const match = hash.match(/^#\/(?:item|anime)\/(.+)$/);

    if (match) {
      renderDetalhe(decodeURIComponent(match[1]));
      return;
    }

    renderHome();

    if (hash.startsWith("#catalogo")) {
      const query = hash.split("?")[1] || "";
      estado.status = "all";
      estado.tipo = "all";
      estado.genero = "all";
      estado.q = "";
      const input = $("#catalog-search");
      if (input) input.value = "";
      aplicarQuery(query);
      renderCartoes();
      definirAtivo("catalogo");
      setTimeout(() => {
        document.getElementById("catalogo")?.scrollIntoView({ behavior: movimento(), block: "start" });
      }, 0);
      return;
    }

    if (hash === "#ficha" || hash === "#como-funciona") {
      definirAtivo(hash.slice(1));
      setTimeout(() => {
        document.getElementById(hash.slice(1))?.scrollIntoView({ behavior: movimento(), block: "start" });
      }, 0);
      return;
    }

    if (hash === "#topo" || hash === "") {
      definirAtivo("catalogo");
      window.scrollTo({ top: 0, behavior: movimento() });
    }
  }

  /* ---------------- boot ---------------- */
  async function iniciar() {
    ligarTema();
    ligarMenu();
    ligarScrollspy();
    ligarCarrossel();
    ligarControles();
    ligarDialogo();
    ligarExportacao();
    ligarNavegacao();

    await carregarDados();
    route();
    window.addEventListener("hashchange", route);
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", iniciar);
  } else {
    iniciar();
  }
})();
