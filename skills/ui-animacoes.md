# Sistema de UI e Animações (`scont-basm`)

Motor unificado de animações a **60 fps** (estilo Apple) implementado em `motion.js` e `motion.css`, respeitando `prefers-reduced-motion: reduce` e compatível com desktop e mobile (`375px`+).

API global exposta em **`window.ScontMotion`** (com alias retrocompatível `window.SCONT_MOTION`).

## Princípios e Curva Padrão
- **Curva única `ease-out resize`:** `--mo-ease-out: cubic-bezier(0.22, 1, 0.36, 1)` (CSS/WAAPI) e `power3.out` (GSAP Flip/ScrollTrigger).
- **GPU-only:** priorizar `transform`, `opacity` e `clip-path`.
- **Acessibilidade:** qualquer animação é desativada automaticamente quando `window.ScontMotion.isReducedMotion()` é `true` ou via `@media (prefers-reduced-motion: reduce)`.
- **Cache PWA:** ao alterar `motion.js` ou `motion.css`, incrementar `CACHE_NAME` em `sw.js` e os query params `?v=` em `index.html`.

---

## 1. Transição de entrada de abas
- Contida no viewport da área de conteúdo (`.app-content` e `.pdf-app-shell` usam `overflow: clip; isolation: isolate; z-index: 0;`, abaixo de `.top-header` `z-index: 30`).
- Classes `.tab-enter-right` / `.tab-enter-left` aplicam `moTabRise` (`opacity 0 → 1` + `translate3d(0, 10px, 0) → 0` em `240ms var(--mo-ease-out)`), sem nunca invadir o cabeçalho.

---

## 2. Expansão de card unificada + `ease-out resize`
- **Container unificado:** `.mo-morph-card` concentra fundo, `border-radius`, `border-color` e `box-shadow` no mesmo elemento animado (`.is-morphing` / `.is-resizing` aplicam `overflow: clip` durante a transição).
- **Cards em grade (GSAP Flip):**
  ```js
  window.ScontMotion.flipAccordion({ gridEl, cardEl, expanding, mutate, onComplete });
  ```
- **Acordeões internos (GSAP Flip):**
  ```js
  window.ScontMotion.flipContainer(containerEl, mutate, { duration, ease, staggerSelector, onComplete });
  ```
- **Resize genérico (WAAPI, sem dependência de GSAP — suporta re-render que recria o nó):**
  ```js
  window.ScontMotion.resize('#overview-movements-card', () => {
    // mutação síncrona de DOM
  }, { duration: 460, fade: '#mov-list-slot', onComplete });
  ```
  O primeiro argumento aceita `Element`, seletor CSS (`string`) ou função `() => Element`.
- **`<details>` nativos:** animados automaticamente por delegação global com `ease-out resize` e chevron rotativo (adicione `data-mo-native="1"` apenas se quiser optar por comportamento nativo sem animação).

---

## 3. Flipping Chevron, Menu `+ Novo` Orgânico e Busca
- **Flipping chevron:** adicione a classe `.mo-chev` em qualquer `<svg>` chevron dentro de um gatilho que alterne `aria-expanded="true"` ou `.is-open` — o ícone gira `180deg` com `var(--mo-ease-out)`.
  - Para sincronizar `aria-expanded` automaticamente com a classe de um painel/backdrop:
    ```js
    window.ScontMotion.bindDisclosure('#meu-painel', '#meu-botao', 'open');
    ```
  - Em cards/acordeões, `.mo-chevron` e `.hub-flow-chevron` já aplicam rotação `180deg` via máscara SVG.
- **Menu dropdown com morph orgânico (mesma linguagem da busca/lupa):**
  ```js
  window.ScontMotion.menuOpen(menuEl, triggerBtn);
  window.ScontMotion.menuClose(menuEl, triggerBtn);
  ```
- **Busca morphing com micro-animação de filtro (sem salto de layout):**
  ```js
  const html = window.ScontMotion.renderMorphSearch({
    id: 'minha-busca', value, placeholder: 'Buscar...', onInputExpr: '...'
  });
  window.ScontMotion.scheduleSearch('minha-busca', filtrarFn, { delay: 220 });
  ```
  Enquanto `.is-filtering` está ativo, a lupa faz morph para o spinner na mesma posição (`left: 11px`), uma linha de varredura percorre a base do campo e a lista de resultados suaviza a opacidade sem deslocamento de layout.

