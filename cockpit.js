(() => {
  "use strict";
  const OWNER_UUID = "6558cd89-1da1-4869-bd12-976fbd5f5db7";
  const STALE_SEC = 120;
  const AUTH_CMD = "python3 ~/siloms-agent/siloms_cli.py auth";

  const cs = {
    authorized: false, userId: null, agent: null, jobs: [], logs: [], inbox: [],
    form: { rotina: "todas", limit: "", despacho: "", headless: true },
    inboxFilter: "all", logFilter: "all", logJobId: null, selectedIdsByJob: {},
    drawerOpen: false, cmdOpen: false, cmdQuery: "", cmdIndex: 0,
    channel: null, pollTimer: null, tickTimer: null, keyBound: false, busy: false,
  };

  const host = () => window.SCONT_COCKPIT_HOST || {};
  const sb = () => host().sb;
  const toast = (m) => host().showToast && host().showToast(m);
  const esc = (v) => host().esc ? host().esc(String(v ?? "")) : String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const fmtDate = (iso) => !iso ? "—" : (host().fmtDateTimeBR ? host().fmtDateTimeBR(iso) : new Date(iso).toLocaleString("pt-BR"));

  function relAge(iso) {
    if (!iso) return "sem registro";
    const s = Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 1000));
    if (s < 60) return `há ${s}s`;
    if (s < 3600) return `há ${Math.floor(s / 60)} min`;
    if (s < 86400) return `há ${Math.floor(s / 3600)}h`;
    return `há ${Math.floor(s / 86400)}d`;
  }

  function minsLeft(iso) { return iso ? Math.max(0, Math.ceil((new Date(iso).getTime() - Date.now()) / 60000)) : null; }

  function agentStatus() {
    const a = cs.agent;
    if (!a || !a.last_heartbeat_at) return { code: "offline", label: "Fora do ar" };
    if ((Date.now() - new Date(a.last_heartbeat_at).getTime()) / 1000 > STALE_SEC) return { code: "offline", label: "Sem resposta" };
    const m = { online: "Pronta para operar", busy: "Trabalhando agora", waiting_auth: "Aguardando login no iMac", error: "Atenção necessária", offline: "Fora do ar" };
    return { code: a.status || "online", label: m[a.status] || "Pronta" };
  }

  function stLabel(s) {
    return ({ pending: "Na fila", claimed: "Iniciando", running: "Em andamento", awaiting_approval: "Aguardando sua aprovação", approved: "Aprovado", completed: "Concluído", failed: "Não concluído", cancelled: "Cancelado", expired: "Prévia expirada" })[s] || s || "—";
  }

  function jobTitle(j) {
    const rot = ({ todas: "Todas as rotinas", remessa: "Remessa inicial", autuacao: "Autuação ACI-2" })[j.params?.rotina] || "";
    const suf = rot ? ` · ${rot}` : "";
    if (j.plugin === "siloms") {
      if (j.action === "run" && j.mode === "dry_run") return `SILOMS · Verificação prévia${suf}`;
      if (j.action === "run" && j.mode === "execute") return `SILOMS · Envio autorizado${suf}`;
      if (j.action === "forward") return `SILOMS · Encaminhamento${suf}`;
      if (j.action === "scan") return `SILOMS · Consulta rápida da caixa${suf}`;
      if (j.action === "auth") return "SILOMS · Renovação de login no iMac";
      if (j.action === "session_check") return "SILOMS · Verificação de sessão";
    }
    if (j.plugin === "collector") return "Painel SCONT · Atualização da seção";
    if (j.plugin === "system" && j.action === "ping") return "Estação da Base · Teste de conexão";
    if (j.plugin === "system" && j.action === "self_update") return "Estação da Base · Atualização do agente";
    return `${(j.plugin || "").toUpperCase()} · ${j.action || ""}`;
  }

  function diagnoseError(raw) {
    const t = String(raw || ""), low = t.toLowerCase();
    if (!t) return null;
    if (low.includes("siloms_cli.py auth") || (low.includes("sess") && (low.includes("expir") || low.includes("ausente") || low.includes("login")))) {
      return { level: "warn", title: "Sessão do SILOMS expirada", cause: "O login salvo no iMac perdeu a validade e precisa ser renovado.", fix: "Clique em \"Abrir login no iMac\" quando estiver na frente do computador da base, faça login no SILOMS e feche a janela.", action: "siloms_auth" };
    }
    if (low.includes("executable doesn't exist") || low.includes("playwright")) {
      return { level: "error", title: "Navegador de automação indisponível", cause: "O agente tentou abrir um navegador ausente no ambiente Python.", fix: "Este ajuste já foi aplicado no iMac. Se voltar a acontecer, rode 'python3 -m playwright install chromium' no Terminal da base.", action: null };
    }
    if (low.includes("407") || low.includes("proxy")) {
      return { level: "error", title: "Proxy da INTRAER bloqueou a conexão", cause: "As credenciais do proxy (HTTP 407) não foram aceitas.", fix: "Atualize a senha do proxy no Chaves do macOS (item 'intraer_proxy_url') e reinicie o agente.", action: null };
    }
    if (low.includes("timeout") || low.includes("timed out") || low.includes("tempo esgotado")) {
      return { level: "warn", title: "O SILOMS demorou além do esperado", cause: "Lentidão temporária na INTRAER ou no servidor do SILOMS.", fix: "Aguarde alguns instantes e tente novamente.", action: null };
    }
    if (low.includes("--execute")) {
      return { level: "warn", title: "Registro de versão anterior do agente", cause: "Tentativa feita antes do ajuste de simulação.", fix: "Basta rodar uma nova verificação agora.", action: null };
    }
    return { level: "error", title: "A operação não pôde ser concluída", cause: t.length > 220 ? `${t.slice(0, 220)}…` : t, fix: "Abra os detalhes técnicos para inspecionar a mensagem completa do sistema.", action: null };
  }

  function updateTabDot() {
    const dot = document.getElementById("ck-tab-dot");
    if (!dot) return;
    const st = agentStatus();
    dot.className = `cockpit-tab-dot ${st.code}`;
    dot.title = `Estação da Base: ${st.label}`;
  }

  function ensureTabMounted() {
    const inner = document.querySelector(".tab-bar-inner");
    if (!inner) return;
    inner.classList.add("has-cockpit");
    let btn = inner.querySelector('.tab-btn[data-tab="cockpit"]');
    if (!btn) {
      btn = document.createElement("button");
      btn.type = "button";
      btn.className = "tab-btn cockpit-tab-btn";
      btn.dataset.tab = "cockpit";
      btn.setAttribute("onclick", "switchTab('cockpit')");
      btn.innerHTML = `<span class="cockpit-tab-dot offline" id="ck-tab-dot"></span><svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3l8 4v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V7l8-4z"/><path d="M9 12l2 2 4-4"/></svg><span>Cabine</span>`;
      inner.appendChild(btn);
    }
    if (host().ui) btn.classList.toggle("active", host().ui.tab === "cockpit");
    updateTabDot();
  }

  function ensureOverlays() {
    if (!document.getElementById("ck-drawer-backdrop")) {
      const dr = document.createElement("div");
      dr.id = "ck-drawer-backdrop";
      dr.className = "ck-drawer-backdrop";
      dr.addEventListener("click", (e) => { if (e.target === dr) closeDrawer(); });
      dr.innerHTML = `<div class="ck-drawer-panel" role="dialog"><div class="ck-drawer-head"><div><div class="ck-card-title">Detalhes técnicos &amp; Histórico</div><div class="ck-hint" id="ck-drawer-sub">Registros da estação da base</div></div><div style="display:flex;gap:6px;align-items:center;"><button type="button" class="ck-pill-btn" id="ck-dr-ref">Atualizar</button><button type="button" class="close-circle" id="ck-dr-cls" aria-label="Fechar">✕</button></div></div><div style="padding:10px 16px 0;display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;"><div class="ck-seg" id="ck-log-filters"><button type="button" class="ck-seg-btn active" data-level="all">Todos</button><button type="button" class="ck-seg-btn" data-level="info">Info</button><button type="button" class="ck-seg-btn" data-level="warn">Alertas</button><button type="button" class="ck-seg-btn" data-level="error">Erros</button></div><button type="button" class="ck-pill-btn" id="ck-log-clear-job" style="display:none;height:26px;font-size:11px;">Ver todos</button></div><div class="ck-drawer-body" id="ck-drawer-body"></div></div>`;
      document.body.appendChild(dr);
      dr.querySelector("#ck-dr-cls").onclick = closeDrawer;
      dr.querySelector("#ck-dr-ref").onclick = () => refresh(false);
      dr.querySelector("#ck-log-clear-job").onclick = () => { cs.logJobId = null; renderDrawer(); };
      dr.querySelector("#ck-log-filters").onclick = (e) => { const b = e.target.closest("[data-level]"); if (b) { cs.logFilter = b.dataset.level; renderDrawer(); } };
    }
    if (!document.getElementById("ck-cmd-backdrop")) {
      const cmd = document.createElement("div");
      cmd.id = "ck-cmd-backdrop";
      cmd.className = "ck-cmd-backdrop";
      cmd.addEventListener("click", (e) => { if (e.target === cmd) closeCmd(); });
      cmd.innerHTML = `<div class="ck-cmd-box" role="dialog"><input id="ck-cmd-input" class="ck-cmd-input" type="text" placeholder="O que deseja fazer? (ex.: verificar remessa, renovar login, atualizar painel)..." autocomplete="off" /><div id="ck-cmd-list" class="ck-cmd-list"></div></div>`;
      document.body.appendChild(cmd);
      const inp = cmd.querySelector("#ck-cmd-input");
      inp.oninput = () => { cs.cmdQuery = inp.value; cs.cmdIndex = 0; renderCmdList(); };
      inp.onkeydown = (e) => {
        const items = filteredCmds();
        if (e.key === "ArrowDown") { e.preventDefault(); cs.cmdIndex = Math.min(items.length - 1, cs.cmdIndex + 1); renderCmdList(); }
        else if (e.key === "ArrowUp") { e.preventDefault(); cs.cmdIndex = Math.max(0, cs.cmdIndex - 1); renderCmdList(); }
        else if (e.key === "Enter" && items[cs.cmdIndex]) { e.preventDefault(); const fn = items[cs.cmdIndex].run; closeCmd(); fn(); }
        else if (e.key === "Escape") { e.preventDefault(); closeCmd(); }
      };
      cmd.querySelector("#ck-cmd-list").onclick = (e) => {
        const b = e.target.closest("[data-cmd-idx]");
        if (!b) return;
        const item = filteredCmds()[Number(b.dataset.cmdIdx)];
        if (item) { closeCmd(); item.run(); }
      };
    }
  }

  function cmdItems() {
    return [
      { label: "Verificar e preparar envio · Todas as rotinas", cat: "SILOMS", run: () => enqueueJob("siloms", "run", "dry_run", { rotina: "todas", headless: cs.form.headless }) },
      { label: "Verificar e preparar envio · Remessa inicial", cat: "SILOMS", run: () => enqueueJob("siloms", "run", "dry_run", { rotina: "remessa", headless: cs.form.headless }) },
      { label: "Verificar e preparar envio · Autuação ACI-2", cat: "SILOMS", run: () => enqueueJob("siloms", "run", "dry_run", { rotina: "autuacao", headless: cs.form.headless }) },
      { label: "Abrir login do SILOMS no iMac", cat: "SILOMS", run: () => enqueueJob("siloms", "auth", "read_only", {}) },
      { label: "Atualizar painel da seção agora", cat: "Painel", run: () => enqueueJob("collector", "sync", "read_only", {}) },
      { label: "Testar conexão com a estação da base", cat: "Estação", run: () => enqueueJob("system", "ping", "read_only", {}) },
      { label: "Abrir detalhes técnicos e histórico", cat: "Diagnóstico", run: () => openDrawer(null) },
      { label: "Ir para Visão Geral", cat: "Navegação", run: () => host().switchTab("overview") },
      { label: "Ir para Quadro Kanban", cat: "Navegação", run: () => host().switchTab("kanban") },
    ];
  }

  function filteredCmds() { const q = cs.cmdQuery.trim().toLowerCase(); return q ? cmdItems().filter((i) => `${i.label} ${i.cat}`.toLowerCase().includes(q)) : cmdItems(); }

  function renderCmdList() {
    const list = document.getElementById("ck-cmd-list");
    if (!list) return;
    const items = filteredCmds();
    list.innerHTML = items.length
      ? items.map((it, idx) => `<button type="button" class="ck-cmd-item ${idx === cs.cmdIndex ? "selected" : ""}" data-cmd-idx="${idx}"><span>${esc(it.label)}</span><span class="ck-cmd-cat">${esc(it.cat)}</span></button>`).join("")
      : `<div class="ck-empty" style="margin:8px;">Nenhum atalho encontrado.</div>`;
  }

  function openCmd() {
    if (!cs.authorized) return;
    ensureOverlays();
    cs.cmdOpen = true; cs.cmdQuery = ""; cs.cmdIndex = 0;
    const el = document.getElementById("ck-cmd-backdrop"), inp = document.getElementById("ck-cmd-input");
    if (el) el.classList.add("open");
    if (inp) { inp.value = ""; renderCmdList(); requestAnimationFrame(() => inp.focus()); }
  }
  function closeCmd() { cs.cmdOpen = false; const el = document.getElementById("ck-cmd-backdrop"); if (el) el.classList.remove("open"); }

  function openDrawer(jobId) {
    if (!cs.authorized) return;
    ensureOverlays();
    cs.drawerOpen = true; cs.logJobId = jobId || null;
    const el = document.getElementById("ck-drawer-backdrop");
    if (el) el.classList.add("open");
    renderDrawer();
  }
  function closeDrawer() { cs.drawerOpen = false; const el = document.getElementById("ck-drawer-backdrop"); if (el) el.classList.remove("open"); }

  function renderDrawer() {
    const body = document.getElementById("ck-drawer-body");
    if (!body) return;
    document.querySelectorAll("#ck-log-filters .ck-seg-btn").forEach((b) => b.classList.toggle("active", b.dataset.level === cs.logFilter));
    const clr = document.getElementById("ck-log-clear-job");
    if (clr) clr.style.display = cs.logJobId ? "inline-flex" : "none";
    const sub = document.getElementById("ck-drawer-sub");
    if (sub) sub.textContent = cs.logJobId ? `Detalhes da operação ${cs.logJobId.slice(0, 8)}` : "Registros técnicos em tempo real da estação";
    let list = cs.logs.slice();
    if (cs.logJobId) list = list.filter((l) => l.job_id === cs.logJobId);
    if (cs.logFilter !== "all") list = list.filter((l) => l.level === cs.logFilter);
    body.innerHTML = list.length
      ? list.map((l) => `<div class="ck-log-line ${esc(l.level)}"><div class="ck-log-meta"><span>${esc((l.plugin || "estação").toUpperCase())} · ${esc((l.level || "info").toUpperCase())}</span><span class="tabular">${esc(fmtDate(l.created_at))}</span></div><div class="ck-log-msg">${esc(l.message)}</div></div>`).join("")
      : `<div class="ck-empty">Sem registros técnicos para este filtro.</div>`;
  }

  function bindKeys() {
    if (cs.keyBound) return;
    cs.keyBound = true;
    document.addEventListener("keydown", (e) => {
      if (!cs.authorized) return;
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") { e.preventDefault(); cs.cmdOpen ? closeCmd() : openCmd(); }
      else if (e.key === "Escape") { if (cs.cmdOpen) closeCmd(); else if (cs.drawerOpen) closeDrawer(); }
    });
  }

  async function refresh(silent = true) {
    if (!cs.authorized || !sb()) return;
    try {
      const [a, j, l, i] = await Promise.all([
        sb().from("cockpit_agent_status").select("*").order("last_heartbeat_at", { ascending: false }).limit(1),
        sb().from("cockpit_jobs").select("*").order("created_at", { ascending: false }).limit(20),
        sb().from("cockpit_logs").select("*").order("created_at", { ascending: false }).limit(80),
        sb().from("cockpit_inbox").select("*").order("received_at", { ascending: false, nullsFirst: false }).limit(40),
      ]);
      if (!a.error) cs.agent = (a.data && a.data[0]) || null;
      if (!j.error) cs.jobs = j.data || [];
      if (!l.error) cs.logs = l.data || [];
      if (!i.error) cs.inbox = i.data || [];
      cs.jobs.forEach((job) => {
        if (job.status === "awaiting_approval" && Array.isArray(job.preview_items) && !cs.selectedIdsByJob[job.id]) {
          cs.selectedIdsByJob[job.id] = new Set(job.preview_items.map((x) => String(x.doc_id || x.nr_documento || "")).filter(Boolean));
        }
      });
      updateTabDot();
      if (cs.drawerOpen) renderDrawer();
      rerender();
      if (!silent) toast("Cabine atualizada");
    } catch (err) {
      if (!silent) toast("Não foi possível atualizar a Cabine");
      console.error("[cockpit]", err);
    }
  }

  function rerender() {
    if (host().ui?.tab !== "cockpit") return;
    const c = document.getElementById("app-content");
    if (!c) return;
    const s = c.querySelector(".scroll-view"), top = s ? s.scrollTop : 0;
    c.innerHTML = `<div class="scroll-view"><div class="view-inner">${render()}</div></div>`;
    afterRender();
    const s2 = c.querySelector(".scroll-view");
    if (s2 && top > 0) s2.scrollTop = top;
  }

  function subscribe() {
    if (cs.channel || !sb()) return;
    cs.channel = sb().channel("cockpit-live")
      .on("postgres_changes", { event: "*", schema: "public", table: "cockpit_agent_status" }, () => refresh(true))
      .on("postgres_changes", { event: "*", schema: "public", table: "cockpit_jobs" }, () => refresh(true))
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "cockpit_logs" }, () => refresh(true))
      .on("postgres_changes", { event: "*", schema: "public", table: "cockpit_inbox" }, () => refresh(true))
      .subscribe();
    if (!cs.pollTimer) cs.pollTimer = setInterval(() => { if (cs.authorized && !document.hidden && (host().ui?.tab === "cockpit" || cs.drawerOpen)) refresh(true); }, 8000);
    if (!cs.tickTimer) cs.tickTimer = setInterval(updateTabDot, 15000);
  }

  async function enqueueJob(plugin, action, mode, params) {
    if (!cs.authorized || cs.busy) return;
    if (mode === "execute") { toast("Envio direto bloqueado: faça a verificação prévia primeiro."); return; }
    cs.busy = true;
    try {
      const { error } = await sb().from("cockpit_jobs").insert({ created_by: cs.userId, plugin, action, mode, params: params || {} });
      if (error) throw error;
      toast("Solicitação enviada para a estação da base");
      await refresh(true);
    } catch (err) { toast(`Não foi possível enviar: ${err.message || err}`); }
    finally { cs.busy = false; }
  }

  async function approveJob(jobId) {
    if (!cs.authorized || cs.busy) return;
    const selected = Array.from(cs.selectedIdsByJob[jobId] || []);
    if (!selected.length) { toast("Marque pelo menos um processo antes de confirmar."); return; }
    if (!window.confirm(`Confirmar envio REAL no SILOMS para ${selected.length} processo(s)?`)) return;
    cs.busy = true;
    try {
      const { error } = await sb().rpc("cockpit_approve_and_enqueue_execute", { p_dry_run_job_id: jobId, p_selected_ids: selected });
      if (error) throw error;
      toast(`Autorizado! Enviando ${selected.length} processo(s) no SILOMS.`);
      await refresh(true);
    } catch (err) { toast(`Não foi possível aprovar: ${err.message || err}`); }
    finally { cs.busy = false; }
  }

  async function cancelJob(jobId) {
    if (!cs.authorized || cs.busy) return;
    cs.busy = true;
    try {
      const { error } = await sb().rpc("cockpit_cancel_job", { p_job_id: jobId });
      if (error) throw error;
      toast("Operação cancelada.");
      await refresh(true);
    } catch (err) { toast(`Não foi possível cancelar: ${err.message || err}`); }
    finally { cs.busy = false; }
  }

  function renderDiagnosticBanner(a, st, sh) {
    let diag = null;
    if (st.code === "offline") {
      diag = { level: "error", title: "Estação da base está fora do ar", cause: "O iMac não envia sinal há mais de 2 minutos.", fix: "Verifique se o iMac está ligado na INTRAER ou se o serviço do agente está ativo no Terminal.", action: null };
    } else if (a?.last_error) {
      diag = diagnoseError(a.last_error);
    } else if (sh && sh.session_exists === false) {
      diag = diagnoseError("sessao ausente");
    }
    if (!diag) return "";
    return `<section class="ck-diag ${diag.level === "warn" ? "warn" : ""}">
      <div class="ck-diag-title"><span>${diag.level === "warn" ? "⚠️" : "⛔"}</span><span>${esc(diag.title)}</span></div>
      <div class="ck-diag-body"><strong>O que aconteceu:</strong> ${esc(diag.cause)}<br><strong>Como resolver:</strong> ${esc(diag.fix)}</div>
      <div class="ck-actions">
        ${diag.action === "siloms_auth" ? `<button type="button" class="ck-pill-btn primary" data-ck-action="siloms_auth">Abrir login no iMac</button><button type="button" class="ck-pill-btn" data-ck-action="copy_auth">Copiar comando</button>` : ""}
        <button type="button" class="ck-pill-btn" data-ck-action="open_logs">Detalhes técnicos</button>
      </div>
    </section>`;
  }

  function render() {
    const a = cs.agent, st = agentStatus();
    const sh = a?.session_health?.siloms || {}, pl = a?.plugins || {};
    const sessText = !sh.session_exists ? "Expirada ou ausente" : (sh.session_age_hours < 1 ? "Ativa (recente)" : `Salva há ${sh.session_age_hours}h`);
    const waiting = cs.jobs.filter((j) => j.status === "awaiting_approval");
    const inboxList = cs.inboxFilter === "all" ? cs.inbox : cs.inbox.filter((x) => x.source === cs.inboxFilter);

    return `<div class="ck-wrap" id="ck-root">
      <div class="ck-head">
        <div class="ck-title-group">
          <h2 class="ck-title">Cabine do Oficial</h2>
          <div class="ck-subtitle">Operações exclusivas da Chefia · Simulação segura e acompanhamento</div>
        </div>
        <div class="ck-head-actions">
          <button type="button" class="ck-pill-btn" data-ck-action="open_cmd">Atalhos <span class="ck-kbd">⌘K</span></button>
          <button type="button" class="ck-pill-btn" data-ck-action="refresh">Atualizar</button>
        </div>
      </div>

      ${renderDiagnosticBanner(a, st, sh)}

      <div class="ck-grid">
        <section class="ck-card">
          <div class="ck-card-head">
            <div class="ck-card-title">Estação da Base (INTRAER)</div>
            <span class="ck-status-pill ${esc(st.code)}"><span class="ck-dot"></span>${esc(st.label)}</span>
          </div>
          <div class="ck-telemetry-grid" style="grid-template-columns:repeat(2,minmax(0,1fr));">
            <div class="ck-metric"><div class="ck-metric-label">Último sinal</div><div class="ck-metric-value tabular">${esc(relAge(a?.last_heartbeat_at))}</div></div>
            <div class="ck-metric"><div class="ck-metric-label">Login SILOMS</div><div class="ck-metric-value">${esc(sessText)}</div></div>
          </div>
          <div class="ck-plugins-row">
            <span class="ck-plugin-chip"><span class="ck-dot" style="color:${pl.siloms?.enabled ? "var(--green)" : "var(--red)"};"></span>SILOMS</span>
            <span class="ck-plugin-chip"><span class="ck-dot" style="color:${pl.collector?.enabled ? "var(--green)" : "var(--red)"};"></span>Coletor do Painel</span>
            <span class="ck-plugin-chip future">SIGADAER · Fase 2</span>
            <span class="ck-plugin-chip future">Zimbra · Fase 4</span>
          </div>
          <div class="ck-actions">
            <button type="button" class="ck-pill-btn" data-ck-action="siloms_auth">Renovar login SILOMS</button>
            <button type="button" class="ck-pill-btn" data-ck-action="open_logs">Detalhes técnicos</button>
          </div>
          <details class="ck-details">
            <summary>Manutenção da estação</summary>
            <div class="ck-details-body">
              <div class="ck-hint">${esc(a?.os_version || "macOS Ventura")} · ${esc(a?.agent_id || "imac-basm-intraer")}</div>
              <div class="ck-actions">
                <button type="button" class="ck-pill-btn" data-ck-action="ping">Testar conexão</button>
                <button type="button" class="ck-pill-btn" data-ck-action="session_check">Checar sessão</button>
                <button type="button" class="ck-pill-btn" data-ck-action="self_update">Atualizar agente</button>
              </div>
            </div>
          </details>
        </section>

        <section class="ck-card">
          <div class="ck-card-head">
            <div class="ck-card-title">Despacho Assistido no SILOMS</div>
            <span class="ck-badge">Revisão obrigatória</span>
          </div>
          <div class="ck-steps">
            <span class="ck-step-chip">1. Verificar caixa sem alterar</span>
            <span class="ck-step-chip">2. Revisar e aprovar</span>
            <span class="ck-step-chip">3. Enviar no SILOMS</span>
          </div>
          <div class="ck-field">
            <label class="ck-label" for="ck-rotina">O que verificar agora?</label>
            <select id="ck-rotina" class="ck-select">
              <option value="todas" ${cs.form.rotina === "todas" ? "selected" : ""}>Todas as rotinas (Remessa + Autuação)</option>
              <option value="remessa" ${cs.form.rotina === "remessa" ? "selected" : ""}>Remessa inicial de empenhos</option>
              <option value="autuacao" ${cs.form.rotina === "autuacao" ? "selected" : ""}>Retorno para Autuação (ACI-2)</option>
            </select>
          </div>
          <div class="ck-actions">
            <button type="button" class="ck-pill-btn primary" data-ck-action="siloms_run_dry">Verificar e preparar envio</button>
            <button type="button" class="ck-pill-btn" data-ck-action="collector_sync">Atualizar painel da seção</button>
          </div>
          <details class="ck-details">
            <summary>Opções avançadas</summary>
            <div class="ck-details-body">
              <div class="ck-form-row cols-2">
                <div class="ck-field"><label class="ck-label" for="ck-limit">Limitar quantidade</label><input id="ck-limit" class="ck-input tabular" type="number" min="1" max="50" placeholder="Sem limite" value="${esc(cs.form.limit)}" /></div>
                <div class="ck-field"><label class="ck-label">&nbsp;</label><label class="ck-check-inline"><input id="ck-headless" type="checkbox" ${cs.form.headless ? "checked" : ""} style="accent-color:var(--accent);" /><span>Rodar em segundo plano</span></label></div>
              </div>
              <div class="ck-field"><label class="ck-label" for="ck-despacho">Despacho personalizado (opcional)</label><input id="ck-despacho" class="ck-input" type="text" placeholder="Em branco = usa o texto padrão da rotina" value="${esc(cs.form.despacho)}" /></div>
              <div class="ck-actions"><button type="button" class="ck-pill-btn" data-ck-action="siloms_scan">Apenas consultar caixa (sem preparar envio)</button></div>
            </div>
          </details>
        </section>

        ${waiting.map((job) => {
          const items = Array.isArray(job.preview_items) ? job.preview_items : [];
          const alerts = Array.isArray(job.preview_summary?.alertas) ? job.preview_summary.alertas : [];
          const sel = cs.selectedIdsByJob[job.id] || new Set();
          const mins = minsLeft(job.expires_at);
          return `<section class="ck-card ck-approval-card ck-span-2">
            <div class="ck-card-head">
              <div><div class="ck-card-title">Revisão antes de enviar · ${esc(jobTitle(job))}</div><div class="ck-hint tabular">${items.length} processo(s) prontos · ${sel.size} marcado(s)${mins !== null ? ` · prévia válida por ${mins} min` : ""}</div></div>
              <div class="ck-actions"><button type="button" class="ck-pill-btn" data-ck-toggle-all="${esc(job.id)}" data-ck-mode="all">Marcar todos</button><button type="button" class="ck-pill-btn" data-ck-toggle-all="${esc(job.id)}" data-ck-mode="none">Desmarcar</button></div>
            </div>
            ${alerts.length ? `<div class="ck-alert-box">${alerts.length} processo(s) ficaram de fora por ausência de e-mail cadastrado. Consulte os detalhes técnicos se quiser conferir.</div>` : ""}
            <div class="ck-preview-list">${items.map((it) => {
              const id = String(it.doc_id || it.nr_documento || "");
              return `<label class="ck-preview-item"><input type="checkbox" data-ck-item-job="${esc(job.id)}" data-ck-item-id="${esc(id)}" ${sel.has(id) ? "checked" : ""} /><div class="ck-item-main"><div class="ck-item-top"><span class="ck-item-doc tabular">${esc(id || "sem-id")}</span>${it.pag ? `<span class="ck-badge tabular">PAG ${esc(it.pag)}</span>` : ""}${it.rotina ? `<span class="ck-badge">${esc(it.rotina)}</span>` : ""}</div>${it.assunto ? `<div class="ck-item-sub">${esc(it.assunto)}</div>` : ""}<div class="ck-item-meta">${it.etapa_anterior ? `${esc(it.etapa_anterior)} → ` : ""}${esc(it.etapa_atual || "")}${it.despacho ? ` · Despacho: “${esc(it.despacho)}”` : ""}</div></div></label>`;
            }).join("")}</div>
            <div class="ck-actions">
              <button type="button" class="ck-pill-btn primary" data-ck-approve="${esc(job.id)}">Confirmar envio de ${sel.size} processo(s)</button>
              <button type="button" class="ck-pill-btn danger" data-ck-cancel="${esc(job.id)}">Descartar prévia</button>
              <button type="button" class="ck-pill-btn" data-ck-logs="${esc(job.id)}">Detalhes técnicos</button>
            </div>
          </section>`;
        }).join("")}

        <section class="ck-card ck-span-2">
          <div class="ck-card-head">
            <div class="ck-card-title">Mesa de Triagem Unificada</div>
            <div class="ck-seg">${[["all", "Todos"], ["sigadaer", "SIGADAER"], ["zimbra", "Zimbra"], ["siloms", "SILOMS"]].map(([k, l]) => `<button type="button" class="ck-seg-btn ${cs.inboxFilter === k ? "active" : ""}" data-ck-inbox="${k}">${l}</button>`).join("")}</div>
          </div>
          ${!inboxList.length ? `<div class="ck-empty">Tudo em dia. Na Fase 2, os ofícios recebidos no SIGADAER aparecerão aqui resumidos em 3 pontos com prazo e prioridade.</div>` : `<div class="ck-preview-list">${inboxList.map((it) => `<div class="ck-preview-item" style="cursor:default;"><div class="ck-item-main"><div class="ck-item-top"><span class="ck-badge ${esc((it.priority || "P3").toLowerCase())}">${esc(it.priority || "P3")}</span><span class="ck-badge">${esc((it.source || "").toUpperCase())}</span><span class="ck-item-doc">${esc(it.title)}</span></div><div class="ck-item-meta">${esc(it.sender || "")}${it.due_date ? ` · Prazo ${esc(it.due_date)}` : ""}</div></div></div>`).join("")}</div>`}
        </section>

        <section class="ck-card ck-span-2">
          <div class="ck-card-head"><div class="ck-card-title">Atividade Recente</div><button type="button" class="ck-pill-btn" data-ck-action="open_logs">Detalhes técnicos</button></div>
          ${!cs.jobs.length ? `<div class="ck-empty">Nenhuma operação registrada ainda.</div>` : `<div class="ck-job-list">${cs.jobs.slice(0, 8).map((j) => {
            const cnt = j.mode === "execute" ? (Array.isArray(j.result_items) ? j.result_items.length : 0) : (Array.isArray(j.preview_items) ? j.preview_items.length : 0);
            const canC = j.status === "pending" || j.status === "awaiting_approval";
            const d = j.error_message ? diagnoseError(j.error_message) : null;
            return `<div class="ck-job-row">
              <div class="ck-job-info">
                <div class="ck-job-title">${esc(jobTitle(j))}</div>
                <div class="ck-job-meta tabular">${esc(fmtDate(j.created_at))}${cnt ? ` · ${cnt} processo(s)` : ""}</div>
                ${d ? `<div class="ck-diag-mini"><strong>${esc(d.title)}</strong><span>${esc(d.fix)}</span></div>` : ""}
              </div>
              <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
                <span class="ck-status-pill ${esc(j.status)}">${esc(stLabel(j.status))}</span>
                ${canC ? `<button type="button" class="ck-pill-btn danger" style="height:26px;padding:0 9px;font-size:11px;" data-ck-cancel="${esc(j.id)}">Cancelar</button>` : ""}
                <button type="button" class="ck-pill-btn" style="height:26px;padding:0 9px;font-size:11px;" data-ck-logs="${esc(j.id)}">Detalhes</button>
              </div>
            </div>`;
          }).join("")}</div>`}
        </section>
      </div>
    </div>`;
  }

  function afterRender() {
    const root = document.getElementById("ck-root");
    if (!root) return;
    const bind = (sel, ev, fn) => { const el = root.querySelector(sel); if (el) el.addEventListener(ev, fn); };
    bind("#ck-rotina", "change", (e) => (cs.form.rotina = e.target.value));
    bind("#ck-limit", "input", (e) => (cs.form.limit = e.target.value));
    bind("#ck-headless", "change", (e) => (cs.form.headless = e.target.checked));
    bind("#ck-despacho", "input", (e) => (cs.form.despacho = e.target.value));

    root.onclick = (e) => {
      const a = e.target.closest("[data-ck-action]");
      if (a) {
        const k = a.dataset.ckAction;
        if (k === "open_cmd") openCmd();
        else if (k === "open_logs") openDrawer(null);
        else if (k === "refresh") refresh(false);
        else if (k === "ping") enqueueJob("system", "ping", "read_only", {});
        else if (k === "session_check") enqueueJob("siloms", "session_check", "read_only", {});
        else if (k === "self_update") enqueueJob("system", "self_update", "read_only", {});
        else if (k === "siloms_auth") enqueueJob("siloms", "auth", "read_only", {});
        else if (k === "copy_auth") { navigator.clipboard?.writeText(AUTH_CMD); toast("Comando copiado"); }
        else if (k === "collector_sync") enqueueJob("collector", "sync", "read_only", {});
        else if (k === "siloms_scan") { const p = { rotina: cs.form.rotina, headless: cs.form.headless }; if (cs.form.limit) p.limit = Number(cs.form.limit); enqueueJob("siloms", "scan", "read_only", p); }
        else if (k === "siloms_run_dry") { const p = { rotina: cs.form.rotina, headless: cs.form.headless }; if (cs.form.limit) p.limit = Number(cs.form.limit); if (cs.form.despacho.trim()) p.despacho = cs.form.despacho.trim(); enqueueJob("siloms", "run", "dry_run", p); }
        return;
      }
      const l = e.target.closest("[data-ck-logs]"); if (l) return openDrawer(l.dataset.ckLogs);
      const ap = e.target.closest("[data-ck-approve]"); if (ap) return approveJob(ap.dataset.ckApprove);
      const cn = e.target.closest("[data-ck-cancel]"); if (cn) return cancelJob(cn.dataset.ckCancel);
      const tg = e.target.closest("[data-ck-toggle-all]");
      if (tg) {
        const jid = tg.dataset.ckToggleAll, job = cs.jobs.find((x) => x.id === jid);
        if (!job) return;
        cs.selectedIdsByJob[jid] = tg.dataset.ckMode === "all" ? new Set((job.preview_items || []).map((x) => String(x.doc_id || x.nr_documento || "")).filter(Boolean)) : new Set();
        return rerender();
      }
      const ib = e.target.closest("[data-ck-inbox]");
      if (ib) { cs.inboxFilter = ib.dataset.ckInbox; rerender(); }
    };

    root.onchange = (e) => {
      const cb = e.target.closest("[data-ck-item-job]");
      if (!cb) return;
      const jid = cb.dataset.ckItemJob, id = cb.dataset.ckItemId;
      if (!cs.selectedIdsByJob[jid]) cs.selectedIdsByJob[jid] = new Set();
      cb.checked ? cs.selectedIdsByJob[jid].add(id) : cs.selectedIdsByJob[jid].delete(id);
      const btn = root.querySelector(`[data-ck-approve="${jid}"]`);
      if (btn) btn.textContent = `Confirmar envio de ${cs.selectedIdsByJob[jid].size} processo(s)`;
    };
  }

  async function init(userId) {
    if (userId !== OWNER_UUID) { teardown(); return false; }
    const { data, error } = await sb().rpc("is_cockpit_owner");
    if (error || data !== true) { teardown(); return false; }
    cs.authorized = true; cs.userId = userId;
    ensureTabMounted(); ensureOverlays(); bindKeys(); subscribe();
    await refresh(true);
    return true;
  }

  function teardown() {
    cs.authorized = false; cs.userId = null;
    if (cs.channel && sb()) { try { sb().removeChannel(cs.channel); } catch {} }
    cs.channel = null;
    if (cs.pollTimer) { clearInterval(cs.pollTimer); cs.pollTimer = null; }
    if (cs.tickTimer) { clearInterval(cs.tickTimer); cs.tickTimer = null; }
    closeCmd(); closeDrawer();
    const b = document.querySelector('.tab-btn[data-tab="cockpit"]'); if (b) b.remove();
    const inner = document.querySelector(".tab-bar-inner"); if (inner) inner.classList.remove("has-cockpit");
    if (host().ui?.tab === "cockpit" && host().switchTab) host().switchTab("overview");
  }

  window.SCONT_COCKPIT = { init, teardown, refresh, ensureTabMounted, render, afterRender, openCmd, openDrawer, isAuthorized: () => cs.authorized };
})();
