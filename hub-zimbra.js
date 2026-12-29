/* ============================================================================
 * SCONT HUB — MODULO ZIMBRA (FASE 4 · PROPOSTA 2 NATIVA APPLE)
 * - Caixa de Triagem Unificada com SIGADAER (Tudo / SIGADAER / Institucional / Pessoal)
 * - Toggle rapido de privacidade ("Ocultar pessoais") para compartilhamento de tela
 * - Cards limpos com resumo IA, prioridade, chips clicaveis de PAG/Contrato e anexos PDF
 * - Acoes inline no card (sem modal): resposta sugerida colapsavel, editar inline,
 *   criar rascunho na conta exata, concluir/ignorar otimista e toggle "Sensivel (IA Local)"
 * - Selecao em lote com barra flutuante inferior estilo Apple
 * - Status de sincronizacao do agente (zimbra_sync_state + Keychain + offline)
 * ========================================================================== */
(function () {
  "use strict";

  const HIDE_PERSONAL_STORAGE_KEY = "scont_zimbra_hide_personal";

  const STATUS_LABELS = {
    pending_filter: "Em triagem",
    pending_ai: "Aguardando IA",
    triaged: "Triado",
    draft_created: "Rascunho salvo",
    done: "Concluído",
    ignored: "Ignorado",
  };

  const PRIORITY_META = {
    P0: { label: "Crítico", short: "P0", cls: "p0" },
    P1: { label: "Alto", short: "P1", cls: "p1" },
    P2: { label: "Médio", short: "P2", cls: "p2" },
    P3: { label: "Informativo", short: "P3", cls: "p3" },
  };

  const STATUS_FILTERS = [
    { key: "inbox", label: "A triar" },
    { key: "draft_created", label: "Rascunhos" },
    { key: "done", label: "Concluídos" },
    { key: "ignored", label: "Ignorados" },
    { key: "all", label: "Todos" },
  ];

  function readHidePersonalPref() {
    try {
      return sessionStorage.getItem(HIDE_PERSONAL_STORAGE_KEY) === "1";
    } catch (_) {
      return false;
    }
  }

  function saveHidePersonalPref(val) {
    try {
      sessionStorage.setItem(HIDE_PERSONAL_STORAGE_KEY, val ? "1" : "0");
    } catch (_) {}
  }

  const zm = {
    loaded: false,
    loading: false,
    messages: [],
    syncStates: [],
    origin: "all", // 'all' | 'sigadaer' | 'zimbra_inst' | 'zimbra_pessoal'
    statusFilter: "inbox", // 'inbox' | 'draft_created' | 'done' | 'ignored' | 'all'
    hidePersonal: readHidePersonalPref(),
    q: "",
    expandedReplies: {}, // id -> boolean
    editingDrafts: {}, // id -> string (texto em edicao inline)
    busyIds: {}, // id -> 'draft' | 'status' | 'local_ai' | 'save_text'
    selectedIds: {}, // id -> true
    batchBusy: false,
    syncBusy: false,
    syncJobId: "",
    agentOnline: true,
    agentChecked: false,
    zimbraHealth: null, // session_health.zimbra
    localAi: null,
    pendingJobs: {}, // jobId -> { type, msgId, targetLabel }
    jobPollTimers: {},
    channel: null,
    reloadTimer: null,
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
    if (host().showToast) {
      host().showToast(msg);
    } else if (typeof window.showToast === "function") {
      window.showToast(msg);
    }
  }

  function isCurrentTab() {
    return host().ui?.tab === "sigadaer_hub";
  }

  function notifyHostRerender() {
    if (window.SCONT_SIGADAER_HUB && typeof window.SCONT_SIGADAER_HUB.rerender === "function") {
      window.SCONT_SIGADAER_HUB.rerender();
    } else {
      syncBatchBarPortal();
    }
  }

  // ---- FORMATACAO SEGURA (ZERO CHAVES TECNICAS NA UI) ----

  function getMailboxes(msg) {
    const raw = Array.isArray(msg?.mailboxes) ? msg.mailboxes : [];
    const out = [];
    if (raw.includes("institucional")) out.push("institucional");
    if (raw.includes("pessoal")) out.push("pessoal");
    return out;
  }

  function isPersonalOnly(msg) {
    if (typeof msg?.is_personal_only === "boolean") return msg.is_personal_only;
    const mbs = getMailboxes(msg);
    return mbs.length === 1 && mbs[0] === "pessoal";
  }

  function isBothMailboxes(msg) {
    const mbs = getMailboxes(msg);
    return mbs.includes("institucional") && mbs.includes("pessoal");
  }

  function formatTargetAccountShort(accountEmail) {
    const raw = String(accountEmail || "").trim().toLowerCase();
    if (!raw) return "contratos.basm";
    if (raw.includes("contratos.basm")) return "contratos.basm";
    if (raw.includes("dornaswod")) return "dornaswod";
    const localPart = raw.split("@")[0];
    return localPart || "conta padrão";
  }

  function getTargetAccountForMsg(msg) {
    const mbs = getMailboxes(msg);
    if (mbs.includes("institucional")) return "contratos.basm@fab.mil.br";
    return String(msg?.primary_account || "dornaswod@fab.mil.br").trim() || "dornaswod@fab.mil.br";
  }

  function getAccountBadge(msg) {
    const mbs = getMailboxes(msg);
    const hasInst = mbs.includes("institucional");
    const hasPers = mbs.includes("pessoal");
    if (hasInst && hasPers) {
      if (zm.hidePersonal) {
        return { label: "Institucional", cls: "inst", title: "Caixa Institucional" };
      }
      return { label: "Ambas", cls: "both", title: "Presente nas caixas Institucional e Pessoal (resposta via contratos.basm)" };
    }
    if (hasInst) return { label: "Institucional", cls: "inst", title: "Caixa Institucional" };
    return { label: "Pessoal", cls: "pers", title: "Caixa Pessoal" };
  }

  function formatStatusLabel(status) {
    return STATUS_LABELS[String(status || "").toLowerCase()] || "Em triagem";
  }

  function formatRelativeTime(isoStr) {
    if (!isoStr) return "";
    const dt = new Date(isoStr);
    const ts = dt.getTime();
    if (!Number.isFinite(ts) || ts <= 0) return "";
    const diffSec = Math.floor((Date.now() - ts) / 1000);
    if (diffSec < 45) return "agora";
    if (diffSec < 3600) {
      const m = Math.max(1, Math.floor(diffSec / 60));
      return `há ${m} min`;
    }
    if (diffSec < 86400) {
      const h = Math.floor(diffSec / 3600);
      return `há ${h} h`;
    }
    const now = new Date();
    const yesterday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
    const sameYesterday =
      dt.getFullYear() === yesterday.getFullYear() &&
      dt.getMonth() === yesterday.getMonth() &&
      dt.getDate() === yesterday.getDate();
    if (sameYesterday) return "ontem";
    const meses = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];
    const d = String(dt.getDate()).padStart(2, "0");
    return `${d} ${meses[dt.getMonth()] || ""}`;
  }

  function formatSyncTimestamp(isoStr) {
    if (!isoStr) return "Nunca sincronizado";
    const rel = formatRelativeTime(isoStr);
    const dt = new Date(isoStr);
    const hh = String(dt.getHours()).padStart(2, "0");
    const mm = String(dt.getMinutes()).padStart(2, "0");
    return rel ? `${rel} (${hh}:${mm})` : `${hh}:${mm}`;
  }

  function formatSenderDisplay(msg) {
    const name = String(msg?.from_name || "").trim();
    const email = String(msg?.from_email || "").trim();
    if (name && name.toLowerCase() !== email.toLowerCase()) {
      return name;
    }
    if (email) {
      const local = email.split("@")[0] || email;
      return local;
    }
    return "Remetente não informado";
  }

  function formatFileSize(bytes) {
    const n = Number(bytes || 0);
    if (!Number.isFinite(n) || n <= 0) return "";
    if (n < 1024) return `${n} B`;
    if (n < 1024 * 1024) return `${Math.round(n / 1024)} KB`;
    return `${(n / (1024 * 1024)).toFixed(1).replace(".", ",")} MB`;
  }

  function sanitizeErrorForUi(rawErr) {
    const s = String(rawErr || "").trim();
    if (!s) return "";
    if (/keychain|security find-generic-password|credencial|password|senha|auth/i.test(s)) {
      return "Credencial ausente ou inválida no Keychain do Mac ativo.";
    }
    if (/timeout|timed out|eof|connection|socket|network|offline|vpn|intraer/i.test(s)) {
      return "Sem conexão com o servidor de e-mail. Verifique a rede ou VPN.";
    }
    return "Não foi possível sincronizar esta caixa no momento.";
  }

  // ---- RESOLUCAO DE CONTRATOS / PAGS E ANEXOS PDF ----

  function findContratoByRef(contratoStr, pagStr) {
    const list = window.SCONT_SILOMS_HUB?.getContratos?.() || [];
    if (!list.length) return null;
    const ctNorm = norm(contratoStr).replace(/\s+/g, "");
    const pagDig = digits(pagStr);
    if (ctNorm) {
      const byNum = list.find((c) => {
        const cn = norm(c.numero_contrato).replace(/\s+/g, "");
        return cn && (cn === ctNorm || cn.includes(ctNorm) || ctNorm.includes(cn));
      });
      if (byNum) return byNum;
    }
    if (pagDig.length >= 9) {
      const byPag = list.find((c) => {
        const cp = digits(c.pag || c.nup || "");
        return cp && (cp === pagDig || cp.endsWith(pagDig) || pagDig.endsWith(cp));
      });
      if (byPag) return byPag;
    }
    return null;
  }

  function extractPdfAttachments(msg) {
    const meta = Array.isArray(msg?.attachments_meta) ? msg.attachments_meta : [];
    const hasExtractedText = String(msg?.attachments_text || "").trim().length > 0;
    return meta
      .filter((a) => a && (a.is_pdf || /\.pdf$/i.test(String(a.filename || ""))))
      .map((a, idx) => ({
        index: idx,
        filename: String(a.filename || `Anexo_${idx + 1}.pdf`).trim(),
        sizeLabel: formatFileSize(a.size_bytes),
        canOpen: Boolean(a.text_extracted || hasExtractedText || a.url || a.storage_url),
        url: a.url || a.storage_url || "",
      }));
  }

  function extractTextForAttachment(msg, filename) {
    const full = String(msg?.attachments_text || "").trim();
    if (!full) return "";
    const marker = `[Anexo PDF: ${filename}]`;
    const pos = full.indexOf(marker);
    if (pos >= 0) {
      const rest = full.slice(pos);
      const nextIdx = rest.indexOf("\n\n[Anexo PDF:", marker.length);
      return (nextIdx > 0 ? rest.slice(0, nextIdx) : rest).trim();
    }
    return full;
  }

  // ---- TELEMETRIA DO AGENTE & KEYCHAIN ----

  function extractZimbraTelemetry(agents) {
    if (!Array.isArray(agents) || !agents.length) {
      return { online: false, zimbraHealth: null, localAi: null };
    }
    const now = Date.now();
    const sorted = agents.slice().sort((a, b) =>
      String(b.last_heartbeat_at || "").localeCompare(String(a.last_heartbeat_at || ""))
    );
    const onlineAgents = sorted.filter((a) => {
      const hb = a?.last_heartbeat_at ? new Date(a.last_heartbeat_at).getTime() : 0;
      return hb > 0 && (now - hb) < 90000;
    });
    const primary = onlineAgents.find((a) => a.session_health?.zimbra) || onlineAgents[0] || sorted[0];
    const hb = primary?.last_heartbeat_at ? new Date(primary.last_heartbeat_at).getTime() : 0;
    const online = hb > 0 && (now - hb) < 90000;
    const zh = primary?.session_health?.zimbra || null;
    const lai = primary?.local_ai
      || primary?.session_health?.local_ai
      || primary?.session_health?.zimbra?.local_ai
      || primary?.session_health?.sigadaer?.local_ai
      || null;
    return { online, zimbraHealth: zh, localAi: lai };
  }

  function getSyncAlertInfo() {
    if (zm.agentChecked && !zm.agentOnline) {
      return {
        tone: "warn",
        title: "Agente local offline",
        detail: "A estação da Base não reportou atividade recente. Rascunhos e sincronizações ficam na fila até o agente reconectar.",
      };
    }

    const missingAccounts = [];
    const accountsObj = zm.zimbraHealth?.accounts;
    if (accountsObj && typeof accountsObj === "object") {
      Object.entries(accountsObj).forEach(([email, info]) => {
        if (!info || info.keychain_ok === true) return;
        const isPers = String(info.mailbox || "").toLowerCase() === "pessoal" || email.includes("dornaswod");
        if (zm.hidePersonal && isPers) return;
        missingAccounts.push(formatTargetAccountShort(email));
      });
    }
    if (missingAccounts.length > 0) {
      return {
        tone: "err",
        title: "Credencial ausente no Keychain do Mac ativo",
        detail: `Configure o acesso no Keychain para ${missingAccounts.join(" e ")} antes de sincronizar ou criar rascunhos.`,
      };
    }

    const visibleStates = getVisibleSyncStates();
    const errRow = visibleStates.find((s) => String(s.last_error || "").trim().length > 0);
    if (errRow) {
      const boxLabel = errRow.mailbox === "pessoal" ? "Pessoal" : "Institucional";
      return {
        tone: "warn",
        title: `Atenção na caixa ${boxLabel}`,
        detail: sanitizeErrorForUi(errRow.last_error),
      };
    }

    return null;
  }

  function getVisibleSyncStates() {
    return (zm.syncStates || [])
      .filter((s) => !(zm.hidePersonal && s.mailbox === "pessoal"))
      .slice()
      .sort((a, b) => (a.mailbox === "institucional" ? -1 : 1) - (b.mailbox === "institucional" ? -1 : 1));
  }

  // ---- CARREGAMENTO E REALTIME ----

  function scheduleReload(delayMs = 350) {
    if (zm.reloadTimer) clearTimeout(zm.reloadTimer);
    zm.reloadTimer = setTimeout(() => {
      zm.reloadTimer = null;
      loadAll(true);
    }, delayMs);
  }

  async function loadAll(force = false) {
    if (!sb() || zm.loading) return;
    if (zm.loaded && !force) return;
    zm.loading = true;
    try {
      const [msgRes, syncRes, agentRes] = await Promise.all([
        sb().from("zimbra_messages").select("*").order("received_at", { ascending: false }).limit(300),
        sb().from("zimbra_sync_state").select("*").order("mailbox", { ascending: true }),
        sb().from("cockpit_agent_status").select("agent_id,status,last_heartbeat_at,session_health").order("last_heartbeat_at", { ascending: false }).limit(6),
      ]);

      if (!msgRes.error && Array.isArray(msgRes.data)) {
        zm.messages = msgRes.data;
        // Limpa selecao de IDs que nao existem mais
        const existing = new Set(zm.messages.map((m) => String(m.id)));
        Object.keys(zm.selectedIds).forEach((id) => {
          if (!existing.has(id)) delete zm.selectedIds[id];
        });
      }
      if (!syncRes.error && Array.isArray(syncRes.data)) {
        zm.syncStates = syncRes.data;
      }
      if (!agentRes.error && Array.isArray(agentRes.data)) {
        const tel = extractZimbraTelemetry(agentRes.data);
        zm.agentOnline = tel.online;
        zm.agentChecked = true;
        if (tel.zimbraHealth) zm.zimbraHealth = tel.zimbraHealth;
        if (tel.localAi) zm.localAi = tel.localAi;
      }

      zm.loaded = true;
      if (!window.__SCONT_HYDRATING) {
        notifyHostRerender();
      }
    } catch (err) {
      console.error("[hub-zimbra] loadAll:", err);
    } finally {
      zm.loading = false;
    }
  }

  function subscribeRealtime() {
    if (!sb() || zm.channel) return;
    zm.channel = sb()
      .channel("scont-zimbra-hub-live")
      .on("postgres_changes", { event: "*", schema: "public", table: "zimbra_messages" }, (payload) => {
        const rec = payload?.new;
        if (payload?.eventType === "DELETE" && payload?.old?.id) {
          const delId = String(payload.old.id);
          zm.messages = zm.messages.filter((m) => String(m.id) !== delId);
          delete zm.selectedIds[delId];
          notifyHostRerender();
          return;
        }
        if (rec && rec.id) {
          const idx = zm.messages.findIndex((m) => String(m.id) === String(rec.id));
          if (idx >= 0) zm.messages[idx] = rec;
          else zm.messages.unshift(rec);
          zm.messages.sort((a, b) => String(b.received_at || "").localeCompare(String(a.received_at || "")));
          notifyHostRerender();
        } else {
          scheduleReload(300);
        }
      })
      .on("postgres_changes", { event: "*", schema: "public", table: "zimbra_sync_state" }, () => scheduleReload(250))
      .on("postgres_changes", { event: "*", schema: "public", table: "cockpit_agent_status" }, (payload) => {
        const rec = payload?.new;
        if (!rec) return;
        let changed = false;
        const hb = rec.last_heartbeat_at ? new Date(rec.last_heartbeat_at).getTime() : 0;
        if (hb > 0 && (Date.now() - hb) < 90000) {
          zm.agentOnline = true;
          zm.agentChecked = true;
          changed = true;
        }
        if (rec.session_health?.zimbra) {
          zm.zimbraHealth = rec.session_health.zimbra;
          changed = true;
        }
        const lai = rec.local_ai || rec.session_health?.local_ai || rec.session_health?.zimbra?.local_ai;
        if (lai) {
          zm.localAi = lai;
          changed = true;
        }
        if (changed) notifyHostRerender();
      })
      .subscribe();
  }

  // ---- FILTRAGEM E CONTADORES ----

  function getVisibleBaseMessages() {
    return (zm.messages || []).filter((m) => {
      if (zm.hidePersonal && isPersonalOnly(m)) return false;
      return true;
    });
  }

  function isActionableStatus(st) {
    const s = String(st || "").toLowerCase();
    return s !== "done" && s !== "ignored";
  }

  function getCounts() {
    const base = getVisibleBaseMessages();
    const inst = base.filter((m) => getMailboxes(m).includes("institucional") && isActionableStatus(m.triage_status)).length;
    const pers = zm.hidePersonal
      ? 0
      : base.filter((m) => getMailboxes(m).includes("pessoal") && isActionableStatus(m.triage_status)).length;
    const totalZimbra = base.filter((m) => isActionableStatus(m.triage_status)).length;
    return { inst, pers, totalZimbra };
  }

  function getFilteredMessages(externalQuery) {
    const qRaw = externalQuery !== undefined ? externalQuery : zm.q;
    const qNorm = norm(qRaw);

    return getVisibleBaseMessages().filter((m) => {
      const mbs = getMailboxes(m);
      if (zm.origin === "zimbra_inst" && !mbs.includes("institucional")) return false;
      if (zm.origin === "zimbra_pessoal" && !mbs.includes("pessoal")) return false;

      const st = String(m.triage_status || "pending_filter").toLowerCase();
      if (zm.origin === "all") {
        // Na visao unificada Tudo, prioriza itens acionaveis (ocultando concluidos/ignorados para manter foco)
        if (st === "done" || st === "ignored") return false;
      } else {
        if (zm.statusFilter === "inbox" && (st === "done" || st === "ignored")) return false;
        if (zm.statusFilter === "draft_created" && st !== "draft_created") return false;
        if (zm.statusFilter === "done" && st !== "done") return false;
        if (zm.statusFilter === "ignored" && st !== "ignored") return false;
      }

      if (qNorm) {
        const refs = m.detected_refs || {};
        const refText = [
          ...(refs.pags || []),
          ...(refs.contratos || []),
          ...(refs.processos || []),
          ...(refs.empenhos || []),
        ].join(" ");
        const attText = (m.attachments_meta || []).map((a) => a?.filename || "").join(" ");
        const hay = norm([
          m.from_name,
          m.from_email,
          m.subject,
          m.ai_summary,
          m.body_snippet,
          refText,
          attText,
        ].join(" "));
        if (!hay.includes(qNorm)) return false;
      }
      return true;
    });
  }

  // ---- FILA DE COMANDOS NO SUPABASE ----

  async function enqueueZimbraJob(action, params, opts = {}) {
    const mode = opts.mode || "read_only";
    if (!sb()) {
      toast("Sessão não inicializada.");
      return null;
    }
    try {
      const userRes = await sb().auth.getUser();
      const uid = userRes?.data?.user?.id;
      if (!uid) {
        toast("Faça login para enviar comandos ao Zimbra.");
        return null;
      }
      const { data, error } = await sb()
        .from("cockpit_jobs")
        .insert({
          created_by: uid,
          plugin: "zimbra",
          action,
          mode,
          params: params || {},
        })
        .select("*")
        .single();
      if (error) throw error;
      return data;
    } catch (err) {
      toast("Não foi possível enviar o comando ao agente.");
      console.error("[hub-zimbra] enqueueZimbraJob:", err);
      return null;
    }
  }

  function watchJob(jobId, meta) {
    if (!jobId || !sb()) return;
    zm.pendingJobs[jobId] = meta;
    let attempts = 0;
    const poll = async () => {
      if (!zm.pendingJobs[jobId]) return;
      attempts += 1;
      try {
        const { data, error } = await sb().from("cockpit_jobs").select("*").eq("id", jobId).single();
        if (!error && data) {
          const st = String(data.status || "").toLowerCase();
          if (st === "completed" || st === "failed" || st === "cancelled") {
            finishWatchedJob(data);
            return;
          }
        }
      } catch (_) {}
      if (attempts < 90 && zm.pendingJobs[jobId]) {
        zm.jobPollTimers[jobId] = setTimeout(poll, attempts < 10 ? 1200 : 2500);
      } else {
        delete zm.pendingJobs[jobId];
      }
    };
    zm.jobPollTimers[jobId] = setTimeout(poll, 1000);
  }

  function finishWatchedJob(job) {
    const meta = zm.pendingJobs[job.id];
    delete zm.pendingJobs[job.id];
    if (zm.jobPollTimers[job.id]) {
      clearTimeout(zm.jobPollTimers[job.id]);
      delete zm.jobPollTimers[job.id];
    }
    const ok = String(job.status || "").toLowerCase() === "completed";
    if (!meta) return;

    if (meta.type === "sync") {
      zm.syncBusy = false;
      zm.syncJobId = "";
      if (ok) {
        toast("Sincronização Zimbra concluída.");
        loadAll(true);
      } else {
        toast(sanitizeErrorForUi(job.error_message) || "Falha ao sincronizar Zimbra.");
        notifyHostRerender();
      }
      return;
    }

    if (meta.type === "draft") {
      if (meta.msgId) delete zm.busyIds[meta.msgId];
      if (ok) {
        toast(`Rascunho criado com sucesso (${meta.targetLabel || "Zimbra"}).`);
        loadAll(true);
      } else {
        toast(sanitizeErrorForUi(job.error_message) || "Não foi possível criar o rascunho.");
        notifyHostRerender();
      }
      return;
    }

    if (meta.type === "local_ai") {
      if (meta.msgId) delete zm.busyIds[meta.msgId];
      if (ok) {
        toast("E-mail reprocessado via IA Local.");
        loadAll(true);
      } else {
        toast("IA Local indisponível no Mac ativo. Nenhum dado sensível foi enviado à nuvem.");
        notifyHostRerender();
      }
    }
  }

  // ---- ACOES DO USUARIO ----

  function setOrigin(nextOrigin) {
    const valid = ["all", "sigadaer", "zimbra_inst", "zimbra_pessoal"];
    if (!valid.includes(nextOrigin)) return;
    if (nextOrigin === "zimbra_pessoal" && zm.hidePersonal) {
      toast('Desative "Ocultar pessoais" para visualizar a caixa Pessoal.');
      return;
    }
    zm.origin = nextOrigin;
    // Limpa selecao fora da visao atual
    if (nextOrigin === "sigadaer") {
      zm.selectedIds = {};
    }
    notifyHostRerender();
  }

  function setStatusFilter(st) {
    zm.statusFilter = st || "inbox";
    notifyHostRerender();
  }

  function toggleHidePersonal() {
    zm.hidePersonal = !zm.hidePersonal;
    saveHidePersonalPref(zm.hidePersonal);
    if (zm.hidePersonal) {
      if (zm.origin === "zimbra_pessoal") zm.origin = "all";
      // Remove da selecao em lote qualquer mensagem estritamente pessoal
      Object.keys(zm.selectedIds).forEach((id) => {
        const msg = zm.messages.find((m) => String(m.id) === id);
        if (msg && isPersonalOnly(msg)) delete zm.selectedIds[id];
      });
      toast("E-mails pessoais ocultados para compartilhamento de tela.");
    } else {
      toast("Exibindo e-mails pessoais e institucionais.");
    }
    notifyHostRerender();
  }

  function setQuery(val) {
    zm.q = String(val || "");
    notifyHostRerender();
  }

  function toggleReplyPreview(msgId) {
    const id = String(msgId || "");
    if (!id) return;
    zm.expandedReplies[id] = !zm.expandedReplies[id];
    notifyHostRerender();
  }

  function startEditDraft(msgId) {
    const id = String(msgId || "");
    const msg = zm.messages.find((m) => String(m.id) === id);
    if (!msg) return;
    zm.expandedReplies[id] = true;
    zm.editingDrafts[id] = String(msg.ai_suggested_reply || "");
    notifyHostRerender();
    requestAnimationFrame(() => {
      const ta = document.getElementById(`zm-edit-ta-${id}`);
      if (ta) {
        ta.focus();
        ta.selectionStart = ta.value.length;
      }
    });
  }

  function updateEditDraftText(msgId, text) {
    zm.editingDrafts[String(msgId)] = String(text || "");
  }

  function cancelEditDraft(msgId) {
    delete zm.editingDrafts[String(msgId)];
    notifyHostRerender();
  }

  async function saveInlineDraftText(msgId) {
    const id = String(msgId || "");
    const msg = zm.messages.find((m) => String(m.id) === id);
    if (!msg || zm.editingDrafts[id] === undefined) return false;
    const nextText = String(zm.editingDrafts[id] || "").trim();
    const prevText = msg.ai_suggested_reply;

    msg.ai_suggested_reply = nextText;
    delete zm.editingDrafts[id];
    zm.busyIds[id] = "save_text";
    notifyHostRerender();

    try {
      if (sb()) {
        const { error } = await sb()
          .from("zimbra_messages")
          .update({ ai_suggested_reply: nextText })
          .eq("id", id);
        if (error) throw error;
      }
      toast("Texto do rascunho atualizado.");
      return true;
    } catch (err) {
      msg.ai_suggested_reply = prevText;
      toast("Não foi possível salvar a edição do rascunho.");
      console.error("[hub-zimbra] saveInlineDraftText:", err);
      return false;
    } finally {
      delete zm.busyIds[id];
      notifyHostRerender();
    }
  }

  async function createDraft(msgId, opts = {}) {
    const id = String(msgId || "");
    const msg = zm.messages.find((m) => String(m.id) === id);
    if (!msg) return false;

    const editingText = zm.editingDrafts[id];
    const replyText = String(editingText !== undefined ? editingText : (msg.ai_suggested_reply || "")).trim();
    if (!replyText) {
      startEditDraft(id);
      toast("Escreva o texto da resposta antes de criar o rascunho.");
      return false;
    }

    const targetAccount = getTargetAccountForMsg(msg);
    const targetShort = `via ${formatTargetAccountShort(targetAccount)}`;

    // Salva texto editado se houve alteracao inline
    if (editingText !== undefined) {
      msg.ai_suggested_reply = replyText;
      delete zm.editingDrafts[id];
      if (sb()) {
        try {
          await sb().from("zimbra_messages").update({ ai_suggested_reply: replyText }).eq("id", id);
        } catch (_) {}
      }
    }

    zm.busyIds[id] = "draft";
    if (!opts.silent) notifyHostRerender();

    const job = await enqueueZimbraJob(
      "create_zimbra_draft",
      {
        message_uuid: id,
        reply_text: replyText,
        target_account: targetAccount,
      },
      { mode: "write" }
    );

    if (!job) {
      delete zm.busyIds[id];
      if (!opts.silent) notifyHostRerender();
      return false;
    }

    if (!opts.silent) {
      toast(`Rascunho enfileirado (${targetShort}).`);
    }
    watchJob(job.id, { type: "draft", msgId: id, targetLabel: targetShort });
    if (!opts.silent) notifyHostRerender();
    return true;
  }

  async function updateTriageStatus(msgId, nextStatus, opts = {}) {
    const id = String(msgId || "");
    const msg = zm.messages.find((m) => String(m.id) === id);
    if (!msg) return false;

    const prevStatus = msg.triage_status;
    msg.triage_status = nextStatus;
    delete zm.selectedIds[id];
    if (!opts.silent) notifyHostRerender();

    try {
      if (sb()) {
        const { error } = await sb()
          .from("zimbra_messages")
          .update({ triage_status: nextStatus })
          .eq("id", id);
        if (error) throw error;
      }
      if (!opts.silent) {
        const msgText = nextStatus === "done"
          ? "E-mail marcado como concluído."
          : (nextStatus === "ignored" ? "E-mail ignorado." : "Status atualizado.");
        toast(msgText);
      }
      return true;
    } catch (err) {
      msg.triage_status = prevStatus;
      if (!opts.silent) {
        toast("Não foi possível atualizar o status do e-mail.");
        notifyHostRerender();
      }
      console.error("[hub-zimbra] updateTriageStatus:", err);
      return false;
    }
  }

  async function toggleSensitiveLocalAi(msgId) {
    const id = String(msgId || "");
    const msg = zm.messages.find((m) => String(m.id) === id);
    if (!msg) return;

    const prevVal = Boolean(msg.is_sensitive);
    const nextVal = !prevVal;
    msg.is_sensitive = nextVal;
    zm.busyIds[id] = "local_ai";
    notifyHostRerender();

    try {
      if (sb()) {
        const { error } = await sb()
          .from("zimbra_messages")
          .update({ is_sensitive: nextVal })
          .eq("id", id);
        if (error) throw error;
      }

      if (nextVal) {
        const job = await enqueueZimbraJob(
          "reanalyze_zimbra_local",
          { message_uuid: id, ai_mode: "local" },
          { mode: "read_only" }
        );
        if (job) {
          toast("Marcado como sensível. Reprocessando via IA Local (Ollama)…");
          watchJob(job.id, { type: "local_ai", msgId: id });
          return;
        }
      } else {
        toast("Marcação de sensibilidade removida.");
      }
    } catch (err) {
      msg.is_sensitive = prevVal;
      toast("Não foi possível alterar o modo Sensível (IA Local).");
      console.error("[hub-zimbra] toggleSensitiveLocalAi:", err);
    }

    delete zm.busyIds[id];
    notifyHostRerender();
  }

  // ---- SELECAO EM LOTE ----

  function toggleSelect(msgId) {
    const id = String(msgId || "");
    if (!id) return;
    if (zm.selectedIds[id]) delete zm.selectedIds[id];
    else zm.selectedIds[id] = true;
    notifyHostRerender();
  }

  function clearSelection() {
    zm.selectedIds = {};
    notifyHostRerender();
  }

  function getSelectedMessages() {
    const visibleIds = new Set(getVisibleBaseMessages().map((m) => String(m.id)));
    return Object.keys(zm.selectedIds)
      .filter((id) => visibleIds.has(id))
      .map((id) => zm.messages.find((m) => String(m.id) === id))
      .filter(Boolean);
  }

  async function batchCreateDrafts() {
    const selected = getSelectedMessages();
    if (!selected.length || zm.batchBusy) return;
    const withReply = selected.filter((m) => {
      const txt = zm.editingDrafts[m.id] !== undefined ? zm.editingDrafts[m.id] : m.ai_suggested_reply;
      return String(txt || "").trim().length > 0;
    });
    if (!withReply.length) {
      toast("Os e-mails selecionados ainda não possuem texto de rascunho sugerido.");
      return;
    }
    zm.batchBusy = true;
    notifyHostRerender();
    let okCount = 0;
    for (const msg of withReply) {
      const ok = await createDraft(msg.id, { silent: true });
      if (ok) {
        okCount += 1;
        delete zm.selectedIds[msg.id];
      }
    }
    zm.batchBusy = false;
    const skipped = selected.length - withReply.length;
    if (okCount > 0) {
      const extra = skipped > 0 ? ` (${skipped} sem sugestão de texto)` : "";
      toast(`${okCount} rascunho(s) enfileirado(s) no Zimbra${extra}.`);
    } else {
      toast("Não foi possível enfileirar os rascunhos selecionados.");
    }
    notifyHostRerender();
  }

  async function batchMarkDone() {
    const selected = getSelectedMessages();
    if (!selected.length || zm.batchBusy) return;
    zm.batchBusy = true;
    notifyHostRerender();

    // Atualizacao otimista em lote
    const prevMap = new Map();
    const ids = selected.map((m) => {
      prevMap.set(m.id, m.triage_status);
      m.triage_status = "done";
      delete zm.selectedIds[m.id];
      return m.id;
    });
    notifyHostRerender();

    try {
      if (sb()) {
        const { error } = await sb()
          .from("zimbra_messages")
          .update({ triage_status: "done" })
          .in("id", ids);
        if (error) throw error;
      }
      toast(`${ids.length} e-mail(s) marcado(s) como concluído(s).`);
    } catch (err) {
      selected.forEach((m) => {
        if (prevMap.has(m.id)) m.triage_status = prevMap.get(m.id);
      });
      toast("Falha ao concluir e-mails em lote.");
      console.error("[hub-zimbra] batchMarkDone:", err);
    } finally {
      zm.batchBusy = false;
      notifyHostRerender();
    }
  }

  // ---- SINCRONIZACAO AGORA ----

  async function triggerSyncNow() {
    if (zm.syncBusy) return;
    zm.syncBusy = true;
    notifyHostRerender();

    const job = await enqueueZimbraJob("sync_zimbra_now", {}, { mode: "read_only" });
    if (!job) {
      zm.syncBusy = false;
      notifyHostRerender();
      return;
    }
    zm.syncJobId = job.id;
    toast("Sincronização Zimbra solicitada ao agente.");
    watchJob(job.id, { type: "sync" });
    notifyHostRerender();
  }

  // ---- NAVEGACAO PARA CONTRATO E PAG PDF NATIVO ----

  function openRef(kind, value) {
    const val = String(value || "").trim();
    if (!val) return;
    const ctt = kind === "contrato" ? findContratoByRef(val, "") : findContratoByRef("", val);
    if (ctt && window.SCONT_SILOMS_HUB && typeof window.SCONT_SILOMS_HUB.openContrato === "function") {
      if (typeof window.switchTab === "function") window.switchTab("siloms_hub");
      setTimeout(() => window.SCONT_SILOMS_HUB.openContrato(ctt.numero_contrato), 60);
      return;
    }
    if (kind === "contrato" && window.SCONT_SILOMS_HUB && typeof window.SCONT_SILOMS_HUB.openContrato === "function") {
      if (typeof window.switchTab === "function") window.switchTab("siloms_hub");
      setTimeout(() => window.SCONT_SILOMS_HUB.openContrato(val), 60);
      return;
    }
    if (typeof window.switchTab === "function") {
      window.switchTab("siloms_hub");
      toast(`Abrindo Contratos para consultar ${kind === "pag" ? "PAG" : "referência"} ${val}.`);
    }
  }

  function openAttachmentInPagPdf(msgId, attIdx) {
    const id = String(msgId || "");
    const msg = zm.messages.find((m) => String(m.id) === id);
    if (!msg) return;
    const pdfs = extractPdfAttachments(msg);
    const att = pdfs[Number(attIdx)] || pdfs[0];
    if (!att) return;

    const extracted = extractTextForAttachment(msg, att.filename);
    if (!extracted && !att.url) {
      toast("Texto deste anexo PDF ainda não está disponível.");
      return;
    }

    const firstPag = (msg.detected_refs?.pags || [])[0] || "";
    if (typeof window.switchTab === "function") {
      window.switchTab("pdf");
    }

    const deliver = () => {
      if (window.SCONT_PAG_PDF && typeof window.SCONT_PAG_PDF.openExternalText === "function") {
        window.SCONT_PAG_PDF.openExternalText({
          title: msg.subject || att.filename,
          filename: att.filename,
          content: extracted || `Anexo PDF: ${att.filename}`,
          pagHint: firstPag,
          sourceLabel: `Zimbra · ${formatSenderDisplay(msg)}`,
        });
      } else if (window.SCONT_PAG_PDF && firstPag) {
        window.SCONT_PAG_PDF.setPagHint(firstPag);
      }
    };

    if (window.SCONT_PAG_PDF) {
      deliver();
    } else {
      setTimeout(deliver, 260);
    }
  }

  // ---- RENDERIZACAO: BARRA DE ORIGEM + PRIVACIDADE ----

  function renderOriginFilterBarHTML(sigadaerCount = 0) {
    const counts = getCounts();
    const allCount = Number(sigadaerCount || 0) + counts.totalZimbra;

    const pills = [
      { key: "all", label: "Tudo", count: allCount },
      { key: "sigadaer", label: "SIGADAER", count: Number(sigadaerCount || 0) },
      { key: "zimbra_inst", label: "Zimbra Institucional", count: counts.inst },
    ];
    if (!zm.hidePersonal) {
      pills.push({ key: "zimbra_pessoal", label: "Zimbra Pessoal", count: counts.pers });
    }

    return `
      <div class="zm-origin-bar" role="region" aria-label="Filtro de origem e privacidade">
        <div class="zm-origin-pills" role="tablist" aria-label="Origem dos expedientes">
          ${pills.map((p) => {
            const active = zm.origin === p.key;
            return `
              <button type="button" role="tab" aria-selected="${active ? "true" : "false"}" class="zm-origin-pill ${active ? "active" : ""}" onclick="window.SCONT_ZIMBRA_HUB.setOrigin('${p.key}')">
                <span>${esc(p.label)}</span>
                <span class="zm-origin-count tabular">${p.count}</span>
              </button>`;
          }).join("")}
        </div>
        <button
          type="button"
          class="zm-privacy-toggle ${zm.hidePersonal ? "is-on" : ""}"
          aria-pressed="${zm.hidePersonal ? "true" : "false"}"
          title="Ocultar e-mails exclusivamente pessoais ao compartilhar a tela"
          onclick="window.SCONT_ZIMBRA_HUB.toggleHidePersonal()"
        >
          <span class="zm-privacy-ico" aria-hidden="true">
            ${zm.hidePersonal
              ? `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94"/><path d="M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19"/><line x1="1" y1="1" x2="23" y2="23"/></svg>`
              : `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg>`}
          </span>
          <span>Ocultar pessoais</span>
          <span class="zm-switch-track" aria-hidden="true"><span class="zm-switch-thumb"></span></span>
        </button>
      </div>
    `;
  }

  // ---- RENDERIZACAO: STATUS DE SINCRONIZACAO DO AGENTE ----

  function renderSyncStatusStripHTML() {
    const states = getVisibleSyncStates();
    const instRow = states.find((s) => s.mailbox === "institucional");
    const persRow = states.find((s) => s.mailbox === "pessoal");
    const alertInfo = getSyncAlertInfo();

    const dotCls = !zm.agentChecked
      ? "neutral"
      : (!zm.agentOnline ? "err" : (alertInfo?.tone === "err" ? "err" : (alertInfo ? "warn" : "ok")));

    return `
      <div class="zm-sync-strip" aria-label="Status de sincronização Zimbra">
        <div class="zm-sync-info">
          <span class="zm-sync-dot ${dotCls}" aria-hidden="true"></span>
          <span class="zm-sync-label">Zimbra</span>
          <span class="zm-sync-item">
            <strong>Institucional:</strong>
            <span class="tabular">${esc(formatSyncTimestamp(instRow?.last_sync_at))}</span>
          </span>
          ${!zm.hidePersonal ? `
            <span class="zm-sync-sep" aria-hidden="true">·</span>
            <span class="zm-sync-item">
              <strong>Pessoal:</strong>
              <span class="tabular">${esc(formatSyncTimestamp(persRow?.last_sync_at))}</span>
            </span>` : ""}
        </div>
        <button
          type="button"
          class="zm-sync-btn ${zm.syncBusy ? "is-busy" : ""}"
          ${zm.syncBusy ? "disabled" : ""}
          onclick="window.SCONT_ZIMBRA_HUB.triggerSyncNow()"
        >
          <svg class="zm-sync-ico ${zm.syncBusy ? "is-spin" : ""}" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="23 4 23 10 17 10"/><polyline points="1 20 1 14 7 14"/><path d="M3.51 9a9 9 0 0 1 14.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0 0 20.49 15"/></svg>
          <span>${zm.syncBusy ? "Sincronizando…" : "Sincronizar agora"}</span>
        </button>
      </div>
      ${alertInfo ? `
        <div class="zm-sync-alert tone-${alertInfo.tone}" role="alert">
          <strong>${esc(alertInfo.title)}:</strong> ${esc(alertInfo.detail)}
        </div>` : ""}
    `;
  }

  // ---- RENDERIZACAO: CARD DE E-MAIL ZIMBRA ----

  function renderRefsChipsHTML(msg) {
    const refs = msg?.detected_refs;
    if (!refs || typeof refs !== "object") return "";
    const chips = [];

    (refs.contratos || []).slice(0, 4).forEach((ct) => {
      chips.push(`
        <button type="button" class="zm-ref-chip is-contract" onclick="window.SCONT_ZIMBRA_HUB.openRef('contrato','${esc(ct)}')">
          <span>Contrato ${esc(ct)}</span>
          <span aria-hidden="true">›</span>
        </button>`);
    });

    (refs.pags || []).slice(0, 3).forEach((pag) => {
      const matched = findContratoByRef("", pag);
      const label = matched ? `PAG ${pag} · ${matched.numero_contrato}` : `PAG ${pag}`;
      chips.push(`
        <button type="button" class="zm-ref-chip is-pag" onclick="window.SCONT_ZIMBRA_HUB.openRef('pag','${esc(pag)}')">
          <span>${esc(label)}</span>
          <span aria-hidden="true">›</span>
        </button>`);
    });

    (refs.empenhos || []).slice(0, 2).forEach((ne) => {
      chips.push(`<span class="zm-ref-chip is-meta">NE ${esc(ne)}</span>`);
    });

    if (!chips.length) return "";
    return `<div class="zm-chips-row">${chips.join("")}</div>`;
  }

  function renderAttachmentsRowHTML(msg) {
    const pdfs = extractPdfAttachments(msg);
    if (!pdfs.length) return "";
    return `
      <div class="zm-att-row" aria-label="Anexos PDF">
        ${pdfs.map((att) => {
          if (att.canOpen) {
            return `
              <button type="button" class="zm-pdf-chip is-clickable" title="Abrir no visualizador PAG · PDF" onclick="window.SCONT_ZIMBRA_HUB.openAttachmentInPagPdf('${esc(msg.id)}', ${att.index})">
                <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/></svg>
                <span class="zm-pdf-name">${esc(att.filename)}</span>
                ${att.sizeLabel ? `<span class="zm-pdf-size tabular">${esc(att.sizeLabel)}</span>` : ""}
                <span class="zm-pdf-open">PAG · PDF ›</span>
              </button>`;
          }
          return `
            <span class="zm-pdf-chip is-passive" title="Anexo PDF sem texto extraído">
              <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/></svg>
              <span class="zm-pdf-name">${esc(att.filename)}</span>
              ${att.sizeLabel ? `<span class="zm-pdf-size tabular">${esc(att.sizeLabel)}</span>` : ""}
            </span>`;
        }).join("")}
      </div>
    `;
  }

  function renderCardHTML(msg) {
    const id = String(msg.id);
    const badge = getAccountBadge(msg);
    const targetShort = formatTargetAccountShort(getTargetAccountForMsg(msg));
    const prio = msg.ai_priority ? (PRIORITY_META[msg.ai_priority] || PRIORITY_META.P3) : null;
    const statusLabel = formatStatusLabel(msg.triage_status);
    const stKey = String(msg.triage_status || "pending_filter").toLowerCase();
    const relTime = formatRelativeTime(msg.received_at);
    const summaryText = String(msg.ai_summary || msg.body_snippet || "").trim();
    const suggestedReply = String(msg.ai_suggested_reply || "").trim();
    const isExpanded = Boolean(zm.expandedReplies[id]);
    const isEditing = zm.editingDrafts[id] !== undefined;
    const isSelected = Boolean(zm.selectedIds[id]);
    const busyState = zm.busyIds[id] || "";
    const isSensitive = Boolean(msg.is_sensitive);
    const usedLocal = msg.ai_provider_used === "local";

    const previewShort = suggestedReply.length > 150
      ? `${suggestedReply.slice(0, 148).trim()}…`
      : suggestedReply;

    return `
      <article class="zm-card ${isSelected ? "is-selected" : ""} ${stKey === "done" ? "is-done" : ""} ${stKey === "ignored" ? "is-ignored" : ""}" data-zm-id="${esc(id)}">
        <div class="zm-card-head">
          <label class="zm-check-wrap" title="Selecionar para ação em lote">
            <input
              type="checkbox"
              class="zm-check"
              aria-label="Selecionar e-mail ${esc(msg.subject || "sem assunto")}"
              ${isSelected ? "checked" : ""}
              onchange="window.SCONT_ZIMBRA_HUB.toggleSelect('${esc(id)}')"
            />
            <span class="zm-check-box" aria-hidden="true"></span>
          </label>

          <div class="zm-card-head-main">
            <div class="zm-card-top-row">
              <span class="zm-sender">${esc(formatSenderDisplay(msg))}</span>
              <div class="zm-top-meta">
                <span class="zm-acct-badge ${badge.cls}" title="${esc(badge.title)}">${esc(badge.label)}</span>
                ${relTime ? `<span class="zm-time tabular">${esc(relTime)}</span>` : ""}
              </div>
            </div>
            <div class="zm-subject">${esc(msg.subject || "Sem assunto")}</div>
          </div>
        </div>

        <div class="zm-card-body">
          <div class="zm-meta-pills">
            ${prio ? `<span class="sg-prio-pill ${prio.cls}">${esc(prio.short)} · ${esc(prio.label)}</span>` : ""}
            <span class="zm-status-pill is-${esc(stKey)}">${esc(statusLabel)}</span>
            ${(isSensitive || usedLocal) ? `<span class="zm-local-pill">IA Local</span>` : ""}
          </div>

          ${summaryText ? `<p class="zm-summary">${esc(summaryText)}</p>` : ""}

          ${renderRefsChipsHTML(msg)}
          ${renderAttachmentsRowHTML(msg)}

          ${(suggestedReply || isEditing) ? `
            <div class="zm-reply-box ${isExpanded || isEditing ? "is-open" : ""}">
              <button
                type="button"
                class="zm-reply-toggle"
                aria-expanded="${isExpanded || isEditing ? "true" : "false"}"
                onclick="window.SCONT_ZIMBRA_HUB.toggleReplyPreview('${esc(id)}')"
              >
                <span class="zm-reply-toggle-left">
                  <span class="zm-reply-label">Resposta sugerida</span>
                  <span class="zm-reply-acct">via ${esc(targetShort)}</span>
                </span>
                <svg class="mo-chev zm-reply-chev" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="6 9 12 15 18 9"/></svg>
              </button>

              ${(!isExpanded && !isEditing && previewShort) ? `
                <div class="zm-reply-preview-line" onclick="window.SCONT_ZIMBRA_HUB.toggleReplyPreview('${esc(id)}')">${esc(previewShort)}</div>` : ""}

              <div class="zm-reply-collapse ${isExpanded || isEditing ? "is-open" : ""}">
                <div class="zm-reply-collapse-inner">
                  ${isEditing ? `
                    <div class="zm-inline-editor">
                      <textarea
                        id="zm-edit-ta-${esc(id)}"
                        class="zm-inline-ta"
                        rows="5"
                        placeholder="Escreva o texto do rascunho…"
                        oninput="window.SCONT_ZIMBRA_HUB.updateEditDraftText('${esc(id)}', this.value)"
                      >${esc(zm.editingDrafts[id])}</textarea>
                      <div class="zm-inline-editor-actions">
                        <button type="button" class="sg-primary-btn sm" ${busyState ? "disabled" : ""} onclick="window.SCONT_ZIMBRA_HUB.createDraft('${esc(id)}')">
                          ${busyState === "draft" ? "Enfileirando…" : `Criar Rascunho · via ${esc(targetShort)}`}
                        </button>
                        <button type="button" class="sg-secondary-btn sm" ${busyState ? "disabled" : ""} onclick="window.SCONT_ZIMBRA_HUB.saveInlineDraftText('${esc(id)}')">
                          Salvar edição
                        </button>
                        <button type="button" class="sg-ghost-link" onclick="window.SCONT_ZIMBRA_HUB.cancelEditDraft('${esc(id)}')">
                          Cancelar
                        </button>
                      </div>
                    </div>` : `
                    <div class="zm-reply-full">${esc(suggestedReply)}</div>`}
                </div>
              </div>
            </div>` : ""}

          <div class="zm-card-actions">
            <div class="zm-actions-left">
              <button
                type="button"
                class="sg-primary-btn sm zm-draft-btn"
                ${busyState === "draft" ? "disabled" : ""}
                onclick="window.SCONT_ZIMBRA_HUB.createDraft('${esc(id)}')"
              >
                ${busyState === "draft" ? "Enfileirando…" : `Criar Rascunho (${esc(targetShort)})`}
              </button>
              <button
                type="button"
                class="sg-secondary-btn sm"
                ${busyState ? "disabled" : ""}
                onclick="window.SCONT_ZIMBRA_HUB.startEditDraft('${esc(id)}')"
              >
                ${suggestedReply ? "Editar rascunho" : "Redigir"}
              </button>
            </div>

            <div class="zm-actions-right">
              <button
                type="button"
                class="zm-sens-btn ${isSensitive ? "is-on" : ""}"
                aria-pressed="${isSensitive ? "true" : "false"}"
                ${busyState === "local_ai" ? "disabled" : ""}
                title="Processar exclusivamente via IA Local (Ollama)"
                onclick="window.SCONT_ZIMBRA_HUB.toggleSensitiveLocalAi('${esc(id)}')"
              >
                <span class="zm-sens-dot" aria-hidden="true"></span>
                <span>${busyState === "local_ai" ? "Reprocessando…" : "Sensível (IA Local)"}</span>
              </button>
              ${stKey !== "done" ? `
                <button type="button" class="zm-icon-action is-done" title="Marcar como concluído" onclick="window.SCONT_ZIMBRA_HUB.updateTriageStatus('${esc(id)}','done')">
                  Concluir
                </button>` : ""}
              ${stKey !== "ignored" ? `
                <button type="button" class="zm-icon-action is-ignore" title="Ignorar e-mail" onclick="window.SCONT_ZIMBRA_HUB.updateTriageStatus('${esc(id)}','ignored')">
                  Ignorar
                </button>` : ""}
            </div>
          </div>
        </div>
      </article>
    `;
  }

  // ---- RENDERIZACAO: SECAO ZIMBRA (MODO DEDICADO OU UNIFICADO) ----

  function renderZimbraSectionHTML(opts = {}) {
    const isUnified = Boolean(opts.unified);
    const items = getFilteredMessages(opts.query);

    const statusBar = !isUnified ? `
      <div class="zm-toolbar">
        <div class="zm-status-pills" role="tablist" aria-label="Status de triagem Zimbra">
          ${STATUS_FILTERS.map((sf) => {
            const active = zm.statusFilter === sf.key;
            return `
              <button type="button" role="tab" aria-selected="${active ? "true" : "false"}" class="zm-status-tab ${active ? "active" : ""}" onclick="window.SCONT_ZIMBRA_HUB.setStatusFilter('${sf.key}')">
                ${esc(sf.label)}
              </button>`;
          }).join("")}
        </div>
        <div class="zm-search-mini">
          <svg class="sg-search-ico" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>
          <input
            id="zm-search-input"
            type="search"
            class="sg-search-input"
            placeholder="Buscar remetente, assunto, PAG ou contrato…"
            value="${esc(zm.q)}"
            oninput="window.SCONT_ZIMBRA_HUB.setQuery(this.value)"
          />
        </div>
      </div>` : "";

    let listHtml = "";
    if (!zm.loaded && zm.loading) {
      listHtml = `<div class="zm-empty">Carregando e-mails do Zimbra…</div>`;
    } else if (!items.length) {
      const emptyTitle = zm.origin === "zimbra_pessoal"
        ? "Nenhum e-mail pessoal pendente"
        : (zm.origin === "zimbra_inst"
          ? "Nenhum e-mail institucional pendente"
          : "Nenhum e-mail Zimbra na fila de triagem");
      const emptySub = (opts.query || zm.q)
        ? "Nenhum e-mail corresponde à busca atual."
        : (zm.hidePersonal
          ? "E-mails exclusivamente pessoais estão ocultos pelo modo privacidade."
          : "Tudo em dia por aqui. Use Sincronizar agora para buscar novas mensagens.");
      listHtml = `
        <div class="zm-empty">
          <div class="zm-empty-title">${esc(emptyTitle)}</div>
          <div class="zm-empty-sub">${esc(emptySub)}</div>
        </div>`;
    } else {
      listHtml = `<div class="zm-cards-list">${items.map(renderCardHTML).join("")}</div>`;
    }

    return `
      <section class="zm-section ${isUnified ? "is-unified" : ""}" aria-label="Triagem de e-mails Zimbra">
        ${isUnified ? `
          <div class="zm-section-head">
            <div class="zm-section-title-wrap">
              <h3 class="zm-section-title">E-mails Zimbra</h3>
              <span class="zm-section-count tabular">${items.length}</span>
            </div>
            <span class="zm-section-sub">Ações rápidas inline · rascunhos seguros sem envio automático</span>
          </div>` : ""}
        ${statusBar}
        ${listHtml}
      </section>
    `;
  }

  // ---- BARRA FLUTUANTE DE ACOES EM LOTE (PORTAL EM BODY) ----

  function ensureBatchPortal() {
    let el = document.getElementById("zm-batch-portal");
    if (!el && document.body) {
      el = document.createElement("div");
      el.id = "zm-batch-portal";
      document.body.appendChild(el);
    }
    return el;
  }

  function syncBatchBarPortal() {
    const portal = ensureBatchPortal();
    if (!portal) return;

    const selected = isCurrentTab() && zm.origin !== "sigadaer" ? getSelectedMessages() : [];
    if (!selected.length) {
      portal.innerHTML = "";
      return;
    }

    const count = selected.length;
    portal.innerHTML = `
      <div class="zm-batch-bar" role="region" aria-label="Ações em lote Zimbra">
        <div class="zm-batch-count">
          <span class="zm-batch-badge tabular">${count}</span>
          <span>${count === 1 ? "selecionado" : "selecionados"}</span>
        </div>
        <div class="zm-batch-actions">
          <button type="button" class="sg-primary-btn sm" ${zm.batchBusy ? "disabled" : ""} onclick="window.SCONT_ZIMBRA_HUB.batchCreateDrafts()">
            ${zm.batchBusy ? "Processando…" : "Criar rascunhos selecionados"}
          </button>
          <button type="button" class="sg-secondary-btn sm" ${zm.batchBusy ? "disabled" : ""} onclick="window.SCONT_ZIMBRA_HUB.batchMarkDone()">
            Marcar como concluídos
          </button>
          <button type="button" class="zm-batch-clear" aria-label="Limpar seleção" onclick="window.SCONT_ZIMBRA_HUB.clearSelection()">×</button>
        </div>
      </div>
    `;
  }

  // ---- INICIALIZACAO E API PUBLICA ----

  function init() {
    subscribeRealtime();
    return loadAll(false);
  }

  function teardown() {
    if (zm.channel && sb()) {
      try { sb().removeChannel(zm.channel); } catch (_) {}
      zm.channel = null;
    }
    if (zm.reloadTimer) {
      clearTimeout(zm.reloadTimer);
      zm.reloadTimer = null;
    }
    Object.values(zm.jobPollTimers).forEach((t) => clearTimeout(t));
    zm.jobPollTimers = {};
    zm.pendingJobs = {};
    zm.selectedIds = {};
    const portal = document.getElementById("zm-batch-portal");
    if (portal) portal.innerHTML = "";
  }

  window.SCONT_ZIMBRA_HUB = {
    init,
    teardown,
    loadAll,
    getOrigin: () => zm.origin,
    isHidePersonal: () => zm.hidePersonal,
    getCounts,
    getFilteredMessages,
    setOrigin,
    setStatusFilter,
    toggleHidePersonal,
    setQuery,
    toggleReplyPreview,
    startEditDraft,
    updateEditDraftText,
    cancelEditDraft,
    saveInlineDraftText,
    createDraft,
    updateTriageStatus,
    toggleSensitiveLocalAi,
    toggleSelect,
    clearSelection,
    batchCreateDrafts,
    batchMarkDone,
    triggerSyncNow,
    openRef,
    openAttachmentInPagPdf,
    renderOriginFilterBarHTML,
    renderSyncStatusStripHTML,
    renderZimbraSectionHTML,
    syncBatchBarPortal,
    // Helpers de inspecao para testes automatizados
    _getState: () => zm,
    _setTestState(patch) {
      Object.assign(zm, patch || {});
      zm.loaded = true;
    },
  };
})();
