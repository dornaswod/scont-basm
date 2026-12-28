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

  /**
   * Morphing de Container (GSAP Flip) estilo acordeão inteligente para cards.
   *
   * @param {Object} opts
   * @param {HTMLElement} opts.gridEl - Grade/lista contendo os cards
   * @param {HTMLElement} opts.cardEl - Card alvo clicado (.mo-morph-card)
   * @param {boolean} opts.expanding - true para abrir, false para fechar
   * @param {Function} opts.mutate - Callback síncrono que altera DOM e classes (.is-expanded, detalhes)
   * @param {Function} [opts.onComplete] - Callback opcional ao fim do Flip
   */
  function flipAccordion({ gridEl, cardEl, expanding, mutate, onComplete }) {
    if (!cardEl || typeof mutate !== "function") return;

    const runRefresh = () => {
      if (hasGSAP()) {
        try {
          window.ScrollTrigger.refresh();
        } catch (_) {}
      }
      if (typeof onComplete === "function") onComplete();
    };

    if (isReducedMotion() || !ensureRegistered()) {
      mutate();
      runRefresh();
      return;
    }

    const gsap = window.gsap;
    const Flip = window.Flip;
    const scopeEl = gridEl || cardEl.parentElement || document.body;

    // Captura todos os cards da grade + elementos compartilhados (título, badges, chevron, valor)
    const flipTargets = Array.from(
      scopeEl.querySelectorAll(".mo-morph-card, [data-flip-id]")
    );
    if (!flipTargets.includes(cardEl)) flipTargets.push(cardEl);

    const runFlip = () => {
      const state = Flip.getState(flipTargets, { simple: true });

      mutate();

      // Prepara entrada escalonada do conteúdo interno do card recém-expandido
      const newDetailItems = expanding
        ? Array.from(cardEl.querySelectorAll(".mo-detail-stagger"))
        : [];
      if (newDetailItems.length) {
        gsap.set(newDetailItems, { opacity: 0, y: 6 });
      }

      Flip.from(state, {
        duration: 0.28,
        ease: "power2.out",
        absolute: false,
        nested: true,
        prune: true,
        simple: true,
        scale: false,
        onComplete: runRefresh,
      });

      if (newDetailItems.length) {
        gsap.to(newDetailItems, {
          y: 0,
          opacity: 1,
          duration: 0.22,
          stagger: 0.02,
          ease: "power2.out",
          delay: 0.05,
          overwrite: true,
          clearProps: "transform,opacity",
        });
      }
    };

    // Ao recolher (ou fechar um card anterior), esconde conteúdo interno rapidamente antes do retorno
    const prevExpanded = expanding
      ? Array.from(scopeEl.querySelectorAll(".mo-morph-card.is-expanded")).filter(
          (el) => el !== cardEl
        )
      : [cardEl];

    const outgoingItems = prevExpanded.flatMap((el) =>
      Array.from(el.querySelectorAll(".mo-detail-stagger"))
    );

    if (!expanding && outgoingItems.length) {
      gsap.to(outgoingItems, {
        opacity: 0,
        y: 8,
        duration: 0.16,
        ease: "power2.in",
        overwrite: true,
        onComplete: runFlip,
      });
    } else {
      if (outgoingItems.length) {
        gsap.set(outgoingItems, { opacity: 0 });
      }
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
      return;
    }
    const gsap = window.gsap;
    const Flip = window.Flip;
    const targets = opts.targets
      ? Array.from(opts.targets)
      : [containerEl, ...Array.from(containerEl.querySelectorAll("[data-flip-id]"))];
    const state = Flip.getState(targets, { simple: true });
    mutate();
    Flip.from(state, {
      duration: opts.duration || 0.26,
      ease: opts.ease || "power2.out",
      absolute: false,
      nested: true,
      prune: true,
      simple: true,
      scale: false,
      onComplete: () => {
        try {
          window.ScrollTrigger.refresh();
        } catch (_) {}
        if (typeof opts.onComplete === "function") opts.onComplete();
      },
    });
    if (opts.staggerSelector) {
      const items = Array.from(containerEl.querySelectorAll(opts.staggerSelector));
      if (items.length) {
        gsap.fromTo(
          items,
          { opacity: 0, y: 6 },
          {
            opacity: 1,
            y: 0,
            duration: 0.2,
            stagger: 0.018,
            ease: "power2.out",
            delay: 0.04,
            overwrite: true,
            clearProps: "transform,opacity",
          }
        );
      }
    }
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
      duration: open ? 0.24 : 0.2,
      ease: "power2.out",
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

  window.SCONT_MOTION = {
    isReducedMotion,
    hasGSAP,
    initScrollCards,
    initKanbanScroll,
    revertScope,
    revertAll,
    flipAccordion,
    flipContainer,
    renderMorphSearch,
    setSearchOpen,
    setSearchLoading,
    scheduleSearch,
    restoreSearchFocus,
    isSearchOpen: (id) => _openSearches.has(id),
    refresh,
  };
})();
