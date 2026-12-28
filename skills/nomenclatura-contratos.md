# Regra de Nomenclatura — Subseção de Contratos

## Regra obrigatória
Usar sempre **"Subseção de Contratos"** em:
- Interface de usuário (títulos, abas, botões, labels, placeholders, tooltips, toasts, manifesto PWA).
- Prompts enviados à Edge Function `cockpit-ai` ou a qualquer LLM.
- Textos de despachos, encaminhamentos, notificações e e-mails gerados pelo sistema.

Não usar `"Célula de Contratos"`, `"Seção de Contratos"` ou `"SSCONT"` em texto visível ao usuário.

## Allowlist — onde nomes legados são permitidos
Nomes legados podem existir **apenas** em:
1. **Regras internas de matching e normalização** de dados vindos do SILOMS, SIGADAER ou Zimbra:
   - `cockpit.js:375` — array de aliases internos (`"SUBSECAO DE CONTRATOS"`, `"CELULA DE CONTRATOS"`, `"SSCONT"`, `"CCO"`, `"GESTOR DE CONTRATOS"`).
   - `cockpit.js:5205` — regex `/^c[eé]lula de contratos$/i` que normaliza para `"Subseção de Contratos"`.
2. **Identificadores técnicos / históricos** (não exibidos ao usuário), cujo renomeio quebraria contrato ou cache:
   - `window.SCONT_CONFIG` (`config.js`).
   - `scont-basm-shell-v*` (`sw.js`).
   - IDs de DOM, classes CSS e chaves internas com prefixo `scont` / `ck-map-scont`.
   - Nome do repositório (`scont-basm`) e pastas irmãs (`scont-agent`).

## Validação automatizada
Execute da raiz do repositório:
```bash
_tools/check-naming.py
```
O script verifica ocorrências de `"Célula de Contratos"`, `"Seção de Contratos"` e `"SSCONT"` fora da allowlist acima.
