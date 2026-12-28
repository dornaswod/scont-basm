/* ============================================================================
 * SCONT HUB - MODULO SIGADAER (FASE 2C: TRIAGEM IA, IA LOCAL E ACAO ASSISTIDA)
 * - Fila priorizada por merito e prazo (merge sigadaer_docs + sigadaer_triage)
 * - Cartao expandido limpo e centralizado (sem side drawer lateral)
 * - Seletor de Motor de IA: Gemini (Padrao) vs IA Local (Sensivel) + status Mac
 * - Bloco de Inteligencia, Chips de 1 clique, Comando livre para IA e Frases
 * - Feedback explicito de LOCAL_AI_UNAVAILABLE / LOCAL_AI_FAILED sem envio cloud
 * - Execucao assistida em 2 etapas (dry_run -> confirmacao -> execute)
 * - Deep-link exclusivo no SIGADAER para Aprovar/Assinar/Expedir/Arquivar/etc.
 * Vanilla JS puro · Estetica Apple-like Liquid Glass · 60 fps
 * ========================================================================== */
(function () {
  "use strict";

  const SIGADAER_BASE_URL = "https://sigadaer.basm.intraer:8444/sigad-basm";

  const CAIXAS = [
    { key: "CAIXA_ENTRADA", label: "Caixa de Entrada", short: "Entrada" },
    { key: "ACOMPANHAMENTOS", label: "Acompanhamentos", short: "Acomp." },
    { key: "DOCUMENTOS_DO_SETOR", label: "Documentos do Setor", short: "Setor" },
    { key: "RASCUNHOS", label: "Rascunhos", short: "Rascunhos" },
    { key: "EXPEDIDOS", label: "Expedidos", short: "Expedidos" },
    { key: "PROCESSOS", label: "Processos (PA)", short: "Processos" },
  ];

  const PENDENCIAS_META = [
    { chave: "prazo_vencido", label: "Prazo vencido", tone: "err", targetCaixa: "CAIXA_ENTRADA" },
    { chave: "nao_lidos", label: "Não lidos", tone: "warn", targetCaixa: "CAIXA_ENTRADA" },
    { chave: "expira_7_dias", label: "Expira em 7 dias", tone: "warn", targetCaixa: "CAIXA_ENTRADA" },
    { chave: "subordinados_vencidos", label: "Subordinados vencidos", tone: "err", targetCaixa: "DOCUMENTOS_DO_SETOR" },
    { chave: "novos_proc_nao_lidos", label: "Processos não lidos", tone: "info", targetCaixa: "PROCESSOS" },
  ];

  const QUICK_CHIPS = [
    {
      id: "padrao",
      label: "Padrão Sugerido",
      modo: "auto",
      tipoDoc: "",
      comando: "Aplicar o padrão sugerido pela Subseção de Contratos para este expediente.",
    },
    {
      id: "pompeo",
      label: "Sgt Pompeo (Jurídico/Aditivo)",
      modo: "encaminhar",
      tipoDoc: "",
      comando: "Encaminhar ao Sgt Pompeo para análise jurídica ou termo aditivo conforme rotina da Subseção de Contratos.",
    },
    {
      id: "aguiar",
      label: "Sgt Aguiar (Rotina)",
      modo: "encaminhar",
      tipoDoc: "",
      comando: "Encaminhar ao Sgt Aguiar para providências de rotina da Subseção de Contratos.",
    },
    {
      id: "fiscal",
      label: "Cobrar Fiscal",
      modo: "encaminhar",
      tipoDoc: "",
      comando: "Encaminhar cobrança objetiva ao fiscal do contrato vinculado com solicitação de providências e prazo.",
    },
    {
      id: "despacho",
      label: "Minutar Despacho",
      modo: "rascunho",
      tipoDoc: "Despacho",
      comando: "Minutar Despacho formal da Subseção de Contratos respondendo ou encaminhando este expediente.",
    },
    {
      id: "oficio_interno",
      label: "Minutar Ofício Interno",
      modo: "rascunho",
      tipoDoc: "Ofício (âmbito interno à OM)",
      comando: "Minutar Ofício (âmbito interno à OM) da Subseção de Contratos tratando deste expediente.",
    },
    {
      id: "resolver",
      label: "Resolver Pendência",
      modo: "resolver",
      tipoDoc: "",
      comando: "Redigir texto objetivo de providência para resolver a pendência deste documento.",
    },
    {
      id: "ciencia",
      label: "Apenas Ciência",
      modo: "auto",
      tipoDoc: "",
      comando: "Avaliar se cabe apenas registrar ciência neste documento sem necessidade de despacho adicional.",
    },
  ];

  const DRAFT_TYPES = [
    "Despacho",
    "Ofício (âmbito interno à OM)",
    "Ofício (entre OM da Força)",
    "Ofício (externo ao COMAER)",
    "Despacho Decisório",
    "Nota para Publicação",
  ];

  const ENC_TYPES = ["Providência", "Análise", "Conhecimento"];

  const PRIORITY_META = {
    P0: { label: "P0 Crítico", short: "P0", cls: "p0" },
    P1: { label: "P1 Alto", short: "P1", cls: "p1" },
    P2: { label: "P2 Médio", short: "P2", cls: "p2" },
    P3: { label: "P3 Informativo", short: "P3", cls: "p3" },
  };

  const sg = {
    loaded: false,
    loading: false,
    updatedAt: null,
    docs: [],
    triageByDoc: {}, // doc_id -> sigadaer_triage row
    patterns: [],
    frases: [],
    pendencias: [],
    processos: [],
    sessionHealth: null, // { ok, reason, funcao_ativa, registrar_ciencia_auto, checked_at }
    localAi: null, // { available, provider, model, endpoint, reason, message }
    agentOnline: false,
    caixa: "CAIXA_ENTRADA",
    quickFilter: "all", // all | p0p1 | nao_lido | vencido | expira7 | sem_ia
    q: "",
    selectedKey: "", // "doc:<id>" | "proc:<id>" (abre cartao expandido centralizado)
    syncBusy: "", // "" | "fast" | "full"
    syncJobId: "",
    triageBusy: false,
    mineBusy: false,
    patternsModal: {
      open: false,
      tab: "patterns", // patterns | frases
      q: "",
    },
    remoteSearch: {
      active: false,
      loading: false,
      query: "",
      jobId: "",
      items: [],
      error: "",
    },
    detailCache: {}, // doc_id -> { loading, error, encaminhamentos, anexos, expedicoes, loadedAt }
    exportState: {}, // doc_id -> { loading, url, filename, error }
    docUi: {}, // doc_id -> per-doc AI mode, composer, frases picker, exec dry_run/execute state
    pendingJobs: {}, // jobId -> { type, docId, scope, aiMode, ... }
    channel: null,
    reloadTimer: null,
    jobPollTimers: {},
    escBound: false,
  };

  function host() { return window.SCONT_COCKPIT_HOST || {}; }
  function sb() { return host().sb || null; }
  function esc(v) {
    return String(v ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }
  function norm(v) {
    return String(v || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();
  }
  function digits(v) {
    return String(v || "").replace(/\D/g, "");
  }
  function toast(msg) {
    if (host().showToast) host().showToast(msg);
  }
  function isCurrentTab() {
    return host().ui?.tab === "sigadaer_hub";
  }

  function daysUntilIsoDate(isoDate) {
    if (!isoDate) return null;
    const m = String(isoDate).match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (!m) return null;
    const target = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
    const now = new Date();
    const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    return Math.round((target.getTime() - today.getTime()) / 86400000);
  }

  function fmtDateShort(iso) {
    if (!iso) return "";
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return String(iso);
    return d.toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
  }

  function fmtIsoDateBr(isoDate) {
    if (!isoDate) return "";
    const m = String(isoDate).match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (!m) return String(isoDate);
    return `${m[3]}/${m[2]}/${m[1]}`;
  }

  function getTriage(docId) {
    if (!docId) return null;
    return sg.triageByDoc[String(docId)] || null;
  }

  function effectivePrazoIso(doc, triage) {
    return (triage && triage.prazo_efetivo) || doc?.prazo_date || null;
  }

  function fmtPrazoBadge(doc, triage) {
    const iso = effectivePrazoIso(doc, triage);
    const days = daysUntilIsoDate(iso);
    const labelDate = iso ? fmtIsoDateBr(iso) : (doc?.prazo || "");
    if (days !== null) {
      if (days < 0) {
        return { cls: "err", text: `Vencido há ${Math.abs(days)}d`, sub: labelDate };
      }
      if (days === 0) return { cls: "err", text: "Vence hoje", sub: labelDate };
      if (days <= 7) return { cls: "warn", text: `Vence em ${days}d`, sub: labelDate };
      return { cls: "ok", text: `Prazo ${labelDate}`, sub: "" };
    }
    if (doc?.prazo) return { cls: "info", text: `Prazo ${doc.prazo}`, sub: "" };
    return null;
  }

  function buildDocDeepLink(doc) {
    if (doc && doc.deep_link) return doc.deep_link;
    const id = String(doc?.doc_id || "").trim();
    if (!id) return `${SIGADAER_BASE_URL}/caixa/CAIXA_ENTRADA/`;
    return `${SIGADAER_BASE_URL}/caixa/c=1,i=0,sf=ID,so=true,ps=25,id=${encodeURIComponent(id)}/`;
  }

  function buildProcDeepLink(proc) {
    if (proc && proc.deep_link) return proc.deep_link;
    const id = String(proc?.proc_id || "").trim();
    if (!id) return `${SIGADAER_BASE_URL}/processo/CAIXA_ENTRADA/`;
    return `${SIGADAER_BASE_URL}/processo/${encodeURIComponent(id)}`;
  }

  function docBelongsToCaixa(doc, caixaKey) {
    if (!doc) return false;
    if (Array.isArray(doc.caixas) && doc.caixas.length > 0) {
      return doc.caixas.includes(caixaKey);
    }
    return String(doc.caixa || "").toUpperCase() === caixaKey;
  }

  function isDocSensitive(doc) {
    if (!doc) return false;
    if (docBelongsToCaixa(doc, "DOCUMENTOS_PESSOAIS")) return true;
    const raw = doc.raw && typeof doc.raw === "object" ? doc.raw : {};
    if (raw.documento_pessoal === true || raw.pessoal === true) return true;
    const grau = norm(raw.grau_sigilo || raw.sigilo || doc.estado || "");
    if (grau && /(reservad|secret|ultrassecret|sigilos|restrit|pessoal)/.test(grau)) return true;
    const marcs = Array.isArray(doc.marcadores) ? norm(doc.marcadores.join(" ")) : "";
    if (marcs && /(pessoal|sigilos|reservad|restrit)/.test(marcs)) return true;
    const ass = norm(doc.assunto || "");
    if (ass && /\b(sigilos[oa]|reservad[oa]|acesso restrito|documento pessoal)\b/.test(ass)) return true;
    return false;
  }

  function classifyEngineFromModel(modeloUsado) {
    const m = norm(modeloUsado || "");
    if (!m) return { kind: "none", label: "Sem análise IA" };
    if (m.includes("determinist") || m.includes("regra")) return { kind: "det", label: "Triagem automática" };
    if (m.includes("ollama") || m.includes("local") || m.includes("openai_local") || m.includes("qwen") || m.includes("llama") || m.includes("gemma") || m.includes("mistral")) {
      return { kind: "local", label: `IA Local (${modeloUsado})` };
    }
    if (m.includes("gemini")) return { kind: "cloud", label: `Gemini (${modeloUsado})` };
    return { kind: "cloud", label: modeloUsado };
  }

  function normalizeAcaoKey(acao) {
    const a = norm(acao || "");
    if (a === "rascunho" || a === "create_draft") return "rascunho";
    if (a === "resolver" || a === "resolve") return "resolver";
    if (a === "finalizar_analise" || a === "finalizar analise") return "finalizar_analise";
    if (a === "ciencia" || a === "register_science") return "ciencia";
    return "encaminhar";
  }

  function getContratosMap() {
    const list = window.SCONT_SILOMS_HUB?.getContratos?.() || [];
    const byNum = new Map();
    const byPag = new Map();
    for (const c of list) {
      const num = String(c.numero_contrato || "").trim();
      if (!num) continue;
      byNum.set(num, c);
      const pd = digits(c.pag);
      if (pd.length >= 10 && !byPag.has(pd)) byPag.set(pd, c);
    }
    return { byNum, byPag };
  }

  function resolveLinkedContrato(item) {
    if (!item) return null;
    const { byNum, byPag } = getContratosMap();
    if (item.contrato_id) {
      return byNum.get(item.contrato_id) || { numero_contrato: item.contrato_id };
    }
    const nd = digits(item.nup_norm || item.nup);
    if (nd.length >= 10 && byPag.has(nd)) {
      return byPag.get(nd);
    }
    return null;
  }

  function ensureDocUi(doc) {
    const did = String(doc.doc_id);
    const triage = getTriage(did);
    if (!sg.docUi[did]) {
      const sensitive = isDocSensitive(doc);
      sg.docUi[did] = {
        aiMode: sensitive ? "local" : "cloud",
        analyzing: false,
        suggesting: false,
        lastAiAction: "",
        lastSuggestArgs: null,
        aiError: null, // { code, message, detail, cloudSent, localAiStatus }
        frasesOpen: false,
        frasesQuery: "",
        composer: {
          initialized: false,
          acao: normalizeAcaoKey(triage?.acao_recomendada || "encaminhar"),
          destinatario: triage?.destinatario_sugerido || "",
          tipoEnc: triage?.tipo_enc_sugerido || "Providência",
          prazo: "",
          tipoDoc: triage?.tipo_doc_sugerido || "Despacho",
          assunto: doc.assunto || "",
          nup: doc.nup || "",
          texto: triage?.texto_sugerido || "",
          htmlTinymce: "",
          justificativa: triage?.merito_motivo || "",
          modeloUsado: triage?.modelo_usado || "",
          comandoInput: "",
        },
        exec: {
          stage: "idle", // idle | dry_run_loading | awaiting_approval | executing | done | error
          dryRunJobId: "",
          executeJobId: "",
          action: "",
          summary: null,
          error: "",
        },
      };
      if (triage) sg.docUi[did].composer.initialized = true;
    } else if (triage && !sg.docUi[did].composer.initialized) {
      const c = sg.docUi[did].composer;
      c.acao = normalizeAcaoKey(triage.acao_recomendada || c.acao);
      if (!c.destinatario && triage.destinatario_sugerido) c.destinatario = triage.destinatario_sugerido;
      if (!c.tipoEnc && triage.tipo_enc_sugerido) c.tipoEnc = triage.tipo_enc_sugerido;
      if (!c.tipoDoc && triage.tipo_doc_sugerido) c.tipoDoc = triage.tipo_doc_sugerido;
      if (!c.texto && triage.texto_sugerido) c.texto = triage.texto_sugerido;
      if (!c.justificativa && triage.merito_motivo) c.justificativa = triage.merito_motivo;
      c.modeloUsado = triage.modelo_usado || c.modeloUsado;
      c.initialized = true;
    }
    return sg.docUi[did];
  }

  function applyTriageToComposer(docId, triage) {
    const ui = sg.docUi[String(docId)];
    if (!ui || !triage) return;
    const c = ui.composer;
    c.acao = normalizeAcaoKey(triage.acao_recomendada || c.acao);
    c.destinatario = triage.destinatario_sugerido || c.destinatario;
    c.tipoEnc = triage.tipo_enc_sugerido || c.tipoEnc || "Providência";
    c.tipoDoc = triage.tipo_doc_sugerido || c.tipoDoc || "Despacho";
    if (triage.texto_sugerido) c.texto = triage.texto_sugerido;
    c.justificativa = triage.merito_motivo || c.justificativa;
    c.modeloUsado = triage.modelo_usado || c.modeloUsado;
    c.initialized = true;
  }

  function sortDocsForCaixa(list, caixaKey) {
    const copy = list.slice();
    if (caixaKey === "CAIXA_ENTRADA") {
      copy.sort((a, b) => {
        const ta = getTriage(a.doc_id);
        const tb = getTriage(b.doc_id);
        const sa = Number(ta?.score_prioridade ?? -1);
        const sbScore = Number(tb?.score_prioridade ?? -1);
        if (sa !== sbScore) return sbScore - sa; // score_prioridade DESC

        const pa = effectivePrazoIso(a, ta);
        const pb = effectivePrazoIso(b, tb);
        if (pa && !pb) return -1;
        if (!pa && pb) return 1;
        if (pa && pb && pa !== pb) return String(pa).localeCompare(String(pb)); // prazo_efetivo ASC

        const ua = a.nao_lido ? 1 : 0;
        const ub = b.nao_lido ? 1 : 0;
        if (ua !== ub) return ub - ua; // nao_lido DESC

        return String(b.updated_at || "").localeCompare(String(a.updated_at || ""));
      });
      return copy;
    }
    copy.sort((a, b) => {
      const ua = a.nao_lido ? 0 : 1;
      const ub = b.nao_lido ? 0 : 1;
      if (ua !== ub) return ua - ub;
      const da = daysUntilIsoDate(effectivePrazoIso(a, getTriage(a.doc_id)));
      const db = daysUntilIsoDate(effectivePrazoIso(b, getTriage(b.doc_id)));
      if (da !== null && db === null) return -1;
      if (da === null && db !== null) return 1;
      if (da !== null && db !== null && da !== db) return da - db;
      return String(b.updated_at || "").localeCompare(String(a.updated_at || ""));
    });
    return copy;
  }

  function matchesLocalQuery(item, qNorm) {
    if (!qNorm) return true;
    const qDigits = digits(qNorm);
    const tr = item.doc_id ? getTriage(item.doc_id) : null;
    const hay = norm([
      item.nup,
      item.numero,
      item.numero_sigad,
      item.assunto,
      item.tipo,
      item.om_origem,
      item.autor,
      item.contrato_id,
      tr?.resumo_curto,
      tr?.merito_motivo,
      tr?.prioridade,
      Array.isArray(item.marcadores) ? item.marcadores.join(" ") : "",
    ].join(" "));
    if (hay.includes(qNorm)) return true;
    if (qDigits.length >= 4 && String(item.nup_norm || digits(item.nup)).includes(qDigits)) return true;
    return false;
  }

  function getFilteredItems() {
    const qNorm = norm(sg.q);
    if (sg.remoteSearch.active) {
      const list = sg.remoteSearch.items || [];
      return qNorm ? list.filter((d) => matchesLocalQuery(d, qNorm)) : list;
    }
    if (sg.caixa === "PROCESSOS") {
      return sg.processos
        .filter((p) => matchesLocalQuery(p, qNorm))
        .sort((a, b) => String(b.updated_at || "").localeCompare(String(a.updated_at || "")));
    }
    let docs = sg.docs.filter((d) => docBelongsToCaixa(d, sg.caixa));
    if (sg.caixa === "CAIXA_ENTRADA" && sg.quickFilter !== "all") {
      if (sg.quickFilter === "p0p1") {
        docs = docs.filter((d) => {
          const pr = getTriage(d.doc_id)?.prioridade;
          return pr === "P0" || pr === "P1";
        });
      } else if (sg.quickFilter === "nao_lido") {
        docs = docs.filter((d) => !!d.nao_lido);
      } else if (sg.quickFilter === "vencido") {
        docs = docs.filter((d) => {
          const days = daysUntilIsoDate(effectivePrazoIso(d, getTriage(d.doc_id)));
          return days !== null && days < 0;
        });
      } else if (sg.quickFilter === "expira7") {
        docs = docs.filter((d) => {
          const days = daysUntilIsoDate(effectivePrazoIso(d, getTriage(d.doc_id)));
          return days !== null && days >= 0 && days <= 7;
        });
      } else if (sg.quickFilter === "sem_ia") {
        docs = docs.filter((d) => !getTriage(d.doc_id)?.analisado_ia);
      }
    }
    if (qNorm) docs = docs.filter((d) => matchesLocalQuery(d, qNorm));
    return sortDocsForCaixa(docs, sg.caixa);
  }

  function getCaixaCount(caixaKey) {
    if (caixaKey === "PROCESSOS") return sg.processos.length;
    return sg.docs.filter((d) => docBelongsToCaixa(d, caixaKey)).length;
  }

  function getPendingAiCount() {
    return sg.docs
      .filter((d) => docBelongsToCaixa(d, "CAIXA_ENTRADA"))
      .filter((d) => !getTriage(d.doc_id)?.analisado_ia).length;
  }

  function getSelectedItem() {
    if (!sg.selectedKey) return null;
    if (sg.selectedKey.startsWith("proc:")) {
      const pid = sg.selectedKey.slice(5);
      const proc = sg.processos.find((p) => String(p.proc_id) === pid);
      return proc ? { kind: "proc", data: proc } : null;
    }
    if (sg.selectedKey.startsWith("doc:")) {
      const did = sg.selectedKey.slice(4);
      const fromRemote = sg.remoteSearch.active
        ? (sg.remoteSearch.items || []).find((d) => String(d.doc_id) === did)
        : null;
      const fromDb = sg.docs.find((d) => String(d.doc_id) === did);
      const doc = fromDb || fromRemote;
      return doc ? { kind: "doc", data: doc } : null;
    }
    return null;
  }

  function extractAgentTelemetry(agents) {
    if (!Array.isArray(agents) || !agents.length) return { health: null, localAi: null, online: false };
    const now = Date.now();
    const sorted = agents.slice().sort((a, b) =>
      String(b.last_heartbeat_at || "").localeCompare(String(a.last_heartbeat_at || ""))
    );
    const onlineAgents = sorted.filter((a) => {
      const hb = a?.last_heartbeat_at ? new Date(a.last_heartbeat_at).getTime() : 0;
      return hb > 0 && (now - hb) < 90000;
    });
    const primary = onlineAgents.find((a) => a.session_health?.sigadaer) || onlineAgents[0] || sorted[0];
    const hb = primary?.last_heartbeat_at ? new Date(primary.last_heartbeat_at).getTime() : 0;
    const online = hb > 0 && (now - hb) < 90000;
    const sh = primary?.session_health?.sigadaer || null;
    const localAi = primary?.local_ai
      || primary?.session_health?.local_ai
      || primary?.session_health?.sigadaer?.local_ai
      || null;
    return { health: sh, localAi, online };
  }

  function updateTabBadge() {
    const btn = document.querySelector('.tab-btn[data-tab="sigadaer_hub"]');
    if (!btn) return;
    const vencRow = sg.pendencias.find((p) => p.chave === "prazo_vencido");
    const vencCount = Number(vencRow?.quantidade || 0);
    let badge = btn.querySelector(".sigadaer-tab-badge");
    if (vencCount > 0) {
      if (!badge) {
        badge = document.createElement("span");
        badge.className = "sigadaer-tab-badge";
        btn.appendChild(badge);
      }
      badge.textContent = vencCount > 99 ? "99+" : String(vencCount);
    } else if (badge) {
      badge.remove();
    }
  }

  function ensureTabMounted() {
    const inner = document.querySelector(".tab-bar-inner");
    if (!inner) return;
    inner.classList.add("has-sigadaer-hub");
    let btn = inner.querySelector('.tab-btn[data-tab="sigadaer_hub"]');
    if (!btn) {
      btn = document.createElement("button");
      btn.type = "button";
      btn.className = "tab-btn sigadaer-tab-btn";
      btn.dataset.tab = "sigadaer_hub";
      btn.setAttribute("onclick", "switchTab('sigadaer_hub')");
      btn.innerHTML = `
        <svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M4 4h16a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2z"/><polyline points="22,6 12,13 2,6"/></svg>
        <span class="dock-label">SIGADAER</span>`;
      const cockpitBtn = inner.querySelector('.tab-btn[data-tab="cockpit"]');
      if (cockpitBtn) inner.insertBefore(btn, cockpitBtn);
      else inner.appendChild(btn);
    }
    if (host().ui) btn.classList.toggle("active", host().ui.tab === "sigadaer_hub");
    updateTabBadge();
  }

  function scheduleReload(delayMs = 350) {
    if (sg.reloadTimer) clearTimeout(sg.reloadTimer);
    sg.reloadTimer = setTimeout(() => {
      sg.reloadTimer = null;
      loadAll(true);
    }, delayMs);
  }

  async function loadAll(force = false) {
    if (!sb() || sg.loading) return;
    if (sg.loaded && !force) return;
    sg.loading = true;
    try {
      const [docsRes, triageRes, patRes, frasesRes, pendRes, procRes, agentRes] = await Promise.all([
        sb().from("sigadaer_docs").select("*").order("updated_at", { ascending: false }).limit(2000),
        sb().from("sigadaer_triage").select("*").order("score_prioridade", { ascending: false }).limit(2000),
        sb().from("sigadaer_patterns").select("*").eq("ativo", true).order("categoria", { ascending: true }).order("confianca", { ascending: false }).limit(200),
        sb().from("sigadaer_frases").select("*").eq("ativo", true).order("uso_count", { ascending: false }).limit(300),
        sb().from("sigadaer_pendencias").select("*").order("chave", { ascending: true }),
        sb().from("sigadaer_processos").select("*").order("updated_at", { ascending: false }).limit(1000),
        sb().from("cockpit_agent_status").select("agent_id,status,last_heartbeat_at,session_health").order("last_heartbeat_at", { ascending: false }).limit(6),
      ]);

      if (!docsRes.error && Array.isArray(docsRes.data)) sg.docs = docsRes.data;
      if (!triageRes.error && Array.isArray(triageRes.data)) {
        const map = {};
        for (const row of triageRes.data) {
          if (row && row.doc_id) map[String(row.doc_id)] = row;
        }
        sg.triageByDoc = map;
      }
      if (!patRes.error && Array.isArray(patRes.data)) sg.patterns = patRes.data;
      if (!frasesRes.error && Array.isArray(frasesRes.data)) sg.frases = frasesRes.data;
      if (!pendRes.error && Array.isArray(pendRes.data)) sg.pendencias = pendRes.data;
      if (!procRes.error && Array.isArray(procRes.data)) sg.processos = procRes.data;
      if (!agentRes.error && Array.isArray(agentRes.data)) {
        const extracted = extractAgentTelemetry(agentRes.data);
        sg.agentOnline = extracted.online;
        if (extracted.health) sg.sessionHealth = extracted.health;
        if (extracted.localAi) sg.localAi = extracted.localAi;
      }

      sg.loaded = true;
      sg.updatedAt = new Date().toISOString();
      updateTabBadge();
      rerender();

      if (host().ui?.tab === "siloms_hub" && window.SCONT_SILOMS_HUB?.rerender) {
        window.SCONT_SILOMS_HUB.rerender();
      }
    } catch (err) {
      console.error("[hub-sigadaer] loadAll:", err);
    } finally {
      sg.loading = false;
    }
  }

  function subscribeRealtime() {
    if (!sb() || sg.channel) return;
    sg.channel = sb()
      .channel("scont-sigadaer-hub-live")
      .on("postgres_changes", { event: "*", schema: "public", table: "sigadaer_docs" }, () => scheduleReload(350))
      .on("postgres_changes", { event: "*", schema: "public", table: "sigadaer_triage" }, (payload) => {
        const rec = payload?.new;
        if (payload?.eventType === "DELETE" && payload?.old?.doc_id) {
          delete sg.triageByDoc[String(payload.old.doc_id)];
          rerender();
          return;
        }
        if (rec && rec.doc_id) {
          sg.triageByDoc[String(rec.doc_id)] = rec;
          rerender();
        } else {
          scheduleReload(300);
        }
      })
      .on("postgres_changes", { event: "*", schema: "public", table: "sigadaer_patterns" }, () => scheduleReload(400))
      .on("postgres_changes", { event: "*", schema: "public", table: "sigadaer_frases" }, () => scheduleReload(400))
      .on("postgres_changes", { event: "*", schema: "public", table: "sigadaer_pendencias" }, () => scheduleReload(300))
      .on("postgres_changes", { event: "*", schema: "public", table: "sigadaer_processos" }, () => scheduleReload(350))
      .on("postgres_changes", { event: "*", schema: "public", table: "cockpit_agent_status" }, (payload) => {
        const rec = payload?.new;
        if (!rec) return;
        let changed = false;
        if (rec.session_health?.sigadaer) {
          sg.sessionHealth = rec.session_health.sigadaer;
          sg.agentOnline = true;
          changed = true;
        }
        const lai = rec.local_ai || rec.session_health?.local_ai || rec.session_health?.sigadaer?.local_ai;
        if (lai) {
          sg.localAi = lai;
          changed = true;
        }
        if (changed) rerender();
      })
      .subscribe();
  }

  function bindGlobalEsc() {
    if (sg.escBound) return;
    sg.escBound = true;
    document.addEventListener("keydown", (ev) => {
      if (ev.key !== "Escape") return;
      if (!isCurrentTab()) return;
      if (sg.patternsModal.open) {
        sg.patternsModal.open = false;
        rerender();
      } else if (sg.selectedKey) {
        sg.selectedKey = "";
        rerender();
      }
    });
  }

  async function enqueueSigadaer(action, params, opts = {}) {
    const mode = opts.mode || "read_only";
    if (window.SCONT_COCKPIT && typeof window.SCONT_COCKPIT.enqueueSigadaerJob === "function") {
      return window.SCONT_COCKPIT.enqueueSigadaerJob(action, params, { ...opts, mode });
    }
    if (!sb()) {
      toast("Sessão não inicializada.");
      return null;
    }
    try {
      const userRes = await sb().auth.getUser();
      const uid = userRes?.data?.user?.id;
      if (!uid) {
        toast("Faça login para enviar comandos ao SIGADAER.");
        return null;
      }
      const { data, error } = await sb()
        .from("cockpit_jobs")
        .insert({ created_by: uid, plugin: "sigadaer", action, mode, params: params || {} })
        .select("*")
        .single();
      if (error) throw error;
      return data;
    } catch (err) {
      toast(`Falha ao enviar comando SIGADAER: ${err.message || err}`);
      return null;
    }
  }

  function watchJob(jobId, meta) {
    if (!jobId || !sb()) return;
    sg.pendingJobs[jobId] = meta;
    let attempts = 0;
    const poll = async () => {
      if (!sg.pendingJobs[jobId]) return;
      attempts += 1;
      try {
        const { data, error } = await sb().from("cockpit_jobs").select("*").eq("id", jobId).single();
        if (!error && data) {
          const st = String(data.status || "").toLowerCase();
          if (st === "completed" || st === "failed" || st === "cancelled" || st === "awaiting_approval") {
            handleJobFinished(data);
            return;
          }
        }
      } catch (_) {}
      if (attempts < 120 && sg.pendingJobs[jobId]) {
        sg.jobPollTimers[jobId] = setTimeout(poll, attempts < 12 ? 1200 : 2500);
      } else {
        delete sg.pendingJobs[jobId];
      }
    };
    sg.jobPollTimers[jobId] = setTimeout(poll, 1000);
  }

  function parsePrivacyError(summary, errMsg) {
    const code = String(summary?.code || "").toUpperCase();
    if (code === "LOCAL_AI_UNAVAILABLE" || code === "LOCAL_AI_FAILED" || code === "SIGILO_CLOUD_BLOCKED") {
      if (summary?.local_ai_status) sg.localAi = summary.local_ai_status;
      return {
        code,
        message: summary?.local_ai_status?.message || summary?.message || errMsg || "IA local indisponível neste Mac.",
        detail: summary?.detail || "",
        cloudSent: false,
        localAiStatus: summary?.local_ai_status || null,
      };
    }
    const raw = String(errMsg || summary?.message || "");
    if (/LOCAL_AI_UNAVAILABLE|LOCAL_AI_FAILED|nenhuma ia local|ollama/i.test(raw)) {
      return {
        code: /falha/i.test(raw) ? "LOCAL_AI_FAILED" : "LOCAL_AI_UNAVAILABLE",
        message: raw,
        detail: "",
        cloudSent: false,
        localAiStatus: null,
      };
    }
    return null;
  }

  function handleJobFinished(job) {
    if (!job || !job.id) return;
    const meta = sg.pendingJobs[job.id];
    if (sg.jobPollTimers[job.id]) {
      clearTimeout(sg.jobPollTimers[job.id]);
      delete sg.jobPollTimers[job.id];
    }
    delete sg.pendingJobs[job.id];

    const st = String(job.status || "").toLowerCase();
    const summary = job.result_summary || {};
    const items = Array.isArray(job.result_items) ? job.result_items : [];
    const ok = st === "completed";
    const awaiting = st === "awaiting_approval";
    const errMsg = job.error_message || summary.error || summary.message || "";

    if (summary.reason === "session_expired") {
      sg.sessionHealth = { ...(sg.sessionHealth || {}), ok: false, reason: "session_expired" };
    } else if (ok && typeof summary.registrar_ciencia_auto === "boolean") {
      sg.sessionHealth = {
        ...(sg.sessionHealth || {}),
        ok: true,
        reason: null,
        funcao_ativa: summary.funcao_ativa || sg.sessionHealth?.funcao_ativa || "",
        registrar_ciencia_auto: summary.registrar_ciencia_auto,
      };
    }
    if (summary.local_ai) sg.localAi = summary.local_ai;
    if (summary.local_ai_status) sg.localAi = summary.local_ai_status;

    if (!meta) {
      if (job.plugin === "sigadaer" && ok && ["sync", "triage_inbox", "mine_patterns"].includes(job.action)) {
        scheduleReload(250);
      }
      return;
    }

    if (meta.type === "sync") {
      sg.syncBusy = "";
      sg.syncJobId = "";
      if (ok) {
        toast(`SIGADAER sincronizado (${summary.docs_sincronizados ?? 0} docs, ${summary.processos_sincronizados ?? 0} processos).`);
        loadAll(true);
      } else {
        toast(errMsg || "Falha na sincronização do SIGADAER.");
        rerender();
      }
      return;
    }

    if (meta.type === "triage_inbox") {
      sg.triageBusy = false;
      if (ok) {
        toast(`Triagem concluída: ${summary.analyzed ?? 0} documento(s) analisado(s).`);
        loadAll(true);
      } else {
        const pErr = parsePrivacyError(summary, errMsg);
        toast(pErr ? pErr.message : (errMsg || "Falha ao analisar pendentes."));
        rerender();
      }
      return;
    }

    if (meta.type === "mine_patterns") {
      sg.mineBusy = false;
      if (ok) {
        toast(`Padrões atualizados: ${summary.patterns_salvos ?? 0} padrão(ões), ${(summary.frases_nativas ?? 0) + (summary.frases_mineradas ?? 0)} frase(s).`);
        loadAll(true);
      } else {
        toast(errMsg || "Falha ao atualizar padrões.");
        rerender();
      }
      return;
    }

    if (meta.type === "analyze_doc") {
      const did = String(meta.docId);
      const doc = sg.docs.find((d) => String(d.doc_id) === did) || { doc_id: did };
      const ui = ensureDocUi(doc);
      ui.analyzing = false;
      if (ok && summary.triage) {
        ui.aiError = null;
        sg.triageByDoc[did] = summary.triage;
        applyTriageToComposer(did, summary.triage);
        toast(`Análise concluída (${summary.triage.prioridade || "ok"}).`);
      } else {
        const pErr = parsePrivacyError(summary, errMsg);
        ui.aiError = pErr || {
          code: "AI_ERROR",
          message: errMsg || "Não foi possível analisar o documento.",
          detail: "",
          cloudSent: meta.aiMode !== "local",
          localAiStatus: null,
        };
      }
      rerender();
      return;
    }

    if (meta.type === "suggest_reply") {
      const did = String(meta.docId);
      const doc = sg.docs.find((d) => String(d.doc_id) === did) || { doc_id: did };
      const ui = ensureDocUi(doc);
      ui.suggesting = false;
      if (ok) {
        ui.aiError = null;
        const c = ui.composer;
        c.acao = normalizeAcaoKey(summary.acao || c.acao);
        if (summary.destinatario) c.destinatario = summary.destinatario;
        if (summary.tipo_encaminhamento) c.tipoEnc = summary.tipo_encaminhamento;
        if (summary.prazo_sugerido !== undefined) c.prazo = summary.prazo_sugerido || "";
        if (summary.tipo_documento) c.tipoDoc = summary.tipo_documento;
        if (summary.assunto_sugerido) c.assunto = summary.assunto_sugerido;
        if (summary.texto_sugerido !== undefined) c.texto = summary.texto_sugerido || "";
        c.htmlTinymce = summary.html_tinymce || "";
        c.justificativa = summary.justificativa || "";
        c.modeloUsado = summary.modelo_usado || "";
        c.initialized = true;
        toast("Sugestão gerada no editor.");
      } else {
        const pErr = parsePrivacyError(summary, errMsg);
        ui.aiError = pErr || {
          code: "AI_ERROR",
          message: errMsg || "Não foi possível gerar a sugestão.",
          detail: "",
          cloudSent: meta.aiMode !== "local",
          localAiStatus: null,
        };
      }
      rerender();
      return;
    }

    if (meta.type === "write_dry_run") {
      const did = String(meta.docId);
      const doc = sg.docs.find((d) => String(d.doc_id) === did) || { doc_id: did };
      const ui = ensureDocUi(doc);
      if (awaiting || ok) {
        ui.exec = {
          stage: "awaiting_approval",
          dryRunJobId: job.id,
          executeJobId: "",
          action: meta.action,
          summary,
          error: "",
        };
        toast("Prévia validada. Confira os dados antes de confirmar.");
      } else {
        ui.exec = {
          stage: "error",
          dryRunJobId: "",
          executeJobId: "",
          action: meta.action,
          summary: null,
          error: errMsg || "Falha ao gerar prévia no SIGADAER.",
        };
      }
      rerender();
      return;
    }

    if (meta.type === "write_execute") {
      const did = String(meta.docId);
      const doc = sg.docs.find((d) => String(d.doc_id) === did) || { doc_id: did };
      const ui = ensureDocUi(doc);
      if (ok) {
        ui.exec = {
          stage: "done",
          dryRunJobId: ui.exec.dryRunJobId,
          executeJobId: job.id,
          action: meta.action,
          summary,
          error: "",
        };
        toast("Ação executada no SIGADAER com sucesso.");
        scheduleReload(600);
      } else {
        ui.exec = {
          stage: "error",
          dryRunJobId: ui.exec.dryRunJobId,
          executeJobId: job.id,
          action: meta.action,
          summary: null,
          error: errMsg || "Falha ao executar ação no SIGADAER.",
        };
      }
      rerender();
      return;
    }

    if (meta.type === "search") {
      sg.remoteSearch.loading = false;
      if (ok) {
        sg.remoteSearch.active = true;
        sg.remoteSearch.items = items;
        sg.remoteSearch.error = "";
        toast(`Pesquisa SIGADAER: ${items.length} documento(s) encontrado(s).`);
      } else {
        sg.remoteSearch.error = errMsg || "Não foi possível pesquisar no SIGADAER.";
      }
      rerender();
      return;
    }

    if (meta.type === "doc_detail") {
      const did = meta.docId;
      if (ok) {
        sg.detailCache[did] = {
          loading: false,
          error: "",
          encaminhamentos: items,
          anexos: Array.isArray(summary.anexos) ? summary.anexos : [],
          expedicoes: Array.isArray(summary.expedicoes) ? summary.expedicoes : [],
          loadedAt: new Date().toISOString(),
        };
        const idx = sg.docs.findIndex((d) => String(d.doc_id) === String(did));
        if (idx >= 0) sg.docs[idx] = { ...sg.docs[idx], encaminhamentos: items };
        toast(`Detalhes carregados (${items.length} encaminhamento(s)).`);
      } else {
        sg.detailCache[did] = {
          ...(sg.detailCache[did] || {}),
          loading: false,
          error: errMsg || "Falha ao carregar detalhes do documento.",
        };
      }
      rerender();
      return;
    }

    if (meta.type === "export_csv") {
      const did = meta.docId;
      if (ok && summary.signed_url) {
        sg.exportState[did] = {
          loading: false,
          url: summary.signed_url,
          filename: summary.filename || `sigadaer_${did}.csv`,
          error: "",
        };
        toast("CSV gerado com sucesso.");
        try { window.open(summary.signed_url, "_blank", "noopener,noreferrer"); } catch (_) {}
      } else {
        sg.exportState[did] = {
          loading: false,
          url: "",
          filename: "",
          error: errMsg || "Falha ao exportar CSV.",
        };
      }
      rerender();
    }
  }

  // ---- RENDERING ----

  function renderLocalAiStatusPillHTML() {
    const lai = sg.localAi;
    if (sg.agentOnline && lai && lai.available) {
      const modelLabel = lai.model || lai.provider || "local";
      return `<span class="sg-local-pill ok" title="${esc(lai.message || "IA local disponível neste Mac")}"><span class="sg-dot"></span>Local pronto (${esc(modelLabel)})</span>`;
    }
    const tip = lai?.message || "Nenhuma IA local detectada neste Mac.";
    return `<span class="sg-local-pill off" title="${esc(tip)}"><span class="sg-dot"></span>Sem IA local neste Mac</span>`;
  }

  function renderSessionBannerHTML() {
    const sh = sg.sessionHealth;
    const isExpired = sh && (sh.ok === false || sh.reason === "session_expired");
    const cienciaAutoOn = sh && sh.registrar_ciencia_auto === true;
    const pendingAi = getPendingAiCount();

    let statusPill = `<span class="sg-sess-pill neutral"><span class="sg-dot"></span>Sessão não verificada</span>`;
    if (isExpired) {
      statusPill = `<span class="sg-sess-pill err"><span class="sg-dot"></span>Sessão SIGADAER expirada</span>`;
    } else if (sh && sh.ok) {
      const fnTxt = sh.funcao_ativa ? ` · ${esc(sh.funcao_ativa)}` : "";
      statusPill = `<span class="sg-sess-pill ok"><span class="sg-dot"></span>Sessão ativa${fnTxt}</span>`;
    }

    return `
      <div class="sg-header-card glass-card">
        <div class="sg-header-top">
          <div class="sg-header-title-wrap">
            <div class="sg-title-row">
              <h2 class="sg-title">SIGADAER</h2>
              ${statusPill}
              ${renderLocalAiStatusPillHTML()}
              ${cienciaAutoOn ? `<span class="sh-pill warn" title="Preferência registrarCienciaAutCheckBox ativa no SIGADAER">Ciência automática ligada</span>` : ""}
            </div>
            <div class="sg-subtitle">
              Triagem inteligente e ação assistida da Subseção de Contratos${sg.updatedAt ? ` · atualizado às ${esc(fmtDateShort(sg.updatedAt))}` : ""}
            </div>
          </div>
          <div class="sg-header-actions">
            <button type="button" class="ck-btn ${sg.triageBusy ? "is-busy" : ""}" ${sg.triageBusy ? "disabled" : ""} onclick="window.SCONT_SIGADAER_HUB.triggerTriageInbox()">
              ${sg.triageBusy ? "Analisando…" : `Analisar Pendentes${pendingAi > 0 ? ` (${pendingAi})` : ""}`}
            </button>
            <button type="button" class="ck-btn" onclick="window.SCONT_SIGADAER_HUB.openPatternsModal()">
              Padrões e Frases
            </button>
            <button type="button" class="ck-btn ${sg.syncBusy === "fast" ? "is-busy" : ""}" ${sg.syncBusy ? "disabled" : ""} onclick="window.SCONT_SIGADAER_HUB.triggerSync('fast')">
              ${sg.syncBusy === "fast" ? "Atualizando…" : "Atualizar Rápido"}
            </button>
            <button type="button" class="ck-btn primary ${sg.syncBusy === "full" ? "is-busy" : ""}" ${sg.syncBusy ? "disabled" : ""} onclick="window.SCONT_SIGADAER_HUB.triggerSync('full')">
              ${sg.syncBusy === "full" ? "Sincronizando…" : "Sincronizar Tudo"}
            </button>
          </div>
        </div>
        ${isExpired ? `
          <div class="sg-session-alert" role="alert">
            <strong>Sessão SIGADAER expirada.</strong> Reautentique na aba aberta do Chrome na estação da Base e clique em <strong>Atualizar Rápido</strong>.
          </div>` : ""}
        ${renderPendenciasStripHTML()}
      </div>
    `;
  }

  function renderPendenciasStripHTML() {
    const byKey = new Map(sg.pendencias.map((p) => [p.chave, p]));
    return `
      <div class="sg-pend-strip" role="list" aria-label="Resumo de pendências SIGADAER">
        ${PENDENCIAS_META.map((pm) => {
          const row = byKey.get(pm.chave);
          const qty = Number(row?.quantidade || 0);
          const tone = qty > 0 ? pm.tone : "muted";
          const isActive =
            (pm.chave === "prazo_vencido" && sg.caixa === "CAIXA_ENTRADA" && sg.quickFilter === "vencido") ||
            (pm.chave === "nao_lidos" && sg.caixa === "CAIXA_ENTRADA" && sg.quickFilter === "nao_lido") ||
            (pm.chave === "expira_7_dias" && sg.caixa === "CAIXA_ENTRADA" && sg.quickFilter === "expira7") ||
            (pm.chave === "novos_proc_nao_lidos" && sg.caixa === "PROCESSOS");
          return `
            <button type="button" class="sg-pend-badge tone-${tone} ${isActive ? "is-active" : ""}" onclick="window.SCONT_SIGADAER_HUB.clickPendencia('${pm.chave}')">
              <span class="sg-pend-count tabular">${qty}</span>
              <span class="sg-pend-label">${esc(pm.label)}</span>
            </button>`;
        }).join("")}
      </div>
    `;
  }

  function renderToolbarHTML() {
    const qEsc = esc(sg.q);
    return `
      <div class="sg-controls">
        <div class="sg-caixas-bar" role="tablist" aria-label="Caixas SIGADAER">
          ${CAIXAS.map((cx) => {
            const active = !sg.remoteSearch.active && sg.caixa === cx.key;
            const count = getCaixaCount(cx.key);
            return `
              <button type="button" role="tab" aria-selected="${active ? "true" : "false"}" class="sg-caixa-btn ${active ? "active" : ""}" onclick="window.SCONT_SIGADAER_HUB.setCaixa('${cx.key}')">
                <span class="sg-caixa-full">${esc(cx.label)}</span>
                <span class="sg-caixa-short">${esc(cx.short)}</span>
                <span class="sg-caixa-count tabular">${count}</span>
              </button>`;
          }).join("")}
        </div>

        <div class="sg-search-row">
          <div class="sg-search-input-wrap">
            <svg class="sg-search-ico" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>
            <input
              id="sg-search-input"
              type="search"
              class="ck-input sg-search-input"
              placeholder="Filtrar por NUP, nº SIGAD, assunto, resumo, marcador ou contrato…"
              value="${qEsc}"
              oninput="window.SCONT_SIGADAER_HUB.setQuery(this.value)"
              onkeydown="if(event.key==='Enter'){event.preventDefault();window.SCONT_SIGADAER_HUB.triggerRemoteSearch();}"
            />
          </div>
          <button type="button" class="ck-btn sg-remote-btn" ${sg.remoteSearch.loading ? "disabled" : ""} onclick="window.SCONT_SIGADAER_HUB.triggerRemoteSearch()">
            ${sg.remoteSearch.loading ? "Pesquisando…" : "Pesquisar no SIGADAER"}
          </button>
        </div>

        ${sg.caixa === "CAIXA_ENTRADA" && !sg.remoteSearch.active ? `
          <div class="sg-quick-chips">
            <button type="button" class="filter-chip ${sg.quickFilter === "all" ? "active" : ""}" onclick="window.SCONT_SIGADAER_HUB.setQuickFilter('all')">Todos (Prioridade)</button>
            <button type="button" class="filter-chip ${sg.quickFilter === "p0p1" ? "active" : ""}" onclick="window.SCONT_SIGADAER_HUB.setQuickFilter('p0p1')">P0 e P1</button>
            <button type="button" class="filter-chip ${sg.quickFilter === "nao_lido" ? "active" : ""}" onclick="window.SCONT_SIGADAER_HUB.setQuickFilter('nao_lido')">Não lidos</button>
            <button type="button" class="filter-chip ${sg.quickFilter === "vencido" ? "active" : ""}" onclick="window.SCONT_SIGADAER_HUB.setQuickFilter('vencido')">Prazo vencido</button>
            <button type="button" class="filter-chip ${sg.quickFilter === "expira7" ? "active" : ""}" onclick="window.SCONT_SIGADAER_HUB.setQuickFilter('expira7')">Expira em 7 dias</button>
            <button type="button" class="filter-chip ${sg.quickFilter === "sem_ia" ? "active" : ""}" onclick="window.SCONT_SIGADAER_HUB.setQuickFilter('sem_ia')">Sem análise IA</button>
          </div>` : ""}

        ${sg.remoteSearch.active || sg.remoteSearch.error ? `
          <div class="sg-remote-banner ${sg.remoteSearch.error ? "is-err" : ""}">
            <span>
              ${sg.remoteSearch.error
                ? esc(sg.remoteSearch.error)
                : `Exibindo <strong>${sg.remoteSearch.items.length}</strong> resultado(s) da pesquisa textual no SIGADAER para "${esc(sg.remoteSearch.query)}"`}
            </span>
            <button type="button" class="ck-btn quiet" style="height:26px;font-size:11.5px;" onclick="window.SCONT_SIGADAER_HUB.clearRemoteSearch()">Voltar às caixas</button>
          </div>` : ""}
      </div>
    `;
  }

  function renderPriorityPillHTML(triage) {
    if (!triage || !triage.prioridade) return "";
    const pm = PRIORITY_META[triage.prioridade] || PRIORITY_META.P3;
    const scoreTitle = Number.isFinite(Number(triage.score_prioridade)) ? `Score ${triage.score_prioridade}` : pm.label;
    return `<span class="sg-prio-pill ${pm.cls}" title="${esc(scoreTitle)}">${esc(pm.label)}</span>`;
  }

  function renderListHTML() {
    const items = getFilteredItems();
    if (!sg.loaded && sg.loading) {
      return `<div class="sg-empty-state">Carregando documentos do SIGADAER…</div>`;
    }
    if (!items.length) {
      return `
        <div class="sg-empty-state">
          <div class="sg-empty-title">Nenhum item encontrado</div>
          <div class="sg-empty-sub">
            ${sg.q
              ? `Nenhum registro corresponde a "${esc(sg.q)}" nesta caixa. Clique em <strong>Pesquisar no SIGADAER</strong> para consultar o acervo completo.`
              : "Nenhum documento sincronizado nesta caixa. Use Atualizar Rápido ou Sincronizar Tudo."}
          </div>
        </div>`;
    }

    if (sg.caixa === "PROCESSOS" && !sg.remoteSearch.active) {
      return items.map((p) => {
        const key = `proc:${p.proc_id}`;
        const active = sg.selectedKey === key;
        const ctt = resolveLinkedContrato(p);
        return `
          <div class="sg-queue-card ${active ? "is-selected" : ""}" onclick="window.SCONT_SIGADAER_HUB.selectItem('${esc(key)}')">
            <div class="sg-item-top">
              <div class="sg-item-id-group">
                <span class="sg-item-type">Processo (PA)</span>
                <span class="sg-item-num tabular">${esc(p.nup || `#${p.proc_id}`)}</span>
              </div>
              <div class="sg-item-right">
                ${p.om_origem ? `<span class="sg-item-om">${esc(p.om_origem)}</span>` : ""}
              </div>
            </div>
            <div class="sg-item-subject">${esc(p.assunto || "Sem assunto informado")}</div>
            <div class="sg-item-meta">
              ${ctt ? `<button type="button" class="sg-contract-chip" onclick="event.stopPropagation();window.SCONT_SIGADAER_HUB.openContrato('${esc(ctt.numero_contrato)}')">Contrato ${esc(ctt.numero_contrato)} ›</button>` : ""}
              ${(p.caixas || []).map((c) => `<span class="sg-mini-tag">${esc(c.replace(/_/g, " "))}</span>`).join("")}
            </div>
          </div>`;
      }).join("");
    }

    return items.map((d) => {
      const key = `doc:${d.doc_id}`;
      const active = sg.selectedKey === key;
      const triage = getTriage(d.doc_id);
      const prazo = fmtPrazoBadge(d, triage);
      const ctt = resolveLinkedContrato(d);
      const marcs = Array.isArray(d.marcadores) ? d.marcadores.slice(0, 3) : [];
      const docUi = sg.docUi[String(d.doc_id)];
      const analyzingNow = !!docUi?.analyzing;
      const sensitive = isDocSensitive(d);

      return `
        <div class="sg-queue-card ${active ? "is-selected" : ""} ${d.nao_lido ? "is-unread" : ""}" onclick="window.SCONT_SIGADAER_HUB.selectItem('${esc(key)}')">
          <div class="sg-item-top">
            <div class="sg-item-id-group">
              ${d.nao_lido ? `<span class="sg-unread-dot" title="Não lido"></span>` : ""}
              ${renderPriorityPillHTML(triage)}
              <span class="sg-item-type">${esc(d.tipo || "Documento")}</span>
              <span class="sg-item-num tabular">${esc(d.numero || d.numero_sigad || `#${d.doc_id}`)}</span>
              ${sensitive ? `<span class="sg-mini-tag sg-tag-sens" title="Documento pessoal ou restrito">Sensível</span>` : ""}
            </div>
            <div class="sg-item-right">
              ${prazo ? `<span class="sh-pill ${prazo.cls}">${esc(prazo.text)}</span>` : ""}
              ${d.data_documento ? `<span class="sg-item-date tabular">${esc(d.data_documento)}</span>` : ""}
            </div>
          </div>

          <div class="sg-item-subject">${esc(d.assunto || "Sem assunto informado")}</div>

          ${triage?.resumo_curto
            ? `<div class="sg-card-summary">${esc(triage.resumo_curto)}</div>`
            : `<div class="sg-card-summary-empty">
                 <span>Análise IA pendente para este expediente.</span>
                 <button type="button" class="sg-inline-analyze-btn" ${analyzingNow ? "disabled" : ""} onclick="event.stopPropagation();window.SCONT_SIGADAER_HUB.analyzeDoc('${esc(d.doc_id)}')">
                   ${analyzingNow ? "Analisando…" : "Analisar"}
                 </button>
               </div>`}

          <div class="sg-item-meta">
            ${d.om_origem ? `<span class="sg-item-om">${esc(d.om_origem)}</span>` : ""}
            ${d.nup ? `<span class="tabular">NUP ${esc(d.nup)}</span>` : ""}
            ${ctt ? `<button type="button" class="sg-contract-chip" onclick="event.stopPropagation();window.SCONT_SIGADAER_HUB.openContrato('${esc(ctt.numero_contrato)}')">Contrato ${esc(ctt.numero_contrato)} ›</button>` : ""}
            ${marcs.map((m) => `<span class="sg-mini-tag">${esc(m)}</span>`).join("")}
            ${triage && !triage.analisado_ia && triage.resumo_curto ? `
              <button type="button" class="sg-inline-analyze-btn" ${analyzingNow ? "disabled" : ""} onclick="event.stopPropagation();window.SCONT_SIGADAER_HUB.analyzeDoc('${esc(d.doc_id)}')">
                ${analyzingNow ? "Analisando…" : "Analisar"}
              </button>` : ""}
          </div>
        </div>`;
    }).join("");
  }

  // ---- CARTAO EXPANDIDO CENTRALIZADO ----

  function renderAiErrorCardHTML(doc, ui) {
    const err = ui.aiError;
    if (!err) return "";
    const isPrivacy = err.code === "LOCAL_AI_UNAVAILABLE" || err.code === "LOCAL_AI_FAILED" || err.code === "SIGILO_CLOUD_BLOCKED";
    const sensitive = isDocSensitive(doc);
    const canOfferCloudLink = isPrivacy && !sensitive && err.code !== "SIGILO_CLOUD_BLOCKED";

    return `
      <div class="sg-ai-error-card ${isPrivacy ? "is-privacy" : ""}" role="alert">
        <div class="sg-ai-error-head">
          <strong>${err.code === "LOCAL_AI_UNAVAILABLE"
            ? "IA local indisponível neste Mac"
            : err.code === "LOCAL_AI_FAILED"
              ? "Falha na execução da IA local"
              : err.code === "SIGILO_CLOUD_BLOCKED"
                ? "Envio à nuvem bloqueado por sigilo"
                : "Falha na consulta de IA"}</strong>
        </div>
        <div class="sg-ai-error-msg">${esc(err.message)}</div>
        ${isPrivacy ? `<div class="sg-ai-error-guarantee">Nenhum dado do documento foi enviado para a nuvem.</div>` : ""}
        <div class="sg-ai-error-actions">
          <button type="button" class="ck-btn" onclick="window.SCONT_SIGADAER_HUB.retryAiLocal('${esc(doc.doc_id)}')">
            Tentar novamente (IA Local)
          </button>
          <button type="button" class="ck-btn" onclick="window.SCONT_SIGADAER_HUB.openFrasesPicker('${esc(doc.doc_id)}')">
            Usar Frases Cadastradas
          </button>
          ${canOfferCloudLink ? `
            <button type="button" class="sg-link-btn" onclick="window.SCONT_SIGADAER_HUB.useGeminiOnce('${esc(doc.doc_id)}')">
              Usar Gemini neste documento
            </button>` : ""}
        </div>
      </div>
    `;
  }

  function renderIntelligenceBlockHTML(doc, triage, ctt, ui) {
    const sensitive = isDocSensitive(doc);
    const engine = classifyEngineFromModel(triage?.modelo_usado);
    const ctxSiloms = triage?.contexto_siloms && typeof triage.contexto_siloms === "object" ? triage.contexto_siloms : {};
    const silomsEmpresa = ctxSiloms.empresa || ctt?.empresa || "";
    const silomsVigencia = ctxSiloms.vigencia_fim || ctt?.vigencia_fim || "";
    const silomsObjeto = ctxSiloms.objeto || ctt?.objeto || "";
    const prazoEf = effectivePrazoIso(doc, triage);

    return `
      <div class="sg-intel-card">
        <div class="sg-intel-head">
          <div class="sg-intel-title-wrap">
            <span class="sg-sec-label">Inteligência e Triagem</span>
            ${triage?.modelo_usado ? `<span class="sg-engine-tag ${engine.kind}">${esc(engine.label)}</span>` : ""}
          </div>
          <div class="sg-ai-mode-wrap">
            <div class="sg-ai-mode-pill" role="group" aria-label="Motor de IA">
              <button type="button" class="sg-mode-opt ${ui.aiMode === "cloud" ? "active" : ""}" onclick="window.SCONT_SIGADAER_HUB.setDocAiMode('${esc(doc.doc_id)}','cloud')">
                Gemini (Padrão)
              </button>
              <button type="button" class="sg-mode-opt ${ui.aiMode === "local" ? "active" : ""}" onclick="window.SCONT_SIGADAER_HUB.setDocAiMode('${esc(doc.doc_id)}','local')">
                IA Local (Sensível)
              </button>
            </div>
            ${renderLocalAiStatusPillHTML()}
            <button type="button" class="ck-btn ${ui.analyzing ? "is-busy" : ""}" ${ui.analyzing ? "disabled" : ""} onclick="window.SCONT_SIGADAER_HUB.analyzeDoc('${esc(doc.doc_id)}')">
              ${ui.analyzing ? "Analisando…" : (triage?.analisado_ia ? "Reanalisar" : "Analisar")}
            </button>
          </div>
        </div>

        ${sensitive ? `
          <div class="sg-sens-note">
            Documento identificado como pessoal ou com restrição de sigilo. Modo <strong>IA Local (Sensível)</strong> pré-selecionado automaticamente.
          </div>` : ""}

        ${renderAiErrorCardHTML(doc, ui)}

        ${triage ? `
          <div class="sg-intel-body">
            ${triage.resumo_curto ? `<div class="sg-intel-summary">${esc(triage.resumo_curto)}</div>` : ""}
            <div class="sg-intel-facts">
              ${triage.merito_motivo ? `
                <div class="sg-intel-fact">
                  <span>Justificativa de prioridade</span>
                  <strong>${esc(triage.merito_motivo)}</strong>
                </div>` : ""}
              ${prazoEf ? `
                <div class="sg-intel-fact">
                  <span>Prazo efetivo</span>
                  <strong class="tabular">${esc(fmtIsoDateBr(prazoEf))}</strong>
                </div>` : ""}
            </div>
          </div>` : `
          <div class="sh-muted-line">
            Este expediente ainda não passou por análise de IA. Clique em <strong>Analisar</strong> para gerar resumo, mérito e sugestão de ação.
          </div>`}

        ${ctt ? `
          <div class="sg-siloms-ctx">
            <div class="sg-siloms-ctx-head">
              <span>Contrato SILOMS vinculado</span>
              <button type="button" class="sg-contract-chip" onclick="window.SCONT_SIGADAER_HUB.openContrato('${esc(ctt.numero_contrato)}')">
                Abrir Contrato ${esc(ctt.numero_contrato)} ›
              </button>
            </div>
            <div class="sg-siloms-ctx-body">
              ${silomsEmpresa ? `<span><strong>Empresa:</strong> ${esc(silomsEmpresa)}</span>` : ""}
              ${silomsVigencia ? `<span class="tabular"><strong>Vigência:</strong> ${esc(silomsVigencia)}</span>` : ""}
              ${silomsObjeto ? `<div class="sg-siloms-ctx-obj">${esc(silomsObjeto)}</div>` : ""}
            </div>
          </div>` : ""}
      </div>
    `;
  }

  function renderFrasesPickerHTML(doc, ui) {
    if (!ui.frasesOpen) return "";
    const qn = norm(ui.frasesQuery || "");
    const list = sg.frases.filter((f) => !qn || norm(f.texto).includes(qn) || norm(f.categoria).includes(qn)).slice(0, 40);

    return `
      <div class="sg-frases-drawer" id="sg-frases-picker-${esc(doc.doc_id)}">
        <div class="sg-frases-head">
          <input
            type="search"
            class="ck-input sg-frases-search"
            placeholder="Filtrar frases cadastradas da Subseção de Contratos…"
            value="${esc(ui.frasesQuery || "")}"
            oninput="window.SCONT_SIGADAER_HUB.setDocFrasesQuery('${esc(doc.doc_id)}', this.value)"
          />
          <button type="button" class="ck-btn quiet" onclick="window.SCONT_SIGADAER_HUB.toggleFrasesPicker('${esc(doc.doc_id)}')">Fechar</button>
        </div>
        <div class="sg-frases-list">
          ${list.length ? list.map((f) => `
            <button type="button" class="sg-frase-item" onclick="window.SCONT_SIGADAER_HUB.insertFrase('${esc(doc.doc_id)}','${esc(f.id)}')">
              <span class="sg-frase-text">${esc(f.texto)}</span>
              <span class="sg-frase-meta">${esc(f.categoria || "geral")} · ${f.uso_count || 1}×</span>
            </button>`).join("") : `<div class="sh-muted-line">Nenhuma frase encontrada. Atualize os padrões no cabeçalho do SIGADAER.</div>`}
        </div>
      </div>
    `;
  }

  function renderExecPreviewBoxHTML(doc, ui) {
    const ex = ui.exec;
    if (!ex || ex.stage === "idle") return "";

    if (ex.stage === "dry_run_loading") {
      return `
        <div class="sg-exec-box loading">
          <div class="sg-spinner"></div>
          <span>Validando prévia real no SIGADAER (modo seguro, sem gravar)…</span>
        </div>`;
    }

    if (ex.stage === "executing") {
      return `
        <div class="sg-exec-box loading">
          <div class="sg-spinner"></div>
          <span>Executando ação confirmada no SIGADAER…</span>
        </div>`;
    }

    if (ex.stage === "error") {
      return `
        <div class="sg-exec-box err" role="alert">
          <strong>Não foi possível concluir:</strong> ${esc(ex.error || "Erro desconhecido.")}
          <div class="sg-exec-actions">
            <button type="button" class="ck-btn quiet" onclick="window.SCONT_SIGADAER_HUB.resetExec('${esc(doc.doc_id)}')">Fechar aviso</button>
          </div>
        </div>`;
    }

    if (ex.stage === "done") {
      const s = ex.summary || {};
      const isDraft = ex.action === "create_draft";
      const draftLink = s.deep_link || (s.doc_id ? `${SIGADAER_BASE_URL}/caixa/c=1,i=0,sf=ID,so=true,ps=25,id=${encodeURIComponent(s.doc_id)}/` : `${SIGADAER_BASE_URL}/caixa/RASCUNHOS/`);
      return `
        <div class="sg-exec-box ok">
          <div class="sg-exec-title">
            ${isDraft ? "Rascunho salvo na caixa Rascunhos do SIGADAER" : "Ação executada no SIGADAER com sucesso"}
          </div>
          ${isDraft ? `
            <div class="sg-exec-sub">
              Abra o rascunho diretamente no SIGADAER para revisar, aprovar e assinar com token.
            </div>
            <div class="sg-exec-actions">
              <a class="ck-btn primary" href="${esc(draftLink)}" target="_blank" rel="noopener noreferrer">Abrir Rascunho no SIGADAER ↗</a>
              <button type="button" class="ck-btn quiet" onclick="window.SCONT_SIGADAER_HUB.resetExec('${esc(doc.doc_id)}')">Concluir</button>
            </div>` : `
            <div class="sg-exec-actions">
              <a class="ck-btn" href="${esc(s.deep_link || buildDocDeepLink(doc))}" target="_blank" rel="noopener noreferrer">Ver no SIGADAER ↗</a>
              <button type="button" class="ck-btn quiet" onclick="window.SCONT_SIGADAER_HUB.resetExec('${esc(doc.doc_id)}')">Concluir</button>
            </div>`}
        </div>`;
    }

    // awaiting_approval
    const s = ex.summary || {};
    const dests = Array.isArray(s.destinatarios) ? s.destinatarios : [];
    return `
      <div class="sg-exec-box preview">
        <div class="sg-exec-title">Conferência da Prévia (Etapa 1 de 2)</div>
        <div class="sg-preview-grid">
          ${s.funcao_ativa ? `<div><span>Função ativa</span><strong>${esc(s.funcao_ativa)}</strong></div>` : ""}
          ${s.tipo_label ? `<div><span>Tipo do documento</span><strong>${esc(s.tipo_label)}</strong></div>` : ""}
          ${s.assunto ? `<div><span>Assunto</span><strong>${esc(s.assunto)}</strong></div>` : ""}
          ${s.nup ? `<div><span>NUP</span><strong class="tabular">${esc(s.nup)}</strong></div>` : ""}
          ${dests.length ? `
            <div class="sg-preview-full">
              <span>Destinatário(s) resolvido(s) no SIGADAER</span>
              ${dests.map((rt) => `
                <div class="sg-preview-dest">
                  <strong>${esc(rt.destinatario || rt.query)}</strong>
                  <span>${esc(rt.tipo || "")}${rt.prazo ? ` · Prazo ${esc(rt.prazo)}` : ""}</span>
                  ${rt.despacho ? `<div class="sg-preview-text">${esc(rt.despacho)}</div>` : ""}
                </div>`).join("")}
            </div>` : ""}
          ${!dests.length && (s.texto || s.preview_text) ? `
            <div class="sg-preview-full">
              <span>Texto / Resumo da operação</span>
              <div class="sg-preview-text">${esc(s.texto || s.preview_text)}</div>
            </div>` : ""}
        </div>
        <div class="sg-exec-actions">
          <button type="button" class="ck-btn primary" onclick="window.SCONT_SIGADAER_HUB.confirmExecute('${esc(doc.doc_id)}')">
            Confirmar e Executar no SIGADAER
          </button>
          <button type="button" class="ck-btn quiet" onclick="window.SCONT_SIGADAER_HUB.resetExec('${esc(doc.doc_id)}')">
            Editar / Cancelar Prévia
          </button>
        </div>
      </div>
    `;
  }

  function renderActionComposerHTML(doc, ui) {
    const c = ui.composer;
    const did = String(doc.doc_id);
    const execBusy = ui.exec.stage === "dry_run_loading" || ui.exec.stage === "executing";

    const previewBtnLabel =
      c.acao === "rascunho" ? "Prévia de Rascunho"
      : c.acao === "resolver" ? "Prévia de Resolução"
      : c.acao === "finalizar_analise" ? "Prévia de Finalização"
      : c.acao === "ciencia" ? "Registrar Ciência"
      : "Prévia de Encaminhamento";

    return `
      <div class="sg-action-card">
        <div class="sg-sec-head">
          <span class="sg-sec-label">Ação Recomendada e Resposta Rápida</span>
          <button type="button" class="ck-btn quiet sg-frases-toggle" onclick="window.SCONT_SIGADAER_HUB.toggleFrasesPicker('${esc(did)}')">
            Frases Cadastradas (${sg.frases.length})
          </button>
        </div>

        <div class="sg-chips-row" role="group" aria-label="Atalhos de resposta com IA">
          ${QUICK_CHIPS.map((ch) => `
            <button
              type="button"
              class="sg-quick-chip"
              ${ui.suggesting ? "disabled" : ""}
              onclick="window.SCONT_SIGADAER_HUB.runQuickChip('${esc(did)}','${esc(ch.id)}')"
            >${esc(ch.label)}</button>`).join("")}
        </div>

        <div class="sg-cmd-row">
          <input
            id="sg-cmd-input-${esc(did)}"
            type="text"
            class="ck-input sg-cmd-input"
            placeholder="Comando para IA (ex.: cobrar fiscal com prazo de 5 dias, ou minutar despacho para SLC)…"
            value="${esc(c.comandoInput || "")}"
            oninput="window.SCONT_SIGADAER_HUB.updateComposerField('${esc(did)}','comandoInput',this.value)"
            onkeydown="if(event.key==='Enter'){event.preventDefault();window.SCONT_SIGADAER_HUB.runFreeCommand('${esc(did)}');}"
          />
          <button type="button" class="ck-btn primary ${ui.suggesting ? "is-busy" : ""}" ${ui.suggesting ? "disabled" : ""} onclick="window.SCONT_SIGADAER_HUB.runFreeCommand('${esc(did)}')">
            ${ui.suggesting ? "Gerando…" : "Gerar"}
          </button>
        </div>

        ${ui.suggesting ? `
          <div class="sg-ai-loading-bar">
            <div class="sg-spinner"></div>
            <span>Gerando sugestão com ${ui.aiMode === "local" ? "IA Local (sem envio à nuvem)" : "Gemini"}…</span>
          </div>` : ""}

        ${renderFrasesPickerHTML(doc, ui)}

        <div class="sg-action-tabs" role="tablist" aria-label="Tipo de ação assistida">
          ${[
            ["encaminhar", "Encaminhar"],
            ["rascunho", "Minutar Rascunho"],
            ["resolver", "Resolver Pendência"],
            ["finalizar_analise", "Finalizar Análise"],
            ["ciencia", "Registrar Ciência"],
          ].map(([k, lbl]) => `
            <button type="button" role="tab" aria-selected="${c.acao === k ? "true" : "false"}" class="sg-action-tab ${c.acao === k ? "active" : ""}" onclick="window.SCONT_SIGADAER_HUB.setComposerAction('${esc(did)}','${k}')">
              ${esc(lbl)}
            </button>`).join("")}
        </div>

        ${c.justificativa ? `<div class="sg-composer-hint">${esc(c.justificativa)}</div>` : ""}

        <div class="sg-composer-fields">
          ${c.acao === "encaminhar" ? `
            <div class="sg-field-row">
              <label class="sg-field">
                <span>Destinatário (setor ou militar no SIGADAER)</span>
                <input type="text" class="ck-input" value="${esc(c.destinatario)}" placeholder="Ex.: GSB-EI-SLC-CCO ou nome do militar" oninput="window.SCONT_SIGADAER_HUB.updateComposerField('${esc(did)}','destinatario',this.value)" />
              </label>
              <label class="sg-field sg-field-sm">
                <span>Tipo</span>
                <select class="ck-input" onchange="window.SCONT_SIGADAER_HUB.updateComposerField('${esc(did)}','tipoEnc',this.value)">
                  ${ENC_TYPES.map((t) => `<option value="${esc(t)}" ${c.tipoEnc === t ? "selected" : ""}>${esc(t)}</option>`).join("")}
                </select>
              </label>
              <label class="sg-field sg-field-sm">
                <span>Prazo (opcional)</span>
                <input type="date" class="ck-input" value="${esc(c.prazo)}" oninput="window.SCONT_SIGADAER_HUB.updateComposerField('${esc(did)}','prazo',this.value)" />
              </label>
            </div>
            <label class="sg-field">
              <span>Texto do despacho</span>
              <textarea id="sg-composer-textarea-${esc(did)}" class="ck-input sg-textarea" rows="4" placeholder="Escreva ou gere o despacho de encaminhamento…" oninput="window.SCONT_SIGADAER_HUB.updateComposerField('${esc(did)}','texto',this.value)">${esc(c.texto)}</textarea>
            </label>` : ""}

          ${c.acao === "rascunho" ? `
            <div class="sg-field-row">
              <label class="sg-field">
                <span>Tipo de documento (NSCA 10-2)</span>
                <select class="ck-input" onchange="window.SCONT_SIGADAER_HUB.updateComposerField('${esc(did)}','tipoDoc',this.value)">
                  ${DRAFT_TYPES.map((t) => `<option value="${esc(t)}" ${c.tipoDoc === t ? "selected" : ""}>${esc(t)}</option>`).join("")}
                </select>
              </label>
              <label class="sg-field sg-field-sm">
                <span>NUP (opcional)</span>
                <input type="text" class="ck-input tabular" value="${esc(c.nup)}" placeholder="67222.000000/2026-00" oninput="window.SCONT_SIGADAER_HUB.updateComposerField('${esc(did)}','nup',this.value)" />
              </label>
            </div>
            <label class="sg-field">
              <span>Assunto do rascunho</span>
              <input type="text" class="ck-input" value="${esc(c.assunto)}" placeholder="Assunto objetivo do documento" oninput="window.SCONT_SIGADAER_HUB.updateComposerField('${esc(did)}','assunto',this.value)" />
            </label>
            <label class="sg-field">
              <span>Corpo do documento (salvo em Rascunhos para revisão e assinatura)</span>
              <textarea id="sg-composer-textarea-${esc(did)}" class="ck-input sg-textarea" rows="6" placeholder="Texto do despacho ou ofício…" oninput="window.SCONT_SIGADAER_HUB.updateComposerField('${esc(did)}','texto',this.value)">${esc(c.texto)}</textarea>
            </label>` : ""}

          ${c.acao === "resolver" || c.acao === "finalizar_analise" ? `
            <label class="sg-field">
              <span>${c.acao === "resolver" ? "Providência de resolução" : "Conclusão da análise"}</span>
              <textarea id="sg-composer-textarea-${esc(did)}" class="ck-input sg-textarea" rows="4" placeholder="Informe a providência ou conclusão objetiva…" oninput="window.SCONT_SIGADAER_HUB.updateComposerField('${esc(did)}','texto',this.value)">${esc(c.texto)}</textarea>
            </label>` : ""}

          ${c.acao === "ciencia" ? `
            <div class="sg-ciencia-note">
              Será preparada uma prévia para registrar ciência explícita deste documento na caixa correspondente. Nenhuma alteração ocorre antes da sua confirmação na Etapa 2.
            </div>` : ""}
        </div>

        <div class="sg-composer-footer">
          <button type="button" class="ck-btn primary" ${execBusy ? "disabled" : ""} onclick="window.SCONT_SIGADAER_HUB.runPreview('${esc(did)}')">
            ${esc(previewBtnLabel)}
          </button>
          <a class="ck-btn" href="${esc(buildDocDeepLink(doc))}" target="_blank" rel="noopener noreferrer">Abrir no SIGADAER ↗</a>
        </div>

        ${renderExecPreviewBoxHTML(doc, ui)}
      </div>
    `;
  }

  function renderExpandedOverlayHTML() {
    const sel = getSelectedItem();
    if (!sel) return "";

    if (sel.kind === "proc") {
      const p = sel.data;
      const ctt = resolveLinkedContrato(p);
      const deepLink = buildProcDeepLink(p);
      return `
        <div class="sg-modal-backdrop" onclick="if(event.target===this)window.SCONT_SIGADAER_HUB.closeExpandedCard()">
          <div class="sg-expanded-card glass-card" role="dialog" aria-modal="true" aria-label="Detalhes do Processo SIGADAER">
            <div class="sg-expanded-topbar">
              <div class="sg-detail-kicker">Processo Administrativo (PA) · ID ${esc(p.proc_id)}</div>
              <button type="button" class="sg-close-btn" aria-label="Fechar" onclick="window.SCONT_SIGADAER_HUB.closeExpandedCard()">×</button>
            </div>
            <div class="sg-expanded-body" id="sg-expanded-body">
              <h3 class="sg-detail-title">${esc(p.assunto || "Processo sem assunto")}</h3>
              <div class="sg-detail-pills">
                ${p.nup ? `<span class="sh-pill tabular">NUP ${esc(p.nup)}</span>` : ""}
                ${(p.caixas || []).map((c) => `<span class="sg-mini-tag">${esc(c.replace(/_/g, " "))}</span>`).join("")}
                ${ctt ? `<button type="button" class="sg-contract-chip" onclick="window.SCONT_SIGADAER_HUB.openContrato('${esc(ctt.numero_contrato)}')">Contrato ${esc(ctt.numero_contrato)} ›</button>` : ""}
              </div>
              <div class="sg-meta-grid">
                <div class="sg-meta-cell"><span>NUP</span><strong class="tabular">${esc(p.nup || "Não informado")}</strong></div>
                <div class="sg-meta-cell"><span>OM Origem</span><strong>${esc(p.om_origem || "Não informada")}</strong></div>
                <div class="sg-meta-cell"><span>Caixa principal</span><strong>${esc((p.caixa || "").replace(/_/g, " "))}</strong></div>
                <div class="sg-meta-cell"><span>Atualizado</span><strong class="tabular">${esc(fmtDateShort(p.updated_at))}</strong></div>
              </div>
              <div class="sg-detail-actions">
                <a class="ck-btn primary" href="${esc(deepLink)}" target="_blank" rel="noopener noreferrer">Abrir no SIGADAER ↗</a>
              </div>
            </div>
          </div>
        </div>`;
    }

    const d = sel.data;
    const triage = getTriage(d.doc_id);
    const ui = ensureDocUi(d);
    const ctt = resolveLinkedContrato(d);
    const prazo = fmtPrazoBadge(d, triage);
    const deepLink = buildDocDeepLink(d);
    const cache = sg.detailCache[d.doc_id] || {};
    const expSt = sg.exportState[d.doc_id] || {};
    const encs = Array.isArray(cache.encaminhamentos)
      ? cache.encaminhamentos
      : (Array.isArray(d.encaminhamentos) ? d.encaminhamentos : []);
    const anexos = Array.isArray(cache.anexos) ? cache.anexos : [];
    const expedicoes = Array.isArray(cache.expedicoes) ? cache.expedicoes : [];
    const inCaixaEntrada = docBelongsToCaixa(d, "CAIXA_ENTRADA");
    const cienciaGuardBlocked = inCaixaEntrada && sg.sessionHealth?.registrar_ciencia_auto === true;

    return `
      <div class="sg-modal-backdrop" onclick="if(event.target===this)window.SCONT_SIGADAER_HUB.closeExpandedCard()">
        <div class="sg-expanded-card glass-card" role="dialog" aria-modal="true" aria-label="Detalhes do Documento SIGADAER">
          <div class="sg-expanded-topbar">
            <div class="sg-detail-kicker">
              ${esc(d.tipo || "Documento")}${d.numero ? ` · Nº ${esc(d.numero)}` : ""}${d.numero_sigad ? ` · SIGAD ${esc(d.numero_sigad)}` : ""}
            </div>
            <button type="button" class="sg-close-btn" aria-label="Fechar" onclick="window.SCONT_SIGADAER_HUB.closeExpandedCard()">×</button>
          </div>

          <div class="sg-expanded-body" id="sg-expanded-body">
            <div class="sg-detail-head">
              <h3 class="sg-detail-title">${esc(d.assunto || "Sem assunto informado")}</h3>
              <div class="sg-detail-pills">
                ${renderPriorityPillHTML(triage)}
                ${d.nao_lido ? `<span class="sh-pill warn">Não lido</span>` : ""}
                ${prazo ? `<span class="sh-pill ${prazo.cls}">${esc(prazo.text)}</span>` : ""}
                ${d.estado ? `<span class="sh-pill">${esc(d.estado)}</span>` : ""}
                ${ctt ? `<button type="button" class="sg-contract-chip" onclick="window.SCONT_SIGADAER_HUB.openContrato('${esc(ctt.numero_contrato)}')">Contrato ${esc(ctt.numero_contrato)} ›</button>` : ""}
              </div>
            </div>

            ${renderIntelligenceBlockHTML(d, triage, ctt, ui)}
            ${renderActionComposerHTML(d, ui)}

            <div class="sg-meta-grid">
              <div class="sg-meta-cell"><span>NUP</span><strong class="tabular">${esc(d.nup || "Não informado")}</strong></div>
              <div class="sg-meta-cell"><span>OM Origem</span><strong>${esc(d.om_origem || "Não informada")}</strong></div>
              <div class="sg-meta-cell"><span>Autor</span><strong>${esc(d.autor || "Não informado")}</strong></div>
              <div class="sg-meta-cell"><span>Data do documento</span><strong class="tabular">${esc(d.data_documento || "Não informada")}</strong></div>
              <div class="sg-meta-cell"><span>Última ação</span><strong>${esc(d.ultima_acao || "Não informada")}</strong></div>
              <div class="sg-meta-cell"><span>Último encaminhamento</span><strong>${esc(d.ultimo_enc || "Não informado")}</strong></div>
            </div>

            ${Array.isArray(d.marcadores) && d.marcadores.length ? `
              <div class="sg-detail-section">
                <div class="sg-sec-label">Marcadores</div>
                <div class="sg-tags-wrap">
                  ${d.marcadores.map((m) => `<span class="sg-mini-tag">${esc(m)}</span>`).join("")}
                </div>
              </div>` : ""}

            <div class="sg-detail-actions">
              <button
                type="button"
                class="ck-btn"
                ${cache.loading || cienciaGuardBlocked ? "disabled" : ""}
                title="${cienciaGuardBlocked ? "Bloqueado porque a ciência automática está ligada no SIGADAER para itens da Caixa de Entrada" : "Consultar encaminhamentos, anexos e expedições no SIGADAER"}"
                onclick="window.SCONT_SIGADAER_HUB.loadDocDetail('${esc(d.doc_id)}')"
              >
                ${cache.loading ? "Carregando detalhes…" : "Carregar detalhes/encaminhamentos"}
              </button>
              <button
                type="button"
                class="ck-btn"
                ${expSt.loading || cienciaGuardBlocked ? "disabled" : ""}
                onclick="window.SCONT_SIGADAER_HUB.exportDocCsv('${esc(d.doc_id)}')"
              >
                ${expSt.loading ? "Exportando CSV…" : "Exportar CSV"}
              </button>
              <a class="ck-btn" href="${esc(deepLink)}" target="_blank" rel="noopener noreferrer">Abrir no SIGADAER ↗</a>
            </div>

            ${cienciaGuardBlocked ? `
              <div class="sg-guard-note">
                Trava de segurança ativa: a ciência automática está ligada no SIGADAER. A abertura remota de itens da Caixa de Entrada permanece bloqueada para não registrar ciência indevida.
              </div>` : ""}

            ${cache.error ? `<div class="sg-inline-err">${esc(cache.error)}</div>` : ""}
            ${expSt.error ? `<div class="sg-inline-err">${esc(expSt.error)}</div>` : ""}
            ${expSt.url ? `
              <div class="sg-inline-ok">
                CSV pronto: <a href="${esc(expSt.url)}" target="_blank" rel="noopener noreferrer">${esc(expSt.filename || "Baixar CSV")} ↗</a>
              </div>` : ""}

            <div class="sg-detail-section">
              <div class="sg-sec-head">
                <span class="sg-sec-label">Encaminhamentos (${encs.length})</span>
                ${cache.loadedAt ? `<span class="sg-sec-meta">Consultado às ${esc(fmtDateShort(cache.loadedAt))}</span>` : ""}
              </div>
              ${encs.length ? `
                <div class="sg-enc-list">
                  ${encs.map((e) => `
                    <div class="sg-enc-row">
                      <div class="sg-enc-top">
                        <strong>${esc(e.de_ao || "Encaminhamento")}</strong>
                        <span class="tabular sg-enc-date">${esc(e.data || "")}</span>
                      </div>
                      ${e.despacho ? `<div class="sg-enc-despacho">${esc(e.despacho)}</div>` : ""}
                      <div class="sg-enc-flags">
                        ${e.prazo ? `<span class="sh-pill warn">Prazo: ${esc(e.prazo)}</span>` : ""}
                        ${e.recebido ? `<span class="sg-mini-tag">Recebido: ${esc(e.recebido)}</span>` : ""}
                        ${e.ciente ? `<span class="sg-mini-tag">Ciente: ${esc(e.ciente)}</span>` : ""}
                        ${e.resolvido ? `<span class="sg-mini-tag">Resolvido: ${esc(e.resolvido)}</span>` : ""}
                      </div>
                    </div>`).join("")}
                </div>` : `<div class="sh-muted-line">Nenhum encaminhamento em cache. Clique em <strong>Carregar detalhes/encaminhamentos</strong> para consultar ao vivo.</div>`}
            </div>

            ${anexos.length ? `
              <div class="sg-detail-section">
                <div class="sg-sec-label">Anexos (${anexos.length})</div>
                <div class="sh-mini-list">
                  ${anexos.map((a) => `
                    <div class="sh-mini-row">
                      <strong>${esc(a.nome || "Anexo")}</strong>
                      <span>${[a.tipo, a.extensao, a.data_anexacao].filter(Boolean).map(esc).join(" · ")}</span>
                    </div>`).join("")}
                </div>
              </div>` : ""}

            ${expedicoes.length ? `
              <div class="sg-detail-section">
                <div class="sg-sec-label">Expedições (${expedicoes.length})</div>
                <div class="sh-mini-list">
                  ${expedicoes.map((ex) => `
                    <div class="sh-mini-row">
                      <strong>${esc(ex.numero_expedicao || "Expedição")}</strong>
                      <span>${[ex.om_destino, ex.meio, ex.status, ex.data_expedicao].filter(Boolean).map(esc).join(" · ")}</span>
                    </div>`).join("")}
                </div>
              </div>` : ""}

            <div class="sg-readonly-foot">
              Ações críticas como Aprovar, Assinar, Expedir, Arquivar, Invalidar e Excluir são executadas exclusivamente no SIGADAER.
              <a href="${esc(deepLink)}" target="_blank" rel="noopener noreferrer">Abrir no SIGADAER ↗</a>
            </div>
          </div>
        </div>
      </div>
    `;
  }

  function renderPatternsModalHTML() {
    if (!sg.patternsModal.open) return "";
    const tab = sg.patternsModal.tab;
    const qn = norm(sg.patternsModal.q || "");
    const filteredPatterns = sg.patterns.filter((p) => !qn || norm(`${p.titulo} ${p.categoria} ${p.modelo_texto} ${p.destinatario_padrao}`).includes(qn));
    const filteredFrases = sg.frases.filter((f) => !qn || norm(`${f.texto} ${f.categoria} ${f.origem}`).includes(qn));

    return `
      <div class="sg-modal-backdrop" onclick="if(event.target===this)window.SCONT_SIGADAER_HUB.closePatternsModal()">
        <div class="sg-expanded-card sg-patterns-card glass-card" role="dialog" aria-modal="true" aria-label="Padrões e Frases da Subseção de Contratos">
          <div class="sg-expanded-topbar">
            <div class="sg-detail-kicker">Memória da Subseção de Contratos</div>
            <button type="button" class="sg-close-btn" aria-label="Fechar" onclick="window.SCONT_SIGADAER_HUB.closePatternsModal()">×</button>
          </div>
          <div class="sg-expanded-body">
            <div class="sg-patterns-head">
              <div class="sg-action-tabs">
                <button type="button" class="sg-action-tab ${tab === "patterns" ? "active" : ""}" onclick="window.SCONT_SIGADAER_HUB.setPatternsTab('patterns')">
                  Padrões Minerados (${sg.patterns.length})
                </button>
                <button type="button" class="sg-action-tab ${tab === "frases" ? "active" : ""}" onclick="window.SCONT_SIGADAER_HUB.setPatternsTab('frases')">
                  Frases Cadastradas (${sg.frases.length})
                </button>
              </div>
              <button type="button" class="ck-btn primary ${sg.mineBusy ? "is-busy" : ""}" ${sg.mineBusy ? "disabled" : ""} onclick="window.SCONT_SIGADAER_HUB.triggerMinePatterns()">
                ${sg.mineBusy ? "Atualizando Padrões…" : "Atualizar Padrões"}
              </button>
            </div>

            <input
              type="search"
              class="ck-input"
              placeholder="Filtrar padrões ou frases…"
              value="${esc(sg.patternsModal.q || "")}"
              oninput="window.SCONT_SIGADAER_HUB.setPatternsQuery(this.value)"
            />

            ${tab === "patterns" ? `
              <div class="sg-patterns-list">
                ${filteredPatterns.length ? filteredPatterns.map((p) => `
                  <div class="sg-pattern-row">
                    <div class="sg-pattern-top">
                      <strong>${esc(p.titulo)}</strong>
                      <div class="sg-pattern-tags">
                        <span class="sg-mini-tag">${esc(p.categoria)}</span>
                        <span class="sh-pill info">${esc(p.acao_padrao)}</span>
                        ${p.destinatario_padrao ? `<span class="sg-mini-tag">${esc(p.destinatario_padrao)}</span>` : ""}
                      </div>
                    </div>
                    <div class="sg-pattern-body">${esc(p.modelo_texto)}</div>
                  </div>`).join("") : `<div class="sh-muted-line">Nenhum padrão encontrado. Clique em <strong>Atualizar Padrões</strong> para minerar o histórico da Subseção de Contratos.</div>`}
              </div>` : `
              <div class="sg-patterns-list">
                ${filteredFrases.length ? filteredFrases.map((f) => `
                  <div class="sg-pattern-row">
                    <div class="sg-pattern-top">
                      <span class="sg-mini-tag">${esc(f.categoria || "geral")}</span>
                      <span class="sg-sec-meta">${esc(f.origem)} · ${f.uso_count || 1} uso(s)</span>
                    </div>
                    <div class="sg-pattern-body">${esc(f.texto)}</div>
                  </div>`).join("") : `<div class="sh-muted-line">Nenhuma frase encontrada.</div>`}
              </div>`}
          </div>
        </div>
      </div>
    `;
  }

  function renderBody() {
    return `
      <div class="sg-wrap">
        ${renderSessionBannerHTML()}
        ${renderToolbarHTML()}
        <div class="sg-queue-shell glass-card" id="sg-list-slot">
          ${renderListHTML()}
        </div>
        ${renderExpandedOverlayHTML()}
        ${renderPatternsModalHTML()}
      </div>
    `;
  }

  function render() {
    if (!sg.loaded && !sg.loading) loadAll(false);
    return `<div id="sigadaer-hub-root">${renderBody()}</div>`;
  }

  function updateListOnly() {
    if (!isCurrentTab()) return;
    const listSlot = document.getElementById("sg-list-slot");
    if (listSlot) listSlot.innerHTML = renderListHTML();
    else rerender();
  }

  function rerender() {
    if (!isCurrentTab()) return;
    const root = document.getElementById("sigadaer-hub-root");
    if (!root) return;
    const activeEl = document.activeElement;
    const keepId = activeEl && activeEl.id ? activeEl.id : "";
    const selStart = keepId && typeof activeEl.selectionStart === "number" ? activeEl.selectionStart : null;
    const expandedBody = document.getElementById("sg-expanded-body");
    const expandedScroll = expandedBody ? expandedBody.scrollTop : 0;

    root.innerHTML = renderBody();

    if (expandedScroll > 0) {
      const nextBody = document.getElementById("sg-expanded-body");
      if (nextBody) nextBody.scrollTop = expandedScroll;
    }
    if (keepId) {
      const el = document.getElementById(keepId);
      if (el) {
        el.focus();
        if (selStart !== null && typeof el.setSelectionRange === "function") {
          try { el.setSelectionRange(selStart, selStart); } catch (_) {}
        }
      }
    }
  }

  // ---- INTEGRACAO COM FICHA DO CONTRATO / PAG ----

  function getLinkedForContrato(numeroContrato, pag) {
    const num = String(numeroContrato || "").trim();
    const pagNorm = digits(pag);
    const hasPag = pagNorm.length >= 10;

    const docs = sg.docs.filter((d) => {
      if (num && d.contrato_id && String(d.contrato_id).trim() === num) return true;
      if (hasPag && d.nup_norm && d.nup_norm === pagNorm) return true;
      return false;
    });

    const processos = sg.processos.filter((p) => {
      if (num && p.contrato_id && String(p.contrato_id).trim() === num) return true;
      if (hasPag && p.nup_norm && p.nup_norm === pagNorm) return true;
      return false;
    });

    return { docs, processos };
  }

  function renderContractSectionHTML(numeroContrato, pag) {
    if (!sg.loaded && !sg.loading) loadAll(false);
    const { docs, processos } = getLinkedForContrato(numeroContrato, pag);
    const total = docs.length + processos.length;

    return `
      <div class="sh-detail-box mo-detail-stagger">
        <div class="sh-box-head">
          <span>Documentos SIGADAER vinculados (${total})</span>
          <span class="sh-muted-line">Match por contrato ou NUP do PAG</span>
        </div>
        ${total ? `
          <div class="sh-mini-list">
            ${processos.map((p) => `
              <div class="sh-mini-row info sg-ctt-row">
                <div class="sg-ctt-row-main" onclick="window.SCONT_SIGADAER_HUB.openItemFromContract('proc:${esc(p.proc_id)}')">
                  <strong>Processo (PA) · ${esc(p.nup || `#${p.proc_id}`)}</strong>
                  <div class="sg-ctt-row-sub">${esc(p.assunto || "Sem assunto")}</div>
                </div>
                <div class="sg-ctt-row-actions">
                  <a class="sh-pill" href="${esc(buildProcDeepLink(p))}" target="_blank" rel="noopener noreferrer" onclick="event.stopPropagation()">SIGADAER ↗</a>
                </div>
              </div>`).join("")}
            ${docs.slice(0, 14).map((d) => {
              const prazo = fmtPrazoBadge(d, getTriage(d.doc_id));
              return `
                <div class="sh-mini-row sg-ctt-row ${d.nao_lido ? "warn" : ""}">
                  <div class="sg-ctt-row-main" onclick="window.SCONT_SIGADAER_HUB.openItemFromContract('doc:${esc(d.doc_id)}')">
                    <strong>${esc(d.tipo || "Documento")} ${esc(d.numero || d.numero_sigad || `#${d.doc_id}`)}</strong>
                    <div class="sg-ctt-row-sub">
                      ${esc(d.assunto || "Sem assunto")}${d.data_documento ? ` · ${esc(d.data_documento)}` : ""}
                    </div>
                  </div>
                  <div class="sg-ctt-row-actions">
                    ${prazo ? `<span class="sh-pill ${prazo.cls}">${esc(prazo.text)}</span>` : ""}
                    <a class="sh-pill" href="${esc(buildDocDeepLink(d))}" target="_blank" rel="noopener noreferrer" onclick="event.stopPropagation()">SIGADAER ↗</a>
                  </div>
                </div>`;
            }).join("")}
          </div>` : `<div class="sh-muted-line">Nenhum documento ou processo SIGADAER vinculado a este contrato/PAG.</div>`}
      </div>
    `;
  }

  // ---- ACTIONS ----

  async function runAnalyzeDoc(docId, overrideAiMode) {
    const did = String(docId);
    const doc = sg.docs.find((d) => String(d.doc_id) === did)
      || (sg.remoteSearch.items || []).find((d) => String(d.doc_id) === did);
    if (!doc) return;
    const ui = ensureDocUi(doc);
    if (ui.analyzing) return;

    const aiMode = overrideAiMode || ui.aiMode || (isDocSensitive(doc) ? "local" : "cloud");
    ui.aiMode = aiMode;
    ui.analyzing = true;
    ui.aiError = null;
    ui.lastAiAction = "analyze_doc";
    rerender();

    const job = await enqueueSigadaer("analyze_doc", {
      doc_id: did,
      caixa: doc.caixa || "",
      deep_link: doc.deep_link || "",
      ai_mode: aiMode,
    }, {
      toastTitle: "Analisando documento SIGADAER",
      toastDetail: aiMode === "local" ? "Processando via IA Local (sem envio à nuvem)…" : "Consultando Gemini…",
    });

    if (job && job.id) {
      watchJob(job.id, { type: "analyze_doc", docId: did, aiMode });
    } else {
      ui.analyzing = false;
      rerender();
    }
  }

  async function runSuggestReply(docId, { comando, modo = "auto", tipoDoc = "" }, overrideAiMode) {
    const did = String(docId);
    const doc = sg.docs.find((d) => String(d.doc_id) === did)
      || (sg.remoteSearch.items || []).find((d) => String(d.doc_id) === did);
    if (!doc) return;
    const cmd = String(comando || "").trim();
    if (!cmd) {
      toast("Digite um comando para a IA gerar a sugestão.");
      return;
    }
    const ui = ensureDocUi(doc);
    if (ui.suggesting) return;

    const aiMode = overrideAiMode || ui.aiMode || (isDocSensitive(doc) ? "local" : "cloud");
    ui.aiMode = aiMode;
    ui.suggesting = true;
    ui.aiError = null;
    ui.lastAiAction = "suggest_reply";
    ui.lastSuggestArgs = { comando: cmd, modo, tipoDoc };
    rerender();

    const job = await enqueueSigadaer("suggest_reply", {
      doc_id: did,
      comando: cmd,
      modo,
      tipo_documento: tipoDoc,
      caixa: doc.caixa || "",
      deep_link: doc.deep_link || "",
      ai_mode: aiMode,
    }, {
      toastTitle: "Gerando sugestão SIGADAER",
      toastDetail: aiMode === "local" ? "Processando via IA Local (sem envio à nuvem)…" : "Consultando Gemini…",
    });

    if (job && job.id) {
      watchJob(job.id, { type: "suggest_reply", docId: did, aiMode });
    } else {
      ui.suggesting = false;
      rerender();
    }
  }

  async function runPreview(docId) {
    const did = String(docId);
    const doc = sg.docs.find((d) => String(d.doc_id) === did)
      || (sg.remoteSearch.items || []).find((d) => String(d.doc_id) === did);
    if (!doc) return;
    const ui = ensureDocUi(doc);
    const c = ui.composer;

    let action = "forward";
    let params = {};

    if (c.acao === "encaminhar") {
      if (!String(c.destinatario || "").trim()) {
        toast("Informe o destinatário antes de gerar a prévia de encaminhamento.");
        return;
      }
      action = "forward";
      params = {
        doc_id: did,
        destinatario: String(c.destinatario).trim(),
        tipo: c.tipoEnc || "Providência",
        prazo: c.prazo ? fmtIsoDateBr(c.prazo) : "",
        despacho: String(c.texto || "").trim(),
      };
    } else if (c.acao === "rascunho") {
      if (!String(c.assunto || "").trim()) {
        toast("Informe o assunto do rascunho.");
        return;
      }
      if (!String(c.texto || "").trim()) {
        toast("Informe o corpo do documento.");
        return;
      }
      action = "create_draft";
      params = {
        tipo: c.tipoDoc || "Despacho",
        assunto: String(c.assunto).trim(),
        nup: String(c.nup || doc.nup || "").trim(),
        corpo: String(c.texto).trim(),
        reply_to_doc_id: did,
      };
      if (c.htmlTinymce) params.corpo_html = c.htmlTinymce;
    } else if (c.acao === "resolver") {
      if (!String(c.texto || "").trim()) {
        toast("Informe o texto da providência para resolver a pendência.");
        return;
      }
      action = "resolve";
      params = { doc_id: did, providencia: String(c.texto).trim() };
    } else if (c.acao === "finalizar_analise") {
      if (!String(c.texto || "").trim()) {
        toast("Informe a conclusão da análise.");
        return;
      }
      action = "finalizar_analise";
      params = { doc_id: did, conclusao: String(c.texto).trim() };
    } else if (c.acao === "ciencia") {
      action = "batch_action";
      const targetCaixa = docBelongsToCaixa(doc, "CAIXA_ENTRADA")
        ? "CAIXA_ENTRADA"
        : (doc.caixa || "CAIXA_ENTRADA");
      params = {
        operation: "register_science",
        caixa: targetCaixa,
        doc_ids: [did],
      };
    }

    if (sg.sessionHealth?.funcao_ativa) {
      params.expected_funcao = sg.sessionHealth.funcao_ativa;
    }

    ui.exec = {
      stage: "dry_run_loading",
      dryRunJobId: "",
      executeJobId: "",
      action,
      summary: null,
      error: "",
    };
    rerender();

    const job = await enqueueSigadaer(action, params, {
      mode: "dry_run",
      toastTitle: "Gerando prévia no SIGADAER",
      toastDetail: "Validando dados em modo seguro (sem gravar)…",
    });

    if (job && job.id) {
      watchJob(job.id, { type: "write_dry_run", docId: did, action });
    } else {
      ui.exec.stage = "idle";
      rerender();
    }
  }

  async function confirmExecute(docId) {
    const did = String(docId);
    const doc = sg.docs.find((d) => String(d.doc_id) === did)
      || (sg.remoteSearch.items || []).find((d) => String(d.doc_id) === did);
    if (!doc || !sb()) return;
    const ui = ensureDocUi(doc);
    const dryRunJobId = ui.exec?.dryRunJobId;
    if (!dryRunJobId || ui.exec.stage !== "awaiting_approval") return;

    ui.exec = { ...ui.exec, stage: "executing", error: "" };
    rerender();

    try {
      const { data, error } = await sb().rpc("cockpit_approve_and_enqueue_execute", {
        p_dry_run_job_id: dryRunJobId,
      });
      if (error) throw error;
      const execJobId = data?.id || "";
      if (execJobId) {
        ui.exec.executeJobId = execJobId;
        watchJob(execJobId, { type: "write_execute", docId: did, action: ui.exec.action });
        toast("Execução autorizada no SIGADAER. Aguarde a confirmação…");
      } else {
        throw new Error("Não foi possível obter o identificador do job de execução.");
      }
    } catch (err) {
      ui.exec = {
        ...ui.exec,
        stage: "error",
        error: String(err?.message || err || "Falha ao autorizar execução no SIGADAER."),
      };
      rerender();
    }
  }

  // ---- PUBLIC API ----

  window.SCONT_SIGADAER_HUB = {
    init() {
      ensureTabMounted();
      bindGlobalEsc();
      loadAll(false);
      subscribeRealtime();
    },
    teardown() {
      if (sg.reloadTimer) { clearTimeout(sg.reloadTimer); sg.reloadTimer = null; }
      Object.values(sg.jobPollTimers).forEach((t) => clearTimeout(t));
      sg.jobPollTimers = {};
      if (sg.channel && sb()) {
        try { sb().removeChannel(sg.channel); } catch (_) {}
        sg.channel = null;
      }
      const btn = document.querySelector('.tab-btn[data-tab="sigadaer_hub"]');
      if (btn) btn.remove();
      const inner = document.querySelector(".tab-bar-inner");
      if (inner) inner.classList.remove("has-sigadaer-hub");
    },
    ensureTabMounted,
    reload: () => loadAll(true),
    render,
    rerender,
    getLinkedForContrato,
    renderContractSectionHTML,
    onJobUpdate(job) {
      if (!job || job.plugin !== "sigadaer") return;
      const st = String(job.status || "").toLowerCase();
      if (st === "completed" || st === "failed" || st === "cancelled" || st === "awaiting_approval") {
        handleJobFinished(job);
      }
    },
    setCaixa(caixaKey) {
      sg.caixa = caixaKey;
      sg.quickFilter = "all";
      sg.remoteSearch.active = false;
      sg.remoteSearch.error = "";
      sg.selectedKey = "";
      rerender();
    },
    setQuickFilter(mode) {
      sg.quickFilter = mode;
      rerender();
    },
    clickPendencia(chave) {
      sg.remoteSearch.active = false;
      sg.remoteSearch.error = "";
      if (chave === "novos_proc_nao_lidos") {
        sg.caixa = "PROCESSOS";
        sg.quickFilter = "all";
      } else if (chave === "subordinados_vencidos") {
        sg.caixa = "DOCUMENTOS_DO_SETOR";
        sg.quickFilter = "all";
      } else if (chave === "prazo_vencido") {
        sg.caixa = "CAIXA_ENTRADA";
        sg.quickFilter = sg.quickFilter === "vencido" ? "all" : "vencido";
      } else if (chave === "nao_lidos") {
        sg.caixa = "CAIXA_ENTRADA";
        sg.quickFilter = sg.quickFilter === "nao_lido" ? "all" : "nao_lido";
      } else if (chave === "expira_7_dias") {
        sg.caixa = "CAIXA_ENTRADA";
        sg.quickFilter = sg.quickFilter === "expira7" ? "all" : "expira7";
      }
      sg.selectedKey = "";
      rerender();
    },
    setQuery(val) {
      sg.q = String(val || "");
      updateListOnly();
    },
    selectItem(key) {
      sg.selectedKey = key;
      rerender();
    },
    closeExpandedCard() {
      sg.selectedKey = "";
      rerender();
    },
    openItemFromContract(key) {
      sg.selectedKey = key;
      sg.remoteSearch.active = false;
      if (key.startsWith("proc:")) {
        sg.caixa = "PROCESSOS";
      } else if (key.startsWith("doc:")) {
        const did = key.slice(4);
        const doc = sg.docs.find((d) => String(d.doc_id) === did);
        if (doc && doc.caixa && CAIXAS.some((c) => c.key === doc.caixa)) {
          sg.caixa = doc.caixa;
        }
      }
      if (host().switchTab) host().switchTab("sigadaer_hub");
    },
    openContrato(numeroContrato) {
      if (window.SCONT_SILOMS_HUB && typeof window.SCONT_SILOMS_HUB.openContrato === "function") {
        window.SCONT_SILOMS_HUB.openContrato(numeroContrato);
      }
    },
    setDocAiMode(docId, mode) {
      const doc = sg.docs.find((d) => String(d.doc_id) === String(docId)) || { doc_id: docId };
      const ui = ensureDocUi(doc);
      ui.aiMode = mode === "local" ? "local" : "cloud";
      ui.aiError = null;
      rerender();
    },
    analyzeDoc(docId) {
      return runAnalyzeDoc(docId);
    },
    runQuickChip(docId, chipId) {
      const chip = QUICK_CHIPS.find((c) => c.id === chipId);
      if (!chip) return;
      return runSuggestReply(docId, {
        comando: chip.comando,
        modo: chip.modo,
        tipoDoc: chip.tipoDoc,
      });
    },
    runFreeCommand(docId) {
      const doc = sg.docs.find((d) => String(d.doc_id) === String(docId)) || { doc_id: docId };
      const ui = ensureDocUi(doc);
      const inp = document.getElementById(`sg-cmd-input-${docId}`);
      const cmd = inp ? inp.value : ui.composer.comandoInput;
      ui.composer.comandoInput = cmd;
      return runSuggestReply(docId, { comando: cmd, modo: "auto" });
    },
    retryAiLocal(docId) {
      const doc = sg.docs.find((d) => String(d.doc_id) === String(docId)) || { doc_id: docId };
      const ui = ensureDocUi(doc);
      if (ui.lastAiAction === "suggest_reply" && ui.lastSuggestArgs) {
        return runSuggestReply(docId, ui.lastSuggestArgs, "local");
      }
      return runAnalyzeDoc(docId, "local");
    },
    useGeminiOnce(docId) {
      const doc = sg.docs.find((d) => String(d.doc_id) === String(docId)) || { doc_id: docId };
      if (isDocSensitive(doc)) {
        toast("Documento sigiloso ou pessoal não pode ser enviado ao Gemini.");
        return;
      }
      const ui = ensureDocUi(doc);
      if (ui.lastAiAction === "suggest_reply" && ui.lastSuggestArgs) {
        return runSuggestReply(docId, ui.lastSuggestArgs, "cloud");
      }
      return runAnalyzeDoc(docId, "cloud");
    },
    setComposerAction(docId, acao) {
      const doc = sg.docs.find((d) => String(d.doc_id) === String(docId)) || { doc_id: docId };
      const ui = ensureDocUi(doc);
      ui.composer.acao = normalizeAcaoKey(acao);
      ui.exec = { stage: "idle", dryRunJobId: "", executeJobId: "", action: "", summary: null, error: "" };
      rerender();
    },
    updateComposerField(docId, field, value) {
      const doc = sg.docs.find((d) => String(d.doc_id) === String(docId)) || { doc_id: docId };
      const ui = ensureDocUi(doc);
      ui.composer[field] = value;
      if (field === "texto") ui.composer.htmlTinymce = "";
    },
    toggleFrasesPicker(docId) {
      const doc = sg.docs.find((d) => String(d.doc_id) === String(docId)) || { doc_id: docId };
      const ui = ensureDocUi(doc);
      ui.frasesOpen = !ui.frasesOpen;
      rerender();
    },
    openFrasesPicker(docId) {
      const doc = sg.docs.find((d) => String(d.doc_id) === String(docId)) || { doc_id: docId };
      const ui = ensureDocUi(doc);
      ui.frasesOpen = true;
      rerender();
      const el = document.getElementById(`sg-frases-picker-${docId}`);
      if (el) el.scrollIntoView({ behavior: "smooth", block: "nearest" });
    },
    setDocFrasesQuery(docId, q) {
      const doc = sg.docs.find((d) => String(d.doc_id) === String(docId)) || { doc_id: docId };
      const ui = ensureDocUi(doc);
      ui.frasesQuery = String(q || "");
      rerender();
    },
    insertFrase(docId, fraseId) {
      const frase = sg.frases.find((f) => String(f.id) === String(fraseId));
      if (!frase) return;
      const doc = sg.docs.find((d) => String(d.doc_id) === String(docId)) || { doc_id: docId };
      const ui = ensureDocUi(doc);
      if (ui.composer.acao === "ciencia") ui.composer.acao = "encaminhar";
      const prev = String(ui.composer.texto || "").trim();
      ui.composer.texto = prev ? `${prev}\n${frase.texto}` : frase.texto;
      ui.composer.htmlTinymce = "";
      ui.frasesOpen = false;
      rerender();
      toast("Frase inserida no editor.");
    },
    runPreview,
    confirmExecute,
    resetExec(docId) {
      const doc = sg.docs.find((d) => String(d.doc_id) === String(docId)) || { doc_id: docId };
      const ui = ensureDocUi(doc);
      ui.exec = { stage: "idle", dryRunJobId: "", executeJobId: "", action: "", summary: null, error: "" };
      rerender();
    },
    openPatternsModal() {
      sg.patternsModal.open = true;
      rerender();
    },
    closePatternsModal() {
      sg.patternsModal.open = false;
      rerender();
    },
    setPatternsTab(tab) {
      sg.patternsModal.tab = tab === "frases" ? "frases" : "patterns";
      rerender();
    },
    setPatternsQuery(q) {
      sg.patternsModal.q = String(q || "");
      rerender();
    },
    async triggerTriageInbox() {
      if (sg.triageBusy) return;
      sg.triageBusy = true;
      rerender();
      const job = await enqueueSigadaer("triage_inbox", { limit: 15, force: false, ai_mode: "cloud" }, {
        toastTitle: "Analisando pendentes do SIGADAER",
        toastDetail: "Executando triagem inteligente na Caixa de Entrada…",
      });
      if (job && job.id) {
        watchJob(job.id, { type: "triage_inbox" });
      } else {
        sg.triageBusy = false;
        rerender();
      }
    },
    async triggerMinePatterns() {
      if (sg.mineBusy) return;
      sg.mineBusy = true;
      rerender();
      const job = await enqueueSigadaer("mine_patterns", { sample_size: 90 }, {
        toastTitle: "Atualizando padrões da Subseção de Contratos",
        toastDetail: "Minerando histórico de despachos e frases cadastradas…",
      });
      if (job && job.id) {
        watchJob(job.id, { type: "mine_patterns" });
      } else {
        sg.mineBusy = false;
        rerender();
      }
    },
    async triggerSync(scope = "fast") {
      if (sg.syncBusy) return;
      const scopeNorm = scope === "full" ? "full" : "fast";
      sg.syncBusy = scopeNorm;
      rerender();
      const job = await enqueueSigadaer("sync", { scope: scopeNorm }, {
        toastTitle: scopeNorm === "full" ? "Sincronizando todas as caixas SIGADAER" : "Atualização rápida do SIGADAER",
        toastDetail: "Consultando SIGADAER via estação da Base…",
      });
      if (job && job.id) {
        sg.syncJobId = job.id;
        watchJob(job.id, { type: "sync", scope: scopeNorm });
      } else {
        sg.syncBusy = "";
        rerender();
      }
    },
    async triggerRemoteSearch() {
      const q = String(sg.q || "").trim();
      if (!q) {
        toast("Digite um termo, NUP ou assunto para pesquisar no SIGADAER.");
        return;
      }
      sg.remoteSearch.loading = true;
      sg.remoteSearch.query = q;
      sg.remoteSearch.error = "";
      rerender();
      const job = await enqueueSigadaer("search", { query: q, mode: "textual" }, {
        toastTitle: "Pesquisando no SIGADAER",
        toastDetail: `Termo: "${q}"`,
      });
      if (job && job.id) {
        sg.remoteSearch.jobId = job.id;
        watchJob(job.id, { type: "search", query: q });
      } else {
        sg.remoteSearch.loading = false;
        rerender();
      }
    },
    clearRemoteSearch() {
      sg.remoteSearch = { active: false, loading: false, query: "", jobId: "", items: [], error: "" };
      rerender();
    },
    async loadDocDetail(docId) {
      const doc = sg.docs.find((d) => String(d.doc_id) === String(docId))
        || (sg.remoteSearch.items || []).find((d) => String(d.doc_id) === String(docId));
      if (!doc) return;
      if (docBelongsToCaixa(doc, "CAIXA_ENTRADA") && sg.sessionHealth?.registrar_ciencia_auto === true) {
        toast("Bloqueado: ciência automática está ligada no SIGADAER.");
        return;
      }
      sg.detailCache[docId] = { ...(sg.detailCache[docId] || {}), loading: true, error: "" };
      rerender();
      const job = await enqueueSigadaer("doc_detail", {
        doc_id: String(docId),
        caixa: doc.caixa || "",
        deep_link: doc.deep_link || "",
      }, {
        toastTitle: "Carregando detalhes do documento",
        toastDetail: `Consultando encaminhamentos do doc #${docId}…`,
      });
      if (job && job.id) {
        watchJob(job.id, { type: "doc_detail", docId: String(docId) });
      } else {
        sg.detailCache[docId] = { ...(sg.detailCache[docId] || {}), loading: false };
        rerender();
      }
    },
    async exportDocCsv(docId) {
      const doc = sg.docs.find((d) => String(d.doc_id) === String(docId))
        || (sg.remoteSearch.items || []).find((d) => String(d.doc_id) === String(docId));
      if (!doc) return;
      if (docBelongsToCaixa(doc, "CAIXA_ENTRADA") && sg.sessionHealth?.registrar_ciencia_auto === true) {
        toast("Bloqueado: ciência automática está ligada no SIGADAER.");
        return;
      }
      sg.exportState[docId] = { loading: true, url: "", filename: "", error: "" };
      rerender();
      const job = await enqueueSigadaer("export_csv", {
        doc_id: String(docId),
        caixa: doc.caixa || "",
        deep_link: doc.deep_link || "",
      }, {
        toastTitle: "Exportando CSV de encaminhamentos",
        toastDetail: `Gerando arquivo para o doc #${docId}…`,
      });
      if (job && job.id) {
        watchJob(job.id, { type: "export_csv", docId: String(docId) });
      } else {
        sg.exportState[docId] = { loading: false, url: "", filename: "", error: "" };
        rerender();
      }
    },
  };
})();