---

## 4. Morphing Icons
- **HTML declarativo:**
  ```js
  const html = window.ScontMotion.iconHtml(['refresh', 'check'], { initial: 'refresh', size: 16 });
  // ou mapa de estados:
  const html2 = window.ScontMotion.iconHtml({ idle: 'copy', done: 'check' }, { initial: 'idle', size: 14 });
  ```
  Ícones disponíveis: `refresh`, `check`, `copy`, `plus`, `close`, `chevron`, `bell`, `filter`, `dot`, `spinner`, `alert`, `info`, `eye`, `eyeOff`.
- **Troca de estado e flash temporário:**
  ```js
  window.ScontMotion.iconSet(el, 'check');
  window.ScontMotion.iconFlash(btnEl, 'check', 1400);
  ```
- **Copiar → Copiado:**
  ```js
  window.ScontMotion.flashCopied(triggerEl, 1500);
  ```
- **Pulso em bolinhas de prioridade / indicadores:**
  ```js
  window.ScontMotion.pulse(document.querySelectorAll('.prio-dot-core'));
  ```

---

## 5. Diagonal Badge Pop (Sininho de Notificações)
```js
window.ScontMotion.setBadge(badgeEl, count, { bellEl });
window.ScontMotion.popBadge(badgeEl, count); // atalho Realtime (detecta #hub-notif-btn automaticamente)
// ou disparo manual do pop diagonal (origem inferior-esquerda → superior-direita):
window.ScontMotion.badgePop(badgeEl, { increment: true });
window.ScontMotion.ring(bellEl);
```
- Quando `count` é `0`, `""` ou `null`, o badge é ocultado. Ao surgir ou incrementar, entra/pulsa com overshoot elástico e balança suavemente o ícone do sino.

---

## 6. Stacking Banners (Atualizações Dinâmicas / Realtime)
Componente empilhado no topo da viewport (estilo notificações empilhadas iOS), pronto para conexão com Supabase Realtime:
```js
const id = window.ScontMotion.pushBanner({
  title: 'Nova movimentação SILOMS',
  message: 'Subprocesso #1024 encaminhado para SCONT.', // também aceita alias `body` + `meta` opcional
  tone: 'info',          // 'info' | 'success' | 'warning' | 'error' (aceita aliases 'danger' e 'neutral')
  key: 'siloms-mov',     // opcional (ou `id`): agrupa e incrementa contador no mesmo banner
  timeout: 7000,         // ms (0 = permanece até dispensar; também aceita alias `duration`)
  actionLabel: 'Abrir',  // opcional
  onAction: (id) => { ... },
  onClick: (id) => { ... },
  onDismiss: (id) => { ... },
});

window.ScontMotion.dismissBanner(id);
window.ScontMotion.clearBanners();
window.ScontMotion.expandBanners();
window.ScontMotion.collapseBanners();
```
- Banners de trás escalam e deslocam verticalmente com profundidade; expandem ao passar o mouse (desktop) ou tocar (mobile); podem ser dispensados pelo botão `×` ou arrastando para cima/lateral.

---

## 7. Reasoning Scroll (Atividades de IA)
Lista compacta de etapas/raciocínio com auto-scroll suave (`power3.out`), ícones morphing por estado (`pending`, `active`, `done`, `error`) e máscara de fade dinâmica nas bordas superior e inferior:
```js
const ctrl = window.ScontMotion.reasoningMount('#meu-slot-ia', {
  title: 'Análise de Mérito · IA',
  rows: 3, // linhas visíveis simultaneamente
  steps: [
    'Lendo histórico do processo',
    'Verificando pendências',
    'Consultando modelo de IA',
    'Consolidando recomendação',
  ],
  active: 0,
});

ctrl.setActive(2);
ctrl.push('Validando despacho sugerido'); // adiciona e ativa
ctrl.complete('Concluído');
// em caso de erro:
ctrl.fail('Falha na comunicação com a IA');
// limpeza:
ctrl.destroy();
```
- Se o usuário rolar manualmente o bloco, o auto-scroll pausa temporariamente (`2.5s`) para não brigar com a leitura.
