# PLANO_UX_APPLE_CHECKPOINT — Redesign Unificado Apple Lembretes + Mail (Mobile, Desktop e 5K)

> **Início:** 29/12/2026
> **Escopo:** `scont-basm` (Mobile `375×812` / `390×844`, Tablet `1024×768`, Desktop MacBook Air `1440×900` e iMac 5K `2560×1440` + seletor de exibição nas Opções do Usuário)
> **Padrão visual:** Apple iOS/macOS nativo (Lembretes + Mail), zero emojis como ícone, zero "cara de IA", auditoria visual Playwright + screenshots reais em cada etapa.

## Status das Etapas

| Etapa | Descrição | Status | Commit | Resumo |
|---|---|---|---|---|
| **Etapa A** | Fundação: Catálogo `icons.js`, Navegação `switchTab` → Nível 1, Remoção `DECODE_GLYPHS`, Fix Global de Modais/Breakpoints e Otimização 5K/Retina no Perfil | `CONCLUIDA` | `d187ec1` | `icons.js` (48 SVGs), `switchTab` → Nível 1, fix modal Reforço (Print 9), breakpoint 1024px unificado, seletor 5K/Retina no Perfil |
| **Etapa B** | Cabine + Contratos (Apple Lembretes Nível 1 → Lista Mail Nível 2 → Detalhe + Desktop Master-Detail) | `CONCLUIDA` | `5ec1195` | Action Sheet portal `Atualizar Hub` (Print 7), Home Lembretes na Cabine, 1 faixa horizontal em Movimentações (Print 5), zero emojis em Contratos (Print 6) e Master-Detail desktop |
| **Etapa C** | E-mail (Zimbra) + SIGADAER (Apple Mail Caixas Nível 1 → Lista Nível 2 → Leitor + Desktop 1024–5K) | `CONCLUIDA` | `478d686` | Zimbra Caixas Nível 1 + FAB + Lista Nível 2 1 linha + SVG `sparkles`, SIGADAER Nível 1 Lembretes+Caixas + Nível 2 lista acima da dobra + Desktop 1440/5K |
| **Etapa D** | Visão Geral + Quadro + PAG·PDF (Apple Lembretes Mobile + Desktop Full-Width / 5K) | `CONCLUIDA` | `a53e343` | Visão Geral (SF icons + L1/L2 + grid 2 cols 5K), Quadro (L1 Lembretes + L2 segmentado + fix mobile `.sug-queue-bar`/`.k-row-1`), PAG·PDF (L1 ferramentas + SVGs) |
| **Etapa E** | Auditoria Visual Multi-Viewport (375/390/1024/1440/2560), Cache Bump `sw.js`, Push e Walkthrough | `CONCLUIDA` | final | Cache `scont-basm-shell-v67`, auditoria visual 5 viewports (375px a 5K) 100% aprovada, 7/7 resets na tabbar, zero emojis como ícone, push `origin/main` |

---

## Log Detalhado por Etapa

### Etapa A — Fundação: `icons.js`, Navegação, Modais e Alta Resolução 5K/Retina
- **Status:** `CONCLUIDA`
- **Arquivos alterados:** `icons.js` (novo), `sw.js` (`v66`), `index.html`, `cockpit.css`, `cockpit.js`, `hub-siloms.js`, `hub-zimbra.js`, `hub-sigadaer.js`, `hub-eventos.js`
- **Validações e screenshots inspecionados:**
  - `node --check` em todos os 9 `.js` + `./_tools/validar` (32/32 OK, 0 falhas).
  - Playwright headless + inspeção visual PNG em `390×844` (`01_mobile_reforco_390.png`, `02_mobile_profile_5k_390.png`, `03_mobile_tabbar_390.png`), `1440×900` (`04_desktop_macbook_1440.png`) e `2560×1440` (`05_imac_5k_2560_profile.png`).
  - Zero erros de console, zero overflow horizontal, modal de Reforço com botões sticky 100% visíveis (`primaryBtnBottom=830 <= 844`), 7 silhuetas SVG distintas na tabbar/sidebar, seletor 5K/Retina alternando `auto=2320px / focused=1240px / wide=2324px`.

### Etapa B — Cabine + Contratos (Apple Lembretes + Apple Mail + Desktop Master-Detail)
- **Status:** `CONCLUIDA`
- **Arquivos alterados:** `cockpit.js`, `hub-siloms.js`, `hub-eventos.js`, `cockpit.css`, `icons.js`, `index.html`
- **Validações e screenshots inspecionados:**
  - `node --check` em todos os `.js` + `./_tools/validar` (32/32 OK, 0 falhas).
  - Playwright headless + inspeção visual PNG em `390×844` (`01_mobile_contratos_home_390.png`, `02_mobile_empenhos_movs_390.png`, `03_mobile_cabine_home_390.png`, `04_mobile_cabine_actionsheet_390.png`, `05_mobile_cabine_l2_390.png`), `1440×900` (`06_desktop_cabine_split_1440.png`, `07_desktop_empenhos_1440.png`) e `2560×1440` (`08_imac_5k_cabine_2560.png`).
  - Zero erros de console, zero overflow horizontal; Action Sheet portal `Atualizar Hub` 100% dentro da viewport (`left=12, right=378, bottom=830`); filtros de Movimentações em 1 única faixa horizontal (`uniqueRows=1, stripHeight=35px`); todos os emojis `👤⏱!✉`, `📎➤↩✉✨`, `S/L/Z/✓`, `📋✓` substituídos por SVGs crisp `icons.js`; Cabine mobile Nível 1 → Nível 2 com reset ao tocar na aba inferior; Master-Detail desktop permanente em Cabine e expandido em Empenhos/Liquidação/Créditos.

