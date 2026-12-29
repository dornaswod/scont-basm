# PLANO_UX_APPLE_CHECKPOINT — Redesign Unificado Apple Lembretes + Mail (Mobile, Desktop e 5K)

> **Início:** 29/12/2026
> **Escopo:** `scont-basm` (Mobile `375×812` / `390×844`, Tablet `1024×768`, Desktop MacBook Air `1440×900` e iMac 5K `2560×1440` + seletor de exibição nas Opções do Usuário)
> **Padrão visual:** Apple iOS/macOS nativo (Lembretes + Mail), zero emojis como ícone, zero "cara de IA", auditoria visual Playwright + screenshots reais em cada etapa.

## Status das Etapas

| Etapa | Descrição | Status | Commit | Resumo |
|---|---|---|---|---|
| **Etapa A** | Fundação: Catálogo `icons.js`, Navegação `switchTab` → Nível 1, Remoção `DECODE_GLYPHS`, Fix Global de Modais/Breakpoints e Otimização 5K/Retina no Perfil | `CONCLUIDA` | `d187ec1` | `icons.js` (48 SVGs), `switchTab` → Nível 1, fix modal Reforço (Print 9), breakpoint 1024px unificado, seletor 5K/Retina no Perfil |
| **Etapa B** | Cabine + Contratos (Apple Lembretes Nível 1 → Lista Mail Nível 2 → Detalhe + Desktop Master-Detail) | `CONCLUIDA` | pendente | Action Sheet portal `Atualizar Hub` (Print 7), Home Lembretes na Cabine, 1 faixa horizontal em Movimentações (Print 5), zero emojis em Contratos (Print 6) e Master-Detail desktop |
| **Etapa C** | E-mail (Zimbra) + SIGADAER (Apple Mail Caixas Nível 1 → Lista Nível 2 → Leitor + Desktop 1024–5K) | `EM_ANDAMENTO` | — | Próxima etapa |
| **Etapa D** | Visão Geral + Quadro + PAG·PDF (Apple Lembretes Mobile + Desktop Full-Width / 5K) | `PENDENTE` | — | Aguardando Etapa C |
| **Etapa E** | Auditoria Visual Multi-Viewport (375/390/1024/1440/2560), Cache Bump `sw.js`, Push e Walkthrough | `PENDENTE` | — | Aguardando Etapa D |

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
