/* ============================================================================
   OBSERVATORIO DE INTELIGENCIA HIDROTERRITORIAL v6.2
   Módulo: sti_escenarios.js
   1. Modo Cabina Fija (6 KPIs + Mapa + Evolución Multivariable siempre visibles)
   2. Botón "↺ Valores Reales" (restaura controles y línea base real de la cuenca)
   3. Gestor Multi-Escenario (guardar, comparar tabla + SVG, exportar JSON/PDF)
   ============================================================================ */
(() => {
  const STORAGE_KEY = 'sti_escenarios_v62';
  let cockpitPinned = true;
  let baselineControls = null;
  let modalEl = null;

  // ================= 1. ESTILOS CABINA FIJA + COMPARADOR =================
  function ensureStyles() {
    if (document.getElementById('stiEscenariosStyles')) return;
    const st = document.createElement('style');
    st.id = 'stiEscenariosStyles';
    st.textContent = `
      @media (min-width: 1180px) {
        html.sti-cockpit-pinned,
        body.sti-cockpit-pinned {
          height: 100vh;
          overflow: hidden !important;
        }
        body.sti-cockpit-pinned .workspace.cockpit {
          height: calc(100vh - var(--sti-ws-top, 128px) - 6px) !important;
          max-height: calc(100vh - var(--sti-ws-top, 128px) - 6px) !important;
          overflow: hidden !important;
          align-items: stretch !important;
        }
        body.sti-cockpit-pinned .workspace.cockpit > * {
          height: 100%;
          min-height: 0;
          overflow-y: auto;
          overflow-x: hidden;
          padding-right: 4px;
          scrollbar-width: thin;
          scrollbar-color: rgba(56,189,248,0.45) rgba(15,23,42,0.4);
        }
        body.sti-cockpit-pinned .sti-sticky-evol {
          position: sticky;
          top: 0;
          z-index: 18;
          background: #0b1426;
          box-shadow: 0 8px 18px rgba(2, 6, 23, 0.72);
          border-bottom: 1px solid rgba(56, 189, 248, 0.35);
        }
      }
      #stiEscModal {
        position: fixed; inset: 0; z-index: 99998; display: none;
        background: rgba(2, 6, 23, 0.82); align-items: center; justify-content: center; padding: 14px;
      }
      #stiEscBox {
        width: min(1040px, 96vw); max-height: 88vh; overflow-y: auto;
        background: #0b1426; border: 1px solid #38bdf8; border-radius: 10px;
        padding: 16px 18px; color: #e2e8f0; box-shadow: 0 18px 46px rgba(0,0,0,0.72);
      }
      .sti-esc-tbl { width: 100%; border-collapse: collapse; font-size: 11.8px; margin-top: 10px; }
      .sti-esc-tbl th, .sti-esc-tbl td {
        padding: 6px 8px; border-bottom: 1px solid rgba(148,163,184,0.2); text-align: left; vertical-align: middle;
      }
      .sti-esc-tbl th {
        background: rgba(15,23,42,0.92); color: #7dd3fc; font-size: 10.8px; text-transform: uppercase;
      }
      .sti-delta-pos { color: #34d399; font-size: 10.5px; font-weight: 700; margin-left: 4px; }
      .sti-delta-neg { color: #fb7185; font-size: 10.5px; font-weight: 700; margin-left: 4px; }
      .sti-delta-neu { color: #94a3b8; font-size: 10.5px; margin-left: 4px; }
    `;
    document.head.appendChild(st);
  }

  function markStickyEvolutionCard() {
    const cWater = document.getElementById('stiChartWater');
    if (!cWater) return;
    let node = cWater.parentElement;
    while (node && node.parentElement) {
      if (node.parentElement.parentElement && node.parentElement.parentElement.classList.contains('workspace')) {
        node.classList.add('sti-sticky-evol');
        break;
      }
      node = node.parentElement;
    }
  }

  function hideLegacyBridgeChip() {
    const bar = document.getElementById('stiOverlayBar');
    if (!bar) return;
    bar.querySelectorAll('button').forEach(btn => {
      if (/Isocronas\s+Puente/i.test(btn.textContent || '')) btn.style.display = 'none';
    });
  }

  function syncCockpitPin() {
    const ws = document.querySelector('.workspace.cockpit');
    const isTab4 = Boolean(ws && ws.offsetParent !== null && window.innerWidth >= 1180);
    const active = cockpitPinned && isTab4;

    if (active) {
      if (window.scrollY > 0) window.scrollTo(0, 0);
      const topPx = Math.max(96, Math.round(ws.getBoundingClientRect().top));
      document.documentElement.style.setProperty('--sti-ws-top', `${topPx}px`);
      markStickyEvolutionCard();
    }

    document.documentElement.classList.toggle('sti-cockpit-pinned', active);
    document.body.classList.toggle('sti-cockpit-pinned', active);

    const btn = document.getElementById('btnToggleCockpitPin');
    if (btn) {
      btn.textContent = cockpitPinned ? '📌 Cabina Fija' : '📌 Cabina Libre';
      btn.style.borderColor = cockpitPinned ? '#34d399' : '#64748b';
      btn.style.color = cockpitPinned ? '#6ee7b7' : '#cbd5e1';
    }
  }

  // ================= 2. LÍNEA BASE REAL Y RESETEO =================
  function getActiveBasinMeta() {
    const ab = window.STISupabase && window.STISupabase.getActiveBasin && window.STISupabase.getActiveBasin();
    if (ab && ab.codigo) {
      return {
        key: `${ab.nivel || 'nss1'}_${ab.codigo}`,
        nivel: ab.nivel || 'nss1',
        codigo: ab.codigo,
        nombre: ab.nombre || ab.label || ab.codigo
      };
    }
    return { key: 'sintetica', nivel: 'sintetica', codigo: 'custom', nombre: 'Escenario Actual' };
  }

  function snapshotControls() {
    const snap = {};
    const panel = document.querySelector('.col-controls') || document.querySelector('.workspace.cockpit > :last-child');
    if (!panel) return snap;
    panel.querySelectorAll('input[id], select[id]').forEach(el => {
      if (/sb|supabase|key|url|filter|search|file|geojson|basin|cuenca|nivel/i.test(el.id)) return;
      if (el.type === 'checkbox' || el.type === 'radio') snap[el.id] = { t: 'chk', v: el.checked };
      else if (el.type !== 'file' && el.type !== 'password') snap[el.id] = { t: 'val', v: el.value };
    });
    return snap;
  }

  function applyControlsSnapshot(snap) {
    if (!snap) return;
    Object.entries(snap).forEach(([id, item]) => {
      const el = document.getElementById(id);
      if (!el) return;
      if (item.t === 'chk') {
        if (el.checked !== item.v) {
          el.checked = item.v;
          el.dispatchEvent(new Event('change', { bubbles: true }));
        }
      } else if (String(el.value) !== String(item.v)) {
        el.value = item.v;
        el.dispatchEvent(new Event('input', { bubbles: true }));
        el.dispatchEvent(new Event('change', { bubbles: true }));
      }
    });
  }

  function captureBaseline() {
    baselineControls = snapshotControls();
  }

  function resetToRealValues() {
    if (baselineControls) applyControlsSnapshot(baselineControls);

    const volRange = document.getElementById('stiVolResRange');
    if (volRange) {
      volRange.value = '50';
      volRange.dispatchEvent(new Event('input', { bubbles: true }));
    }

    const ab = window.STISupabase && window.STISupabase.getActiveBasin && window.STISupabase.getActiveBasin();
    const btnLoadReal = Array.from(document.querySelectorAll('button'))
      .find(b => /Cargar cuenca real/i.test((b.textContent || '').trim()));
    const btnReiniciar = Array.from(document.querySelectorAll('button'))
      .find(b => /^Reiniciar$/i.test((b.textContent || '').trim()));

    if (ab && ab.codigo && btnLoadReal) {
      btnLoadReal.click();
    } else if (btnReiniciar) {
      btnReiniciar.click();
    }
    showToast('↺ Valores reales y línea base restaurados.');
  }

  // ================= 3. LECTURA DE MÉTRICAS Y ESCENARIOS =================
  function parseNum(txt, regex) {
    const m = String(txt || '').match(regex);
    if (!m) return null;
    const n = Number(m[1].replace(/\s/g, '').replace(',', '.'));
    return Number.isFinite(n) ? n : null;
  }

  function parsePopString(txt) {
    const s = String(txt || '');
    let m = s.match(/([\d.,]+)\s*M\b/i);
    if (m) return Math.round(Number(m[1].replace(',', '.')) * 1e6);
    m = s.match(/([\d.,]+)\s*k\b/i);
    if (m) return Math.round(Number(m[1].replace(',', '.')) * 1e3);
    m = s.match(/([\d.]+)/);
    if (m) return Math.round(Number(m[1].replace(/\./g, '')));
    return null;
  }

  function readLiveMetrics() {
    const kpiBar = document.getElementById('kpiBar');
    const cards = kpiBar ? Array.from(kpiBar.querySelectorAll('.kpi')) : [];
    const cardTxt = i => (cards[i] ? cards[i].textContent.replace(/\s+/g, ' ').trim() : '');

    const c0 = cardTxt(0);
    const c1 = cardTxt(1);
    const c2 = cardTxt(2);
    const c3 = cardTxt(3);

    const anio = parseNum(c0, /A[ñn]o\s*(\d+)/i) ?? 0;
    const pop = parsePopString(cards[1] ? (cards[1].querySelector('.value')?.textContent || c1) : c1);
    const ptapPct = parseNum(c2, /(\d+(?:[.,]\d+)?)%/);
    const acuifPct = parseNum(c2, /\/\s*(\d+(?:[.,]\d+)?)%/);
    const isti = parseNum(c3, /(\d+(?:[.,]\d+)?)\s*\/\s*100/);
    const odMgL = parseNum(c3, /(\d+(?:[.,]\d+)?)\s*mg\/L/i);
    const pm25 = parseNum(c3, /PM2\.5\s*(\d+(?:[.,]\d+)?)/i);
    const bosqueHa = parseNum(c3.replace(/\.(?=\d{3}\b)/g, ''), /Bosq\s*(\d+(?:[.,]\d+)?)/i);

    const isseBadge = document.body.innerText.match(/ISSE\s*(\d+)\s*\/\s*100/i);
    const isse = isseBadge ? Number(isseBadge[1]) : null;
    const iuaMatch = document.body.innerText.match(/IUA\s*(?:estimado|Real)?[^0-9]*(\d+(?:[.,]\d+)?)%/i);
    const iuaPct = iuaMatch ? Number(iuaMatch[1].replace(',', '.')) : null;

    const limVal = cards[4] ? (cards[4].querySelector('.value')?.textContent || '').trim() : '—';
    const firstLim = cards[5] ? (cards[5].querySelector('.value')?.textContent || '').trim() : 'Sin superar';

    return { anio, pop, ptapPct, acuifPct, isti, isse, iuaPct, odMgL, pm25, bosqueHa, limVal, firstLim };
  }

  function loadStore() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      const parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed : [];
    } catch (_) {
      return [];
    }
  }

  function saveStore(list) {
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(list)); } catch (_) {}
    updateCompareBadge();
  }

  function saveCurrentScenario() {
    const meta = getActiveBasinMeta();
    const m = readLiveMetrics();
    const list = loadStore();
    const sameBasin = list.filter(s => s.basinKey === meta.key);
    const defName = `E${sameBasin.length + 1} · Año ${m.anio} (${2026 + m.anio})`;
    const nombre = window.prompt(`Nombre del escenario para ${meta.nombre}:`, defName);
    if (!nombre || !nombre.trim()) return;

    list.push({
      id: `esc_${Date.now()}`,
      nombre: nombre.trim(),
      createdAt: new Date().toLocaleString('es-CO'),
      basinKey: meta.key,
      basinName: meta.nombre,
      nivel: meta.nivel,
      codigo: meta.codigo,
      metrics: m,
      controls: snapshotControls(),
      poter: (window.STIMatrizPoter && window.STIMatrizPoter.getState) ? window.STIMatrizPoter.getState() : null,
      poterSummary: (window.STIMatrizPoter && window.STIMatrizPoter.getSummary) ? window.STIMatrizPoter.getSummary() : null
    });
    saveStore(list);
    showToast(`💾 Escenario "${nombre.trim()}" guardado.`);
  }

  function fmt(v, unit = '', dec = 1) {
    if (v === null || v === undefined || !Number.isFinite(Number(v))) return '—';
    return `${Number(v).toLocaleString('es-CO', { maximumFractionDigits: dec })}${unit}`;
  }

  function deltaBadge(cur, base, higherIsBetter = true, unit = '', dec = 1) {
    if (cur == null || base == null || !Number.isFinite(cur) || !Number.isFinite(base)) return '';
    const d = cur - base;
    if (Math.abs(d) < 0.05) return '<span class="sti-delta-neu">(=)</span>';
    const good = higherIsBetter ? (d > 0) : (d < 0);
    const cls = good ? 'sti-delta-pos' : 'sti-delta-neg';
    const sign = d > 0 ? '+' : '';
    return `<span class="${cls}">(${sign}${d.toLocaleString('es-CO', { maximumFractionDigits: dec })}${unit})</span>`;
  }

  function buildComparisonSvg(scenarios) {
    if (!scenarios.length) return '';
    const w = 680, padL = 140, padR = 26, padT = 22, rowH = 26;
    const barW = w - padL - padR;
    const h = padT + scenarios.length * rowH + 14;
    const rows = scenarios.map((sc, idx) => {
      const y = padT + idx * rowH;
      const isti = Math.max(0, Math.min(100, Number(sc.metrics.isti) || 0));
      const isse = Math.max(0, Math.min(100, Number(sc.metrics.isse) || 0));
      const lbl = sc.nombre.length > 21 ? sc.nombre.slice(0, 20) + '…' : sc.nombre;
      return `
        <text x="${padL - 8}" y="${y + 12}" fill="#e2e8f0" font-size="10.5" text-anchor="end">${lbl}</text>
        <rect x="${padL}" y="${y + 1}" width="${barW}" height="7" rx="3" fill="rgba(148,163,184,0.16)"/>
        <rect x="${padL}" y="${y + 1}" width="${(isti / 100) * barW}" height="7" rx="3" fill="#38bdf8"/>
        <text x="${padL + (isti / 100) * barW + 4}" y="${y + 8}" fill="#7dd3fc" font-size="9.5">${isti}</text>
        <rect x="${padL}" y="${y + 10}" width="${barW}" height="7" rx="3" fill="rgba(148,163,184,0.16)"/>
        <rect x="${padL}" y="${y + 10}" width="${(isse / 100) * barW}" height="7" rx="3" fill="#34d399"/>
        <text x="${padL + (isse / 100) * barW + 4}" y="${y + 17}" fill="#6ee7b7" font-size="9.5">${isse}</text>
      `;
    }).join('');
    return `
      <svg viewBox="0 0 ${w} ${h}" width="100%" style="background:#070e1d; border:1px solid rgba(56,189,248,0.28); border-radius:8px; margin-top:8px;">
        <text x="${padL}" y="13" fill="#7dd3fc" font-size="10" font-weight="700">■ ISTI (0-100)</text>
        <text x="${padL + 95}" y="13" fill="#34d399" font-size="10" font-weight="700">■ ISSE (0-100)</text>
        ${rows}
      </svg>
    `;
  }

  function exportPrintableReport(scenarios, basinName) {
    if (!scenarios.length) return;
    const base = scenarios[0].metrics;
    const trs = scenarios.map((sc, i) => {
      const m = sc.metrics;
      return `<tr>
        <td><strong>${sc.nombre}</strong><br><small style="color:#64748b">${sc.createdAt}</small>${(sc.poterSummary && sc.poterSummary.activeCount > 0) ? `<div style="font-size:9.8px;color:#b45309;font-weight:700;">POTER: ${sc.poterSummary.activeCount} hitos · $${sc.poterSummary.capexMUsd}M USD</div>` : ''}</td>
        ${(sc.poterSummary && sc.poterSummary.activeCount > 0) ? `<div style="font-size:9.8px;color:#fbbf24;">POTER: ${sc.poterSummary.activeCount} hitos · $${sc.poterSummary.capexMUsd}M USD</div>` : ''}
        <td>Año ${m.anio} (${2026 + m.anio})</td>
        <td>${fmt(m.pop, '', 0)}</td>
        <td><strong>${fmt(m.isti, '/100', 0)}</strong> ${i > 0 ? deltaBadge(m.isti, base.isti, true, '', 0) : ''}</td>
        <td><strong>${fmt(m.isse, '/100', 0)}</strong> ${i > 0 ? deltaBadge(m.isse, base.isse, true, '', 0) : ''}</td>
        <td>${fmt(m.iuaPct, '%', 1)} ${i > 0 ? deltaBadge(m.iuaPct, base.iuaPct, false, '%', 1) : ''}</td>
        <td>${fmt(m.odMgL, ' mg/L', 1)} ${i > 0 ? deltaBadge(m.odMgL, base.odMgL, true, '', 1) : ''}</td>
        <td>${fmt(m.bosqueHa, ' ha', 0)} ${i > 0 ? deltaBadge(m.bosqueHa, base.bosqueHa, true, '', 0) : ''}</td>
        <td>${fmt(m.pm25, ' µg/m³', 1)} ${i > 0 ? deltaBadge(m.pm25, base.pm25, false, '', 1) : ''}</td>
        <td>${m.limVal}</td>
      </tr>`;
    }).join('');

    const html = `<!DOCTYPE html><html lang="es"><head><meta charset="UTF-8"/>
      <title>Comparación Multi-Escenario — ${basinName}</title>
      <style>
        body{font-family:'Segoe UI',system-ui,sans-serif;margin:18px;color:#0f172a;background:#f1f5f9;}
        .sheet{max-width:1050px;margin:0 auto;background:#fff;padding:22px 26px;border-radius:10px;box-shadow:0 6px 24px rgba(15,23,42,.12);}
        h1{margin:0 0 4px;font-size:18px;color:#0c4a6e;}
        .sub{font-size:12px;color:#475569;margin-bottom:14px;}
        table{width:100%;border-collapse:collapse;font-size:11.5px;}
        th,td{padding:7px 6px;border-bottom:1px solid #cbd5e1;text-align:left;}
        th{background:#e2e8f0;color:#0f172a;font-size:10.5px;text-transform:uppercase;}
        .sti-delta-pos{color:#059669;font-weight:700;font-size:10px;}
        .sti-delta-neg{color:#be123c;font-weight:700;font-size:10px;}
        .sti-delta-neu{color:#64748b;font-size:10px;}
        .bar{display:flex;justify-content:flex-end;gap:8px;margin-bottom:10px;}
        button{border:none;border-radius:6px;padding:7px 14px;background:#0369a1;color:#fff;font-weight:600;cursor:pointer;}
        @media print{@page{size:letter landscape;margin:10mm;}body{background:#fff;margin:0;}.bar{display:none;}.sheet{box-shadow:none;padding:0;}}
      </style></head><body>
      <div class="bar"><button onclick="window.print()">🖨️ Imprimir / Guardar PDF</button></div>
      <div class="sheet">
        <h1>Análisis Comparativo Multi-Escenario · ${basinName}</h1>
        <div class="sub">Observatorio de Inteligencia HidroTerritorial v6.2 · Línea de referencia: ${scenarios[0].nombre} · Generado: ${new Date().toLocaleString('es-CO')}</div>
        <table>
          <thead><tr><th>Escenario</th><th>Horizonte</th><th>Población</th><th>ISTI</th><th>ISSE</th><th>IUA Real</th><th>Río (OD)</th><th>Bosque</th><th>PM2.5</th><th>Factor Limitante</th></tr></thead>
          <tbody>${trs}</tbody>
        </table>
      </div></body></html>`;
    const win = window.open('', '_blank');
    if (win) { win.document.write(html); win.document.close(); }
  }

  function renderModal() {
    if (!modalEl) {
      modalEl = document.createElement('div');
      modalEl.id = 'stiEscModal';
      modalEl.addEventListener('click', e => { if (e.target === modalEl) modalEl.style.display = 'none'; });
      document.body.appendChild(modalEl);
    }

    const meta = getActiveBasinMeta();
    const all = loadStore();
    const current = all.filter(s => s.basinKey === meta.key);
    const list = current.length ? current : all;
    const base = list[0] ? list[0].metrics : null;

    const rowsHtml = list.length ? list.map((sc, i) => {
      const m = sc.metrics;
      return `<tr>
        <td><strong>${sc.nombre}</strong><div style="font-size:10px;color:#94a3b8">${sc.basinName} · ${sc.createdAt}</div>${(sc.poterSummary && sc.poterSummary.activeCount > 0) ? `<div style="font-size:9.8px;color:#fbbf24;">POTER: ${sc.poterSummary.activeCount} hitos · $${sc.poterSummary.capexMUsd}M USD</div>` : ''}</td>
        ${(sc.poterSummary && sc.poterSummary.activeCount > 0) ? `<div style="font-size:9.8px;color:#fbbf24;">POTER: ${sc.poterSummary.activeCount} hitos · $${sc.poterSummary.capexMUsd}M USD</div>` : ''}
        <td>Año ${m.anio}<br><span style="font-size:10px;color:#94a3b8">(${2026 + m.anio})</span></td>
        <td>${fmt(m.pop, '', 0)}</td>
        <td><strong>${fmt(m.isti, '', 0)}</strong>${i > 0 ? deltaBadge(m.isti, base.isti, true, '', 0) : ''}</td>
        <td><strong>${fmt(m.isse, '', 0)}</strong>${i > 0 ? deltaBadge(m.isse, base.isse, true, '', 0) : ''}</td>
        <td>${fmt(m.iuaPct, '%', 1)}${i > 0 ? deltaBadge(m.iuaPct, base.iuaPct, false, '%', 1) : ''}</td>
        <td>${fmt(m.odMgL, ' mg/L', 1)}${i > 0 ? deltaBadge(m.odMgL, base.odMgL, true, '', 1) : ''}</td>
        <td>${fmt(m.bosqueHa, ' ha', 0)}${i > 0 ? deltaBadge(m.bosqueHa, base.bosqueHa, true, '', 0) : ''}</td>
        <td>${fmt(m.pm25, '', 1)}${i > 0 ? deltaBadge(m.pm25, base.pm25, false, '', 1) : ''}</td>
        <td style="font-size:10.8px">${m.limVal}</td>
        <td style="white-space:nowrap;">
          <button type="button" class="btn sm sti-apply-esc" data-id="${sc.id}" title="Reaplicar parámetros de este escenario" style="font-size:10px;padding:3px 6px;">Cargar</button>
          <button type="button" class="btn sm sti-del-esc" data-id="${sc.id}" title="Eliminar escenario" style="font-size:10px;padding:3px 6px;border-color:#f43f5e;color:#fda4af;">✕</button>
        </td>
      </tr>`;
    }).join('') : `<tr><td colspan="11" style="text-align:center;padding:18px;color:#94a3b8;">Aún no hay escenarios guardados. Ajusta controles o simula hasta un horizonte (p. ej. 2050) y pulsa <strong>💾 Guardar Esc.</strong>.</td></tr>`;

    modalEl.innerHTML = `
      <div id="stiEscBox">
        <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px; border-bottom:1px solid rgba(56,189,248,0.3); padding-bottom:8px;">
          <div>
            <strong style="font-size:14px; color:#7dd3fc;">📊 Comparador Multi-Escenario · ${meta.nombre}</strong>
            <div style="font-size:11px; color:#94a3b8;">Los deltas (Δ) se calculan frente al primer escenario guardado de la tabla.</div>
          </div>
          <div style="display:flex; gap:6px; flex-wrap:wrap;">
            <button type="button" id="btnEscSaveNow" class="btn sm" style="border-color:#34d399;color:#6ee7b7;">+ Guardar estado actual</button>
            <button type="button" id="btnEscExportJson" class="btn sm">Exportar JSON</button>
            <button type="button" id="btnEscImportJson" class="btn sm">Importar JSON</button>
            <button type="button" id="btnEscPrintPdf" class="btn sm" style="border-color:#38bdf8;color:#7dd3fc;">🖨️ Ficha PDF</button>
            <button type="button" id="btnEscClose" class="btn sm">Cerrar ✕</button>
          </div>
        </div>
        ${buildComparisonSvg(list)}
        <div style="overflow-x:auto;">
          <table class="sti-esc-tbl">
            <thead>
              <tr><th>Escenario</th><th>Horizonte</th><th>Población</th><th>ISTI</th><th>ISSE</th><th>IUA Real</th><th>OD</th><th>Bosque</th><th>PM2.5</th><th>Limitante</th><th>Acciones</th></tr>
            </thead>
            <tbody>${rowsHtml}</tbody>
          </table>
        </div>
        <input type="file" id="stiEscFileIn" accept=".json" style="display:none;" />
      </div>`;

    modalEl.style.display = 'flex';
    document.getElementById('btnEscClose')?.addEventListener('click', () => { modalEl.style.display = 'none'; });
    document.getElementById('btnEscSaveNow')?.addEventListener('click', () => { saveCurrentScenario(); renderModal(); });
    document.getElementById('btnEscPrintPdf')?.addEventListener('click', () => exportPrintableReport(list, meta.nombre));
    document.getElementById('btnEscExportJson')?.addEventListener('click', () => {
      const blob = new Blob([JSON.stringify(list, null, 2)], { type: 'application/json' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = `Escenarios_${meta.codigo}_${new Date().toISOString().slice(0,10)}.json`;
      a.click();
    });
    document.getElementById('btnEscImportJson')?.addEventListener('click', () => document.getElementById('stiEscFileIn')?.click());
    document.getElementById('stiEscFileIn')?.addEventListener('change', e => {
      const file = e.target.files && e.target.files[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => {
        try {
          const imported = JSON.parse(String(reader.result || '[]'));
          if (Array.isArray(imported)) {
            saveStore([...loadStore(), ...imported]);
            renderModal();
            showToast(`📥 Importados ${imported.length} escenarios.`);
          }
        } catch (err) {
          alert('Archivo JSON inválido: ' + err.message);
        }
      };
      reader.readAsText(file);
    });
    modalEl.querySelectorAll('.sti-del-esc').forEach(btn => {
      btn.addEventListener('click', () => {
        saveStore(loadStore().filter(x => x.id !== btn.dataset.id));
        renderModal();
      });
    });
    modalEl.querySelectorAll('.sti-apply-esc').forEach(btn => {
      btn.addEventListener('click', () => {
        const found = loadStore().find(x => x.id === btn.dataset.id);
        if (found && found.controls) {
          applyControlsSnapshot(found.controls);
          if (found.poter && window.STIMatrizPoter && window.STIMatrizPoter.loadState) {
                             window.STIMatrizPoter.loadState(found.poter);
                         }
          modalEl.style.display = 'none';
          showToast(`✅ Parámetros de "${found.nombre}" aplicados. Pulsa Iniciar para correr.`);
        }
      });
    });
  }

  // ================= 4. BOTONERA Y NOTIFICACIONES =================
  function showToast(msg) {
    let t = document.getElementById('stiToastV62');
    if (!t) {
      t = document.createElement('div');
      t.id = 'stiToastV62';
      t.style.cssText = 'position:fixed;bottom:16px;right:16px;z-index:99999;background:#0c4a6e;color:#e0f2fe;border:1px solid #38bdf8;border-radius:8px;padding:8px 14px;font-size:12px;font-weight:600;box-shadow:0 8px 24px rgba(0,0,0,0.5);transition:opacity 0.25s;';
      document.body.appendChild(t);
    }
    t.textContent = msg;
    t.style.opacity = '1';
    clearTimeout(t._tm);
    t._tm = setTimeout(() => { t.style.opacity = '0'; }, 3200);
  }

  function updateCompareBadge() {
    const btn = document.getElementById('btnCompareScenarios');
    if (!btn) return;
    const meta = getActiveBasinMeta();
    const all = loadStore();
    const cnt = all.filter(s => s.basinKey === meta.key).length || all.length;
    btn.textContent = `📊 Escenarios (${cnt})`;
  }

  function attachButtons() {
    const freezeBtn = document.getElementById('btnFreezeGhost');
    if (freezeBtn && freezeBtn.parentElement && !document.getElementById('btnToggleCockpitPin')) {
      const parent = freezeBtn.parentElement;

      const btnPin = document.createElement('button');
      btnPin.id = 'btnToggleCockpitPin';
      btnPin.type = 'button';
      btnPin.className = 'btn sm';
      btnPin.textContent = '📌 Cabina Fija';
      btnPin.title = 'Mantener visibles los 6 KPIs, el mapa y Evolución Multivariable al deslizar';
      btnPin.style.cssText = 'font-size:0.72rem; margin-right:4px;';
      btnPin.addEventListener('click', () => { cockpitPinned = !cockpitPinned; syncCockpitPin(); });

      const btnSave = document.createElement('button');
      btnSave.id = 'btnSaveScenario';
      btnSave.type = 'button';
      btnSave.className = 'btn sm';
      btnSave.textContent = '💾 Guardar Esc.';
      btnSave.title = 'Guardar escenario actual (parámetros y KPIs) para comparación';
      btnSave.style.cssText = 'font-size:0.72rem; margin-right:4px; border-color:#34d399; color:#6ee7b7;';
      btnSave.addEventListener('click', saveCurrentScenario);

      const btnCmp = document.createElement('button');
      btnCmp.id = 'btnCompareScenarios';
      btnCmp.type = 'button';
      btnCmp.className = 'btn sm';
      btnCmp.textContent = '📊 Escenarios (0)';
      btnCmp.title = 'Abrir matriz comparativa de escenarios guardados y exportar PDF';
      btnCmp.style.cssText = 'font-size:0.72rem; margin-right:4px; border-color:#a855f7; color:#d8b4fe;';
      btnCmp.addEventListener('click', renderModal);

      parent.insertBefore(btnPin, freezeBtn);
      parent.insertBefore(btnSave, freezeBtn);
      parent.insertBefore(btnCmp, freezeBtn);
      updateCompareBadge();
    }

    if (!document.getElementById('btnResetRealBase')) {
      const btnReiniciar = Array.from(document.querySelectorAll('button'))
        .find(b => /^Reiniciar$/i.test((b.textContent || '').trim()));
      if (btnReiniciar && btnReiniciar.parentElement) {
        const btnReal = document.createElement('button');
        btnReal.id = 'btnResetRealBase';
        btnReal.type = 'button';
        btnReal.className = 'btn sm';
        btnReal.textContent = '↺ Valores Reales';
        btnReal.title = 'Restaurar controles a la línea base real de la cuenca y reiniciar al Año 0';
        btnReal.style.cssText = 'font-size:0.72rem; border-color:#f59e0b; color:#fde68a; background:rgba(245,158,11,0.14);';
        btnReal.addEventListener('click', resetToRealValues);
        btnReiniciar.parentElement.insertBefore(btnReal, btnReiniciar.nextSibling);
      }
    }
  }

  function init() {
    ensureStyles();
    hideLegacyBridgeChip();
    attachButtons();
    syncCockpitPin();
    setTimeout(captureBaseline, 1200);

    window.addEventListener('resize', syncCockpitPin);
    window.addEventListener('sti:demo-calibrated', () => {
      setTimeout(() => {
        captureBaseline();
        updateCompareBadge();
        syncCockpitPin();
      }, 450);
    });
    document.addEventListener('click', e => {
      if (e.target && e.target.closest('button')) setTimeout(syncCockpitPin, 120);
    });
    setInterval(() => { attachButtons(); hideLegacyBridgeChip(); syncCockpitPin(); }, 2000);

    window.STIEscenarios = {
      save: saveCurrentScenario,
      openComparator: renderModal,
      resetToRealValues,
      toggleCockpitPin: () => { cockpitPinned = !cockpitPinned; syncCockpitPin(); },
      getAll: loadStore
    };
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => setTimeout(init, 500));
  } else {
    setTimeout(init, 500);
  }
})();