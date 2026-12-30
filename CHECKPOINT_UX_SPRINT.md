# CHECKPOINT_UX_SPRINT — Hub SCONT · BASM

**Data:** 2026-12-30  
**Repositório:** `scont-basm`

---

## Frente A — Central de Decisão e Busca Unificada

**Escopo:** Central de Decisão e Busca Unificada em `index.html`, `cockpit.css`, `cockpit.js` e `motion.js`.

### 1. Central de Decisão (ícones, cores por entidade e linguagem limpa)
- **Sistema visual por entidade (WCAG AA sobre branco):**
  - **Contrato** (`contrato`): azul (`#0066cc` / `#eff6ff` / `#bfdbfe`), ícone `file-text`
  - **Subprocesso** (`subprocesso`): roxo (`#6b21a8` / `#f3e8ff` / `#e9d5ff`), ícone `layers`
  - **Ofício SIGADAER** (`oficio`): verde (`#047857` / `#ecfdf5` / `#a7f3d0`), ícone `clipboard-list`
  - **E-mail** (`email`): âmbar/laranja (`#c2410c` / `#fff7ed` / `#fed7aa`), ícone `mail`
  - **Aprovação** (`aprovacao`): verde-petróleo (`#0f766e` / `#f0fdfa` / `#99f6e4`), ícone `check-circle`
  - **Rito contratual** (`rito`): ardósia (`#475569` / `#f8fafc` / `#cbd5e1`), ícone `calendar`
- **Identificação no primeiro olhar:** cada linha `.decision-row` exibe barra lateral colorida (3,5 px), bloco de ícone 36×36, badge de entidade, tag contextual e chevron; o cabeçalho da fila ativa exibe pílulas de distribuição por tipo de entidade.
- **Linguagem da Subseção de Contratos:** removidos jargões técnicos da fila.

### 2. Busca Unificada inline estilo chat
- **Substituição do modal sobreposto (`.ck-cmd-bg`):** painel inline `#ck-inline-search` abaixo do cabeçalho (`.top-header`), animado com `ScontMotion.expandInlinePanel`, `ScontMotion.collapseInlinePanel` e `ScontMotion.staggerReveal`.
- **Experiência estilo chat:** spinner de consulta remota (`hub_unified_search`), chips de filtro por tipo com contagem em tempo real, resumo dinâmico e navegação completa por teclado (`⌘K`, `↑`, `↓`, `Enter`, `Esc`).

### Validações (Frente A)
- `node --check cockpit.js` e `node --check motion.js` — **PASS**.
- `_tools/check-shell.py`, `_tools/check-naming.py`, `_tools/check-supabase.py`, `_tools/check-business-rules.py` — **PASS**.
- Revisão de diff (`gemini-ux --model gemini-3.5-flash-lite`) — aprovado.
- Validação no navegador real (`http://127.0.0.1:8791/`) com 5 buscas reais e 0 erros de console.

---

## Frente B — Menu Lateral Retrátil, Remoção da Densidade Compacta e Kanban SILOMS

**Escopo exclusivo:** `index.html`, `cockpit.css`, `motion.js` e `CHECKPOINT_UX_SPRINT.md`  
*(Preservados sem edição nesta frente: `hub-zimbra.js`, `hub-sigadaer.js` e o painel da Cabine em `cockpit.js`.)*

