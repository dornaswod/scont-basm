(() => {
  "use strict";
  const OWNER_UUID = "6558cd89-1da1-4869-bd12-976fbd5f5db7";
  const STALE_SEC = 120;
  const DISMISSED_KEY = "scont_cockpit_dismissed_alerts_v1";

  const cs = {
    authorized: false, userId: null, agent: null, jobs: [], logs: [], inbox: [],
    view: "inbox",
    form: { rotina: "todas", allFlows: false, limit: "", despacho: "", headless: true },
    selectedIdsByJob: {},
    dismissed: new Set(JSON.parse(localStorage.getItem(DISMISSED_KEY) || "[]")),
    sheet: null, // { type: 'alert'|'job'|'station', data, actionIdx, draftDespacho }
    cmdOpen: false, cmdQuery: "", cmdIndex: 0,
    channel: null, pollTimer: null, tickTimer: null, keyBound: false, busy: false,
  };

  const host = () => window.SCONT_COCKPIT_HOST || {};
  const sb = () => host().sb;
  const toast = (m) => host().showToast && host().showToast(m);
  const esc = (v) => host().esc ? host().esc(String(v ?? "")) : String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const fmtDate = (iso) => !iso ? "—" : (host().fmtDateTimeBR ? host().fmtDateTimeBR(iso) : new Date(iso).toLocaleString("pt-BR"));

  function copyText(txt, okMsg) {
    if (navigator.clipboard?.writeText) {
      navigator.clipboard.writeText(txt).then(() => toast(okMsg)).catch(() => fallbackCopy(txt, okMsg));
    } else fallbackCopy(txt, okMsg);
  }
  function fallbackCopy(txt, okMsg) {
    const ta = document.createElement("textarea");
    ta.value = txt; ta.style.position = "fixed"; ta.style.opacity = "0";
    document.body.appendChild(ta); ta.select();
    try { document.execCommand("copy"); toast(okMsg); } catch {}
    ta.remove();
  }

  function relAge(iso) {
    if (!iso) return "sem sinal";
    const s = Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 1000));
    if (s < 60) return `há ${s}s`;
    if (s < 3600) return `há ${Math.floor(s / 60)} min`;
    if (s < 86400) return `há ${Math.floor(s / 3600)}h`;
    return `há ${Math.floor(s / 86400)}d`;
  }

  function minsLeft(iso) { return iso ? Math.max(0, Math.ceil((new Date(iso).getTime() - Date.now()) / 60000)) : null; }
  function cleanTitle(raw) { return String(raw || "").replace(/\s+/g, " ").trim(); }

  function formatListPt(arr) {
    const list = (arr || []).map((x) => String(x || "").trim()).filter(Boolean);
    if (!list.length) return "";
    if (list.length === 1) return list[0];
    if (list.length === 2) return `${list[0]} e ${list[1]}`;
    return `${list.slice(0, -1).join(", ")} e ${list[list.length - 1]}`;
  }

  function buildCleanFallbackActions(al) {
    if (Array.isArray(al.acoes_sugeridas) && al.acoes_sugeridas.length) return al.acoes_sugeridas;
    if (al.plano_acao) return [al.plano_acao];
    const av = (al.auditoria_pdf?.avaliacoes && al.auditoria_pdf.avaliacoes[0]) || {};
    const nesProc = formatListPt(al.nes_processo || []);
    const nesPdf = formatListPt(av.nes_pdf || []);
    let despacho = "Encaminho para conferência e regularização do comprovante de e-mail anexado neste subprocesso.";
    let titulo = "Comprovante de e-mail pendente";
    if (av.ne_divergente) {
      titulo = "Comprovante de e-mail de outro empenho";
      despacho = nesProc && nesPdf
        ? `Encaminho para correção do comprovante de e-mail anexado, pois o arquivo juntado refere-se à nota de empenho ${nesPdf}, divergindo da nota de empenho ${nesProc} deste subprocesso.`
        : "Encaminho para correção do comprovante de e-mail anexado, pois o arquivo juntado refere-se a nota de empenho diversa da deste subprocesso.";
    }
    return [{
      tipo: "devolver_secao",
      titulo,
      subtitulo: "Inserir Contratos no fluxo e devolver para correção",
      destino_perfil: "CONTRATOS",
      destino_label: "Célula / Subseção de Contratos",
      precisa_inserir_etapa: true,
      despacho,
      alegacao_origem: al.etapa_anterior_despacho || null,
    }];
  }

  function cleanReasonText(al) {
    if (Array.isArray(al.motivos_didaticos) && al.motivos_didaticos.length) return al.motivos_didaticos[0];
    const av = (al.auditoria_pdf?.avaliacoes && al.auditoria_pdf.avaliacoes[0]) || {};
    if (av.ne_divergente) {
      const p = formatListPt(al.nes_processo || []);
      const f = formatListPt(av.nes_pdf || []);
      if (p && f) return `O comprovante anexado cita ${f}, mas este processo trata de ${p}.`;
      return "O comprovante de e-mail anexado pertence a outra nota de empenho.";
    }
    const raw = (al.motivos_bloqueio && al.motivos_bloqueio[0]) || "Comprovação de e-mail pendente de conferência.";
    return raw.replace(/[\[\]']/g, "");
  }

  function agentStatus() {
    const a = cs.agent;
    if (!a || !a.last_heartbeat_at) return { code: "offline", label: "Base offline" };
    if ((Date.now() - new Date(a.last_heartbeat_at).getTime()) / 1000 > STALE_SEC) return { code: "offline", label: "Base sem sinal" };
    const m = { online: "Base online", busy: "Processando", waiting_auth: "Aguardando login", error: "Atenção na base", offline: "Base offline" };
    return { code: a.status || "online", label: m[a.status] || "Base online" };
  }

  function stLabel(s) {
    return ({ pending: "Na fila", claimed: "Iniciando", running: "Em andamento", awaiting_approval: "Aguardando aprovação", approved: "Aprovado", completed: "Concluído", failed: "Não concluído", cancelled: "Interrompido", expired: "Expirado" })[s] || s || "—";
  }

  function jobTitle(j) {
    const rot = ({ todas: j.params?.all_flows ? "Todos os fluxos" : "Empenhos", remessa: "Remessa inicial", autuacao: "Autuação ACI-2" })[j.params?.rotina] || "";
    const suf = rot ? ` · ${rot}` : "";
    if (j.plugin === "siloms") {
      if (j.action === "dispatch" && j.mode === "dry_run") return `Preparação de encaminhamento · Doc ${j.params?.doc_id || ""}`;
      if (j.action === "dispatch" && j.mode === "execute") return `Encaminhamento realizado · Doc ${j.params?.doc_id || ""}`;
      if (j.action === "run" && j.mode === "dry_run") return `Verificação SILOMS${suf}`;
      if (j.action === "run" && j.mode === "execute") return `Envio no SILOMS${suf}`;
      if (j.action === "forward") return `Encaminhamento SILOMS${suf}`;
      if (j.action === "scan") return `Consulta SILOMS${suf}`;
      if (j.action === "auth") return "Renovação de login SILOMS";
      if (j.action === "session_check") return "Checagem de sessão SILOMS";
    }
    if (j.plugin === "collector") return "Atualização do Painel SCONT";
    if (j.plugin === "system" && j.action === "ping") return "Teste de conexão da estação";
    if (j.plugin === "system" && j.action === "self_update") return "Atualização do agente";
    return `${(j.plugin || "").toUpperCase()} · ${j.action || ""}`;
  }

  function diagnoseError(raw) {
    const t = String(raw || ""), low = t.toLowerCase();
    if (!t) return null;
    if (low.includes("siloms_cli.py auth") || (low.includes("sess") && (low.includes("expir") || low.includes("ausente") || low.includes("login")))) {
      return { level: "warn", title: "Sessão do SILOMS expirada", text: "Renove o login no iMac da base para voltar a auditar e encaminhar processos.", action: "siloms_auth" };
    }
    if (low.includes("407") || low.includes("proxy")) {
      return { level: "error", title: "Proxy INTRAER rejeitou a conexão", text: "Atualize a senha em 'intraer_proxy_url' no Chaves do macOS." };
    }
    if (low.includes("timeout") || low.includes("timed out")) {
      return { level: "warn", title: "SILOMS demorou para responder", text: "Lentidão temporária na INTRAER. Tente novamente em instantes." };
    }
    return { level: "error", title: "Não foi possível concluir a operação", text: t.length > 220 ? `${t.slice(0, 220)}…` : t };
  }

  function getActiveAlerts() {
    const scanJob = cs.jobs.find((j) =>
      j.plugin === "siloms" && j.action !== "dispatch" && j.preview_summary &&
      (Array.isArray(j.preview_summary.pendencias_acao) || Array.isArray(j.preview_summary.alertas))
    );
    if (!scanJob) return [];
    const scanTs = new Date(scanJob.created_at).getTime();
    const dispatchedAfter = new Set(
      cs.jobs
        .filter((j) => j.plugin === "siloms" && j.action === "dispatch" && j.mode === "execute" && j.status === "completed" && new Date(j.created_at).getTime() >= scanTs)
        .map((j) => String(j.params?.doc_id || ""))
    );
    const rawList = Array.isArray(scanJob.preview_summary.pendencias_acao) && scanJob.preview_summary.pendencias_acao.length
      ? scanJob.preview_summary.pendencias_acao
      : (scanJob.preview_summary.alertas || []);
    return rawList
      .map((al) => ({ key: `${scanJob.id}:${al.doc_id}`, job: scanJob, alert: al }))
      .filter((x) => !cs.dismissed.has(x.key) && !dispatchedAfter.has(String(x.alert.doc_id || "")));
  }

  function dismissAlert(key) {
    cs.dismissed.add(key);
    try { localStorage.setItem(DISMISSED_KEY, JSON.stringify(Array.from(cs.dismissed).slice(-100))); } catch {}
    closeSheet();
    rerender();
    toast("Item arquivado da sua caixa");
  }

  function updateTabDot() {
    const dot = document.getElementById("ck-tab-dot");
    if (!dot) return;
    const st = agentStatus();
    dot.className = `cockpit-tab-dot ${st.code}`;
    dot.title = st.label;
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
    if (!document.getElementById("ck-sheet-bg")) {
      const bg = document.createElement("div");
      bg.id = "ck-sheet-bg";
      bg.className = "ck-sheet-bg";
      bg.addEventListener("click", (e) => { if (e.target === bg) closeSheet(); });
      bg.innerHTML = `<div class="ck-sheet" role="dialog"><div class="ck-sheet-head"><div class="ck-sheet-title" id="ck-sheet-title">Detalhes</div><button type="button" class="close-circle" id="ck-sheet-close" aria-label="Fechar">✕</button></div><div class="ck-sheet-body" id="ck-sheet-body"></div></div>`;
      document.body.appendChild(bg);
      bg.querySelector("#ck-sheet-close").onclick = closeSheet;
    }
    if (!document.getElementById("ck-cmd-bg")) {
      const cmd = document.createElement("div");
      cmd.id = "ck-cmd-bg";
      cmd.className = "ck-cmd-bg";
      cmd.addEventListener("click", (e) => { if (e.target === cmd) closeCmd(); });
      cmd.innerHTML = `<div class="ck-cmd-box" role="dialog"><input id="ck-cmd-input" class="ck-cmd-input" type="text" placeholder="Buscar ação (ex.: verificar SILOMS, todos os fluxos, renovar login)..." autocomplete="off" /><div id="ck-cmd-list" class="ck-cmd-list"></div></div>`;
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
      { label: "Verificar caixa do SILOMS (empenhos)", cat: "SILOMS", run: () => enqueueJob("siloms", "run", "dry_run", { rotina: "todas", all_flows: false, headless: cs.form.headless }) },
      { label: "Verificar todos os fluxos (inclui Controle Interno)", cat: "SILOMS", run: () => enqueueJob("siloms", "run", "dry_run", { rotina: "todas", all_flows: true, headless: cs.form.headless }) },
      { label: "Verificar Remessa inicial", cat: "SILOMS", run: () => enqueueJob("siloms", "run", "dry_run", { rotina: "remessa", all_flows: false, headless: cs.form.headless }) },
      { label: "Verificar Autuação (ACI-2)", cat: "SILOMS", run: () => enqueueJob("siloms", "run", "dry_run", { rotina: "autuacao", all_flows: false, headless: cs.form.headless }) },
      { label: "Abrir login do SILOMS no iMac", cat: "SILOMS", run: () => enqueueJob("siloms", "auth", "read_only", {}) },
      { label: "Atualizar painel da seção agora", cat: "Painel", run: () => enqueueJob("collector", "sync", "read_only", {}) },
      { label: "Abrir Estação & Preferências", cat: "Sistema", run: () => openSheet({ type: "station" }) },
    ];
  }

  function filteredCmds() { const q = cs.cmdQuery.trim().toLowerCase(); return q ? cmdItems().filter((i) => `${i.label} ${i.cat}`.toLowerCase().includes(q)) : cmdItems(); }

  function renderCmdList() {
    const list = document.getElementById("ck-cmd-list");
    if (!list) return;
    const items = filteredCmds();
    list.innerHTML = items.length
      ? items.map((it, idx) => `<button type="button" class="ck-cmd-item ${idx === cs.cmdIndex ? "selected" : ""}" data-cmd-idx="${idx}"><span>${esc(it.label)}</span><span class="ck-cmd-cat">${esc(it.cat)}</span></button>`).join("")
      : `<div class="ck-empty" style="padding:18px;">Nenhum atalho encontrado.</div>`;
  }

  function openCmd() {
    if (!cs.authorized) return;
    ensureOverlays();
    cs.cmdOpen = true; cs.cmdQuery = ""; cs.cmdIndex = 0;
    const el = document.getElementById("ck-cmd-bg"), inp = document.getElementById("ck-cmd-input");
    if (el) el.classList.add("open");
    if (inp) { inp.value = ""; renderCmdList(); requestAnimationFrame(() => inp.focus()); }
  }
  function closeCmd() { cs.cmdOpen = false; const el = document.getElementById("ck-cmd-bg"); if (el) el.classList.remove("open"); }

  function openSheet(spec) {
    if (!cs.authorized) return;
    ensureOverlays();
    if (spec.type === "alert") {
      const actions = buildCleanFallbackActions(spec.data.alert || {});
      spec.actionIdx = 0;
      spec.draftDespacho = actions[0]?.despacho || "";
    }
    cs.sheet = spec;
    const bg = document.getElementById("ck-sheet-bg");
    if (bg) bg.classList.add("open");
    renderSheet();
  }
  function closeSheet() { cs.sheet = null; const bg = document.getElementById("ck-sheet-bg"); if (bg) bg.classList.remove("open"); }

  function renderAlertSheet(spec) {
    const al = spec.data.alert || {};
    const av = (al.auditoria_pdf?.avaliacoes && al.auditoria_pdf.avaliacoes[0]) || null;
    const actions = buildCleanFallbackActions(al);
    const idx = Math.min(spec.actionIdx || 0, Math.max(0, actions.length - 1));
    const chosen = actions[idx] || actions[0];
    const neProc = formatListPt(al.nes_processo || []) || "—";
    const nePdf = av && Array.isArray(av.nes_pdf) && av.nes_pdf.length ? formatListPt(av.nes_pdf) : null;
    const motivoLimpo = cleanReasonText(al);
    const destLabel = chosen.destino_label || (chosen.destino_perfil === "CONTRATOS" ? "Célula / Subseção de Contratos" : chosen.destino_perfil) || "Próxima etapa";

    return `
      <div>
        <div style="font-size:16px;font-weight:600;color:var(--text-title);line-height:1.3;">${esc(cleanTitle(al.nome || `Subprocesso ${al.doc_id}`))}</div>
        <div style="font-size:12px;color:var(--text-meta);margin-top:3px;" class="tabular">PAG ${esc(al.pag || "—")} · Subprocesso ${esc(al.doc_id || "—")}</div>
      </div>

      <div class="ck-callout">
        <strong>${esc(chosen.titulo || "Atenção necessária")}</strong><br>
        ${esc(motivoLimpo)}
      </div>

      <div class="ck-kv">
        <div class="ck-kv-row"><span class="ck-kv-k">Recebido de</span><span class="ck-kv-v">${esc(al.etapa_anterior || "—")}</span></div>
        ${al.data_etapa_anterior ? `<div class="ck-kv-row"><span class="ck-kv-k">Movimentado em</span><span class="ck-kv-v tabular">${esc(al.data_etapa_anterior)}</span></div>` : ""}
        ${al.nes_processo?.length ? `<div class="ck-kv-row"><span class="ck-kv-k">Nota de empenho</span><span class="ck-kv-v tabular">${esc(neProc)}</span></div>` : ""}
        ${av?.documento ? `<div class="ck-kv-row"><span class="ck-kv-k">Anexo conferido</span><span class="ck-kv-v">${esc(av.documento)}</span></div>` : ""}
        ${nePdf ? `<div class="ck-kv-row"><span class="ck-kv-k">NE citada no anexo</span><span class="ck-kv-v tabular" style="color:${av.ne_divergente ? "var(--red)" : "var(--text-title)"};">${esc(nePdf)}</span></div>` : ""}
        ${al.etapa_anterior_despacho ? `<div class="ck-kv-row"><span class="ck-kv-k">Despacho recebido</span><span class="ck-kv-v">${esc(al.etapa_anterior_despacho)}</span></div>` : ""}
      </div>

      ${actions.length > 1 ? `
        <div class="ck-group">
          <div class="ck-group-label">Como encaminhar</div>
          <div class="ck-option-list">
            ${actions.map((act, i) => `
              <button type="button" class="ck-option-card ${i === idx ? "active" : ""}" data-pick-action="${i}">
                <span class="ck-option-title">${esc(act.titulo)}</span>
                <span class="ck-option-sub">${esc(act.subtitulo || act.destino_label || "")}</span>
              </button>`).join("")}
          </div>
        </div>` : ""}

      <div class="ck-flow-note">
        ${chosen.precisa_inserir_etapa
          ? `O agente vai <strong>inserir ${esc(destLabel)}</strong> no fluxo após Gestor de Contratos e avançar com o despacho abaixo.`
          : `O processo avançará diretamente para <strong>${esc(destLabel)}</strong> com o despacho abaixo.`}
      </div>

      <div class="ck-field">
        <label class="ck-label" for="ck-draft-despacho">Despacho saneador (editável antes do envio)</label>
        <textarea id="ck-draft-despacho" class="ck-textarea">${esc(spec.draftDespacho ?? chosen.despacho ?? "")}</textarea>
      </div>

      <div style="display:flex;flex-wrap:wrap;gap:8px;">
        <button type="button" class="ck-btn primary" id="ck-prep-dispatch">Preparar encaminhamento</button>
        <button type="button" class="ck-btn" id="ck-copy-dispatch">Copiar despacho</button>
        <button type="button" class="ck-btn quiet" id="ck-dismiss-alert">Arquivar</button>
      </div>
    `;
  }

  function renderJobSheet(job) {
    const d = job.error_message ? diagnoseError(job.error_message) : null;
    const pend = Array.isArray(job.preview_summary?.pendencias_acao) && job.preview_summary.pendencias_acao.length
      ? job.preview_summary.pendencias_acao
      : (job.preview_summary?.alertas || []);
    const items = job.mode === "execute" ? (job.result_items || []) : (job.preview_items || []);
    const jobLogs = cs.logs.filter((l) => l.job_id === job.id).slice(0, 20);
    const active = ["pending", "claimed", "running"].includes(job.status);

    return `
      <div style="display:flex;align-items:flex-start;justify-content:space-between;gap:10px;">
        <div>
          <div style="font-size:16px;font-weight:600;color:var(--text-title);">${esc(jobTitle(job))}</div>
          <div style="font-size:12px;color:var(--text-meta);margin-top:2px;" class="tabular">${esc(fmtDate(job.created_at))} · ${esc(stLabel(job.status))}</div>
        </div>
        ${active ? `<button type="button" class="ck-btn danger" id="ck-sheet-stop">Parar agora</button>` : ""}
      </div>

      ${d ? `<div class="ck-callout ${d.level === "error" ? "error" : ""}"><strong>${esc(d.title)}</strong><br>${esc(d.text)}</div>` : ""}

      <div class="ck-kv">
        <div class="ck-kv-row"><span class="ck-kv-k">Status</span><span class="ck-kv-v">${esc(stLabel(job.status))}</span></div>
        ${job.preview_summary?.total_na_grid != null ? `<div class="ck-kv-row"><span class="ck-kv-k">Processos na caixa</span><span class="ck-kv-v tabular">${esc(job.preview_summary.total_na_grid)}</span></div>` : ""}
        ${job.preview_summary?.inspecionados != null ? `<div class="ck-kv-row"><span class="ck-kv-k">Auditados (PDF/OCR)</span><span class="ck-kv-v tabular">${esc(job.preview_summary.inspecionados)}</span></div>` : ""}
        <div class="ck-kv-row"><span class="ck-kv-k">${job.mode === "execute" ? "Encaminhados" : "Prontos para envio"}</span><span class="ck-kv-v tabular">${items.length}</span></div>
        ${pend.length ? `<div class="ck-kv-row"><span class="ck-kv-k">Atenção necessária</span><span class="ck-kv-v tabular" style="color:var(--amber);">${pend.length}</span></div>` : ""}
      </div>

      ${pend.length ? `
        <div class="ck-group">
          <div class="ck-group-label">Itens com ação sugerida</div>
          <div class="ck-list">
            ${pend.map((al, i) => `
              <div class="ck-mail-row" data-open-job-alert="${i}">
                <span class="ck-unread warn"></span>
                <div class="ck-mail-body">
                  <div class="ck-mail-sender">${esc(cleanTitle(al.nome || al.doc_id))}</div>
                  <div class="ck-mail-preview">${esc(cleanReasonText(al))}</div>
                </div>
                <span class="ck-chevron">›</span>
              </div>`).join("")}
          </div>
        </div>` : ""}

      ${items.length ? `
        <div class="ck-group">
          <div class="ck-group-label">${job.mode === "execute" ? "Encaminhados" : "Preparados"} (${items.length})</div>
          <div class="ck-list">
            ${items.slice(0, 30).map((it) => `
              <div class="ck-mail-row" style="cursor:default;">
                <span class="ck-unread ok"></span>
                <div class="ck-mail-body">
                  <div class="ck-mail-sender">${esc(cleanTitle(it.nome || it.assunto || it.doc_id))}</div>
                  <div class="ck-mail-preview">${it.etapa_inserida ? `Etapa inserida: ${esc(it.etapa_inserida)} · ` : ""}${it.proxima_etapa ? `Destino: ${esc(it.proxima_etapa)}` : `Doc ${esc(it.doc_id || "—")}`}${it.despacho ? ` · “${esc(it.despacho)}”` : ""}</div>
                </div>
              </div>`).join("")}
          </div>
        </div>` : ""}

      ${jobLogs.length ? `
        <details style="margin-top:4px;">
          <summary style="font-size:12px;color:var(--text-meta);cursor:pointer;">Registro técnico (${jobLogs.length})</summary>
          <div style="display:flex;flex-direction:column;gap:6px;margin-top:8px;">
            ${jobLogs.map((l) => `<div class="ck-log-line ${esc(l.level)}"><div class="ck-log-meta"><span>${esc((l.plugin || "").toUpperCase())}</span><span class="tabular">${esc(fmtDate(l.created_at))}</span></div><div class="ck-log-msg">${esc(l.message)}</div></div>`).join("")}
          </div>
        </details>` : ""}
    `;
  }

  function renderStationSheet() {
    const a = cs.agent, st = agentStatus();
    const sh = a?.session_health?.siloms || {};
    const sessTxt = !sh.session_exists ? "Ausente" : (sh.session_age_hours < 1 ? "Ativa (recente)" : `Salva há ${sh.session_age_hours}h`);
    return `
      <div class="ck-kv">
        <div class="ck-kv-row"><span class="ck-kv-k">Estação da Base</span><span class="ck-kv-v">${esc(st.label)}</span></div>
        <div class="ck-kv-row"><span class="ck-kv-k">Último contato</span><span class="ck-kv-v tabular">${esc(relAge(a?.last_heartbeat_at))}</span></div>
        <div class="ck-kv-row"><span class="ck-kv-k">Sessão SILOMS</span><span class="ck-kv-v">${esc(sessTxt)}</span></div>
        <div class="ck-kv-row"><span class="ck-kv-k">Ambiente</span><span class="ck-kv-v">${esc(a?.os_version || "macOS Ventura")}</span></div>
      </div>

      <div style="display:flex;flex-wrap:wrap;gap:8px;">
        <button type="button" class="ck-btn primary" data-st-act="siloms_auth">Renovar login SILOMS</button>
        <button type="button" class="ck-btn" data-st-act="collector_sync">Atualizar painel SCONT</button>
        <button type="button" class="ck-btn" data-st-act="ping">Testar conexão</button>
        <button type="button" class="ck-btn" data-st-act="self_update">Atualizar agente</button>
      </div>

      <div class="ck-group">
        <div class="ck-group-label">Preferências da verificação SILOMS</div>
        <div class="ck-kv" style="padding:12px 13px;display:flex;flex-direction:column;gap:10px;">
          <div class="ck-field">
            <label class="ck-label" for="ck-sh-despacho">Despacho personalizado em lote (vazio = padrão)</label>
            <input id="ck-sh-despacho" class="ck-input" type="text" placeholder="Ex.: Encaminho para providências..." value="${esc(cs.form.despacho)}" />
          </div>
          <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;align-items:end;">
            <div class="ck-field">
              <label class="ck-label" for="ck-sh-limit">Limitar quantidade</label>
              <input id="ck-sh-limit" class="ck-input tabular" type="number" min="1" max="50" placeholder="Todos" value="${esc(cs.form.limit)}" />
            </div>
            <label style="display:flex;align-items:center;gap:7px;height:36px;font-size:12.5px;color:var(--text-body);cursor:pointer;">
              <input id="ck-sh-headless" type="checkbox" ${cs.form.headless ? "checked" : ""} style="accent-color:var(--accent);" />
              <span>Segundo plano</span>
            </label>
          </div>
        </div>
      </div>

      <details>
        <summary style="font-size:12px;color:var(--text-meta);cursor:pointer;">Registros técnicos recentes (${cs.logs.length})</summary>
        <div style="display:flex;flex-direction:column;gap:6px;margin-top:8px;">
          ${cs.logs.slice(0, 25).map((l) => `<div class="ck-log-line ${esc(l.level)}"><div class="ck-log-meta"><span>${esc((l.plugin || "estação").toUpperCase())}</span><span class="tabular">${esc(fmtDate(l.created_at))}</span></div><div class="ck-log-msg">${esc(l.message)}</div></div>`).join("") || `<div class="ck-empty" style="padding:14px;">Sem logs.</div>`}
        </div>
      </details>
    `;
  }

  function renderSheet() {
    if (!cs.sheet) return;
    const titleEl = document.getElementById("ck-sheet-title");
    const bodyEl = document.getElementById("ck-sheet-body");
    if (!titleEl || !bodyEl) return;

    if (cs.sheet.type === "alert") {
      const al = cs.sheet.data.alert || {};
      const actions = buildCleanFallbackActions(al);
      titleEl.textContent = al.remetente_categoria === "controle_interno" ? "Retorno do Controle Interno" : "Conferência & Encaminhamento";
      bodyEl.innerHTML = renderAlertSheet(cs.sheet);

      const ta = bodyEl.querySelector("#ck-draft-despacho");
      if (ta) ta.oninput = () => { cs.sheet.draftDespacho = ta.value; };

      bodyEl.querySelectorAll("[data-pick-action]").forEach((btn) => {
        btn.onclick = () => {
          const idx = Number(btn.dataset.pickAction);
          cs.sheet.actionIdx = idx;
          cs.sheet.draftDespacho = actions[idx]?.despacho || "";
          renderSheet();
        };
      });

      const prepBtn = bodyEl.querySelector("#ck-prep-dispatch");
      if (prepBtn) {
        prepBtn.onclick = () => {
          const chosen = actions[cs.sheet.actionIdx || 0] || actions[0];
          const despacho = (cs.sheet.draftDespacho || "").trim();
          if (!despacho) { toast("Escreva o despacho antes de preparar o envio."); return; }
          const docId = String(al.doc_id || "");
          closeSheet();
          enqueueJob("siloms", "dispatch", "dry_run", {
            doc_id: docId,
            despacho,
            add_perfil: chosen.destino_perfil || "",
            headless: cs.form.headless,
          });
        };
      }

      const copyBtn = bodyEl.querySelector("#ck-copy-dispatch");
      if (copyBtn) copyBtn.onclick = () => copyText((cs.sheet.draftDespacho || "").trim(), "Despacho copiado");

      const disBtn = bodyEl.querySelector("#ck-dismiss-alert");
      if (disBtn) disBtn.onclick = () => dismissAlert(cs.sheet.data.key);

    } else if (cs.sheet.type === "job") {
      titleEl.textContent = "Resumo da Operação";
      bodyEl.innerHTML = renderJobSheet(cs.sheet.data);
      const stopBtn = bodyEl.querySelector("#ck-sheet-stop");
      if (stopBtn) stopBtn.onclick = () => { cancelJob(cs.sheet.data.id); closeSheet(); };
      bodyEl.querySelectorAll("[data-open-job-alert]").forEach((el) => {
        el.onclick = () => {
          const list = cs.sheet.data.preview_summary?.pendencias_acao?.length
            ? cs.sheet.data.preview_summary.pendencias_acao
            : (cs.sheet.data.preview_summary?.alertas || []);
          const al = list[Number(el.dataset.openJobAlert)];
          if (al) openSheet({ type: "alert", data: { key: `${cs.sheet.data.id}:${al.doc_id}`, job: cs.sheet.data, alert: al } });
        };
      });

    } else if (cs.sheet.type === "station") {
      titleEl.textContent = "Estação da Base & Preferências";
      bodyEl.innerHTML = renderStationSheet();
      const dp = bodyEl.querySelector("#ck-sh-despacho");
      if (dp) dp.oninput = () => (cs.form.despacho = dp.value);
      const lm = bodyEl.querySelector("#ck-sh-limit");
      if (lm) lm.oninput = () => (cs.form.limit = lm.value);
      const hd = bodyEl.querySelector("#ck-sh-headless");
      if (hd) hd.onchange = () => (cs.form.headless = hd.checked);
      bodyEl.querySelectorAll("[data-st-act]").forEach((b) => {
        b.onclick = () => {
          const k = b.dataset.stAct;
          if (k === "siloms_auth") enqueueJob("siloms", "auth", "read_only", {});
          else if (k === "collector_sync") enqueueJob("collector", "sync", "read_only", {});
          else if (k === "ping") enqueueJob("system", "ping", "read_only", {});
          else if (k === "self_update") enqueueJob("system", "self_update", "read_only", {});
        };
      });
    }
  }

  function bindKeys() {
    if (cs.keyBound) return;
    cs.keyBound = true;
    document.addEventListener("keydown", (e) => {
      if (!cs.authorized) return;
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") { e.preventDefault(); cs.cmdOpen ? closeCmd() : openCmd(); }
      else if (e.key === "Escape") { if (cs.cmdOpen) closeCmd(); else if (cs.sheet) closeSheet(); }
    });
  }

  const SCONT_COCKPIT_SWR_KEY = "scont_cockpit_swr_v1";
  let _refreshInFlight = null;
  let _refreshDebounceTimer = null;
  let _lastRefreshAt = 0;
  let _lastRenderHtml = "";

  function hydrateCockpitCache() {
    try {
      const raw = localStorage.getItem(SCONT_COCKPIT_SWR_KEY);
      if (!raw) return false;
      const snap = JSON.parse(raw);
      if (!snap || typeof snap !== "object") return false;
      if (snap.agent) cs.agent = snap.agent;
      if (Array.isArray(snap.jobs)) cs.jobs = snap.jobs;
      if (Array.isArray(snap.logs)) cs.logs = snap.logs;
      if (Array.isArray(snap.inbox)) cs.inbox = snap.inbox;
      cs.jobs.forEach((job) => {
        if (job.status === "awaiting_approval" && Array.isArray(job.preview_items) && !cs.selectedIdsByJob[job.id]) {
          cs.selectedIdsByJob[job.id] = new Set(job.preview_items.map((x) => String(x.doc_id || x.nr_documento || "")).filter(Boolean));
        }
      });
      return true;
    } catch {
      return false;
    }
  }

  function persistCockpitCache() {
    try {
      localStorage.setItem(SCONT_COCKPIT_SWR_KEY, JSON.stringify({
        ts: Date.now(),
        agent: cs.agent,
        jobs: (cs.jobs || []).slice(0, 25),
        logs: (cs.logs || []).slice(0, 40),
        inbox: (cs.inbox || []).slice(0, 40),
      }));
    } catch {}
  }

  function scheduleRefresh(delayMs = 450) {
    if (_refreshDebounceTimer) clearTimeout(_refreshDebounceTimer);
    _refreshDebounceTimer = setTimeout(() => {
      _refreshDebounceTimer = null;
      refresh(true);
    }, delayMs);
  }

  function bindSpeculativeTabPrefetch() {
    const btn = document.querySelector('.tab-btn[data-tab="cockpit"]');
    if (!btn || btn.dataset.prefetchBound) return;
    btn.dataset.prefetchBound = "1";
    const prefetch = () => {
      if (!cs.authorized || document.hidden) return;
      if (Date.now() - _lastRefreshAt > 15000) refresh(true);
    };
    btn.addEventListener("pointerenter", prefetch, { passive: true });
    btn.addEventListener("focus", prefetch, { passive: true });
  }

  async function refresh(silent = true) {
    if (!cs.authorized || !sb()) return;
    if (_refreshInFlight) return _refreshInFlight;
    _refreshInFlight = (async () => {
      try {
        const [a, j, l, i] = await Promise.all([
          sb().from("cockpit_agent_status").select("*").order("last_heartbeat_at", { ascending: false }).limit(1),
          sb().from("cockpit_jobs").select("*").order("created_at", { ascending: false }).limit(25),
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
        _lastRefreshAt = Date.now();
        persistCockpitCache();
        updateTabDot();
        // Evita sobrescrever textarea enquanto o oficial está editando despacho
        if (cs.sheet && cs.sheet.type !== "alert") renderSheet();
        rerender();
        if (!silent) toast("Atualizado");
      } catch (err) {
        if (!silent) toast("Não foi possível atualizar");
        console.error("[cockpit]", err);
      } finally {
        _refreshInFlight = null;
      }
    })();
    return _refreshInFlight;
  }

  function rerender() {
    if (host().ui?.tab !== "cockpit") return;
    const c = document.getElementById("app-content");
    if (!c) return;
    const html = render();
    if (html === _lastRenderHtml && c.querySelector("#ck-root")) return;
    _lastRenderHtml = html;
    const s = c.querySelector(".scroll-view"), top = s ? s.scrollTop : 0;
    c.innerHTML = `<div class="scroll-view"><div class="view-inner">${html}</div></div>`;
    afterRender();
    const s2 = c.querySelector(".scroll-view");
    if (s2 && top > 0) s2.scrollTop = top;
  }

  function subscribe() {
    if (cs.channel || !sb()) return;
    cs.channel = sb().channel("cockpit-live")
      .on("postgres_changes", { event: "*", schema: "public", table: "cockpit_agent_status" }, () => scheduleRefresh(450))
      .on("postgres_changes", { event: "*", schema: "public", table: "cockpit_jobs" }, () => scheduleRefresh(350))
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "cockpit_logs" }, () => scheduleRefresh(600))
      .on("postgres_changes", { event: "*", schema: "public", table: "cockpit_inbox" }, () => scheduleRefresh(450))
      .subscribe();
    if (!cs.pollTimer) cs.pollTimer = setInterval(() => { if (cs.authorized && !document.hidden && (host().ui?.tab === "cockpit" || cs.sheet)) refresh(true); }, 12000);
    if (!cs.tickTimer) cs.tickTimer = setInterval(updateTabDot, 15000);
  }

  async function enqueueJob(plugin, action, mode, params) {
    if (!cs.authorized || cs.busy) return;
    if (mode === "execute") { toast("Faça a verificação prévia antes de enviar."); return; }
    cs.busy = true;
    try {
      const { error } = await sb().from("cockpit_jobs").insert({ created_by: cs.userId, plugin, action, mode, params: params || {} });
      if (error) throw error;
      toast("Solicitação enviada à estação da base");
      await refresh(true);
    } catch (err) { toast(`Erro: ${err.message || err}`); }
    finally { cs.busy = false; }
  }

  async function approveJob(jobId) {
    if (!cs.authorized || cs.busy) return;
    const selected = Array.from(cs.selectedIdsByJob[jobId] || []);
    if (!selected.length) { toast("Selecione pelo menos um processo."); return; }
    if (!window.confirm(`Confirmar envio REAL no SILOMS para ${selected.length} processo(s)?`)) return;
    cs.busy = true;
    try {
      const { error } = await sb().rpc("cockpit_approve_and_enqueue_execute", { p_dry_run_job_id: jobId, p_selected_ids: selected });
      if (error) throw error;
      toast(`Encaminhando ${selected.length} processo(s) no SILOMS…`);
      await refresh(true);
    } catch (err) { toast(`Erro ao aprovar: ${err.message || err}`); }
    finally { cs.busy = false; }
  }

  async function cancelJob(jobId) {
    if (!cs.authorized || cs.busy) return;
    cs.busy = true;
    try {
      const { error } = await sb().rpc("cockpit_cancel_job", { p_job_id: jobId });
      if (error) throw error;
      toast("Solicitação de parada enviada");
      await refresh(true);
    } catch (err) { toast(`Não foi possível parar: ${err.message || err}`); }
    finally { cs.busy = false; }
  }

  function renderBanner(st) {
    const active = cs.jobs.find((j) => ["pending", "claimed", "running"].includes(j.status));
    if (active) {
      return `<div class="ck-banner">
        <div class="ck-banner-text">
          <strong>${esc(jobTitle(active))} em andamento…</strong>
          A estação da base está operando no SILOMS. Você pode interromper a qualquer momento.
        </div>
        <button type="button" class="ck-btn danger" data-ck-cancel="${esc(active.id)}">Parar</button>
      </div>`;
    }
    if (st.code === "offline") {
      return `<div class="ck-banner error"><div class="ck-banner-text"><strong>Estação da base sem sinal</strong>O iMac não responde há mais de 2 minutos. Verifique se está ligado na INTRAER.</div><button type="button" class="ck-btn" data-ck-act="station">Ver estação</button></div>`;
    }
    const latest = cs.jobs[0];
    if (latest && latest.status === "failed" && latest.error_message) {
      const d = diagnoseError(latest.error_message);
      if (d) {
        return `<div class="ck-banner ${d.level === "error" ? "error" : ""}"><div class="ck-banner-text"><strong>${esc(d.title)}</strong>${esc(d.text)}</div>${d.action === "siloms_auth" ? `<button type="button" class="ck-btn primary" data-ck-act="siloms_auth">Abrir login no iMac</button>` : `<button type="button" class="ck-btn" data-open-job="${esc(latest.id)}">Ver detalhes</button>`}</div>`;
      }
    }
    return "";
  }

  function renderInboxView(waiting, activeAlerts) {
    const blocks = [];

    // 1. Lotes ou despachos saneadores aguardando aprovação
    waiting.forEach((job) => {
      const items = Array.isArray(job.preview_items) ? job.preview_items : [];
      const sel = cs.selectedIdsByJob[job.id] || new Set();
      const mins = minsLeft(job.expires_at);
      const isDispatch = job.action === "dispatch";
      blocks.push(`
        <section class="ck-group">
          <div class="ck-group-head">
            <span class="ck-group-label">${isDispatch ? "Encaminhamento pronto para confirmar" : `Prontos para encaminhar (${items.length})`}</span>
            ${items.length > 1 ? `<div style="display:flex;gap:6px;">
              <button type="button" class="ck-btn quiet" data-ck-toggle="${esc(job.id)}" data-mode="all">Todos</button>
              <button type="button" class="ck-btn quiet" data-ck-toggle="${esc(job.id)}" data-mode="none">Nenhum</button>
            </div>` : ""}
          </div>
          <div class="ck-list">
            ${items.map((it) => {
              const id = String(it.doc_id || it.nr_documento || "");
              const checked = sel.has(id);
              const destLabel = it.destino_perfil === "CONTRATOS" ? "Célula / Subseção de Contratos" : (it.destino_perfil || it.proxima_etapa || it.etapa_atual || "");
              return `<label class="ck-mail-row ${checked ? "checked-row" : ""}">
                <input type="checkbox" data-ck-job="${esc(job.id)}" data-ck-id="${esc(id)}" ${checked ? "checked" : ""} style="margin-top:4px;accent-color:var(--accent);width:15px;height:15px;flex-shrink:0;" />
                <div class="ck-mail-body">
                  <div class="ck-mail-top">
                    <span class="ck-mail-sender">${esc(cleanTitle(it.nome || it.assunto || id))}</span>
                    <span class="ck-mail-time tabular">${esc(it.doc_id || "")}</span>
                  </div>
                  <div class="ck-mail-subject">${isDispatch ? `Destino: ${esc(destLabel)}` : (it.assunto ? esc(cleanTitle(it.assunto)) : "Auditado e pronto para envio")}</div>
                  <div class="ck-mail-preview">${it.despacho || it.despacho_sugerido ? `“${esc(it.despacho || it.despacho_sugerido)}”` : `${esc(it.etapa_anterior || "")} → ${esc(destLabel)}`}</div>
                  <div class="ck-mail-tags">
                    ${it.pag ? `<span class="ck-tag tabular">PAG ${esc(it.pag)}</span>` : ""}
                    ${it.precisa_inserir_etapa ? `<span class="ck-tag warn">Inserirá etapa no fluxo</span>` : ""}
                    ${!isDispatch && it.rotina ? `<span class="ck-tag ok">${esc(it.rotina === "autuacao_pos_remessa" ? "Autuação ACI-2" : (it.rotina === "remessa_fiscal" ? "Remessa inicial" : it.rotina))}</span>` : ""}
                  </div>
                </div>
              </label>`;
            }).join("")}
            <div class="ck-batch-bar">
              <span style="font-size:12px;color:var(--text-meta);" class="tabular">${sel.size} selecionado(s)${mins !== null ? ` · válido por ${mins} min` : ""}</span>
              <div style="display:flex;gap:8px;">
                <button type="button" class="ck-btn danger" data-ck-cancel="${esc(job.id)}">Descartar</button>
                <button type="button" class="ck-btn primary" data-ck-approve="${esc(job.id)}">Confirmar envio (${sel.size})</button>
              </div>
            </div>
          </div>
        </section>`);
    });

    // 2. Pendências que exigem decisão (erros de e-mail, Controle Interno, retornos)
    if (activeAlerts.length) {
      blocks.push(`
        <section class="ck-group">
          <div class="ck-group-head">
            <span class="ck-group-label">Atenção necessária (${activeAlerts.length})</span>
          </div>
          <div class="ck-list">
            ${activeAlerts.map((item, idx) => {
              const al = item.alert;
              const actions = buildCleanFallbackActions(al);
              const primary = actions[0] || {};
              const motivo = cleanReasonText(al);
              const isCtrl = al.remetente_categoria === "controle_interno";
              return `<div class="ck-mail-row" data-open-alert="${idx}">
                <span class="ck-unread ${isCtrl ? "error" : "warn"}"></span>
                <div class="ck-mail-body">
                  <div class="ck-mail-top">
                    <span class="ck-mail-sender">${esc(cleanTitle(al.nome || `Subprocesso ${al.doc_id}`))}</span>
                    <span class="ck-mail-time tabular">${esc(al.data_etapa_anterior || fmtDate(item.job.created_at))}</span>
                  </div>
                  <div class="ck-mail-subject">${esc(primary.titulo || "Ação sugerida")}</div>
                  <div class="ck-mail-preview">${esc(motivo)}</div>
                  <div class="ck-mail-tags">
                    <span class="ck-tag ${isCtrl ? "error" : "warn"}">${esc(isCtrl ? "Controle Interno" : (al.alerta_sem_email ? "Ajuste de anexo" : "Retorno"))}</span>
                    ${al.pag ? `<span class="ck-tag tabular">PAG ${esc(al.pag)}</span>` : ""}
                    ${al.etapa_anterior ? `<span class="ck-tag">${esc(al.etapa_anterior)}</span>` : ""}
                  </div>
                </div>
                <span class="ck-chevron">›</span>
              </div>`;
            }).join("")}
          </div>
        </section>`);
    }

    // 3. Ofícios & Mensagens (Fase 2 / 4)
    if (cs.inbox.length) {
      blocks.push(`
        <section class="ck-group">
          <div class="ck-group-head"><span class="ck-group-label">Ofícios &amp; Mensagens (${cs.inbox.length})</span></div>
          <div class="ck-list">
            ${cs.inbox.map((it) => `
              <div class="ck-mail-row" style="cursor:default;">
                <span class="ck-unread ${it.priority === "P1" ? "error" : it.priority === "P2" ? "warn" : ""}"></span>
                <div class="ck-mail-body">
                  <div class="ck-mail-top">
                    <span class="ck-mail-sender">${esc(it.sender || (it.source || "").toUpperCase())}</span>
                    <span class="ck-mail-time tabular">${esc(fmtDate(it.received_at))}</span>
                  </div>
                  <div class="ck-mail-subject">${esc(it.title)}</div>
                  ${Array.isArray(it.summary_bullets) && it.summary_bullets.length ? `<div class="ck-mail-preview">${esc(it.summary_bullets.join(" · "))}</div>` : ""}
                  <div class="ck-mail-tags">
                    <span class="ck-tag">${esc((it.source || "").toUpperCase())}</span>
                    <span class="ck-tag">${esc(it.priority || "P3")}</span>
                    ${it.due_date ? `<span class="ck-tag warn">Prazo ${esc(it.due_date)}</span>` : ""}
                  </div>
                </div>
              </div>`).join("")}
          </div>
        </section>`);
    }

    if (!blocks.length) {
      return `<div class="ck-list"><div class="ck-empty">
        <div class="ck-empty-icon">✓</div>
        <div class="ck-empty-title">Caixa em dia</div>
        <div class="ck-empty-sub">Nenhuma ressalva ou remessa pendente. Clique em <strong>Verificar SILOMS</strong> para auditar novos processos.</div>
      </div></div>`;
    }
    return blocks.join("");
  }

  function renderJobsList(list, emptyMsg) {
    if (!list.length) return `<div class="ck-list"><div class="ck-empty"><div class="ck-empty-title">${esc(emptyMsg)}</div></div></div>`;
    return `<div class="ck-list">${list.map((j) => {
      const cnt = j.mode === "execute" ? (j.result_items?.length || 0) : (j.preview_items?.length || 0);
      const pendN = (j.preview_summary?.pendencias_acao?.length || j.preview_summary?.alertas?.length || 0);
      const isRun = ["pending", "claimed", "running"].includes(j.status);
      const dotCls = j.status === "completed" || j.status === "approved" ? "ok" : (j.status === "failed" ? "error" : (j.status === "awaiting_approval" || isRun ? "warn" : "muted"));
      const sub = j.error_message
        ? (diagnoseError(j.error_message)?.title || j.error_message)
        : (cnt || pendN ? `${cnt} processo(s)${pendN ? ` · ${pendN} pendência(s)` : ""}` : stLabel(j.status));
      return `<div class="ck-mail-row" data-open-job="${esc(j.id)}">
        <span class="ck-unread ${dotCls}"></span>
        <div class="ck-mail-body">
          <div class="ck-mail-top">
            <span class="ck-mail-sender">${esc(jobTitle(j))}</span>
            <span class="ck-mail-time tabular">${esc(fmtDate(j.created_at))}</span>
          </div>
          <div class="ck-mail-preview">${esc(sub)}</div>
        </div>
        ${isRun ? `<button type="button" class="ck-btn danger" style="height:26px;padding:0 10px;font-size:11px;" data-ck-cancel="${esc(j.id)}">Parar</button>` : `<span class="ck-chevron">›</span>`}
      </div>`;
    }).join("")}</div>`;
  }

  function render() {
    const st = agentStatus();
    const waiting = cs.jobs.filter((j) => j.status === "awaiting_approval");
    const activeAlerts = getActiveAlerts();
    const inboxBadge = waiting.length + activeAlerts.length + cs.inbox.length;
    const sentJobs = cs.jobs.filter((j) => j.mode === "execute" && j.status === "completed");
    const scopeVal = cs.form.allFlows ? "all_flows" : cs.form.rotina;

    const subtitle = inboxBadge
      ? `${activeAlerts.length ? `${activeAlerts.length} pendência(s)` : ""}${activeAlerts.length && waiting.length ? " · " : ""}${waiting.length ? `${waiting.length} aguardando confirmação` : ""}` || `${inboxBadge} item(ns) na caixa`
      : "Tudo em dia · Auditoria automática de anexos ativa";

    return `<div class="ck-wrap" id="ck-root">
      <div class="ck-topbar">
        <div>
          <h2 class="ck-title">Cabine</h2>
          <div class="ck-sub">${esc(subtitle)}</div>
        </div>
        <div class="ck-top-right">
          <button type="button" class="ck-station-pill" data-ck-act="station" title="Status da estação e preferências">
            <span class="ck-dot ${esc(st.code)}"></span>
            <span>${esc(st.label)}</span>
          </button>
          <button type="button" class="ck-btn icon-only" data-ck-act="cmd" title="Atalhos (⌘K)">⌘</button>
        </div>
      </div>

      ${renderBanner(st)}

      <div class="ck-toolbar">
        <div class="ck-seg">
          <button type="button" class="ck-seg-btn ${cs.view === "inbox" ? "active" : ""}" data-ck-view="inbox">Caixa${inboxBadge ? `<span class="ck-seg-count tabular">${inboxBadge}</span>` : ""}</button>
          <button type="button" class="ck-seg-btn ${cs.view === "sent" ? "active" : ""}" data-ck-view="sent">Enviados</button>
          <button type="button" class="ck-seg-btn ${cs.view === "history" ? "active" : ""}" data-ck-view="history">Atividade</button>
        </div>
        <div class="ck-action-bar">
          <select id="ck-scope" class="ck-select-quiet" aria-label="Escopo da verificação">
            <option value="todas" ${scopeVal === "todas" ? "selected" : ""}>Empenhos</option>
            <option value="remessa" ${scopeVal === "remessa" ? "selected" : ""}>Remessa</option>
            <option value="autuacao" ${scopeVal === "autuacao" ? "selected" : ""}>Autuação</option>
            <option value="all_flows" ${scopeVal === "all_flows" ? "selected" : ""}>Todos os fluxos</option>
          </select>
          <button type="button" class="ck-btn primary" data-ck-act="verify">Verificar SILOMS</button>
        </div>
      </div>

      ${cs.view === "inbox"
        ? renderInboxView(waiting, activeAlerts)
        : cs.view === "sent"
          ? renderJobsList(sentJobs, "Nenhum envio registrado ainda.")
          : renderJobsList(cs.jobs.slice(0, 15), "Nenhuma atividade recente.")}
    </div>`;
  }

  function afterRender() {
    const root = document.getElementById("ck-root");
    if (!root) return;
    const sc = root.querySelector("#ck-scope");
    if (sc) {
      sc.onchange = () => {
        if (sc.value === "all_flows") { cs.form.rotina = "todas"; cs.form.allFlows = true; }
        else { cs.form.rotina = sc.value; cs.form.allFlows = false; }
      };
    }

    const activeAlerts = getActiveAlerts();

    root.onclick = (e) => {
      const cn = e.target.closest("[data-ck-cancel]");
      if (cn) { e.stopPropagation(); return cancelJob(cn.dataset.ckCancel); }

      const vw = e.target.closest("[data-ck-view]");
      if (vw) { cs.view = vw.dataset.ckView; return rerender(); }

      const act = e.target.closest("[data-ck-act]");
      if (act) {
        const k = act.dataset.ckAct;
        if (k === "station") return openSheet({ type: "station" });
        if (k === "cmd") return openCmd();
        if (k === "siloms_auth") return enqueueJob("siloms", "auth", "read_only", {});
        if (k === "verify") {
          const p = { rotina: cs.form.rotina, all_flows: cs.form.allFlows, headless: cs.form.headless };
          if (cs.form.limit) p.limit = Number(cs.form.limit);
          if (cs.form.despacho.trim()) p.despacho = cs.form.despacho.trim();
          return enqueueJob("siloms", "run", "dry_run", p);
        }
      }

      const alRow = e.target.closest("[data-open-alert]");
      if (alRow) {
        const item = activeAlerts[Number(alRow.dataset.openAlert)];
        if (item) openSheet({ type: "alert", data: item });
        return;
      }

      const jobRow = e.target.closest("[data-open-job]");
      if (jobRow) {
        const job = cs.jobs.find((x) => x.id === jobRow.dataset.openJob);
        if (job) openSheet({ type: "job", data: job });
        return;
      }

      const ap = e.target.closest("[data-ck-approve]");
      if (ap) return approveJob(ap.dataset.ckApprove);

      const tg = e.target.closest("[data-ck-toggle]");
      if (tg) {
        const jid = tg.dataset.ckToggle, job = cs.jobs.find((x) => x.id === jid);
        if (!job) return;
        cs.selectedIdsByJob[jid] = tg.dataset.mode === "all"
          ? new Set((job.preview_items || []).map((x) => String(x.doc_id || x.nr_documento || "")).filter(Boolean))
          : new Set();
        return rerender();
      }
    };

    root.onchange = (e) => {
      const cb = e.target.closest("[data-ck-job]");
      if (!cb) return;
      const jid = cb.dataset.ckJob, id = cb.dataset.ckId;
      if (!cs.selectedIdsByJob[jid]) cs.selectedIdsByJob[jid] = new Set();
      cb.checked ? cs.selectedIdsByJob[jid].add(id) : cs.selectedIdsByJob[jid].delete(id);
      const btn = root.querySelector(`[data-ck-approve="${jid}"]`);
      if (btn) btn.textContent = `Confirmar envio (${cs.selectedIdsByJob[jid].size})`;
    };
  }

  async function init(userId) {
    if (userId !== OWNER_UUID) { teardown(); return false; }
    const { data, error } = await sb().rpc("is_cockpit_owner");
    if (error || data !== true) { teardown(); return false; }
    cs.authorized = true; cs.userId = userId;
    ensureTabMounted(); bindSpeculativeTabPrefetch(); ensureOverlays(); bindKeys(); subscribe();
    if (hydrateCockpitCache()) { updateTabDot(); rerender(); }
    await refresh(true);
    return true;
  }

  function teardown() {
    cs.authorized = false; cs.userId = null;
    if (cs.channel && sb()) { try { sb().removeChannel(cs.channel); } catch {} }
    cs.channel = null;
    if (cs.pollTimer) { clearInterval(cs.pollTimer); cs.pollTimer = null; }
    if (cs.tickTimer) { clearInterval(cs.tickTimer); cs.tickTimer = null; }
    closeCmd(); closeSheet();
    const b = document.querySelector('.tab-btn[data-tab="cockpit"]'); if (b) b.remove();
    const inner = document.querySelector(".tab-bar-inner"); if (inner) inner.classList.remove("has-cockpit");
    if (host().ui?.tab === "cockpit" && host().switchTab) host().switchTab("overview");
  }

  window.SCONT_COCKPIT = {
    init, teardown, refresh, ensureTabMounted, render, afterRender, openCmd,
    openDrawer: () => openSheet({ type: "station" }),
    isAuthorized: () => cs.authorized,
  };
})();
