# Evolução do Hub da Subseção de Contratos

## Fase 0 — Base verificada
- Front-end 4f28042, shell v67. O checkpoint diário cobre empenhos, e-mail, eventos, SIGADAER e ping. O redesign já inclui B (5ec1195), C (478d686), D (a53e343) e E (4f28042). O relato de conflito em 1440×900 exige testar colisões internas mesmo quando a página não transborda.
- [Views](frontend-views.md) e [shell](../skills/frontend-pwa.md). Em [cockpit.js](../cockpit.js), seguir liveNotify, postgres_changes e o formulário de empenho. Em [hub-zimbra.js](../hub-zimbra.js), seguir loadAll e renderDetailHTML.
- Agente 4612764, CLI e0e97fd. Consultar scont-agent/map/sync-dinamico-e-realtime.md para as pistas HTTP e pós-ação. A referência a 45 s diverge do checkpoint de 30 s. Confirmar no código. A publicação Realtime e o acesso por perfil exigem verificação separada.
- Próximo passo — medir o caminho de cada evento até a interface, incluindo retomada. Manter dados reais fora dos testes versionados.

## Fase 1 — Eventos e disponibilidade
- Agente 57b4994, CLI e9b6d9f. IMAP IDLE renovado a cada 22 min, por caixa, com Keychain, espera progressiva e polling de reserva. IDLE/DONE reais confirmados sem VPN nas duas caixas. Nenhum envio de teste. SIGADAER consulta 15 itens a cada 17 s por padrão e recua para 60 s se passar de 1,5 s. SILOMS usa HTTP incremental a cada 20 s por padrão. Variáveis locais podem mudar esses intervalos.
- No Supabase, aplicar hub_live_mail.sql antes de hub_live_mixed.sql. Aplicados e conferidos no projeto do Hub. 27 tabelas do recorte publicadas com RLS. Mensagens que incluem a caixa pessoal, mesmo após fusão, ficam restritas ao Gestor. Perfis de escrita pessoal também restritos.
- [Cabine](../cockpit.js) e módulos mantêm seis canais. Na retomada, buscar alterações por updated_at ou detectado_em com sobreposição. Exclusão durante desconexão exige reconciliação com a próxima leitura completa. SLOs de produção, pós-mutação, 60 fps e cache de abas ainda sem série de medições. Não houve captura HAR. Os probes já usam HTTP.
- Web Push é viável como etapa separada. Requer consentimento por dispositivo, assinaturas protegidas por usuário, VAPID privado na Edge Function, expiração e revogação, push e notificationclick no SW. Enviar somente aviso genérico e buscar conteúdo após autenticação. Não ativado nesta versão.
- Próxima verificação — leitura de HTML e texto simples no Chrome.

## Fase 2 — Leitor
[Zimbra](../hub-zimbra.js) recebe body_html das novas ingestões. O iframe sem scripts permite medir a altura com allow-same-origin. HTML reconstruído por lista permitida, CSP restrita, imagens externas bloqueadas. Mensagens antigas dependem do conteúdo salvo. Citações, tabelas e Markdown validados em Chrome com dados sintéticos. Próximo passo — validar os fluxos da fila e dos campos.

## Fase 3 — Operação
[Crítica e fila](critica-ux-e-kanban.md). Cmd+K pesquisa processos, contratos, entrada SIGADAER e mensagens visíveis em memória. Empenho em reais, ajustes com quatro casas e quantidade com seis. Conferência perde validade após edição. Corrigidos filtros, rodapés e ação cortada em 1440×900. Removida chamada inexistente a ensureToastStack que interrompia dois canais. Próximo passo — rodada integrada e publicação.

## Validação da entrega 472c1e4
- Chrome local com Supabase simulado, 7 abas × 3 larguras × 3 resoluções. Sem erro de console e sem overflow horizontal. No celular a barra inferior cobre parte da lista durante rolagem, com as 12 linhas alcançáveis. Testes de formulário, payload de simulação, prévia obsoleta, fila, busca, corpo HTML e texto, canal interrompido e retorno online. A medição local de 12–13 ms cobre o tratamento síncrono de duas entregas do mesmo evento, sem transporte de rede.
- Shell v68 validado com versão estrita, sintaxe JS e ICM. Agente 89 testes e 31 subtestes, CLI 12 testes. Sem executar mutações corporativas. Validar no iMac a versão carregada, intervalos efetivos e latências ponta a ponta da primeira novidade por fonte.
