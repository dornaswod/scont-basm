/* ============================================================================
 * SCONT HUB — MÓDULO RACS (REUNIÃO DE ACOMPANHAMENTO DE CONTRATOS)
 * Subseção de Contratos · BASM
 * - Painel Executivo da Semana + Histórico de Snapshots com comparativo
 * - Assistente de Preparação (Base do Hub vs SILOMS ao vivo) + reasoningMount
 * - Mesa de Conferência, Providências editáveis, Exceções e Geração do PPTX
 * - Atalho Executivo na Visão Geral (desktop + mobile)
 * Vanilla JS puro · Estilo Apple/iOS · SVG icons.js · 60 fps ScontMotion
 * ========================================================================== */
(function () {
  "use strict";
  if (window.SCONT_RACS_HUB) return;

  const BUCKET = "racs-files";
  const SIGNED_SECONDS = 300;
  const MAX_PROVIDENCIA_LEN = 2000;
  const MAX_PROVIDENCIAS_JSON_BYTES = 240000;

  const CAT_LABELS = {
    vencidos: "Vencidos",
    alertas_90d: "Alertas 90d",
    sem_fiscal: "Sem Fiscal",
    baixa_autonomia: "Baixa Autonomia",
    reajuste_30d: "Reajuste 30d",
    restos_a_pagar: "Restos a Pagar",
  };

  const CAT_ALIASES = {
    vencidos: ["vencidos"],
    alertas_90d: ["alertas_90d", "vencimento em ate 90 dias", "vencimento em até 90 dias", "90d"],
    sem_fiscal: ["sem_fiscal", "sem fiscal designado", "sem fiscal"],
    baixa_autonomia: ["baixa_autonomia", "baixa autonomia financeira", "baixa autonomia"],
    reajuste_30d: ["reajuste_30d", "reajustamento iminente", "reajuste"],
    restos_a_pagar: ["restos_a_pagar", "restos a pagar prioritarios", "restos a pagar prioritários", "rp"],
  };

  const EXCECAO_TIPOS = [
    { id: "sub_judice", label: "Sub judice" },
    { id: "aguardando_portaria", label: "Aguardando portaria" },
    { id: "decisao_gestao", label: "Decisão de gestão" },
    { id: "outro", label: "Outro" },
  ];

  const rc = {
    loaded: false,
    loading: false,
    snapshots: [],
    excecoes: [],
    activePrepJob: null,      // cockpit_jobs awaiting_approval (não expirado)
    runningPrepJob: null,     // cockpit_jobs racs_prepare pending/claimed/running
    activeGenJob: null,       // cockpit_jobs racs_generate em andamento ou recém-concluído
    lastCompletedGen: null,   // resultado final do racs_generate concluído nesta sessão ou recente
    lastFailedJob: null,      // último job RACS com falha se mais recente que a última geração
    lastRefreshAt: "",        // ISO timestamp da última tentativa de atualização
    lastRefreshOk: null,      // true | false | null
    genLogs: [],
    prepLogs: [],
    historyExpanded: false,
    wizardExpanded: false,
    confirmDiscardPrep: false,
    wizard: {
      origem: "hub",
      consultar_rp: false,
      consultar_fiscais: false,
      atualizar_providencias: false,
    },
    pendFilter: "all",
    pendQuery: "",
    provDrafts: {},           // { [contrato]: string }
    encerrarIds: new Set(),   // Set<uuid>
    showNewExcecao: false,
    newExcecao: { contrato: "", fornecedor: "", tipo: "sub_judice", texto_padrao: "" },
    excecaoBusy: false,
    excecaoError: "",
    startingPrep: false,
    submittingGen: false,
    downloadingKey: "",
    error: "",
    channel: null,
    timerId: null,
    reloadTimer: null,
    prepReasoningCtrl: null,
    prepReasoningJobId: "",
    genReasoningCtrl: null,
    genReasoningJobId: "",
    lastSeenLogIds: new Set(),
    visibilityBound: false,
  };

  function host() { return window.SCONT_COCKPIT_HOST || {}; }
  function sb() { return host().sb || null; }
  function esc(v) {
    if (typeof host().esc === "function") return host().esc(v);
    return String(v == null ? "" : v)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }
  function toast(msg, kind) {
    if (typeof host().showToast === "function") host().showToast(msg, kind);
  }
  function ic(name, size = 16, cls = "") {
    if (window.SCONT_ICONS && typeof window.SCONT_ICONS.icon === "function") {
      return window.SCONT_ICONS.icon(name, { size, className: cls });
    }
    return "";
  }
  function isRacsTab() { return host().ui && host().ui.tab === "racs_hub"; }
  function getUserId() {
    const h = host();
    const prof = typeof h.getActiveProfile === "function" ? h.getActiveProfile() : null;
    return prof?.id || h.state?.session?.user?.id || h.state?.user?.id || window.SCONT_COCKPIT?.userId || null;
  }

  async function resolveUserId() {
    const cached = getUserId();
    if (cached) return cached;
    if (!sb() || !sb().auth) return null;
    try {
      const { data } = await sb().auth.getUser();
      return data?.user?.id || null;
    } catch (_) {
      return null;
    }
  }

  // ---- Formatação & Normalização ----

  function fmtMoney(val, compact = false) {
    if (val === null || val === undefined || val === "" || Number.isNaN(Number(val))) return "—";
    const num = Number(val);
    if (compact) {
      const abs = Math.abs(num);
      if (abs >= 1e6) return `R$ ${(num / 1e6).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} mi`;
      if (abs >= 1e3) return `R$ ${(num / 1e3).toLocaleString("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 })} mil`;
    }
    return num.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
  }

  function fmtPct(val) {
    if (val === null || val === undefined || val === "" || Number.isNaN(Number(val))) return "—";
    return `${Number(val).toLocaleString("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 })}%`;
  }

  function fmtSemanaBR(raw, shortYear = false) {
    if (!raw) return "—";
    const s = String(raw).trim();
    const iso = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (iso) return shortYear ? `${iso[3]}/${iso[2]}` : `${iso[3]}/${iso[2]}/${iso[1]}`;
    const br = s.match(/^(\d{2})\/(\d{2})\/(\d{4})/);
    if (br) return shortYear ? `${br[1]}/${br[2]}` : `${br[1]}/${br[2]}/${br[3]}`;
    return s;
  }

  function fmtDateTimeShort(iso) {
    if (!iso) return "";
    if (typeof host().fmtDateTimeBR === "function") return host().fmtDateTimeBR(iso);
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return String(iso);
    return d.toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });
  }

  function normText(s) {
    return String(s || "")
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase()
      .trim();
  }

  function mapCategoriaKey(raw) {
    const n = normText(raw);
    for (const [key, list] of Object.entries(CAT_ALIASES)) {
      if (list.some((alias) => normText(alias) === n || n.includes(normText(alias)))) return key;
    }
    return n || "outros";
  }

  function getRemainingMs(job) {
    if (!job) return 0;
    const exp = job.expires_at ? new Date(job.expires_at).getTime() : (new Date(job.created_at).getTime() + 30 * 60 * 1000);
    if (Number.isNaN(exp)) return 0;
    return exp - Date.now();
  }

  function fmtCountdown(ms) {
    if (ms <= 0) return "Expirada";
    const totalSec = Math.ceil(ms / 1000);
    const min = Math.floor(totalSec / 60);
    const sec = totalSec % 60;
    return `${String(min).padStart(2, "0")}:${String(sec).padStart(2, "0")}`;
  }

  function formatDelta(cur, prev, suffix = "", invertGood = false, isPct = false) {
    if (cur === null || cur === undefined || prev === null || prev === undefined) return null;
    const diff = Number(cur) - Number(prev);
    if (!Number.isFinite(diff) || Math.abs(diff) < 0.05) return null;
    const positive = diff > 0;
    const good = invertGood ? !positive : positive;
    const valStr = isPct
      ? `${Math.abs(diff).toLocaleString("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 })} p.p.`
      : `${Math.abs(diff).toLocaleString("pt-BR", { maximumFractionDigits: 1 })}`;
    return {
      text: `${positive ? "+" : "−"}${valStr}${suffix ? ` ${suffix}` : ""}`,
      tone: good ? "good" : "bad",
    };
  }

  function isJobActiveStatus(status) {
    return status === "pending" || status === "claimed" || status === "running";
  }

  function safeHref(url) {
    if (!url || typeof url !== "string") return "";
    try {
      const u = new URL(url, window.location.origin);
      if (u.protocol === "https:" || u.protocol === "http:") return u.href;
    } catch (_) {}
    return "";
  }

  function triggerDownload(url, filename) {
    const clean = safeHref(url);
    if (!clean) return false;
    const a = document.createElement("a");
    a.href = clean;
    a.target = "_blank";
    a.rel = "noopener noreferrer";
    if (filename) a.download = String(filename);
    document.body.appendChild(a);
    a.click();
    setTimeout(() => a.remove(), 120);
    return true;
  }

  // ---- Barra Lateral Desktop ----

  function ensureTabMounted() {
    const inner = document.querySelector(".tab-bar-inner");
    if (!inner) return;
    inner.classList.add("has-racs-hub");
    let btn = inner.querySelector('.tab-btn[data-tab="racs_hub"]');
    if (!btn) {
      btn = document.createElement("button");
      btn.type = "button";
      btn.className = "tab-btn racs-tab-btn";
      btn.dataset.tab = "racs_hub";
      btn.setAttribute("onclick", "switchTab('racs_hub')");
      btn.innerHTML = `
        ${ic("tab-racs", 21)}
        <span class="dock-label">RACS</span>`;
      const silomsBtn = inner.querySelector('.tab-btn[data-tab="siloms_hub"]');
      const cockpitBtn = inner.querySelector('.tab-btn[data-tab="cockpit"]');
      if (silomsBtn && silomsBtn.nextSibling) inner.insertBefore(btn, silomsBtn.nextSibling);
      else if (cockpitBtn) inner.insertBefore(btn, cockpitBtn);
      else inner.appendChild(btn);
    }
    if (host().ui) btn.classList.toggle("active", host().ui.tab === "racs_hub");
    updateTabBadge();
  }

  function updateTabBadge() {
    const btn = document.querySelector('.tab-btn[data-tab="racs_hub"]');
    if (!btn) return;
    const hasPrep = Boolean(rc.activePrepJob && getRemainingMs(rc.activePrepJob) > 0);
    const hasRun = Boolean(
      (rc.runningPrepJob && isJobActiveStatus(rc.runningPrepJob.status)) ||
      (rc.activeGenJob && isJobActiveStatus(rc.activeGenJob.status))
    );
    let badge = btn.querySelector(".racs-tab-badge");
    if (hasPrep || hasRun) {
      if (!badge) {
        badge = document.createElement("span");
        badge.className = "racs-tab-badge";
        btn.appendChild(badge);
      }
      badge.classList.toggle("is-running", hasRun && !hasPrep);
      badge.textContent = hasRun ? "…" : "1";
      badge.title = hasRun ? "Geração RACS em andamento" : "Prévia RACS aguardando confirmação";
    } else if (badge) {
      badge.remove();
    }
  }

  // ---- Downloads Privados (re-assinatura sob demanda) ----

  async function downloadSnapshotPptx(snapshotId, ev, opts = {}) {
    if (ev && typeof ev.stopPropagation === "function") ev.stopPropagation();
    let snap = rc.snapshots.find((s) => s.id === snapshotId) || null;
    if (!snap && snapshotId) {
      await loadSnapshots();
      snap = rc.snapshots.find((s) => s.id === snapshotId) || null;
    }
    if (!snap && !opts.fallbackPath && !opts.directUrl) {
      snap = rc.snapshots[0] || null;
    }
    const targetPath = snap?.pptx_path || opts.fallbackPath || "";
    if (!targetPath && !opts.directUrl) {
      toast("Arquivo PPTX indisponível para este snapshot.", "error");
      return;
    }
    const dlKey = `snap:${snap?.id || snapshotId || "latest"}`;
    if (rc.downloadingKey === dlKey) return;
    rc.downloadingKey = dlKey;
    rerenderIfActive();
    try {
      const fname = String(opts.filename || targetPath.split("/").pop() || `RACS_BASM_${snap?.semana_ref || "atual"}.pptx`);
      if (targetPath) {
        const { data, error } = await sb().storage.from(BUCKET).createSignedUrl(targetPath, SIGNED_SECONDS, { download: fname });
        if (!error) {
          const url = data?.signedUrl || data?.signedURL;
          if (url && triggerDownload(url, fname)) {
            toast(`Download iniciado: ${fname}`, "success");
            return;
          }
        }
        if (error && !opts.directUrl) throw error;
      }
      if (opts.directUrl && triggerDownload(opts.directUrl, fname)) {
        toast(`Download iniciado: ${fname}`, "success");
        return;
      }
      throw new Error("URL assinada vazia.");
    } catch (err) {
      console.error("[racs] pptx download", err);
      toast("Não foi possível assinar o arquivo PPTX. Verifique sua sessão e tente novamente.", "error");
    } finally {
      rc.downloadingKey = "";
      rerenderIfActive();
    }
  }

  async function downloadLatestGenPptx() {
    const res = rc.lastCompletedGen?.result_summary || rc.activeGenJob?.result_summary || null;
    if (!res) {
      await loadSnapshots();
      if (rc.snapshots[0]) return downloadSnapshotPptx(rc.snapshots[0].id);
      toast("Nenhuma apresentação RACS publicada ainda.", "info");
      return;
    }
    await loadSnapshots();
    const targetId = res.snapshot_id || rc.snapshots[0]?.id || "";
    return downloadSnapshotPptx(targetId, null, {
      directUrl: res.download_url || "",
      fallbackPath: res.pptx_path || "",
      filename: res.filename || "",
    });
  }

  async function downloadPreviewExcel(jobId) {
    const job = rc.activePrepJob && rc.activePrepJob.id === jobId ? rc.activePrepJob : null;
    if (!job || rc.downloadingKey === `xlsx:${job.id}`) return;
    rc.downloadingKey = `xlsx:${job.id}`;
    rerenderIfActive();
    try {
      const path = `preparacoes/${job.id}/base-contratos.xlsx`;
      const { data, error } = await sb().storage.from(BUCKET).createSignedUrl(path, SIGNED_SECONDS, { download: true });
      if (!error && (data?.signedUrl || data?.signedURL)) {
        triggerDownload(data.signedUrl || data.signedURL, `base-contratos-${fmtSemanaBR(job.preview_summary?.semana_ref).replace(/\//g, "-")}.xlsx`);
        toast("Download da planilha de conferência iniciado.", "success");
        return;
      }
      // Fallback enquanto a migration 25 (storage policy para preparacoes/) ainda não estiver aplicada
      const fallbackUrl = job.preview_summary?.dados_completos?.excel_url || "";
      if (fallbackUrl && triggerDownload(fallbackUrl, "base-contratos.xlsx")) {
        toast("Download da planilha de conferência iniciado.", "success");
        return;
      }
      throw error || new Error("Link da planilha expirado.");
    } catch (err) {
      console.error("[racs] excel download", err);
      toast("Planilha indisponível ou expirada (aplique a migration 25 para re-assinar após 5 min).", "error");
    } finally {
      rc.downloadingKey = "";
      rerenderIfActive();
    }
  }

  // ---- Carga de Dados & Realtime ----

  async function loadSnapshots() {
    if (!sb()) return { ok: false, error: "Conexão indisponível." };
    const { data, error } = await sb()
      .from("racs_snapshots")
      .select("id,semana_ref,payload_json,pptx_path,created_at")
      .order("created_at", { ascending: false })
      .order("id", { ascending: false })
      .limit(20);
    if (error) {
      console.warn("[racs] loadSnapshots", error);
      return { ok: false, error: error.message || "Falha ao carregar snapshots da RACS." };
    }
    rc.snapshots = Array.isArray(data) ? data : [];
    return { ok: true, error: "" };
  }

  async function loadExcecoes() {
    if (!sb()) return { ok: false, error: "Conexão indisponível." };
    const { data, error } = await sb()
      .from("racs_excecoes")
      .select("id,contrato,fornecedor,tipo,texto_padrao,ativa,resolvida_em,updated_at")
      .order("ativa", { ascending: false })
      .order("updated_at", { ascending: false });
    if (error) {
      console.warn("[racs] loadExcecoes", error);
      return { ok: false, error: error.message || "Falha ao carregar exceções da RACS." };
    }
    rc.excecoes = Array.isArray(data) ? data : [];
    return { ok: true, error: "" };
  }

  async function loadJobs() {
    if (!sb()) return { ok: false, error: "Conexão indisponível." };
    const { data, error } = await sb()
      .from("cockpit_jobs")
      .select("id,created_by,plugin,action,mode,params,status,parent_job_id,preview_summary,result_summary,error_message,created_at,expires_at,approved_at,completed_at")
      .eq("plugin", "racs")
      .order("created_at", { ascending: false })
      .limit(16);
    if (error) {
      console.warn("[racs] loadJobs", error);
      return { ok: false, error: error.message || "Falha ao consultar o status da fila RACS." };
    }
    const jobs = Array.isArray(data) ? data : [];
    const now = Date.now();

    const runningPrep = jobs.find((j) => j.action === "racs_prepare" && isJobActiveStatus(j.status)) || null;
    const awaitingPrep = jobs.find((j) => {
      if (j.action !== "racs_prepare" || j.mode !== "dry_run" || j.status !== "awaiting_approval") return false;
      const exp = j.expires_at ? new Date(j.expires_at).getTime() : (new Date(j.created_at).getTime() + 30 * 60 * 1000);
      return !Number.isNaN(exp) && exp > now;
    }) || null;
    const activeGen = jobs.find((j) => j.action === "racs_generate" && isJobActiveStatus(j.status)) || null;

    const prevPrepId = rc.activePrepJob?.id || "";
    rc.runningPrepJob = runningPrep;
    rc.activePrepJob = awaitingPrep;
    if (awaitingPrep && awaitingPrep.id !== prevPrepId) {
      hydrateDraftsFromPrep(awaitingPrep);
    }
    if (!awaitingPrep && prevPrepId) {
      rc.provDrafts = {};
      rc.encerrarIds = new Set();
      rc.confirmDiscardPrep = false;
    }
    rc.activeGenJob = activeGen;

    const latestCompletedGen = jobs.find((j) => j.action === "racs_generate" && j.status === "completed") || null;
    if (!activeGen && rc.lastCompletedGen) {
      const refreshed = jobs.find((j) => j.id === rc.lastCompletedGen.id);
      if (refreshed) rc.lastCompletedGen = refreshed;
    } else if (!activeGen && !rc.lastCompletedGen && latestCompletedGen) {
      const doneAt = new Date(latestCompletedGen.completed_at || latestCompletedGen.created_at).getTime();
      if (!Number.isNaN(doneAt) && (now - doneAt) < 30 * 60 * 1000) {
        rc.lastCompletedGen = latestCompletedGen;
      }
    }

    const latestFailed = jobs.find((j) => j.status === "failed" || j.status === "expired") || null;
    const latestOkTime = Math.max(
      latestCompletedGen ? new Date(latestCompletedGen.completed_at || latestCompletedGen.created_at).getTime() : 0,
      rc.snapshots[0]?.created_at ? new Date(rc.snapshots[0].created_at).getTime() : 0
    );
    const failTime = latestFailed ? new Date(latestFailed.completed_at || latestFailed.created_at).getTime() : 0;
    rc.lastFailedJob = (latestFailed && !runningPrep && !activeGen && failTime > latestOkTime) ? latestFailed : null;

    if (runningPrep) await loadLogsForJob(runningPrep.id, "prep");
    if (activeGen) await loadLogsForJob(activeGen.id, "gen");
    return { ok: true, error: "" };
  }

  async function loadLogsForJob(jobId, target) {
    if (!sb() || !jobId) return;
    const { data, error } = await sb()
      .from("cockpit_logs")
      .select("id,job_id,level,message,created_at")
      .eq("job_id", jobId)
      .order("created_at", { ascending: true })
      .limit(40);
    if (error || !Array.isArray(data)) return;
    if (target === "prep") rc.prepLogs = data;
    else rc.genLogs = data;
  }

  function hydrateDraftsFromPrep(job) {
    const drafts = {};
    const pends = Array.isArray(job?.preview_summary?.pendencias_providencia)
      ? job.preview_summary.pendencias_providencia
      : [];
    const contratos = Array.isArray(job?.preview_summary?.dados_completos?.contratos)
      ? job.preview_summary.dados_completos.contratos
      : [];
    const byCtt = new Map(contratos.map((c) => [String(c.contrato || ""), c]));
    pends.forEach((p) => {
      const key = String(p.contrato || "");
      if (!key || Object.prototype.hasOwnProperty.call(drafts, key)) return;
      const ctt = byCtt.get(key);
      const initial = String(p.sugestao_hub || ctt?.providencia || "").trim();
      drafts[key] = initial;
    });
    rc.provDrafts = drafts;
    rc.encerrarIds = new Set();
    rc.pendFilter = "all";
    rc.pendQuery = "";
    rc.confirmDiscardPrep = false;
  }

  async function loadAll(silent = false) {
    if (!sb() || rc.loading) return;
    rc.loading = true;
    if (!silent) rerenderIfActive();
    try {
      const [snapRes, excRes] = await Promise.all([loadSnapshots(), loadExcecoes()]);
      const jobsRes = await loadJobs();
      const errs = [snapRes, excRes, jobsRes].filter((r) => r && !r.ok).map((r) => r.error);
      rc.lastRefreshAt = new Date().toISOString();
      rc.lastRefreshOk = errs.length === 0;
      rc.error = errs.length ? errs[0] : "";
      rc.loaded = true;
      updateTabBadge();
      startCountdownTimerIfNeeded();
      if (!silent) {
        if (errs.length) toast(errs[0], "error");
        else toast("Dados da RACS atualizados.", "success");
      }
      if (host().ui?.tab === "overview" && typeof host().renderAll === "function") {
        host().renderAll();
      }
    } finally {
      rc.loading = false;
      rerenderIfActive();
      requestAnimationFrame(() => syncReasoningMounts());
    }
  }

  function scheduleReload(delayMs = 350) {
    if (rc.reloadTimer) clearTimeout(rc.reloadTimer);
    rc.reloadTimer = setTimeout(() => {
      rc.reloadTimer = null;
      loadAll(true);
    }, delayMs);
  }

  function subscribe() {
    if (rc.channel || !sb() || typeof sb().channel !== "function") return;
    rc.channel = sb()
      .channel("racs-hub-live")
      .on("postgres_changes", { event: "*", schema: "public", table: "racs_snapshots" }, () => {
        scheduleReload(250);
      })
      .on("postgres_changes", { event: "*", schema: "public", table: "racs_excecoes" }, () => {
        scheduleReload(250);
      })
      .subscribe();
  }

  function onJobUpdate(job) {
    if (!job || job.plugin !== "racs") return;
    if (job.action === "racs_prepare") {
      if (isJobActiveStatus(job.status)) {
        rc.runningPrepJob = job;
        updateTabBadge();
        rerenderIfActive();
        requestAnimationFrame(() => syncReasoningMounts());
        return;
      }
      if (rc.runningPrepJob && rc.runningPrepJob.id === job.id) {
        rc.runningPrepJob = null;
        if (rc.prepReasoningCtrl) {
          if (job.status === "failed" || job.status === "cancelled" || job.status === "expired") {
            rc.prepReasoningCtrl.fail(job.error_message || "Preparação encerrada.");
          } else {
            rc.prepReasoningCtrl.complete("Prévia pronta para conferência.");
          }
        }
      }
      if (job.mode === "dry_run" && job.status === "awaiting_approval") {
        rc.activePrepJob = job;
        hydrateDraftsFromPrep(job);
        rc.wizardExpanded = false;
        if (window.ScontMotion?.pushBanner) {
          window.ScontMotion.pushBanner({
            key: `racs-prep-${job.id}`,
            title: "Prévia RACS pronta",
            message: `Semana ${fmtSemanaBR(job.preview_summary?.semana_ref)} aguardando conferência.`,
            tone: "info",
            actionLabel: "Conferir",
            onAction: () => openHub(),
          });
        }
      } else if (job.status === "failed") {
        rc.lastFailedJob = job;
        toast(job.error_message || "Falha ao preparar a RACS.", "error");
      } else if (job.status === "completed" && job.mode === "read_only") {
        rc.lastFailedJob = null;
        toast("Consulta RACS concluída.", "success");
      }
      updateTabBadge();
      startCountdownTimerIfNeeded();
      scheduleReload(200);
      return;
    }

    if (job.action === "racs_generate") {
      if (isJobActiveStatus(job.status)) {
        rc.activeGenJob = job;
        updateTabBadge();
        rerenderIfActive();
        requestAnimationFrame(() => syncReasoningMounts());
        return;
      }
      rc.activeGenJob = null;
      if (job.status === "completed") {
        rc.lastCompletedGen = job;
        rc.lastFailedJob = null;
        rc.activePrepJob = null;
        rc.provDrafts = {};
        rc.encerrarIds = new Set();
        if (rc.genReasoningCtrl) rc.genReasoningCtrl.complete("Apresentação PPTX publicada.");
        if (window.ScontMotion?.pushBanner) {
          window.ScontMotion.pushBanner({
            key: `racs-gen-${job.id}`,
            title: "RACS gerada com sucesso",
            message: `Semana ${fmtSemanaBR(job.result_summary?.semana_ref)} pronta para download.`,
            tone: "success",
            actionLabel: "Abrir RACS",
            onAction: () => openHub(),
          });
        }
        toast("Apresentação RACS gerada e publicada!", "success");
        loadSnapshots().then(() => {
          rc.lastRefreshAt = new Date().toISOString();
          rc.lastRefreshOk = true;
          rerenderIfActive();
        });
        scheduleReload(350);
      } else if (job.status === "failed" || job.status === "cancelled" || job.status === "expired") {
        rc.lastFailedJob = job;
        if (rc.genReasoningCtrl) rc.genReasoningCtrl.fail(job.error_message || "Falha ao gerar o PPTX.");
        toast(job.error_message || "A geração do PPTX falhou.", "error");
        scheduleReload(250);
      }
      updateTabBadge();
    }
  }

  function onLogInsert(logRow) {
    if (!logRow || !logRow.job_id) return;
    const idKey = String(logRow.id || `${logRow.job_id}-${logRow.created_at}`);
    if (rc.lastSeenLogIds.has(idKey)) return;
    rc.lastSeenLogIds.add(idKey);
    if (rc.lastSeenLogIds.size > 300) rc.lastSeenLogIds.clear();

    if (rc.runningPrepJob && logRow.job_id === rc.runningPrepJob.id) {
      rc.prepLogs.push(logRow);
      if (rc.prepReasoningCtrl) {
        rc.prepReasoningCtrl.push(String(logRow.message || "Processando..."));
      } else {
        rerenderIfActive();
        requestAnimationFrame(() => syncReasoningMounts());
      }
    } else if (rc.activeGenJob && logRow.job_id === rc.activeGenJob.id) {
      rc.genLogs.push(logRow);
      if (rc.genReasoningCtrl) {
        rc.genReasoningCtrl.push(String(logRow.message || "Gerando..."));
      } else {
        rerenderIfActive();
        requestAnimationFrame(() => syncReasoningMounts());
      }
    }
  }

  // ---- Timer de expiração (recalculado com relógio real + visibilitychange) ----

  function updateCountdownDom() {
    const el = document.getElementById("rc-prep-timer");
    const genBtn = document.getElementById("rc-confirm-gen-btn");
    const ovBadge = document.getElementById("rc-ov-prep-timer");
    if (!rc.activePrepJob) {
      stopCountdownTimer();
      return;
    }
    const ms = getRemainingMs(rc.activePrepJob);
    const label = fmtCountdown(ms);
    const tone = ms <= 0 ? "expired" : ms <= 3 * 60 * 1000 ? "danger" : ms <= 10 * 60 * 1000 ? "warn" : "ok";
    if (el) {
      el.textContent = ms > 0 ? `Válida por ${label}` : "Prévia expirada";
      el.dataset.tone = tone;
    }
    if (ovBadge) {
      ovBadge.textContent = ms > 0 ? `Prévia ativa · ${label}` : "Prévia expirada";
    }
    if (genBtn && ms <= 0) {
      genBtn.disabled = true;
    }
    if (ms <= 0) {
      stopCountdownTimer();
      updateTabBadge();
      scheduleReload(200);
    }
  }

  function startCountdownTimerIfNeeded() {
    if (!rc.activePrepJob || getRemainingMs(rc.activePrepJob) <= 0) {
      stopCountdownTimer();
      return;
    }
    if (!rc.timerId) {
      rc.timerId = setInterval(() => {
        if (document.hidden) return;
        updateCountdownDom();
      }, 1000);
    }
    if (!rc.visibilityBound) {
      rc.visibilityBound = true;
      document.addEventListener("visibilitychange", () => {
        if (!document.hidden && rc.activePrepJob) updateCountdownDom();
      });
    }
  }

  function stopCountdownTimer() {
    if (rc.timerId) {
      clearInterval(rc.timerId);
      rc.timerId = null;
    }
  }

  // ---- Reasoning Scroll (ScontMotion) ----

  function destroyReasoningCtrls() {
    if (rc.prepReasoningCtrl) {
      try { rc.prepReasoningCtrl.destroy(); } catch (_) {}
      rc.prepReasoningCtrl = null;
      rc.prepReasoningJobId = "";
    }
    if (rc.genReasoningCtrl) {
      try { rc.genReasoningCtrl.destroy(); } catch (_) {}
      rc.genReasoningCtrl = null;
      rc.genReasoningJobId = "";
    }
  }

  function syncReasoningMounts() {
    if (!isRacsTab()) return;
    const motion = window.ScontMotion;
    if (!motion || typeof motion.reasoningMount !== "function") return;

    const prepSlot = document.getElementById("rc-prep-reasoning");
    if (prepSlot && rc.runningPrepJob) {
      if (rc.prepReasoningJobId !== rc.runningPrepJob.id || !prepSlot.dataset.moMounted) {
        if (rc.prepReasoningCtrl) try { rc.prepReasoningCtrl.destroy(); } catch (_) {}
        const steps = rc.prepLogs.length
          ? rc.prepLogs.map((l) => String(l.message || "Processando..."))
          : ["Enfileirando coleta RACS no agente da Subseção de Contratos"];
        prepSlot.dataset.moMounted = "1";
        rc.prepReasoningJobId = rc.runningPrepJob.id;
        rc.prepReasoningCtrl = motion.reasoningMount("#rc-prep-reasoning", {
          title: "Preparando prévia RACS",
          rows: 4,
          steps,
          active: Math.max(0, steps.length - 1),
        });
      }
    } else if (rc.prepReasoningCtrl) {
      try { rc.prepReasoningCtrl.destroy(); } catch (_) {}
      rc.prepReasoningCtrl = null;
      rc.prepReasoningJobId = "";
    }

    const genSlot = document.getElementById("rc-gen-reasoning");
    if (genSlot && rc.activeGenJob) {
      if (rc.genReasoningJobId !== rc.activeGenJob.id || !genSlot.dataset.moMounted) {
        if (rc.genReasoningCtrl) try { rc.genReasoningCtrl.destroy(); } catch (_) {}
        const steps = rc.genLogs.length
          ? rc.genLogs.map((l) => String(l.message || "Gerando apresentação..."))
          : ["Confirmando providências e iniciando geração do PPTX"];
        genSlot.dataset.moMounted = "1";
        rc.genReasoningJobId = rc.activeGenJob.id;
        rc.genReasoningCtrl = motion.reasoningMount("#rc-gen-reasoning", {
          title: "Gerando apresentação PPTX",
          rows: 4,
          steps,
          active: Math.max(0, steps.length - 1),
        });
      }
    } else if (rc.genReasoningCtrl) {
      try { rc.genReasoningCtrl.destroy(); } catch (_) {}
      rc.genReasoningCtrl = null;
      rc.genReasoningJobId = "";
    }
  }

  // ---- Ações de Preparação, Conferência e Geração ----

  function setWizardOrigem(origem) {
    if (rc.runningPrepJob || rc.activeGenJob) return;
    rc.wizard.origem = origem === "siloms" ? "siloms" : "hub";
    if (rc.wizard.origem === "siloms") {
      rc.wizard.consultar_rp = false;
      rc.wizard.consultar_fiscais = false;
      rc.wizard.atualizar_providencias = true;
    } else {
      rc.wizard.atualizar_providencias = false;
    }
    rerenderIfActive();
  }

  function toggleWizardOpt(key) {
    if (rc.runningPrepJob || rc.activeGenJob) return;
    if (rc.wizard.origem === "siloms" && (key === "consultar_rp" || key === "consultar_fiscais")) return;
    if (Object.prototype.hasOwnProperty.call(rc.wizard, key)) {
      rc.wizard[key] = !rc.wizard[key];
      rerenderIfActive();
    }
  }

  function toggleWizard(open) {
    const mutate = () => {
      rc.wizardExpanded = typeof open === "boolean" ? open : !rc.wizardExpanded;
      rerenderIfActive();
    };
    if (window.ScontMotion?.resize && document.getElementById("rc-wizard-card")) {
      window.ScontMotion.resize("#rc-wizard-card", mutate, { duration: 380, fade: "#rc-wizard-body" });
    } else {
      mutate();
    }
  }

  function toggleHistory() {
    const mutate = () => {
      rc.historyExpanded = !rc.historyExpanded;
      rerenderIfActive();
    };
    if (window.ScontMotion?.resize && document.getElementById("rc-history-card")) {
      window.ScontMotion.resize("#rc-history-card", mutate, { duration: 380, fade: "#rc-history-body" });
    } else {
      mutate();
    }
  }

  function requestDiscardPrep() {
    rc.confirmDiscardPrep = true;
    rerenderIfActive();
  }

  function cancelDiscardPrep() {
    rc.confirmDiscardPrep = false;
    rerenderIfActive();
  }

  async function startPrepare(mode = "dry_run") {
    if (!sb() || rc.startingPrep || rc.runningPrepJob || rc.activeGenJob) return;
    if (rc.activePrepJob && getRemainingMs(rc.activePrepJob) > 0 && !rc.confirmDiscardPrep && mode === "dry_run") {
      rc.confirmDiscardPrep = true;
      rerenderIfActive();
      return;
    }
    rc.startingPrep = true;
    rc.confirmDiscardPrep = false;
    rc.lastCompletedGen = null;
    rc.prepLogs = [];
    rerenderIfActive();
    try {
      const userId = await resolveUserId();
      if (!userId) throw new Error("Sessão não autenticada.");
      const params = {
        origem: rc.wizard.origem,
        atualizar_providencias: Boolean(rc.wizard.atualizar_providencias),
      };
      if (rc.wizard.origem === "hub") {
        params.consultar_rp = Boolean(rc.wizard.consultar_rp);
        params.consultar_fiscais = Boolean(rc.wizard.consultar_fiscais);
      }
      const { data, error } = await sb()
        .from("cockpit_jobs")
        .insert({
          created_by: userId,
          plugin: "racs",
          action: "racs_prepare",
          mode: mode === "read_only" ? "read_only" : "dry_run",
          params,
          status: "pending",
        })
        .select("*")
        .single();
      if (error) throw error;
      rc.runningPrepJob = data;
      rc.wizardExpanded = true;
      updateTabBadge();
      toast(
        rc.wizard.origem === "siloms"
          ? "Coleta completa da RACS enfileirada no agente."
          : "Preparação rápida da RACS (Base do Hub) enfileirada.",
        "info"
      );
    } catch (err) {
      console.error("[racs] startPrepare", err);
      toast(err?.message || "Não foi possível enfileirar a preparação da RACS.", "error");
    } finally {
      rc.startingPrep = false;
      rerenderIfActive();
      requestAnimationFrame(() => syncReasoningMounts());
    }
  }

  function setPendFilter(cat) {
    rc.pendFilter = cat || "all";
    rerenderIfActive();
  }

  function setPendQuery(val) {
    rc.pendQuery = String(val || "");
    const listEl = document.getElementById("rc-pend-list");
    if (listEl) {
      listEl.innerHTML = renderPendenciasItemsHTML(getPrepPendenciasView());
    }
  }

  function updateProvDraft(contrato, val) {
    const key = String(contrato || "");
    if (!key) return;
    rc.provDrafts[key] = String(val || "").slice(0, MAX_PROVIDENCIA_LEN);
    updateConfirmFooterCount();
  }

  function resetProvDraft(contrato, suggested) {
    const key = String(contrato || "");
    if (!key) return;
    rc.provDrafts[key] = String(suggested || "").slice(0, MAX_PROVIDENCIA_LEN);
    const el = document.querySelector(`[data-rc-prov="${CSS.escape(key)}"]`);
    if (el) el.value = rc.provDrafts[key];
    updateConfirmFooterCount();
  }

  function clearProvDraft(contrato) {
    const key = String(contrato || "");
    if (!key) return;
    rc.provDrafts[key] = "";
    const el = document.querySelector(`[data-rc-prov="${CSS.escape(key)}"]`);
    if (el) el.value = "";
    updateConfirmFooterCount();
  }

  function toggleEncerrarExcecao(excId) {
    const id = String(excId || "");
    if (!id) return;
    if (rc.encerrarIds.has(id)) rc.encerrarIds.delete(id);
    else rc.encerrarIds.add(id);
    updateConfirmFooterCount();
    const row = document.querySelector(`[data-rc-exc-row="${CSS.escape(id)}"]`);
    if (row) row.classList.toggle("is-closing", rc.encerrarIds.has(id));
  }

  function updateConfirmFooterCount() {
    const el = document.getElementById("rc-confirm-summary");
    if (!el) return;
    const provCount = Object.values(rc.provDrafts).filter((v) => String(v || "").trim().length > 0).length;
    const excCount = rc.encerrarIds.size;
    el.textContent = `${provCount} providência(s) pronta(s) · ${excCount} exceção(ões) marcada(s) para encerramento`;
  }

  function flushVisibleProvInputs() {
    document.querySelectorAll("[data-rc-prov]").forEach((el) => {
      const key = el.getAttribute("data-rc-prov");
      if (key) rc.provDrafts[key] = String(el.value || "").slice(0, MAX_PROVIDENCIA_LEN);
    });
  }

  function toggleNewExcecaoForm() {
    rc.showNewExcecao = !rc.showNewExcecao;
    rc.excecaoError = "";
    rerenderIfActive();
  }

  function updateNewExcecaoField(field, value) {
    if (Object.prototype.hasOwnProperty.call(rc.newExcecao, field)) {
      rc.newExcecao[field] = String(value || "");
    }
  }

  async function submitNewExcecao(ev) {
    if (ev && typeof ev.preventDefault === "function") ev.preventDefault();
    if (!sb() || rc.excecaoBusy) return;
    const contrato = rc.newExcecao.contrato.trim();
    const fornecedor = rc.newExcecao.fornecedor.trim();
    const tipo = rc.newExcecao.tipo.trim() || "outro";
    const texto = rc.newExcecao.texto_padrao.trim();
    if (!contrato || !fornecedor || !texto) {
      rc.excecaoError = "Preencha contrato, fornecedor e texto padrão.";
      rerenderIfActive();
      return;
    }
    rc.excecaoBusy = true;
    rc.excecaoError = "";
    rerenderIfActive();
    try {
      const { error } = await sb()
        .from("racs_excecoes")
        .insert({
          contrato,
          fornecedor,
          tipo,
          texto_padrao: texto,
          ativa: true,
        });
      if (error) {
        if (error.code === "23505") {
          throw new Error("Já existe uma exceção cadastrada para este contrato e tipo.");
        }
        if (error.code === "42501") {
          throw new Error("Permissão de cadastro pendente no banco (aplique a migration 25_racs_ui_policies.sql).");
        }
        throw error;
      }
      rc.newExcecao = { contrato: "", fornecedor: "", tipo: "sub_judice", texto_padrao: "" };
      rc.showNewExcecao = false;
      toast("Exceção institucional cadastrada. Ela valerá a partir da próxima prévia.", "success");
      await loadExcecoes();
    } catch (err) {
      console.error("[racs] insert excecao", err);
      rc.excecaoError = err?.message || "Falha ao cadastrar exceção.";
    } finally {
      rc.excecaoBusy = false;
      rerenderIfActive();
    }
  }

  async function confirmAndGenerate() {
    if (!sb() || rc.submittingGen || rc.activeGenJob) return;
    const prep = rc.activePrepJob;
    if (!prep) {
      toast("Nenhuma prévia ativa para confirmar.", "error");
      return;
    }
    if (getRemainingMs(prep) <= 0) {
      toast("Esta prévia expirou. Prepare uma nova prévia RACS.", "error");
      scheduleReload(100);
      return;
    }
    flushVisibleProvInputs();

    const knownContratos = new Set(
      (Array.isArray(prep.preview_summary?.dados_completos?.contratos) ? prep.preview_summary.dados_completos.contratos : [])
        .map((c) => String(c.contrato || ""))
        .filter(Boolean)
    );
    const activeExcIds = new Set(
      (Array.isArray(prep.preview_summary?.excecoes_ativas) ? prep.preview_summary.excecoes_ativas : [])
        .map((e) => String(e.id || ""))
        .filter(Boolean)
    );

    const providenciasMap = {};
    for (const [k, v] of Object.entries(rc.provDrafts)) {
      if (!knownContratos.has(k)) continue;
      const clean = String(v || "").trim().slice(0, MAX_PROVIDENCIA_LEN);
      if (clean) providenciasMap[k] = clean;
    }
    if (JSON.stringify(providenciasMap).length > MAX_PROVIDENCIAS_JSON_BYTES) {
      toast("O volume de texto das providências excedeu o limite permitido.", "error");
      return;
    }
    const encerrarArr = Array.from(rc.encerrarIds).filter((id) => activeExcIds.has(id));

    rc.submittingGen = true;
    rc.genLogs = [];
    rerenderIfActive();
    try {
      const { data, error } = await sb().rpc("racs_approve_and_enqueue_generate", {
        p_prepare_id: prep.id,
        p_providencias: providenciasMap,
        p_encerrar_excecoes: encerrarArr,
      });
      if (error) throw error;
      rc.activeGenJob = data || { id: `pending-${Date.now()}`, action: "racs_generate", status: "pending" };
      updateTabBadge();
      toast("Confirmação registrada! Gerando apresentação PPTX...", "success");
    } catch (err) {
      console.error("[racs] approve_and_enqueue_generate", err);
      toast(err?.message || "Não foi possível confirmar e enfileirar a geração do PPTX.", "error");
    } finally {
      rc.submittingGen = false;
      rerenderIfActive();
      requestAnimationFrame(() => syncReasoningMounts());
    }
  }

  // ---- Dados Derivados para Renderização ----

  function getPrepPendenciasView() {
    const prep = rc.activePrepJob;
    const pends = Array.isArray(prep?.preview_summary?.pendencias_providencia)
      ? prep.preview_summary.pendencias_providencia
      : [];
    const contratos = Array.isArray(prep?.preview_summary?.dados_completos?.contratos)
      ? prep.preview_summary.dados_completos.contratos
      : [];
    const byCtt = new Map(contratos.map((c) => [String(c.contrato || ""), c]));
    const q = normText(rc.pendQuery);

    const grouped = new Map();
    pends.forEach((p) => {
      const contrato = String(p.contrato || "");
      const catKey = mapCategoriaKey(p.categoria);
      if (!grouped.has(contrato)) {
        const ctt = byCtt.get(contrato) || {};
        grouped.set(contrato, {
          contrato,
          objeto: p.objeto || ctt.objeto || "",
          fornecedor: ctt.fornecedor || "",
          fiscal: p.fiscal || ctt.fiscal || "",
          categorias: [],
          catKeys: new Set(),
          evidencias: ctt.evidencias_por_pendencia || {},
          ultima_semana: p.ultima_semana || ctt.providencia_anterior || "",
          sugestao_hub: p.sugestao_hub || ctt.sugestao_hub || ctt.providencia || "",
        });
      }
      const g = grouped.get(contrato);
      if (!g.catKeys.has(catKey)) {
        g.catKeys.add(catKey);
        g.categorias.push({ key: catKey, label: p.categoria || CAT_LABELS[catKey] || catKey });
      }
      if (!g.ultima_semana && p.ultima_semana) g.ultima_semana = p.ultima_semana;
      if (!g.sugestao_hub && p.sugestao_hub) g.sugestao_hub = p.sugestao_hub;
    });

    const list = Array.from(grouped.values()).filter((item) => {
      if (rc.pendFilter !== "all" && !item.catKeys.has(rc.pendFilter)) return false;
      if (q) {
        const hay = normText(`${item.contrato} ${item.objeto} ${item.fornecedor} ${item.fiscal} ${item.sugestao_hub}`);
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    const catCounts = { all: grouped.size };
    for (const item of grouped.values()) {
      for (const ck of item.catKeys) catCounts[ck] = (catCounts[ck] || 0) + 1;
    }
    return { items: list, totalGrouped: grouped.size, catCounts };
  }

  function formatEvidencias(evObj) {
    if (!evObj || typeof evObj !== "object") return [];
    const lines = [];
    for (const [cat, sources] of Object.entries(evObj)) {
      if (!sources || typeof sources !== "object") continue;
      const catLbl = CAT_LABELS[cat] || cat;
      if (sources.sigad) {
        lines.push({
          fonte: "SIGADAER",
          cat: catLbl,
          text: `${sources.sigad.referencia || "SIGAD"} · ${fmtSemanaBR(sources.sigad.quando)}`,
        });
      }
      if (sources.email) {
        lines.push({
          fonte: "Zimbra",
          cat: catLbl,
          text: `${sources.email.referencia || "E-mail"} · ${fmtSemanaBR(sources.email.quando)}`,
        });
      }
      if (sources.sp) {
        const st = { conferencia: "em conferência", concluido: "concluído" }[sources.sp.situacao] || "em tramitação";
        lines.push({
          fonte: "SILOMS",
          cat: catLbl,
          text: `SP ${sources.sp.referencia || ""} · ${st} (${fmtSemanaBR(sources.sp.quando)})`,
        });
      }
    }
    return lines;
  }

  // ---- Navegação / Atalho na Visão Geral ----

  function openHub(focusSection) {
    if (focusSection === "wizard") rc.wizardExpanded = true;
    if (typeof host().switchTab === "function") {
      host().switchTab("racs_hub");
    }
  }

  function renderOverviewShortcut() {
    const latest = rc.snapshots[0] || null;
    const prep = rc.activePrepJob && getRemainingMs(rc.activePrepJob) > 0 ? rc.activePrepJob : null;
    const running = Boolean(
      (rc.runningPrepJob && isJobActiveStatus(rc.runningPrepJob.status)) ||
      (rc.activeGenJob && isJobActiveStatus(rc.activeGenJob.status))
    );

    if (!latest && !prep && !running) {
      return `
        <section class="rc-ov-pill" aria-label="Atalho RACS">
          <div class="rc-ov-left">
            <span class="rc-ov-ico" aria-hidden="true">${ic("tab-racs", 17)}</span>
            <div class="rc-ov-copy">
              <div class="rc-ov-title">RACS · Reunião de Contratos</div>
              <div class="rc-ov-meta">${rc.loaded ? "Nenhum snapshot publicado ainda" : "Carregando último snapshot..."}</div>
            </div>
          </div>
          <div class="rc-ov-actions">
            <button type="button" class="ck-btn primary" onclick="window.SCONT_RACS_HUB.openHub('wizard')">Abrir RACS</button>
          </div>
        </section>`;
    }

    const res = latest?.payload_json?.resumo || {};
    const sem = fmtSemanaBR(latest?.semana_ref || latest?.payload_json?.semana_ref, true);
    const metaParts = [];
    if (latest) {
      if (res.regulares_pct !== undefined && res.regulares_pct !== null) {
        metaParts.push(`${fmtPct(res.regulares_pct)} regulares`);
      }
      const v = Number(res.vencidos || 0);
      const a90 = Number(res.alertas_90d || 0);
      metaParts.push(`${v} vencido${v === 1 ? "" : "s"}`);
      metaParts.push(`${a90} em 90d`);
    }
    const isDownloading = Boolean(latest && rc.downloadingKey === `snap:${latest.id}`);

    return `
      <section class="rc-ov-pill ${prep ? "has-prep" : ""}" aria-label="Resumo executivo RACS">
        <div class="rc-ov-left">
          <span class="rc-ov-ico" aria-hidden="true">${ic("tab-racs", 17)}</span>
          <div class="rc-ov-copy">
            <div class="rc-ov-title-row">
              <span class="rc-ov-title">RACS ${esc(sem)}</span>
              ${prep ? `<span class="rc-pill-badge is-warn" id="rc-ov-prep-timer">Prévia ativa · ${esc(fmtCountdown(getRemainingMs(prep)))}</span>` : ""}
              ${!prep && running ? `<span class="rc-pill-badge is-info">Em execução</span>` : ""}
            </div>
            <div class="rc-ov-meta tabular">${esc(metaParts.join(" · ") || "Aguardando geração")}</div>
          </div>
        </div>
        <div class="rc-ov-actions">
          <button type="button" class="ck-btn ${prep ? "primary" : ""}" onclick="window.SCONT_RACS_HUB.openHub()">
            ${prep ? "Conferir prévia" : "Abrir RACS"}
          </button>
          ${latest ? `
            <button type="button" class="ck-btn quiet rc-ov-dl-btn" ${isDownloading ? "disabled" : ""} onclick="window.SCONT_RACS_HUB.downloadSnapshotPptx('${esc(latest.id)}', event)" title="Baixar apresentação RACS ${esc(sem)}">
              ${ic("download", 14)}
              <span>${isDownloading ? "Assinando..." : `Baixar PPTX (${esc(sem)})`}</span>
            </button>` : ""}
        </div>
      </section>`;
  }

  // ---- Renderização Principal (3 Seções) ----

  function render() {
    const latest = rc.snapshots[0] || null;
    const prevSnap = rc.snapshots[1] || null;
    const res = latest?.payload_json?.resumo || {};
    const prevRes = prevSnap?.payload_json?.resumo || null;
    const dc = latest?.payload_json?.dados_completos || {};
    const rp = dc.restos_a_pagar || {};
    const deltaSem = dc.delta_semanal || {};
    const semRef = fmtSemanaBR(latest?.semana_ref || latest?.payload_json?.semana_ref);

    const kpis = [
      { label: "Total", value: latest ? String(res.total ?? "—") : "—", sub: dc.origem_coleta === "hub" ? "Base do Hub" : (dc.origem_coleta === "siloms" ? "SILOMS ao vivo" : "Carteira BASM"), tone: "neutral", delta: prevRes ? formatDelta(res.total, prevRes.total, "") : null },
      { label: "Regulares", value: latest ? fmtPct(res.regulares_pct) : "—", sub: latest ? `${res.regulares ?? 0} de ${res.total ?? 0}` : "Sem snapshot", tone: Number(res.regulares_pct) >= 85 ? "ok" : "neutral", delta: prevRes ? formatDelta(res.regulares_pct, prevRes.regulares_pct, "", false, true) : null },
      { label: "Vencidos", value: latest ? String(res.vencidos ?? 0) : "—", sub: "Vigência expirada", tone: Number(res.vencidos) > 0 ? "danger" : "ok", delta: prevRes ? formatDelta(res.vencidos, prevRes.vencidos, "", true) : null },
      { label: "Alertas 90d", value: latest ? String(res.alertas_90d ?? 0) : "—", sub: "Vencem em até 90 dias", tone: Number(res.alertas_90d) > 0 ? "warn" : "ok", delta: prevRes ? formatDelta(res.alertas_90d, prevRes.alertas_90d, "", true) : null },
      { label: "Sem Fiscal", value: latest ? String(res.sem_fiscal ?? 0) : "—", sub: "Designação pendente", tone: Number(res.sem_fiscal) > 0 ? "warn" : "ok", delta: prevRes ? formatDelta(res.sem_fiscal, prevRes.sem_fiscal, "", true) : null },
      { label: "Baixa Autonomia", value: latest ? String(res.baixa_autonomia ?? 0) : "—", sub: "Saldo < vigência", tone: Number(res.baixa_autonomia) > 0 ? "warn" : "ok", delta: prevRes ? formatDelta(res.baixa_autonomia, prevRes.baixa_autonomia, "", true) : null },
      { label: "Reajuste 30d", value: latest ? String(res.reajuste_30d ?? 0) : "—", sub: "Aniversário próximo", tone: Number(res.reajuste_30d) > 0 ? "info" : "neutral", delta: prevRes ? formatDelta(res.reajuste_30d, prevRes.reajuste_30d, "", true) : null },
      { label: "RP Executado", value: latest ? fmtPct(res.rp_executado_pct) : "—", sub: res.rp_inscrito != null ? `Inscrito ${fmtMoney(res.rp_inscrito, true)}` : "Sem dados RP", tone: res.rp_executado_pct == null ? "neutral" : (Number(res.rp_executado_pct) >= 50 ? "ok" : "info"), delta: prevRes ? formatDelta(res.rp_executado_pct, prevRes.rp_executado_pct, "", false, true) : null },
      { label: "Saldo RP", value: latest ? fmtMoney(res.rp_saldo_atual, true) : "—", sub: res.rp_saldo_atual != null ? fmtMoney(res.rp_saldo_atual) : "Aguardando relatório", tone: "neutral", delta: null },
    ];

    const hasActiveSection = Boolean(rc.activePrepJob);
    const newerGenId = rc.lastCompletedGen?.status === "completed" ? rc.lastCompletedGen.result_summary?.snapshot_id : "";
    const topDlUsesLatestGen = Boolean(newerGenId && (!latest || latest.id !== newerGenId));
    const topDlBusy = Boolean(
      (latest && rc.downloadingKey === `snap:${latest.id}`) ||
      (newerGenId && rc.downloadingKey === `snap:${newerGenId}`)
    );
    const syncCls = rc.loading ? "is-busy" : (rc.lastRefreshOk === false ? "is-error" : (rc.lastRefreshOk === true ? "is-ok" : ""));
    const syncLabel = rc.loading
      ? "Atualizando dados da RACS..."
      : rc.lastRefreshOk === false
        ? `Falha na última consulta${rc.lastRefreshAt ? ` (${fmtDateTimeShort(rc.lastRefreshAt)})` : ""}`
        : rc.lastRefreshAt
          ? `Consulta atualizada em ${fmtDateTimeShort(rc.lastRefreshAt)}`
          : "Aguardando consulta";

    return `
      <div id="racs-hub-root" class="rc-root">
        <div class="scroll-view rc-scroll">
          <div class="view-inner rc-inner">
            <header class="rc-header">
              <div class="rc-header-copy">
                <div class="rc-eyebrow">Subseção de Contratos · BASM</div>
                <h1 class="rc-title">RACS · Acompanhamento de Contratos</h1>
                <p class="rc-subtitle">${latest ? `Última geração publicada: semana ${esc(semRef)} · ${esc(fmtDateTimeShort(latest.created_at))}` : "Prepare, confira e gere a apresentação executiva semanal."}</p>
                <div class="rc-sync-status ${syncCls}" aria-live="polite">
                  <span class="rc-sync-dot" aria-hidden="true"></span>
                  <span>${esc(syncLabel)}</span>
                </div>
              </div>
              <div class="rc-header-actions">
                <button type="button" class="ck-btn quiet" onclick="window.SCONT_RACS_HUB.refresh()" ${rc.loading ? "disabled" : ""} title="Recarrega snapshots, status da fila e exceções da RACS">
                  ${ic("refresh", 14)}
                  <span>${rc.loading ? "Atualizando..." : "Atualizar dados"}</span>
                </button>
                ${(latest || topDlUsesLatestGen) ? `
                  <button type="button" class="ck-btn" ${topDlBusy ? "disabled" : ""} onclick="${topDlUsesLatestGen ? "window.SCONT_RACS_HUB.downloadLatestGenPptx()" : `window.SCONT_RACS_HUB.downloadSnapshotPptx('${esc(latest.id)}', event)`}">
                    ${ic("download", 14)}
                    <span>${topDlBusy ? "Assinando..." : "Baixar PPTX"}</span>
                  </button>` : ""}
                <button type="button" class="ck-btn primary" onclick="window.SCONT_RACS_HUB.toggleWizard(true);document.getElementById('rc-wizard-card')?.scrollIntoView({behavior:'smooth',block:'start'});">
                  ${ic("plus", 14)}
                  <span>Nova RACS</span>
                </button>
              </div>
            </header>

            ${rc.error ? `<div class="rc-alert is-danger" role="alert">${ic("alert-circle", 15)}<span>${esc(rc.error)}</span></div>` : ""}
            ${(!rc.error && rc.lastFailedJob) ? `<div class="rc-alert is-warn" role="alert">${ic("alert-circle", 15)}<span>Última tentativa (${esc(rc.lastFailedJob.action === "racs_generate" ? "geração do PPTX" : "preparação da RACS")}${rc.lastFailedJob.completed_at ? ` em ${esc(fmtDateTimeShort(rc.lastFailedJob.completed_at))}` : ""}) não foi concluída: ${esc(String(rc.lastFailedJob.error_message || "verifique a estação e tente novamente.").replace(/scont-agent/gi, "agente local").replace(/\bINTRAER\b/gi, "rede interna"))}</span></div>` : ""}

            ${renderCompletionBannerHTML()}
            ${renderGenProgressHTML()}

            <!-- SEÇÃO 1: Painel Executivo + Histórico -->
            <section class="glass-card rc-section" aria-label="Painel Executivo da Semana">
              <div class="rc-sec-head">
                <div>
                  <h2 class="rc-sec-title">Painel Executivo · Semana ${esc(semRef)}</h2>
                  <div class="rc-sec-sub">Indicadores consolidados da carteira da UG Executora BASM${deltaSem.semana_anterior ? ` · comparado a ${esc(fmtSemanaBR(deltaSem.semana_anterior))}` : ""}</div>
                </div>
                ${latest ? `
                  <div class="rc-sec-pills">
                    ${Array.isArray(deltaSem.novos) && deltaSem.novos.length ? `<span class="rc-chip">+${deltaSem.novos.length} novo(s)</span>` : ""}
                    ${Array.isArray(deltaSem.fora_da_carteira) && deltaSem.fora_da_carteira.length ? `<span class="rc-chip">${deltaSem.fora_da_carteira.length} fora da carteira</span>` : ""}
                    ${Array.isArray(deltaSem.categorias_alteradas) && deltaSem.categorias_alteradas.length ? `<span class="rc-chip is-info">${deltaSem.categorias_alteradas.length} alteração(ões)</span>` : ""}
                  </div>` : ""}
              </div>

              <div class="rc-kpi-grid">
                ${kpis.map((k) => `
                  <div class="rc-kpi-card is-${k.tone}">
                    <span class="rc-kpi-lbl">${esc(k.label)}</span>
                    <span class="rc-kpi-val tabular">${esc(k.value)}</span>
                    <div class="rc-kpi-foot">
                      <span class="rc-kpi-sub">${esc(k.sub)}</span>
                      ${k.delta ? `<span class="rc-kpi-delta is-${k.delta.tone} tabular">${esc(k.delta.text)}</span>` : ""}
                    </div>
                  </div>`).join("")}
              </div>

              ${renderRpSummaryHTML(rp)}
            </section>

            <!-- Histórico de Snapshots (colapsável animado) -->
            <section id="rc-history-card" class="glass-card rc-section rc-accordion ${rc.historyExpanded ? "is-open" : ""}">
              <button type="button" class="rc-acc-head" aria-expanded="${rc.historyExpanded ? "true" : "false"}" onclick="window.SCONT_RACS_HUB.toggleHistory()">
                <div class="rc-acc-copy">
                  <h2 class="rc-sec-title">Histórico de Snapshots</h2>
                  <span class="rc-sec-sub">${rc.snapshots.length} apresentação(ões) publicada(s)</span>
                </div>
                <span class="rc-acc-chev" aria-hidden="true">${ic("chevron-down", 16, "mo-chev")}</span>
              </button>
              <div id="rc-history-body" class="rc-acc-body" ${rc.historyExpanded ? "" : "hidden"}>
                ${renderHistoryRowsHTML()}
              </div>
            </section>

            <!-- SEÇÃO 2: Assistente de Preparação (Nova RACS) -->
            ${renderWizardCardHTML()}

            <!-- SEÇÃO 3: Mesa de Conferência, Providências & Geração -->
            ${hasActiveSection ? renderConferenceSectionHTML() : ""}
          </div>
        </div>
      </div>`;
  }

  function renderRpSummaryHTML(rp) {
    const acoes = Array.isArray(rp?.acoes) ? rp.acoes : [];
    const semSaldo = Array.isArray(rp?.empenhos_sem_saldo_confirmado) ? rp.empenhos_sem_saldo_confirmado.length : 0;
    const semVinculo = Array.isArray(rp?.empenhos_sem_vinculo_confirmado) ? rp.empenhos_sem_vinculo_confirmado.length : 0;
    const cttsRp = Array.isArray(rp?.contratos) ? rp.contratos : [];
    if (!acoes.length && !semSaldo && !semVinculo && !cttsRp.length) return "";
    return `
      <div class="rc-rp-strip">
        <div class="rc-rp-head">
          <span class="rc-rp-title">${ic("coins", 14)} Restos a Pagar por Ação</span>
          <span class="rc-rp-meta tabular">${cttsRp.length} contrato(s) com RP${semSaldo ? ` · ${semSaldo} NE(s) sem saldo confirmado` : ""}${semVinculo ? ` · ${semVinculo} NE(s) sem vínculo confirmado` : ""}</span>
        </div>
        ${acoes.length ? `
          <div class="rc-rp-chips">
            ${acoes.map((a) => `
              <div class="rc-rp-chip ${normText(a.classe).includes("priorit") ? "is-prio" : ""}">
                <strong>Ação ${esc(a.acao)}</strong>
                <span>${esc(a.classe || "")} · Saldo ${esc(fmtMoney(a.saldo_atual, true))}</span>
              </div>`).join("")}
          </div>` : ""}
      </div>`;
  }

  function renderHistoryRowsHTML() {
    if (!rc.snapshots.length) {
      return `<div class="rc-empty">Nenhum snapshot publicado até o momento.</div>`;
    }
    return `
      <div class="rc-history-list">
        ${rc.snapshots.map((snap, idx) => {
          const prev = rc.snapshots[idx + 1] || null;
          const r = snap.payload_json?.resumo || {};
          const pr = prev?.payload_json?.resumo || null;
          const dReg = pr ? formatDelta(r.regulares_pct, pr.regulares_pct, "", false, true) : null;
          const dVenc = pr ? formatDelta(r.vencidos, pr.vencidos, "venc.", true) : null;
          const orig = snap.payload_json?.dados_completos?.origem_coleta;
          const dl = rc.downloadingKey === `snap:${snap.id}`;
          return `
            <div class="rc-history-row ${idx === 0 ? "is-latest" : ""}">
              <div class="rc-history-main">
                <div class="rc-history-top">
                  <strong>Semana ${esc(fmtSemanaBR(snap.semana_ref))}</strong>
                  ${idx === 0 ? `<span class="rc-pill-badge is-ok">Atual</span>` : ""}
                  ${orig ? `<span class="rc-pill-badge">${esc(orig === "hub" ? "Hub" : "SILOMS")}</span>` : ""}
                </div>
                <div class="rc-history-meta tabular">
                  Gerado em ${esc(fmtDateTimeShort(snap.created_at))} · ${esc(r.regulares ?? 0)}/${esc(r.total ?? 0)} regulares (${esc(fmtPct(r.regulares_pct))}) · ${esc(r.vencidos ?? 0)} vencidos · Saldo RP ${esc(fmtMoney(r.rp_saldo_atual, true))}
                </div>
                ${dReg || dVenc ? `
                  <div class="rc-history-deltas">
                    ${dReg ? `<span class="rc-kpi-delta is-${dReg.tone} tabular">Regulares ${esc(dReg.text)}</span>` : ""}
                    ${dVenc ? `<span class="rc-kpi-delta is-${dVenc.tone} tabular">${esc(dVenc.text)}</span>` : ""}
                  </div>` : ""}
              </div>
              <button type="button" class="ck-btn quiet" ${dl ? "disabled" : ""} onclick="window.SCONT_RACS_HUB.downloadSnapshotPptx('${esc(snap.id)}', event)">
                ${ic("download", 14)}
                <span>${dl ? "Assinando..." : "PPTX"}</span>
              </button>
            </div>`;
        }).join("")}
      </div>`;
  }

  function renderCompletionBannerHTML() {
    const done = rc.lastCompletedGen;
    if (!done || done.status !== "completed" || rc.activeGenJob) return "";
    const res = done.result_summary || {};
    const doneSnapId = res.snapshot_id || "";
    const isDl = Boolean(doneSnapId && rc.downloadingKey === `snap:${doneSnapId}`);
    const whenTxt = done.completed_at ? ` · gerado em ${fmtDateTimeShort(done.completed_at)}` : "";
    return `
      <section class="rc-alert is-success rc-done-card" role="status">
        <div class="rc-done-copy">
          <div class="rc-done-title">${ic("check-circle", 17)} Apresentação RACS gerada com sucesso</div>
          <div class="rc-done-sub">Semana ${esc(fmtSemanaBR(res.semana_ref))}${esc(whenTxt)} · ${esc(res.filename || "RACS_BASM.pptx")} pronta para download.</div>
        </div>
        <div class="rc-done-actions">
          <button type="button" class="ck-btn primary" ${isDl ? "disabled" : ""} onclick="window.SCONT_RACS_HUB.downloadLatestGenPptx()">
            ${ic("download", 14)}
            <span>${isDl ? "Assinando..." : "Baixar novo PPTX"}</span>
          </button>
          <button type="button" class="ck-btn quiet" onclick="window.SCONT_RACS_HUB.dismissDone()">Fechar</button>
        </div>
      </section>`;
  }

  function renderGenProgressHTML() {
    if (!rc.activeGenJob) return "";
    return `
      <section class="glass-card rc-section rc-live-card" aria-live="polite">
        <div class="rc-sec-head">
          <div>
            <h2 class="rc-sec-title">Gerando apresentação oficial</h2>
            <div class="rc-sec-sub">Status atual: ${esc(rc.activeGenJob.status || "pending")} · Aguarde a publicação do PPTX no Hub.</div>
          </div>
          <span class="rc-pill-badge is-info">Em execução</span>
        </div>
        <div id="rc-gen-reasoning" class="rc-reasoning-slot"></div>
      </section>`;
  }

  function renderWizardCardHTML() {
    const frozen = Boolean(rc.runningPrepJob || rc.activeGenJob || rc.startingPrep);
    const isSiloms = rc.wizard.origem === "siloms";
    const open = Boolean(rc.wizardExpanded || rc.runningPrepJob);
    const hasOpenPrep = Boolean(rc.activePrepJob && getRemainingMs(rc.activePrepJob) > 0);

    return `
      <section id="rc-wizard-card" class="glass-card rc-section rc-accordion ${open ? "is-open" : ""}">
        <button type="button" class="rc-acc-head" aria-expanded="${open ? "true" : "false"}" onclick="window.SCONT_RACS_HUB.toggleWizard()">
          <div class="rc-acc-copy">
            <h2 class="rc-sec-title">Assistente de Preparação · Nova RACS</h2>
            <span class="rc-sec-sub">Origem da carteira, prévia e geração</span>
          </div>
          <span class="rc-acc-chev" aria-hidden="true">${ic("chevron-down", 16, "mo-chev")}</span>
        </button>
        <div id="rc-wizard-body" class="rc-acc-body" ${open ? "" : "hidden"}>
          <div class="rc-source-grid" role="radiogroup" aria-label="Origem dos dados da RACS">
            <button type="button" class="rc-source-opt ${!isSiloms ? "is-active" : ""}" ${frozen ? "disabled" : ""} onclick="window.SCONT_RACS_HUB.setWizardOrigem('hub')">
              <span class="rc-source-ico">${ic("layers", 18)}</span>
              <span class="rc-source-copy">
                <strong>Base do Hub</strong>
                <span>Rápido, sem VPN · usa contratos e empenhos já sincronizados</span>
              </span>
            </button>
            <button type="button" class="rc-source-opt ${isSiloms ? "is-active" : ""}" ${frozen ? "disabled" : ""} onclick="window.SCONT_RACS_HUB.setWizardOrigem('siloms')">
              <span class="rc-source-ico">${ic("activity", 18)}</span>
              <span class="rc-source-copy">
                <strong>SILOMS ao vivo</strong>
                <span>Coleta completa da UG BASM, saldos e Restos a Pagar</span>
              </span>
            </button>
          </div>

          <div class="rc-toggles-grid">
            <label class="rc-switch-row ${isSiloms ? "is-disabled" : ""}">
              <span class="rc-switch-copy">
                <strong>Consultar Restos a Pagar</strong>
                <span>${isSiloms ? "Incluído automaticamente no modo SILOMS ao vivo" : "Consulta o relatório oficial de RP no SILOMS (requer VPN)"}</span>
              </span>
              <input type="checkbox" class="rc-switch" ${isSiloms || rc.wizard.consultar_rp ? "checked" : ""} ${frozen || isSiloms ? "disabled" : ""} onchange="window.SCONT_RACS_HUB.toggleWizardOpt('consultar_rp')" />
            </label>
            <label class="rc-switch-row ${isSiloms ? "is-disabled" : ""}">
              <span class="rc-switch-copy">
                <strong>Conferir Fiscais</strong>
                <span>${isSiloms ? "Conferido automaticamente no modo SILOMS ao vivo" : "Confirma nomes de guerra e titulares no SILOMS (requer VPN)"}</span>
              </span>
              <input type="checkbox" class="rc-switch" ${isSiloms || rc.wizard.consultar_fiscais ? "checked" : ""} ${frozen || isSiloms ? "disabled" : ""} onchange="window.SCONT_RACS_HUB.toggleWizardOpt('consultar_fiscais')" />
            </label>
            <label class="rc-switch-row">
              <span class="rc-switch-copy">
                <strong>Atualizar Providências no SIGADAER / Zimbra</strong>
                <span>Cruza atos de expedição, e-mails institucionais e subprocessos</span>
              </span>
              <input type="checkbox" class="rc-switch" ${rc.wizard.atualizar_providencias ? "checked" : ""} ${frozen ? "disabled" : ""} onchange="window.SCONT_RACS_HUB.toggleWizardOpt('atualizar_providencias')" />
            </label>
          </div>

          ${rc.confirmDiscardPrep && hasOpenPrep ? `
            <div class="rc-alert is-warn rc-discard-bar">
              <span>Já existe uma prévia ativa aguardando conferência. Deseja iniciar uma nova preparação mesmo assim?</span>
              <div class="rc-discard-actions">
                <button type="button" class="ck-btn quiet" onclick="window.SCONT_RACS_HUB.cancelDiscardPrep()">Manter prévia atual</button>
                <button type="button" class="ck-btn primary" onclick="window.SCONT_RACS_HUB.startPrepare('dry_run')">Iniciar nova prévia</button>
              </div>
            </div>` : ""}

          <div class="rc-wizard-foot">
            <button type="button" class="ck-btn primary" ${frozen ? "disabled" : ""} onclick="window.SCONT_RACS_HUB.startPrepare('dry_run')">
              ${ic("sparkles", 14)}
              <span>${rc.startingPrep ? "Enfileirando..." : "Preparar prévia RACS"}</span>
            </button>
            <button type="button" class="ck-btn quiet" ${frozen ? "disabled" : ""} onclick="window.SCONT_RACS_HUB.startPrepare('read_only')" title="Apenas consulta sem abrir janela de aprovação">
              Apenas consultar
            </button>
          </div>

          ${rc.runningPrepJob ? `
            <div class="rc-live-box">
              <div class="rc-live-meta">
                <span class="rc-pill-badge is-info">Job ${esc(rc.runningPrepJob.status || "pending")}</span>
                <span>Acompanhe as etapas executadas pelo agente local da Subseção de Contratos.</span>
              </div>
              <div id="rc-prep-reasoning" class="rc-reasoning-slot"></div>
            </div>` : ""}
        </div>
      </section>`;
  }

  function renderConferenceSectionHTML() {
    const prep = rc.activePrepJob;
    if (!prep) return "";

    const ms = getRemainingMs(prep);
    const expired = ms <= 0;
    const tone = expired ? "expired" : ms <= 3 * 60 * 1000 ? "danger" : ms <= 10 * 60 * 1000 ? "warn" : "ok";
    const ps = prep.preview_summary || {};
    const sem = fmtSemanaBR(ps.semana_ref);
    const view = getPrepPendenciasView();
    const userId = getUserId();
    const isOwnerOfPrep = !userId || !prep.created_by || prep.created_by === userId;
    const activeExcList = Array.isArray(ps.excecoes_ativas) ? ps.excecoes_ativas : [];
    const activeExcIds = new Set(activeExcList.map((e) => String(e.id || "")));
    const extraExcecoes = rc.excecoes.filter((e) => e.ativa && !activeExcIds.has(String(e.id)));
    const provCount = Object.values(rc.provDrafts).filter((v) => String(v || "").trim().length > 0).length;
    const genBusy = rc.submittingGen || Boolean(rc.activeGenJob);

    return `
      <section id="rc-conference-card" class="glass-card rc-section rc-conference" aria-label="Mesa de Conferência da RACS">
        <div class="rc-sec-head">
          <div>
            <div class="rc-title-line">
              <h2 class="rc-sec-title">Mesa de Conferência · Semana ${esc(sem)}</h2>
              <span id="rc-prep-timer" class="rc-timer-pill" data-tone="${tone}">${expired ? "Prévia expirada" : `Válida por ${esc(fmtCountdown(ms))}`}</span>
            </div>
            <div class="rc-sec-sub">
              Revise as providências por contrato e confirme as exceções antes de gerar a apresentação PPTX.
              ${ps.resumo ? ` (${esc(ps.resumo.regulares ?? 0)}/${esc(ps.resumo.total ?? 0)} regulares · ${esc(ps.resumo.vencidos ?? 0)} vencidos)` : ""}
            </div>
          </div>
          <button type="button" class="ck-btn" ${rc.downloadingKey === `xlsx:${prep.id}` ? "disabled" : ""} onclick="window.SCONT_RACS_HUB.downloadPreviewExcel('${esc(prep.id)}')">
            ${ic("file-text", 14)}
            <span>${rc.downloadingKey === `xlsx:${prep.id}` ? "Assinando..." : "Planilha Excel"}</span>
          </button>
        </div>

        ${!isOwnerOfPrep ? `
          <div class="rc-alert is-warn">
            ${ic("lock", 15)}
            <span>Esta prévia foi iniciada por outro integrante da Subseção de Contratos. Apenas o solicitante pode confirmar a geração do PPTX via RPC.</span>
          </div>` : ""}

        <!-- Subbloco: Pendências de Providência -->
        <div class="rc-subblock">
          <div class="rc-subblock-head">
            <h3 class="rc-subblock-title">Pendências de Providência (${view.totalGrouped})</h3>
            <div class="rc-search-wrap">
              ${ic("search", 14, "rc-search-ico")}
              <input type="search" class="rc-search-input" placeholder="Buscar contrato, fiscal ou objeto..." value="${esc(rc.pendQuery)}" oninput="window.SCONT_RACS_HUB.setPendQuery(this.value)" />
            </div>
          </div>

          <div class="rc-filter-chips" role="tablist" aria-label="Filtrar pendências por categoria">
            <button type="button" class="rc-filter-chip ${rc.pendFilter === "all" ? "is-active" : ""}" onclick="window.SCONT_RACS_HUB.setPendFilter('all')">Todas (${view.catCounts.all || 0})</button>
            ${Object.entries(CAT_LABELS).map(([k, lbl]) => {
              const cnt = view.catCounts[k] || 0;
              if (!cnt && rc.pendFilter !== k) return "";
              return `<button type="button" class="rc-filter-chip ${rc.pendFilter === k ? "is-active" : ""}" onclick="window.SCONT_RACS_HUB.setPendFilter('${k}')">${esc(lbl)} (${cnt})</button>`;
            }).join("")}
          </div>

          <div id="rc-pend-list" class="rc-pend-list">
            ${renderPendenciasItemsHTML(view)}
          </div>
        </div>

        <!-- Subbloco: Exceções Ativas + Cadastro -->
        <div class="rc-subblock">
          <div class="rc-subblock-head">
            <h3 class="rc-subblock-title">Exceções Ativas (${activeExcList.length + extraExcecoes.length})</h3>
            <button type="button" class="ck-btn quiet" onclick="window.SCONT_RACS_HUB.toggleNewExcecaoForm()">
              ${ic(rc.showNewExcecao ? "x" : "plus", 14)}
              <span>${rc.showNewExcecao ? "Cancelar" : "Nova exceção"}</span>
            </button>
          </div>

          ${rc.showNewExcecao ? renderNewExcecaoFormHTML() : ""}

          ${!activeExcList.length && !extraExcecoes.length ? `<div class="rc-empty">Nenhuma exceção institucional ativa no momento.</div>` : `
            <div class="rc-exc-list">
              ${activeExcList.map((e) => {
                const closing = rc.encerrarIds.has(String(e.id));
                return `
                  <div class="rc-exc-row ${closing ? "is-closing" : ""}" data-rc-exc-row="${esc(e.id)}">
                    <div class="rc-exc-copy">
                      <div class="rc-exc-top">
                        <strong>${esc(e.contrato)}</strong>
                        <span class="rc-pill-badge">${esc(e.fornecedor || "Fornecedor")}</span>
                        ${closing ? `<span class="rc-pill-badge is-danger">Será encerrada</span>` : ""}
                      </div>
                      <p class="rc-exc-text">${esc(e.texto_padrao || "")}</p>
                    </div>
                    <label class="rc-exc-toggle">
                      <input type="checkbox" ${closing ? "checked" : ""} ${expired || !isOwnerOfPrep || genBusy ? "disabled" : ""} onchange="window.SCONT_RACS_HUB.toggleEncerrarExcecao('${esc(e.id)}')" />
                      <span>Encerrar nesta geração</span>
                    </label>
                  </div>`;
              }).join("")}
              ${extraExcecoes.map((e) => `
                <div class="rc-exc-row is-pending-next">
                  <div class="rc-exc-copy">
                    <div class="rc-exc-top">
                      <strong>${esc(e.contrato)}</strong>
                      <span class="rc-pill-badge">${esc(e.fornecedor || "")}</span>
                      <span class="rc-pill-badge is-info">Próxima prévia</span>
                    </div>
                    <p class="rc-exc-text">${esc(e.texto_padrao || "")}</p>
                  </div>
                </div>`).join("")}
            </div>`}
        </div>

        <footer class="rc-confirm-bar">
          <div id="rc-confirm-summary" class="rc-confirm-summary tabular">${provCount} providência(s) pronta(s) · ${rc.encerrarIds.size} exceção(ões) marcada(s) para encerramento</div>
          <button type="button" id="rc-confirm-gen-btn" class="ck-btn primary rc-confirm-btn" ${expired || !isOwnerOfPrep || genBusy ? "disabled" : ""} onclick="window.SCONT_RACS_HUB.confirmAndGenerate()">
            ${ic("check-circle", 15)}
            <span>${rc.submittingGen ? "Confirmando..." : (rc.activeGenJob ? "Gerando PPTX..." : "Confirmar e Gerar PPTX")}</span>
          </button>
        </footer>
      </section>`;
  }

  function renderPendenciasItemsHTML(view) {
    if (!view.items.length) {
      return `<div class="rc-empty">Nenhuma pendência encontrada para este filtro.</div>`;
    }
    return view.items.map((item) => {
      const val = Object.prototype.hasOwnProperty.call(rc.provDrafts, item.contrato)
        ? rc.provDrafts[item.contrato]
        : item.sugestao_hub;
      const evLines = formatEvidencias(item.evidencias);
      return `
        <article class="rc-pend-card">
          <div class="rc-pend-top">
            <div class="rc-pend-title-group">
              <strong class="rc-pend-ctt tabular">${esc(item.contrato)}</strong>
              <span class="rc-pend-meta">${esc(item.fornecedor || "")}${item.fiscal ? ` · Fiscal: ${esc(item.fiscal)}` : ""}</span>
            </div>
            <div class="rc-pend-badges">
              ${item.categorias.map((c) => `<span class="rc-cat-pill is-${esc(c.key)}">${esc(c.label)}</span>`).join("")}
            </div>
          </div>
          ${item.objeto ? `<div class="rc-pend-obj">${esc(item.objeto)}</div>` : ""}
          ${evLines.length ? `
            <div class="rc-ev-list">
              ${evLines.map((ev) => `
                <span class="rc-ev-chip">
                  <strong>${esc(ev.fonte)}</strong>
                  <span>${esc(ev.cat)}: ${esc(ev.text)}</span>
                </span>`).join("")}
            </div>` : ""}
          ${item.ultima_semana ? `<div class="rc-prev-text"><strong>Semana anterior:</strong> ${esc(item.ultima_semana)}</div>` : ""}
          <div class="rc-prov-edit">
            <label class="rc-prov-lbl" for="rc-prov-${esc(item.contrato.replace(/[^a-zA-Z0-9]/g, "_"))}">Providência para a apresentação</label>
            <textarea
              id="rc-prov-${esc(item.contrato.replace(/[^a-zA-Z0-9]/g, "_"))}"
              class="rc-prov-input"
              rows="2"
              maxlength="${MAX_PROVIDENCIA_LEN}"
              data-rc-prov="${esc(item.contrato)}"
              oninput="window.SCONT_RACS_HUB.updateProvDraft(this.dataset.rcProv, this.value)"
              placeholder="Descreva a providência atual deste contrato..."
            >${esc(val || "")}</textarea>
            <div class="rc-prov-tools">
              ${item.sugestao_hub ? `<button type="button" class="rc-link-btn" data-rc-ctt="${esc(item.contrato)}" data-rc-sug="${esc(item.sugestao_hub)}" onclick="window.SCONT_RACS_HUB.resetProvDraft(this.dataset.rcCtt, this.dataset.rcSug)">Restaurar sugestão</button>` : ""}
              <button type="button" class="rc-link-btn" data-rc-ctt="${esc(item.contrato)}" onclick="window.SCONT_RACS_HUB.clearProvDraft(this.dataset.rcCtt)">Limpar</button>
            </div>
          </div>
        </article>`;
    }).join("");
  }

  function renderNewExcecaoFormHTML() {
    return `
      <form class="rc-exc-form" onsubmit="window.SCONT_RACS_HUB.submitNewExcecao(event)">
        <div class="rc-exc-form-grid">
          <label class="rc-field">
            <span>Contrato</span>
            <input type="text" required placeholder="Ex.: 056/BASM/2024" value="${esc(rc.newExcecao.contrato)}" oninput="window.SCONT_RACS_HUB.updateNewExcecaoField('contrato', this.value)" />
          </label>
          <label class="rc-field">
            <span>Fornecedor</span>
            <input type="text" required placeholder="Razão social ou entidade" value="${esc(rc.newExcecao.fornecedor)}" oninput="window.SCONT_RACS_HUB.updateNewExcecaoField('fornecedor', this.value)" />
          </label>
          <label class="rc-field">
            <span>Tipo</span>
            <select onchange="window.SCONT_RACS_HUB.updateNewExcecaoField('tipo', this.value)">
              ${EXCECAO_TIPOS.map((t) => `<option value="${esc(t.id)}" ${rc.newExcecao.tipo === t.id ? "selected" : ""}>${esc(t.label)}</option>`).join("")}
            </select>
          </label>
        </div>
        <label class="rc-field">
          <span>Texto padrão institucional</span>
          <textarea rows="2" required maxlength="1000" placeholder="Texto que aparecerá na RACS enquanto a exceção estiver ativa..." oninput="window.SCONT_RACS_HUB.updateNewExcecaoField('texto_padrao', this.value)">${esc(rc.newExcecao.texto_padrao)}</textarea>
        </label>
        ${rc.excecaoError ? `<div class="rc-alert is-danger">${ic("alert-circle", 14)}<span>${esc(rc.excecaoError)}</span></div>` : ""}
        <div class="rc-exc-form-foot">
          <button type="button" class="ck-btn quiet" onclick="window.SCONT_RACS_HUB.toggleNewExcecaoForm()">Cancelar</button>
          <button type="submit" class="ck-btn primary" ${rc.excecaoBusy ? "disabled" : ""}>${rc.excecaoBusy ? "Salvando..." : "Salvar exceção"}</button>
        </div>
      </form>`;
  }

  function rerenderIfActive() {
    if (!isRacsTab()) return;
    const container = document.getElementById("app-content");
    if (!container) return;
    const scroller = container.querySelector(".rc-scroll");
    const prevTop = scroller ? scroller.scrollTop : 0;
    container.innerHTML = `<div class="sg-viewport-shell">${render()}</div>`;
    const nextScroller = container.querySelector(".rc-scroll");
    if (nextScroller && prevTop > 0) nextScroller.scrollTop = prevTop;
    requestAnimationFrame(() => syncReasoningMounts());
  }

  function resetToHome() {
    rc.pendFilter = "all";
    rc.pendQuery = "";
    rc.confirmDiscardPrep = false;
  }

  function dismissDone() {
    rc.lastCompletedGen = null;
    rerenderIfActive();
  }

  function teardown() {
    stopCountdownTimer();
    destroyReasoningCtrls();
    if (rc.reloadTimer) { clearTimeout(rc.reloadTimer); rc.reloadTimer = null; }
    if (rc.channel && sb()) {
      try { sb().removeChannel(rc.channel); } catch (_) {}
      rc.channel = null;
    }
    const btn = document.querySelector('.tab-btn[data-tab="racs_hub"]');
    if (btn) btn.remove();
    const inner = document.querySelector(".tab-bar-inner");
    if (inner) inner.classList.remove("has-racs-hub");
  }

  async function init() {
    ensureTabMounted();
    subscribe();
    await loadAll(true);
  }

  window.SCONT_RACS_HUB = {
    init,
    refresh: () => loadAll(false),
    teardown,
    ensureTabMounted,
    resetToHome,
    render,
    renderOverviewShortcut,
    openHub,
    downloadSnapshotPptx,
    downloadLatestGenPptx,
    downloadPreviewExcel,
    toggleHistory,
    toggleWizard,
    setWizardOrigem,
    toggleWizardOpt,
    requestDiscardPrep,
    cancelDiscardPrep,
    startPrepare,
    setPendFilter,
    setPendQuery,
    updateProvDraft,
    resetProvDraft,
    clearProvDraft,
    toggleEncerrarExcecao,
    toggleNewExcecaoForm,
    updateNewExcecaoField,
    submitNewExcecao,
    confirmAndGenerate,
    dismissDone,
    onJobUpdate,
    onLogInsert,
    getSnapshots: () => rc.snapshots.slice(),
    getActivePrep: () => rc.activePrepJob,
  };
})();
