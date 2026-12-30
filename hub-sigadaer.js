/* ============================================================================
 * SCONT HUB - MODULO SIGADAER (REDESIGN APPLE MAIL + LEMBRETES · IA HIBRIDA)
 * - Linguagem visual nativa macOS/iOS (porcelana, hairline 1px, SF Pro / system-ui)
 * - Header compacto (sessao, Analisar Pendentes, menu ... Action Sheet/Popover)
 * - Grade 2x2 estilo Apple Lembretes clicavel + controle segmentado + busca unica
 * - Mobile-first (lista acima da dobra) + Desktop Master-Detail (>= 1024px)
 * - Modais via Portal direto em document.body (z-index: 9999) + scroll lock
 * - Separacao real: Padroes Operacionais Minerados vs Frases de Despacho
 * - Roteamento hibrido de IA: Gemini (API do Hub) padrao + IA local opcional
 * ========================================================================== */
(function () {
  "use strict";

  const SIGADAER_BASE_URL = "https://sigadaer.basm.intraer:8444/sigad-basm";

  const CAIXAS = [
    { key: "CAIXA_ENTRADA", label: "Entrada", full: "Caixa de Entrada" },
    { key: "ACOMPANHAMENTOS", label: "Acomp.", full: "Acompanhamentos" },
    { key: "DOCUMENTOS_DO_SETOR", label: "Setor", full: "Documentos do Setor" },
    { key: "RASCUNHOS", label: "Rascunhos", full: "Rascunhos" },
    { key: "EXPEDIDOS", label: "Expedidos", full: "Expedidos" },
    { key: "PROCESSOS", label: "Processos", full: "Processos (PA)" },
  ];

  const SG_ICONS = {
    external: `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 3h6v6"/><path d="M10 14L21 3"/><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/></svg>`,
    check: `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="20 6 9 17 4 12"/></svg>`,
    link: `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/></svg>`,
    chevronRight: `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="9 18 15 12 9 6"/></svg>`,
    chevronDown: `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="6 9 12 15 18 9"/></svg>`,
    refresh: `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 12a9 9 0 1 1-2.64-6.36"/><polyline points="21 3 21 9 15 9"/></svg>`,
  };

  // Grade 2x2 estilo Apple Lembretes (4 indicadores principais clicaveis)
  const REMINDERS_CARDS = [
    {
      chave: "prazo_vencido",
      label: "Prazo vencido",
      tone: "red",
      icon: `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/></svg>`,
    },
    {
      chave: "nao_lidos",
      label: "Não lidos",
      tone: "blue",
      icon: `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round"><path d="M4 4h16a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2z"/><polyline points="22,6 12,13 2,6"/></svg>`,
    },
    {
      chave: "subordinados_vencidos",
      label: "Subordinados vencidos",
      tone: "orange",
      icon: `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round"><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/></svg>`,
    },
    {
      chave: "expira_7_dias",
      label: "Expira em 7 dias",
      tone: "amber",
      icon: `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg>`,
    },
  ];

  // Mapeamento completo de identificadores internos -> rotulos limpos
  const ORIGIN_LABELS = {
    sigadaer_nativo: "Nativo SIGADAER",
    minerado: "Minerado do histórico",
    manual: "Manual",
  };

  const CATEGORY_LABELS = {
    geral: "Geral",
    analise: "Análise",
    providencia: "Providência",
    conhecimento: "Conhecimento",
    prazo: "Prazo",
    juridico: "Jurídico",
    aditivo: "Aditivo",
    repactuacao: "Repactuação",
    fiscalizacao: "Fiscalização",
    pagamento: "Pagamento",
    licitacao: "Licitação",
    portaria: "Portaria",
    anulacao_ne: "Anulação de NE",
    rotina: "Rotina",
    ciencia: "Ciência",
    escalao_superior: "Escalão superior",
  };

  const ACTION_LABELS = {
    encaminhar: "Encaminhar",
    ciencia: "Registrar ciência",
  };

  const CAIXA_LABELS = {
    CAIXA_ENTRADA: "Entrada",
    ACOMPANHAMENTOS: "Acompanhamentos",
    DOCUMENTOS_DO_SETOR: "Setor",
    RASCUNHOS: "Rascunhos",
    EXPEDIDOS: "Expedidos",
    PROCESSOS: "Processos",
    DOCUMENTOS_PESSOAIS: "Pessoais",
  };

  // Atalhos rápidos para o texto do despacho em Encaminhar
  const QUICK_CHIPS_BY_ACTION = {
    encaminhar: [
      {
        id: "padrao",
        label: "Padrão sugerido",
        modo: "encaminhar",
        tipoDoc: "",
        comando: "Aplicar o padrão sugerido pela Subseção de Contratos para encaminhamento deste expediente.",
      },
      {
        id: "pompeo",
        label: "Sgt Pompeo (Jurídico)",
        modo: "encaminhar",
        tipoDoc: "",
        comando: "Encaminhar à Sgt Pompeo para análise jurídica, apuração ou termo aditivo conforme rotina da Subseção de Contratos.",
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
    ],
    ciencia: [],
  };

  const ENC_TYPES = ["Providência", "Análise", "Conhecimento"];

  const PRIORITY_META = {
    P0: { label: "Crítico", short: "P0", cls: "p0" },
    P1: { label: "Alto", short: "P1", cls: "p1" },
    P2: { label: "Médio", short: "P2", cls: "p2" },
    P3: { label: "Informativo", short: "P3", cls: "p3" },
  };

  const sg = {
    loaded: false,
    loading: false,
    updatedAt: null,
    docs: [],
    triageByDoc: {}, // doc_id -> sigadaer_triage row
    patterns: [],
    frases: [],
    recipients: [], // catálogo real de public.sigadaer_destinatarios
    recipientsBusy: false,
    pendencias: [],
    processos: [],
    sessionHealth: null, // { ok, reason, funcao_ativa, registrar_ciencia_auto, checked_at }
    localAi: null, // { available, provider, model, endpoint, reason, message }
    _lastAgentSig: "",
    _lastIsDesktop: null,
    _deferredRerender: false,
    pdfHeightByDoc: {},
    pdfRafByDoc: {},
    destAcOpenFor: "",
    localBridgeChecked: false,
    agentOnline: false,
    originFilter: "all", // all | sigadaer | zimbra_inst | zimbra_pessoal
    caixa: "CAIXA_ENTRADA",
    quickFilter: "all", // all | nao_lido | vencido | expira7
    mobileLevel: "home", // 'home' (Nível 1 Lembretes+Caixas) | 'list' (Nível 2)
    q: "",
    selectedKey: "", // "doc:<id>" | "proc:<id>"
    overflowOpen: false,
    syncBusy: "", // "" | "fast" | "full"
    syncJobId: "",
    loginBusy: false,
    loginJobId: "",
    localAgentId: "",
    localAgentProbedAt: 0,
    triageBusy: false,
    mineBusy: false,
    patternsModal: {
      open: false,
      tab: "patterns", // patterns | frases
      q: "",
    },
    refFetchState: {}, // "docId::refKey" -> { loading, error, data }
    pdfViewer: {}, // docId -> { mode: "pdf"|"text", page: 1, numPages: 0, zoom: 100, fallbackIframe: false, rendering: false }
    remoteSearch: {
      active: false,
      loading: false,
      query: "",
      jobId: "",
      items: [],
      error: "",
    },
    detailCache: {}, // doc_id -> { loading, error, encaminhamentos, anexos, expedicoes, loadedAt }
    docRawCache: {},
    docRawPending: {},
    exportState: {}, // doc_id -> { loading, url, filename, error }
    docUi: {}, // doc_id -> per-doc AI mode, composer, frases picker, exec state, localQueue
    pendingJobs: {}, // jobId -> { type, docId, scope, aiMode, ... }
    channel: null,
    reloadTimer: null,
    jobPollTimers: {},
    globalEventsBound: false,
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
  function isDesktopMasterDetail() {
    return typeof window !== "undefined" && window.innerWidth >= 1024;
  }
  function isMobileViewport() {
    return typeof window !== "undefined" && window.innerWidth < 1024;
  }
  function ic(name, size = 16) {
    return window.SCONT_ICONS ? window.SCONT_ICONS.icon(name, { size }) : "";
  }

  // ---- FORMATACAO LIMPA DE ROTULOS (SEM CHAVES TECNICAS) ----

  function humanizeFallback(raw) {
    const clean = String(raw || "").trim().replace(/_/g, " ");
    if (!clean) return "Geral";
    return clean.charAt(0).toUpperCase() + clean.slice(1).toLowerCase();
  }

  function fmtOriginLabel(val) {
    const k = String(val || "").trim().toLowerCase();
    return ORIGIN_LABELS[k] || humanizeFallback(k || "manual");
  }

  function fmtCategoryLabel(val) {
    const k = String(val || "").trim().toLowerCase();
    return CATEGORY_LABELS[k] || humanizeFallback(k || "geral");
  }

  function fmtActionLabel(val) {
    const k = String(val || "").trim().toLowerCase();
    return ACTION_LABELS[k] || humanizeFallback(k || "encaminhar");
  }

  function fmtCaixaLabel(val) {
    const k = String(val || "").trim().toUpperCase();
    return CAIXA_LABELS[k] || humanizeFallback(val);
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
      if (days < 0) return { cls: "err", text: `Vencido há ${Math.abs(days)}d`, sub: labelDate };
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

  function isLocalAiAvailable() {
    return !!(sg.localAi && sg.localAi.available === true && (sg.agentOnline || sg.localAi.source === "local_bridge"));
  }

  function classifyEngineFromModel(modeloUsado) {
    const m = norm(modeloUsado || "");
    if (!m) return { kind: "none", label: "Sem análise IA" };
    if (m.includes("determinist") || m.includes("regra")) return { kind: "det", label: "Triagem automática" };
    if (m.includes("ollama") || m.includes("local") || m.includes("openai_local") || m.includes("qwen") || m.includes("llama") || m.includes("gemma") || m.includes("mistral")) {
      return { kind: "local", label: `IA Local` };
    }
    if (m.includes("gemini")) return { kind: "cloud", label: "Gemini" };
    return { kind: "cloud", label: "Gemini" };
  }

  function normalizeAcaoKey(acao) {
    const a = norm(acao || "");
    if (a === "ciencia" || a === "register_science") return "ciencia";
    return "encaminhar";
  }

  function addBusinessDaysIso(days, fromDate) {
    const n = parseInt(String(days || ""), 10);
    if (!Number.isFinite(n) || n <= 0) return "";
    const cur = fromDate ? new Date(fromDate.getTime()) : new Date();
    cur.setHours(12, 0, 0, 0);
    let added = 0;
    while (added < n) {
      cur.setDate(cur.getDate() + 1);
      const dow = cur.getDay();
      if (dow !== 0 && dow !== 6) added += 1;
    }
    const y = cur.getFullYear();
    const m = String(cur.getMonth() + 1).padStart(2, "0");
    const d = String(cur.getDate()).padStart(2, "0");
    return `${y}-${m}-${d}`;
  }

  // ---- SEPARACAO REAL: PADROES OPERACIONAIS MINERADOS VS FRASES CADASTRADAS ----

  function inferOperationalPatternFromMinedFrase(f) {
    const txt = String(f.texto || "").trim();
    const tn = norm(txt);
    let titulo = "Tramitação recorrente";
    let gatilho = "Expediente administrativo";
    let destino = "Equipe da Subseção de Contratos";
    let acao = "encaminhar";
    let categoria = String(f.categoria || "geral").toLowerCase();

    if (/aprovacao|assinatura|publicacao/.test(tn)) {
      titulo = "Submissão para aprovação e assinatura";
      gatilho = "Minuta ou expediente pronto";
      destino = "Chefia / Escalão Superior";
      acao = "encaminhar";
      categoria = "escalao_superior";
    } else if (/apreciacao/.test(tn)) {
      titulo = "Envio para apreciação superior";
      gatilho = "Análise técnica concluída";
      destino = "Chefia imediata";
      acao = "encaminhar";
      categoria = "analise";
    } else if (/aditivo|revisao|matriz sindical|mjr|prorrogacao|parecer|juridic/.test(tn)) {
      titulo = "Alteração contratual ou orientação jurídica";
      gatilho = "Aditivo, prorrogação ou revisão";
      destino = "Sgt Pompeo (Jurídico/Aditivos)";
      acao = "encaminhar";
      categoria = "juridico";
    } else if (/credenciamento|manual|parceria|procedimento/.test(tn)) {
      titulo = "Orientação normativa e procedimentos";
      gatilho = "Norma ou atualização de rotina";
      destino = "Equipe da Subseção de Contratos";
      acao = "encaminhar";
      categoria = "rotina";
    } else if (/pesquisa|prazo dado|prazo/.test(tn)) {
      titulo = "Atendimento com prazo definido";
      gatilho = "Demanda com prazo";
      destino = "Setor ou militar responsável";
      acao = "encaminhar";
      categoria = "prazo";
    } else if (/fiscal|ateste|medicao|contrato/.test(tn)) {
      titulo = "Acompanhamento com fiscalização";
      gatilho = "Execução contratual";
      destino = "Fiscal do Contrato";
      acao = "encaminhar";
      categoria = "fiscalizacao";
    } else if (/conhecimento/.test(tn)) {
      titulo = "Ciência e acompanhamento interno";
      gatilho = "Comunicado ou informativo";
      destino = "Sgt Aguiar (Rotina)";
      acao = "encaminhar";
      categoria = "conhecimento";
    } else {
      titulo = `Padrão de ${fmtCategoryLabel(categoria)}`;
      gatilho = fmtCategoryLabel(categoria);
      destino = "Sgt Aguiar (Rotina)";
      acao = "encaminhar";
    }

    return {
      slug: `mined-${f.id}`,
      titulo,
      gatilho_resumo: gatilho,
      categoria,
      acao_padrao: acao,
      destinatario_padrao: destino,
      modelo_texto: txt,
      origem: "minerado",
      uso_count: Number(f.uso_count || 1),
      confianca: null,
      _derivedFromFrase: true,
    };
  }

  function getFrasesCadastradas() {
    // Apenas frases de despacho (Nativo SIGADAER e Manual); nunca mistura itens 'minerado'
    return sg.frases.filter((f) => String(f.origem || "").toLowerCase() !== "minerado");
  }

  function getPadroesMinerados() {
    const out = [];
    const seenText = new Set();

    for (const p of sg.patterns) {
      const gat = p.gatilhos && typeof p.gatilhos === "object" ? p.gatilhos : {};
      const gatParts = []
        .concat(Array.isArray(gat.tipos) ? gat.tipos : [])
        .concat(Array.isArray(gat.palavras_chave) ? gat.palavras_chave.slice(0, 3) : []);
      const normTxt = norm(p.modelo_texto || "");
      if (normTxt) seenText.add(normTxt);
      out.push({
        slug: p.slug,
        titulo: p.titulo || "Padrão operacional",
        gatilho_resumo: gatParts.length ? gatParts.slice(0, 3).join(", ") : fmtCategoryLabel(p.categoria),
        categoria: p.categoria || "rotina",
        acao_padrao: p.acao_padrao || "encaminhar",
        destinatario_padrao: p.destinatario_padrao || "",
        modelo_texto: p.modelo_texto || "",
        origem: "minerado",
        uso_count: Array.isArray(p.exemplos_doc_ids) ? p.exemplos_doc_ids.length : 0,
        confianca: p.confianca,
      });
    }

    // Classifica itens com origem 'minerado' da tabela sigadaer_frases como Padroes Operacionais Minerados
    const minedFromFrases = sg.frases.filter((f) => String(f.origem || "").toLowerCase() === "minerado");
    for (const f of minedFromFrases) {
      const nt = norm(f.texto || "");
      if (nt && seenText.has(nt)) continue;
      if (nt) seenText.add(nt);
      out.push(inferOperationalPatternFromMinedFrase(f));
    }

    return out;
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

  function resolveLinkedEvent(doc, ctt) {
    const events = window.SCONT_EVENTOS?.getEvents?.() || [];
    if (!events.length || !doc) return null;
    const docKeys = [doc.numero_sigad, doc.numero, doc.doc_id]
      .map((v) => String(v || "").trim().toUpperCase())
      .filter(Boolean);
    const docDigits = [doc.numero_sigad, doc.doc_id]
      .map((v) => digits(v))
      .filter((d) => d.length >= 4);

    // 1. Vínculo explícito por sigad_oficio
    const direct = events.find((ev) => {
      const ref = String(ev.sigad_oficio || "").trim().toUpperCase();
      if (!ref) return false;
      if (docKeys.some((k) => ref === k || ref.includes(k))) return true;
      const refDigits = digits(ref);
      return refDigits.length >= 4 && docDigits.includes(refDigits);
    });
    if (direct) return direct;

    // 2. Vínculo por contrato (prioriza rito ativo)
    const cttNum = String(ctt?.numero_contrato || "").trim().toUpperCase();
    if (cttNum) {
      const byCtt = events.filter((ev) => String(ev.numero_contrato || "").trim().toUpperCase() === cttNum);
      if (byCtt.length) {
        return byCtt.find((ev) => ev.status === "ativo") || byCtt[0];
      }
    }
    return null;
  }

  function getCandidateEventsForDoc(doc, ctt) {
    const events = window.SCONT_EVENTOS?.getEvents?.() || [];
    if (!events.length) return [];
    const active = events.filter((ev) => ev.status === "ativo");
    const cttNum = String(ctt?.numero_contrato || "").trim().toUpperCase();
    if (cttNum) {
      return active.filter((ev) => String(ev.numero_contrato || "").trim().toUpperCase() === cttNum);
    }
    const haystack = `${doc?.assunto || ""} ${doc?.resumo_ia || ""} ${doc?.nup || ""}`.toUpperCase();
    return active.filter((ev) => {
      const evNum = String(ev.numero_contrato || "").trim().toUpperCase();
      const evNup = String(ev.nup_pag || "").trim().toUpperCase();
      return (evNum && haystack.includes(evNum)) || (evNup && haystack.includes(evNup));
    });
  }

  function formatEventRitoLabel(evRow) {
    if (!evRow) return "";
    const meta = window.SCONT_EVENTOS?.RITO_META?.[evRow.tipo_rito];
    return evRow.subtipo || meta?.shortLabel || "Rito Contratual";
  }

  function ensureDocUi(doc) {
    const did = String(doc.doc_id);
    const triage = getTriage(did);
    if (!sg.docUi[did]) {
      const sensitive = isDocSensitive(doc);
      sg.docUi[did] = {
        useLocalAi: sensitive,
        analyzing: false,
        suggesting: false,
        localQueued: false,
        localQueueJobId: "",
        lastAiAction: "",
        lastSuggestArgs: null,
        aiError: null,
        frasesOpen: false,
        frasesQuery: "",
        detailsOpen: false,
        ritoPickerOpen: false,
        ritoLinking: false,
        composer: {
          initialized: false,
          acao: normalizeAcaoKey(triage?.acao_recomendada || "encaminhar"),
          destinatario: triage?.destinatario_sugerido || "",
          tipoEnc: triage?.tipo_enc_sugerido || "Providência",
          prazoDiasUteis: "",
          prazo: "",
          texto: triage?.texto_sugerido || "",
          justificativa: triage?.merito_motivo || "",
          modeloUsado: triage?.modelo_usado || "",
          comandoInput: "",
        },
        exec: {
          stage: "idle",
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
    if (triage.destinatario_sugerido) c.destinatario = triage.destinatario_sugerido;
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
        if (sa !== sbScore) return sbScore - sa;

        const pa = effectivePrazoIso(a, ta);
        const pb = effectivePrazoIso(b, tb);
        if (pa && !pb) return -1;
        if (!pa && pb) return 1;
        if (pa && pb && pa !== pb) return String(pa).localeCompare(String(pb));

        const ua = a.nao_lido ? 1 : 0;
        const ub = b.nao_lido ? 1 : 0;
        if (ua !== ub) return ub - ua;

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
      if (sg.quickFilter === "nao_lido") {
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

  function hydrateDocCacheFromDb(doc) {
    if (!doc || !doc.doc_id) return null;
    const did = String(doc.doc_id);
    const raw = (doc.raw && typeof doc.raw === "object") ? doc.raw : {};
    const prev = sg.detailCache[did] || {};
    const next = { ...prev };
    if (!next.conteudo_texto && typeof raw.conteudo_texto === "string" && raw.conteudo_texto.trim()) {
      next.conteudo_texto = raw.conteudo_texto;
    }
    if ((!Array.isArray(next.anexos) || !next.anexos.length) && Array.isArray(raw.anexos) && raw.anexos.length) {
      next.anexos = raw.anexos;
    }
    if ((!Array.isArray(next.expedicoes) || !next.expedicoes.length) && Array.isArray(raw.expedicoes) && raw.expedicoes.length) {
      next.expedicoes = raw.expedicoes;
    }
    if (!next.pdfStoragePath && typeof raw.pdf_storage_path === "string" && raw.pdf_storage_path.trim()) {
      next.pdfStoragePath = raw.pdf_storage_path.trim();
    }
    if (!next.pdfSizeBytes && raw.pdf_size_bytes) {
      next.pdfSizeBytes = Number(raw.pdf_size_bytes || 0);
    }
    sg.detailCache[did] = next;
    return next;
  }

  async function ensureDocRaw(docOrId) {
    const did = String(typeof docOrId === "object" && docOrId ? docOrId.doc_id : (docOrId || "")).trim();
    if (!did || !sb()) return null;
    const doc = typeof docOrId === "object" && docOrId
      ? docOrId
      : (sg.docs.find((d) => String(d.doc_id) === did)
        || (sg.remoteSearch.items || []).find((d) => String(d.doc_id) === did));
    if (doc?.raw && typeof doc.raw === "object") {
      sg.docRawCache[did] = doc.raw;
      return doc.raw;
    }
    if (Object.prototype.hasOwnProperty.call(sg.docRawCache, did)) {
      const cached = sg.docRawCache[did] || {};
      if (doc) doc.raw = cached;
      return cached;
    }
    if (sg.docRawPending[did]) return sg.docRawPending[did];
    sg.docRawPending[did] = (async () => {
      try {
        const { data, error } = await sb()
          .from("sigadaer_docs")
          .select("doc_id,raw")
          .eq("doc_id", did)
          .maybeSingle();
        if (error) throw error;
        const raw = (data && data.raw && typeof data.raw === "object") ? data.raw : {};
        sg.docRawCache[did] = raw;
        const targets = [doc, ...(sg.docs || []), ...((sg.remoteSearch && sg.remoteSearch.items) || [])]
          .filter(Boolean)
          .filter((x) => String(x.doc_id) === did);
        targets.forEach((x) => { x.raw = raw; });
        return raw;
      } catch (err) {
        console.warn("[hub-sigadaer] ensureDocRaw:", err);
        return {};
      } finally {
        delete sg.docRawPending[did];
      }
    })();
    return sg.docRawPending[did];
  }

  function prefetchDocRaw(docOrId) {
    const did = String(typeof docOrId === "object" && docOrId ? docOrId.doc_id : (docOrId || "")).trim();
    if (!did) return;
    const doc = typeof docOrId === "object" && docOrId
      ? docOrId
      : (sg.docs.find((d) => String(d.doc_id) === did)
        || (sg.remoteSearch.items || []).find((d) => String(d.doc_id) === did));
    if (doc?.raw && typeof doc.raw === "object") {
      sg.docRawCache[did] = doc.raw;
      return;
    }
    if (Object.prototype.hasOwnProperty.call(sg.docRawCache, did)) {
      if (doc) doc.raw = sg.docRawCache[did] || {};
      return;
    }
    if (sg.docRawPending[did]) return;
    ensureDocRaw(doc || did).then((raw) => {
      if (!raw) return;
      const target = sg.docs.find((d) => String(d.doc_id) === did) || doc;
      if (target) hydrateDocCacheFromDb(target);
      if (String(sg.selectedKey || "") === `doc:${did}` && isCurrentTab()) rerender();
    });
  }

  async function trySignCachedStoragePdf(did, doc) {
    if (!sb() || !did) return "";
    const explicitPath = (doc?.raw && typeof doc.raw === "object" && doc.raw.pdf_storage_path)
      ? String(doc.raw.pdf_storage_path).trim()
      : "";
    const storagePath = explicitPath || `sigadaer/previews/${did}.pdf`;
    try {
      const { data, error } = await sb().storage.from("cockpit-files").createSignedUrl(storagePath, 600);
      if (error || !data?.signedUrl) return "";
      if (explicitPath) return data.signedUrl;
      const head = await fetch(data.signedUrl, { method: "HEAD", mode: "cors" });
      if (!head.ok) return "";
      return data.signedUrl;
    } catch (_) {
      return "";
    }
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

  async function probeLocalBridgeSilent() {
    // Telemetria de IA local e sessão já chega via tabela cockpit_agent_status do Supabase;
    // não sondar 127.0.0.1:8765 no navegador evita erros CORS/ERR_FAILED no console.
    sg.localBridgeChecked = true;
  }

  async function detectLocalAgentForSigadaer(force = false) {
    if (sg.localAgentId) return sg.localAgentId;
    const now = Date.now();
    if (!force && sg.localAgentProbedAt && (now - sg.localAgentProbedAt) < 15000) return "";
    sg.localAgentProbedAt = now;
    try {
      const ctrl = new AbortController();
      const t = setTimeout(() => ctrl.abort(), 800);
      const res = await fetch("http://127.0.0.1:8765/health", { signal: ctrl.signal, cache: "no-store" });
      clearTimeout(t);
      if (res.ok) {
        const data = await res.json();
        if (data && data.ok && data.agent_id) {
          sg.localAgentId = String(data.agent_id).trim();
          return sg.localAgentId;
        }
      }
    } catch (_) {}
    return "";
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
        ${window.SCONT_ICONS ? window.SCONT_ICONS.icon("tab-sigadaer", { size: 21 }) : '<svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round"><path d="M22 2 11 13"/><polygon points="22 2 15 22 11 13 2 9 22 2"/></svg>'}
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
      const [docsRes, triageRes, patRes, frasesRes, pendRes, procRes, agentRes, recRes] = await Promise.all([
        sb().from("sigadaer_docs").select("doc_id,caixa,caixas,numero,numero_sigad,nup,nup_norm,contrato_id,tipo,om_origem,assunto,autor,data_documento,ultima_acao,prazo,prazo_date,estado,ultimo_enc,marcadores,nao_lido,deep_link,encaminhamentos,finalidade_tramite,acoes_disponiveis,updated_at").order("updated_at", { ascending: false }).limit(2000),
        sb().from("sigadaer_triage").select("*").order("score_prioridade", { ascending: false }).limit(2000),
        sb().from("sigadaer_patterns").select("*").eq("ativo", true).order("categoria", { ascending: true }).order("confianca", { ascending: false }).limit(200),
        sb().from("sigadaer_frases").select("*").eq("ativo", true).order("uso_count", { ascending: false }).limit(300),
        sb().from("sigadaer_pendencias").select("*").order("chave", { ascending: true }),
        sb().from("sigadaer_processos").select("*").order("updated_at", { ascending: false }).limit(1000),
        sb().from("cockpit_agent_status").select("agent_id,status,last_heartbeat_at,session_health").order("last_heartbeat_at", { ascending: false }).limit(6),
        sb().from("sigadaer_destinatarios").select("chave,value,label,text,sigla,descricao,shortcut_group,shortcut_order").order("shortcut_order", { ascending: true }).order("label", { ascending: true }).limit(2000),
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
      if (!recRes.error && Array.isArray(recRes.data)) sg.recipients = recRes.data;
      if (!agentRes.error && Array.isArray(agentRes.data)) {
        const extracted = extractAgentTelemetry(agentRes.data);
        sg.agentOnline = extracted.online;
        if (extracted.health) sg.sessionHealth = extracted.health;
        if (extracted.localAi) sg.localAi = extracted.localAi;
        sg._lastAgentSig = JSON.stringify({ o: sg.agentOnline, h: sg.sessionHealth?.ok, f: sg.sessionHealth?.funcao_ativa, l: sg.localAi?.available });
      }

      sg.loaded = true;
      sg.updatedAt = new Date().toISOString();
      updateTabBadge();
      if (isDesktopMasterDetail() && !sg.selectedKey) {
        const firstList = getFilteredItems();
        if (firstList.length > 0) {
          const first = firstList[0];
          const firstKey = sg.caixa === "PROCESSOS" && !sg.remoteSearch.active
            ? `proc:${first.proc_id}`
            : `doc:${first.doc_id}`;
          sg.selectedKey = firstKey;
          if (firstKey.startsWith("doc:")) {
            hydrateDocCacheFromDb(first);
            prefetchDocRaw(first);
          }
        }
      }
      if (!window.__SCONT_HYDRATING) {
        rerender();
        if (host().ui?.tab === "siloms_hub" && window.SCONT_SILOMS_HUB?.rerender) {
          window.SCONT_SILOMS_HUB.rerender();
        }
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
      .on("postgres_changes", { event: "*", schema: "public", table: "sigadaer_docs" }, ({eventType,new:row,old}) => {
        if (eventType === "DELETE") {
          sg.docs = sg.docs.filter(d => d.doc_id !== old.doc_id);
          updateSigadaerTabBadge();
          rerender();
        } else window.SCONT_SIGADAER_HUB.onRealtimeDocChange(row);
      })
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
      .on("postgres_changes", { event: "*", schema: "public", table: "sigadaer_patterns" }, () => scheduleReload(350))
      .on("postgres_changes", { event: "*", schema: "public", table: "sigadaer_frases" }, () => scheduleReload(350))
      .on("postgres_changes", { event: "*", schema: "public", table: "sigadaer_pendencias" }, () => scheduleReload(300))
      .on("postgres_changes", { event: "*", schema: "public", table: "sigadaer_processos" }, () => scheduleReload(350))
      .on("postgres_changes", { event: "*", schema: "public", table: "sigadaer_destinatarios" }, () => loadRecipientsCatalog())
      .on("postgres_changes", { event: "*", schema: "public", table: "cockpit_agent_status" }, (payload) => {
        const rec = payload?.new;
        if (!rec) return;
        const nextHealth = rec.session_health?.sigadaer || sg.sessionHealth;
        const nextLai = rec.local_ai || rec.session_health?.local_ai || rec.session_health?.sigadaer?.local_ai || sg.localAi;
        const nextOnline = rec.session_health?.sigadaer ? true : sg.agentOnline;
        const sig = JSON.stringify({ o: nextOnline, h: nextHealth?.ok, f: nextHealth?.funcao_ativa, l: nextLai?.available });
        sg.sessionHealth = nextHealth;
        sg.localAi = nextLai;
        sg.agentOnline = nextOnline;
        if (sig !== sg._lastAgentSig) {
          sg._lastAgentSig = sig;
          rerender();
        }
      });
    window.scontWatch(sg,"channel",subscribeRealtime,{sigadaer_docs:row => window.SCONT_SIGADAER_HUB.onRealtimeDocChange(row)});
  }

  function bindGlobalEvents() {
    if (sg.globalEventsBound) return;
    sg.globalEventsBound = true;
    document.addEventListener("keydown", (ev) => {
      if (ev.key !== "Escape" || window.SCONT_OVERLAYS) return;
      if (!isCurrentTab()) return;
      if (sg.overflowOpen) {
        sg.overflowOpen = false;
        rerender();
      } else if (sg.patternsModal.open) {
        sg.patternsModal.open = false;
        rerender();
      } else if (sg.selectedKey && !isDesktopMasterDetail()) {
        sg.selectedKey = "";
        rerender();
      }
    });
    document.addEventListener("click", (ev) => {
      if (sg.destAcOpenFor && (!ev.target || !ev.target.closest || !ev.target.closest(".sg-ac-wrap"))) {
        const prevDid = sg.destAcOpenFor;
        sg.destAcOpenFor = "";
        const dd = document.getElementById(`sg-dest-dropdown-${prevDid}`);
        if (dd) dd.style.display = "none";
      }
      if (!sg.overflowOpen || isMobileViewport()) return;
      const wrap = ev.target && ev.target.closest ? ev.target.closest(".sg-more-wrap") : null;
      if (!wrap) {
        sg.overflowOpen = false;
        rerender();
      }
    });
    sg._lastIsDesktop = isDesktopMasterDetail();
    window.addEventListener("resize", () => {
      const nowDesk = isDesktopMasterDetail();
      if (nowDesk === sg._lastIsDesktop) return;
      sg._lastIsDesktop = nowDesk;
      if (isCurrentTab()) rerender();
    });
    document.addEventListener("focusout", () => {
      if (!sg._deferredRerender) return;
      setTimeout(() => {
        if (!sg._deferredRerender) return;
        const ae = document.activeElement;
        if (ae && ae.closest && ae.closest(".sg-actions-card")) return;
        sg._deferredRerender = false;
        rerender();
      }, 120);
    });
  }

  // ---- MOTOR GEMINI DO HUB (DISPONIVEL EM QUALQUER DISPOSITIVO) ----

  async function callHubGeminiJson(mode, context) {
    const cfg = window.SCONT_CONFIG || {};
    if (!sb() || !cfg.SUPABASE_URL) throw new Error("Configuração da API do Hub indisponível.");
    const sessRes = await sb().auth.getSession();
    const token = sessRes?.data?.session?.access_token;
    if (!token) throw new Error("Sessão autenticada indisponível.");
    const resp = await fetch(`${cfg.SUPABASE_URL}/functions/v1/cockpit-ai`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Authorization": `Bearer ${token}`,
        "apikey": cfg.SUPABASE_ANON_KEY || "",
      },
      body: JSON.stringify({ mode, context }),
    });
    const text = await resp.text();
    let parsed = {};
    try { parsed = JSON.parse(text); } catch (_) { parsed = { raw: text }; }
    if (!resp.ok) throw new Error(parsed.error || `Gemini HTTP ${resp.status}`);
    return parsed;
  }

  async function callHubGeminiTextStream(context) {
    const cfg = window.SCONT_CONFIG || {};
    if (!sb() || !cfg.SUPABASE_URL) throw new Error("Configuração da API do Hub indisponível.");
    const sessRes = await sb().auth.getSession();
    const token = sessRes?.data?.session?.access_token;
    if (!token) throw new Error("Sessão autenticada indisponível.");
    const resp = await fetch(`${cfg.SUPABASE_URL}/functions/v1/cockpit-ai`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Authorization": `Bearer ${token}`,
        "apikey": cfg.SUPABASE_ANON_KEY || "",
      },
      body: JSON.stringify({ mode: "stream_despacho", context }),
    });
    if (!resp.ok) {
      const errTxt = await resp.text();
      throw new Error(errTxt.slice(0, 200) || `Gemini HTTP ${resp.status}`);
    }
    const raw = await resp.text();
    let out = "";
    for (const line of raw.split("\n")) {
      const trimmed = line.trim();
      if (!trimmed.startsWith("data:")) continue;
      const payload = trimmed.slice(5).trim();
      if (!payload || payload === "[DONE]") continue;
      try {
        const obj = JSON.parse(payload);
        const parts = obj?.candidates?.[0]?.content?.parts || [];
        for (const pt of parts) {
          if (pt && typeof pt.text === "string") out += pt.text;
        }
      } catch (_) {}
    }
    return out.trim();
  }

  function buildSigadaerHubAiContext(doc, extra = {}) {
    const ctt = resolveLinkedContrato(doc);
    const encs = Array.isArray(doc.encaminhamentos) ? doc.encaminhamentos.slice(-5) : [];
    return {
      origem: "SIGADAER",
      documento: {
        doc_id: doc.doc_id,
        tipo: doc.tipo || "Documento",
        numero: doc.numero || doc.numero_sigad || "",
        nup: doc.nup || "",
        assunto: doc.assunto || "",
        om_origem: doc.om_origem || "",
        autor: doc.autor || "",
        data_documento: doc.data_documento || "",
        prazo: doc.prazo || doc.prazo_date || "",
        ultima_acao: doc.ultima_acao || "",
        marcadores: doc.marcadores || [],
      },
      contrato_siloms: ctt ? {
        numero_contrato: ctt.numero_contrato,
        empresa: ctt.empresa || "",
        vigencia_fim: ctt.vigencia_fim || "",
        objeto: String(ctt.objeto || "").slice(0, 220),
      } : null,
      encaminhamentos_recentes: encs.map((e) => ({
        de_ao: e.de_ao || "",
        data: e.data || "",
        despacho: String(e.despacho || "").slice(0, 200),
      })),
      ...extra,
    };
  }

  async function analyzeDocViaHubGemini(doc, extraContext = "") {
    const did = String(doc.doc_id);
    const cache = sg.detailCache[did] || {};
    const textoIntegral = String(cache.conteudo_texto || "").trim();
    const ctx = buildSigadaerHubAiContext(doc, {
      texto_integral: textoIntegral,
      contexto_adicional_operador: extraContext || "",
    });
    const res = await callHubGeminiJson("analisar_sigadaer", ctx);
    const hasFull = res.texto_integral_disponivel === true;
    const synthTriage = {
      doc_id: did,
      prioridade: ["P0", "P1", "P2", "P3"].includes(res.prioridade) ? res.prioridade : "P1",
      score_prioridade: Number(res.score_prioridade || 68),
      prazo_efetivo: res.prazo_efetivo || doc.prazo_date || null,
      resumo_curto: res.resumo_curto || "Texto integral indisponível — análise limitada aos metadados.",
      merito_motivo: res.merito_motivo || "",
      pontos_atencao: Array.isArray(res.pontos_atencao) ? res.pontos_atencao : [],
      referencias_detectadas: Array.isArray(res.referencias_detectadas) ? res.referencias_detectadas : [],
      texto_integral_disponivel: hasFull,
      acao_recomendada: normalizeAcaoKey(res.acao_recomendada || "encaminhar"),
      destinatario_sugerido: res.destinatario_sugerido || "",
      tipo_enc_sugerido: res.tipo_enc_sugerido || "Análise",
      tipo_doc_sugerido: res.tipo_doc_sugerido || "",
      texto_sugerido: res.texto_sugerido || "",
      analisado_ia: true,
      modelo_usado: hasFull ? "Gemini (Hub)" : "guardrail:metadata_only",
      updated_at: new Date().toISOString(),
    };
    sg.triageByDoc[did] = synthTriage;
    applyTriageToComposer(did, synthTriage);
    return synthTriage;
  }

  async function suggestReplyViaHubGemini(doc, { comando, modo, tipoDoc }) {
    const did = String(doc.doc_id);
    const cache = sg.detailCache[did] || {};
    const ctx = buildSigadaerHubAiContext(doc, {
      comando_chefe: comando,
      modo_desejado: modo,
      tipo_documento: tipoDoc || "",
      texto_integral: String(cache.conteudo_texto || "").trim(),
    });
    const res = await callHubGeminiJson("sugerir_sigadaer", ctx);
    return {
      acao: res.acao ? normalizeAcaoKey(res.acao) : (modo && modo !== "auto" ? normalizeAcaoKey(modo) : "encaminhar"),
      destinatario: res.destinatario || "",
      tipo_encaminhamento: res.tipo_encaminhamento || "",
      tipo_documento: res.tipo_documento || tipoDoc || "Despacho",
      assunto_sugerido: res.assunto_sugerido || doc.assunto || "",
      texto_sugerido: res.texto_sugerido || "Encaminho para análise e providências pertinentes no âmbito da Subseção de Contratos.",
      justificativa: res.justificativa || "",
      modelo_usado: "Gemini (Hub)",
    };
  }

  // ---- FILA DE JOBS NO SUPABASE ----

  async function enqueueSigadaer(action, params, opts = {}) {
    const mode = opts.mode || "read_only";
    const finalParams = { ...(params || {}) };
    if (!finalParams.preferred_agent_id && sg.localAgentId) {
      finalParams.preferred_agent_id = sg.localAgentId;
    }
    if (window.SCONT_COCKPIT && typeof window.SCONT_COCKPIT.enqueueSigadaerJob === "function") {
      return window.SCONT_COCKPIT.enqueueSigadaerJob(action, finalParams, { ...opts, mode });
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
        .insert({ created_by: uid, plugin: "sigadaer", action, mode, params: finalParams })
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
      const maxAttempts = sg.pendingJobs[jobId]?.type === "login" ? 180 : 120;
      if (attempts < maxAttempts && sg.pendingJobs[jobId]) {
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
        message: summary?.local_ai_status?.message || summary?.message || errMsg || "Serviço de IA local indisponível neste computador.",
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

  async function handleJobFinished(job) {
    if (!job || !job.id) return;
    const meta = sg.pendingJobs[job.id];
    if (sg.jobPollTimers[job.id]) {
      clearTimeout(sg.jobPollTimers[job.id]);
      delete sg.jobPollTimers[job.id];
    }
    delete sg.pendingJobs[job.id];

    const st = String(job.status || "").toLowerCase();
    // Jobs read_only e dry_run gravam o retorno em preview_summary / preview_items no Supabase;
    // jobs execute gravam em result_summary / result_items.
    const summary = (job.result_summary && typeof job.result_summary === "object" && Object.keys(job.result_summary).length > 0)
      ? job.result_summary
      : ((job.preview_summary && typeof job.preview_summary === "object") ? job.preview_summary : {});
    const items = (Array.isArray(job.result_items) && job.result_items.length > 0)
      ? job.result_items
      : (Array.isArray(job.preview_items) ? job.preview_items : []);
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

    if ((meta && meta.type === "login") || (job.plugin === "sigadaer" && job.action === "auth")) {
      if (meta && meta.type === "login") {
        delete sg.pendingJobs[job.id];
        sg.loginBusy = false;
        sg.loginJobId = "";
      }
      const modalOwnsAuth = Boolean(window.SCONT_COCKPIT && typeof window.SCONT_COCKPIT.isSigadaerAuthModalOpen === "function" && window.SCONT_COCKPIT.isSigadaerAuthModalOpen());
      if (ok) {
        sg.sessionHealth = {
          ...(sg.sessionHealth || {}),
          ok: true,
          reason: null,
          funcao_ativa: summary.funcao_ativa || sg.sessionHealth?.funcao_ativa || "",
          registrar_ciencia_auto: typeof summary.registrar_ciencia_auto === "boolean"
            ? summary.registrar_ciencia_auto
            : sg.sessionHealth?.registrar_ciencia_auto,
        };
        rerender();
        if (!modalOwnsAuth) {
          toast("Sessão SIGADAER renovada. Atualizando os expedientes…");
          window.setTimeout(() => window.SCONT_SIGADAER_HUB?.triggerSync?.("fast"), 250);
        }
      } else {
        if (!modalOwnsAuth) {
          toast(st === "cancelled"
            ? "Login no SIGADAER cancelado."
            : "Não foi possível concluir o login no SIGADAER. Tente novamente.");
        }
        rerender();
      }
      return;
    }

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
        await loadAll(true);
        const padroesCount = getPadroesMinerados().length;
        const frasesCount = getFrasesCadastradas().length;
        toast(`Memória atualizada: ${padroesCount} padrão(ões) minerado(s) e ${frasesCount} frase(s).`);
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
      if (ok && summary.triage) {
        ui.analyzing = false;
        ui.aiError = null;
        ui.localQueued = false;
        sg.triageByDoc[did] = summary.triage;
        applyTriageToComposer(did, summary.triage);
        toast(`Análise concluída.`);
        rerender();
        return;
      }
      // Se estava em modo Gemini (cloud) e o agente falhou, usa API Gemini direta do Hub
      if (meta.aiMode !== "local" && !isDocSensitive(doc)) {
        try {
          await analyzeDocViaHubGemini(doc);
          ui.analyzing = false;
          ui.aiError = null;
          toast("Análise concluída via Gemini do Hub.");
          rerender();
          return;
        } catch (hubErr) {
          ui.analyzing = false;
          ui.aiError = {
            code: "AI_ERROR",
            message: String(hubErr.message || errMsg || "Não foi possível analisar o documento."),
            cloudSent: true,
          };
          rerender();
          return;
        }
      }
      ui.analyzing = false;
      const pErr = parsePrivacyError(summary, errMsg);
      ui.aiError = pErr || {
        code: "AI_ERROR",
        message: errMsg || "Não foi possível analisar o documento.",
        detail: "",
        cloudSent: meta.aiMode !== "local",
        localAiStatus: null,
      };
      rerender();
      return;
    }

    if (meta.type === "suggest_reply") {
      const did = String(meta.docId);
      const doc = sg.docs.find((d) => String(d.doc_id) === did) || { doc_id: did };
      const ui = ensureDocUi(doc);
      if (ok) {
        ui.suggesting = false;
        ui.aiError = null;
        ui.localQueued = false;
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
        rerender();
        return;
      }
      if (meta.aiMode !== "local" && !isDocSensitive(doc) && ui.lastSuggestArgs) {
        try {
          const sug = await suggestReplyViaHubGemini(doc, ui.lastSuggestArgs);
          ui.suggesting = false;
          ui.aiError = null;
          const c = ui.composer;
          c.acao = sug.acao || c.acao;
          c.tipoDoc = sug.tipo_documento || c.tipoDoc;
          c.texto = sug.texto_sugerido || c.texto;
          c.justificativa = sug.justificativa || "";
          c.modeloUsado = sug.modelo_usado || "Gemini (Hub)";
          c.initialized = true;
          toast("Sugestão gerada via Gemini do Hub.");
          rerender();
          return;
        } catch (hubErr) {
          ui.suggesting = false;
          ui.aiError = {
            code: "AI_ERROR",
            message: String(hubErr.message || errMsg || "Não foi possível gerar a sugestão."),
            cloudSent: true,
          };
          rerender();
          return;
        }
      }
      ui.suggesting = false;
      const pErr = parsePrivacyError(summary, errMsg);
      ui.aiError = pErr || {
        code: "AI_ERROR",
        message: errMsg || "Não foi possível gerar a sugestão.",
        detail: "",
        cloudSent: meta.aiMode !== "local",
        localAiStatus: null,
      };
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
        toast(`Acervo SIGADAER: ${items.length} documento(s) encontrado(s).`);
      } else {
        sg.remoteSearch.error = errMsg || "Não foi possível pesquisar no acervo do SIGADAER.";
      }
      rerender();
      return;
    }

    if (meta.type === "doc_detail") {
      const did = meta.docId;
      if (ok) {
        const acoes = Array.isArray(summary.acoes_disponiveis) ? summary.acoes_disponiveis : [];
        const fin = String(summary.finalidade_tramite || "");
        sg.detailCache[did] = {
          ...(sg.detailCache[did] || {}),
          loading: false,
          error: "",
          encaminhamentos: items,
          anexos: Array.isArray(summary.anexos) ? summary.anexos : [],
          expedicoes: Array.isArray(summary.expedicoes) ? summary.expedicoes : [],
          acoes_disponiveis: acoes,
          finalidade_tramite: fin,
          loadedAt: new Date().toISOString(),
        };
        const idx = sg.docs.findIndex((d) => String(d.doc_id) === String(did));
        if (idx >= 0) {
          sg.docs[idx] = {
            ...sg.docs[idx],
            encaminhamentos: items,
            acoes_disponiveis: acoes.length ? acoes : sg.docs[idx].acoes_disponiveis,
            finalidade_tramite: fin || sg.docs[idx].finalidade_tramite,
          };
        }
        toast(`Item re-sincronizado (${items.length} encaminhamento(s)${fin ? ` · ${fin}` : ""}).`);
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

    if (meta.type === "fetch_doc_pdf") {
      const did = String(meta.docId);
      if (ok) {
        const prev = sg.detailCache[did] || {};
        sg.detailCache[did] = {
          ...prev,
          loading: false,
          pdfLoading: false,
          pdfError: "",
          pdfUrl: summary.pdf_url || prev.pdfUrl || "",
          pdfSizeBytes: Number(summary.pdf_size_bytes || prev.pdfSizeBytes || 0),
          conteudo_texto: summary.conteudo_texto || prev.conteudo_texto || "",
          encaminhamentos: items.length ? items : (prev.encaminhamentos || []),
          anexos: Array.isArray(summary.anexos) ? summary.anexos : (prev.anexos || []),
          acoes_disponiveis: Array.isArray(summary.acoes_disponiveis) ? summary.acoes_disponiveis : (prev.acoes_disponiveis || []),
          finalidade_tramite: summary.finalidade_tramite || prev.finalidade_tramite || "",
          loadedAt: new Date().toISOString(),
        };
        const idx = sg.docs.findIndex((d) => String(d.doc_id) === did);
        if (idx >= 0 && items.length) {
          sg.docs[idx] = { ...sg.docs[idx], encaminhamentos: items };
        }
        const vs = ensurePdfViewerState(did);
        vs.page = 1;
        vs.numPages = 0;
        vs.fallbackIframe = false;
        const keepText = meta.preferredMode === "text" || vs.mode === "text";
        if (keepText && String(sg.detailCache[did].conteudo_texto || "").trim()) {
          vs.mode = "text";
        } else {
          vs.mode = sg.detailCache[did].pdfUrl ? "pdf" : "text";
        }
        pdfDocInstances.delete(did);
      } else {
        sg.detailCache[did] = {
          ...(sg.detailCache[did] || {}),
          pdfLoading: false,
          pdfError: errMsg || "Não foi possível carregar o PDF do ofício. Tente novamente.",
        };
      }
      rerender();
      if (ok && sg.detailCache[did]?.pdfUrl && ensurePdfViewerState(did).mode === "pdf") {
        scheduleRenderPdfCanvas(did);
      }
      return;
    }

    if (meta.type === "fetch_reference") {
      const k = meta.refStateKey;
      if (ok) {
        sg.refFetchState[k] = { loading: false, error: "", data: summary };
        toast(`Contexto de "${summary.numero || meta.query}" anexado. Clique em Reanalisar.`);
      } else {
        sg.refFetchState[k] = { loading: false, error: errMsg || "Referência não localizada.", data: null };
        toast(errMsg || "Não foi possível puxar a referência no SIGADAER.");
      }
      rerender();
      return;
    }

    if (meta.type === "sync_recipients") {
      sg.recipientsBusy = false;
      if (ok) {
        await loadRecipientsCatalog();
        const total = summary.total ?? sg.recipients.length;
        toast(`Banco de destinatários do SIGADAER atualizado (${total} caixas/usuários).`);
      } else {
        toast(errMsg || "Falha ao sincronizar destinatários do SIGADAER.");
      }
      if (sg.destAcOpenFor) {
        const dd = document.getElementById(`sg-dest-dropdown-${sg.destAcOpenFor}`);
        if (dd) {
          dd.innerHTML = buildRecipientsDropdownInnerHTML(
            sg.destAcOpenFor,
            sg.docUi[sg.destAcOpenFor]?.composer?.destinatario || ""
          );
        }
      }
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

  // ---- RENDERING: PROPOSTA 2 PURA (APPLE MAIL + LEMBRETES) ----

  function isSigadaerSessionUnavailable() {
    const sh = sg.sessionHealth;
    if (!sh || sh.ok === true) return false;
    return sh.ok === false || ["session_expired", "cdp_unavailable", "sigadaer_tab_not_found"].includes(sh.reason);
  }

  function renderSessionBannerHTML() {
    if (!isSigadaerSessionUnavailable()) return "";
    return `
      <div class="sg-session-alert sg-session-banner" role="alert">
        <div class="sg-session-banner-copy">
          <strong>Sua sessão do SIGADAER precisa ser renovada.</strong>
          <span>Entre com suas credenciais no formulário do Hub para renovar sua sessão individual. Após confirmar, a sincronização continua automaticamente.</span>
        </div>
        <button type="button" class="sg-primary-btn sm sg-session-login-btn" onclick="window.SCONT_SIGADAER_HUB.triggerSigadaerLogin()">
          Fazer login no SIGADAER
        </button>
      </div>`;
  }

  function renderCompactHeaderHTML() {
    const sh = sg.sessionHealth;
    const isExpired = isSigadaerSessionUnavailable();
    const pendingAi = getPendingAiCount();

    let sessCls = "neutral";
    let sessLabel = "Sessão não verificada";
    if (isExpired) {
      sessCls = "err";
      sessLabel = "Sessão expirada";
    } else if (sh && sh.ok) {
      sessCls = "ok";
      sessLabel = "Sessão ativa";
    }

    const desktopPopover = sg.overflowOpen && !isMobileViewport() ? `
      <div class="sg-popover" role="menu" aria-label="Mais ações SIGADAER">
        <button type="button" class="sg-popover-item" role="menuitem" onclick="window.SCONT_SIGADAER_HUB.triggerSigadaerLogin()">
          <span>Renovar sessão</span>
        </button>
        <button type="button" class="sg-popover-item" role="menuitem" onclick="window.SCONT_SIGADAER_HUB.openPatternsModal()">
          <span>Padrões e Frases</span>
        </button>
        <div class="sg-popover-sep"></div>
        <button type="button" class="sg-popover-item" role="menuitem" ${sg.syncBusy ? "disabled" : ""} onclick="window.SCONT_SIGADAER_HUB.triggerSync('fast')">
          <span>${sg.syncBusy === "fast" ? "Atualizando…" : "Atualizar Rápido"}</span>
        </button>
        <button type="button" class="sg-popover-item" role="menuitem" ${sg.syncBusy ? "disabled" : ""} onclick="window.SCONT_SIGADAER_HUB.triggerSync('full')">
          <span>${sg.syncBusy === "full" ? "Sincronizando…" : "Sincronizar Tudo"}</span>
        </button>
      </div>` : "";

    return `
      <header class="sg-topbar">
        <div class="sg-topbar-left">
          <h2 class="sg-title">SIGADAER</h2>
          <span class="sg-sess-dot-pill ${sessCls}" title="${esc(sh?.funcao_ativa || sessLabel)}">
            <span class="sg-dot"></span>
            <span>${esc(sessLabel)}</span>
          </span>
        </div>
        <div class="sg-topbar-right">
          <a class="sg-ghost-link" href="${esc(`${SIGADAER_BASE_URL}/caixa/CAIXA_ENTRADA/`)}" target="_blank" rel="noopener noreferrer" title="Abrir SIGADAER completo em nova aba">
            Abrir SIGADAER ↗
          </a>
          <button type="button" class="sg-primary-btn ${sg.triageBusy ? "is-busy" : ""}" ${sg.triageBusy ? "disabled" : ""} onclick="window.SCONT_SIGADAER_HUB.triggerTriageInbox()">
            ${sg.triageBusy ? "Analisando…" : `Analisar Pendentes${pendingAi > 0 ? ` (${pendingAi})` : ""}`}
          </button>
          <div class="sg-more-wrap">
            <button type="button" class="sg-more-btn" aria-label="Mais ações" aria-haspopup="menu" aria-expanded="${sg.overflowOpen ? "true" : "false"}" onclick="window.SCONT_SIGADAER_HUB.toggleOverflowMenu()">
              <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><circle cx="5" cy="12" r="2"/><circle cx="12" cy="12" r="2"/><circle cx="19" cy="12" r="2"/></svg>
            </button>
            ${desktopPopover}
          </div>
        </div>
      </header>
      ${renderSessionBannerHTML()}
    `;
  }

  function renderRemindersGridHTML() {
    const byKey = new Map(sg.pendencias.map((p) => [p.chave, p]));
    return `
      <section class="sg-reminders-grid" aria-label="Resumo rápido SIGADAER">
        ${REMINDERS_CARDS.map((card) => {
          const row = byKey.get(card.chave);
          const qty = Number(row?.quantidade || 0);
          const isActive =
            (card.chave === "prazo_vencido" && sg.caixa === "CAIXA_ENTRADA" && sg.quickFilter === "vencido") ||
            (card.chave === "nao_lidos" && sg.caixa === "CAIXA_ENTRADA" && sg.quickFilter === "nao_lido") ||
            (card.chave === "subordinados_vencidos" && sg.caixa === "DOCUMENTOS_DO_SETOR") ||
            (card.chave === "expira_7_dias" && sg.caixa === "CAIXA_ENTRADA" && sg.quickFilter === "expira7");
          return `
            <button type="button" class="sg-rem-card tone-${card.tone} ${isActive ? "is-active" : ""}" aria-pressed="${isActive ? "true" : "false"}" onclick="window.SCONT_SIGADAER_HUB.clickPendencia('${card.chave}')">
              <div class="sg-rem-top">
                <span class="sg-rem-icon tone-${card.tone}">${card.icon}</span>
                <span class="sg-rem-count tabular">${qty}</span>
              </div>
              <div class="sg-rem-label">${esc(card.label)}</div>
            </button>`;
        }).join("")}
      </section>
    `;
  }

  function renderSegmentedControlHTML() {
    return `
      <nav class="sg-segmented" role="tablist" aria-label="Caixas SIGADAER">
        ${CAIXAS.map((cx) => {
          const active = !sg.remoteSearch.active && sg.caixa === cx.key;
          const count = getCaixaCount(cx.key);
          return `
            <button type="button" role="tab" aria-selected="${active ? "true" : "false"}" class="sg-seg-btn ${active ? "active" : ""}" onclick="window.SCONT_SIGADAER_HUB.setCaixa('${cx.key}')">
              <span class="sg-seg-label">${esc(cx.label)}</span>
              ${count > 0 ? `<span class="sg-seg-count tabular">${count}</span>` : ""}
            </button>`;
        }).join("")}
      </nav>
    `;
  }

  function renderUnifiedSearchHTML() {
    const qEsc = esc(sg.q);
    const hasQuery = String(sg.q || "").trim().length > 0;
    return `
      <div class="sg-search-wrap">
        <div class="sg-search-field">
          <svg class="sg-search-ico" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>
          <input
            id="sg-search-input"
            type="search"
            class="sg-search-input"
            placeholder="Buscar NUP, assunto, origem ou contrato…"
            value="${qEsc}"
            oninput="window.SCONT_SIGADAER_HUB.setQuery(this.value)"
            onkeydown="if(event.key==='Enter'){event.preventDefault();window.SCONT_SIGADAER_HUB.triggerRemoteSearch();}"
          />
          <span class="sg-search-inline-slot" id="sg-search-inline-slot">
            ${hasQuery ? `
              <button type="button" class="sg-search-acervo-btn" ${sg.remoteSearch.loading ? "disabled" : ""} onclick="window.SCONT_SIGADAER_HUB.triggerRemoteSearch()">
                ${sg.remoteSearch.loading ? "Buscando…" : "Buscar no acervo ↵"}
              </button>` : ""}
          </span>
        </div>

        ${sg.remoteSearch.active || sg.remoteSearch.error ? `
          <div class="sg-remote-banner ${sg.remoteSearch.error ? "is-err" : ""}">
            <span>
              ${sg.remoteSearch.error
                ? esc(sg.remoteSearch.error)
                : `Acervo completo: <strong>${sg.remoteSearch.items.length}</strong> resultado(s) para "${esc(sg.remoteSearch.query)}"`}
            </span>
            <button type="button" class="sg-ghost-link" onclick="window.SCONT_SIGADAER_HUB.clearRemoteSearch()">Voltar</button>
          </div>` : ""}
      </div>
    `;
  }

  function renderPriorityPillHTML(triage) {
    if (!triage || !triage.prioridade) return "";
    const pm = PRIORITY_META[triage.prioridade] || PRIORITY_META.P3;
    return `<span class="sg-prio-pill ${pm.cls}">${esc(pm.short)}</span>`;
  }

  function renderOriginFilterBarHTML() {
    const zmHub = window.SCONT_ZIMBRA_HUB || null;
    const sigCount = getCaixaCount(sg.caixa);
    const instCount = zmHub && typeof zmHub.getUnifiedMessages === "function"
      ? zmHub.getUnifiedMessages({ origin: "zimbra_inst" }).length
      : 0;
    const persCount = zmHub && typeof zmHub.getUnifiedMessages === "function"
      ? zmHub.getUnifiedMessages({ origin: "zimbra_pessoal" }).length
      : 0;
    const allCount = sigCount + (zmHub && typeof zmHub.getUnifiedMessages === "function"
      ? zmHub.getUnifiedMessages({ origin: "all" }).length
      : 0);

    const pills = [
      { key: "all", label: "Todos", count: allCount },
      { key: "sigadaer", label: "SIGADAER", count: sigCount },
      { key: "zimbra_inst", label: "Zimbra Inst.", count: instCount },
      { key: "zimbra_pessoal", label: "Zimbra Pessoal", count: persCount },
    ];

    return `
      <div class="sg-origin-bar" role="tablist" aria-label="Filtrar por origem">
        ${pills.map((p) => `
          <button
            type="button"
            role="tab"
            aria-selected="${sg.originFilter === p.key ? "true" : "false"}"
            class="sg-origin-pill ${sg.originFilter === p.key ? "active" : ""}"
            onclick="window.SCONT_SIGADAER_HUB.setOriginFilter('${p.key}')"
          >
            <span>${esc(p.label)}</span>
            <span class="sg-origin-count tabular">${p.count}</span>
          </button>`).join("")}
      </div>
    `;
  }

  function renderUnifiedZimbraRowHTML(msg) {
    const zmHub = window.SCONT_ZIMBRA_HUB;
    const key = `zimbra:${msg.id}`;
    const active = sg.selectedKey === key;
    const read = zmHub?.isMessageRead ? zmHub.isMessageRead(msg) : true;
    const sender = zmHub?.formatSenderDisplay ? zmHub.formatSenderDisplay(msg) : (msg.from_name || msg.from_email || "Remetente");
    const relTime = zmHub?.formatRelativeTime ? zmHub.formatRelativeTime(msg.received_at) : "";
    const snippet = String(msg.ai_summary || msg.body_snippet || "").trim();
    const badge = zmHub?.getAccountBadge ? zmHub.getAccountBadge(msg) : { label: "Zimbra Inst.", cls: "inst" };
    const badgeCls = badge.cls === "pers" ? "zimbra-pers" : "zimbra-inst";

    return `
      <button type="button" class="sg-mail-row ${active ? "is-selected" : ""} ${!read ? "is-unread" : ""}" onclick="window.SCONT_SIGADAER_HUB.selectItem('${esc(key)}')">
        <div class="sg-mail-gutter">
          ${!read ? `<span class="sg-unread-dot" aria-label="Não lido"></span>` : ""}
        </div>
        <div class="sg-mail-content">
          <div class="sg-mail-line1">
            <span class="sg-mail-sender">${esc(sender)}</span>
            <span class="sg-mail-right">
              ${relTime ? `<span class="sg-mail-date tabular">${esc(relTime)}</span>` : ""}
              <span class="sg-mail-chev" aria-hidden="true">›</span>
            </span>
          </div>
          <div class="sg-mail-subject">${esc(msg.subject || "Sem assunto")}</div>
          ${snippet ? `<div class="sg-mail-snippet">${zmHub?.formatSnippet?.(snippet) ?? esc(snippet)}</div>` : ""}
          <div class="sg-mail-foot">
            <span class="sg-origin-badge ${badgeCls}">${esc(badge.label)}</span>
          </div>
        </div>
      </button>`;
  }

  function renderListHTML() {
    const sigItems = getFilteredItems();

    if (!sg.loaded && sg.loading) {
      return `<div class="sg-empty-state">Carregando expedientes do SIGADAER…</div>`;
    }
    if (!sigItems.length) {
      return `
        <div class="sg-empty-state">
          <div class="sg-empty-title">Nenhum expediente encontrado</div>
          <div class="sg-empty-sub">
            ${sg.q
              ? `Sem resultados locais para "${esc(sg.q)}". Pressione <strong>Enter</strong> para consultar o acervo SIGADAER.`
              : (sg.quickFilter !== "all"
                ? `Nenhum expediente corresponde ao filtro ativo. <button type="button" class="sg-ghost-link" onclick="window.SCONT_SIGADAER_HUB.clearQuickFilter()">Limpar filtro</button>`
                : "Nenhum expediente sincronizado nesta caixa.")}
          </div>
        </div>`;
    }

    const chunks = [];

    if (sigItems.length) {
      if (sg.caixa === "PROCESSOS" && !sg.remoteSearch.active) {
        chunks.push(sigItems.map((p) => {
          const key = `proc:${p.proc_id}`;
          const active = sg.selectedKey === key;
          return `
            <button type="button" class="sg-mail-row ${active ? "is-selected" : ""}" data-sg-id="${esc(key)}" onclick="window.SCONT_SIGADAER_HUB.selectItem('${esc(key)}')">
              <div class="sg-mail-gutter"></div>
              <div class="sg-mail-content">
                <div class="sg-mail-line1">
                  <span class="sg-mail-sender">Processo (PA) · <span class="tabular">${esc(p.nup || `#${p.proc_id}`)}</span></span>
                  <span class="sg-mail-right">
                    ${p.om_origem ? `<span class="sg-mail-date">${esc(p.om_origem)}</span>` : ""}
                    <span class="sg-mail-chev" aria-hidden="true">›</span>
                  </span>
                </div>
                <div class="sg-mail-subject">${esc(p.assunto || "Sem assunto informado")}</div>
                <div class="sg-mail-foot">
                  <span class="sg-origin-badge sigadaer">SIGADAER</span>
                </div>
              </div>
            </button>`;
        }).join(""));
      } else {
        chunks.push(sigItems.map((d) => {
          const key = `doc:${d.doc_id}`;
          const active = sg.selectedKey === key;
          const triage = getTriage(d.doc_id);
          const prazo = fmtPrazoBadge(d, triage);
          const senderLabel = [d.om_origem, d.tipo].filter(Boolean).join(" · ") || "SIGADAER";
          const numLabel = d.numero || d.numero_sigad || `#${d.doc_id}`;

          return `
            <button type="button" class="sg-mail-row ${active ? "is-selected" : ""} ${d.nao_lido ? "is-unread" : ""}" data-sg-id="${esc(key)}" onclick="window.SCONT_SIGADAER_HUB.selectItem('${esc(key)}')">
              <div class="sg-mail-gutter">
                ${d.nao_lido ? `<span class="sg-unread-dot" aria-label="Não lido"></span>` : ""}
              </div>
              <div class="sg-mail-content">
                <div class="sg-mail-line1">
                  <span class="sg-mail-sender">${esc(senderLabel)} <span class="sg-mail-num tabular">${esc(numLabel)}</span></span>
                  <span class="sg-mail-right">
                    ${d.data_documento ? `<span class="sg-mail-date tabular">${esc(d.data_documento)}</span>` : ""}
                    <span class="sg-mail-chev" aria-hidden="true">›</span>
                  </span>
                </div>
                <div class="sg-mail-subject">${esc(d.assunto || "Sem assunto informado")}</div>
                ${triage?.resumo_curto
                  ? `<div class="sg-mail-snippet">${esc(triage.resumo_curto)}</div>`
                  : (d.ultima_acao ? `<div class="sg-mail-snippet">${esc(d.ultima_acao)}</div>` : "")}
                <div class="sg-mail-foot">
                  <span class="sg-origin-badge sigadaer">SIGADAER</span>
                  ${prazo ? `<span class="sg-prazo-pill ${prazo.cls}">${esc(prazo.text)}</span>` : ""}
                </div>
              </div>
            </button>`;
        }).join(""));
      }
    }

    return chunks.join("");
  }

  // ---- PAINEL DE LEITURA E ACOES (DETAIL PANE / MOBILE SHEET) ----

  function renderLocalAiFeedbackHTML(doc, ui) {
    const sensitive = isDocSensitive(doc);
    const localReady = isLocalAiAvailable();
    const did = String(doc.doc_id);

    if (ui.localQueued) {
      return `
        <div class="sg-ai-notice is-queued">
          <strong>Enfileirado para IA local.</strong>
          <span>Será processado automaticamente assim que o serviço de IA local estiver disponível. Nenhum dado foi enviado para a nuvem.</span>
        </div>`;
    }

    if (ui.useLocalAi && !localReady) {
      const reasonText = !sg.agentOnline
        ? "O serviço de IA local está offline no momento."
        : (sg.localAi?.message || "Nenhum serviço de IA local detectado neste computador.");
      return `
        <div class="sg-ai-notice is-warn" role="status">
          <div class="sg-ai-notice-title">IA local indisponível no momento</div>
          <div class="sg-ai-notice-msg">${esc(reasonText)} Nenhum dado do documento será enviado para a nuvem enquanto esta opção estiver ativa.</div>
          <div class="sg-ai-notice-actions">
            <button type="button" class="sg-primary-btn sm" onclick="window.SCONT_SIGADAER_HUB.queueForLocalAi('${esc(did)}')">
              Enfileirar para IA local
            </button>
            <button type="button" class="sg-secondary-btn sm" onclick="window.SCONT_SIGADAER_HUB.openFrasesPicker('${esc(did)}')">
              Frases Cadastradas
            </button>
            ${!sensitive ? `
              <button type="button" class="sg-ghost-link" onclick="window.SCONT_SIGADAER_HUB.setDocLocalAi('${esc(did)}', false)">
                Usar Gemini (Padrão)
              </button>` : ""}
          </div>
        </div>`;
    }

    if (ui.aiError) {
      return `
        <div class="sg-ai-notice is-warn" role="alert">
          <div class="sg-ai-notice-title">Não foi possível concluir a análise</div>
          <div class="sg-ai-notice-msg">${esc(ui.aiError.message)}</div>
          <div class="sg-ai-notice-actions">
            <button type="button" class="sg-secondary-btn sm" onclick="window.SCONT_SIGADAER_HUB.analyzeDoc('${esc(did)}')">
              Tentar novamente
            </button>
            <button type="button" class="sg-secondary-btn sm" onclick="window.SCONT_SIGADAER_HUB.openFrasesPicker('${esc(did)}')">
              Frases Cadastradas
            </button>
          </div>
        </div>`;
    }

    return "";
  }

  // ---- HELPERS DE DEDUPLICAÇÃO ----

  function getDocAcoesDisponiveis(doc) {
    const did = String(doc?.doc_id || "");
    const cached = sg.detailCache[did]?.acoes_disponiveis;
    if (Array.isArray(cached) && cached.length) return cached;
    if (Array.isArray(doc?.acoes_disponiveis) && doc.acoes_disponiveis.length) return doc.acoes_disponiveis;
    return [];
  }

  function getDocFinalidadeTramite(doc) {
    const did = String(doc?.doc_id || "");
    const cached = sg.detailCache[did]?.finalidade_tramite;
    if (cached) return String(cached).toLowerCase();
    return String(doc?.finalidade_tramite || "").toLowerCase();
  }

  function getCleanEstadoParts(doc, triage) {
    const raw = String(doc?.estado || "").trim();
    if (!raw) return [];
    const parts = raw.split("|").map((s) => s.trim()).filter(Boolean);
    const hasTriagePrio = Boolean(triage && triage.prioridade);
    return parts.filter((part) => {
      const low = norm(part);
      if (doc.nao_lido && low.includes("nao lido")) return false;
      if (hasTriagePrio && low.startsWith("prioridade:")) return false;
      return true;
    });
  }

  function isTextRedundant(a, b) {
    const na = norm(a);
    const nb = norm(b);
    if (!na || !nb) return true;
    if (na === nb) return true;
    if (na.includes(nb) || nb.includes(na)) return true;
    return false;
  }

  // ---- VISUALIZADOR ORGÂNICO DE OFÍCIO / PDF EMBUTIDO ----

  const PDFJS_CDN = "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js";
  const PDFJS_WORKER_CDN = "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js";
  const pdfDocInstances = new Map(); // docId -> { url, pdfDoc }
  let pdfJsPromise = null;

  function ensurePdfViewerState(docId) {
    const did = String(docId);
    if (!sg.pdfViewer[did]) {
      sg.pdfViewer[did] = {
        mode: "pdf",
        page: 1,
        numPages: 0,
        zoom: 100,
        fallbackIframe: false,
        rendering: false,
      };
    }
    return sg.pdfViewer[did];
  }

  function ensurePdfJsLoaded() {
    if (window.pdfjsLib && window.pdfjsLib.getDocument) {
      if (window.pdfjsLib.GlobalWorkerOptions && !window.pdfjsLib.GlobalWorkerOptions.workerSrc) {
        window.pdfjsLib.GlobalWorkerOptions.workerSrc = PDFJS_WORKER_CDN;
      }
      return Promise.resolve(window.pdfjsLib);
    }
    if (pdfJsPromise) return pdfJsPromise;
    pdfJsPromise = new Promise((resolve, reject) => {
      const s = document.createElement("script");
      s.src = PDFJS_CDN;
      s.async = true;
      s.onload = () => {
        if (window.pdfjsLib && window.pdfjsLib.GlobalWorkerOptions) {
          window.pdfjsLib.GlobalWorkerOptions.workerSrc = PDFJS_WORKER_CDN;
        }
        if (window.pdfjsLib) resolve(window.pdfjsLib);
        else reject(new Error("pdf.js indisponível"));
      };
      s.onerror = () => reject(new Error("Falha ao carregar pdf.js"));
      document.head.appendChild(s);
    }).catch((err) => {
      pdfJsPromise = null;
      throw err;
    });
    return pdfJsPromise;
  }

  function scheduleRenderPdfCanvas(docId) {
    const did = String(docId);
    if (sg.pdfRafByDoc[did]) {
      cancelAnimationFrame(sg.pdfRafByDoc[did]);
    }
    sg.pdfRafByDoc[did] = requestAnimationFrame(() => {
      delete sg.pdfRafByDoc[did];
      renderPdfCanvas(did);
    });
  }

  async function renderPdfCanvas(docId) {
    const did = String(docId);
    const cache = sg.detailCache[did];
    const vs = ensurePdfViewerState(did);
    if (!cache?.pdfUrl || vs.mode !== "pdf" || vs.fallbackIframe) return;
    const canvas = document.getElementById(`sg-oficio-canvas-${did}`);
    if (!canvas || canvas.offsetParent === null) return;

    const renderKey = `${cache.pdfUrl}|${vs.page || 1}|${vs.zoom || 100}`;
    if (vs.rendering && vs.activeRenderKey === renderKey && vs.activeCanvas === canvas) {
      return;
    }
    if (vs.activeRenderTask && typeof vs.activeRenderTask.cancel === "function") {
      try { vs.activeRenderTask.cancel(); } catch (_) {}
      vs.activeRenderTask = null;
    }
    const seq = (vs.renderSeq || 0) + 1;
    vs.renderSeq = seq;
    vs.rendering = true;
    vs.activeRenderKey = renderKey;
    vs.activeCanvas = canvas;
    try {
      const pdfjs = await ensurePdfJsLoaded();
      if (vs.renderSeq !== seq) return;
      let entry = pdfDocInstances.get(did);
      if (!entry || entry.url !== cache.pdfUrl) {
        let buf = null;
        try {
          const resp = await fetch(cache.pdfUrl, { mode: "cors" });
          if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
          buf = await resp.arrayBuffer();
        } catch (fetchErr) {
          if (sb() && cache.pdfStoragePath) {
            const dl = await sb().storage.from("cockpit-files").download(cache.pdfStoragePath);
            if (!dl.error && dl.data) buf = await dl.data.arrayBuffer();
          }
          if (!buf) throw fetchErr;
        }
        if (vs.renderSeq !== seq) return;
        const pdfDoc = await pdfjs.getDocument({ data: buf }).promise;
        entry = { url: cache.pdfUrl, pdfDoc };
        pdfDocInstances.set(did, entry);
      }
      if (vs.renderSeq !== seq) return;
      const total = entry.pdfDoc.numPages || 1;
      const targetPage = Math.max(1, Math.min(total, vs.page || 1));
      const changedMeta = vs.numPages !== total || vs.page !== targetPage;
      vs.numPages = total;
      vs.page = targetPage;

      const page = await entry.pdfDoc.getPage(targetPage);
      if (vs.renderSeq !== seq) return;
      const curCanvas = document.getElementById(`sg-oficio-canvas-${did}`);
      if (!curCanvas || curCanvas.offsetParent === null) return;
      const stage = curCanvas.parentElement;
      const measuredW = stage && stage.clientWidth > 80 ? (stage.clientWidth - 20) : Math.min(window.innerWidth - 52, 680);
      const availW = Math.max(260, measuredW);
      const baseVp = page.getViewport({ scale: 1 });
      const fitScale = availW / Math.max(1, baseVp.width);
      const scale = fitScale * ((vs.zoom || 100) / 100);
      const dpr = Math.min(window.devicePixelRatio || 1, 2.5);
      const vp = page.getViewport({ scale: scale * dpr });

      const cssW = Math.round(vp.width / dpr);
      const cssH = Math.round(vp.height / dpr);
      curCanvas.width = Math.round(vp.width);
      curCanvas.height = Math.round(vp.height);
      curCanvas.style.width = `${cssW}px`;
      curCanvas.style.height = `${cssH}px`;
      sg.pdfHeightByDoc[did] = Math.min(540, cssH + 20);
      if (stage) stage.style.minHeight = `${sg.pdfHeightByDoc[did]}px`;

      const ctx = curCanvas.getContext("2d");
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, curCanvas.width, curCanvas.height);
      const task = page.render({ canvasContext: ctx, viewport: vp });
      vs.activeRenderTask = task;
      await task.promise;
      if (vs.renderSeq !== seq) return;

      const pageLabel = document.getElementById(`sg-oficio-page-label-${did}`);
      if (pageLabel) pageLabel.textContent = `${vs.page} / ${vs.numPages}`;
      const prevBtn = document.getElementById(`sg-oficio-prev-${did}`);
      const nextBtn = document.getElementById(`sg-oficio-next-${did}`);
      if (prevBtn) prevBtn.disabled = vs.page <= 1;
      if (nextBtn) nextBtn.disabled = vs.page >= vs.numPages;
      if (changedMeta) {
        const badge = document.getElementById(`sg-oficio-pages-meta-${did}`);
        if (badge) badge.textContent = `${vs.numPages} pág.`;
      }
    } catch (err) {
      if (err && (err.name === "RenderingCancelledException" || vs.renderSeq !== seq)) return;
      if (String(cache.conteudo_texto || "").trim()) {
        vs.mode = "text";
        vs.pdfRenderFallbackNote = "Visualização em texto estruturado ativada automaticamente. Você ainda pode baixar o PDF acima.";
      } else {
        vs.fallbackIframe = true;
      }
      rerender();
    } finally {
      if (vs.renderSeq === seq) {
        vs.rendering = false;
        vs.activeRenderTask = null;
      }
    }
  }

  function renderIntegratedOficioViewerHTML(doc, cache, deepLink, cienciaGuardBlocked) {
    const did = String(doc.doc_id);
    const vs = ensurePdfViewerState(did);
    const hasPdf = Boolean(cache.pdfUrl);
    const hasText = Boolean(String(cache.conteudo_texto || "").trim());
    const activeMode = vs.mode === "text" ? "text" : (hasPdf ? "pdf" : (hasText ? "text" : "pdf"));
    const safeFilename = `oficio_${String(doc.numero_sigad || did).replace(/[^a-zA-Z0-9_-]/g, "_")}.pdf`;
    const iframeSrc = hasPdf
      ? `${cache.pdfUrl}#page=${vs.page || 1}&zoom=${vs.zoom || 100}&toolbar=0&navpanes=0`
      : "";

    return `
      <section class="sg-detail-card sg-oficio-card sg-reader-wrap" aria-label="Leitor do Ofício">
        <div class="sg-oficio-toolbar">
          <div class="sg-oficio-title-group">
            <span class="sg-sec-label">Conteúdo do Ofício</span>
            ${hasPdf && vs.numPages ? `<span class="sg-sec-meta tabular" id="sg-oficio-pages-meta-${esc(did)}">${vs.numPages} pág.</span>` : ""}
            ${hasPdf || hasText ? `
              <div class="sg-oficio-mode-pills" role="tablist" aria-label="Modo de exibição do ofício">
                <button type="button" role="tab" aria-selected="${activeMode === "pdf" ? "true" : "false"}" class="sg-oficio-pill ${activeMode === "pdf" ? "active" : ""}" onclick="window.SCONT_SIGADAER_HUB.setOficioViewMode('${esc(did)}','pdf')">PDF</button>
                <button type="button" role="tab" aria-selected="${activeMode === "text" ? "true" : "false"}" class="sg-oficio-pill ${activeMode === "text" ? "active" : ""}" onclick="window.SCONT_SIGADAER_HUB.setOficioViewMode('${esc(did)}','text')">Texto</button>
              </div>` : ""}
          </div>

          <div class="sg-oficio-controls">
            ${hasPdf && activeMode === "pdf" ? `
              <div class="sg-oficio-ctrl-group" aria-label="Controle de zoom">
                <button type="button" class="sg-oficio-icon-btn" title="Reduzir zoom" onclick="window.SCONT_SIGADAER_HUB.stepOficioZoom('${esc(did)}', -20)">−</button>
                <span class="sg-oficio-ctrl-val tabular">${vs.zoom || 100}%</span>
                <button type="button" class="sg-oficio-icon-btn" title="Ampliar zoom" onclick="window.SCONT_SIGADAER_HUB.stepOficioZoom('${esc(did)}', 20)">+</button>
              </div>
              <div class="sg-oficio-ctrl-group" aria-label="Navegação de páginas">
                <button type="button" id="sg-oficio-prev-${esc(did)}" class="sg-oficio-icon-btn" title="Página anterior" ${vs.page <= 1 ? "disabled" : ""} onclick="window.SCONT_SIGADAER_HUB.stepOficioPage('${esc(did)}', -1)">‹</button>
                <span class="sg-oficio-ctrl-val tabular" id="sg-oficio-page-label-${esc(did)}">${vs.numPages ? `${vs.page} / ${vs.numPages}` : `Pág. ${vs.page}`}</span>
                <button type="button" id="sg-oficio-next-${esc(did)}" class="sg-oficio-icon-btn" title="Próxima página" ${vs.numPages && vs.page >= vs.numPages ? "disabled" : ""} onclick="window.SCONT_SIGADAER_HUB.stepOficioPage('${esc(did)}', 1)">›</button>
              </div>
              <a class="sg-secondary-btn sm" href="${esc(cache.pdfUrl)}" download="${esc(safeFilename)}" target="_blank" rel="noopener noreferrer" title="Baixar PDF do ofício">Baixar PDF</a>
            ` : ""}
            ${activeMode === "text" && hasText ? `
              <button type="button" class="sg-secondary-btn sm" onclick="window.SCONT_SIGADAER_HUB.copyOficioText('${esc(did)}')" title="Copiar texto integral do ofício">Copiar texto</button>
            ` : ""}
            <button type="button" class="sg-secondary-btn sm" ${cache.pdfLoading || cienciaGuardBlocked ? "disabled" : ""} onclick="window.SCONT_SIGADAER_HUB.loadOficioPdf('${esc(did)}')">
              ${cache.pdfLoading ? "Carregando…" : (hasPdf || hasText ? "Recarregar" : "Carregar Ofício")}
            </button>
          </div>
        </div>

        ${cache.pdfLoading ? `
          <div class="sg-exec-box loading">
            <div class="sg-spinner"></div>
            <span>${activeMode === "text" ? "Extraindo o texto integral do ofício…" : "Carregando o PDF do ofício…"}</span>
          </div>` : ""}

        ${cache.pdfError ? `<div class="sg-inline-err">${esc(cache.pdfError)}</div>` : ""}
        ${vs.pdfRenderFallbackNote && activeMode === "text" ? `<div class="sg-oficio-fallback-note">${esc(vs.pdfRenderFallbackNote)}</div>` : ""}

        ${hasPdf && activeMode === "pdf" ? (
          vs.fallbackIframe
            ? `<iframe class="sg-oficio-pdf-frame" src="${esc(iframeSrc)}" title="Visualizador integrado do ofício"></iframe>`
            : `<div class="sg-oficio-stage" style="${sg.pdfHeightByDoc[did] ? `min-height:${sg.pdfHeightByDoc[did]}px;` : ""}"><canvas id="sg-oficio-canvas-${esc(did)}" class="sg-oficio-canvas clickable" title="Toque para abrir o PDF em tela cheia" onclick="window.open('${esc(cache.pdfUrl)}','_blank','noopener,noreferrer')"></canvas></div>`
        ) : (hasText ? `
          <div class="sg-oficio-text-viewer">${esc(cache.conteudo_texto)}</div>
        ` : (!cache.pdfLoading ? `
          <div class="sg-oficio-empty">
            <span>${activeMode === "text" ? "Texto integral ainda não carregado. Clique em <strong>Recarregar</strong> para extrair o conteúdo completo." : "Clique em <strong>Carregar Ofício</strong> para abrir o PDF ou texto aqui."}</span>
          </div>` : ""))}
      </section>
    `;
  }

  function getAttachedRefsContextForDoc(docId) {
    const prefix = `${docId}::`;
    const chunks = [];
    for (const [k, st] of Object.entries(sg.refFetchState)) {
      if (!k.startsWith(prefix) || !st?.data) continue;
      const d = st.data;
      chunks.push(
        `[Referência puxada: ${d.numero || d.query} | Assunto: ${d.assunto || ""}]\n${String(d.conteudo_texto || "").slice(0, 1800)}`
      );
    }
    return chunks.join("\n\n");
  }

  function renderAiEnginePillHTML(did, ui) {
    const localReady = isLocalAiAvailable();
    const engineTooltip = ui.useLocalAi
      ? (localReady
        ? `IA Local ativa neste computador (${sg.localAi?.model || "modelo local"}). Nenhum dado sai deste computador. Clique para alternar para Gemini.`
        : "IA Local selecionada (serviço local offline ou indisponível). Nenhum dado é enviado para a nuvem. Clique para alternar.")
      : "Gemini (padrão do Hub). Clique para alternar para IA Local em documentos sensíveis.";
    return `
      <button
        type="button"
        class="sg-engine-pill ${ui.useLocalAi ? "is-local" : "is-cloud"}"
        title="${esc(engineTooltip)}"
        onclick="window.SCONT_SIGADAER_HUB.setDocLocalAi('${esc(did)}', ${ui.useLocalAi ? "false" : "true"})"
      >
        <span>${ui.useLocalAi ? "IA Local" : "Gemini"}</span>
        <span aria-hidden="true">${SG_ICONS.chevronDown}</span>
      </button>`;
  }

  function renderIntelligenceBlockHTML(doc, triage, ctt, ui, opts = {}) {
    const did = String(doc.doc_id);
    const sensitive = isDocSensitive(doc);
    const embedded = Boolean(opts.embedded);
    const prazoEf = effectivePrazoIso(doc, triage);
    const pontos = Array.isArray(triage?.pontos_atencao) ? triage.pontos_atencao.filter(Boolean) : [];
    const refs = Array.isArray(triage?.referencias_detectadas) ? triage.referencias_detectadas : [];
    const textMissing = triage && triage.analisado_ia && (
      triage.texto_integral_disponivel === false || String(triage.modelo_usado || "").includes("metadata_only")
    );
    const isCriticalP0 = triage?.prioridade === "P0";
    const showMotivo = triage?.merito_motivo && !isTextRedundant(triage.resumo_curto, triage.merito_motivo);
    const hasAttachedContext = Boolean(getAttachedRefsContextForDoc(did));

    const inner = `
        <div class="sg-detail-card-head">
          <div class="sg-detail-card-title-row">
            <span class="sg-sec-label">Síntese para Decisão</span>
            ${sensitive ? renderAiEnginePillHTML(did, ui) : ""}
            ${sensitive ? `<span class="sg-subtle-tag is-sens">Sensível</span>` : ""}
          </div>
          <button type="button" class="sg-secondary-btn sm ${ui.analyzing ? "is-busy" : ""}" ${ui.analyzing ? "disabled" : ""} onclick="window.SCONT_SIGADAER_HUB.analyzeDoc('${esc(did)}')">
            ${ui.analyzing ? "Analisando…" : (hasAttachedContext ? "Reanalisar com contexto" : (triage?.analisado_ia ? "Reanalisar" : "Analisar"))}
          </button>
        </div>

        ${renderLocalAiFeedbackHTML(doc, ui)}

        ${textMissing ? `
          <div class="sg-intel-warn-banner" role="status">
            <strong>Texto integral indisponível — análise limitada aos metadados.</strong>
            Verifique a conexão com a rede interna e clique em <strong>Reanalisar</strong> para extrair o PDF completo antes de decidir.
          </div>` : ""}

        ${isCriticalP0 && !textMissing ? `
          <div class="sg-intel-crit-banner">
            P0 · Crítico (Risco ao Erário / Apuração / Prazo Crítico) — requer revisão prioritária da Chefia.
          </div>` : ""}

        ${triage ? `
          <div class="sg-intel-body">
            ${triage.resumo_curto ? `
              <div class="sg-intel-section">
                <span class="sg-intel-sublabel">Resumo factual</span>
                <div class="sg-intel-summary">${esc(triage.resumo_curto)}</div>
              </div>` : ""}

            ${(pontos.length || prazoEf || showMotivo) ? `
              <div class="sg-intel-section">
                <span class="sg-intel-sublabel">Pontos de atenção / Valores / Prazos</span>
                <ul class="sg-intel-bullets">
                  ${pontos.map((pt) => `<li>${esc(pt)}</li>`).join("")}
                  ${prazoEf ? `<li><strong>Prazo efetivo:</strong> <span class="tabular">${esc(fmtIsoDateBr(prazoEf))}</span></li>` : ""}
                  ${showMotivo && !pontos.length ? `<li>${esc(triage.merito_motivo)}</li>` : ""}
                </ul>
              </div>` : ""}

            ${refs.length ? `
              <div class="sg-intel-section">
                <span class="sg-intel-sublabel">Documentos referenciados</span>
                <div class="sg-refs-list">
                  ${refs.map((r) => {
                    const refKey = `${did}::${r.chave || r.ref}`;
                    const fst = sg.refFetchState[refKey];
                    if (r.encontrado_na_base && r.doc_id) {
                      return `
                        <button type="button" class="sg-ref-chip" title="${esc(r.assunto || r.ref)}" onclick="window.SCONT_SIGADAER_HUB.selectItem('doc:${esc(r.doc_id)}')">
                          <span>${esc(r.ref)}</span>
                          <span aria-hidden="true">${SG_ICONS.chevronRight}</span>
                        </button>`;
                    }
                    if (fst?.data) {
                      return `
                        <span class="sg-ref-chip is-attached" title="${esc(fst.data.assunto || r.ref)}">
                          ${SG_ICONS.check} <span>${esc(r.ref)} (contexto anexado)</span>
                        </span>`;
                    }
                    return `
                      <button type="button" class="sg-ref-chip is-missing" ${fst?.loading ? "disabled" : ""} onclick="window.SCONT_SIGADAER_HUB.fetchReferenceContext('${esc(did)}','${esc(r.chave || r.ref)}','${esc(r.ref)}')">
                        <span>${fst?.loading ? `Puxando ${esc(r.ref)}…` : `+ Puxar ${esc(r.ref)}`}</span>
                      </button>`;
                  }).join("")}
                </div>
              </div>` : ""}
          </div>` : `
          <div class="sg-muted-copy">
            Clique em <strong>Analisar</strong> para ler o texto integral do PDF, detectar documentos referenciados e gerar resumo factual.
          </div>`}
    `;

    return embedded
      ? `<div class="sg-detail-section">${inner}</div>`
      : `<section class="sg-detail-card">${inner}</section>`;
  }

  function renderFrasesPickerHTML(doc, ui) {
    if (!ui.frasesOpen) return "";
    const qn = norm(ui.frasesQuery || "");
    const frases = getFrasesCadastradas();
    const list = frases.filter((f) => !qn || norm(f.texto).includes(qn) || norm(fmtCategoryLabel(f.categoria)).includes(qn)).slice(0, 40);

    return `
      <div class="sg-frases-drawer" id="sg-frases-picker-${esc(doc.doc_id)}">
        <div class="sg-frases-head">
          <input
            type="search"
            class="sg-input sg-frases-search"
            placeholder="Filtrar frases de despacho…"
            value="${esc(ui.frasesQuery || "")}"
            oninput="window.SCONT_SIGADAER_HUB.setDocFrasesQuery('${esc(doc.doc_id)}', this.value)"
          />
          <button type="button" class="sg-secondary-btn sm" onclick="window.SCONT_SIGADAER_HUB.toggleFrasesPicker('${esc(doc.doc_id)}')">Fechar</button>
        </div>
        <div class="sg-frases-list">
          ${list.length ? list.map((f) => `
            <button type="button" class="sg-frase-item" onclick="window.SCONT_SIGADAER_HUB.insertFrase('${esc(doc.doc_id)}','${esc(f.id)}')">
              <span class="sg-frase-text">${esc(f.texto)}</span>
              <span class="sg-frase-meta">${esc(fmtCategoryLabel(f.categoria))} · ${esc(fmtOriginLabel(f.origem))} · ${f.uso_count || 1}×</span>
            </button>`).join("") : `<div class="sg-muted-copy">Nenhuma frase encontrada.</div>`}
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
          <span>Validando prévia no SIGADAER (modo seguro)…</span>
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
            <button type="button" class="sg-secondary-btn sm" onclick="window.SCONT_SIGADAER_HUB.resetExec('${esc(doc.doc_id)}')">Fechar</button>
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
            ${isDraft ? "Rascunho salvo em Rascunhos do SIGADAER" : "Ação executada no SIGADAER com sucesso"}
          </div>
          ${isDraft ? `<div class="sg-exec-sub">Abra no SIGADAER para revisar, aprovar e assinar com token.</div>` : ""}
          <div class="sg-exec-actions">
            <a class="sg-primary-btn sm" href="${esc(isDraft ? draftLink : (s.deep_link || buildDocDeepLink(doc)))}" target="_blank" rel="noopener noreferrer">${isDraft ? "Abrir Rascunho ↗" : "Ver no SIGADAER ↗"}</a>
            <button type="button" class="sg-secondary-btn sm" onclick="window.SCONT_SIGADAER_HUB.resetExec('${esc(doc.doc_id)}')">Concluir</button>
          </div>
        </div>`;
    }

    const s = ex.summary || {};
    const dests = Array.isArray(s.destinatarios) ? s.destinatarios : [];
    return `
      <div class="sg-exec-box preview">
        <div class="sg-exec-title">Conferência da Prévia (Etapa 1 de 2)</div>
        <div class="sg-preview-grid">
          ${s.funcao_ativa ? `<div><span>Função ativa</span><strong>${esc(s.funcao_ativa)}</strong></div>` : ""}
          ${s.tipo_label ? `<div><span>Tipo</span><strong>${esc(s.tipo_label)}</strong></div>` : ""}
          ${s.assunto ? `<div><span>Assunto</span><strong>${esc(s.assunto)}</strong></div>` : ""}
          ${s.nup ? `<div><span>NUP</span><strong class="tabular">${esc(s.nup)}</strong></div>` : ""}
          ${dests.length ? `
            <div class="sg-preview-full">
              <span>Destinatário(s)</span>
              ${dests.map((rt) => `
                <div class="sg-preview-dest">
                  <strong>${esc(rt.destinatario || rt.query)}</strong>
                  <span>${esc(rt.tipo || "")}${rt.prazo ? ` · Prazo ${esc(rt.prazo)}` : ""}</span>
                  ${rt.despacho ? `<div class="sg-preview-text">${esc(rt.despacho)}</div>` : ""}
                </div>`).join("")}
            </div>` : ""}
          ${!dests.length && (s.texto || s.preview_text) ? `
            <div class="sg-preview-full">
              <span>Texto da operação</span>
              <div class="sg-preview-text">${esc(s.texto || s.preview_text)}</div>
            </div>` : ""}
        </div>
        <div class="sg-exec-actions">
          <button type="button" class="sg-primary-btn sm" onclick="window.SCONT_SIGADAER_HUB.confirmExecute('${esc(doc.doc_id)}')">
            Confirmar e Executar
          </button>
          <button type="button" class="sg-secondary-btn sm" onclick="window.SCONT_SIGADAER_HUB.resetExec('${esc(doc.doc_id)}')">
            Editar / Cancelar
          </button>
        </div>
      </div>
    `;
  }

  const SHORTCUT_GROUP_LABELS = {
    cmt_ei: "CMT do EI",
    cmt_gsb: "CMT do GSB",
    ch_slc: "Ch SLC",
    aux_cco: "Aux CCO",
  };

  function buildRecipientsDropdownInnerHTML(did, queryRaw) {
    const q = norm(queryRaw);
    const list = Array.isArray(sg.recipients) ? sg.recipients : [];
    const shortcuts = list.filter((r) => Boolean(r.shortcut_group));
    const matches = list
      .filter((r) => {
        if (!q) return !r.shortcut_group;
        return norm(`${r.label} ${r.text} ${r.sigla} ${r.descricao}`).includes(q);
      })
      .slice(0, 40);

    const renderOpt = (r, badgeLabel = "") => {
      const primaryTitle = (r.label && r.label.trim()) ? r.label.trim() : (r.sigla || r.text || "");
      const subParts = [];
      if (r.sigla && !norm(primaryTitle).includes(norm(r.sigla))) subParts.push(r.sigla);
      if (r.descricao && !norm(primaryTitle).includes(norm(r.descricao))) subParts.push(r.descricao);
      const subText = subParts.join(" · ");
      return `
      <button type="button" class="sg-ac-item ${badgeLabel ? "is-shortcut" : ""}" onmousedown="event.preventDefault(); window.SCONT_SIGADAER_HUB.pickRecipient('${esc(did)}','${esc(r.chave)}')">
        <div class="sg-ac-item-top">
          <strong>${esc(primaryTitle)}</strong>
          ${badgeLabel ? `<span class="sg-ac-badge">${esc(badgeLabel)}</span>` : ""}
        </div>
        ${subText ? `<div class="sg-ac-item-sub">${esc(subText)}</div>` : ""}
      </button>`;
    };

    const showShortcuts = shortcuts.length > 0 && (!q || shortcuts.some((r) => norm(`${r.label} ${r.text} ${SHORTCUT_GROUP_LABELS[r.shortcut_group] || ""}`).includes(q)));
    const filteredShortcuts = q
      ? shortcuts.filter((r) => norm(`${r.label} ${r.text} ${SHORTCUT_GROUP_LABELS[r.shortcut_group] || ""}`).includes(q))
      : shortcuts;

    return `
      ${showShortcuts ? `
        <div class="sg-ac-sec-lbl">Atalhos fixos do SIGADAER</div>
        ${filteredShortcuts.map((r) => renderOpt(r, SHORTCUT_GROUP_LABELS[r.shortcut_group] || "Fixo")).join("")}
      ` : ""}
      <div class="sg-ac-sec-lbl">${q ? `Resultados (${matches.length})` : `Usuários e caixas do SIGADAER (${list.length})`}</div>
      ${matches.length
        ? matches.map((r) => renderOpt(r, "")).join("")
        : `<div class="sg-ac-empty">${list.length ? "Nenhum destinatário encontrado para este filtro." : "Lista do SIGADAER ainda não sincronizada."}</div>`}
      <div class="sg-ac-foot">
        <button type="button" class="sg-ac-sync-btn" onmousedown="event.preventDefault(); window.SCONT_SIGADAER_HUB.syncRecipients()">
          ${sg.recipientsBusy ? "Sincronizando usuários do SIGADAER…" : "↻ Atualizar banco real do SIGADAER"}
        </button>
      </div>
    `;
  }

  function renderRitoLinkBoxHTML(doc, ctt, linkedEvent, ui) {
    if (!ui.ritoPickerOpen) return "";
    const did = String(doc.doc_id);
    const candidates = getCandidateEventsForDoc(doc, ctt);
    const docRef = doc.numero_sigad || doc.numero || did;

    return `
      <div class="sg-frases-drawer" id="sg-rito-picker-${esc(did)}">
        <div class="sg-frases-head">
          <span class="sg-intel-sublabel">Vincular Ofício (${esc(docRef)}) a Evento / Rito</span>
          <button type="button" class="sg-secondary-btn sm" onclick="window.SCONT_SIGADAER_HUB.toggleRitoPicker('${esc(did)}')">Fechar</button>
        </div>
        ${linkedEvent ? `
          <div class="sg-detail-actions">
            <span class="sg-sec-meta">Vínculo ativo: <strong>${esc(formatEventRitoLabel(linkedEvent))} · ${esc(linkedEvent.numero_contrato)}</strong></span>
            <button type="button" class="sg-secondary-btn sm" onclick="window.SCONT_SIGADAER_HUB.openLinkedEvent('${esc(linkedEvent.id)}')">
              Abrir Rito ${SG_ICONS.chevronRight}
            </button>
          </div>` : ""}
        ${candidates.length ? `
          <div class="sg-frases-list">
            ${candidates.slice(0, 8).map((evRow) => {
              const isCurrent = linkedEvent && linkedEvent.id === evRow.id;
              return `
                <button
                  type="button"
                  class="sg-frase-item ${isCurrent ? "is-active" : ""}"
                  ${ui.ritoLinking ? "disabled" : ""}
                  onclick="window.SCONT_SIGADAER_HUB.linkDocToEvent('${esc(did)}','${esc(evRow.id)}')"
                >
                  <span class="sg-frase-text">${esc(evRow.numero_contrato)} · ${esc(formatEventRitoLabel(evRow))}</span>
                  <span class="sg-frase-meta">${evRow.responsavel_nome ? `Resp.: ${esc(evRow.responsavel_nome)}` : "Sem responsável"}${evRow.sigad_oficio ? ` · SIGAD ${esc(evRow.sigad_oficio)}` : ""}</span>
                </button>`;
            }).join("")}
          </div>` : `
          <div class="sg-muted-copy">
            Nenhum rito contratual ativo encontrado.
            <button type="button" class="sg-ghost-link" onclick="window.SCONT_SIGADAER_HUB.openEventosForDoc('${esc(did)}')">Abrir aba Eventos ›</button>
          </div>`}
      </div>
    `;
  }

  function renderActionComposerHTML(doc, ui, opts = {}) {
    const c = ui.composer;
    const did = String(doc.doc_id);
    const embedded = Boolean(opts.embedded);
    const ctt = opts.ctt || null;
    const linkedEvent = opts.linkedEvent || null;
    const execBusy = ui.exec.stage === "dry_run_loading" || ui.exec.stage === "executing";
    const frasesCount = getFrasesCadastradas().length;
    const acao = normalizeAcaoKey(c.acao);
    c.acao = acao;
    const activeChips = QUICK_CHIPS_BY_ACTION[acao] || [];
    const prazoBr = c.prazo ? fmtIsoDateBr(c.prazo) : "";
    const tipoAtual = c.tipoEnc || "Providência";
    const isProvidencia = tipoAtual === "Providência";
    if (!isProvidencia && (c.prazo || c.prazoDiasUteis)) {
      c.prazo = "";
      c.prazoDiasUteis = "";
    }
    const acOpen = sg.destAcOpenFor === did;

    const inner = `
        <div class="sg-detail-card-head">
          <span class="sg-sec-label">Ação Direta</span>
          <span class="sg-sec-meta">Validação prévia antes de efetivar</span>
        </div>

        <div class="sg-action-tabs" role="tablist" aria-label="Ação no SIGADAER">
          <button type="button" role="tab" aria-selected="${acao === "encaminhar" && !ui.ritoPickerOpen ? "true" : "false"}" class="sg-action-tab ${acao === "encaminhar" && !ui.ritoPickerOpen ? "active" : ""}" onclick="window.SCONT_SIGADAER_HUB.setComposerAction('${esc(did)}','encaminhar')">
            Encaminhar / Despachar
          </button>
          <button type="button" role="tab" aria-selected="${acao === "ciencia" && !ui.ritoPickerOpen ? "true" : "false"}" class="sg-action-tab ${acao === "ciencia" && !ui.ritoPickerOpen ? "active" : ""}" onclick="window.SCONT_SIGADAER_HUB.setComposerAction('${esc(did)}','ciencia')">
            Ciência
          </button>
          <button type="button" role="tab" aria-selected="${ui.ritoPickerOpen ? "true" : "false"}" class="sg-action-tab ${ui.ritoPickerOpen ? "active" : ""}" onclick="window.SCONT_SIGADAER_HUB.toggleRitoPicker('${esc(did)}')">
            ${SG_ICONS.link} <span>${linkedEvent ? "Rito vinculado" : "Vincular a Rito"}</span>
          </button>
        </div>

        ${renderRitoLinkBoxHTML(doc, ctt, linkedEvent, ui)}

        <div class="sg-composer-fields">
          ${acao === "encaminhar" ? `
            <div class="sg-field-row ${isProvidencia ? "has-prazo" : "no-prazo"}" id="sg-field-row-${esc(did)}">
              <div class="sg-field sg-ac-wrap">
                <label class="sg-field-lbl" for="sg-dest-input-${esc(did)}">Destinatário (SIGADAER)</label>
                <input
                  id="sg-dest-input-${esc(did)}"
                  type="text"
                  class="sg-input"
                  autocomplete="off"
                  value="${esc(c.destinatario)}"
                  placeholder="Digite ou escolha nos atalhos fixos do SIGADAER…"
                  onfocus="window.SCONT_SIGADAER_HUB.openRecipientDropdown('${esc(did)}')"
                  oninput="window.SCONT_SIGADAER_HUB.onRecipientInput('${esc(did)}', this.value)"
                />
                <div
                  id="sg-dest-dropdown-${esc(did)}"
                  class="sg-ac-dropdown"
                  style="display:${acOpen ? "block" : "none"};"
                >${acOpen ? buildRecipientsDropdownInnerHTML(did, c.destinatario) : ""}</div>
              </div>
              <div class="sg-field sg-field-sm">
                <label class="sg-field-lbl" for="sg-tipo-select-${esc(did)}">Tipo de trâmite</label>
                <select id="sg-tipo-select-${esc(did)}" class="sg-input" onchange="window.SCONT_SIGADAER_HUB.setComposerTipoEnc('${esc(did)}', this.value)">
                  ${ENC_TYPES.map((t) => `<option value="${esc(t)}" ${tipoAtual === t ? "selected" : ""}>${esc(t)}</option>`).join("")}
                </select>
              </div>
              <div class="sg-field sg-field-sm ${isProvidencia ? "" : "is-hidden"}" id="sg-prazo-field-wrap-${esc(did)}" ${isProvidencia ? "" : "hidden"} style="${isProvidencia ? "" : "display:none;"}">
                <label class="sg-field-lbl" for="sg-prazo-days-${esc(did)}">Prazo (dias úteis, opcional)</label>
                <div class="sg-bizdays-wrap">
                  <input
                    id="sg-prazo-days-${esc(did)}"
                    type="number"
                    min="1"
                    max="180"
                    inputmode="numeric"
                    class="sg-input sg-bizdays-input tabular"
                    value="${esc(c.prazoDiasUteis || "")}"
                    placeholder="Ex.: 3"
                    oninput="window.SCONT_SIGADAER_HUB.setComposerPrazoDiasUteis('${esc(did)}', this.value)"
                  />
                  <div class="sg-bizdays-quick">
                    <button type="button" class="sg-quick-chip ${String(c.prazoDiasUteis) === "1" ? "is-active" : ""}" onclick="window.SCONT_SIGADAER_HUB.setComposerPrazoDiasUteis('${esc(did)}','1')">1d</button>
                    <button type="button" class="sg-quick-chip ${String(c.prazoDiasUteis) === "3" ? "is-active" : ""}" onclick="window.SCONT_SIGADAER_HUB.setComposerPrazoDiasUteis('${esc(did)}','3')">3d</button>
                    <button type="button" class="sg-quick-chip ${String(c.prazoDiasUteis) === "5" ? "is-active" : ""}" onclick="window.SCONT_SIGADAER_HUB.setComposerPrazoDiasUteis('${esc(did)}','5')">5d</button>
                    <button type="button" id="sg-prazo-clear-${esc(did)}" class="sg-quick-chip" style="${c.prazo ? "" : "display:none;"}" title="Limpar prazo" onclick="window.SCONT_SIGADAER_HUB.setComposerPrazoDiasUteis('${esc(did)}','')">×</button>
                  </div>
                </div>
                <span id="sg-prazo-preview-${esc(did)}" class="sg-bizdays-preview tabular">${prazoBr ? `Vencimento: ${esc(prazoBr)}` : ""}</span>
              </div>
            </div>

            <div class="sg-editor-box">
              <div class="sg-editor-toolbar">
                <div class="sg-chips-row">
                  ${activeChips.map((ch) => `
                    <button type="button" class="sg-quick-chip" ${ui.suggesting ? "disabled" : ""} onclick="window.SCONT_SIGADAER_HUB.runQuickChip('${esc(did)}','${esc(ch.id)}')">
                      ${esc(ch.label)}
                    </button>`).join("")}
                </div>
                <button type="button" class="sg-secondary-btn sm" onclick="window.SCONT_SIGADAER_HUB.toggleFrasesPicker('${esc(did)}')">
                  Frases (${frasesCount}) ▾
                </button>
              </div>
              <textarea
                id="sg-composer-textarea-${esc(did)}"
                class="sg-input sg-textarea"
                rows="4"
                placeholder="Escreva o texto do despacho, use uma frase pronta ou peça ajuste à IA…"
                oninput="window.SCONT_SIGADAER_HUB.updateComposerField('${esc(did)}','texto',this.value)"
              >${esc(c.texto)}</textarea>
              <div class="sg-editor-ai-bar">
                <input
                  id="sg-cmd-input-${esc(did)}"
                  type="text"
                  placeholder="Ajustar texto com IA (ex.: cobrar fiscal em 5 dias úteis, tornar mais objetivo)…"
                  value="${esc(c.comandoInput || "")}"
                  oninput="window.SCONT_SIGADAER_HUB.updateComposerField('${esc(did)}','comandoInput',this.value)"
                  onkeydown="if(event.key==='Enter'){event.preventDefault();window.SCONT_SIGADAER_HUB.runFreeCommand('${esc(did)}');}"
                />
                <button type="button" class="sg-secondary-btn sm ${ui.suggesting ? "is-busy" : ""}" ${ui.suggesting ? "disabled" : ""} onclick="window.SCONT_SIGADAER_HUB.runFreeCommand('${esc(did)}')">
                  ${ui.suggesting ? "Gerando…" : "Ajustar com IA"}
                </button>
              </div>
            </div>

            ${ui.suggesting ? `
              <div class="sg-ai-loading-bar">
                <div class="sg-spinner"></div>
                <span>Ajustando despacho com ${ui.useLocalAi ? "IA local" : "Gemini"}…</span>
              </div>` : ""}

            ${renderFrasesPickerHTML(doc, ui)}
          ` : `
            <div class="sg-ciencia-note">
              Prepara o registro de ciência deste expediente na fila da Cabine. Nenhuma alteração ocorre no SIGADAER antes da sua confirmação.
            </div>
          `}
        </div>

        <div class="sg-composer-footer">
          <button type="button" class="sg-primary-btn" ${execBusy ? "disabled" : ""} onclick="window.SCONT_SIGADAER_HUB.runPreview('${esc(did)}')">
            ${acao === "ciencia" ? "Registrar Ciência" : "Enviar para fila (Cabine)"}
          </button>
          <span class="sg-composer-hint">
            Redigir, editar, aprovar ou assinar ofícios ocorre diretamente no SIGADAER.
          </span>
        </div>

        ${renderExecPreviewBoxHTML(doc, ui)}
    `;

    return embedded
      ? `<div class="sg-detail-section">${inner}</div>`
      : `<section class="sg-detail-card sg-actions-card">${inner}</section>`;
  }

  function renderSelectedDetailInnerHTML(sel) {
    if (!sel) {
      return `
        <div class="sg-detail-placeholder">
          <div class="sg-placeholder-ico" aria-hidden="true">
            <svg width="34" height="34" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M4 4h16a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2z"/><polyline points="22,6 12,13 2,6"/></svg>
          </div>
          <div class="sg-placeholder-title">Nenhum expediente selecionado</div>
          <div class="sg-placeholder-sub">Escolha um item na lista ao lado para ler o conteúdo, analisar com IA e encaminhar.</div>
        </div>`;
    }

    if (sel.kind === "proc") {
      const p = sel.data;
      const ctt = resolveLinkedContrato(p);
      const deepLink = buildProcDeepLink(p);
      return `
        <div class="sg-detail-head sg-exec-header">
          <div class="sg-detail-head-top sg-exec-header-top">
            <div class="sg-detail-kicker">Processo Administrativo (PA)${p.om_origem ? ` · ${esc(p.om_origem)}` : ""}</div>
            <a class="sg-secondary-btn sm sg-open-sigad-btn" href="${esc(deepLink)}" target="_blank" rel="noopener noreferrer">
              <span>Abrir no SIGADAER</span> ${SG_ICONS.external}
            </a>
          </div>
          <h3 class="sg-detail-title">${esc(p.assunto || "Processo sem assunto")}</h3>
          <div class="sg-detail-pills sg-exec-header-pills">
            ${p.nup ? `<span class="sg-subtle-tag tabular">NUP ${esc(p.nup)}</span>` : ""}
            ${(p.caixas || []).map((c) => `<span class="sg-subtle-tag">${esc(fmtCaixaLabel(c))}</span>`).join("")}
            ${ctt ? `<button type="button" class="sg-contract-chip" onclick="window.SCONT_SIGADAER_HUB.openContrato('${esc(ctt.numero_contrato)}')">Contrato ${esc(ctt.numero_contrato)} ${SG_ICONS.chevronRight}</button>` : ""}
          </div>
        </div>
        <details class="sg-secondary-details">
          <summary>
            <span>Metadados do Processo · ${esc(fmtCaixaLabel(p.caixa))}${p.updated_at ? ` · ${esc(fmtDateShort(p.updated_at))}` : ""}</span>
          </summary>
          <div>
            <div class="sg-meta-grid">
              <div class="sg-meta-cell"><span>NUP</span><strong class="tabular">${esc(p.nup || "Não informado")}</strong></div>
              <div class="sg-meta-cell"><span>OM Origem</span><strong>${esc(p.om_origem || "Não informada")}</strong></div>
              <div class="sg-meta-cell"><span>Caixa</span><strong>${esc(fmtCaixaLabel(p.caixa))}</strong></div>
              <div class="sg-meta-cell"><span>Atualizado</span><strong class="tabular">${esc(fmtDateShort(p.updated_at))}</strong></div>
            </div>
          </div>
        </details>
      `;
    }

    const d = sel.data;
    const did = String(d.doc_id);
    const triage = getTriage(did);
    const ui = ensureDocUi(d);
    const sensitive = isDocSensitive(d);
    const ctt = resolveLinkedContrato(d);
    const linkedEvent = resolveLinkedEvent(d, ctt);
    const prazo = fmtPrazoBadge(d, triage);
    const deepLink = buildDocDeepLink(d);
    const cache = hydrateDocCacheFromDb(d) || sg.detailCache[did] || {};
    const expSt = sg.exportState[did] || {};
    const encs = Array.isArray(cache.encaminhamentos)
      ? cache.encaminhamentos
      : (Array.isArray(d.encaminhamentos) ? d.encaminhamentos : []);
    const anexos = Array.isArray(cache.anexos) ? cache.anexos : [];
    const expedicoes = Array.isArray(cache.expedicoes) ? cache.expedicoes : [];
    const inCaixaEntrada = docBelongsToCaixa(d, "CAIXA_ENTRADA");
    const cienciaGuardBlocked = inCaixaEntrada && sg.sessionHealth?.registrar_ciencia_auto === true;

    const cleanEstadoParts = getCleanEstadoParts(d, triage);
    const estadoBrutoLabel = [d.estado, ...cleanEstadoParts].filter(Boolean).filter((v, i, a) => a.indexOf(v) === i).join(" · ") || "Não informado";
    const cttMeta = ctt
      ? [ctt.empresa || ctt.fornecedor || "", ctt.vigencia_fim || ctt.data_final ? `Vig. ${ctt.vigencia_fim || ctt.data_final}` : ""].filter(Boolean).join(" · ")
      : "";
    const summaryCounters = [
      `Encaminhamentos (${encs.length})`,
      `Anexos (${anexos.length})`,
      `Expedições (${expedicoes.length})`,
    ].join(" · ");

    return `
      <!-- 1. Cabeçalho Executivo -->
      <header class="sg-detail-head sg-exec-header">
        <div class="sg-detail-head-top sg-exec-header-top">
          <div class="sg-detail-kicker">
            <span>${esc(d.tipo || "Ofício")}${d.numero ? ` · Nº ${esc(d.numero)}` : ""}</span>
            ${d.om_origem ? ` · <strong>${esc(d.om_origem)}</strong>` : ""}
          </div>
          <a class="sg-secondary-btn sm sg-open-sigad-btn" href="${esc(deepLink)}" target="_blank" rel="noopener noreferrer" title="Abrir este expediente no SIGADAER oficial">
            <span>Abrir no SIGADAER</span> ${SG_ICONS.external}
          </a>
        </div>
        <h3 class="sg-detail-title">${esc(d.assunto || "Sem assunto informado")}</h3>
        <div class="sg-detail-pills sg-exec-header-pills">
          ${renderPriorityPillHTML(triage)}
          ${prazo ? `<span class="sg-prazo-pill ${prazo.cls} tabular">${esc(prazo.text)}</span>` : ""}
          ${d.nao_lido ? `<span class="sg-prazo-pill info">Não lido</span>` : ""}
          ${ctt ? `<button type="button" class="sg-contract-chip" title="${esc(cttMeta || `Abrir ficha do Contrato ${ctt.numero_contrato}`)}" onclick="window.SCONT_SIGADAER_HUB.openContrato('${esc(ctt.numero_contrato)}')"><span>Contrato ${esc(ctt.numero_contrato)}</span> ${SG_ICONS.chevronRight}</button>` : ""}
          ${cttMeta ? `<span class="sg-contract-inline-meta tabular">${esc(cttMeta)}</span>` : ""}
          ${linkedEvent ? `<button type="button" class="sg-ref-chip" title="Abrir acompanhamento deste Evento/Rito" onclick="window.SCONT_SIGADAER_HUB.openLinkedEvent('${esc(linkedEvent.id)}')">${SG_ICONS.link} <span>${esc(formatEventRitoLabel(linkedEvent))}</span> ${SG_ICONS.chevronRight}</button>` : ""}
        </div>
      </header>

      <!-- 2. Síntese + Ação Direta -->
      <section class="sg-detail-card sg-exec-decision" aria-label="Síntese e Ação Direta">
        ${renderIntelligenceBlockHTML(d, triage, ctt, ui, { embedded: true })}
        ${renderActionComposerHTML(d, ui, { embedded: true, ctt, linkedEvent })}
      </section>

      <!-- 3. Leitor PDF/Texto -->
      ${renderIntegratedOficioViewerHTML(d, cache, deepLink, cienciaGuardBlocked)}

      <!-- 4. Metadados & Trâmite Completo (recolhido por padrão) -->
      <details class="sg-secondary-details" ${ui.detailsOpen ? "open" : ""} ontoggle="window.SCONT_SIGADAER_HUB.setDetailsOpen('${esc(did)}', this.open)">
        <summary>
          <span>Metadados & Trâmite Completo · <span class="sg-sec-meta tabular">${esc(summaryCounters)}</span></span>
        </summary>

        <div>
          <div class="sg-meta-grid">
            <div class="sg-meta-cell"><span>NUP</span><strong class="tabular">${esc(d.nup || "Não informado")}</strong></div>
            <div class="sg-meta-cell"><span>Nº SIGAD</span><strong class="tabular">${esc(d.numero_sigad || "Não informado")}</strong></div>
            <div class="sg-meta-cell"><span>Autor</span><strong>${esc(d.autor || "Não informado")}</strong></div>
            <div class="sg-meta-cell"><span>Data do documento</span><strong class="tabular">${esc(d.data_documento || "Não informada")}</strong></div>
            <div class="sg-meta-cell"><span>Estado bruto</span><strong>${esc(estadoBrutoLabel)}</strong></div>
            <div class="sg-meta-cell"><span>Última ação</span><strong>${esc(d.ultima_acao || "Não informada")}</strong></div>
            <div class="sg-meta-cell"><span>Último encaminhamento</span><strong>${esc(d.ultimo_enc || "Não informado")}</strong></div>
          </div>

          ${Array.isArray(d.marcadores) && d.marcadores.length ? `
            <div class="sg-detail-section">
              <div class="sg-sec-label">Marcadores</div>
              <div class="sg-tags-wrap">
                ${d.marcadores.map((m) => `<span class="sg-subtle-tag">${esc(m)}</span>`).join("")}
              </div>
            </div>` : ""}

          <div class="sg-detail-actions">
            <button
              type="button"
              class="sg-secondary-btn sm"
              ${cache.loading || cienciaGuardBlocked ? "disabled" : ""}
              onclick="window.SCONT_SIGADAER_HUB.loadDocDetail('${esc(did)}')"
            >
              ${SG_ICONS.refresh} <span>${cache.loading ? "Carregando…" : "Recarregar encaminhamentos"}</span>
            </button>
            <button
              type="button"
              class="sg-secondary-btn sm"
              ${expSt.loading || cienciaGuardBlocked ? "disabled" : ""}
              onclick="window.SCONT_SIGADAER_HUB.exportDocCsv('${esc(did)}')"
            >
              ${expSt.loading ? "Exportando…" : "Exportar CSV"}
            </button>
            ${!sensitive ? `
              <span class="sg-sec-meta">Motor IA:</span>
              ${renderAiEnginePillHTML(did, ui)}` : ""}
          </div>

          ${cienciaGuardBlocked ? `
            <div class="sg-guard-note">
              A ciência automática está ligada no SIGADAER. A consulta remota de itens da Caixa de Entrada permanece protegida.
            </div>` : ""}

          ${cache.error ? `<div class="sg-inline-err">${esc(cache.error)}</div>` : ""}
          ${expSt.error ? `<div class="sg-inline-err">${esc(expSt.error)}</div>` : ""}
          ${expSt.url ? `<div class="sg-inline-ok">CSV pronto: <a href="${esc(expSt.url)}" target="_blank" rel="noopener noreferrer">${esc(expSt.filename || "Baixar CSV")} ↗</a></div>` : ""}

          <div class="sg-detail-section">
            <div class="sg-sec-head">
              <span class="sg-sec-label">Encaminhamentos (<span class="tabular">${encs.length}</span>)</span>
              ${cache.loadedAt ? `<span class="sg-sec-meta tabular">Atualizado às ${esc(fmtDateShort(cache.loadedAt))}</span>` : ""}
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
                      ${e.prazo ? `<span class="sg-prazo-pill warn tabular">Prazo: ${esc(e.prazo)}</span>` : ""}
                      ${e.recebido ? `<span class="sg-subtle-tag">Recebido: ${esc(e.recebido)}</span>` : ""}
                      ${e.ciente ? `<span class="sg-subtle-tag">Ciente: ${esc(e.ciente)}</span>` : ""}
                      ${e.resolvido ? `<span class="sg-subtle-tag">Resolvido: ${esc(e.resolvido)}</span>` : ""}
                    </div>
                  </div>`).join("")}
              </div>` : `<div class="sg-muted-copy">Nenhum encaminhamento em cache. Clique em <strong>Recarregar encaminhamentos</strong> para consultar ao vivo.</div>`}
          </div>

          <div class="sg-detail-section">
            <div class="sg-sec-label">Anexos (<span class="tabular">${anexos.length}</span>)</div>
            ${anexos.length ? `
              <div class="sg-mini-rows">
                ${anexos.map((a) => {
                  const attHref = a.url || deepLink;
                  const extBadge = String(a.extensao || "arq").toUpperCase();
                  return `
                    <a class="sg-mini-row sg-att-link" href="${esc(attHref)}" target="_blank" rel="noopener noreferrer" title="Abrir anexo no SIGADAER">
                      <span class="sg-att-main">
                        <span class="sg-att-ext">${esc(extBadge)}</span>
                        <strong>${esc(a.nome || "Anexo")}</strong>
                      </span>
                      <span class="sg-att-meta tabular">${[a.data_anexacao, a.adicionado_por].filter(Boolean).map(esc).join(" · ")} ${SG_ICONS.external}</span>
                    </a>`;
                }).join("")}
              </div>` : `<div class="sg-muted-copy">Nenhum anexo listado em cache.</div>`}
          </div>

          <div class="sg-detail-section">
            <div class="sg-sec-label">Expedições (<span class="tabular">${expedicoes.length}</span>)</div>
            ${expedicoes.length ? `
              <div class="sg-mini-rows">
                ${expedicoes.map((ex) => `
                  <div class="sg-mini-row">
                    <strong>${esc(ex.numero_expedicao || "Expedição")}</strong>
                    <span class="tabular">${[ex.om_destino, ex.meio, ex.status, ex.data_expedicao].filter(Boolean).map(esc).join(" · ")}</span>
                  </div>`).join("")}
              </div>` : `<div class="sg-muted-copy">Nenhuma expedição registrada em cache.</div>`}
          </div>

          <div class="sg-readonly-foot">
            Edição, assinatura com token e expedição permanecem no SIGADAER oficial.
          </div>
        </div>
      </details>
    `;
  }

  // ---- PORTAL MODALS (FIXOS EM document.body, z-index: 9999, SCROLL LOCK) ----

  function renderMobileDetailSheetHTML() {
    if (isDesktopMasterDetail()) return "";
    const sel = getSelectedItem();
    if (!sel) return "";
    const titleLabel = sel.kind === "proc"
      ? (sel.data.nup || "Processo")
      : (sel.data.numero ? `${sel.data.tipo || "Ofício"} ${sel.data.numero}` : "Expediente SIGADAER");
    return `
      <div class="sg-modal-backdrop is-detail-sheet is-fullscreen-reader" onclick="if(event.target===this)window.SCONT_SIGADAER_HUB.closeExpandedCard()">
        <div class="sg-modal-sheet sg-detail-sheet is-fullscreen-reader" role="dialog" aria-modal="true" aria-label="Detalhes do expediente SIGADAER">
          <div class="sg-modal-topbar md-mobile-bar is-always-visible">
            <button type="button" class="md-back-btn sg-back-btn" onclick="window.SCONT_SIGADAER_HUB.closeExpandedCard()">
              ← Voltar
            </button>
            <span class="md-bar-title">${esc(titleLabel)}</span>
          </div>
          <div class="sg-modal-body" id="sg-expanded-body">
            ${renderSelectedDetailInnerHTML(sel)}
          </div>
        </div>
      </div>
    `;
  }

  function renderMobileActionSheetHTML() {
    if (!sg.overflowOpen || !isMobileViewport()) return "";
    return `
      <div class="sg-modal-backdrop is-action-sheet" onclick="if(event.target===this)window.SCONT_SIGADAER_HUB.closeOverflowMenu()">
        <div class="sg-action-sheet" role="dialog" aria-modal="true" aria-label="Mais ações SIGADAER">
          <div class="sg-action-sheet-group">
            <div class="sg-action-sheet-header">SIGADAER</div>
            <button type="button" class="sg-action-sheet-btn" onclick="window.SCONT_SIGADAER_HUB.triggerSigadaerLogin()">
              Renovar sessão
            </button>
            <button type="button" class="sg-action-sheet-btn" onclick="window.SCONT_SIGADAER_HUB.openPatternsModal()">
              Padrões e Frases
            </button>
            <button type="button" class="sg-action-sheet-btn" ${sg.syncBusy ? "disabled" : ""} onclick="window.SCONT_SIGADAER_HUB.triggerSync('fast')">
              ${sg.syncBusy === "fast" ? "Atualizando…" : "Atualizar Rápido"}
            </button>
            <button type="button" class="sg-action-sheet-btn" ${sg.syncBusy ? "disabled" : ""} onclick="window.SCONT_SIGADAER_HUB.triggerSync('full')">
              ${sg.syncBusy === "full" ? "Sincronizando…" : "Sincronizar Tudo"}
            </button>
          </div>
          <button type="button" class="sg-action-sheet-cancel" onclick="window.SCONT_SIGADAER_HUB.closeOverflowMenu()">
            Cancelar
          </button>
        </div>
      </div>
    `;
  }

  function renderPatternsModalHTML() {
    if (!sg.patternsModal.open) return "";
    const tab = sg.patternsModal.tab;
    const qn = norm(sg.patternsModal.q || "");
    const allPatterns = getPadroesMinerados();
    const allFrases = getFrasesCadastradas();

    const filteredPatterns = allPatterns.filter((p) =>
      !qn || norm(`${p.titulo} ${p.gatilho_resumo} ${fmtCategoryLabel(p.categoria)} ${p.destinatario_padrao} ${fmtActionLabel(p.acao_padrao)} ${p.modelo_texto}`).includes(qn)
    );
    const filteredFrases = allFrases.filter((f) =>
      !qn || norm(`${f.texto} ${fmtCategoryLabel(f.categoria)} ${fmtOriginLabel(f.origem)}`).includes(qn)
    );

    return `
      <div class="sg-modal-backdrop" onclick="if(event.target===this)window.SCONT_SIGADAER_HUB.closePatternsModal()">
        <div class="sg-modal-sheet sg-patterns-sheet" role="dialog" aria-modal="true" aria-label="Memória da Subseção de Contratos">
          <div class="sg-sheet-grabber" aria-hidden="true"><span></span></div>
          <div class="sg-modal-topbar">
            <div class="sg-modal-title-group">
              <h3 class="sg-modal-title">Memória da Subseção</h3>
              <span class="sg-modal-sub">Subseção de Contratos</span>
            </div>
            <button type="button" class="sg-close-btn" aria-label="Fechar" onclick="window.SCONT_SIGADAER_HUB.closePatternsModal()">×</button>
          </div>

          <div class="sg-modal-toolbar">
            <div class="sg-segmented sg-modal-seg" role="tablist">
              <button type="button" role="tab" aria-selected="${tab === "patterns" ? "true" : "false"}" class="sg-seg-btn ${tab === "patterns" ? "active" : ""}" onclick="window.SCONT_SIGADAER_HUB.setPatternsTab('patterns')">
                <span>Padrões Minerados</span>
                <span class="sg-seg-count tabular">${allPatterns.length}</span>
              </button>
              <button type="button" role="tab" aria-selected="${tab === "frases" ? "true" : "false"}" class="sg-seg-btn ${tab === "frases" ? "active" : ""}" onclick="window.SCONT_SIGADAER_HUB.setPatternsTab('frases')">
                <span>Frases Cadastradas</span>
                <span class="sg-seg-count tabular">${allFrases.length}</span>
              </button>
            </div>

            <div class="sg-modal-search-row">
              <input
                id="sg-patterns-search"
                type="search"
                class="sg-input"
                placeholder="${tab === "patterns" ? "Filtrar padrões operacionais…" : "Filtrar frases de despacho…"}"
                value="${esc(sg.patternsModal.q || "")}"
                oninput="window.SCONT_SIGADAER_HUB.setPatternsQuery(this.value)"
              />
              <button type="button" class="sg-primary-btn sm ${sg.mineBusy ? "is-busy" : ""}" ${sg.mineBusy ? "disabled" : ""} onclick="window.SCONT_SIGADAER_HUB.triggerMinePatterns()">
                ${sg.mineBusy ? "Atualizando…" : "Atualizar Padrões"}
              </button>
            </div>
          </div>

          <div class="sg-modal-body" id="sg-patterns-body">
            ${tab === "patterns" ? `
              <div class="sg-patterns-list">
                ${filteredPatterns.length ? filteredPatterns.map((p) => `
                  <article class="sg-pattern-row">
                    <div class="sg-pattern-top">
                      <strong>${esc(p.titulo)}</strong>
                      <span class="sg-sec-meta">${esc(fmtOriginLabel(p.origem))}${p.uso_count ? ` · ${p.uso_count}×` : ""}</span>
                    </div>
                    <div class="sg-pattern-route">
                      <span class="sg-subtle-tag">${esc(p.gatilho_resumo || fmtCategoryLabel(p.categoria))}</span>
                      <span class="sg-route-arrow" aria-hidden="true">→</span>
                      <span class="sg-prazo-pill info">${esc(fmtActionLabel(p.acao_padrao))}</span>
                      ${p.destinatario_padrao ? `<span class="sg-subtle-tag">${esc(p.destinatario_padrao)}</span>` : ""}
                      <span class="sg-subtle-tag">${esc(fmtCategoryLabel(p.categoria))}</span>
                    </div>
                    <div class="sg-pattern-body">${esc(p.modelo_texto)}</div>
                  </article>`).join("") : `<div class="sg-empty-state">Nenhum padrão encontrado. Clique em <strong>Atualizar Padrões</strong> para minerar o histórico.</div>`}
              </div>` : `
              <div class="sg-patterns-list">
                ${filteredFrases.length ? filteredFrases.map((f) => `
                  <article class="sg-pattern-row">
                    <div class="sg-pattern-top">
                      <span class="sg-subtle-tag">${esc(fmtCategoryLabel(f.categoria))}</span>
                      <span class="sg-sec-meta">${esc(fmtOriginLabel(f.origem))} · ${f.uso_count || 1} uso(s)</span>
                    </div>
                    <div class="sg-pattern-body">${esc(f.texto)}</div>
                  </article>`).join("") : `<div class="sg-empty-state">Nenhuma frase de despacho encontrada.</div>`}
              </div>`}
          </div>
        </div>
      </div>
    `;
  }

  function setBackgroundScrollLock(locked) {
    if (typeof document === "undefined") return;
    document.documentElement.classList.toggle("sg-modal-lock", !!locked);
    document.body.classList.toggle("sg-modal-lock", !!locked);
  }

  function syncModalPortal() {
    if (typeof document === "undefined" || !document.body) return;
    if (!isCurrentTab()) {
      const existing = document.getElementById("sg-modal-portal");
      if (existing) existing.innerHTML = "";
      setBackgroundScrollLock(false);
      return;
    }
    const html = [
      renderMobileDetailSheetHTML(),
      renderPatternsModalHTML(),
      renderMobileActionSheetHTML(),
    ].filter(Boolean).join("").trim();

    let portal = document.getElementById("sg-modal-portal");
    if (!html) {
      if (portal) portal.innerHTML = "";
      setBackgroundScrollLock(false);
      return;
    }
    if (!portal) {
      portal = document.createElement("div");
      portal.id = "sg-modal-portal";
      document.body.appendChild(portal);
    }
    const wasOpen = Boolean(portal && portal.innerHTML.trim());
    portal.innerHTML = html;
    if (wasOpen) {
      portal.querySelectorAll(".sg-modal-sheet, .sg-modal-backdrop, .sg-detail-card").forEach((el) => {
        el.style.animation = "none";
      });
    }
    setBackgroundScrollLock(true);
  }

  function renderMobileHomeHTML() {
    const sh = sg.sessionHealth;
    const isExpired = sh && (sh.ok === false || sh.reason === "session_expired");
    const sessCls = isExpired ? "err" : (sh && sh.ok ? "ok" : "neutral");
    const sessLabel = isExpired ? "Sessão expirada" : (sh && sh.ok ? "Sessão ativa" : "Sessão não verificada");
    const pendingAi = getPendingAiCount();
    const caixaIcons = {
      CAIXA_ENTRADA: "inbox",
      ACOMPANHAMENTOS: "clock",
      DOCUMENTOS_DO_SETOR: "folder",
      RASCUNHOS: "edit",
      EXPEDIDOS: "send",
      PROCESSOS: "layers",
    };
    return `
      <div class="sg-mob-home">
        <div class="sh-rem-header">
          <div>
            <h1 class="sh-rem-title">SIGADAER</h1>
            <div class="sh-rem-sub">
              <span class="sg-sess-dot-pill ${sessCls}" style="margin-top:4px;"><span class="sg-dot" aria-hidden="true"></span><span>${esc(sessLabel)}</span></span>
            </div>
          </div>
          <div style="display:flex;align-items:center;gap:6px;">
            <button type="button" class="sg-secondary-btn sm" ${sg.syncBusy ? "disabled" : ""} onclick="window.SCONT_SIGADAER_HUB.triggerSync('fast')" aria-label="Atualizar SIGADAER">${ic("refresh", 14)}</button>
            <button type="button" class="sg-secondary-btn sm" onclick="window.SCONT_SIGADAER_HUB.toggleOverflowMenu()" aria-label="Mais ações SIGADAER">${ic("more", 16)}</button>
          </div>
        </div>

        ${renderSessionBannerHTML()}
        ${renderRemindersGridHTML()}

        <div class="sh-rem-group-title">Caixas SIGADAER</div>
        <div class="sh-rem-list">
          ${CAIXAS.map((cx) => {
            const count = getCaixaCount(cx.key);
            return `
              <button type="button" class="sh-rem-row" onclick="window.SCONT_SIGADAER_HUB.setCaixa('${cx.key}')">
                <span class="zm-mb-ico blue">${ic(caixaIcons[cx.key] || "folder", 17)}</span>
                <span class="sh-rem-row-label">${esc(cx.full || cx.label)}</span>
                <span class="sh-rem-row-count tabular">${count || ""}</span>
                <span class="sh-rem-row-chev" aria-hidden="true">${ic("chevron-right", 16)}</span>
              </button>`;
          }).join("")}
        </div>

        <div class="sh-rem-group-title">Ferramentas</div>
        <div class="sh-rem-list">
          ${pendingAi > 0 ? `
            <button type="button" class="sh-rem-row" onclick="window.SCONT_SIGADAER_HUB.triggerAnalyzePending()">
              <span class="sh-rem-row-ico purple">${ic("sparkles", 15)}</span>
              <span class="sh-rem-row-label">Analisar pendentes com IA</span>
              <span class="sh-rem-row-count tabular">${pendingAi}</span>
              <span class="sh-rem-row-chev" aria-hidden="true">${ic("chevron-right", 16)}</span>
            </button>` : ""}
          <button type="button" class="sh-rem-row" onclick="window.SCONT_SIGADAER_HUB.openPatternsModal()">
            <span class="sh-rem-row-ico blue">${ic("clipboard-list", 15)}</span>
            <span class="sh-rem-row-label">Memória: Padrões e Frases</span>
            <span class="sh-rem-row-chev" aria-hidden="true">${ic("chevron-right", 16)}</span>
          </button>
        </div>
      </div>`;
  }

  function getMobileListTitle() {
    if (sg.quickFilter === "vencido") return "Prazo vencido";
    if (sg.quickFilter === "nao_lido") return "Não lidos";
    if (sg.quickFilter === "expira7") return "Expira em 7 dias";
    const cx = CAIXAS.find((c) => c.key === sg.caixa);
    return cx ? (cx.full || cx.label) : "SIGADAER";
  }

  function renderBody() {
    const deskMode = isDesktopMasterDetail();
    const mobMode = !deskMode;
    let sel = getSelectedItem();
    if (!sel && deskMode && sg.loaded) {
      const items = getFilteredItems();
      if (items.length > 0) {
        const first = items[0];
        sg.selectedKey = sg.caixa === "PROCESSOS" && !sg.remoteSearch.active
          ? `proc:${first.proc_id}`
          : `doc:${first.doc_id}`;
        sel = getSelectedItem();
      }
    }
    syncModalPortal();
    if (sel?.kind === "doc") {
      const did = String(sel.data.doc_id);
      const cache = hydrateDocCacheFromDb(sel.data);
      if (cache?.pdfUrl) {
        scheduleRenderPdfCanvas(did);
      } else if (!cache?.pdfLoading && !cache?.pdfError && !cache?.autoFetchAttempted) {
        cache.autoFetchAttempted = true;
        window.setTimeout(() => {
          if (isCurrentTab() && sg.selectedKey === `doc:${did}`) {
            window.SCONT_SIGADAER_HUB.loadOficioPdf(did, true);
          }
        }, 60);
      }
    }
    if (mobMode && sg.mobileLevel !== "list" && !sel) {
      return `
        <div class="sg-wrap is-mobile-home">
          <div class="sh-subtab-scroll">${renderMobileHomeHTML()}</div>
        </div>`;
    }
    if (mobMode) {
      return `
        <div class="sg-wrap is-mobile-l2-list">
          <div class="sh-rem-l2-bar sg-mob-l2-bar">
            <button type="button" class="sh-rem-back-btn" onclick="window.SCONT_SIGADAER_HUB.backToMobileHome()">
              <span aria-hidden="true">‹</span>
              <span>SIGADAER</span>
            </button>
            <div class="sh-rem-l2-title-wrap">
              <h1 class="sh-rem-l2-title">${esc(getMobileListTitle())}</h1>
            </div>
            <button type="button" class="sg-secondary-btn sm" onclick="window.SCONT_SIGADAER_HUB.toggleOverflowMenu()" aria-label="Mais ações">${ic("more", 16)}</button>
          </div>
          ${renderSessionBannerHTML()}
          ${renderSegmentedControlHTML()}
          <div class="sg-workspace">
            <div class="sg-master-col">
              ${renderUnifiedSearchHTML()}
              <div class="sg-mail-list" id="sg-list-slot">
                ${renderListHTML()}
              </div>
            </div>
          </div>
        </div>`;
    }
    return `
      <div class="sg-wrap">
        ${renderCompactHeaderHTML()}
        ${renderRemindersGridHTML()}
        ${renderSegmentedControlHTML()}
        <div class="sg-workspace">
          <div class="sg-master-col">
            ${renderUnifiedSearchHTML()}
            <div class="sg-mail-list" id="sg-list-slot">
              ${renderListHTML()}
            </div>
          </div>
          <aside class="sg-detail-col" id="sg-desktop-detail-slot" aria-label="Leitura e ações do expediente SIGADAER">
            ${renderSelectedDetailInnerHTML(sel)}
          </aside>
        </div>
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
    const inlineSlot = document.getElementById("sg-search-inline-slot");
    if (inlineSlot) {
      const hasQuery = String(sg.q || "").trim().length > 0;
      inlineSlot.innerHTML = hasQuery ? `
        <button type="button" class="sg-search-acervo-btn" ${sg.remoteSearch.loading ? "disabled" : ""} onclick="window.SCONT_SIGADAER_HUB.triggerRemoteSearch()">
          ${sg.remoteSearch.loading ? "Buscando…" : "Buscar no acervo ↵"}
        </button>` : "";
    }
  }

  function rerender(opts = {}) {
    if (!isCurrentTab()) {
      syncModalPortal();
      return;
    }
    const root = document.getElementById("sigadaer-hub-root");
    if (!root) return;
    const activeEl = document.activeElement;
    // Evita destruir o compositor ou causar flicker enquanto o usuário digita em "Ações do Expediente"
    if (!opts.force && activeEl && activeEl.closest && activeEl.closest(".sg-actions-card")) {
      sg._deferredRerender = true;
      updateListOnly();
      return;
    }
    const keepId = activeEl && activeEl.id ? activeEl.id : "";
    const selStart = keepId && typeof activeEl.selectionStart === "number" ? activeEl.selectionStart : null;
    const expandedBody = document.getElementById("sg-expanded-body") || document.getElementById("sg-patterns-body");
    const expandedScroll = expandedBody ? expandedBody.scrollTop : 0;
    const desktopDetail = document.getElementById("sg-desktop-detail-slot");
    const desktopDetailScroll = desktopDetail ? desktopDetail.scrollTop : 0;

    root.innerHTML = renderBody();

    if (expandedScroll > 0) {
      const nextBody = document.getElementById("sg-expanded-body") || document.getElementById("sg-patterns-body");
      if (nextBody) nextBody.scrollTop = expandedScroll;
    }
    if (desktopDetailScroll > 0) {
      const nextDesk = document.getElementById("sg-desktop-detail-slot");
      if (nextDesk) nextDesk.scrollTop = desktopDetailScroll;
    }
    if (keepId) {
      const el = document.getElementById(keepId);
      if (el) {
        try { el.focus({ preventScroll: true }); } catch (_) { el.focus(); }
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
          <span class="sh-muted-line">Vínculo por contrato ou NUP do PAG</span>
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

  // ---- ACTIONS (ROTEAMENTO HIBRIDO DE IA + ESCRITA EM 2 ETAPAS) ----

  async function runAnalyzeDoc(docId, overrideUseLocal) {
    const did = String(docId);
    const doc = sg.docs.find((d) => String(d.doc_id) === did)
      || (sg.remoteSearch.items || []).find((d) => String(d.doc_id) === did);
    if (!doc) return;
    const ui = ensureDocUi(doc);
    if (ui.analyzing) return;

    const useLocal = typeof overrideUseLocal === "boolean" ? overrideUseLocal : !!ui.useLocalAi;
    ui.useLocalAi = useLocal;
    ui.aiError = null;
    ui.lastAiAction = "analyze_doc";

    if (useLocal && !isLocalAiAvailable()) {
      rerender();
      toast("IA local indisponível no momento. Você pode enfileirar para processamento local.");
      return;
    }

    ui.analyzing = true;
    rerender();

    // Modo Gemini (padrao): funciona em qualquer dispositivo
    const extraCtx = getAttachedRefsContextForDoc(did);
    if (!useLocal) {
      if (sg.agentOnline && sg.sessionHealth?.ok) {
        const job = await enqueueSigadaer("analyze_doc", {
          doc_id: did,
          caixa: doc.caixa || "",
          deep_link: doc.deep_link || "",
          ai_mode: "cloud",
          ...(extraCtx ? { extra_context: extraCtx } : {}),
        }, {
          toastTitle: "Analisando documento",
          toastDetail: "Lendo PDF integral e consultando Gemini…",
        });
        if (job && job.id) {
          watchJob(job.id, { type: "analyze_doc", docId: did, aiMode: "cloud" });
          return;
        }
      }
      // Fallback direto pela API Gemini do Hub (respeitando bloqueio de texto integral indisponível)
      try {
        await analyzeDocViaHubGemini(doc, extraCtx);
        ui.analyzing = false;
        ui.aiError = null;
        toast("Análise concluída via Gemini.");
      } catch (err) {
        ui.analyzing = false;
        ui.aiError = {
          code: "AI_ERROR",
          message: String(err.message || err || "Não foi possível consultar a API Gemini."),
          cloudSent: true,
        };
      }
      rerender();
      return;
    }

    // Modo IA Local (documentos sensiveis)
    const job = await enqueueSigadaer("analyze_doc", {
      doc_id: did,
      caixa: doc.caixa || "",
      deep_link: doc.deep_link || "",
      ai_mode: "local",
      ...(extraCtx ? { extra_context: extraCtx } : {}),
    }, {
      toastTitle: "Analisando com IA local",
      toastDetail: "Processamento restrito a este computador…",
    });

    if (job && job.id) {
      watchJob(job.id, { type: "analyze_doc", docId: did, aiMode: "local" });
    } else {
      ui.analyzing = false;
      rerender();
    }
  }

  async function queueForLocalAi(docId) {
    const did = String(docId);
    const doc = sg.docs.find((d) => String(d.doc_id) === did)
      || (sg.remoteSearch.items || []).find((d) => String(d.doc_id) === did);
    if (!doc) return;
    const ui = ensureDocUi(doc);
    const job = await enqueueSigadaer("analyze_doc", {
      doc_id: did,
      caixa: doc.caixa || "",
      deep_link: doc.deep_link || "",
      ai_mode: "local",
      queue_for_local_ai: true,
    }, {
      toastTitle: "Enfileirado para IA local",
      toastDetail: "Será processado quando o serviço de IA local estiver disponível.",
    });
    if (job && job.id) {
      ui.localQueued = true;
      ui.localQueueJobId = job.id;
      ui.aiError = null;
      watchJob(job.id, { type: "analyze_doc", docId: did, aiMode: "local" });
      rerender();
    }
  }

  async function runSuggestReply(docId, { comando, modo = "auto", tipoDoc = "" }, overrideUseLocal) {
    const did = String(docId);
    const doc = sg.docs.find((d) => String(d.doc_id) === did)
      || (sg.remoteSearch.items || []).find((d) => String(d.doc_id) === did);
    if (!doc) return;
    const cmd = String(comando || "").trim();
    if (!cmd) {
      toast("Digite um comando para gerar a sugestão.");
      return;
    }
    const ui = ensureDocUi(doc);
    if (ui.suggesting) return;

    const useLocal = typeof overrideUseLocal === "boolean" ? overrideUseLocal : !!ui.useLocalAi;
    ui.useLocalAi = useLocal;
    ui.aiError = null;
    ui.lastAiAction = "suggest_reply";
    ui.lastSuggestArgs = { comando: cmd, modo, tipoDoc };

    if (useLocal && !isLocalAiAvailable()) {
      rerender();
      toast("IA local indisponível no momento. Enfileire para processamento local ou use Frases Cadastradas.");
      return;
    }

    ui.suggesting = true;
    rerender();

    if (!useLocal) {
      if (sg.agentOnline && sg.sessionHealth?.ok) {
        const job = await enqueueSigadaer("suggest_reply", {
          doc_id: did,
          comando: cmd,
          modo,
          tipo_documento: tipoDoc,
          caixa: doc.caixa || "",
          deep_link: doc.deep_link || "",
          ai_mode: "cloud",
        }, {
          toastTitle: "Gerando sugestão",
          toastDetail: "Consultando Gemini…",
        });
        if (job && job.id) {
          watchJob(job.id, { type: "suggest_reply", docId: did, aiMode: "cloud" });
          return;
        }
      }
      try {
        const sug = await suggestReplyViaHubGemini(doc, { comando: cmd, modo, tipoDoc });
        ui.suggesting = false;
        ui.aiError = null;
        const c = ui.composer;
        c.acao = sug.acao || c.acao;
        c.tipoDoc = sug.tipo_documento || c.tipoDoc;
        c.texto = sug.texto_sugerido || c.texto;
        c.justificativa = sug.justificativa || "";
        c.modeloUsado = sug.modelo_usado || "Gemini (Hub)";
        c.initialized = true;
        toast("Sugestão gerada via Gemini.");
      } catch (err) {
        ui.suggesting = false;
        ui.aiError = {
          code: "AI_ERROR",
          message: String(err.message || err || "Não foi possível gerar a sugestão."),
          cloudSent: true,
        };
      }
      rerender();
      return;
    }

    const job = await enqueueSigadaer("suggest_reply", {
      doc_id: did,
      comando: cmd,
      modo,
      tipo_documento: tipoDoc,
      caixa: doc.caixa || "",
      deep_link: doc.deep_link || "",
      ai_mode: "local",
    }, {
      toastTitle: "Gerando sugestão local",
      toastDetail: "Processamento restrito a este computador…",
    });

    if (job && job.id) {
      watchJob(job.id, { type: "suggest_reply", docId: did, aiMode: "local" });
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
    const acao = normalizeAcaoKey(c.acao);

    if (acao === "encaminhar") {
      if (!String(c.destinatario || "").trim()) {
        toast("Selecione um destinatário do SIGADAER antes de enviar para a fila.");
        return;
      }
      action = "forward";
      const tipoFinal = c.tipoEnc || "Providência";
      const isProv = tipoFinal === "Providência";
      const prazoIso = isProv ? (c.prazo || (c.prazoDiasUteis ? addBusinessDaysIso(c.prazoDiasUteis) : "")) : "";
      params = {
        doc_id: did,
        destinatario: String(c.destinatario).trim(),
        tipo: tipoFinal,
        despacho: String(c.texto || "").trim(),
      };
      if (c.destinatarioValue) params.destinatario_value = String(c.destinatarioValue).trim();
      if (isProv && prazoIso) params.prazo = fmtIsoDateBr(prazoIso);
    } else if (acao === "ciencia") {
      action = "batch_action";
      const targetCaixa = docBelongsToCaixa(doc, "CAIXA_ENTRADA")
        ? "CAIXA_ENTRADA"
        : (doc.caixa || "CAIXA_ENTRADA");
      params = {
        operation: "register_science",
        caixa: targetCaixa,
        doc_ids: [did],
        explicit_request: true,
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
      toastDetail: "Validando dados em modo seguro…",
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
        throw new Error("Não foi possível obter o identificador da execução.");
      }
    } catch (err) {
      ui.exec = {
        ...ui.exec,
        stage: "error",
        error: String(err?.message || err || "Falha ao autorizar execução."),
      };
      rerender();
    }
  }

  // ---- PUBLIC API ----

  window.SCONT_SIGADAER_HUB = {
    init() {
      ensureTabMounted();
      bindGlobalEvents();
      subscribeRealtime();
      return loadAll(false);
    },
    teardown() {
      if (sg.reloadTimer) { clearTimeout(sg.reloadTimer); sg.reloadTimer = null; }
      Object.values(sg.jobPollTimers).forEach((t) => clearTimeout(t));
      sg.jobPollTimers = {};
      sg.channel?.stopWatch?.();
      if (sg.channel && sb()) {
        try { sb().removeChannel(sg.channel); } catch (_) {}
        sg.channel = null;
      }
      setBackgroundScrollLock(false);
      const btn = document.querySelector('.tab-btn[data-tab="sigadaer_hub"]');
      if (btn) btn.remove();
      const portal = document.getElementById("sg-modal-portal");
      if (portal) portal.remove();
      const inner = document.querySelector(".tab-bar-inner");
      if (inner) inner.classList.remove("has-sigadaer-hub");
    },
    ensureTabMounted,
    reload: () => loadAll(true),
    render,
    rerender,
    openDoc(docId) {
      const did = String(docId || "").trim();
      if (!did) return;
      sg.mobileLevel = "list";
      if (host().switchTab) host().switchTab("sigadaer_hub", { preserveSublevel: true });
      sg.selectedKey = `doc:${did}`;
      rerender();
      if (!sg.docs.some((d) => String(d.doc_id) === did)) {
        loadAll(true);
      } else {
        prefetchDocRaw(did);
        window.SCONT_SIGADAER_HUB.loadOficioPdf(did, true);
      }
    },
    onRealtimeDocChange(rec) {
      if (!rec || !rec.doc_id) return;
      const did = String(rec.doc_id);
      const idx = sg.docs.findIndex((d) => String(d.doc_id) === did);
      if (idx >= 0) {
        sg.docs[idx] = { ...sg.docs[idx], ...rec };
      } else {
        sg.docs.unshift(rec);
      }
      updateSigadaerTabBadge();
      rerender();
    },
    getLinkedForContrato,
    renderContractSectionHTML,
    getOverviewItems() {
      const entrada = sg.docs.filter((d) => docBelongsToCaixa(d, "CAIXA_ENTRADA"));
      return entrada.map((d) => {
        const triage = getTriage(d.doc_id);
        const prazoIso = effectivePrazoIso(d, triage);
        const days = daysUntilIsoDate(prazoIso);
        return {
          doc_id: String(d.doc_id),
          numero: d.numero || d.numero_sigad || `#${d.doc_id}`,
          assunto: d.assunto || "Expediente sem assunto",
          om_origem: d.om_origem || "",
          tipo: d.tipo || "Documento",
          nao_lido: Boolean(d.nao_lido),
          prioridade: triage?.prioridade || "",
          resumo: triage?.resumo_curto || d.ultima_acao || "",
          contrato_id: d.contrato_id, prazo_iso: prazoIso || "",
          dias_prazo: days,
        };
      });
    },
    openZimbraFromOverview(msgId) {
      if (window.SCONT_ZIMBRA_HUB && typeof window.SCONT_ZIMBRA_HUB.selectMessage === "function") {
        window.SCONT_ZIMBRA_HUB.selectMessage(msgId);
      }
      if (host().switchTab) host().switchTab("zimbra_hub", { preserveSublevel: true });
    },
    resetToHome() {
      sg.mobileLevel = "home";
      sg.overflowOpen = false;
      sg.modal = null;
      sg.patternsModal.open = false;
      sg.selectedKey = "";
      sg.q = "";
      document.documentElement.classList.remove("sg-modal-lock");
      document.body.classList.remove("sg-modal-lock");
      rerender();
    },
    onTabLeave() {
      sg.overflowOpen = false;
      sg.patternsModal.open = false;
      sg.destAcOpenFor = "";
      syncModalPortal();
    },
    isOverflowOpen() {
      return Boolean(sg.overflowOpen);
    },
    isDestAcOpen() {
      return Boolean(sg.destAcOpenFor);
    },
    closeDestAc() {
      if (!sg.destAcOpenFor) return;
      const prevDid = sg.destAcOpenFor;
      sg.destAcOpenFor = "";
      const dd = document.getElementById(`sg-dest-dropdown-${prevDid}`);
      if (dd) dd.style.display = "none";
    },
    onJobUpdate(job) {
      if (!job || job.plugin !== "sigadaer") return;
      const st = String(job.status || "").toLowerCase();
      if (st === "completed" || st === "failed" || st === "cancelled" || st === "awaiting_approval") {
        handleJobFinished(job);
      }
    },
    toggleOverflowMenu() {
      const willOpen = !sg.overflowOpen;
      if (willOpen) window.SCONT_OVERLAYS?.closeAllExcept(isMobileViewport() ? "sg_modal" : "sg_overflow");
      sg.overflowOpen = willOpen;
      rerender();
    },
    closeOverflowMenu() {
      sg.overflowOpen = false;
      rerender();
    },
    setOriginFilter() {
      sg.originFilter = "sigadaer";
      sg.remoteSearch.active = false;
      sg.remoteSearch.error = "";
      rerender();
    },
    setCaixa(caixaKey) {
      sg.caixa = caixaKey;
      sg.quickFilter = "all";
      sg.remoteSearch.active = false;
      sg.remoteSearch.error = "";
      sg.selectedKey = "";
      if (isMobileViewport()) sg.mobileLevel = "list";
      rerender();
    },
    backToMobileHome() {
      sg.mobileLevel = "home";
      sg.selectedKey = "";
      sg.q = "";
      rerender();
    },
    clearQuickFilter() {
      sg.quickFilter = "all";
      rerender();
    },
    clickPendencia(chave) {
      const fromMobileHome = isMobileViewport() && sg.mobileLevel !== "list";
      sg.remoteSearch.active = false;
      sg.remoteSearch.error = "";
      if (chave === "subordinados_vencidos") {
        sg.caixa = fromMobileHome ? "DOCUMENTOS_DO_SETOR" : (sg.caixa === "DOCUMENTOS_DO_SETOR" ? "CAIXA_ENTRADA" : "DOCUMENTOS_DO_SETOR");
        sg.quickFilter = "all";
      } else if (chave === "prazo_vencido") {
        sg.caixa = "CAIXA_ENTRADA";
        sg.quickFilter = fromMobileHome ? "vencido" : (sg.quickFilter === "vencido" ? "all" : "vencido");
      } else if (chave === "nao_lidos") {
        sg.caixa = "CAIXA_ENTRADA";
        sg.quickFilter = fromMobileHome ? "nao_lido" : (sg.quickFilter === "nao_lido" ? "all" : "nao_lido");
      } else if (chave === "expira_7_dias") {
        sg.caixa = "CAIXA_ENTRADA";
        sg.quickFilter = fromMobileHome ? "expira7" : (sg.quickFilter === "expira7" ? "all" : "expira7");
      }
      sg.selectedKey = "";
      if (isMobileViewport()) sg.mobileLevel = "list";
      rerender();
    },
    setQuery(val) {
      sg.q = String(val || "");
      updateListOnly();
    },
    selectItem(key) {
      if (!isDesktopMasterDetail() && !sg.selectedKey) {
        const listEl = document.getElementById("sg-list-slot");
        if (listEl) sg.mobileListScroll = listEl.scrollTop;
      }
      sg.selectedKey = key;
      sg.overflowOpen = false;
      if (String(key || "").startsWith("doc:")) {
        const did = String(key).slice(4);
        const doc = sg.docs.find((d) => String(d.doc_id) === did)
          || (sg.remoteSearch.items || []).find((d) => String(d.doc_id) === did);
        const cache = doc ? hydrateDocCacheFromDb(doc) : (sg.detailCache[did] || {});
        if (doc) prefetchDocRaw(doc);
        rerender();
        if (cache?.pdfUrl) {
          scheduleRenderPdfCanvas(did);
        } else if (doc && !cache?.pdfLoading && !cache?.pdfError) {
          window.SCONT_SIGADAER_HUB.loadOficioPdf(did, true);
        }
        return;
      }
      rerender();
    },
    closeExpandedCard() {
      const savedScroll = Number(sg.mobileListScroll || 0);
      sg.selectedKey = "";
      rerender();
      if (savedScroll > 0) {
        requestAnimationFrame(() => {
          const listEl = document.getElementById("sg-list-slot");
          if (listEl) listEl.scrollTop = savedScroll;
        });
      }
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
      sg.mobileLevel = "list";
      if (host().switchTab) host().switchTab("sigadaer_hub", { preserveSublevel: true });
    },
    openContrato(numeroContrato) {
      if (window.SCONT_SILOMS_HUB && typeof window.SCONT_SILOMS_HUB.openContrato === "function") {
        window.SCONT_SILOMS_HUB.openContrato(numeroContrato);
      }
    },
    openLinkedEvent(eventId) {
      if (window.SCONT_EVENTOS && typeof window.SCONT_EVENTOS.openEventOrAlert === "function") {
        window.SCONT_EVENTOS.openEventOrAlert(eventId);
      }
    },
    openEventosForDoc() {
      if (window.SCONT_SILOMS_HUB?.openMobileSection) {
        window.SCONT_SILOMS_HUB.openMobileSection("eventos");
      } else if (window.SCONT_SILOMS_HUB?.setSubtab) {
        window.SCONT_SILOMS_HUB.setSubtab("eventos");
      }
      if (host().switchTab) host().switchTab("siloms_hub", { preserveSublevel: true });
    },
    toggleRitoPicker(docId) {
      const doc = sg.docs.find((d) => String(d.doc_id) === String(docId)) || { doc_id: docId };
      const ui = ensureDocUi(doc);
      ui.ritoPickerOpen = !ui.ritoPickerOpen;
      rerender();
    },
    async linkDocToEvent(docId, eventId) {
      const did = String(docId || "");
      const doc = sg.docs.find((d) => String(d.doc_id) === did)
        || (sg.remoteSearch.items || []).find((d) => String(d.doc_id) === did);
      if (!doc || !eventId) return;
      const ui = ensureDocUi(doc);
      const refVal = String(doc.numero_sigad || doc.numero || did).trim();
      ui.ritoLinking = true;
      rerender();
      try {
        if (!sb()) throw new Error("Supabase indisponível.");
        const { error } = await sb()
          .from("contract_events")
          .update({ sigad_oficio: refVal })
          .eq("id", eventId);
        if (error) throw error;
        if (window.SCONT_EVENTOS?.reload) {
          await window.SCONT_EVENTOS.reload();
        }
        ui.ritoPickerOpen = false;
        toast(`Ofício ${refVal} vinculado ao Rito com sucesso.`);
      } catch (err) {
        toast(`Não foi possível vincular ao Rito: ${err?.message || "erro desconhecido"}`);
      } finally {
        ui.ritoLinking = false;
        rerender();
      }
    },
    setDetailsOpen(docId, isOpen) {
      const doc = sg.docs.find((d) => String(d.doc_id) === String(docId)) || { doc_id: docId };
      const ui = ensureDocUi(doc);
      ui.detailsOpen = Boolean(isOpen);
    },
    setDocLocalAi(docId, enabled) {
      const doc = sg.docs.find((d) => String(d.doc_id) === String(docId)) || { doc_id: docId };
      const ui = ensureDocUi(doc);
      ui.useLocalAi = !!enabled;
      ui.aiError = null;
      if (!enabled) ui.localQueued = false;
      rerender();
    },
    queueForLocalAi,
    analyzeDoc(docId) {
      return runAnalyzeDoc(docId);
    },
    runQuickChip(docId, chipId) {
      const allChips = Object.values(QUICK_CHIPS_BY_ACTION).flat();
      const chip = allChips.find((c) => c.id === chipId);
      if (!chip) return;
      return runSuggestReply(docId, {
        comando: chip.comando,
        modo: chip.modo,
        tipoDoc: chip.tipoDoc,
      });
    },
    async loadOficioPdf(docId, silent = false, opts = {}) {
      const did = String(docId || "");
      if (!did) return;
      const preferredMode = opts?.preferredMode || ensurePdfViewerState(did).mode || "pdf";
      const doc = sg.docs.find((d) => String(d.doc_id) === did)
        || (sg.remoteSearch.items || []).find((d) => String(d.doc_id) === did);
      if (!doc) return;
      await ensureDocRaw(doc);
      const prevCache = hydrateDocCacheFromDb(doc) || sg.detailCache[did] || {};

      // 1. Em carregamento automático (silent=true), tenta carregar direto do Storage (instantâneo, sem acionar agente)
      if (silent && !prevCache.pdfUrl && preferredMode !== "text") {
        const cachedSignedUrl = await trySignCachedStoragePdf(did, doc);
        if (cachedSignedUrl) {
          sg.detailCache[did] = {
            ...prevCache,
            pdfLoading: false,
            pdfError: "",
            pdfUrl: cachedSignedUrl,
          };
          const vs = ensurePdfViewerState(did);
          vs.mode = "pdf";
          vs.fallbackIframe = false;
          vs.pdfRenderFallbackNote = "";
          rerender();
          scheduleRenderPdfCanvas(did);
          return;
        }
      }

      const inEntrada = docBelongsToCaixa(doc, "CAIXA_ENTRADA");
      if (inEntrada && sg.sessionHealth?.registrar_ciencia_auto === true) {
        if (!silent) toast("Ciência automática ligada no SIGADAER. Leitura remota da Caixa de Entrada protegida.");
        return;
      }
      if (!sg.agentOnline || !sg.sessionHealth?.ok) {
        if (prevCache.conteudo_texto) {
          sg.detailCache[did] = { ...prevCache, pdfLoading: false, pdfError: "" };
          rerender();
          return;
        }
        if (!silent) {
          sg.detailCache[did] = {
            ...prevCache,
            pdfLoading: false,
            pdfError: "A sessão do SIGADAER não está ativa neste computador para carregar o PDF.",
          };
          rerender();
        }
        return;
      }

      sg.detailCache[did] = {
        ...prevCache,
        pdfLoading: true,
        pdfError: "",
      };
      rerender();
      const job = await enqueueSigadaer("fetch_doc_pdf", {
        doc_id: did,
        caixa: doc.caixa || "",
        deep_link: doc.deep_link || "",
      }, silent ? { silentToast: true } : {
        toastTitle: preferredMode === "text" ? "Extraindo texto do Ofício" : "Carregando Ofício",
        toastDetail: `Extraindo conteúdo completo do SIGAD #${doc.numero_sigad || did}…`,
      });
      if (job && job.id) {
        watchJob(job.id, { type: "fetch_doc_pdf", docId: did, preferredMode });
        // Trava anti-spinner infinito (35s)
        window.setTimeout(() => {
          const cur = sg.detailCache[did];
          if (cur && cur.pdfLoading && sg.pendingJobs[job.id]) {
            cur.pdfLoading = false;
            cur.pdfError = cur.conteudo_texto
              ? ""
              : "O PDF demorou para carregar. Clique em Recarregar para tentar novamente.";
            rerender();
          }
        }, 35000);
      } else {
        sg.detailCache[did] = {
          ...(sg.detailCache[did] || {}),
          pdfLoading: false,
          pdfError: silent ? "" : "Não foi possível carregar o PDF agora. Tente novamente.",
        };
        rerender();
      }
    },
    setOficioViewMode(docId, mode) {
      const did = String(docId);
      const vs = ensurePdfViewerState(did);
      vs.mode = mode === "text" ? "text" : "pdf";
      rerender();
      if (vs.mode === "pdf") {
        scheduleRenderPdfCanvas(did);
      } else {
        const cache = sg.detailCache[did] || {};
        if (!String(cache.conteudo_texto || "").trim() && !cache.pdfLoading) {
          this.loadOficioPdf(did, false, { preferredMode: "text" });
        }
      }
    },
    copyOficioText(docId) {
      const did = String(docId);
      const txt = String(sg.detailCache[did]?.conteudo_texto || "").trim();
      if (!txt) { toast("Texto do ofício indisponível."); return; }
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(txt).then(() => toast("Texto integral copiado.")).catch(() => toast("Não foi possível copiar o texto."));
      } else {
        toast("Cópia automática indisponível neste navegador.");
      }
    },
    stepOficioZoom(docId, delta) {
      const did = String(docId);
      const vs = ensurePdfViewerState(did);
      vs.zoom = Math.max(60, Math.min(200, (vs.zoom || 100) + Number(delta || 0)));
      rerender();
      if (vs.mode === "pdf") scheduleRenderPdfCanvas(did);
    },
    stepOficioPage(docId, delta) {
      const did = String(docId);
      const vs = ensurePdfViewerState(did);
      const maxP = vs.numPages > 0 ? vs.numPages : 999;
      vs.page = Math.max(1, Math.min(maxP, (vs.page || 1) + Number(delta || 0)));
      rerender();
      if (vs.mode === "pdf") scheduleRenderPdfCanvas(did);
    },
    setComposerPrazoDiasUteis(docId, val) {
      const did = String(docId);
      const doc = sg.docs.find((d) => String(d.doc_id) === did) || { doc_id: did };
      const ui = ensureDocUi(doc);
      const clean = String(val || "").replace(/\D/g, "").slice(0, 3);
      ui.composer.prazoDiasUteis = clean;
      ui.composer.prazo = clean ? addBusinessDaysIso(Number(clean)) : "";
      // Atualização cirúrgica no DOM sem rerender global (elimina flicker e preserva foco)
      const inp = document.getElementById(`sg-prazo-days-${did}`);
      if (inp && inp.value !== clean) inp.value = clean;
      const prevEl = document.getElementById(`sg-prazo-preview-${did}`);
      if (prevEl) prevEl.textContent = ui.composer.prazo ? `Vencimento: ${fmtIsoDateBr(ui.composer.prazo)}` : "";
      const clrEl = document.getElementById(`sg-prazo-clear-${did}`);
      if (clrEl) clrEl.style.display = ui.composer.prazo ? "" : "none";
      const wrap = document.getElementById(`sg-prazo-field-wrap-${did}`);
      if (wrap) {
        wrap.querySelectorAll(".sg-bizdays-quick .sg-quick-chip").forEach((b) => {
          const txt = (b.textContent || "").trim();
          if (txt.endsWith("d")) b.classList.toggle("is-active", txt === `${clean}d`);
        });
      }
    },
    setComposerTipoEnc(docId, val) {
      const did = String(docId);
      const doc = sg.docs.find((d) => String(d.doc_id) === did) || { doc_id: did };
      const ui = ensureDocUi(doc);
      const nextTipo = String(val || "Providência");
      ui.composer.tipoEnc = nextTipo;
      const isProv = nextTipo === "Providência";
      if (!isProv) {
        ui.composer.prazo = "";
        ui.composer.prazoDiasUteis = "";
      }
      const rowEl = document.getElementById(`sg-field-row-${did}`);
      if (rowEl) {
        rowEl.classList.toggle("has-prazo", isProv);
        rowEl.classList.toggle("no-prazo", !isProv);
      }
      const prazoWrap = document.getElementById(`sg-prazo-field-wrap-${did}`);
      if (prazoWrap) {
        prazoWrap.classList.toggle("is-hidden", !isProv);
        prazoWrap.hidden = !isProv;
        prazoWrap.style.display = isProv ? "" : "none";
        if (!isProv) {
          const inp = document.getElementById(`sg-prazo-days-${did}`);
          if (inp) inp.value = "";
          const prevEl = document.getElementById(`sg-prazo-preview-${did}`);
          if (prevEl) prevEl.textContent = "";
          const clrEl = document.getElementById(`sg-prazo-clear-${did}`);
          if (clrEl) clrEl.style.display = "none";
        }
      }
    },
    openRecipientDropdown(docId) {
      const did = String(docId);
      sg.destAcOpenFor = did;
      const doc = sg.docs.find((d) => String(d.doc_id) === did) || { doc_id: did };
      const ui = ensureDocUi(doc);
      const dd = document.getElementById(`sg-dest-dropdown-${did}`);
      if (dd) {
        dd.innerHTML = buildRecipientsDropdownInnerHTML(did, ui.composer.destinatario);
        dd.style.display = "block";
      }
    },
    onRecipientInput(docId, val) {
      const did = String(docId);
      const doc = sg.docs.find((d) => String(d.doc_id) === did) || { doc_id: did };
      const ui = ensureDocUi(doc);
      ui.composer.destinatario = String(val || "");
      ui.composer.destinatarioValue = "";
      sg.destAcOpenFor = did;
      const dd = document.getElementById(`sg-dest-dropdown-${did}`);
      if (dd) {
        dd.innerHTML = buildRecipientsDropdownInnerHTML(did, ui.composer.destinatario);
        dd.style.display = "block";
      }
    },
    pickRecipient(docId, chave) {
      const did = String(docId);
      const doc = sg.docs.find((d) => String(d.doc_id) === did) || { doc_id: did };
      const ui = ensureDocUi(doc);
      const item = (sg.recipients || []).find((r) => r.chave === chave);
      if (!item) return;
      ui.composer.destinatario = item.label || item.text || "";
      ui.composer.destinatarioValue = item.value || "";
      sg.destAcOpenFor = "";
      const inp = document.getElementById(`sg-dest-input-${did}`);
      if (inp) inp.value = ui.composer.destinatario;
      const dd = document.getElementById(`sg-dest-dropdown-${did}`);
      if (dd) dd.style.display = "none";
    },
    async syncRecipients() {
      if (sg.recipientsBusy) return;
      sg.recipientsBusy = true;
      const openDid = sg.destAcOpenFor;
      if (openDid) {
        const dd = document.getElementById(`sg-dest-dropdown-${openDid}`);
        if (dd) dd.innerHTML = buildRecipientsDropdownInnerHTML(openDid, sg.docUi[openDid]?.composer?.destinatario || "");
      }
      try {
        const job = await enqueueSigadaer("sync_recipients", {}, {
          mode: "read_only",
          toastTitle: "Sincronizando usuários do SIGADAER",
          toastDetail: "Coletando caixas e destinatários reais do sistema…",
        });
        if (job && job.id) {
          watchJob(job.id, { type: "sync_recipients" });
        } else {
          sg.recipientsBusy = false;
        }
      } catch (_) {
        sg.recipientsBusy = false;
      }
    },
    async fetchReferenceContext(docId, queryKey, refLabel) {
      const k = `${docId}::${queryKey}`;
      sg.refFetchState[k] = { loading: true, error: "", data: null };
      rerender();
      const job = await enqueueSigadaer("fetch_reference", { query: queryKey, ref: refLabel }, {
        toastTitle: `Buscando ${refLabel}`,
        toastDetail: "Consultando documento referenciado no SIGADAER…",
      });
      if (job && job.id) {
        watchJob(job.id, { type: "fetch_reference", docId: String(docId), query: queryKey, refStateKey: k });
      } else {
        sg.refFetchState[k] = { loading: false, error: "Não foi possível enfileirar a busca.", data: null };
        rerender();
      }
    },
    runFreeCommand(docId) {
      const doc = sg.docs.find((d) => String(d.doc_id) === String(docId)) || { doc_id: docId };
      const ui = ensureDocUi(doc);
      const inp = document.getElementById(`sg-cmd-input-${docId}`);
      const cmd = inp ? inp.value : ui.composer.comandoInput;
      ui.composer.comandoInput = cmd;
      return runSuggestReply(docId, { comando: cmd, modo: "auto" });
    },
    setComposerAction(docId, acao) {
      const doc = sg.docs.find((d) => String(d.doc_id) === String(docId)) || { doc_id: docId };
      const ui = ensureDocUi(doc);
      ui.ritoPickerOpen = false;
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
      window.SCONT_OVERLAYS?.closeAllExcept("sg_modal");
      sg.overflowOpen = false;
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

      if (sg.agentOnline && sg.sessionHealth?.ok) {
        const job = await enqueueSigadaer("triage_inbox", { limit: 15, force: false, ai_mode: "cloud" }, {
          toastTitle: "Analisando pendentes",
          toastDetail: "Executando triagem inteligente via Gemini…",
        });
        if (job && job.id) {
          watchJob(job.id, { type: "triage_inbox" });
          return;
        }
      }

      // Motor Gemini direto do Hub quando o agente local nao esta online (iPhone / qualquer dispositivo)
      const pending = sg.docs
        .filter((d) => docBelongsToCaixa(d, "CAIXA_ENTRADA"))
        .filter((d) => !getTriage(d.doc_id)?.analisado_ia && !isDocSensitive(d))
        .slice(0, 5);

      if (!pending.length) {
        sg.triageBusy = false;
        toast("Não há expedientes pendentes elegíveis para análise rápida.");
        rerender();
        return;
      }

      let done = 0;
      for (const doc of pending) {
        try {
          await analyzeDocViaHubGemini(doc);
          done += 1;
        } catch (_) {}
      }
      sg.triageBusy = false;
      toast(done > 0 ? `Análise concluída via Gemini (${done} expediente(s)).` : "Não foi possível analisar os pendentes agora.");
      rerender();
    },
    async triggerMinePatterns() {
      if (sg.mineBusy) return;
      sg.mineBusy = true;
      rerender();
      const job = await enqueueSigadaer("mine_patterns", { sample_size: 90, ai_mode: "cloud" }, {
        toastTitle: "Atualizando memória da Subseção",
        toastDetail: "Minerando histórico de despachos e padrões…",
      });
      if (job && job.id) {
        watchJob(job.id, { type: "mine_patterns" });
      } else {
        sg.mineBusy = false;
        rerender();
      }
    },
    applyAuthSuccess(summary, opts = {}) {
      sg.loginBusy = false;
      sg.loginJobId = "";
      sg.sessionHealth = {
        ...(sg.sessionHealth || {}),
        ok: true,
        reason: null,
        funcao_ativa: summary?.funcao_ativa || sg.sessionHealth?.funcao_ativa || "",
        registrar_ciencia_auto: typeof summary?.registrar_ciencia_auto === "boolean"
          ? summary.registrar_ciencia_auto
          : sg.sessionHealth?.registrar_ciencia_auto,
      };
      rerender();
      if (opts.autoSync) {
        window.setTimeout(() => window.SCONT_SIGADAER_HUB?.triggerSync?.("fast"), 300);
      }
    },
    async triggerSigadaerLogin() {
      sg.overflowOpen = false;
      rerender();
      if (window.SCONT_COCKPIT && typeof window.SCONT_COCKPIT.openSigadaerAuthModal === "function") {
        window.SCONT_COCKPIT.openSigadaerAuthModal({
          source: "sigadaer_tab",
          autoSync: true,
        });
        return;
      }
      toast("Aguarde o carregamento da Cabine para abrir o login do SIGADAER.");
    },
    async triggerSync(scope = "fast") {
      sg.overflowOpen = false;
      if (sg.syncBusy) return;
      const scopeNorm = scope === "full" ? "full" : "fast";
      sg.syncBusy = scopeNorm;
      rerender();
      const job = await enqueueSigadaer("sync", { scope: scopeNorm }, {
        toastTitle: scopeNorm === "full" ? "Sincronizando todas as caixas" : "Atualização rápida",
        toastDetail: "Consultando SIGADAER…",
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
        toast("Digite um termo, NUP ou assunto para buscar no acervo.");
        return;
      }
      sg.remoteSearch.loading = true;
      sg.remoteSearch.query = q;
      sg.remoteSearch.error = "";
      rerender();
      const job = await enqueueSigadaer("search", { query: q, mode: "textual" }, {
        toastTitle: "Buscando no acervo SIGADAER",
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
        toastTitle: "Carregando encaminhamentos",
        toastDetail: `Consultando documento #${docId}…`,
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
        toastTitle: "Exportando CSV",
        toastDetail: `Gerando arquivo do documento #${docId}…`,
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
