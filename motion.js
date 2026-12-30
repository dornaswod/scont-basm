/* ============================================================================
 * SCONT · BASM — Motor Unificado de Motion (GSAP 3 + ScrollTrigger + Flip)
 * - Scroll-Triggered Cascade via ScrollTrigger.batch + gsap.context()
 * - Container Morphing (Cards, Subprocessos, Acordeões e Busca) via GSAP Flip
 * - GPU-only (transform, opacity, filter, clip-path) · 60 fps · Apple Light
 * - Fallback seguro sem GSAP e respeito estrito a prefers-reduced-motion
 * ========================================================================== */
(function () {
  "use strict";

  const reducedMotionQuery = window.matchMedia
    ? window.matchMedia("(prefers-reduced-motion: reduce)")
    : { matches: false };

  function isReducedMotion() {
    return Boolean(reducedMotionQuery && reducedMotionQuery.matches);
  }

  function hasGSAP() {
    return (
      typeof window.gsap !== "undefined" &&
      typeof window.ScrollTrigger !== "undefined" &&
      typeof window.Flip !== "undefined"
    );
  }

  let _registered = false;
  function ensureRegistered() {
    if (_registered || !hasGSAP()) return _registered;
    window.gsap.registerPlugin(window.ScrollTrigger, window.Flip);
    window.gsap.config({ nullTargetWarn: false });
    _registered = true;
    return true;
  }

  // Registro imediato quando carregado após os scripts CDN
  ensureRegistered();

  // Ciclo de vida por escopo (equivalente a gsap.context() por lista/aba)
  const _contexts = new Map();
  const _openSearches = new Set();
  const _searchTimers = new Map();

  function setSearchLoading(id, loading) {
    if (!id) return;
    const wrap = document.querySelector(`.mo-search-morph[data-mo-search="${CSS.escape(id)}"]`);
    if (wrap) wrap.classList.toggle("is-filtering", Boolean(loading));
  }

  function scheduleSearch(id, fn, opts = {}) {
    if (typeof fn !== "function") return;
    const key = String(id || "default");
    const delay = typeof opts.delay === "number" ? opts.delay : 300;
    const immediate = Boolean(opts.immediate);

    if (_searchTimers.has(key)) {
      clearTimeout(_searchTimers.get(key));
      _searchTimers.delete(key);
    }

    if (immediate || delay <= 0) {
      setSearchLoading(key, true);
      try {
        fn();
      } finally {
        requestAnimationFrame(() => setSearchLoading(key, false));
      }
      return;
    }

    setSearchLoading(key, true);
    const timer = setTimeout(() => {
      _searchTimers.delete(key);
      try {
        fn();
      } finally {
        requestAnimationFrame(() => setSearchLoading(key, false));
      }
    }, delay);
    _searchTimers.set(key, timer);
  }

  function revertScope(scopeKey) {
    if (!scopeKey) return;
    const entry = _contexts.get(scopeKey);
    if (entry) {
      try {
        entry.ctx.revert();
      } catch (_) {}
      _contexts.delete(scopeKey);
    }
  }

  function revertAllDisconnected() {
    for (const [key, entry] of _contexts.entries()) {
      if (!entry.root || !entry.root.isConnected) {
        try {
          entry.ctx.revert();
        } catch (_) {}
        _contexts.delete(key);
      }
    }
  }

  function revertAll() {
    for (const [key, entry] of _contexts.entries()) {
      try {
        entry.ctx.revert();
      } catch (_) {}
      _contexts.delete(key);
    }
  }

  function resolveScroller(containerEl, explicitScroller) {
    if (explicitScroller) return explicitScroller;
    if (!containerEl) return window;
    if (
      containerEl.classList &&
      (containerEl.classList.contains("scroll-view") ||
        containerEl.classList.contains("kanban-col"))
    ) {
      return containerEl;
    }
    const ancestor = containerEl.closest(".kanban-col, .scroll-view");
    if (ancestor) return ancestor;
    const child = containerEl.querySelector(".scroll-view");
    if (child) return child;
    return window;
  }

  function isElementExpanded(el) {
    if (!el) return false;
    return (
      el.classList.contains("is-expanded") ||
      Boolean(el.querySelector(".is-expanded"))
    );
  }

  const DEFAULT_CARD_SELECTOR = [
    ".mo-reveal-item",
    ".kpi-card",
    ".sh-kpi",
    ".overload-banner",
    ".section-block",
    ".analytics-grid > .glass-card",
    ".ios-row",
    ".k-card",
    ".ck-mail-row",
    ".sh-ctt-card",
    ".sh-row-card",
    ".sh-person-card",
  ].join(", ");

  function collectRevealTargets(containerEl, selector) {
    const raw = Array.from(
      containerEl.querySelectorAll(selector || DEFAULT_CARD_SELECTOR)
    );
    if (!raw.length) return [];
    // Evita animar um card interno que já está envolvido por um .mo-reveal-item
    return raw.filter((el) => {
      if (el.classList.contains("mo-reveal-item")) return true;
      const parentWrap = el.parentElement
        ? el.parentElement.closest(".mo-reveal-item")
        : null;
      return !parentWrap || !containerEl.contains(parentWrap);
    });
  }

  /**
   * Inicializa a cascata de entrada/saída via ScrollTrigger.batch
   * dentro de um gsap.context() escopado ao container.
   */
  function initScrollCards(containerEl, opts = {}) {
    revertAllDisconnected();
    const scopeKey = opts.scope || "default";
    revertScope(scopeKey);

    if (!containerEl || !containerEl.isConnected) return null;

    const targets = collectRevealTargets(containerEl, opts.selector);
    if (!targets.length) return null;

    if (isReducedMotion() || !ensureRegistered()) {
      targets.forEach((el) => {
        el.style.opacity = "";
        el.style.transform = "";
      });
      return null;
    }

    const gsap = window.gsap;
    const ScrollTrigger = window.ScrollTrigger;
    const scroller = resolveScroller(containerEl, opts.scroller);

    // Proteção: cards já expandidos não entram no estado oculto
    const animTargets = targets.filter((el) => !isElementExpanded(el));
    if (!animTargets.length) return null;

    const ctx = gsap.context(() => {
      // Anima apenas entrada sutil (uma única vez) — nunca oculta cards ao rolar para cima,
      // evitando conflito visual com a barra horizontal inferior.
      const scRect =
        scroller === window
          ? { top: 0, bottom: window.innerHeight }
          : scroller.getBoundingClientRect();
      const belowFold = [];
      const inView = [];

      animTargets.forEach((el) => {
        const r = el.getBoundingClientRect();
        if (r.top <= scRect.bottom + 40) inView.push(el);
        else belowFold.push(el);
      });

      if (inView.length) {
        gsap.fromTo(
          inView,
          { y: 10, opacity: 0 },
          {
            y: 0,
            opacity: 1,
            duration: 0.26,
            ease: "power2.out",
            stagger: { each: 0.02, from: "start", amount: 0.14 },
            overwrite: true,
            clearProps: "transform,opacity",
          }
        );
      }

      if (belowFold.length) {
        gsap.set(belowFold, { y: 12, opacity: 0 });
        ScrollTrigger.batch(belowFold, {
          scroller,
          start: "top 98%",
          once: true,
          onEnter: (batch) => {
            gsap.to(batch, {
              y: 0,
              opacity: 1,
              duration: 0.26,
              ease: "power2.out",
              stagger: { each: 0.02, amount: 0.10 },
              overwrite: true,
              clearProps: "transform,opacity",
            });
          },
        });
      }
    }, containerEl);

    _contexts.set(scopeKey, { ctx, root: containerEl });

    // Garante que nenhum card fique preso invisível após layout/refresh
    requestAnimationFrame(() => {
      if (!containerEl.isConnected) return;
      try {
        ScrollTrigger.refresh();
      } catch (_) {}
      const scRect =
        scroller === window
          ? { top: 0, bottom: window.innerHeight }
          : scroller.getBoundingClientRect();
      const visibleStillHidden = animTargets.filter((el) => {
        if (!el.isConnected) return false;
        const r = el.getBoundingClientRect();
        const op = parseFloat(getComputedStyle(el).opacity || "1");
        return r.top < scRect.bottom + 20 && r.bottom > scRect.top && op < 0.1;
      });
      if (visibleStillHidden.length) {
        gsap.to(visibleStillHidden, {
          y: 0,
          opacity: 1,
          duration: 0.22,
          ease: "power2.out",
          overwrite: true,
          clearProps: "transform,opacity",
        });
      }
    });

    return ctx;
  }

  /**
   * Inicializa o Kanban com um ScrollTrigger.batch isolado para cada coluna.
   */
  function initKanbanScroll(trackEl) {
    revertScope("kanban-col-0");
    revertScope("kanban-col-1");
    revertScope("kanban-col-2");
    if (!trackEl || !trackEl.isConnected) return;
    const cols = trackEl.querySelectorAll(".kanban-col");
    cols.forEach((col, idx) => {
      initScrollCards(col, {
        scope: `kanban-col-${idx}`,
        scroller: col,
        selector: ".mo-reveal-item, .k-card",
      });
    });
  }

  // ==========================================================================
  // EASE-OUT RESIZE — curva única para expandir/recolher (cubic-bezier(0.22,1,0.36,1) ≡ power3.out)
  // ==========================================================================
  const EASE_CSS = "cubic-bezier(0.22, 1, 0.36, 1)";
  const EASE_GSAP = "power3.out";
  const RESIZE_MS = 460;
  const RESIZE_S = RESIZE_MS / 1000;

  function afterResize(cb) {
    refresh();
    if (typeof cb === "function") cb();
  }

  /**
   * Expansão de card unificada (GSAP Flip): container, fundo, raio e sombra vivem no
   * MESMO elemento (.mo-morph-card), que recorta o conteúdo (is-morphing) durante o resize.
   */
  function flipAccordion({ gridEl, cardEl, expanding, mutate, onComplete }) {
    if (!cardEl || typeof mutate !== "function") return;

    if (isReducedMotion() || !ensureRegistered()) {
      mutate();
      afterResize(onComplete);
      return;
    }

    const gsap = window.gsap;
    const Flip = window.Flip;
    const scopeEl = gridEl || cardEl.parentElement || document.body;

    const flipTargets = Array.from(
      scopeEl.querySelectorAll(".mo-morph-card, [data-flip-id]")
    );
    if (!flipTargets.includes(cardEl)) flipTargets.push(cardEl);

    const prevExpanded = Array.from(
      scopeEl.querySelectorAll(".mo-morph-card.is-expanded")
    ).filter((el) => el !== cardEl);
    const morphing = [cardEl, ...prevExpanded];

    const runFlip = () => {
      morphing.forEach((el) => el.classList.add("is-morphing"));
      const state = Flip.getState(flipTargets, { simple: true });

      mutate();

      const slot = expanding ? cardEl.querySelector(".mo-card-detail-slot") : null;
      if (slot) gsap.set(slot, { opacity: 0, y: 8 });

      Flip.from(state, {
        duration: RESIZE_S,
        ease: EASE_GSAP,
        absolute: false,
        nested: true,
        prune: true,
        simple: true,
        scale: false,
        onComplete: () => {
          morphing.forEach((el) => el.classList.remove("is-morphing"));
          afterResize(onComplete);
        },
      });

      if (slot) {
        gsap.to(slot, {
          opacity: 1,
          y: 0,
          duration: 0.38,
          delay: 0.08,
          ease: EASE_GSAP,
          overwrite: true,
          clearProps: "transform,opacity",
        });
      }
    };

    // Ao recolher: o detalhe some rápido e só então o container encolhe (fundo/raio/sombra no mesmo nó)
    const outgoing = (expanding ? prevExpanded : [cardEl]).flatMap((el) =>
      Array.from(el.querySelectorAll(".mo-card-detail-slot"))
    );
    if (!expanding && outgoing.length) {
      gsap.to(outgoing, {
        opacity: 0,
        duration: 0.12,
        ease: "power1.out",
        overwrite: true,
        onComplete: runFlip,
      });
    } else {
      if (outgoing.length) gsap.set(outgoing, { opacity: 0 });
      runFlip();
    }
  }

  /**
   * Morph simples via GSAP Flip para acordeões internos (ex.: Fluxo completo do Subprocesso).
   */
  function flipContainer(containerEl, mutate, opts = {}) {
    if (!containerEl || typeof mutate !== "function") return;
    if (isReducedMotion() || !ensureRegistered()) {
      mutate();
      afterResize(opts.onComplete);
      return;
    }
    const gsap = window.gsap;
    const Flip = window.Flip;
    const targets = opts.targets
      ? Array.from(opts.targets)
      : [containerEl, ...Array.from(containerEl.querySelectorAll("[data-flip-id]"))];
    containerEl.classList.add("is-resizing");
    const state = Flip.getState(targets, { simple: true });
    mutate();
    Flip.from(state, {
      duration: opts.duration || RESIZE_S,
      ease: opts.ease || EASE_GSAP,
      absolute: false,
      nested: true,
      prune: true,
      simple: true,
      scale: false,
      onComplete: () => {
        containerEl.classList.remove("is-resizing");
        afterResize(opts.onComplete);
      },
    });
    if (opts.staggerSelector) {
      const items = Array.from(containerEl.querySelectorAll(opts.staggerSelector));
      if (items.length) {
        gsap.fromTo(
          items,
          { opacity: 0, y: 8 },
          {
            opacity: 1,
            y: 0,
            duration: 0.34,
            stagger: 0.02,
            ease: EASE_GSAP,
            delay: 0.06,
            overwrite: true,
            clearProps: "transform,opacity",
          }
        );
      }
    }
  }

  function resolveEl(target) {
    if (typeof target === "function") return target();
    if (typeof target === "string") return document.querySelector(target);
    return target || null;
  }

  function animateEl(el, keyframes, options) {
    if (!el || typeof el.animate !== "function") return null;
    try {
      return el.animate(keyframes, options);
    } catch (_) {
      return null;
    }
  }

  /**
   * ease-out resize genérico (WAAPI, sem dependência de GSAP): anima a altura do elemento
   * de h0 para h1 ao redor de uma mutação de DOM — inclusive quando a mutação recria o nó.
   *
   * @param {Element|string|Function} target - elemento, seletor ou função que devolve o elemento (re-consultada após mutate)
   * @param {Function} mutate - mutação síncrona do DOM
   * @param {Object} [opts] - { duration(ms), fade: seletor interno p/ fade-in, onComplete }
   */
  function resize(target, mutate, opts = {}) {
    if (typeof mutate !== "function") return;
    const before = resolveEl(target);
    if (!before || isReducedMotion() || typeof before.animate !== "function") {
      mutate();
      afterResize(opts.onComplete);
      return;
    }
    const from = before.getBoundingClientRect().height;
    before.getAnimations().forEach((a) => {
      if (a.id === "mo-resize") a.cancel();
    });
    mutate();
    const el = resolveEl(target);
    if (!el) {
      afterResize(opts.onComplete);
      return;
    }
    const to = el.getBoundingClientRect().height;
    if (Math.abs(to - from) < 2) {
      afterResize(opts.onComplete);
      return;
    }
    const duration = opts.duration || RESIZE_MS;
    el.classList.add("is-resizing");
    const anim = animateEl(
      el,
      [{ height: `${from}px` }, { height: `${to}px` }],
      { duration, easing: EASE_CSS }
    );
    if (!anim) {
      el.classList.remove("is-resizing");
      afterResize(opts.onComplete);
      return;
    }
    anim.id = "mo-resize";
    const done = () => {
      el.classList.remove("is-resizing");
      afterResize(opts.onComplete);
    };
    anim.onfinish = done;
    anim.oncancel = () => el.classList.remove("is-resizing");
    if (opts.fade) {
      el.querySelectorAll(opts.fade).forEach((n) =>
        animateEl(
          n,
          [
            { opacity: 0, transform: "translate3d(0,8px,0)" },
            { opacity: 1, transform: "translate3d(0,0,0)" },
          ],
          { duration: 360, delay: 60, easing: EASE_CSS, fill: "backwards" }
        )
      );
    }
  }

  // <details> animados (ease-out resize) — delegação global
  function toggleDetails(d) {
    const sum = d.querySelector(":scope > summary");
    if (!sum) return;
    d.getAnimations().forEach((a) => {
      if (a.id === "mo-resize") a.cancel();
    });
    const from = d.getBoundingClientRect().height;
    d.classList.add("is-resizing");
    let to;
    const closing = d.open;
    if (closing) {
      d.open = false;
      to = d.getBoundingClientRect().height;
      d.open = true;
      d.classList.add("is-closing");
    } else {
      d.open = true;
      to = d.getBoundingClientRect().height;
    }
    const anim = animateEl(
      d,
      [{ height: `${from}px` }, { height: `${to}px` }],
      { duration: RESIZE_MS, easing: EASE_CSS, fill: closing ? "forwards" : "none" }
    );
    const finish = () => {
      if (closing) d.open = false;
      d.classList.remove("is-resizing", "is-closing");
      if (anim && closing) anim.cancel();
      refresh();
    };
    if (!anim) {
      finish();
      return;
    }
    anim.id = "mo-resize";
    anim.onfinish = finish;
    anim.oncancel = () => d.classList.remove("is-resizing", "is-closing");
  }

  document.addEventListener("click", (e) => {
    const sum = e.target.closest && e.target.closest("details > summary");
    if (!sum || isReducedMotion()) return;
    const inner = e.target.closest("a, button, input, select, textarea, label");
    if (inner && sum.contains(inner)) return;
    const d = sum.parentElement;
    if (!d || d.dataset.moNative === "1" || typeof d.animate !== "function") return;
    e.preventDefault();
    toggleDetails(d);
  });

  // ==========================================================================
  // MORPHING ICONS — cross-morph (escala + rotação sutis) entre glifos SVG
  // ==========================================================================
  const ICON_PATHS = {
    refresh: '<polyline points="23 4 23 10 17 10"/><path d="M20.49 15a9 9 0 1 1-2.12-9.36L23 10"/>',
    check: '<polyline points="20 6 9 17 4 12"/>',
    copy: '<rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/>',
    plus: '<line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/>',
    close: '<line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/>',
    chevron: '<polyline points="6 9 12 15 18 9"/>',
    bell: '<path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.73 21a2 2 0 0 1-3.46 0"/>',
    filter: '<polygon points="22 3 2 3 10 12.46 10 19 14 21 14 12.46 22 3"/>',
    dot: '<circle cx="12" cy="12" r="3.2" fill="currentColor" stroke="none"/>',
    spinner: '<path d="M21 12a9 9 0 1 1-6.22-8.56"/>',
    alert: '<circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/>',
    info: '<circle cx="12" cy="12" r="10"/><line x1="12" y1="16" x2="12" y2="12"/><line x1="12" y1="8" x2="12.01" y2="8"/>',
    eye: '<path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/>',
    eyeOff: '<path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19m-6.72-1.07a3 3 0 1 1-4.24-4.24"/><line x1="1" y1="1" x2="23" y2="23"/>',
  };

  function iconSvg(name, state, extraClass, on) {
    const cls = [extraClass || "", on ? "is-on" : ""].filter(Boolean).join(" ");
    return `<svg data-s="${state}"${cls ? ` class="${cls}"` : ""} viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICON_PATHS[name] || ""}</svg>`;
  }

  /**
   * HTML de um ícone morphing. states: ['refresh','check'] ou { idle:'refresh', done:'check' }.
   */
  function iconHtml(states, opts = {}) {
    const map = Array.isArray(states)
      ? states.reduce((acc, n) => ((acc[n] = n), acc), {})
      : states;
    const keys = Object.keys(map);
    const initial = opts.initial && map[opts.initial] ? opts.initial : keys[0];
    const size = opts.size ? ` style="--mo-icon-size:${Number(opts.size)}px"` : "";
    const cls = `mo-icon${opts.className ? ` ${opts.className}` : ""}`;
    return `<span class="${cls}" data-state="${initial}"${size} aria-hidden="true">${keys
      .map((k) => iconSvg(map[k], k, opts.glyphClass && opts.glyphClass[k], k === initial))
      .join("")}</span>`;
  }

  const _iconTimers = new WeakMap();

  function iconHost(el) {
    if (!el) return null;
    if (el.classList && el.classList.contains("mo-icon")) return el;
    return el.querySelector ? el.querySelector(".mo-icon") : null;
  }

  function iconSet(el, state) {
    const host = iconHost(el);
    if (!host) return false;
    const glyphs = Array.from(host.children).filter((n) => n.tagName && n.dataset && n.dataset.s);
    if (!glyphs.some((g) => g.dataset.s === state)) return false;
    host.dataset.state = state;
    glyphs.forEach((g) => g.classList.toggle("is-on", g.dataset.s === state));
    return true;
  }

  function iconFlash(el, state, ms = 1400) {
    const host = iconHost(el);
    if (!host) return;
    const prevTimer = _iconTimers.get(host);
    if (prevTimer) clearTimeout(prevTimer.t);
    const base = prevTimer ? prevTimer.base : host.dataset.state;
    iconSet(host, state);
    const t = setTimeout(() => {
      iconSet(host, base);
      _iconTimers.delete(host);
    }, ms);
    _iconTimers.set(host, { t, base });
  }

  // Copiar → Copiado (feedback morph no botão que disparou a cópia)
  const _copiedTimers = new WeakMap();
  function flashCopied(src, ms = 1500) {
    const btn = src && src.closest ? src.closest("button, a, .mini-copy-link") : null;
    if (!btn) return;
    if (iconHost(btn)) {
      iconFlash(btn, "check", ms);
      return;
    }
    clearTimeout(_copiedTimers.get(btn));
    btn.classList.add("is-copied");
    _copiedTimers.set(btn, setTimeout(() => btn.classList.remove("is-copied"), ms));
  }

  // Pulso de bolinhas de prioridade (ou qualquer lista de nós)
  function pulse(nodes) {
    if (!nodes || isReducedMotion()) return;
    const list = nodes.length !== undefined && !nodes.nodeType ? Array.from(nodes) : [nodes];
    list.forEach((n) => {
      if (!n || !n.classList) return;
      n.classList.remove("is-pulsing");
      void n.offsetWidth;
      n.classList.add("is-pulsing");
      setTimeout(() => n.classList && n.classList.remove("is-pulsing"), 600);
    });
  }

  // ==========================================================================
  // DIAGONAL BADGE POP — contador do sininho (inferior-esquerdo → superior-direito)
  // ==========================================================================
  function badgePop(el, opts = {}) {
    if (!el || isReducedMotion() || typeof el.animate !== "function") return;
    el.getAnimations().forEach((a) => {
      if (a.id === "mo-badge-pop") a.cancel();
    });
    const inc = Boolean(opts.increment);
    const d = inc ? 6 : 13;
    const s0 = inc ? 0.62 : 0.2;
    const anim = animateEl(
      el,
      [
        { transform: `translate3d(${-d}px, ${d}px, 0) scale(${s0})`, opacity: inc ? 0.85 : 0, offset: 0, easing: EASE_CSS },
        { transform: "translate3d(2.6px, -2.6px, 0) scale(1.28)", opacity: 1, offset: 0.5, easing: EASE_CSS },
        { transform: "translate3d(-0.9px, 0.9px, 0) scale(0.94)", offset: 0.74, easing: EASE_CSS },
        { transform: "translate3d(0.35px, -0.35px, 0) scale(1.03)", offset: 0.88, easing: EASE_CSS },
        { transform: "translate3d(0, 0, 0) scale(1)", opacity: 1, offset: 1 },
      ],
      { duration: inc ? 520 : 640, fill: "backwards" }
    );
    if (anim) anim.id = "mo-badge-pop";
  }

  /**
   * Atualiza o contador do sino: mostra/oculta e dispara o pop diagonal ao surgir/incrementar.
   * @param {Element} badgeEl - span do contador
   * @param {string|number|null} value - texto/número; vazio, 0 ou null oculta
   * @param {Object} [opts] - { bellEl: botão do sino p/ ring }
   */
  function setBadge(badgeEl, value, opts = {}) {
    if (!badgeEl) return;
    const txt = value === null || value === undefined ? "" : String(value);
    const show = txt !== "" && txt !== "0";
    const wasHidden = badgeEl.style.display === "none" || badgeEl.hidden || !badgeEl.dataset.moVal;
    const prev = badgeEl.dataset.moVal || "";
    if (!show) {
      badgeEl.style.display = "none";
      badgeEl.hidden = true;
      badgeEl.dataset.moVal = "";
      return;
    }
    badgeEl.hidden = false;
    badgeEl.textContent = txt;
    badgeEl.style.display = "inline-flex";
    badgeEl.dataset.moVal = txt;
    if (wasHidden || prev !== txt) {
      const grew = !wasHidden && Number(txt) > Number(prev);
      badgePop(badgeEl, { increment: !wasHidden });
      if (wasHidden || grew) ring(opts.bellEl);
    }
  }

  function popBadge(badgeEl, value, opts = {}) {
    if (!badgeEl) return;
    const bellEl = opts.bellEl || (typeof document !== "undefined" ? document.getElementById("hub-notif-btn") : null);
    setBadge(badgeEl, value, { ...opts, bellEl });
  }

  function ring(btn) {
    const svg = btn && btn.querySelector ? btn.querySelector("svg") : null;
    if (!svg || isReducedMotion() || typeof svg.animate !== "function") return;
    animateEl(
      svg,
      [
        { transform: "rotate(0deg)" },
        { transform: "rotate(-16deg)", offset: 0.2 },
        { transform: "rotate(13deg)", offset: 0.4 },
        { transform: "rotate(-8deg)", offset: 0.6 },
        { transform: "rotate(4deg)", offset: 0.8 },
        { transform: "rotate(0deg)" },
      ],
      { duration: 640, easing: EASE_CSS }
    );
  }

  // ==========================================================================
  // MENUS DROPDOWN — morph orgânico (botão → menu), mesma linguagem da busca/lupa
  // ==========================================================================
  function clamp(v, a, b) {
    return Math.max(a, Math.min(b, v));
  }

  function menuGeometry(menuEl, triggerEl) {
    const b = triggerEl ? triggerEl.getBoundingClientRect() : null;
    const m = menuEl.getBoundingClientRect();
    if (!b || !m.width || !m.height) return null;
    const bh = Math.min(b.height, m.height);
    const l = clamp(b.left - m.left, 0, m.width - 8);
    const r = clamp(m.right - b.right, 0, m.width - 8);
    return {
      dy: b.top - m.top,
      from: `inset(0px ${r}px ${Math.max(0, m.height - bh)}px ${l}px round ${bh / 2}px)`,
      to: "inset(-60px -60px -80px -60px round 16px)",
    };
  }

  function menuOpen(menuEl, triggerEl) {
    if (!menuEl) return;
    menuEl.getAnimations().forEach((a) => a.cancel());
    menuEl.classList.remove("is-closing");
    menuEl.classList.add("open");
    if (isReducedMotion() || typeof menuEl.animate !== "function") return;
    const g = menuGeometry(menuEl, triggerEl);
    if (!g) return;
    animateEl(
      menuEl,
      [
        { clipPath: g.from, transform: `translate3d(0, ${g.dy}px, 0)`, opacity: 0 },
        { opacity: 1, offset: 0.22 },
        { clipPath: g.to, transform: "translate3d(0, 0, 0)", opacity: 1 },
      ],
      { duration: 480, easing: EASE_CSS }
    );
    Array.from(menuEl.children).forEach((item, i) =>
      animateEl(
        item,
        [
          { opacity: 0, transform: "translate3d(0,-6px,0)" },
          { opacity: 1, transform: "translate3d(0,0,0)" },
        ],
        { duration: 360, delay: 90 + i * 45, easing: EASE_CSS, fill: "backwards" }
      )
    );
  }

  function menuClose(menuEl, triggerEl) {
    if (!menuEl || !menuEl.classList.contains("open")) return;
    if (isReducedMotion() || typeof menuEl.animate !== "function") {
      menuEl.classList.remove("open", "is-closing");
      return;
    }
    const g = menuGeometry(menuEl, triggerEl);
    if (!g) {
      menuEl.classList.remove("open", "is-closing");
      return;
    }
    menuEl.getAnimations().forEach((a) => a.cancel());
    menuEl.classList.add("is-closing");
    const anim = animateEl(
      menuEl,
      [
        { clipPath: g.to, transform: "translate3d(0, 0, 0)", opacity: 1 },
        { opacity: 1, offset: 0.7 },
        { clipPath: g.from, transform: `translate3d(0, ${g.dy}px, 0)`, opacity: 0 },
      ],
      { duration: 260, easing: "cubic-bezier(0.55, 0, 0.1, 1)", fill: "forwards" }
    );
    if (!anim) {
      menuEl.classList.remove("open", "is-closing");
      return;
    }
    anim.onfinish = () => {
      menuEl.classList.remove("open", "is-closing");
      anim.cancel();
    };
  }

  // Sincroniza aria-expanded do gatilho com a classe do painel (flipping chevron CSS)
  function bindDisclosure(panelSel, triggerSel, cls = "open") {
    const attach = () => {
      const panel = document.querySelector(panelSel);
      const trigger = document.querySelector(triggerSel);
      if (!panel || !trigger) return false;
      const sync = () =>
        trigger.setAttribute("aria-expanded", panel.classList.contains(cls) ? "true" : "false");
      new MutationObserver(sync).observe(panel, { attributes: true, attributeFilter: ["class"] });
      sync();
      return true;
    };
    if (!attach()) document.addEventListener("DOMContentLoaded", attach, { once: true });
  }

  bindDisclosure("#profile-backdrop", "#profile-pill-btn");
  bindDisclosure("#hub-notif-popover", "#hub-notif-btn");

  // ==========================================================================
  // STACKING BANNERS — notificações empilhadas (estilo iOS)
  // ==========================================================================
  const _banners = { items: [], stack: null, expanded: false, collapseTimer: null, uid: 0 };
  const BANNER_MAX = 5;
  const BANNER_ICON = {
    info: "info",
    success: "check",
    warning: "alert",
    error: "alert",
  };

  function canHover() {
    return window.matchMedia ? window.matchMedia("(hover: hover) and (pointer: fine)").matches : true;
  }

  function ensureBannerStack() {
    if (_banners.stack && _banners.stack.isConnected) return _banners.stack;
    const s = document.createElement("div");
    s.id = "mo-banner-stack";
    s.className = "mo-banner-stack";
    s.setAttribute("role", "region");
    s.setAttribute("aria-label", "Atualizações");
    s.setAttribute("aria-live", "polite");
    document.body.appendChild(s);
    s.addEventListener("mouseenter", () => {
      if (canHover()) expandBanners();
    });
    s.addEventListener("mouseleave", () => collapseBanners(180));
    s.addEventListener("focusin", () => expandBanners());
    s.addEventListener("focusout", () => collapseBanners(180));
    // Toque: o primeiro toque expande a pilha; o segundo interage com o banner
    s.addEventListener(
      "click",
      (e) => {
        if (!_banners.expanded && _banners.items.length > 1 && !canHover()) {
          const front = _banners.items[0] && _banners.items[0].el;
          // O banner da frente sempre responde ao clique/ação imediata (ex.: abrir subprocesso no Sininho)
          if (front && (e.target === front || front.contains(e.target))) return;
          e.preventDefault();
          e.stopPropagation();
          expandBanners();
        }
      },
      true
    );
    document.addEventListener(
      "pointerdown",
      (e) => {
        if (_banners.expanded && !s.contains(e.target)) collapseBanners(0);
      },
      { passive: true }
    );
    window.addEventListener("resize", layoutBanners, { passive: true });
    _banners.stack = s;
    return s;
  }

  function layoutBanners() {
    const stack = _banners.stack;
    if (!stack) return;
    const list = _banners.items;
    const expanded = _banners.expanded && list.length > 0;
    const frontH = list.length ? list[0].el.offsetHeight : 0;
    let y = 0;
    list.forEach((b, i) => {
      const h = b.el.offsetHeight;
      let ty;
      let sc;
      let op;
      if (expanded) {
        ty = y;
        sc = 1;
        op = 1;
        y += h + 8;
      } else {
        const d = Math.min(i, 3);
        sc = 1 - d * 0.05;
        ty = i === 0 ? 0 : Math.max(0, frontH + d * 8 - h * sc);
        op = i === 0 ? 1 : i <= 2 ? 1 - d * 0.12 : 0;
      }
      b.el.style.transform = `translate3d(0, ${ty}px, 0) scale(${sc})`;
      b.el.style.opacity = String(op);
      b.el.style.zIndex = String(100 - i);
      b.el.classList.toggle("is-behind", i > 0 && !expanded);
      b.el.setAttribute("aria-hidden", i > 2 && !expanded ? "true" : "false");
    });
    const collapsedH = frontH + Math.min(Math.max(list.length - 1, 0), 2) * 8;
    stack.style.height = `${expanded ? Math.max(0, y - 8) : collapsedH}px`;
    stack.classList.toggle("is-expanded", expanded);
  }

  function startBannerTimer(b) {
    clearTimeout(b.timer);
    b.timer = null;
    if (!b.timeout || _banners.expanded) return;
    b.startedAt = Date.now();
    b.timer = setTimeout(() => dismissBanner(b.id), b.remaining);
  }

  function expandBanners() {
    clearTimeout(_banners.collapseTimer);
    if (_banners.expanded) return;
    _banners.expanded = true;
    _banners.items.forEach((b) => {
      if (b.timer) {
        clearTimeout(b.timer);
        b.timer = null;
        b.remaining = Math.max(1200, b.remaining - (Date.now() - b.startedAt));
      }
    });
    layoutBanners();
  }

  function collapseBanners(delay = 0) {
    clearTimeout(_banners.collapseTimer);
    const run = () => {
      if (!_banners.expanded) return;
      _banners.expanded = false;
      _banners.items.forEach(startBannerTimer);
      layoutBanners();
    };
    if (delay > 0) _banners.collapseTimer = setTimeout(run, delay);
    else run();
  }

  function buildBannerEl(item) {
    const el = document.createElement("div");
    el.className = `mo-banner tone-${item.tone}${typeof item.onClick === "function" ? " is-clickable" : ""}`;
    el.setAttribute("role", item.tone === "error" ? "alert" : "status");
    el.dataset.bannerId = item.id;
    const ico = document.createElement("span");
    ico.className = "mo-banner-ico";
    ico.innerHTML = item.iconHtml || iconHtml([BANNER_ICON[item.tone] || "info"], { size: 16 });
    const body = document.createElement("div");
    body.className = "mo-banner-body";
    const title = document.createElement("strong");
    title.className = "mo-banner-title";
    const msg = document.createElement("span");
    msg.className = "mo-banner-msg";
    const meta = document.createElement("span");
    meta.className = "mo-banner-meta";
    meta.style.cssText = "display:none;font-size:11px;opacity:0.72;margin-top:2px;";
    body.append(title, msg, meta);
    el.append(ico, body);
    if (item.actionLabel) {
      const act = document.createElement("button");
      act.type = "button";
      act.className = "mo-banner-action";
      act.textContent = item.actionLabel;
      act.addEventListener("click", (e) => {
        e.stopPropagation();
        try {
          if (typeof item.onAction === "function") item.onAction(item.id);
        } finally {
          if (!item.keepOnAction) dismissBanner(item.id);
        }
      });
      el.appendChild(act);
    }
    const close = document.createElement("button");
    close.type = "button";
    close.className = "mo-banner-close";
    close.setAttribute("aria-label", "Dispensar");
    close.innerHTML = iconHtml(["close"], { size: 12 });
    close.addEventListener("click", (e) => {
      e.stopPropagation();
      dismissBanner(item.id);
    });
    el.appendChild(close);
    const count = document.createElement("span");
    count.className = "mo-banner-count";
    el.appendChild(count);
    item.el = el;
    item.refs = { title, msg, meta, count };
    fillBanner(item);
    wireBannerDrag(el, item);
    el.addEventListener("click", (e) => {
      if (e.target && e.target.closest && e.target.closest("button")) return;
      if (item.suppressClick) {
        item.suppressClick = false;
        item.dragged = false;
        return;
      }
      item.dragged = false;
      if (typeof item.onClick === "function") {
        const cb = item.onClick;
        dismissBanner(item.id);
        try {
          cb(item.id);
        } catch (err) {
          console.error("[motion] banner onClick:", err);
        }
      }
    });
    return el;
  }

  function fillBanner(item) {
    item.refs.title.textContent = item.title || "";
    item.refs.title.style.display = item.title ? "" : "none";
    item.refs.msg.textContent = item.message || "";
    item.refs.msg.style.display = item.message ? "" : "none";
    if (item.refs.meta) {
      item.refs.meta.textContent = item.meta || "";
      item.refs.meta.style.display = item.meta ? "block" : "none";
    }
    item.refs.count.textContent = item.count > 1 ? `${item.count}` : "";
    if (item.el) item.el.classList.toggle("has-count", item.count > 1);
  }

  function wireBannerDrag(el, item) {
    let drag = null;
    el.addEventListener("pointerdown", (e) => {
      if (e.button > 0 || (e.target.closest && e.target.closest("button"))) return;
      item.suppressClick = false;
      drag = { x: e.clientX, y: e.clientY, id: e.pointerId, base: el.style.transform, op: el.style.opacity, moved: false };
      try {
        el.setPointerCapture(e.pointerId);
      } catch (_) {}
    });
    el.addEventListener("pointermove", (e) => {
      if (!drag || e.pointerId !== drag.id) return;
      const dx = e.clientX - drag.x;
      const dy = Math.min(0, e.clientY - drag.y);
      if (!drag.moved && Math.hypot(dx, dy) < 6) return;
      if (!drag.moved) {
        drag.moved = true;
        el.classList.add("is-dragging");
      }
      el.style.transform = `${drag.base} translate3d(${dx}px, ${dy}px, 0)`;
      el.style.opacity = String(Math.max(0.2, 1 - Math.abs(dx) / 260 - Math.abs(dy) / 120));
    });
    const end = (e) => {
      if (!drag || (e && e.pointerId !== drag.id)) return;
      const d = drag;
      drag = null;
      el.classList.remove("is-dragging");
      if (!d.moved) return;
      item.dragged = true;
      item.suppressClick = true;
      setTimeout(() => { item.suppressClick = false; item.dragged = false; }, 450);
      const dx = e ? e.clientX - d.x : 0;
      const dy = e ? e.clientY - d.y : 0;
      if (Math.abs(dx) > 90 || dy < -50) dismissBanner(item.id, { dx: Math.abs(dx) > 90 ? Math.sign(dx) * 460 : 0 });
      else layoutBanners();
    };
    el.addEventListener("pointerup", end);
    el.addEventListener("pointercancel", end);
  }

  /**
   * Empilha um banner no topo. Aceita string ou objeto:
   * { title, message, tone: 'info'|'success'|'warning'|'error', key (agrupa/atualiza), timeout (ms, 0 = fixo),
   *   actionLabel, onAction(id), keepOnAction, onClick(id), onDismiss(id), iconHtml }
   * @returns {string} id do banner
   */
  function pushBanner(opts = {}) {
    const o = typeof opts === "string" ? { message: opts } : opts || {};
    const stack = ensureBannerStack();
    const key = o.key || o.id || null;
    const rawMsg = o.message !== undefined ? o.message : o.body;
    const timeout = typeof o.timeout === "number" ? o.timeout : (typeof o.duration === "number" ? o.duration : 7000);
    const toneMap = { danger: "error", neutral: "info" };
    const normTone = toneMap[o.tone] || o.tone;
    const tone = ["info", "success", "warning", "error"].includes(normTone) ? normTone : "info";

    const existing = key ? _banners.items.find((b) => b.key === key) : null;
    if (existing) {
      Object.assign(existing, {
        title: o.title !== undefined ? o.title : existing.title,
        message: rawMsg !== undefined ? rawMsg : existing.message,
        meta: o.meta !== undefined ? o.meta : existing.meta,
        onClick: o.onClick !== undefined ? o.onClick : existing.onClick,
        count: existing.count + 1,
        remaining: timeout,
        timeout,
      });
      _banners.items.splice(_banners.items.indexOf(existing), 1);
      _banners.items.unshift(existing);
      fillBanner(existing);
      startBannerTimer(existing);
      layoutBanners();
      badgePop(existing.refs.count, { increment: true });
      return existing.id;
    }

    const item = {
      id: `mo-b-${++_banners.uid}`,
      key,
      title: o.title || "",
      message: rawMsg || "",
      meta: o.meta || "",
      tone,
      count: 1,
      timeout,
      remaining: timeout,
      actionLabel: o.actionLabel,
      onAction: o.onAction,
      keepOnAction: o.keepOnAction,
      onClick: o.onClick,
      onDismiss: o.onDismiss,
      iconHtml: o.iconHtml,
      suppressClick: false,
      dragged: false,
      timer: null,
    };
    item.el = buildBannerEl(item);
    item.el.style.opacity = "0";
    item.el.style.transform = "translate3d(0, -120%, 0) scale(0.96)";
    stack.appendChild(item.el);
    _banners.items.unshift(item);
    while (_banners.items.length > BANNER_MAX) {
      dismissBanner(_banners.items[_banners.items.length - 1].id, { silent: true });
    }
    void item.el.offsetHeight; // força reflow: a transição parte do estado inicial
    layoutBanners();
    startBannerTimer(item);
    return item.id;
  }

  function dismissBanner(id, opts = {}) {
    const i = _banners.items.findIndex((b) => b.id === id);
    if (i < 0) return false;
    const [b] = _banners.items.splice(i, 1);
    clearTimeout(b.timer);
    b.el.style.pointerEvents = "none";
    b.el.classList.remove("is-dragging");
    const dx = opts.dx || 0;
    b.el.style.opacity = "0";
    b.el.style.transform = `translate3d(${dx}px, ${dx ? 0 : -(b.el.offsetHeight + 24)}px, 0) scale(0.96)`;
    setTimeout(() => b.el.remove(), isReducedMotion() ? 0 : 420);
    if (!_banners.items.length) _banners.expanded = false;
    layoutBanners();
    if (!opts.silent && typeof b.onDismiss === "function") {
      try {
        b.onDismiss(b.id);
      } catch (_) {}
    }
    return true;
  }

  function clearBanners() {
    _banners.items.slice().forEach((b) => dismissBanner(b.id));
  }

  // ==========================================================================
  // REASONING SCROLL — passos/raciocínio de IA com auto-scroll e máscara de fade
  // ==========================================================================
  function stepIcon(state) {
    return iconHtml(
      { pending: "dot", active: "spinner", done: "check", error: "close" },
      { initial: state, glyphClass: { active: "mo-spin" } }
    );
  }

  /**
   * Monta um bloco de raciocínio em `target`.
   * @param {Element|string} target
   * @param {Object} [opts] - { title, rows (linhas visíveis, padrão 3), steps: [string|{label,state}], active }
   * @returns controller { el, setSteps, push, setActive, complete, fail, destroy }
   */
  function reasoningMount(target, opts = {}) {
    const root = resolveEl(target);
    if (!root) return null;
    root.classList.add("mo-reason");
    root.style.setProperty("--mo-reason-rows", String(opts.rows || 3));
    root.innerHTML =
      '<div class="mo-reason-head"><span class="mo-reason-title"></span><span class="mo-reason-status"></span></div>' +
      '<div class="mo-reason-viewport"><ol class="mo-reason-list"></ol></div>';
    const titleEl = root.querySelector(".mo-reason-title");
    const statusEl = root.querySelector(".mo-reason-status");
    const viewport = root.querySelector(".mo-reason-viewport");
    const listEl = root.querySelector(".mo-reason-list");
    titleEl.textContent = opts.title || "Raciocínio";

    let steps = [];
    let active = -1;
    let rafId = 0;
    let holdUntil = 0;
    let destroyed = false;

    const hold = () => {
      holdUntil = Date.now() + 2500;
      cancelAnimationFrame(rafId);
    };
    ["wheel", "touchstart", "pointerdown"].forEach((ev) => viewport.addEventListener(ev, hold, { passive: true }));

    function updateFade() {
      const max = viewport.scrollHeight - viewport.clientHeight;
      root.style.setProperty("--mo-fade-t", viewport.scrollTop > 2 ? "18px" : "0px");
      root.style.setProperty("--mo-fade-b", max - viewport.scrollTop > 2 ? "18px" : "0px");
    }
    viewport.addEventListener("scroll", updateFade, { passive: true });

    function scrollToActive(immediate) {
      if (destroyed || Date.now() < holdUntil) return;
      const row = listEl.children[active];
      if (!row) {
        updateFade();
        return;
      }
      const max = Math.max(0, viewport.scrollHeight - viewport.clientHeight);
      const target = clamp(row.offsetTop - (viewport.clientHeight - row.offsetHeight) / 2, 0, max);
      cancelAnimationFrame(rafId);
      if (immediate || isReducedMotion()) {
        viewport.scrollTop = target;
        updateFade();
        return;
      }
      const start = viewport.scrollTop;
      const delta = target - start;
      if (Math.abs(delta) < 1) {
        updateFade();
        return;
      }
      const t0 = performance.now();
      const dur = 520;
      const tick = (now) => {
        const p = Math.min(1, (now - t0) / dur);
        viewport.scrollTop = start + delta * (1 - Math.pow(1 - p, 3)); // power3.out
        if (p < 1) rafId = requestAnimationFrame(tick);
      };
      rafId = requestAnimationFrame(tick);
    }

    function paint() {
      const doneN = steps.filter((s) => s.state === "done").length;
      statusEl.textContent = steps.length ? `${doneN}/${steps.length}` : "";
      steps.forEach((s, i) => {
        let li = listEl.children[i];
        if (!li) {
          li = document.createElement("li");
          li.className = "mo-reason-step is-entering";
          li.innerHTML = `${stepIcon(s.state)}<span class="mo-reason-txt"></span>`;
          listEl.appendChild(li);
          setTimeout(() => li.classList.remove("is-entering"), 500);
        }
        li.dataset.state = s.state;
        li.querySelector(".mo-reason-txt").textContent = s.label;
        iconSet(li, s.state);
      });
      while (listEl.children.length > steps.length) listEl.lastChild.remove();
      updateFade();
    }

    function normalize(arr) {
      return (arr || []).map((s) => (typeof s === "string" ? { label: s, state: "pending" } : { label: s.label || "", state: s.state || "pending" }));
    }

    function setActive(i) {
      active = clamp(i, -1, steps.length - 1);
      steps.forEach((s, idx) => {
        if (s.state === "error") return;
        s.state = idx < active ? "done" : idx === active ? "active" : "pending";
      });
      paint();
      scrollToActive(false);
    }

    const api = {
      el: root,
      setSteps(arr, activeIndex) {
        steps = normalize(arr);
        listEl.innerHTML = "";
        setActive(typeof activeIndex === "number" ? activeIndex : steps.findIndex((s) => s.state === "active"));
        scrollToActive(true);
        return api;
      },
      push(label, o = {}) {
        steps.push({ label: String(label), state: "pending" });
        if (o.activate !== false) setActive(steps.length - 1);
        else paint();
        return api;
      },
      setActive(i) {
        setActive(i);
        return api;
      },
      complete(statusText) {
        steps.forEach((s) => {
          if (s.state !== "error") s.state = "done";
        });
        active = steps.length - 1;
        paint();
        if (statusText) statusEl.textContent = statusText;
        scrollToActive(false);
        return api;
      },
      fail(message) {
        if (active >= 0 && steps[active]) steps[active].state = "error";
        if (message) steps.push({ label: String(message), state: "error" });
        active = steps.length - 1;
        paint();
        scrollToActive(false);
        return api;
      },
      destroy() {
        destroyed = true;
        cancelAnimationFrame(rafId);
        root.classList.remove("mo-reason");
        root.innerHTML = "";
      },
    };

    if (opts.steps) api.setSteps(opts.steps, typeof opts.active === "number" ? opts.active : 0);
    return api;
  }


  /**
   * Renderiza HTML de um controle de busca morphing ("botão que vira campo")
   * usando GSAP Flip.
   */
  function renderMorphSearch({
    id,
    value = "",
    placeholder = "Buscar...",
    buttonLabel = "Buscar",
    onInputExpr = "",
    onEnterExpr = "",
    ariaLabel = "Buscar",
    extraClass = "",
  }) {
    const valStr = String(value || "");
    const isOpen = valStr.length > 0 || _openSearches.has(id);
    const escAttr = (s) =>
      String(s ?? "")
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&#39;");
    const keydownAttr = onEnterExpr
      ? `onkeydown="if(event.key==='Enter'){event.preventDefault();${onEnterExpr}}"`
      : "";

    return `
      <div class="mo-search-morph ${isOpen ? "is-open" : ""} ${escAttr(extraClass)}" data-mo-search="${escAttr(id)}" data-flip-id="mo-search-${escAttr(id)}">
        <button type="button" class="mo-search-trigger" data-mo-search-open="${escAttr(id)}" aria-label="${escAttr(ariaLabel)}" aria-expanded="${isOpen ? "true" : "false"}">
          <svg class="mo-search-ico" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>
          <span class="mo-search-trigger-txt">${escAttr(buttonLabel)}</span>
        </button>
        <div class="mo-search-field">
          <svg class="mo-search-ico" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>
          <input type="search" class="mo-search-input" data-mo-search-input="${escAttr(id)}" placeholder="${escAttr(placeholder)}" value="${escAttr(valStr)}" ${onInputExpr ? `oninput="${onInputExpr}"` : ""} ${keydownAttr} autocomplete="off" />
          <span class="mo-search-spinner" aria-hidden="true"></span>
          <button type="button" class="mo-search-close" data-mo-search-close="${escAttr(id)}" aria-label="Fechar busca" title="Fechar (Esc)">✕</button>
        </div>
      </div>
    `;
  }

  function setSearchOpen(id, open, opts = {}) {
    const wrap = document.querySelector(`.mo-search-morph[data-mo-search="${CSS.escape(id)}"]`);
    if (!wrap) {
      if (open) _openSearches.add(id);
      else _openSearches.delete(id);
      return;
    }

    const currentlyOpen = wrap.classList.contains("is-open");
    if (currentlyOpen === open) {
      if (open && opts.focus !== false) {
        const inp = wrap.querySelector(".mo-search-input");
        if (inp) inp.focus();
      }
      return;
    }

    const row = wrap.closest(".sh-search-row, .mo-search-row") || wrap.parentElement;
    const targets = row
      ? Array.from(row.children)
      : [wrap];

    const mutate = () => {
      wrap.classList.toggle("is-open", open);
      const trigger = wrap.querySelector(".mo-search-trigger");
      if (trigger) trigger.setAttribute("aria-expanded", open ? "true" : "false");
      if (open) _openSearches.add(id);
      else _openSearches.delete(id);
    };

    if (isReducedMotion() || !ensureRegistered()) {
      mutate();
      if (open && opts.focus !== false) {
        const inp = wrap.querySelector(".mo-search-input");
        if (inp) inp.focus();
      }
      return;
    }

    const Flip = window.Flip;
    const state = Flip.getState(targets, { simple: true });
    mutate();

    Flip.from(state, {
      duration: open ? 0.34 : 0.24,
      ease: EASE_GSAP,
      absolute: false,
      prune: true,
      simple: true,
      scale: false,
      onComplete: () => {
        try {
          window.ScrollTrigger.refresh();
        } catch (_) {}
      },
    });

    if (open && opts.focus !== false) {
      requestAnimationFrame(() => {
        const inp = wrap.querySelector(".mo-search-input");
        if (inp) {
          inp.focus();
          const len = inp.value.length;
          try {
            inp.setSelectionRange(len, len);
          } catch (_) {}
        }
      });
    }
  }

  function restoreSearchFocus(id, caretPos) {
    requestAnimationFrame(() => {
      const inp = document.querySelector(`[data-mo-search-input="${CSS.escape(id)}"]`);
      if (!inp) return;
      inp.focus({ preventScroll: true });
      const pos = typeof caretPos === "number" ? caretPos : inp.value.length;
      try {
        inp.setSelectionRange(pos, pos);
      } catch (_) {}
    });
  }

  // Delegação global para todos os controles de busca morphing
  document.addEventListener("click", (e) => {
    const openBtn = e.target.closest("[data-mo-search-open]");
    if (openBtn) {
      e.preventDefault();
      e.stopPropagation();
      setSearchOpen(openBtn.dataset.moSearchOpen, true, { focus: true });
      return;
    }

    const closeBtn = e.target.closest("[data-mo-search-close]");
    if (closeBtn) {
      e.preventDefault();
      e.stopPropagation();
      const id = closeBtn.dataset.moSearchClose;
      const wrap = closeBtn.closest(".mo-search-morph");
      const inp = wrap ? wrap.querySelector(".mo-search-input") : null;
      if (inp && inp.value) {
        inp.value = "";
        inp.dispatchEvent(new Event("input", { bubbles: true }));
      }
      setSearchOpen(id, false);
    }
  });

  document.addEventListener("keydown", (e) => {
    if (e.key !== "Escape") return;
    const inp = e.target.closest && e.target.closest("[data-mo-search-input]");
    if (!inp) return;
    const id = inp.dataset.moSearchInput;
    if (inp.value) {
      inp.value = "";
      inp.dispatchEvent(new Event("input", { bubbles: true }));
    }
    inp.blur();
    setSearchOpen(id, false);
  });

  document.addEventListener(
    "focusout",
    (e) => {
      const inp = e.target.closest && e.target.closest("[data-mo-search-input]");
      if (!inp) return;
      const id = inp.dataset.moSearchInput;
      const wrap = inp.closest(".mo-search-morph");
      setTimeout(() => {
        if (!wrap || !wrap.isConnected) return;
        if (wrap.contains(document.activeElement)) return;
        if (!inp.value.trim()) {
          setSearchOpen(id, false);
        }
      }, 120);
    },
    true
  );

  function refresh() {
    if (!hasGSAP() || isReducedMotion()) return;
    try {
      window.ScrollTrigger.refresh();
    } catch (_) {}
  }

  /* =========================================================================
   * 8. SIDEBAR DESKTOP (AUTO-COLAPSO + REORGANIZAÇÃO COESA + TOOLTIPS)
   * ========================================================================= */
  const SIDEBAR_PREF_KEY = "scont_sidebar_state_v2";
  const SIDEBAR_DESKTOP_MIN = 1024;
  const SIDEBAR_HOVER_CLOSE_MS = 200;
  const SIDEBAR_GROUPS = [
    { key: "operacao", label: "Operação", tabs: ["overview", "siloms_hub", "racs_hub"] },
    { key: "sistemas", label: "Sistemas", tabs: ["kanban", "sigadaer_hub", "zimbra_hub"] },
    { key: "ferramentas", label: "Ferramentas", tabs: ["pdf", "cockpit"] },
  ];
  const SIDEBAR_TOOLTIPS = {
    overview: "Visão Geral",
    siloms_hub: "Contratos",
    racs_hub: "RACS",
    kanban: "SILOMS",
    sigadaer_hub: "SIGADAER",
    zimbra_hub: "Zimbra",
    pdf: "PAG · PDF",
    cockpit: "Cabine",
  };

  let _sidebarInitialized = false;
  let _sidebarOrganizing = false;
  let _sidebarObserver = null;
  let _sidebarTooltipEl = null;
  let _sidebarHoverTimer = null;
  let _sidebarHoverOpen = false;

  function readSidebarPref() {
    try {
      const raw = JSON.parse(localStorage.getItem(SIDEBAR_PREF_KEY) || "null");
      if (raw && typeof raw.pinned === "boolean") {
        return { pinned: raw.pinned };
      }
    } catch (_) {}
    return { pinned: false };
  }

  function writeSidebarPref(pref) {
    try {
      localStorage.setItem(SIDEBAR_PREF_KEY, JSON.stringify({ pinned: Boolean(pref && pref.pinned) }));
    } catch (_) {}
  }

  function ensureSidebarTooltipEl() {
    if (_sidebarTooltipEl && _sidebarTooltipEl.isConnected) return _sidebarTooltipEl;
    let el = document.getElementById("scont-sidebar-tooltip");
    if (!el) {
      el = document.createElement("div");
      el.id = "scont-sidebar-tooltip";
      el.className = "sidebar-float-tooltip";
      el.setAttribute("role", "tooltip");
      el.setAttribute("aria-hidden", "true");
      document.body.appendChild(el);
    }
    _sidebarTooltipEl = el;
    return el;
  }

  function hideSidebarTooltip() {
    if (!_sidebarTooltipEl) return;
    _sidebarTooltipEl.classList.remove("is-visible");
    _sidebarTooltipEl.setAttribute("aria-hidden", "true");
  }

  function showSidebarTooltip(targetEl) {
    if (!targetEl || window.innerWidth < SIDEBAR_DESKTOP_MIN) return;
    if (document.documentElement.dataset.sidebarCollapsed !== "true") return;
    if (targetEl.classList.contains("cockpit-tab-btn")) return; // Cabine possui tooltip próprio
    const label = targetEl.getAttribute("data-sidebar-tooltip") || targetEl.getAttribute("aria-label") || "";
    if (!label) return;
    const tip = ensureSidebarTooltipEl();
    tip.textContent = label;
    const rect = targetEl.getBoundingClientRect();
    tip.style.left = `${Math.round(rect.right + 10)}px`;
    tip.style.top = `${Math.round(rect.top + rect.height / 2)}px`;
    tip.setAttribute("aria-hidden", "false");
    tip.classList.add("is-visible");
  }

  function organizeSidebarItems() {
    const inner = document.querySelector("#scont-tabbar .tab-bar-inner");
    if (!inner || _sidebarOrganizing) return;
    _sidebarOrganizing = true;
    try {
      const btnMap = new Map();
      const extras = [];
      inner.querySelectorAll(":scope > .tab-btn").forEach((btn) => {
        const key = btn.dataset.tab || "";
        if (key && !btnMap.has(key)) btnMap.set(key, btn);
        else extras.push(btn);
      });

      const knownTabs = new Set();
      SIDEBAR_GROUPS.forEach((g) => g.tabs.forEach((t) => knownTabs.add(t)));
      btnMap.forEach((btn, key) => {
        if (!knownTabs.has(key)) extras.push(btn);
      });

      const desiredNodes = [];
      SIDEBAR_GROUPS.forEach((group, gIdx) => {
        const present = group.tabs.map((t) => btnMap.get(t)).filter(Boolean);
        if (!present.length) return;
        let heading = inner.querySelector(`:scope > .sidebar-section-label[data-sidebar-group="${group.key}"]`);
        if (!heading) {
          heading = document.createElement("div");
          heading.className = "sidebar-section-label";
          heading.dataset.sidebarGroup = group.key;
          heading.setAttribute("aria-hidden", "true");
          heading.innerHTML = `<span class="sidebar-section-text">${group.label}</span>`;
        } else {
          const textEl = heading.querySelector(".sidebar-section-text");
          if (textEl && textEl.textContent !== group.label) textEl.textContent = group.label;
        }
        heading.classList.toggle("is-first", gIdx === 0);
        desiredNodes.push(heading);
        present.forEach((btn) => {
          const tabKey = btn.dataset.tab || "";
          const tip = SIDEBAR_TOOLTIPS[tabKey] || btn.textContent.trim();
          if (tip) btn.setAttribute("data-sidebar-tooltip", tip);
          desiredNodes.push(btn);
        });
      });

      extras.forEach((btn) => desiredNodes.push(btn));

      // Remove headings órfãos
      inner.querySelectorAll(":scope > .sidebar-section-label").forEach((h) => {
        if (!desiredNodes.includes(h)) h.remove();
      });

      // Aplica ordenação somente se o DOM atual diferir do desejado
      const currentChildren = Array.from(inner.children);
      let sameOrder = currentChildren.length === desiredNodes.length;
      if (sameOrder) {
        for (let i = 0; i < desiredNodes.length; i++) {
          if (currentChildren[i] !== desiredNodes[i]) {
            sameOrder = false;
            break;
          }
        }
      }
      if (!sameOrder) {
        const frag = document.createDocumentFragment();
        desiredNodes.forEach((node) => frag.appendChild(node));
        inner.appendChild(frag);
      }
    } finally {
      _sidebarOrganizing = false;
    }
  }

  function updateSidebarToggleUI(collapsed, opts = {}) {
    const btn = document.getElementById("sidebar-toggle-btn");
    if (!btn) return;
    const pinned = Boolean(opts.pinned);
    const hover = Boolean(opts.hover);
    btn.setAttribute("aria-expanded", collapsed ? "false" : "true");
    const actionLabel = pinned ? "Recolher menu lateral" : "Fixar menu lateral aberto";
    btn.setAttribute("aria-label", actionLabel);
    btn.setAttribute("data-sidebar-tooltip", pinned ? "Recolher menu (⌘\\)" : "Fixar menu (⌘\\)");
    btn.setAttribute("title", actionLabel);
    const txt = btn.querySelector(".sidebar-toggle-label");
    if (txt) txt.textContent = pinned ? "Recolher menu" : (hover ? "Fixar menu" : "Expandir");
    btn.dataset.autoMode = pinned ? "false" : "true";
  }

  function applySidebarState(collapsed, opts = {}) {
    const root = document.documentElement;
    const isDesktop = window.innerWidth >= SIDEBAR_DESKTOP_MIN;
    const effective = isDesktop ? Boolean(collapsed) : false;
    const hover = isDesktop && !effective && Boolean(opts.hover);
    const pinned = isDesktop && !effective && !hover;
    const prev = root.dataset.sidebarCollapsed === "true";
    const prevHover = root.dataset.sidebarHover === "true";

    root.dataset.sidebarCollapsed = effective ? "true" : "false";
    root.dataset.sidebarHover = hover ? "true" : "false";
    root.dataset.sidebarAuto = pinned ? "false" : "true";
    updateSidebarToggleUI(effective, { pinned, hover });
    hideSidebarTooltip();

    if (prev !== effective || prevHover !== hover) {
      try {
        window.dispatchEvent(new CustomEvent("scont:sidebar-change", { detail: { collapsed: effective, hover, pinned } }));
      } catch (_) {}
      if (!hover) setTimeout(refresh, 220);
    }
  }

  function clearSidebarHoverTimer() {
    if (_sidebarHoverTimer) {
      clearTimeout(_sidebarHoverTimer);
      _sidebarHoverTimer = null;
    }
  }

  function syncSidebarResponsive() {
    clearSidebarHoverTimer();
    _sidebarHoverOpen = false;
    if (window.innerWidth < SIDEBAR_DESKTOP_MIN) {
      applySidebarState(false, { hover: false });
      return;
    }
    const pref = readSidebarPref();
    applySidebarState(!pref.pinned, { hover: false });
  }

  function setSidebarCollapsed(collapsed, manual = true) {
    clearSidebarHoverTimer();
    _sidebarHoverOpen = false;
    const pinned = !Boolean(collapsed);
    if (manual) writeSidebarPref({ pinned });
    applySidebarState(Boolean(collapsed), { hover: false });
  }

  function toggleSidebar() {
    if (window.innerWidth < SIDEBAR_DESKTOP_MIN) return;
    const pref = readSidebarPref();
    const nextPinned = !pref.pinned;
    clearSidebarHoverTimer();
    _sidebarHoverOpen = false;
    writeSidebarPref({ pinned: nextPinned });
    applySidebarState(!nextPinned, { hover: false });
  }

  function initSidebar() {
    if (_sidebarInitialized) {
      organizeSidebarItems();
      syncSidebarResponsive();
      return;
    }
    const nav = document.getElementById("scont-tabbar");
    const inner = nav ? nav.querySelector(".tab-bar-inner") : null;
    if (!nav || !inner) return;
    _sidebarInitialized = true;

    organizeSidebarItems();
    syncSidebarResponsive();

    if (typeof MutationObserver !== "undefined") {
      _sidebarObserver = new MutationObserver(() => {
        if (!_sidebarOrganizing) organizeSidebarItems();
      });
      _sidebarObserver.observe(inner, { childList: true });
    }

    let resizeTimer = null;
    window.addEventListener("resize", () => {
      if (resizeTimer) clearTimeout(resizeTimer);
      resizeTimer = setTimeout(() => syncSidebarResponsive(), 90);
    }, { passive: true });

    // Auto-expansão ao passar o mouse/focar e auto-colapso ao sair ou clicar em uma aba (quando não fixada)
    nav.addEventListener("pointerenter", (e) => {
      if (window.innerWidth < SIDEBAR_DESKTOP_MIN) return;
      if (e.pointerType === "touch") return;
      if (readSidebarPref().pinned) return;
      clearSidebarHoverTimer();
      _sidebarHoverOpen = true;
      applySidebarState(false, { hover: true });
    });

    nav.addEventListener("pointerleave", (e) => {
      if (window.innerWidth < SIDEBAR_DESKTOP_MIN) return;
      if (e.pointerType === "touch") return;
      if (readSidebarPref().pinned) return;
      clearSidebarHoverTimer();
      _sidebarHoverTimer = setTimeout(() => {
        _sidebarHoverTimer = null;
        if (readSidebarPref().pinned) return;
        _sidebarHoverOpen = false;
        applySidebarState(true, { hover: false });
      }, SIDEBAR_HOVER_CLOSE_MS);
    });

    // Tooltips flutuantes no modo recolhido
    nav.addEventListener("pointerover", (e) => {
      const t = e.target.closest(".tab-btn, #sidebar-toggle-btn");
      if (t) showSidebarTooltip(t);
    });
    nav.addEventListener("pointerout", (e) => {
      const t = e.target.closest(".tab-btn, #sidebar-toggle-btn");
      if (t && !t.contains(e.relatedTarget)) hideSidebarTooltip();
    });
    nav.addEventListener("focusin", (e) => {
      const t = e.target.closest(".tab-btn, #sidebar-toggle-btn");
      if (t) showSidebarTooltip(t);
    });
    nav.addEventListener("focusout", (e) => {
      hideSidebarTooltip();
      if (window.innerWidth < SIDEBAR_DESKTOP_MIN || readSidebarPref().pinned) return;
      if (_sidebarHoverOpen && !nav.contains(e.relatedTarget)) {
        clearSidebarHoverTimer();
        _sidebarHoverTimer = setTimeout(() => {
          _sidebarHoverTimer = null;
          if (!readSidebarPref().pinned && !nav.matches(":hover")) {
            _sidebarHoverOpen = false;
            applySidebarState(true, { hover: false });
          }
        }, SIDEBAR_HOVER_CLOSE_MS);
      }
    });
    nav.addEventListener("click", (e) => {
      hideSidebarTooltip();
      if (window.innerWidth < SIDEBAR_DESKTOP_MIN) return;
      if (e.target.closest("#sidebar-toggle-btn")) return;
      if (e.target.closest(".tab-btn") && !readSidebarPref().pinned) {
        clearSidebarHoverTimer();
        _sidebarHoverOpen = false;
        applySidebarState(true, { hover: false });
      }
    });

    // Atalho Cmd/Ctrl + \ para alternar fixação da sidebar no desktop
    document.addEventListener("keydown", (e) => {
      if ((e.metaKey || e.ctrlKey) && e.key === "\\" && !e.shiftKey && !e.altKey) {
        const tag = (e.target && e.target.tagName || "").toLowerCase();
        if (tag === "input" || tag === "textarea" || tag === "select" || (e.target && e.target.isContentEditable)) return;
        e.preventDefault();
        toggleSidebar();
      }
    });
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", initSidebar, { once: true });
  } else {
    queueMicrotask(initSidebar);
  }

  function expandInlinePanel(target, opts = {}) {
    const el = resolveEl(target);
    if (!el) return;
    el.getAnimations().forEach((a) => {
      if (a.id === "mo-inline-panel") a.cancel();
    });
    const wasOpen = el.classList.contains("is-open");
    el.classList.add("is-open");
    el.setAttribute("aria-hidden", "false");
    if (isReducedMotion() || wasOpen) {
      el.style.height = "";
      el.style.opacity = "";
      el.style.transform = "";
      el.style.overflow = "";
      if (typeof opts.onComplete === "function") opts.onComplete(el);
      return;
    }
    el.style.overflow = "hidden";
    el.style.height = "auto";
    const endH = el.getBoundingClientRect().height;
    el.style.height = "0px";
    const anim = el.animate(
      [
        { height: "0px", opacity: 0, transform: "translate3d(0, -8px, 0)" },
        { height: `${Math.max(1, endH)}px`, opacity: 1, transform: "translate3d(0, 0, 0)" },
      ],
      { duration: opts.duration || 320, easing: EASE_CSS, fill: "none" }
    );
    anim.id = "mo-inline-panel";
    const cleanup = () => {
      el.style.height = "";
      el.style.opacity = "";
      el.style.transform = "";
      el.style.overflow = "";
      if (typeof opts.onComplete === "function") opts.onComplete(el);
    };
    anim.onfinish = cleanup;
    anim.oncancel = cleanup;
  }

  function collapseInlinePanel(target, opts = {}) {
    const el = resolveEl(target);
    if (!el) return;
    el.getAnimations().forEach((a) => {
      if (a.id === "mo-inline-panel") a.cancel();
    });
    const finish = () => {
      el.classList.remove("is-open");
      el.setAttribute("aria-hidden", "true");
      el.style.height = "";
      el.style.opacity = "";
      el.style.transform = "";
      el.style.overflow = "";
      if (typeof opts.onComplete === "function") opts.onComplete(el);
    };
    if (isReducedMotion() || !el.classList.contains("is-open")) {
      finish();
      return;
    }
    const startH = el.getBoundingClientRect().height;
    if (startH <= 1) {
      finish();
      return;
    }
    el.style.overflow = "hidden";
    const anim = el.animate(
      [
        { height: `${startH}px`, opacity: 1, transform: "translate3d(0, 0, 0)" },
        { height: "0px", opacity: 0, transform: "translate3d(0, -6px, 0)" },
      ],
      { duration: opts.duration || 220, easing: EASE_CSS, fill: "none" }
    );
    anim.id = "mo-inline-panel";
    anim.onfinish = finish;
    anim.oncancel = finish;
  }

  function staggerReveal(container, selector = ".ck-chat-card", opts = {}) {
    const root = resolveEl(container);
    if (!root || isReducedMotion()) return;
    const nodes = Array.from(root.querySelectorAll(selector)).slice(0, opts.max || 8);
    const step = opts.stagger || 24;
    const duration = opts.duration || 220;
    nodes.forEach((node, idx) => {
      if (typeof node.animate !== "function") return;
      node.animate(
        [
          { opacity: 0, transform: "translate3d(0, 6px, 0)" },
          { opacity: 1, transform: "translate3d(0, 0, 0)" },
        ],
        { duration, delay: idx * step, easing: EASE_CSS, fill: "backwards" }
      );
    });
  }

  const API = {
    EASE_CSS,
    EASE_GSAP,
    isReducedMotion,
    hasGSAP,
    initScrollCards,
    initKanbanScroll,
    revertScope,
    revertAll,
    flipAccordion,
    flipContainer,
    resize,
    expandInlinePanel,
    collapseInlinePanel,
    staggerReveal,
    renderMorphSearch,
    setSearchOpen,
    setSearchLoading,
    scheduleSearch,
    restoreSearchFocus,
    isSearchOpen: (id) => _openSearches.has(id),
    iconHtml,
    iconSet,
    iconFlash,
    flashCopied,
    pulse,
    badgePop,
    setBadge,
    popBadge,
    ring,
    menuOpen,
    menuClose,
    bindDisclosure,
    pushBanner,
    dismissBanner,
    clearBanners,
    expandBanners,
    collapseBanners,
    reasoningMount,
    initSidebar,
    toggleSidebar,
    setSidebarCollapsed,
    organizeSidebarItems,
    refresh,
  };

  window.SCONT_MOTION = API;
  window.ScontMotion = API;
})();