### Etapa C — E-mail (Zimbra) + SIGADAER (Apple Mail + Apple Lembretes + 5K)
- **Status:** `CONCLUIDA`
- **Arquivos alterados:** `hub-zimbra.js`, `hub-sigadaer.js`, `cockpit.css`
- **Validações e screenshots inspecionados:**
  - `node --check hub-zimbra.js hub-sigadaer.js` + `./_tools/validar` (32/32 OK, 0 falhas).
  - Playwright headless + inspeção visual PNG em `390×844` (`01_mobile_email_caixas_390.png`, `02_mobile_email_lista_390.png`, `03_mobile_email_leitor_390.png`, `04_mobile_sigadaer_home_390.png`, `05_mobile_sigadaer_lista_390.png`), `1440×900` (`06_desktop_email_1440.png`, `07_desktop_sigadaer_1440.png`) e `2560×1440` (`08_imac_5k_email_2560.png`).
  - Zero erros de console, zero overflow horizontal; E-mail Nível 1 `Caixas` com FAB + Nível 2 com 1 única faixa de filtro (`firstRowTop=228`, `filterRows=1`) + Nível 3 com SVG `sparkles` (zero `✦`/`✓`); SIGADAER Nível 1 Lembretes+Caixas + Nível 2 lista focada (`listTop=232`); ambos resetam para Nível 1 ao tocar na aba inferior; Master-Detail escala até `2320px` no iMac 5K.

### Etapa D — Visão Geral + Quadro + PAG·PDF (Apple Lembretes + 5K)
- **Status:** `CONCLUIDA`
- **Arquivos alterados:** `index.html`, `pag-pdf.js`, `cockpit.css`
- **Validações e screenshots inspecionados:**
  - `node --check pag-pdf.js` + `./_tools/validar` (32/32 OK, 0 falhas).
  - Playwright headless + inspeção visual PNG em `390×844` (`01_mobile_overview_home_390.png`, `02_mobile_overview_l2_390.png`, `03_mobile_quadro_home_390.png`, `04_mobile_quadro_l2_390.png`, `05_mobile_pdf_home_390.png`, `06_mobile_pdf_l2_390.png`), `1440×900` (`07_desktop_overview_1440.png`, `08_desktop_quadro_1440.png`) e `2560×1440` (`09_imac_5k_overview_2560.png`).
  - Zero erros de console, zero overflow horizontal; 4 `.ov-kpi-dot` substituídas por ícones SF Symbols circulares (`kpiDotCount=0, kpiSvgCount=4`); Visão Geral, Quadro e PAG·PDF em fluxo Apple Lembretes Nível 1 → Nível 2 com reset ao tocar na barra inferior; `.sug-queue-bar` e `.k-row-1` ajustados no mobile; Visão Geral desktop em 2 colunas assimétricas chegando a `2240px` no 5K.

### Etapa E — Auditoria Multi-Viewport (`375px` a iMac 5K `2560×1440`), Cache `v67`, Push e Walkthrough
- **Status:** `CONCLUIDA`
- **Arquivos alterados:** `sw.js` (`v67`), `index.html` (`?v=67`), `PLANO_UX_APPLE_CHECKPOINT.md`
- **Validações e screenshots inspecionados:**
  - `node --check` em todos os 10 `.js`, zero ocorrências de `DECODE_GLYPHS` e zero referências antigas a `v=66`.
  - `./_tools/validar` PASS (`CACHE_NAME=scont-basm-shell-v67`, 32/32 OK, 0 falhas).
  - Auditoria Playwright em **5 viewports** (`375×812` iPhone SE, `390×844` iPhone 15 Retina, `1024×768` Tablet/Breakpoint, `1440×900` MacBook Air Retina 2×, `2560×1440` iMac 5K Retina 2×):
    - `0` overflow horizontal em todas as 7 abas nos 5 viewports.
    - `7/7` abas resetando para o Nível 1 ao tocar na barra inferior (`375px` e `390px`).
    - `7/7` silhuetas SVG distintas na tabbar/sidebar (`tabSvgDistinct=7`), `0` emojis usados como ícone (`emojiIconHits=[]`), `0` `.ov-kpi-dot` legados.
    - Modais críticos (`detail`, `team`, `profile`, `empenho`) com `overflow=0`; Action Sheet portal da Cabine `left=12, right=378, bottom=830` dentro de `390×844`.
    - Seletor 5K/Retina validado nas 6 combinações (`auto`/`focused`/`wide` × `comfortable`/`compact`: `2320px` / `1240px` / `2324px` no iMac 5K).
  - 10 screenshots de alta resolução inspecionados visualmente via `read_file` e embutidos em `walkthrough.md`.
