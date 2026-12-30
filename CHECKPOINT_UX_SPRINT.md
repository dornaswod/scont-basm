# CHECKPOINT_UX_SPRINT — Central de Decisão e Busca Unificada

**Data:** 2026-12-30  
**Repositório:** `scont-basm`  
**Escopo:** Central de Decisão e Busca Unificada em `index.html`, `cockpit.css`, `cockpit.js` e `motion.js` (sem alterações no menu lateral nem no Kanban).

## Entregas realizadas

### 1. Central de Decisão (ícones, cores por entidade e linguagem limpa)
- **Sistema visual por entidade (WCAG AA sobre branco):**
  - **Contrato** (`contrato`): azul (`#0066cc` / `#eff6ff` / `#bfdbfe`), ícone `file-text`
  - **Subprocesso** (`subprocesso`): roxo (`#6b21a8` / `#f3e8ff` / `#e9d5ff`), ícone `layers`
  - **Ofício SIGADAER** (`oficio`): verde (`#047857` / `#ecfdf5` / `#a7f3d0`), ícone `clipboard-list`
  - **E-mail** (`email`): âmbar/laranja (`#c2410c` / `#fff7ed` / `#fed7aa`), ícone `mail`
  - **Aprovação** (`aprovacao`): verde-petróleo (`#0f766e` / `#f0fdfa` / `#99f6e4`), ícone `check-circle`
  - **Rito contratual** (`rito`): ardósia (`#475569` / `#f8fafc` / `#cbd5e1`), ícone `calendar`
- **Identificação no primeiro olhar:** cada linha `.decision-row` exibe barra lateral colorida (3,5 px), bloco de ícone 36×36, badge de entidade, tag contextual e chevron; o cabeçalho da fila ativa exibe pílulas de distribuição por tipo de entidade.
- **Linguagem da Subseção de Contratos:** removidos jargões técnicos da fila (ex.: referências internas de origem substituídas por rótulos claros como *Vigência contratual*, *Aguardando aprovação da chefia*, *Subprocesso*, *Ofício SIGADAER* e *E-mail*).

### 2. Busca Unificada inline estilo chat
- **Substituição do modal sobreposto (`.ck-cmd-bg`):** implementado painel inline `#ck-inline-search` posicionado abaixo do cabeçalho (`.top-header`), animado com `ScontMotion.expandInlinePanel`, `ScontMotion.collapseInlinePanel` e `ScontMotion.staggerReveal` (`cubic-bezier(0.22, 1, 0.36, 1)`, respeitando `prefers-reduced-motion`).
- **Experiência estilo chat:** barra de entrada com spinner de consulta remota (`hub_unified_search`), chips de filtro por tipo com contagem em tempo real (`Todos`, `Contratos`, `Subprocessos`, `Ofícios SIGADAER`, `E-mails`, `Empenhos`, `Créditos`, `Ritos`), resumo dinâmico do total encontrado e navegação completa por teclado (`⌘K`, `↑`, `↓`, `Enter`, `Esc`).
- **Resultados ricos sem clique extra:** cada card exibe badge de entidade (mesma paleta/ícone da Central), identificador/NUP/PAG, status, resumo/objeto/trecho, datas/prazos e eventos/ritos ou última movimentação relacionados, com abertura direta.

## Validações executadas
- **Consulta prévia UX (`gemini-ux`):** paleta WCAG AA, anatomia de linha e fluxo inline estilo chat.
- **Sintaxe JS:** `node --check cockpit.js` e `node --check motion.js` — **PASS**.
- **Validações do repositório:** `_tools/check-shell.py`, `_tools/check-naming.py`, `_tools/check-supabase.py`, `_tools/check-business-rules.py` — **PASS** (0 falhas).
- **Revisão de diff (`gemini-ux --model gemini-3.5-flash-lite`):** aprovado sem regressões, XSS ou violações de nomenclatura.
- **Validação no navegador real (`http://127.0.0.1:8791/`):**
  - Central de Decisão conferida visualmente nos 5 grupos (`Exige minha decisão`, `Prazos críticos`, `Aguardando terceiros`, `Novidades`, `A confirmar`), com cores, ícones, barra lateral, legenda e linguagem limpa.
  - Busca inline validada via `.decision-search`, `#header-search-btn` e fechamento por `Escape`, sem modal bloqueante.
  - 5 buscas reais validadas com resultados ricos e chips de filtro funcionais: contrato (24 resultados após ampliação assíncrona), NUP (4), subprocesso (1), ofício SIGADAER (1) e e-mail (1).
  - 0 erros de console JS após recarga limpa.
