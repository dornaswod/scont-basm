# map/ — Mapa de Navegação, Views e Componentes (`scont-basm`)

Referência enxuta da estrutura de front-end do shell PWA (`index.html`, `cockpit.css`, `cockpit.js`, `hub-siloms.js`, `motion.js`, `sw.js`).

## Arquivos neste mapa
- [contexto-evolucao-hub.md](contexto-evolucao-hub.md) — Integrações, decisões e validações.
- [frontend-views.md](frontend-views.md) — Arquitetura das 5 abas principais, cabeçalho `+ Novo`, painel de notificações, bolinha dinâmica de prioridade, resumo enxuto de despachos e regras mobile (375px a 430px).
- [supabase-schema-e-queries.md](supabase-schema-e-queries.md) — Inventário das 41 tabelas Supabase, migrations livres (`20_+`) e linhas exatas de todas as queries `.from()` no front-end (use antes de varrer arquivos ou chamar `list_tables`).

## Check
Mantenha todos os links relativos íntegros (`python3 -I _tools/links.py`) e atualize [frontend-views.md](frontend-views.md) sempre que a navegação ou os controles globais da UI mudarem.