### 1. Menu Lateral Retrátil e Reorganização Coesa (`index.html`, `cockpit.css`, `motion.js`)
- **Colapso automático e controle manual (`window.ScontMotion`):**
  - Em desktop amplo (`> 1280px`), inicia expandido (`236px`).
  - Em desktop intermediário (`1024px` a `1280px`), entra em **colapso automático** para rail de ícones (`70px`), liberando largura útil para o conteúdo.
  - Botão claro `#sidebar-toggle-btn` ("Recolher menu" / "Expandir") no rodapé da sidebar, com `aria-expanded`, `aria-label`, ícone giratório (`180deg`) e atalho de teclado `Cmd/Ctrl + \`.
  - Preferência manual persistida em `localStorage` (`scont_sidebar_state_v1`), com reajuste automático ao cruzar `1280px`.
- **Animação fluida (60 fps, inspirada em `ui-ux-pro-max` / macOS Sequoia):**
  - Variável `--sidebar-w` coordenada com `padding-left` de `.app-shell` e `width` de `#scont-tabbar.tab-bar` usando `cubic-bezier(0.22, 1, 0.36, 1)` (`280ms`), respeitando `prefers-reduced-motion: reduce`.
  - Rótulos e seções fazem fade + micro-translação lateral (`translate3d(-6px, 0, 0)`); no modo recolhido, cabeçalhos de seção viram divisores horizontais sutis e badges de contagem reposicionam-se no canto superior direito do ícone.
  - Tooltips flutuantes translúcidos (`#scont-sidebar-tooltip`) ao passar o mouse ou focar itens no modo recolhido (preservando o tooltip rico nativo da Cabine).
- **Reorganização semântica em 3 grupos (via `MutationObserver` reativo em `motion.js`):**
  1. **Operação:** `Visão Geral`, `SILOMS`, `Contratos`
  2. **Comunicação:** `SIGADAER`, `E-mail`
  3. **Ferramentas:** `PAG · PDF`, `Cabine`
- **Nomenclatura confirmada:** aba `kanban` padronizada como **SILOMS** no menu lateral, em `DESKTOP_TAB_TITLES.kanban` e nos cabeçalhos/botões mobile do Kanban.

### 2. Remoção Completa da Visualização Compacta (`index.html`, `cockpit.css`)
- Removidas todas as regras CSS `html[data-display-density="compact"]` em `index.html` e `cockpit.css`.
- Removido o controle de UI `Densidade das listas e painéis` (`Confortável` / `Compacta`) do sheet de Perfil/Exibição (`renderProfileMenu`).
- Removida a persistência de `density` em `getDisplayPrefs` / `setDisplayPref`, com saneamento silencioso no startup (`delete root.dataset.displayDensity`, `removeAttribute('data-display-density')` e limpeza de chaves legadas em `localStorage`).

### 3. Revisão Estrutural do Kanban — Aba SILOMS (`index.html`)
- **Aproveitamento de largura:** `.kanban-shell` expandido para `min(var(--hub-max-width, 1560px), 100%)`, aproveitando imediatamente o espaço liberado ao recolher a sidebar e em telas amplas/5K; filtros da barra superior fazem `flex-wrap: wrap` no desktop.
- **Raias estruturadas:** colunas `.kanban-col` no desktop agora possuem container visual estilo macOS (fundo translúcido, borda hairline, `border-radius: 16px`), cabeçalho sticky `.desktop-col-title` com ponto indicador por coluna (`Na SCONT`, `Na BASM`, `Externos`) e contador pílula tabular.
- **Hierarquia visual e zero truncamento nos cards (`.k-card`):**
  - Linha superior com prioridade + tipo em badge sutil + status/dias em pílula tabular.
  - Título completo (`.k-title`) + subtítulo preservado (`.k-subtitle`, quando separado por ` — `, sem descartar texto).
  - Linha de metadados (`.k-meta-line`) com `#doc` monoespaçado (`.k-doc-code`), `PAG`, total de dias e registros.
  - Nota `.k-note-preview` sem `white-space: nowrap` nem `text-overflow: ellipsis` — exibe texto completo em múltiplas linhas com `overflow-wrap: anywhere`.
  - Rodapé `.k-footer` com `flex-wrap: wrap` e local/setor legível (`.k-loc-badge`).

