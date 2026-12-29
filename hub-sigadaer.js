/* ============================================================================
 * SCONT HUB - MODULO SIGADAER (REDESIGN APPLE MAIL + LEMBRETES · IA HIBRIDA)
 * - Linguagem visual nativa macOS/iOS (porcelana, hairline 1px, Helvetica Neue)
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

  // Grade 2x2 estilo Apple Lembretes (4 indicadores principais clicaveis)
  const REMINDERS_CARDS = [
    {
      chave: "prazo_vencido",
      label: "Prazo vencido",
      tone: "red",
      icon: `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/></svg>`,
    },
    {
      chave: "nao_lidos",
      label: "Não lidos",
      tone: "blue",
      icon: `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 4h16a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2z"/><polyline points="22,6 12,13 2,6"/></svg>`,
    },
    {
      chave: "subordinados_vencidos",
      label: "Subordinados vencidos",
      tone: "orange",
      icon: `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/></svg>`,
    },
    {
      chave: "expira_7_dias",
      label: "Expira em 7 dias",
      tone: "amber",
      icon: `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg>`,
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
    rascunho: "Minutar rascunho",
    resolver: "Resolver pendência",
    finalizar_analise: "Finalizar análise",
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

  // Atalhos rápidos contextualizados estritamente por aba ativa (evita duplicar Resolver/Ciência)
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
        comando: "Encaminhar ao Sgt Pompeo para análise jurídica, apuração ou termo aditivo conforme rotina da Subseção de Contratos.",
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
    rascunho: [
      {
        id: "despacho",
        label: "Minutar Despacho",
        modo: "rascunho",
        tipoDoc: "Despacho",
        comando: "Minutar Despacho formal da Subseção de Contratos respondendo ou encaminhando este expediente.",
      },
      {
        id: "oficio_interno",
        label: "Ofício Interno",
        modo: "rascunho",
        tipoDoc: "Ofício (âmbito interno à OM)",
        comando: "Minutar Ofício (âmbito interno à OM) da Subseção de Contratos tratando deste expediente.",
      },
    ],
    resolver: [
      {
        id: "resolver_padrao",
        label: "Sugerir resolução",
        modo: "resolver",
        tipoDoc: "",
        comando: "Redigir texto objetivo de providência alinhado exatamente ao que este documento solicita.",
      },
    ],
    finalizar_analise: [
      {
        id: "analise_padrao",
        label: "Sugerir conclusão",
        modo: "auto",
        tipoDoc: "",
        comando: "Redigir conclusão técnica objetiva para finalizar a análise desta minuta/expediente.",
      },
    ],
    ciencia: [],
  };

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
    pendencias: [],
    processos: [],
    sessionHealth: null, // { ok, reason, funcao_ativa, registrar_ciencia_auto, checked_at }
    localAi: null, // { available, provider, model, endpoint, reason, message }
    localBridgeChecked: false,
    agentOnline: false,
    caixa: "CAIXA_ENTRADA",
    quickFilter: "all", // all | nao_lido | vencido | expira7
    q: "",
    selectedKey: "", // "doc:<id>" | "proc:<id>"
    overflowOpen: false,
    syncBusy: "", // "" | "fast" | "full"
    syncJobId: "",
    triageBusy: false,
    mineBusy: false,
    patternsModal: {
      open: false,
      tab: "patterns", // patterns | frases
      q: "",
    },
    approveModal: {
      open: false,
      docId: "",
      stage: "confirm", // confirm | dry_run_loading | awaiting_execute | executing | done | error
      dryRunJobId: "",
      summary: null,
      error: "",
    },
    miniSigadaer: {
      open: false,
      mode: "view", // view | edit | new
      docId: "",
      loading: false,
      saving: false,
      dryRunJobId: "",
      awaitingConfirm: false,
      previewSummary: null,
      error: "",
      doneMsg: "",
      doneLink: "",
      pdfUrl: "",
      conteudoTexto: "",
      anexos: [],
      form: {
        tipo: "Ofício (âmbito interno à OM)",
        prioridade: "ROTINA",
        nup: "",
        orgaoDestino: "",
        destinatario: "",
        assunto: "",
        corpo: "",
      },
    },
    refFetchState: {}, // "docId::refKey" -> { loading, error, data }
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
    return typeof window !== "undefined" && window.innerWidth < 768;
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
    if (a === "rascunho" || a === "create_draft") return "rascunho";
    if (a === "resolver" || a === "resolve") return "resolver";
    if (a === "finalizar_analise" || a === "finalizar analise") return "finalizar_analise";
    if (a === "ciencia" || a === "register_science") return "ciencia";
    return "encaminhar";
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
    if (sg.localBridgeChecked || typeof window === "undefined") return;
    sg.localBridgeChecked = true;
    // Apenas sonda silenciosamente em contexto local/desktop sem bloquear HTTPS mobile
    const hostName = window.location?.hostname || "";
    if (!/^(localhost|127\.0\.0\.1)$/i.test(hostName) && window.location?.protocol === "https:") return;
    try {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 1100);
      const res = await fetch("http://127.0.0.1:8765/health", { signal: ctrl.signal });
      clearTimeout(timer);
      if (res.ok) {
        const data = await res.json();
        if (data && data.local_ai) {
          sg.localAi = { ...data.local_ai, source: "local_bridge" };
          if (isCurrentTab()) rerender();
        }
      }
    } catch (_) {
      // Silencioso: normal em iPhone ou Mac sem agente local rodando
    }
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
      probeLocalBridgeSilent();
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
      .on("postgres_changes", { event: "*", schema: "public", table: "sigadaer_patterns" }, () => scheduleReload(350))
      .on("postgres_changes", { event: "*", schema: "public", table: "sigadaer_frases" }, () => scheduleReload(350))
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

  function bindGlobalEvents() {
    if (sg.globalEventsBound) return;
    sg.globalEventsBound = true;
    document.addEventListener("keydown", (ev) => {
      if (ev.key !== "Escape") return;
      if (!isCurrentTab()) return;
      if (sg.overflowOpen) {
        sg.overflowOpen = false;
        rerender();
      } else if (sg.approveModal.open) {
        sg.approveModal.open = false;
        rerender();
      } else if (sg.miniSigadaer.open) {
        sg.miniSigadaer.open = false;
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
      if (!sg.overflowOpen || isMobileViewport()) return;
      const wrap = ev.target && ev.target.closest ? ev.target.closest(".sg-more-wrap") : null;
      if (!wrap) {
        sg.overflowOpen = false;
        rerender();
      }
    });
    window.addEventListener("resize", () => {
      if (isCurrentTab()) syncModalPortal();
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
        message: summary?.local_ai_status?.message || summary?.message || errMsg || "Serviço de IA local indisponível no Mac.",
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

    if (meta.type === "approve_dry_run") {
      if (awaiting || ok) {
        sg.approveModal = {
          ...sg.approveModal,
          stage: "awaiting_execute",
          dryRunJobId: job.id,
          summary,
          error: "",
        };
      } else {
        sg.approveModal = {
          ...sg.approveModal,
          stage: "error",
          error: errMsg || "Não foi possível validar a aprovação no SIGADAER.",
        };
      }
      rerender();
      return;
    }

    if (meta.type === "approve_execute") {
      if (ok) {
        sg.approveModal = {
          ...sg.approveModal,
          stage: "done",
          summary,
          error: "",
        };
        toast("Documento aprovado no SIGADAER com sucesso.");
        scheduleReload(600);
      } else {
        sg.approveModal = {
          ...sg.approveModal,
          stage: "error",
          error: errMsg || "Falha ao aprovar documento no SIGADAER.",
        };
      }
      rerender();
      return;
    }

    if (meta.type === "mini_fetch_pdf") {
      const did = meta.docId;
      sg.miniSigadaer.loading = false;
      if (ok) {
        sg.miniSigadaer.pdfUrl = summary.pdf_url || "";
        sg.miniSigadaer.conteudoTexto = summary.conteudo_texto || "";
        sg.miniSigadaer.anexos = Array.isArray(summary.anexos) ? summary.anexos : [];
        sg.miniSigadaer.error = "";
        sg.detailCache[did] = {
          ...(sg.detailCache[did] || {}),
          loading: false,
          encaminhamentos: items,
          anexos: Array.isArray(summary.anexos) ? summary.anexos : [],
          conteudo_texto: summary.conteudo_texto || "",
          acoes_disponiveis: Array.isArray(summary.acoes_disponiveis) ? summary.acoes_disponiveis : [],
          finalidade_tramite: summary.finalidade_tramite || "",
          loadedAt: new Date().toISOString(),
        };
      } else {
        sg.miniSigadaer.error = errMsg || "Falha ao carregar documento no Mini SIGADAER.";
      }
      rerender();
      return;
    }

    if (meta.type === "mini_read_draft") {
      sg.miniSigadaer.loading = false;
      if (ok) {
        sg.miniSigadaer.form = {
          ...sg.miniSigadaer.form,
          assunto: summary.assunto || sg.miniSigadaer.form.assunto,
          nup: summary.nup || sg.miniSigadaer.form.nup,
          orgaoDestino: summary.orgao_destino || sg.miniSigadaer.form.orgaoDestino,
          prioridade: /URGENTE/i.test(summary.prioridade || "") ? "URGENTE" : "ROTINA",
          corpo: summary.corpo_texto || sg.miniSigadaer.form.corpo,
        };
        sg.miniSigadaer.error = "";
      } else {
        sg.miniSigadaer.error = errMsg || "Não foi possível ler a minuta editável no SIGADAER.";
      }
      rerender();
      return;
    }

    if (meta.type === "mini_save_dry_run") {
      sg.miniSigadaer.saving = false;
      if (awaiting || ok) {
        sg.miniSigadaer.awaitingConfirm = true;
        sg.miniSigadaer.dryRunJobId = job.id;
        sg.miniSigadaer.previewSummary = summary;
        sg.miniSigadaer.error = "";
      } else {
        sg.miniSigadaer.error = errMsg || "Falha ao validar salvamento no SIGADAER.";
      }
      rerender();
      return;
    }

    if (meta.type === "mini_save_execute") {
      sg.miniSigadaer.saving = false;
      sg.miniSigadaer.awaitingConfirm = false;
      if (ok) {
        sg.miniSigadaer.doneMsg = meta.action === "update_draft"
          ? "Minuta atualizada no SIGADAER com sucesso."
          : "Novo rascunho salvo em Rascunhos do SIGADAER.";
        sg.miniSigadaer.doneLink = summary.deep_link || `${SIGADAER_BASE_URL}/caixa/RASCUNHOS/`;
        sg.miniSigadaer.error = "";
        toast(sg.miniSigadaer.doneMsg);
        scheduleReload(600);
      } else {
        sg.miniSigadaer.error = errMsg || "Falha ao salvar no SIGADAER.";
      }
      rerender();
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

  function renderCompactHeaderHTML() {
    const sh = sg.sessionHealth;
    const isExpired = sh && (sh.ok === false || sh.reason === "session_expired");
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
          <button type="button" class="sg-secondary-btn sm" onclick="window.SCONT_SIGADAER_HUB.openMiniSigadaer('new')">
            + Novo Ofício
          </button>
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
      ${isExpired ? `
        <div class="sg-session-alert" role="alert">
          <strong>Sessão SIGADAER expirada.</strong> Reautentique na estação da Base e use <strong>Atualizar Rápido</strong> no menu <strong>…</strong>.
        </div>` : ""}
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
          <svg class="sg-search-ico" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>
          <input
            id="sg-search-input"
            type="search"
            class="sg-search-input"
            placeholder="Buscar NUP, assunto, origem ou contrato… (Enter busca no acervo)"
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

  function renderListHTML() {
    const items = getFilteredItems();
    if (!sg.loaded && sg.loading) {
      return `<div class="sg-empty-state">Carregando expedientes do SIGADAER…</div>`;
    }
    if (!items.length) {
      return `
        <div class="sg-empty-state">
          <div class="sg-empty-title">Nenhum expediente encontrado</div>
          <div class="sg-empty-sub">
            ${sg.q
              ? `Sem resultados locais para "${esc(sg.q)}". Pressione <strong>Enter</strong> para consultar o acervo completo.`
              : (sg.quickFilter !== "all"
                ? `Nenhum item corresponde ao filtro ativo. <button type="button" class="sg-ghost-link" onclick="window.SCONT_SIGADAER_HUB.clearQuickFilter()">Limpar filtro</button>`
                : "Nenhum documento sincronizado nesta caixa.")}
          </div>
        </div>`;
    }

    if (sg.caixa === "PROCESSOS" && !sg.remoteSearch.active) {
      return items.map((p) => {
        const key = `proc:${p.proc_id}`;
        const active = sg.selectedKey === key;
        const ctt = resolveLinkedContrato(p);
        return `
          <button type="button" class="sg-mail-row ${active ? "is-selected" : ""}" onclick="window.SCONT_SIGADAER_HUB.selectItem('${esc(key)}')">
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
                ${ctt ? `<span class="sg-contract-pill">Contrato ${esc(ctt.numero_contrato)}</span>` : ""}
                ${(p.caixas || []).map((c) => `<span class="sg-subtle-tag">${esc(fmtCaixaLabel(c))}</span>`).join("")}
              </div>
            </div>
          </button>`;
      }).join("");
    }

    return items.map((d) => {
      const key = `doc:${d.doc_id}`;
      const active = sg.selectedKey === key;
      const triage = getTriage(d.doc_id);
      const prazo = fmtPrazoBadge(d, triage);
      const ctt = resolveLinkedContrato(d);
      const sensitive = isDocSensitive(d);
      const senderLabel = [d.om_origem, d.tipo].filter(Boolean).join(" · ") || "Documento";
      const numLabel = d.numero || d.numero_sigad || `#${d.doc_id}`;

      return `
        <button type="button" class="sg-mail-row ${active ? "is-selected" : ""} ${d.nao_lido ? "is-unread" : ""}" onclick="window.SCONT_SIGADAER_HUB.selectItem('${esc(key)}')">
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
              ${renderPriorityPillHTML(triage)}
              ${prazo ? `<span class="sg-prazo-pill ${prazo.cls}">${esc(prazo.text)}</span>` : ""}
              ${sensitive ? `<span class="sg-subtle-tag is-sens">Sensível</span>` : ""}
              ${ctt ? `<span class="sg-contract-pill">Contrato ${esc(ctt.numero_contrato)}</span>` : ""}
            </div>
          </div>
        </button>`;
    }).join("");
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
          <span>Será processado automaticamente assim que o Mac local estiver online com o serviço de IA ativo. Nenhum dado foi enviado para a nuvem.</span>
        </div>`;
    }

    if (ui.useLocalAi && !localReady) {
      const reasonText = !sg.agentOnline
        ? "O Mac local está offline no momento."
        : (sg.localAi?.message || "Nenhum serviço de IA local (Ollama) detectado no Mac.");
      return `
        <div class="sg-ai-notice is-warn" role="status">
          <div class="sg-ai-notice-title">IA local indisponível no momento</div>
          <div class="sg-ai-notice-msg">${esc(reasonText)} Nenhum dado do documento será enviado para a nuvem enquanto esta opção estiver ativa.</div>
          <div class="sg-ai-notice-actions">
            <button type="button" class="sg-primary-btn sm" onclick="window.SCONT_SIGADAER_HUB.queueForLocalAi('${esc(did)}')">
              Enfileirar para o Mac local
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

  // ---- HELPERS DE AÇÕES CONTEXTUAIS, DEDUPLICAÇÃO E JANELA ACOPLADA ----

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

  function canApproveDoc(doc) {
    const acoes = getDocAcoesDisponiveis(doc);
    if (acoes.includes("aprovar")) return true;
    if (docBelongsToCaixa(doc, "RASCUNHOS")) return true;
    if (/estado:\s*minuta/i.test(String(doc?.estado || ""))) return true;
    return false;
  }

  function canEditDraftDoc(doc) {
    const acoes = getDocAcoesDisponiveis(doc);
    if (acoes.includes("editar")) return true;
    if (docBelongsToCaixa(doc, "RASCUNHOS")) return true;
    if (/estado:\s*minuta/i.test(String(doc?.estado || ""))) return true;
    return false;
  }

  function getContextualActionTabs(doc) {
    const acoes = getDocAcoesDisponiveis(doc);
    const fin = getDocFinalidadeTramite(doc);
    const hasResolver = fin === "providencia" || acoes.includes("resolver");
    const hasFinalizar = fin === "analise" || acoes.includes("finalizar_analise");
    const detected = Boolean(fin || acoes.length > 0);

    const tabs = [
      ["encaminhar", "Encaminhar"],
      ["rascunho", "Minuta / Ofício"],
    ];
    if (hasResolver) tabs.push(["resolver", "Resolver"]);
    else if (hasFinalizar) tabs.push(["finalizar_analise", "Finalizar Análise"]);
    tabs.push(["ciencia", "Ciência"]);

    return { tabs, detected, fin, hasResolver, hasFinalizar };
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

  function openDockedSigadaerWindow(url) {
    const targetUrl = url || `${SIGADAER_BASE_URL}/caixa/CAIXA_ENTRADA/`;
    try {
      const sw = window.screen?.availWidth || 1440;
      const sh = window.screen?.availHeight || 900;
      const w = Math.min(820, Math.max(540, Math.round(sw * 0.48)));
      const h = Math.max(640, sh - 60);
      const left = Math.max(0, (window.screen?.availLeft || 0) + sw - w);
      const top = Math.max(0, (window.screen?.availTop || 0) + 30);
      const win = window.open(
        targetUrl,
        "scont_mini_sigadaer_native",
        `width=${w},height=${h},left=${left},top=${top},resizable=yes,scrollbars=yes`
      );
      if (win) win.focus();
      else window.open(targetUrl, "_blank", "noopener,noreferrer");
    } catch (_) {
      window.open(targetUrl, "_blank", "noopener,noreferrer");
    }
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

  function renderIntelligenceBlockHTML(doc, triage, ctt, ui) {
    const did = String(doc.doc_id);
    const sensitive = isDocSensitive(doc);
    const localReady = isLocalAiAvailable();
    const prazoEf = effectivePrazoIso(doc, triage);
    const pontos = Array.isArray(triage?.pontos_atencao) ? triage.pontos_atencao.filter(Boolean) : [];
    const refs = Array.isArray(triage?.referencias_detectadas) ? triage.referencias_detectadas : [];
    const textMissing = triage && triage.analisado_ia && (
      triage.texto_integral_disponivel === false || String(triage.modelo_usado || "").includes("metadata_only")
    );
    const isCriticalP0 = triage?.prioridade === "P0";
    const showMotivo = triage?.merito_motivo && !isTextRedundant(triage.resumo_curto, triage.merito_motivo);
    const hasAttachedContext = Boolean(getAttachedRefsContextForDoc(did));

    const engineTooltip = ui.useLocalAi
      ? (localReady
        ? `IA Local ativa no Mac (${sg.localAi?.model || "Ollama"}). Nenhum dado sai da estação. Clique para alternar para Gemini.`
        : "IA Local selecionada (Mac local offline ou Ollama parado). Nenhum dado é enviado para a nuvem. Clique para alternar.")
      : "Gemini (padrão do Hub). Clique para alternar para IA Local em documentos sensíveis.";

    return `
      <section class="sg-detail-card">
        <div class="sg-detail-card-head">
          <div class="sg-detail-card-title-row">
            <span class="sg-sec-label">Análise Inteligente</span>
            <button
              type="button"
              class="sg-engine-pill ${ui.useLocalAi ? "is-local" : "is-cloud"}"
              title="${esc(engineTooltip)}"
              onclick="window.SCONT_SIGADAER_HUB.setDocLocalAi('${esc(did)}', ${ui.useLocalAi ? "false" : "true"})"
            >
              <span>${ui.useLocalAi ? "IA Local" : "Gemini"}</span>
              <span aria-hidden="true">▾</span>
            </button>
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
            Conecte a estação à INTRAER e clique em <strong>Reanalisar</strong> para extrair o PDF completo antes de decidir.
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
                          <span aria-hidden="true">›</span>
                        </button>`;
                    }
                    if (fst?.data) {
                      return `
                        <span class="sg-ref-chip is-attached" title="${esc(fst.data.assunto || r.ref)}">
                          ✓ ${esc(r.ref)} (contexto anexado)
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
      </section>
    `;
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

  function renderActionComposerHTML(doc, ui) {
    const c = ui.composer;
    const did = String(doc.doc_id);
    const execBusy = ui.exec.stage === "dry_run_loading" || ui.exec.stage === "executing";
    const frasesCount = getFrasesCadastradas().length;
    const ctxActions = getContextualActionTabs(doc);
    const validTabKeys = ctxActions.tabs.map(([k]) => k);
    if (!validTabKeys.includes(c.acao)) {
      c.acao = validTabKeys[0] || "encaminhar";
    }
    const activeChips = QUICK_CHIPS_BY_ACTION[c.acao] || [];
    const showApprove = canApproveDoc(doc);
    const canEdit = canEditDraftDoc(doc);
    const cache = sg.detailCache[did] || {};

    const previewBtnLabel =
      c.acao === "rascunho" ? "Prévia de Rascunho"
      : c.acao === "resolver" ? "Prévia de Resolução"
      : c.acao === "finalizar_analise" ? "Prévia de Finalização"
      : c.acao === "ciencia" ? "Registrar Ciência"
      : "Prévia de Encaminhamento";

    const tramiteLabel =
      ctxActions.fin === "providencia" ? "Trâmite: Para Providências"
      : ctxActions.fin === "analise" ? "Trâmite: Para Análise"
      : ctxActions.fin === "minuta" ? "Minuta / Rascunho"
      : ctxActions.fin === "conhecimento" ? "Trâmite: Conhecimento"
      : "";

    return `
      <section class="sg-detail-card">
        <div class="sg-detail-card-head">
          <span class="sg-sec-label">Ação e Resposta Rápida</span>
          ${tramiteLabel ? `<span class="sg-subtle-tag">${esc(tramiteLabel)}</span>` : ""}
        </div>

        ${!ctxActions.detected ? `
          <div class="sg-tramite-notice">
            <span>Finalidade do trâmite (Resolver vs Finalizar Análise) ainda não detectada neste registro.</span>
            <button type="button" class="sg-secondary-btn sm" ${cache.loading ? "disabled" : ""} onclick="window.SCONT_SIGADAER_HUB.loadDocDetail('${esc(did)}')">
              ${cache.loading ? "Sincronizando…" : "Re-sincronizar item"}
            </button>
          </div>` : ""}

        <!-- PASSO 1: Tipo de ação -->
        <div class="sg-step-block">
          <div class="sg-step-head">
            <span class="sg-step-title"><span class="sg-step-num">1</span> Tipo de ação</span>
          </div>
          <div class="sg-action-tabs" role="tablist" aria-label="Tipo de ação">
            ${ctxActions.tabs.map(([k, lbl]) => `
              <button type="button" role="tab" aria-selected="${c.acao === k ? "true" : "false"}" class="sg-action-tab ${c.acao === k ? "active" : ""}" onclick="window.SCONT_SIGADAER_HUB.setComposerAction('${esc(did)}','${k}')">
                ${esc(lbl)}
              </button>`).join("")}
          </div>
        </div>

        <!-- PASSO 2: Texto / Minuta -->
        <div class="sg-step-block">
          <div class="sg-step-head">
            <span class="sg-step-title"><span class="sg-step-num">2</span> ${c.acao === "ciencia" ? "Confirmação" : "Texto / Minuta"}</span>
          </div>

          <div class="sg-composer-fields">
            ${c.acao === "encaminhar" ? `
              <div class="sg-field-row">
                <label class="sg-field">
                  <span>Destinatário</span>
                  <input type="text" class="sg-input" value="${esc(c.destinatario)}" placeholder="Setor ou militar no SIGADAER" oninput="window.SCONT_SIGADAER_HUB.updateComposerField('${esc(did)}','destinatario',this.value)" />
                </label>
                <label class="sg-field sg-field-sm">
                  <span>Tipo</span>
                  <select class="sg-input" onchange="window.SCONT_SIGADAER_HUB.updateComposerField('${esc(did)}','tipoEnc',this.value)">
                    ${ENC_TYPES.map((t) => `<option value="${esc(t)}" ${c.tipoEnc === t ? "selected" : ""}>${esc(t)}</option>`).join("")}
                  </select>
                </label>
                <label class="sg-field sg-field-sm">
                  <span>Prazo (opcional)</span>
                  <input type="date" class="sg-input" value="${esc(c.prazo)}" oninput="window.SCONT_SIGADAER_HUB.updateComposerField('${esc(did)}','prazo',this.value)" />
                </label>
              </div>` : ""}

            ${c.acao === "rascunho" ? `
              <div class="sg-field-row">
                <label class="sg-field">
                  <span>Tipo de documento</span>
                  <select class="sg-input" onchange="window.SCONT_SIGADAER_HUB.updateComposerField('${esc(did)}','tipoDoc',this.value)">
                    ${DRAFT_TYPES.map((t) => `<option value="${esc(t)}" ${c.tipoDoc === t ? "selected" : ""}>${esc(t)}</option>`).join("")}
                  </select>
                </label>
                <label class="sg-field sg-field-sm">
                  <span>NUP (opcional)</span>
                  <input type="text" class="sg-input tabular" value="${esc(c.nup)}" placeholder="67222.000000/2026-00" oninput="window.SCONT_SIGADAER_HUB.updateComposerField('${esc(did)}','nup',this.value)" />
                </label>
              </div>
              <label class="sg-field">
                <span>Assunto do rascunho</span>
                <input type="text" class="sg-input" value="${esc(c.assunto)}" placeholder="Assunto objetivo do documento" oninput="window.SCONT_SIGADAER_HUB.updateComposerField('${esc(did)}','assunto',this.value)" />
              </label>` : ""}

            ${c.acao === "ciencia" ? `
              <div class="sg-ciencia-note">
                Será preparada uma prévia para registrar ciência explícita deste documento. Nenhuma alteração ocorre antes da sua confirmação.
              </div>` : `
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
                  rows="${c.acao === "rascunho" ? "5" : "4"}"
                  placeholder="${c.acao === "resolver" ? "Informe a providência de resolução…" : (c.acao === "finalizar_analise" ? "Informe a conclusão da análise…" : (c.acao === "rascunho" ? "Texto do despacho ou ofício…" : "Escreva ou peça à IA o texto do despacho…"))}"
                  oninput="window.SCONT_SIGADAER_HUB.updateComposerField('${esc(did)}','texto',this.value)"
                >${esc(c.texto)}</textarea>
                <div class="sg-editor-ai-bar">
                  <input
                    id="sg-cmd-input-${esc(did)}"
                    type="text"
                    placeholder="Pedir ajuste à IA (ex.: cobrar fiscal em 5 dias, tornar mais formal)…"
                    value="${esc(c.comandoInput || "")}"
                    oninput="window.SCONT_SIGADAER_HUB.updateComposerField('${esc(did)}','comandoInput',this.value)"
                    onkeydown="if(event.key==='Enter'){event.preventDefault();window.SCONT_SIGADAER_HUB.runFreeCommand('${esc(did)}');}"
                  />
                  <button type="button" class="sg-secondary-btn sm ${ui.suggesting ? "is-busy" : ""}" ${ui.suggesting ? "disabled" : ""} onclick="window.SCONT_SIGADAER_HUB.runFreeCommand('${esc(did)}')">
                    ${ui.suggesting ? "Gerando…" : "Ajustar com IA"}
                  </button>
                </div>
              </div>`}

            ${ui.suggesting ? `
              <div class="sg-ai-loading-bar">
                <div class="sg-spinner"></div>
                <span>Gerando texto com ${ui.useLocalAi ? "IA local" : "Gemini"}…</span>
              </div>` : ""}

            ${renderFrasesPickerHTML(doc, ui)}
          </div>
        </div>

        <!-- PASSO 3: Barra de ação final -->
        <div class="sg-step-block">
          <div class="sg-step-head">
            <span class="sg-step-title"><span class="sg-step-num">3</span> Executar / Revisar</span>
          </div>
          <div class="sg-composer-footer">
            <button type="button" class="sg-primary-btn" ${execBusy ? "disabled" : ""} onclick="window.SCONT_SIGADAER_HUB.runPreview('${esc(did)}')">
              ${esc(previewBtnLabel)}
            </button>
            ${showApprove ? `
              <button type="button" class="sg-approve-btn" ${execBusy ? "disabled" : ""} onclick="window.SCONT_SIGADAER_HUB.openApproveModal('${esc(did)}')">
                ✓ Aprovar
              </button>` : ""}
            <button type="button" class="sg-secondary-btn" onclick="window.SCONT_SIGADAER_HUB.openMiniSigadaer('${canEdit ? "edit" : "view"}','${esc(did)}')">
              ${canEdit ? "Mini SIGADAER (Editar)" : "Mini SIGADAER"}
            </button>
            <button type="button" class="sg-ghost-link" title="Abre a página nativa deste expediente em janela lateral acoplada (para Assinar, Expedir, Arquivar ou Excluir)" onclick="window.SCONT_SIGADAER_HUB.openDockedSigadaer('${esc(did)}')">
              Janela acoplada ↗
            </button>
          </div>
        </div>

        ${renderExecPreviewBoxHTML(doc, ui)}
      </section>
    `;
  }

  function renderSelectedDetailInnerHTML(sel) {
    if (!sel) {
      return `
        <div class="sg-detail-placeholder">
          <div class="sg-placeholder-ico" aria-hidden="true">
            <svg width="34" height="34" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"><path d="M4 4h16a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2z"/><polyline points="22,6 12,13 2,6"/></svg>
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
        <div class="sg-detail-head">
          <div class="sg-detail-kicker">Processo Administrativo (PA)</div>
          <h3 class="sg-detail-title">${esc(p.assunto || "Processo sem assunto")}</h3>
          <div class="sg-detail-pills">
            ${p.nup ? `<span class="sg-subtle-tag tabular">NUP ${esc(p.nup)}</span>` : ""}
            ${(p.caixas || []).map((c) => `<span class="sg-subtle-tag">${esc(fmtCaixaLabel(c))}</span>`).join("")}
            ${ctt ? `<button type="button" class="sg-contract-chip" onclick="window.SCONT_SIGADAER_HUB.openContrato('${esc(ctt.numero_contrato)}')">Contrato ${esc(ctt.numero_contrato)} ›</button>` : ""}
          </div>
        </div>
        <div class="sg-meta-grid">
          <div class="sg-meta-cell"><span>NUP</span><strong class="tabular">${esc(p.nup || "Não informado")}</strong></div>
          <div class="sg-meta-cell"><span>OM Origem</span><strong>${esc(p.om_origem || "Não informada")}</strong></div>
          <div class="sg-meta-cell"><span>Caixa</span><strong>${esc(fmtCaixaLabel(p.caixa))}</strong></div>
          <div class="sg-meta-cell"><span>Atualizado</span><strong class="tabular">${esc(fmtDateShort(p.updated_at))}</strong></div>
        </div>
        <div class="sg-detail-actions">
          <a class="sg-primary-btn" href="${esc(deepLink)}" target="_blank" rel="noopener noreferrer">Abrir no SIGADAER ↗</a>
        </div>
      `;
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

    const cleanEstadoParts = getCleanEstadoParts(d, triage);
    const cttMeta = ctt
      ? [ctt.empresa || ctt.fornecedor || "", ctt.vigencia_fim || ctt.data_final ? `Vig. ${ctt.vigencia_fim || ctt.data_final}` : ""].filter(Boolean).join(" · ")
      : "";

    return `
      <div class="sg-detail-head">
        <div class="sg-detail-kicker">
          ${esc(d.tipo || "Documento")}${d.numero ? ` · Nº ${esc(d.numero)}` : ""}${d.numero_sigad ? ` · SIGAD ${esc(d.numero_sigad)}` : ""}
        </div>
        <h3 class="sg-detail-title">${esc(d.assunto || "Sem assunto informado")}</h3>
        <div class="sg-detail-pills">
          ${renderPriorityPillHTML(triage)}
          ${d.nao_lido ? `<span class="sg-prazo-pill info">Não lido</span>` : ""}
          ${prazo ? `<span class="sg-prazo-pill ${prazo.cls}">${esc(prazo.text)}</span>` : ""}
          ${cleanEstadoParts.map((ep) => `<span class="sg-subtle-tag">${esc(ep)}</span>`).join("")}
          ${ctt ? `<button type="button" class="sg-contract-chip" title="${esc(cttMeta || `Abrir ficha do Contrato ${ctt.numero_contrato}`)}" onclick="window.SCONT_SIGADAER_HUB.openContrato('${esc(ctt.numero_contrato)}')">Contrato ${esc(ctt.numero_contrato)} ›</button>` : ""}
          ${cttMeta ? `<span class="sg-contract-inline-meta">${esc(cttMeta)}</span>` : ""}
        </div>
      </div>

      ${renderIntelligenceBlockHTML(d, triage, ctt, ui)}
      ${renderActionComposerHTML(d, ui)}

      <div class="sg-meta-grid">
        <div class="sg-meta-cell"><span>NUP</span><strong class="tabular">${esc(d.nup || "Não informado")}</strong></div>
        <div class="sg-meta-cell"><span>OM Origem</span><strong>${esc(d.om_origem || "Não informada")}</strong></div>
        <div class="sg-meta-cell"><span>Autor</span><strong>${esc(d.autor || "Não informado")}</strong></div>
        <div class="sg-meta-cell"><span>Data</span><strong class="tabular">${esc(d.data_documento || "Não informada")}</strong></div>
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
          onclick="window.SCONT_SIGADAER_HUB.loadDocDetail('${esc(d.doc_id)}')"
        >
          ${cache.loading ? "Carregando…" : "Carregar encaminhamentos"}
        </button>
        <button
          type="button"
          class="sg-secondary-btn sm"
          ${expSt.loading || cienciaGuardBlocked ? "disabled" : ""}
          onclick="window.SCONT_SIGADAER_HUB.exportDocCsv('${esc(d.doc_id)}')"
        >
          ${expSt.loading ? "Exportando…" : "Exportar CSV"}
        </button>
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
          <span class="sg-sec-label">Encaminhamentos (${encs.length})</span>
          ${cache.loadedAt ? `<span class="sg-sec-meta">Atualizado às ${esc(fmtDateShort(cache.loadedAt))}</span>` : ""}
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
                  ${e.prazo ? `<span class="sg-prazo-pill warn">Prazo: ${esc(e.prazo)}</span>` : ""}
                  ${e.recebido ? `<span class="sg-subtle-tag">Recebido: ${esc(e.recebido)}</span>` : ""}
                  ${e.ciente ? `<span class="sg-subtle-tag">Ciente: ${esc(e.ciente)}</span>` : ""}
                  ${e.resolvido ? `<span class="sg-subtle-tag">Resolvido: ${esc(e.resolvido)}</span>` : ""}
                </div>
              </div>`).join("")}
          </div>` : `<div class="sg-muted-copy">Nenhum encaminhamento em cache. Clique em <strong>Carregar encaminhamentos</strong> para consultar ao vivo.</div>`}
      </div>

      ${anexos.length ? `
        <div class="sg-detail-section">
          <div class="sg-sec-label">Anexos (${anexos.length})</div>
          <div class="sg-mini-rows">
            ${anexos.map((a) => `
              <div class="sg-mini-row">
                <strong>${esc(a.nome || "Anexo")}</strong>
                <span>${[a.tipo, a.extensao, a.data_anexacao].filter(Boolean).map(esc).join(" · ")}</span>
              </div>`).join("")}
          </div>
        </div>` : ""}

      ${expedicoes.length ? `
        <div class="sg-detail-section">
          <div class="sg-sec-label">Expedições (${expedicoes.length})</div>
          <div class="sg-mini-rows">
            ${expedicoes.map((ex) => `
              <div class="sg-mini-row">
                <strong>${esc(ex.numero_expedicao || "Expedição")}</strong>
                <span>${[ex.om_destino, ex.meio, ex.status, ex.data_expedicao].filter(Boolean).map(esc).join(" · ")}</span>
              </div>`).join("")}
          </div>
        </div>` : ""}

      <div class="sg-readonly-foot">
        Assinar (com senha/token), Expedir, Arquivar e Excluir exigem a tela nativa do SIGADAER.
        <button type="button" class="sg-ghost-link" onclick="window.SCONT_SIGADAER_HUB.openDockedSigadaer('${esc(d.doc_id)}')">Abrir janela acoplada do SIGADAER ↗</button>
      </div>
    `;
  }

  // ---- PORTAL MODALS (FIXOS EM document.body, z-index: 9999, SCROLL LOCK) ----

  function renderMobileDetailSheetHTML() {
    if (isDesktopMasterDetail()) return "";
    const sel = getSelectedItem();
    if (!sel) return "";
    const caixaObj = CAIXAS.find((c) => c.key === sg.caixa);
    const backLabel = caixaObj ? caixaObj.label : "Lista";
    return `
      <div class="sg-modal-backdrop is-detail-sheet" onclick="if(event.target===this)window.SCONT_SIGADAER_HUB.closeExpandedCard()">
        <div class="sg-modal-sheet sg-detail-sheet" role="dialog" aria-modal="true" aria-label="Detalhes do expediente SIGADAER">
          <div class="sg-sheet-grabber" aria-hidden="true"><span></span></div>
          <div class="sg-modal-topbar">
            <button type="button" class="sg-back-btn" onclick="window.SCONT_SIGADAER_HUB.closeExpandedCard()">
              <span aria-hidden="true">‹</span> ${esc(backLabel)}
            </button>
            <button type="button" class="sg-close-btn" aria-label="Fechar" onclick="window.SCONT_SIGADAER_HUB.closeExpandedCard()">×</button>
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

  function renderApproveModalHTML() {
    const am = sg.approveModal;
    if (!am.open) return "";
    const doc = sg.docs.find((d) => String(d.doc_id) === String(am.docId))
      || (sg.remoteSearch.items || []).find((d) => String(d.doc_id) === String(am.docId))
      || { doc_id: am.docId };
    const triage = getTriage(am.docId);

    return `
      <div class="sg-modal-backdrop" onclick="if(event.target===this)window.SCONT_SIGADAER_HUB.closeApproveModal()">
        <div class="sg-modal-sheet sg-approve-sheet" role="dialog" aria-modal="true" aria-label="Confirmar aprovação no SIGADAER">
          <div class="sg-sheet-grabber" aria-hidden="true"><span></span></div>
          <div class="sg-modal-topbar">
            <div class="sg-modal-title-group">
              <h3 class="sg-modal-title">Aprovar documento no SIGADAER</h3>
              <span class="sg-modal-sub">Confirmação explícita antes de gravar</span>
            </div>
            <button type="button" class="sg-close-btn" aria-label="Fechar" onclick="window.SCONT_SIGADAER_HUB.closeApproveModal()">×</button>
          </div>
          <div class="sg-modal-body">
            <div class="sg-approve-kv">
              <div class="sg-approve-kv-row"><span>SIGAD / ID</span><strong class="tabular">${esc(doc.numero_sigad || doc.doc_id)}</strong></div>
              <div class="sg-approve-kv-row"><span>NUP</span><strong class="tabular">${esc(doc.nup || "Não informado")}</strong></div>
              <div class="sg-approve-kv-row"><span>Tipo / Nº</span><strong>${esc([doc.tipo, doc.numero].filter(Boolean).join(" · ") || "Documento")}</strong></div>
              <div class="sg-approve-kv-row"><span>Assunto</span><strong>${esc(doc.assunto || "Sem assunto")}</strong></div>
            </div>
            ${triage?.resumo_curto ? `
              <div class="sg-detail-card">
                <span class="sg-intel-sublabel">Resumo</span>
                <div class="sg-intel-summary">${esc(triage.resumo_curto)}</div>
              </div>` : ""}

            ${am.stage === "dry_run_loading" ? `
              <div class="sg-exec-box loading"><div class="sg-spinner"></div><span>Validando disponibilidade do botão Aprovar no SIGADAER…</span></div>` : ""}
            ${am.stage === "executing" ? `
              <div class="sg-exec-box loading"><div class="sg-spinner"></div><span>Executando aprovação confirmada no SIGADAER…</span></div>` : ""}
            ${am.stage === "error" ? `
              <div class="sg-exec-box err"><strong>Falha na aprovação:</strong> ${esc(am.error)}</div>` : ""}
            ${am.stage === "done" ? `
              <div class="sg-exec-box ok">
                <div class="sg-exec-title">Documento aprovado no SIGADAER com sucesso.</div>
                <div class="sg-exec-sub">Se precisar Assinar com senha/token ou Expedir, use a janela acoplada do SIGADAER.</div>
                <div class="sg-exec-actions">
                  <button type="button" class="sg-primary-btn sm" onclick="window.SCONT_SIGADAER_HUB.openDockedSigadaer('${esc(doc.doc_id)}')">Abrir janela acoplada para Assinar ↗</button>
                  <button type="button" class="sg-secondary-btn sm" onclick="window.SCONT_SIGADAER_HUB.closeApproveModal()">Fechar</button>
                </div>
              </div>` : ""}

            ${am.stage === "confirm" ? `
              <div class="sg-exec-actions">
                <button type="button" class="sg-primary-btn" onclick="window.SCONT_SIGADAER_HUB.runApproveDryRun()">Validar aprovação (Etapa 1/2)</button>
                <button type="button" class="sg-secondary-btn" onclick="window.SCONT_SIGADAER_HUB.closeApproveModal()">Cancelar</button>
              </div>` : ""}
            ${am.stage === "awaiting_execute" ? `
              <div class="sg-exec-box preview">
                <div class="sg-exec-title">Prévia validada no SIGADAER</div>
                <div class="sg-exec-sub">Função ativa: <strong>${esc(am.summary?.funcao_ativa || "confirmada")}</strong>. Clique abaixo para concluir a aprovação.</div>
                <div class="sg-exec-actions">
                  <button type="button" class="sg-primary-btn" onclick="window.SCONT_SIGADAER_HUB.confirmApproveExecute()">Confirmar Aprovação</button>
                  <button type="button" class="sg-secondary-btn" onclick="window.SCONT_SIGADAER_HUB.closeApproveModal()">Cancelar</button>
                </div>
              </div>` : ""}
          </div>
        </div>
      </div>
    `;
  }

  function renderMiniSigadaerModalHTML() {
    const ms = sg.miniSigadaer;
    if (!ms.open) return "";
    const doc = ms.docId
      ? (sg.docs.find((d) => String(d.doc_id) === String(ms.docId))
        || (sg.remoteSearch.items || []).find((d) => String(d.doc_id) === String(ms.docId))
        || { doc_id: ms.docId })
      : null;
    const f = ms.form;
    const canEdit = doc ? canEditDraftDoc(doc) : false;

    return `
      <div class="sg-modal-backdrop" onclick="if(event.target===this)window.SCONT_SIGADAER_HUB.closeMiniSigadaer()">
        <div class="sg-modal-sheet sg-mini-drawer" role="dialog" aria-modal="true" aria-label="Mini SIGADAER integrado">
          <div class="sg-sheet-grabber" aria-hidden="true"><span></span></div>
          <div class="sg-modal-topbar">
            <div class="sg-modal-title-group">
              <h3 class="sg-modal-title">Mini SIGADAER${doc ? ` · SIGAD ${esc(doc.numero_sigad || doc.doc_id)}` : ""}</h3>
              <span class="sg-modal-sub">${ms.mode === "new" ? "Redigir novo expediente sincronizado em Rascunhos" : (ms.mode === "edit" ? "Editar minuta sincronizada com o SIGADAER" : "Visualização integrada (PDF, texto, metadados e anexos)")}</span>
            </div>
            <button type="button" class="sg-close-btn" aria-label="Fechar" onclick="window.SCONT_SIGADAER_HUB.closeMiniSigadaer()">×</button>
          </div>

          <div class="sg-modal-toolbar">
            <div class="sg-segmented" role="tablist">
              ${doc ? `
                <button type="button" role="tab" aria-selected="${ms.mode === "view" ? "true" : "false"}" class="sg-seg-btn ${ms.mode === "view" ? "active" : ""}" onclick="window.SCONT_SIGADAER_HUB.switchMiniSigadaerMode('view')">
                  Visualizar Recebido
                </button>` : ""}
              ${doc && canEdit ? `
                <button type="button" role="tab" aria-selected="${ms.mode === "edit" ? "true" : "false"}" class="sg-seg-btn ${ms.mode === "edit" ? "active" : ""}" onclick="window.SCONT_SIGADAER_HUB.switchMiniSigadaerMode('edit')">
                  Editar Minuta
                </button>` : ""}
              <button type="button" role="tab" aria-selected="${ms.mode === "new" ? "true" : "false"}" class="sg-seg-btn ${ms.mode === "new" ? "active" : ""}" onclick="window.SCONT_SIGADAER_HUB.switchMiniSigadaerMode('new')">
                Novo Ofício / Despacho
              </button>
            </div>
          </div>

          <div class="sg-modal-body" id="sg-mini-sigadaer-body">
            ${ms.loading ? `<div class="sg-exec-box loading"><div class="sg-spinner"></div><span>Sincronizando expediente com o SIGADAER…</span></div>` : ""}
            ${ms.error ? `<div class="sg-exec-box err"><strong>SIGADAER:</strong> ${esc(ms.error)}</div>` : ""}
            ${ms.doneMsg ? `
              <div class="sg-exec-box ok">
                <div class="sg-exec-title">${esc(ms.doneMsg)}</div>
                <div class="sg-exec-actions">
                  <button type="button" class="sg-primary-btn sm" onclick="window.SCONT_SIGADAER_HUB.openDockedSigadaerUrl('${esc(ms.doneLink)}')">Abrir na janela acoplada ↗</button>
                </div>
              </div>` : ""}

            ${ms.mode === "view" && doc ? `
              <div class="sg-meta-grid">
                <div class="sg-meta-cell"><span>Tipo / Nº</span><strong>${esc([doc.tipo, doc.numero].filter(Boolean).join(" · ") || "—")}</strong></div>
                <div class="sg-meta-cell"><span>NUP</span><strong class="tabular">${esc(doc.nup || "Não informado")}</strong></div>
                <div class="sg-meta-cell"><span>OM Origem</span><strong>${esc(doc.om_origem || "—")}</strong></div>
                <div class="sg-meta-cell"><span>Autor / Data</span><strong>${esc([doc.autor, doc.data_documento].filter(Boolean).join(" · ") || "—")}</strong></div>
              </div>
              ${ms.pdfUrl ? `<iframe class="sg-mini-pdf-frame" src="${esc(ms.pdfUrl)}" title="Pré-visualização do PDF do expediente"></iframe>` : ""}
              ${ms.conteudoTexto ? `
                <div class="sg-detail-section">
                  <span class="sg-intel-sublabel">Texto extraído do documento</span>
                  <div class="sg-mini-text-viewer">${esc(ms.conteudoTexto)}</div>
                </div>` : (!ms.loading ? `<div class="sg-muted-copy">Nenhum PDF/texto extraído. Clique abaixo para recarregar ou abra a janela acoplada.</div>` : "")}
              ${ms.anexos.length ? `
                <div class="sg-detail-section">
                  <span class="sg-intel-sublabel">Anexos (${ms.anexos.length})</span>
                  <div class="sg-mini-rows">
                    ${ms.anexos.map((a) => `<div class="sg-mini-row"><strong>${esc(a.nome || "Anexo")}</strong><span>${[a.tipo, a.extensao, a.data_anexacao].filter(Boolean).map(esc).join(" · ")}</span></div>`).join("")}
                  </div>
                </div>` : ""}
            ` : `
              <div class="sg-composer-fields">
                <div class="sg-field-row">
                  ${ms.mode === "new" ? `
                    <label class="sg-field">
                      <span>Tipo de documento (NSCA 10-2)</span>
                      <select class="sg-input" onchange="window.SCONT_SIGADAER_HUB.updateMiniField('tipo',this.value)">
                        ${DRAFT_TYPES.map((t) => `<option value="${esc(t)}" ${f.tipo === t ? "selected" : ""}>${esc(t)}</option>`).join("")}
                      </select>
                    </label>` : ""}
                  <label class="sg-field sg-field-sm">
                    <span>Prioridade</span>
                    <select class="sg-input" onchange="window.SCONT_SIGADAER_HUB.updateMiniField('prioridade',this.value)">
                      <option value="ROTINA" ${f.prioridade === "ROTINA" ? "selected" : ""}>ROTINA</option>
                      <option value="URGENTE" ${f.prioridade === "URGENTE" ? "selected" : ""}>URGENTE</option>
                    </select>
                  </label>
                  <label class="sg-field sg-field-sm">
                    <span>NUP (opcional)</span>
                    <input type="text" class="sg-input tabular" value="${esc(f.nup)}" placeholder="67222.000000/2026-00" oninput="window.SCONT_SIGADAER_HUB.updateMiniField('nup',this.value)" />
                  </label>
                </div>

                <div class="sg-field-row">
                  <label class="sg-field">
                    <span>Assunto</span>
                    <input type="text" class="sg-input" value="${esc(f.assunto)}" placeholder="Assunto oficial do expediente" oninput="window.SCONT_SIGADAER_HUB.updateMiniField('assunto',this.value)" />
                  </label>
                  <label class="sg-field sg-field-sm">
                    <span>Órgão / Destinatário</span>
                    <input type="text" class="sg-input" value="${esc(f.orgaoDestino)}" placeholder="Ex.: Agente de Controle Interno" oninput="window.SCONT_SIGADAER_HUB.updateMiniField('orgaoDestino',this.value)" />
                  </label>
                </div>

                <div class="sg-field">
                  <div class="sg-sec-head">
                    <span>Corpo numerado do documento</span>
                    <div class="sg-mini-num-toolbar">
                      <button type="button" class="sg-quick-chip" onclick="window.SCONT_SIGADAER_HUB.insertMiniParagraph()">+ Parágrafo numerado</button>
                      <button type="button" class="sg-quick-chip" onclick="window.SCONT_SIGADAER_HUB.insertMiniSubitem()">+ Subitem (1.1)</button>
                    </div>
                  </div>
                  <textarea id="sg-mini-corpo-textarea" class="sg-input sg-textarea" rows="8" placeholder="1. Informo a V. Sa. que…&#10;&#10;2. Diante do exposto, solicito…" oninput="window.SCONT_SIGADAER_HUB.updateMiniField('corpo',this.value)">${esc(f.corpo)}</textarea>
                </div>

                ${ms.awaitingConfirm ? `
                  <div class="sg-exec-box preview">
                    <div class="sg-exec-title">Prévia validada no SIGADAER</div>
                    <div class="sg-preview-text">${esc(ms.previewSummary?.preview_text || "Pronto para salvar em Rascunhos no SIGADAER.")}</div>
                    <div class="sg-exec-actions">
                      <button type="button" class="sg-primary-btn sm" ${ms.saving ? "disabled" : ""} onclick="window.SCONT_SIGADAER_HUB.confirmMiniSave()">
                        ${ms.saving ? "Salvando…" : "Confirmar e Salvar no SIGADAER"}
                      </button>
                      <button type="button" class="sg-secondary-btn sm" onclick="window.SCONT_SIGADAER_HUB.cancelMiniConfirm()">Editar</button>
                    </div>
                  </div>` : `
                  <div class="sg-exec-actions">
                    <button type="button" class="sg-primary-btn" ${ms.saving ? "disabled" : ""} onclick="window.SCONT_SIGADAER_HUB.runMiniSaveDryRun()">
                      ${ms.saving ? "Validando…" : (ms.mode === "edit" ? "Validar e Salvar Edição" : "Validar e Salvar Rascunho")}
                    </button>
                    ${doc && canApproveDoc(doc) ? `
                      <button type="button" class="sg-approve-btn" onclick="window.SCONT_SIGADAER_HUB.closeMiniSigadaer();window.SCONT_SIGADAER_HUB.openApproveModal('${esc(doc.doc_id)}')">
                        ✓ Aprovar
                      </button>` : ""}
                  </div>`}
              </div>
            `}

            <div class="sg-mini-sec-bar">
              <span>O SIGADAER bloqueia iframe (<code>X-Frame-Options: DENY</code>). Para <strong>Assinar, Expedir, Arquivar ou Excluir</strong>, use a janela lateral acoplada:</span>
              <button type="button" class="sg-secondary-btn sm" onclick="window.SCONT_SIGADAER_HUB.openDockedSigadaerUrl('${esc(doc ? buildDocDeepLink(doc) : `${SIGADAER_BASE_URL}/pages/redacao/novo.jsf`)}')">
                Abrir janela acoplada do SIGADAER ↗
              </button>
            </div>
          </div>
        </div>
      </div>
    `;
  }

  function syncModalPortal() {
    if (typeof document === "undefined" || !document.body) return;
    const html = [
      renderMobileDetailSheetHTML(),
      renderPatternsModalHTML(),
      renderApproveModalHTML(),
      renderMiniSigadaerModalHTML(),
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
    portal.innerHTML = html;
    setBackgroundScrollLock(true);
  }

  function renderBody() {
    syncModalPortal();
    const zmHub = window.SCONT_ZIMBRA_HUB || null;
    const zmOrigin = zmHub && typeof zmHub.getOrigin === "function" ? zmHub.getOrigin() : "sigadaer";
    const showSigadaer = zmOrigin === "all" || zmOrigin === "sigadaer";
    const showZimbra = Boolean(zmHub) && (zmOrigin === "all" || zmOrigin === "zimbra_inst" || zmOrigin === "zimbra_pessoal");
    if (zmHub && typeof zmHub.syncBatchBarPortal === "function") {
      zmHub.syncBatchBarPortal();
    }
    const sel = getSelectedItem();
    return `
      <div class="sg-wrap">
        ${renderCompactHeaderHTML()}
        ${zmHub ? zmHub.renderOriginFilterBarHTML(getCaixaCount("CAIXA_ENTRADA")) : ""}
        ${showZimbra && !showSigadaer ? `
          <div class="sg-zimbra-scroll-pane">
            ${zmHub.renderSyncStatusStripHTML()}
            ${zmHub.renderZimbraSectionHTML({ unified: false, query: undefined })}
          </div>` : ""}
        ${showSigadaer ? `
          ${showZimbra ? zmHub.renderSyncStatusStripHTML() : ""}
          ${renderRemindersGridHTML()}
          ${renderSegmentedControlHTML()}
          <div class="sg-workspace">
            <div class="sg-master-col">
              ${renderUnifiedSearchHTML()}
              <div class="sg-mail-list" id="sg-list-slot">
                ${showZimbra ? zmHub.renderZimbraSectionHTML({ unified: true, query: sg.q }) : ""}
                ${renderListHTML()}
              </div>
            </div>
            <aside class="sg-detail-col" id="sg-desktop-detail-slot" aria-label="Leitura e ações do expediente">
              ${renderSelectedDetailInnerHTML(sel)}
            </aside>
          </div>` : ""}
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
    const zmHub = window.SCONT_ZIMBRA_HUB;
    if (zmHub && zmHub.getOrigin() === "all") {
      const zmSection = document.querySelector("#sigadaer-hub-root .zm-section.is-unified");
      if (zmSection) {
        const tmp = document.createElement("div");
        tmp.innerHTML = zmHub.renderZimbraSectionHTML({ unified: true, query: sg.q });
        if (tmp.firstElementChild) zmSection.replaceWith(tmp.firstElementChild);
      }
    }
    const inlineSlot = document.getElementById("sg-search-inline-slot");
    if (inlineSlot) {
      const hasQuery = String(sg.q || "").trim().length > 0;
      inlineSlot.innerHTML = hasQuery ? `
        <button type="button" class="sg-search-acervo-btn" ${sg.remoteSearch.loading ? "disabled" : ""} onclick="window.SCONT_SIGADAER_HUB.triggerRemoteSearch()">
          ${sg.remoteSearch.loading ? "Buscando…" : "Buscar no acervo ↵"}
        </button>` : "";
    }
  }

  function rerender() {
    if (!isCurrentTab()) {
      syncModalPortal();
      if (window.SCONT_ZIMBRA_HUB && typeof window.SCONT_ZIMBRA_HUB.syncBatchBarPortal === "function") {
        window.SCONT_ZIMBRA_HUB.syncBatchBarPortal();
      }
      return;
    }
    const root = document.getElementById("sigadaer-hub-root");
    if (!root) return;
    const activeEl = document.activeElement;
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
      toast("IA local indisponível no momento. Você pode enfileirar para o Mac local.");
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
      toastDetail: "Processamento restrito ao Mac local…",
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
      toastDetail: "Será processado quando o Mac local estiver online.",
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
      toast("IA local indisponível no momento. Enfileire para o Mac local ou use Frases Cadastradas.");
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
      toastDetail: "Processamento restrito ao Mac local…",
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

    if (c.acao === "encaminhar") {
      if (!String(c.destinatario || "").trim()) {
        toast("Informe o destinatário antes de gerar a prévia.");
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
        toast("Informe a providência para resolver a pendência.");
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
    getLinkedForContrato,
    renderContractSectionHTML,
    onJobUpdate(job) {
      if (!job || job.plugin !== "sigadaer") return;
      const st = String(job.status || "").toLowerCase();
      if (st === "completed" || st === "failed" || st === "cancelled" || st === "awaiting_approval") {
        handleJobFinished(job);
      }
    },
    toggleOverflowMenu() {
      sg.overflowOpen = !sg.overflowOpen;
      rerender();
    },
    closeOverflowMenu() {
      sg.overflowOpen = false;
      rerender();
    },
    setCaixa(caixaKey) {
      sg.caixa = caixaKey;
      sg.quickFilter = "all";
      sg.remoteSearch.active = false;
      sg.remoteSearch.error = "";
      sg.selectedKey = "";
      rerender();
    },
    clearQuickFilter() {
      sg.quickFilter = "all";
      rerender();
    },
    clickPendencia(chave) {
      sg.remoteSearch.active = false;
      sg.remoteSearch.error = "";
      if (chave === "subordinados_vencidos") {
        sg.caixa = sg.caixa === "DOCUMENTOS_DO_SETOR" ? "CAIXA_ENTRADA" : "DOCUMENTOS_DO_SETOR";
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
      sg.overflowOpen = false;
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
    openDockedSigadaer(docId) {
      const doc = sg.docs.find((d) => String(d.doc_id) === String(docId))
        || (sg.remoteSearch.items || []).find((d) => String(d.doc_id) === String(docId));
      openDockedSigadaerWindow(doc ? buildDocDeepLink(doc) : `${SIGADAER_BASE_URL}/caixa/CAIXA_ENTRADA/`);
    },
    openDockedSigadaerUrl(url) {
      openDockedSigadaerWindow(url);
    },
    openApproveModal(docId) {
      sg.approveModal = {
        open: true,
        docId: String(docId),
        stage: "confirm",
        dryRunJobId: "",
        summary: null,
        error: "",
      };
      rerender();
    },
    closeApproveModal() {
      sg.approveModal.open = false;
      rerender();
    },
    async runApproveDryRun() {
      const did = sg.approveModal.docId;
      const doc = sg.docs.find((d) => String(d.doc_id) === String(did)) || { doc_id: did };
      sg.approveModal = { ...sg.approveModal, stage: "dry_run_loading", error: "" };
      rerender();
      const params = {
        doc_id: String(did),
        assunto: doc.assunto || "",
        nup: doc.nup || "",
      };
      if (sg.sessionHealth?.funcao_ativa) params.expected_funcao = sg.sessionHealth.funcao_ativa;
      const job = await enqueueSigadaer("approve", params, {
        mode: "dry_run",
        toastTitle: "Validando aprovação no SIGADAER",
        toastDetail: `SIGAD #${did}…`,
      });
      if (job && job.id) {
        watchJob(job.id, { type: "approve_dry_run", docId: String(did), action: "approve" });
      } else {
        sg.approveModal.stage = "confirm";
        rerender();
      }
    },
    async confirmApproveExecute() {
      const dryRunJobId = sg.approveModal.dryRunJobId;
      const did = sg.approveModal.docId;
      if (!dryRunJobId || !sb()) return;
      sg.approveModal = { ...sg.approveModal, stage: "executing", error: "" };
      rerender();
      try {
        const { data, error } = await sb().rpc("cockpit_approve_and_enqueue_execute", {
          p_dry_run_job_id: dryRunJobId,
        });
        if (error) throw error;
        if (data?.id) {
          watchJob(data.id, { type: "approve_execute", docId: String(did), action: "approve" });
        } else {
          throw new Error("Não foi possível enfileirar a execução da aprovação.");
        }
      } catch (err) {
        sg.approveModal = {
          ...sg.approveModal,
          stage: "error",
          error: String(err?.message || err || "Falha ao autorizar aprovação."),
        };
        rerender();
      }
    },
    async openMiniSigadaer(mode = "view", docId = "") {
      const did = String(docId || "");
      const doc = did
        ? (sg.docs.find((d) => String(d.doc_id) === did) || (sg.remoteSearch.items || []).find((d) => String(d.doc_id) === did))
        : null;
      const effMode = !doc ? "new" : mode;
      sg.miniSigadaer = {
        open: true,
        mode: effMode,
        docId: did,
        loading: effMode === "view" || effMode === "edit",
        saving: false,
        dryRunJobId: "",
        awaitingConfirm: false,
        previewSummary: null,
        error: "",
        doneMsg: "",
        doneLink: "",
        pdfUrl: "",
        conteudoTexto: sg.detailCache[did]?.conteudo_texto || "",
        anexos: sg.detailCache[did]?.anexos || [],
        form: {
          tipo: "Ofício (âmbito interno à OM)",
          prioridade: "ROTINA",
          nup: doc?.nup || "",
          orgaoDestino: "",
          destinatario: "",
          assunto: effMode === "edit" ? (doc?.assunto || "") : (doc ? `Ref.: ${doc.assunto || ""}`.slice(0, 180) : ""),
          corpo: effMode === "new" ? "1. \n\n2. " : "",
        },
      };
      rerender();

      if (effMode === "view" && did) {
        const job = await enqueueSigadaer("fetch_doc_pdf", {
          doc_id: did,
          caixa: doc?.caixa || "",
          deep_link: doc?.deep_link || "",
        }, {
          toastTitle: "Abrindo Mini SIGADAER",
          toastDetail: `Carregando PDF e metadados do SIGAD #${did}…`,
        });
        if (job && job.id) watchJob(job.id, { type: "mini_fetch_pdf", docId: did });
        else { sg.miniSigadaer.loading = false; rerender(); }
      } else if (effMode === "edit" && did) {
        const params = { doc_id: did };
        if (sg.sessionHealth?.funcao_ativa) params.expected_funcao = sg.sessionHealth.funcao_ativa;
        const job = await enqueueSigadaer("read_draft", params, {
          toastTitle: "Carregando minuta editável",
          toastDetail: `Lendo campos do SIGAD #${did}…`,
        });
        if (job && job.id) watchJob(job.id, { type: "mini_read_draft", docId: did });
        else { sg.miniSigadaer.loading = false; rerender(); }
      }
    },
    closeMiniSigadaer() {
      sg.miniSigadaer.open = false;
      rerender();
    },
    switchMiniSigadaerMode(nextMode) {
      const did = sg.miniSigadaer.docId;
      return window.SCONT_SIGADAER_HUB.openMiniSigadaer(nextMode, did);
    },
    updateMiniField(field, value) {
      sg.miniSigadaer.form[field] = value;
      sg.miniSigadaer.awaitingConfirm = false;
    },
    insertMiniParagraph() {
      const cur = String(sg.miniSigadaer.form.corpo || "");
      const nums = Array.from(cur.matchAll(/^(\d+)\.\s/gm)).map((m) => Number(m[1]));
      const next = nums.length ? Math.max(...nums) + 1 : 1;
      sg.miniSigadaer.form.corpo = cur.trim() ? `${cur.trimEnd()}\n\n${next}. ` : `${next}. `;
      rerender();
    },
    insertMiniSubitem() {
      const cur = String(sg.miniSigadaer.form.corpo || "");
      const nums = Array.from(cur.matchAll(/^(\d+)\.\s/gm)).map((m) => Number(m[1]));
      const last = nums.length ? nums[nums.length - 1] : 1;
      sg.miniSigadaer.form.corpo = cur.trim() ? `${cur.trimEnd()}\n${last}.1. ` : `${last}.1. `;
      rerender();
    },
    cancelMiniConfirm() {
      sg.miniSigadaer.awaitingConfirm = false;
      sg.miniSigadaer.dryRunJobId = "";
      rerender();
    },
    async runMiniSaveDryRun() {
      const ms = sg.miniSigadaer;
      const f = ms.form;
      if (!String(f.assunto || "").trim()) { toast("Informe o assunto do documento."); return; }
      if (!String(f.corpo || "").trim()) { toast("Informe o corpo do documento."); return; }
      ms.saving = true;
      ms.error = "";
      ms.doneMsg = "";
      rerender();

      const isEdit = ms.mode === "edit" && ms.docId;
      const action = isEdit ? "update_draft" : "create_draft";
      const params = isEdit
        ? {
          doc_id: ms.docId,
          assunto: f.assunto.trim(),
          nup: f.nup.trim(),
          prioridade: f.prioridade,
          orgao_destino: f.orgaoDestino.trim(),
          corpo: f.corpo.trim(),
        }
        : {
          tipo: f.tipo,
          assunto: f.assunto.trim(),
          nup: f.nup.trim(),
          prioridade: f.prioridade,
          orgao_destino: f.orgaoDestino.trim(),
          corpo: f.corpo.trim(),
          ...(ms.docId ? { reply_to_doc_id: ms.docId } : {}),
        };
      if (sg.sessionHealth?.funcao_ativa) params.expected_funcao = sg.sessionHealth.funcao_ativa;

      const job = await enqueueSigadaer(action, params, {
        mode: "dry_run",
        toastTitle: isEdit ? "Validando edição da minuta" : "Validando novo rascunho",
        toastDetail: "Preparando prévia segura no SIGADAER…",
      });
      if (job && job.id) {
        watchJob(job.id, { type: "mini_save_dry_run", docId: ms.docId, action });
      } else {
        ms.saving = false;
        rerender();
      }
    },
    async confirmMiniSave() {
      const ms = sg.miniSigadaer;
      if (!ms.dryRunJobId || !sb()) return;
      ms.saving = true;
      ms.error = "";
      rerender();
      try {
        const { data, error } = await sb().rpc("cockpit_approve_and_enqueue_execute", {
          p_dry_run_job_id: ms.dryRunJobId,
        });
        if (error) throw error;
        if (data?.id) {
          const action = ms.mode === "edit" && ms.docId ? "update_draft" : "create_draft";
          watchJob(data.id, { type: "mini_save_execute", docId: ms.docId, action });
        } else {
          throw new Error("Não foi possível confirmar o salvamento.");
        }
      } catch (err) {
        ms.saving = false;
        ms.error = String(err?.message || err || "Falha ao salvar no SIGADAER.");
        rerender();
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

      // Motor Gemini direto do Hub quando o Mac local nao esta online (iPhone / qualquer dispositivo)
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
    async triggerSync(scope = "fast") {
      sg.overflowOpen = false;
      if (sg.syncBusy) return;
      const scopeNorm = scope === "full" ? "full" : "fast";
      sg.syncBusy = scopeNorm;
      rerender();
      const job = await enqueueSigadaer("sync", { scope: scopeNorm }, {
        toastTitle: scopeNorm === "full" ? "Sincronizando todas as caixas" : "Atualização rápida",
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
