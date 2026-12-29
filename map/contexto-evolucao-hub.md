# Evolução do Hub da Subseção de Contratos

## Fase 0 — Base verificada
- Front-end 4f28042, shell v67. O checkpoint diário cobre empenhos, e-mail, eventos, SIGADAER e ping. O redesign já inclui B (5ec1195), C (478d686), D (a53e343) e E (4f28042). O relato de conflito em 1440×900 exige testar colisões internas mesmo quando a página não transborda.
- [Views](frontend-views.md) e [shell](../skills/frontend-pwa.md). Em [cockpit.js](../cockpit.js), seguir liveNotify, postgres_changes e o formulário de empenho. Em [hub-zimbra.js](../hub-zimbra.js), seguir loadAll e renderDetailHTML.
- Agente 4612764, CLI e0e97fd. Consultar scont-agent/map/sync-dinamico-e-realtime.md para as pistas HTTP e pós-ação. A referência a 45 s diverge do checkpoint de 30 s. Confirmar no código. A publicação Realtime e o acesso por perfil exigem verificação separada.
- Próximo passo — medir o caminho de cada evento até a interface, incluindo retomada. Manter dados reais fora dos testes versionados.