### Validações (Frente B)
- **Consultoria `gemini-ux`:** consultado antes das alterações de UX/CSS e na revisão final do diff (`--model gemini-3.5-flash-lite`).
- **Sintaxe JS:** `node --check motion.js` — **PASS**.
- **Scripts `_tools/`:** `./_tools/check-shell.py`, `./_tools/check-naming.py`, `./_tools/check-supabase.py`, `./_tools/check-business-rules.py` — **PASS** (0 falhas).
- **Navegador real (preview local sem credenciais, `1440×900`, `1180×800` e `390×844`):**
  - 0 erros de console JS.
  - `1440×900`: sidebar expandida (`236px`) com os 3 grupos semânticos, aba `SILOMS`, botão `Recolher menu`, transição para `70px` expandindo a área principal de `1204px` para `1370px`, tooltip flutuante `"SILOMS"` no hover, e Kanban com 3 raias estruturadas e notas multilinha sem truncamento.
  - `1180×800`: auto-colapso automático para `70px` validado com as 3 colunas do Kanban legíveis e sem corte horizontal.
  - `390×844`: barra inferior dock funcional, botão desktop oculto, sem overflow horizontal.

---

## Frente C — Auto-colapso da Sidebar, Abertura de Arquivados e Controle CJU

**Arquivos:** `motion.js`, `index.html`, `cockpit.css`, `cockpit.js`, `sw.js` (`v72`) e `scont-agent/plugins/siloms.py`.

- **Menu lateral com colapso automático:** inicia recolhido (`70px`) em desktop quando não fixado (`scont_sidebar_state_v2`), expande em overlay suave (`236px`) ao passar o mouse sem deslocar `.app-shell`, colapsa sozinho ao sair do ponteiro (`240ms`) ou ao clicar em uma aba, e fixa/solta via `#sidebar-toggle-btn` ou `Cmd/Ctrl + \`.
- **Subprocessos arquivados abrem normalmente:** `openDetailSheet` faz busca sob demanda no Supabase quando o documento não está em `state.processes`, armazena em `state.archivedProcessesCache` e exibe o banner `.detail-archive-banner` com ação de 1 clique (**Confirmar envio à CJU** / **Trazer para controle · CJU**).
- **Controle CJU de arquivados:** query principal, `mapProcessRow`, `renderDecisionCenter`, `onRealtimeProcess` e `scont-agent/plugins/siloms.py` preservam sob controle do gestor subprocessos com `cju_status = 'enviado_cju'`, `cju_confirmacao_pendente = true` ou despacho com menção à CJU/AGU/Consultoria Jurídica.
- **Validado no navegador real (`http://127.0.0.1:8791/`, `1440×900`):** auto-colapso (`70px ↔ 236px` sem shift), abertura de subprocesso arquivado de IMR pela busca inline com banner e botão de controle CJU, 0 erros de console JS e 0 falhas HTTP.

---

## Frente D — Ícones dos Grupos, Filtros/Visões por Entidade e Busca Estilo GitHub (v73)

**Arquivos:** `index.html`, `cockpit.css`, `cockpit.js`, `sw.js` (`v73`).

- **Central de Decisão:**
  - 5 ícones SVG distintos e claros nos grupos de `Filas de decisão` (`Exige minha decisão`, `Prazos críticos`, `Aguardando terceiros`, `Novidades`, `A confirmar`), cada um com tom semântico próprio.
  - Seção dedicada **`Por tipo de registro`** na barra esquerda (`Contratos`, `Subprocessos`, `Ofícios SIGADAER`, `E-mails`) com contadores globais sem duplicatas.
  - Filtros interativos por entidade dentro da fila ativa (`Todos`, `Contratos`, `Subprocessos`, `Ofícios SIGADAER`, `E-mails`) e alternância **`Lista` | `Por tipo`** (agrupado em seções coloridas por entidade).
- **Busca Unificada inline estilo GitHub Command Palette:**
  - Estado vazio limpo e enxuto: 1 linha de sugestões de escopo + 5 ações rápidas compactas em linha única (`.ck-gh-action`), eliminando a poluição visual dos cards grandes.
  - Resultados em lista vertical única estilo GitHub (`.ck-gh-row`) com ícone colorido, badge de entidade, título, código/NUP/PAG, pílula de status, resumo e metadados/datas/vínculos inline sem clique extra.
- **Validado no navegador real (`http://127.0.0.1:8791/?v=73`, `1440×900`):** 5 grupos com ícones, filtros interativos, visão `Lista | Por tipo`, visões dedicadas por entidade, estado vazio limpo da busca e busca remota com 24 resultados ricos e chips funcionais (`0` erros de console JS).
