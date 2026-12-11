/* ============================================================================
   OBSERVATORIO DE VIDA ARTIFICIAL Y SEGURIDAD TERRITORIAL v5.9 (Final)
   Módulo: sti_hidro_pecuaria.js
   - Conecta matriz_hidrologica_maestra y matriz_maestra_pecuaria vía RPC
     obs_cuenca_hidro_pecuaria (Q_med, Q_min, Q_eco, Q_max, P_01..P_12,
     ETR, Recarga, Infiltración, Escorrentía + Bovinos, Porcinos, Aves)
   - Calcula Índice de Uso del Agua (IUA real = (RURH + Dom + Pec) / Q_disp),
     demanda hídrica pecuaria (m³/s) y carga orgánica DBO₅ (kg/d y mg/L)
   - Sincroniza automáticamente al llegar las concesiones RURH frescas y
     emite 'sti:hp-updated' para sti_servicios.js y sti_narrativa.js
   ============================================================================ */
(() => {
  const BASE_SIM_YEAR = 2026;
  const MESES = ['E', 'F', 'M', 'A', 'M', 'J', 'J', 'A', 'S', 'O', 'N', 'D'];

  const COEF_PEC = {
    Bovinos:  { waterL: 55.0, dboG: 700.0, delivery: 0.10, color: '#f59e0b' },
    Porcinos: { waterL: 18.0, dboG: 220.0, delivery: 0.22, color: '#f472b6' },
    Aves:     { waterL: 0.25, dboG:  14.0, delivery: 0.05, color: '#38bdf8' }
  };

  let hpData = null;
  let hidro = null;
  let pecList = [];
  let pecTreatPct = 20;
  let useRealHydro = true;
  let lastSimYearShown = 0;
  let rurhTimer = null;

  async function callRPC(fnName, body) {
    const Supa = window.STISupabase;
    if (!Supa) throw new Error('STISupabase no disponible.');
    const key = Supa.getApiKey();
    if (!key) throw new Error('Sin llave Supabase.');
    const headers = { 'apikey': key, 'Content-Type': 'application/json' };
    if (key.startsWith('eyJ')) headers['Authorization'] = `Bearer ${key}`;
    const res = await fetch(`${Supa.SUPABASE_URL}/rest/v1/rpc/${fnName}`, {
      method: 'POST',
      headers,
      body: JSON.stringify(body || {})
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return res.json();
  }

  function readRurhM3s() {
    const ext = window.STICapasExt && window.STICapasExt.getData && window.STICapasExt.getData();
    if (ext && ext.rurh_resumen && Number.isFinite(Number(ext.rurh_resumen.q_total_m3s))) {
      return Math.max(0, Number(ext.rurh_resumen.q_total_m3s));
    }
    const txt = document.body ? (document.body.innerText || '') : '';
    const m = txt.match(/Presi[oó]n RURH en cuenca:\s*([\d.]+)\s*m[³3]\/s/i);
    return m ? (Number(m[1]) || 0) : 0;
  }

  function evalSpecies(row, year) {
    if (!row) return 0;
    const y0 = Number(row.anio_base) || 2018;
    const p0 = Math.max(0, Number(row.pob_base) || 0);
    const t = Math.max(0, year - y0);
    const K = Number(row.log_k) || 0;
    const a = Number(row.log_a) || 0;
    const r = Number(row.log_r) || 0;

    if (K > 0 && r > 0) return Math.max(0, K / (1 + a * Math.exp(-r * t)));
    if (K > 0 && r < 0) {
      const val = K / (1 + a * Math.exp(Math.min(18, -r * t)));
      return Math.max(p0 * 0.25, val);
    }

    const linM = Number(row.lin_m) || 0;
    const linB = Number(row.lin_b) || p0;
    const raw = linB + linM * t;

    if (linM >= 0) return Math.min(Math.max(p0 * 2.5, 100), Math.max(0, raw));
    const floor = p0 * 0.15;
    if (raw >= p0 * 0.35) return raw;
    const decayRate = Math.abs(linM) / Math.max(1, p0);
    return floor + (p0 - floor) * Math.exp(-decayRate * t);
  }

  function getLivestockAtYear(simYear = 0) {
    const year = BASE_SIM_YEAR + Math.max(0, Number(simYear) || 0);
    const treatFactor = 1 - Math.max(0, Math.min(0.95, pecTreatPct / 100));

    const bySpecies = {};
    let totalWaterM3Day = 0;
    let totalDboRawKgDay = 0;
    let totalDboNetKgDay = 0;

    for (const row of pecList) {
      const esp = row.especie || 'Otros';
      const coef = COEF_PEC[esp] || { waterL: 10, dboG: 100, delivery: 0.10, color: '#94a3b8' };
      const count = Math.round(evalSpecies(row, year));
      const wM3d = (count * coef.waterL) / 1000.0;
      const dboRaw = (count * coef.dboG) / 1000.0;
      const dboNet = dboRaw * coef.delivery * treatFactor;

      bySpecies[esp] = {
        count,
        waterM3Day: wM3d,
        waterLps: wM3d / 86.4,
        dboRawKgDay: dboRaw,
        dboNetKgDay: dboNet,
        modelo: row.modelo || 'Lineal',
        r2: row.mejor_r2
      };
      totalWaterM3Day += wM3d;
      totalDboRawKgDay += dboRaw;
      totalDboNetKgDay += dboNet;
    }

    const qMed = hidro ? Math.max(0.001, Number(hidro.q_medio_m3s) || 0) : 0;
    const qMin = hidro ? Math.max(0.001, Number(hidro.q_min_m3s) || qMed * 0.25) : 0;
    const dboConcMedMgL = qMed > 0 ? totalDboNetKgDay / (qMed * 86.4) : 0;
    const dboConcMinMgL = qMin > 0 ? totalDboNetKgDay / (qMin * 86.4) : 0;

    return {
      year,
      bySpecies,
      totalWaterM3Day,
      totalWaterM3s: totalWaterM3Day / 86400.0,
      totalWaterLps: totalWaterM3Day / 86.4,
      totalDboRawKgDay,
      totalDboNetKgDay,
      dboConcMedMgL,
      dboConcMinMgL,
      treatPct: pecTreatPct
    };
  }

  function getMonthlyWeights() {
    if (!hidro || !Array.isArray(hidro.p_mensual) || hidro.p_mensual.length !== 12) return null;
    const arr = hidro.p_mensual.map(v => Math.max(1, Number(v) || 0));
    const sum = arr.reduce((a, b) => a + b, 0) || 1;
    const mean = sum / 12;
    return arr.map(v => v / mean);
  }

  function getRealSupplyM3Day(monthIdx = 0, rainMult = 1.0, forestFrac = 1.0) {
    if (!useRealHydro || !hidro || !(Number(hidro.q_medio_m3s) > 0)) return null;
    const m = ((monthIdx % 12) + 12) % 12;
    const weights = getMonthlyWeights();
    const mFactor = weights ? (0.45 + 0.55 * weights[m]) : 1.0;
    const regFactor = 0.72 + 0.28 * Math.max(0, Math.min(1, forestFrac));
    const qMed = Number(hidro.q_medio_m3s);
    const qEco = Math.max(0, Number(hidro.q_eco_m3s) || qMed * 0.25);

    const qInstM3s = Math.max(qEco * 0.15, qMed * mFactor * Math.max(0.32, rainMult) * regFactor);
    const qAvailM3s = Math.max(0, qInstM3s - qEco);
    return {
      qInstM3s,
      qEcoM3s: qEco,
      qAvailM3s,
      qInstM3Day: qInstM3s * 86400.0,
      qAvailM3Day: qAvailM3s * 86400.0
    };
  }

  function computeBalance(simYear = 0) {
    if (!hidro) return null;
    const qMed = Math.max(0.001, Number(hidro.q_medio_m3s) || 0);
    const qMin = Math.max(0.001, Number(hidro.q_min_m3s) || 0);
    const qEco = Math.max(0, Number(hidro.q_eco_m3s) || 0);
    const qMax = Math.max(qMed, Number(hidro.q_max_m3s) || 0);
    const qTrasv = Math.max(0, Number(window.__stiTrasvaseM3s) || 0);
  const qDisp = Math.max(0.001, qMed - qEco + qTrasv);

    const qRurh = readRurhM3s();

    const demoSum = window.STIDemografia && window.STIDemografia.getSummary && window.STIDemografia.getSummary();
    const popBase = (demoSum && Number(demoSum.p2026) > 0)
      ? Number(demoSum.p2026)
      : ((window.STIDemografia && window.STIDemografia.getPopulationAtSimYear && window.STIDemografia.getPopulationAtSimYear(0)) || 0);
    const popCurve = (window.STIDemografia && window.STIDemografia.getPopulationAtSimYear && window.STIDemografia.getPopulationAtSimYear(simYear))
      || popBase || 0;
    const pop = (simYear > 0 && Number.isFinite(window._stiLivePop) && window._stiLivePop > 0)
      ? window._stiLivePop
      : popCurve;
    const qDomBase = (popBase * 145.0) / 86400000.0;
    const qDom = (pop * 145.0) / 86400000.0;
    const qDomGrowth = simYear > 0 ? Math.max(0, qDom - qDomBase) : 0;

    const pec = getLivestockAtYear(simYear);
    const qPec = pec.totalWaterM3s;
    const qDemBase = Math.max(qRurh, qDomBase + qPec) + Math.min(qRurh, qDomBase + qPec) * 0.25;
    const qDemTotal = qDemBase + qDomGrowth;
    const iuaPct = (qDemTotal / qDisp) * 100;

    let iuaCat = 'Muy Bajo', iuaColor = '#34d399';
    if (iuaPct >= 50)      { iuaCat = 'Crítico';   iuaColor = '#f43f5e'; }
    else if (iuaPct >= 20) { iuaCat = 'Alto';      iuaColor = '#f97316'; }
    else if (iuaPct >= 10) { iuaCat = 'Moderado';  iuaColor = '#facc15'; }
    else if (iuaPct >= 1)  { iuaCat = 'Bajo';      iuaColor = '#38bdf8'; }

    const odDropMed = Math.min(4.8, pec.dboConcMedMgL * 0.14);

    return {
      qMed, qMin, qEco, qMax, qDisp, qTrasv,
      qRurh, qDom, qPec, qDemTotal,
      iuaPct, iuaCat, iuaColor,
      pec, odDropMed,
      lluviaMm: Number(hidro.lluvia_mm) || 0,
      etrMm: Number(hidro.etr_mm) || 0,
      recargaMm: Number(hidro.recarga_mm) || 0,
      infiltMm: Number(hidro.infiltracion_mm) || 0,
      escorrMm: Number(hidro.escorrentia_mm) || 0
    };
  }

  function drawMonthlyRegime() {
    const cv = document.getElementById('cvHidroRegime');
    if (!cv || !hidro || !Array.isArray(hidro.p_mensual)) return;
    const ctx = cv.getContext('2d');
    const w = cv.width, h = cv.height;
    ctx.clearRect(0, 0, w, h);

    const vals = hidro.p_mensual.map(v => Math.max(0, Number(v) || 0));
    const maxV = Math.max(50, ...vals) * 1.12;
    const pL = 26, pR = 4, pT = 8, pB = 14;
    const pw = w - pL - pR, ph = h - pT - pB;
    const step = pw / 12;

    ctx.strokeStyle = 'rgba(148,163,184,0.16)';
    ctx.beginPath();
    ctx.moveTo(pL, pT); ctx.lineTo(pL + pw, pT);
    ctx.moveTo(pL, pT + ph * 0.5); ctx.lineTo(pL + pw, pT + ph * 0.5);
    ctx.moveTo(pL, pT + ph); ctx.lineTo(pL + pw, pT + ph);
    ctx.stroke();

    ctx.fillStyle = '#94a3b8'; ctx.font = '7.5px monospace'; ctx.textAlign = 'right';
    ctx.fillText(Math.round(maxV), pL - 3, pT + 5);
    ctx.fillText(Math.round(maxV * 0.5), pL - 3, pT + ph * 0.5 + 3);
    ctx.fillText('0', pL - 3, pT + ph);

    vals.forEach((v, i) => {
      const cx = pL + (i + 0.5) * step;
      const bw = Math.max(6, step * 0.62);
      const bh = (v / maxV) * ph;
      const y = pT + ph - bh;
      const dry = v < (maxV * 0.45);
      ctx.fillStyle = dry ? '#f59e0b' : '#0ea5e9';
      ctx.fillRect(cx - bw * 0.5, y, bw, bh);
      ctx.fillStyle = '#cbd5e1'; ctx.font = '7.5px system-ui'; ctx.textAlign = 'center';
      ctx.fillText(MESES[i], cx, h - 3);
    });
  }

  function fmtQ(q) {
    if (q >= 100) return `${q.toFixed(1)} m³/s`;
    if (q >= 1)   return `${q.toFixed(2)} m³/s`;
    return `${(q * 1000).toFixed(1)} L/s`;
  }

  function fmtN(n) {
    if (n >= 1e6) return `${(n / 1e6).toFixed(2)}M`;
    if (n >= 1000) return `${(n / 1000).toFixed(1)}k`;
    return String(Math.round(n));
  }

  function updateUI(simYear = lastSimYearShown) {
    lastSimYearShown = simYear;
    const box = document.getElementById('stiHidroPecBox');
    if (!box) return;
    if (!hidro && !pecList.length) {
      box.style.display = 'none';
      return;
    }
    box.style.display = 'block';

    const bal = computeBalance(simYear);
    const hKpi = document.getElementById('stiHidroKpis');
    const iuaEl = document.getElementById('stiIuaBadge');
    const pListEl = document.getElementById('stiPecList');

    if (bal && hKpi) {
      hKpi.innerHTML = `
        <div><span>Q medio / Q eco</span><strong>${fmtQ(bal.qMed)} / ${fmtQ(bal.qEco)}</strong></div>
        <div><span>Q mín / Q máx</span><strong>${fmtQ(bal.qMin)} / ${fmtQ(bal.qMax)}</strong></div>
        <div><span>P / ETR / Esc</span><strong>${Math.round(bal.lluviaMm)} / ${Math.round(bal.etrMm)} / ${Math.round(bal.escorrMm)} mm</strong></div>
        <div><span>Infilt / Recarga</span><strong>${Math.round(bal.infiltMm)} / ${Math.round(bal.recargaMm)} mm</strong></div>
      `;
    }

    if (bal && iuaEl) {
      iuaEl.innerHTML = `
        <span>IUA estimado (${BASE_SIM_YEAR + simYear}): <strong style="color:${bal.iuaColor};">${bal.iuaPct.toFixed(1)}% · ${bal.iuaCat}</strong></span>
        <div style="font-size:0.65rem; color:#cbd5e1; margin-top:2px;">
          Demanda: RURH ${fmtQ(bal.qRurh)} · Dom ${fmtQ(bal.qDom)} · Pec ${fmtQ(bal.qPec)} | Disp: ${fmtQ(bal.qDisp)}${bal.qTrasv > 0 ? ` (+${bal.qTrasv.toFixed(1)} trasv.)` : ''}
        </div>
      `;
      iuaEl.style.borderColor = bal.iuaColor;
    }

    if (pListEl) {
      const pec = bal ? bal.pec : getLivestockAtYear(simYear);
      const order = ['Bovinos', 'Porcinos', 'Aves'];
      const rowsHtml = order.filter(k => pec.bySpecies[k]).map(k => {
        const s = pec.bySpecies[k];
        const col = (COEF_PEC[k] && COEF_PEC[k].color) || '#94a3b8';
        return `<div style="display:flex; justify-content:space-between; font-size:0.68rem;">
          <span><strong style="color:${col};">●</strong> ${k}: <strong>${fmtN(s.count)}</strong></span>
          <span style="color:#94a3b8;">${s.waterLps.toFixed(1)} L/s · ${Math.round(s.dboNetKgDay).toLocaleString('es-CO')} kg DBO/d</span>
        </div>`;
      }).join('');

      const dboBadgeColor = pec.dboConcMedMgL > 15 ? '#f43f5e' : (pec.dboConcMedMgL > 5 ? '#f59e0b' : '#34d399');
      pListEl.innerHTML = rowsHtml
        ? `${rowsHtml}
           <div style="margin-top:4px; padding-top:3px; border-top:1px dashed rgba(148,163,184,0.22); font-size:0.67rem; color:#e2e8f0;">
             Carga pecuaria neta al río: <strong style="color:${dboBadgeColor};">${Math.round(pec.totalDboNetKgDay).toLocaleString('es-CO')} kg DBO₅/d</strong>
             (+${pec.dboConcMedMgL.toFixed(1)} mg/L @Qmed · +${pec.dboConcMinMgL.toFixed(1)} @Qmín)
           </div>`
        : '<div style="font-size:0.68rem; color:#94a3b8;">Sin inventario pecuario para esta unidad.</div>';
    }

    drawMonthlyRegime();
    window.dispatchEvent(new CustomEvent('sti:hp-updated', { detail: { bal, simYear } }));
  }

  function injectCabinUI() {
    if (document.getElementById('stiHidroPecBox')) return;
    const anchor = document.getElementById('btnOpenGNW');
    if (!anchor || !anchor.parentNode) return;

    const st = document.createElement('style');
    st.textContent = `
      #stiHidroKpis { display:grid; grid-template-columns:1fr 1fr; gap:4px; margin:4px 0; font-size:0.68rem; }
      #stiHidroKpis > div { background:rgba(15,23,42,0.78); border:1px solid rgba(14,165,233,0.25); border-radius:4px; padding:3px 5px; }
      #stiHidroKpis span { display:block; color:#94a3b8; font-size:0.62rem; }
      #stiHidroKpis strong { color:#bae6fd; }
    `;
    document.head.appendChild(st);

    const box = document.createElement('div');
    box.id = 'stiHidroPecBox';
    box.style.cssText = 'display:none; margin-top:7px; padding-top:6px; border-top:1px solid rgba(14,165,233,0.34); font-size:0.71rem;';
    box.innerHTML = `
      <div style="font-size:0.71rem; color:#38bdf8; font-weight:700; margin-bottom:2px;">Balance Hidrológico y Pecuario Real (v7.1)</div>
      <div id="stiHidroKpis"></div>
      <canvas id="cvHidroRegime" width="250" height="66" style="width:100%; height:66px; background:#050b16; border:1px solid rgba(148,163,184,0.2); border-radius:5px; display:block; margin:4px 0;"></canvas>
      <div id="stiIuaBadge" style="padding:4px 6px; background:rgba(15,23,42,0.85); border:1px solid rgba(56,189,248,0.4); border-radius:5px; font-size:0.69rem; margin-bottom:5px;"></div>
      <div id="stiPecList" style="padding:4px 6px; background:rgba(15,23,42,0.68); border:1px solid rgba(244,114,182,0.26); border-radius:5px;"></div>
      <div style="margin-top:5px;">
        <div style="display:flex; justify-content:space-between; font-size:0.67rem; color:#cbd5e1;">
          <span>Biodigestores / manejo porcinaza y excretas</span>
          <strong id="stiPecTreatVal" style="color:#34d399;">20%</strong>
        </div>
        <input type="range" id="stiPecTreatRange" min="0" max="90" step="5" value="20" style="width:100%; margin:2px 0;" />
      </div>
      <label class="slider-inline" style="font-size:0.68rem;">
        <input type="checkbox" id="stiUseRealHydroChk" checked />
        <span>Acoplar Q real, P mensual y carga DBO₅ pecuaria al motor</span>
      </label>
    `;
    anchor.parentNode.insertBefore(box, anchor);

    document.getElementById('stiPecTreatRange')?.addEventListener('input', e => {
      pecTreatPct = Number(e.target.value) || 0;
      const vEl = document.getElementById('stiPecTreatVal');
      if (vEl) vEl.textContent = `${pecTreatPct}%`;
      updateUI(lastSimYearShown);
      if (window.App && window.App.render) window.App.render();
    });

    document.getElementById('stiUseRealHydroChk')?.addEventListener('change', e => {
      useRealHydro = !!e.target.checked;
      if (window.App && window.App.render) window.App.render();
    });
  }

  async function loadForBasin(payload) {
    if (!payload) return;
    if (rurhTimer) { clearInterval(rurhTimer); rurhTimer = null; }
    const prevExt = window.STICapasExt && window.STICapasExt.getData && window.STICapasExt.getData();

    try {
      const res = await callRPC('obs_cuenca_hidro_pecuaria', {
        p_nivel: String(payload.nivel || 'nss1').toLowerCase(),
        p_codigo: String(payload.codigo || ''),
        p_nombre: String(payload.nombre || '')
      });
      hpData = res || null;
      hidro = (res && res.hidrologica) || null;
      pecList = (res && Array.isArray(res.pecuaria)) ? res.pecuaria : [];
      lastSimYearShown = 0;
      updateUI(0);

      let tries = 0;
      rurhTimer = setInterval(() => {
        tries++;
        const ext = window.STICapasExt && window.STICapasExt.getData && window.STICapasExt.getData();
        const isFresh = Boolean(ext && ext !== prevExt);
        if (isFresh || tries >= 30) {
          updateUI(lastSimYearShown);
          clearInterval(rurhTimer);
          rurhTimer = null;
        }
      }, 500);
    } catch (err) {
      console.warn('[v5.9] Error consultando hidrología/pecuaria:', err);
      hpData = null;
      hidro = null;
      pecList = [];
      updateUI(0);
    }
  }

  function hookSupabase() {
    const Supa = window.STISupabase;
    if (!Supa || Supa._hpHooked) return;
    Supa._hpHooked = true;

    const origFetch = Supa.fetchBasinLayers;
    const origClear = Supa.clearActiveBasin;

    Supa.fetchBasinLayers = async function(payload) {
      const [baseRes] = await Promise.allSettled([
        origFetch ? origFetch.call(Supa, payload) : Promise.resolve(null),
        loadForBasin(payload)
      ]);
      if (baseRes.status === 'fulfilled') return baseRes.value;
      throw baseRes.reason;
    };

    Supa.clearActiveBasin = function() {
      if (rurhTimer) { clearInterval(rurhTimer); rurhTimer = null; }
      hpData = null;
      hidro = null;
      pecList = [];
      updateUI(0);
      if (origClear) return origClear.call(Supa);
    };
  }

  function init() {
    hookSupabase();
    injectCabinUI();
    window.STIHidroPecuaria = {
      isActive: () => Boolean(useRealHydro && (hidro || pecList.length)),
      getData: () => hpData,
      getHidro: () => hidro,
      getPecuaria: () => pecList,
      getMonthlyWeights,
      getRealSupplyM3Day,
      getLivestockAtYear,
      computeBalance,
      setTreatmentPct: pct => {
        pecTreatPct = Math.max(0, Math.min(90, Number(pct) || 0));
        const sl = document.getElementById('stiPecTreatRange');
        if (sl) sl.value = String(pecTreatPct);
        const vEl = document.getElementById('stiPecTreatVal');
        if (vEl) vEl.textContent = `${pecTreatPct}%`;
        updateUI(lastSimYearShown);
      },
      onSimYear: simYear => {
        if (simYear !== lastSimYearShown) updateUI(simYear);
      }
    };
  }

  hookSupabase();
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => setTimeout(init, 180));
  } else {
    setTimeout(init, 180);
  }
})();