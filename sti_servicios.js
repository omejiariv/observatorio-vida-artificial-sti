/* ============================================================================
   OBSERVATORIO DE VIDA ARTIFICIAL Y SEGURIDAD TERRITORIAL v6.0 (Final)
   Módulo: sti_servicios.js — Servicios Socio-Ecosistémicos (ISSE)
   - Se ancla directamente en la columna central debajo de Pirámide + Barril
   - Sincroniza en vivo (Año 0 y Año 1..N) combinando sti:snapshot, módulos
     STISupabase/STICapasExt/STIDemografia/STIHidroPecuaria y lectura directa
     de indicadores KPI del tablero (auto-reparable sin valores congelados)
   ============================================================================ */
(() => {
  const CARBON_FOREST_THA = 135;
  const CO2_PER_C = 3.67;

  let baseline = null;
  let currentState = null;
  let lastBasinKey = '';
  let lastSnapDetail = null;
  let lastSig = '';

  // ================= LECTURA EN VIVO DE KPIs DEL TABLERO =================
  function readLiveKPIs() {
    const txt = document.body ? (document.body.innerText || '') : '';
    const out = {};

    const mYr = txt.match(/A[ñn]o\s+(\d+)\s*[·•]/i);
    if (mYr) out.simYear = Number(mYr[1]);

    const mPtap = txt.match(/PTAP\s*[·•]\s*ACU[ÍI]FERO[\s\S]{0,60}?(\d+)%\s*\/\s*(\d+)%/i);
    if (mPtap) {
      out.ptapCov = Number(mPtap[1]);
      out.aqPct = Number(mPtap[2]);
    }

    const mIsti = txt.match(/(\d+)\s*\/\s*100\s*[·•]\s*([\d.]+)\s*mg\/L/i);
    if (mIsti) {
      out.isti = Number(mIsti[1]);
      out.odMgL = Number(mIsti[2]);
    }

    const mPm = txt.match(/PM2\.5\s+([\d.]+)\s*[µu]g\/m[³3]\s*[·•]\s*Bosq\s+([\d]+)\s*ha/i);
    if (mPm) {
      out.pm25 = Number(mPm[1]);
      out.forestHa = Number(mPm[2]);
    }

    const mBp = txt.match(/ISTI\s+\d+\s*[·•]\s*B\s+(\d+)%/i);
    if (mBp) out.forestPct = Number(mBp[1]);

    const mFood = txt.match(/M\s+(\d+)%\s*[·•]\s*F\s+(\d+)%/i);
    if (mFood) out.foodScore = Math.round(Number(mFood[1]) * 0.45 + Number(mFood[2]) * 0.55);

    const mLim = txt.match(/FACTOR LIMITANTE\s*\(LIEBIG\)\s*\n\s*([^\n]+?)\s*\((\d+)%\)/i);
    if (mLim) {
      out.limLabel = mLim[1].replace(/[\u24d8\u2139\ufe0f]/g, '').replace(/([)%])\s*i\b/g, '$1').trim();
      out.limVal = Number(mLim[2]);
    }

    const mFirst = txt.match(/1ER L[ÍI]MITE SUPERADO\s*\n\s*([^\n]+)\n\s*A[ñn]o\s+(\d+)\s*\(([^)]+)\)\s*[·•]\s*Cap\.\s*([^\n]+)/i);
    if (mFirst && !/sin superar/i.test(mFirst[1])) {
      out.firstLimit = {
        name: mFirst[1].trim(),
        year: Number(mFirst[2]),
        month: mFirst[3].trim(),
        family: mFirst[4].trim()
      };
    }

    const mRurh = txt.match(/Presi[oó]n RURH en cuenca:\s*([\d.]+)\s*m[³3]\/s/i);
    if (mRurh) out.qRurh = Number(mRurh[1]);

    const mPop = txt.match(/POBLACI[ÓO]N\s*[·•]\s*DHS[\s\S]{0,40}?\n\s*([\d.,]+)\s*([kKmM]?)\s*[·•]/i);
    if (mPop) {
      const raw = mPop[1];
      const suf = (mPop[2] || '').toLowerCase();
      if (suf === 'm') out.pop = Math.round(Number(raw.replace(',', '.')) * 1e6);
      else if (suf === 'k') out.pop = Math.round(Number(raw.replace(',', '.')) * 1e3);
      else out.pop = Math.round(Number(raw.replace(/\./g, '').replace(',', '.')));
    }

    const mEnso = txt.match(/A[ñn]o\s+\d+\s*[·•]\s*[A-Za-zÁÉÍÓÚáéíóú]+\s*[·•]\s*(Neutro|El Ni[ñn]o[^\n]*|La Ni[ñn]a[^\n]*)/i);
    if (mEnso) out.ensoLabel = mEnso[1].trim();

    return out;
  }

  // ================= ANCLAJE PRECISO EN LA COLUMNA CENTRAL =================
  function findCenterDockHost() {
    const all = Array.from(document.querySelectorAll('*'));
    const findTitle = re => all.find(el => {
      if (el.children.length > 2) return false;
      const t = (el.textContent || '').trim();
      return t.length > 0 && t.length < 70 && re.test(t);
    });

    const pyrEl = findTitle(/PIR[ÁA]MIDE ETARIA VIVA/i);
    const barEl = findTitle(/BARRIL DE LIEBIG/i);

    if (pyrEl && barEl) {
      const anc = new Set();
      let p = pyrEl;
      while (p && p !== document.body) { anc.add(p); p = p.parentElement; }
      let q = barEl;
      while (q && q !== document.body && !anc.has(q)) q = q.parentElement;
      if (q && q !== document.body && q.parentElement) {
        return { anchor: q, mode: 'afterend' };
      }
    }
    const main = document.querySelector('#tab-sti, main') || document.body;
    return { anchor: main, mode: 'beforeend' };
  }

  function ensureV6Dock() {
    let dock = document.getElementById('stiV6Dock');
    if (dock) return dock;
    const { anchor, mode } = findCenterDockHost();
    dock = document.createElement('div');
    dock.id = 'stiV6Dock';
    dock.style.cssText = 'display:flex; flex-direction:column; gap:8px; margin-top:8px; width:100%; box-sizing:border-box;';
    anchor.insertAdjacentElement(mode, dock);
    return dock;
  }

  // ================= CÁLCULO DE LOS 5 SERVICIOS SOCIO-ECOSISTÉMICOS =================
  function evaluateServices(detail) {
    const Supa = window.STISupabase;
    const ab = Supa && Supa.getActiveBasin && Supa.getActiveBasin();
    const ext = window.STICapasExt && window.STICapasExt.getData && window.STICapasExt.getData();
    const hp = window.STIHidroPecuaria;
    const dm = window.STIDemografia;
    const kpi = readLiveKPIs();

    const snap = detail && detail.snap ? detail.snap : null;
    const clim = detail && detail.clim ? detail.clim : null;
    const simYear = (detail && Number.isFinite(detail.monthIndex))
      ? Math.floor(detail.monthIndex / 12)
      : (Number.isFinite(kpi.simYear) ? kpi.simYear : 0);

    const areaKm2 = Math.max(1, Number(ab && ab.area_km2) || (snap && snap.areaKm2) || 50);
    const totalHa = areaKm2 * 100;

    const predios = (ext && Array.isArray(ext.predios)) ? ext.predios : [];
    const prediosHa = predios.reduce((acc, p) => acc + Math.max(0, Number(p && p.area_ha) || 0), 0);

    const forestPct = (snap && Number.isFinite(snap.forestPct))
      ? snap.forestPct
      : (Number.isFinite(kpi.forestPct) ? kpi.forestPct : 100);

    const forestHa = (snap && Number.isFinite(snap.forestHa))
      ? snap.forestHa
      : (Number.isFinite(kpi.forestHa) ? kpi.forestHa : totalHa * 0.28);

    const demoSum = dm && dm.getSummary ? dm.getSummary() : null;
    const popNow = (snap && Number.isFinite(snap.totalPop))
      ? snap.totalPop
      : (Number.isFinite(kpi.pop) ? kpi.pop : ((demoSum && demoSum.p2026) || 2400));

    const newUrbanCells = (dm && dm.getNewUrbanCount) ? dm.getNewUrbanCount() : 0;
    const urbanStats = (dm && dm.getUrbanStats) ? dm.getUrbanStats() : { added: 0, blockedPredios: 0 };

    if (simYear > 0 && Number.isFinite(popNow) && popNow > 0) window._stiLivePop = popNow;
    const hpBal = hp && hp.computeBalance ? hp.computeBalance(simYear) : null;
    const pec = hp && hp.getLivestockAtYear ? hp.getLivestockAtYear(simYear) : null;
    const qRurhExt = (ext && ext.rurh_resumen && Number.isFinite(Number(ext.rurh_resumen.q_total_m3s)))
      ? Number(ext.rurh_resumen.q_total_m3s) : 0;
    const qRurh = Math.max(hpBal ? hpBal.qRurh : 0, qRurhExt, Number.isFinite(kpi.qRurh) ? kpi.qRurh : 0);

    const qDisp = hpBal ? hpBal.qDisp : Math.max(0.05, areaKm2 * 0.02);
    const qDom = (popNow * 145.0) / 86400000.0;
    const qPec = pec ? pec.totalWaterM3s : 0;
    const qDem = Math.max(qRurh, qDom + qPec) + Math.min(qRurh, qDom + qPec) * 0.25;
    // [v7.1.4] Unificar IUA con sti_hidro_pecuaria (base RURH 2026 + 100% incremento domestico neto)
    const iuaPct = (hpBal && Number.isFinite(hpBal.iuaPct)) ? hpBal.iuaPct : (qDisp > 0 ? (qDem / qDisp) * 100 : 0);

    const aqPct = (snap && Number.isFinite(snap.aqPct))
      ? snap.aqPct
      : (Number.isFinite(kpi.aqPct) ? kpi.aqPct : 100);

    const odMgL = (snap && Number.isFinite(snap.odMgL))
      ? snap.odMgL
      : (Number.isFinite(kpi.odMgL) ? kpi.odMgL : (hpBal ? Math.max(1.0, 8.0 - hpBal.odDropMed) : 7.5));

    const ptapCov = (snap && Number.isFinite(snap.potableCoveragePct))
      ? snap.potableCoveragePct
      : (Number.isFinite(kpi.ptapCov) ? kpi.ptapCov : 51);

    const foodScore = (snap && Number.isFinite(snap.foodSecurityScore))
      ? snap.foodSecurityScore
      : (Number.isFinite(kpi.foodScore) ? kpi.foodScore : 80);

    const isti = (snap && Number.isFinite(snap.isti))
      ? Math.round(snap.isti)
      : (Number.isFinite(kpi.isti) ? Math.round(kpi.isti) : 65);

    const pm25 = (snap && snap.mob && Number.isFinite(snap.mob.pm25UgM3))
      ? snap.mob.pm25UgM3
      : (Number.isFinite(kpi.pm25) ? kpi.pm25 : 11.0);

    const limLabel = String((snap && snap.limiting && snap.limiting.label)
      ? snap.limiting.label
      : (kpi.limLabel || 'Infraestructura / Movilidad')).replace(/[\u24d8\u2139\ufe0f]/g, '').replace(/([)%])\s*i\b/g, '$1').trim();

    const limVal = (snap && snap.limiting && Number.isFinite(snap.limiting.val))
      ? Math.round(snap.limiting.val)
      : (Number.isFinite(kpi.limVal) ? kpi.limVal : 50);

    const firstLimit = (detail && detail.firstLimit) ? detail.firstLimit : (kpi.firstLimit || null);
    const rainMult = (clim && Number.isFinite(clim.rainMult)) ? clim.rainMult : 1.0;
    const tempAdd = (clim && Number.isFinite(clim.tempAdd)) ? clim.tempAdd : 0.0;
    const ensoLabel = (clim && clim.ensoLabel) ? clim.ensoLabel : (kpi.ensoLabel || 'Neutro');

    const sealPen = (snap && snap.mob && Number.isFinite(snap.mob.sealingPenalty))
      ? snap.mob.sealingPenalty
      : Math.min(0.45, newUrbanCells * 0.002);

    // 1. REGULACIÓN HÍDRICA Y CONTROL DE SEDIMENTOS
    const forestShareBasin = Math.min(1, forestHa / Math.max(1, totalHa));
    const regScore = Math.max(5, Math.min(100,
      forestPct * 0.50 + aqPct * 0.30 + (1 - Math.min(0.8, sealPen)) * 20
    ));
    const sedRetainedTonYr = Math.round(forestHa * 18.5 * Math.max(0.4, rainMult));

    // 2. PURIFICACIÓN Y ASIMILACIÓN DE CARGAS
    const dboPecKgDay = pec ? pec.totalDboNetKgDay : 0;
    const dboDomKgDay = (popNow * 50 / 1000) * 0.65;
    // [v7.1] Escala Streeter-Phelps unificada con HUD y Barril de Liebig (OD 1.5 -> 0%, OD 8.0 -> 100%)
    const odScore = Math.max(0, Math.min(100, ((odMgL - 1.5) / 6.5) * 100));
    const purifScore = Math.max(0, Math.min(100, Math.round(odScore)));

    // 3. CAPTURA Y ALMACENAMIENTO DE CARBONO
    const carbonStockT = Math.round(forestHa * CARBON_FOREST_THA);
    const co2StockMt = (carbonStockT * CO2_PER_C) / 1e6;
    const protectedCarbonT = Math.round(Math.min(forestHa, prediosHa) * CARBON_FOREST_THA);
    const carbonScore = Math.max(5, Math.min(100, forestPct * 0.85 + Math.min(15, (prediosHa / Math.max(1, totalHa)) * 180)));

    // 4. PROVISIÓN HÍDRICA Y ALIMENTARIA
    const iuaHealth = Math.max(5, Math.min(100, 100 - iuaPct * 1.15));
    const provScore = Math.max(5, Math.min(100,
      iuaHealth * 0.45 + Math.min(100, ptapCov * 1.15) * 0.25 + foodScore * 0.30
    ));

    // 5. SOPORTE DE HÁBITAT Y CONECTIVIDAD RIPARIA
    const protPct = Math.min(100, (prediosHa / Math.max(1, totalHa)) * 100);
    const fragPen = Math.min(35, newUrbanCells * 0.18 + (100 - forestPct) * 0.35);
    const habScore = Math.max(5, Math.min(100,
      Math.min(100, forestShareBasin * 145) * 0.50 + forestPct * 0.40 + Math.min(15, protPct * 1.5) - fragPen * 0.45
    ));

    const isse = Math.round((regScore + purifScore + carbonScore + provScore + habScore) / 5);

    const basinKey = ab ? `${ab.nivel}_${ab.codigo}` : 'cortiocho';
    if (basinKey !== lastBasinKey || simYear === 0) {
      lastBasinKey = basinKey;
      baseline = {
        forestHa, carbonStockT, isse, regScore, purifScore, carbonScore, provScore, habScore,
        pop0: popNow, od0: odMgL, iua0: iuaPct
      };
    }

    const deltaIsse = baseline ? (isse - baseline.isse) : 0;
    const lostForestHa = baseline ? Math.max(0, Math.round(baseline.forestHa - forestHa)) : 0;
    const lostCo2T = Math.round(lostForestHa * CARBON_FOREST_THA * CO2_PER_C);

    const state = {
      basinName: ab ? `${ab.nombre} (${ab.codigo})` : 'Cuenca Cortiocho',
      simYear,
      calYear: 2026 + simYear,
      isse,
      deltaIsse,
      isti,
      popNow: Math.round(popNow),
      aqPct: Math.round(aqPct),
      ptapCov: Math.round(ptapCov),
      pm25,
      limLabel,
      limVal,
      firstLimit,
      ensoLabel,
      rainMult,
      tempAdd,
      forestHa: Math.round(forestHa),
      forestPct: Math.round(forestPct),
      lostForestHa,
      lostCo2T,
      prediosCount: predios.length,
      prediosHa: Math.round(prediosHa),
      protectedCarbonT,
      newUrbanCells,
      blockedPredios: urbanStats.blockedPredios || 0,
      iuaPct,
      qRurh,
      qDisp,
      qPec,
      odMgL,
      dboPecKgDay: Math.round(dboPecKgDay),
      dboDomKgDay: Math.round(dboDomKgDay),
      items: [
        {
          id: 'reg',
          name: 'Regulación hídrica y sedimentos',
          score: Math.round(regScore),
          delta: baseline ? Math.round(regScore - baseline.regScore) : 0,
          metric: `${sedRetainedTonYr.toLocaleString('es-CO')} t sed./año retenidos · Acuíf. ${Math.round(aqPct)}%`,
          icon: '💧'
        },
        {
          id: 'purif',
          name: 'Purificación y asimilación (OD)',
          score: Math.round(purifScore),
          delta: baseline ? Math.round(purifScore - baseline.purifScore) : 0,
          metric: `OD ${odMgL.toFixed(1)} mg/L · Carga pec. ${Math.round(dboPecKgDay).toLocaleString('es-CO')} kg DBO₅/d`,
          icon: '🌿'
        },
        {
          id: 'carb',
          name: 'Captura y reserva de carbono',
          score: Math.round(carbonScore),
          delta: baseline ? Math.round(carbonScore - baseline.carbonScore) : 0,
          metric: `${co2StockMt >= 0.1 ? co2StockMt.toFixed(2) + ' Mt' : Math.round(carbonStockT * CO2_PER_C).toLocaleString('es-CO') + ' t'} CO₂e · ${predios.length} predios`,
          icon: '🌳'
        },
        {
          id: 'prov',
          name: 'Provisión hídrica y alimentaria',
          score: Math.round(provScore),
          delta: baseline ? Math.round(provScore - baseline.provScore) : 0,
          metric: `IUA ${iuaPct.toFixed(1)}% · PTAP ${Math.round(ptapCov)}% · Alim. ${Math.round(foodScore)}%`,
          icon: '🌾'
        },
        {
          id: 'hab',
          name: 'Hábitat y conectividad riparia',
          score: Math.round(habScore),
          delta: baseline ? Math.round(habScore - baseline.habScore) : 0,
          metric: `Bosque ${Math.round(forestHa).toLocaleString('es-CO')} ha (${Math.round(forestPct)}%) · +${newUrbanCells} urb.`,
          icon: '🦜'
        }
      ]
    };

    const sig = `${basinKey}|${simYear}|${isse}|${isti}|${odMgL.toFixed(1)}|${predios.length}|${qRurh.toFixed(2)}|${newUrbanCells}|${Math.round(dboPecKgDay)}|${limLabel}:${limVal}|${firstLimit ? firstLimit.name : ''}`;
    currentState = state;
    if (sig !== lastSig || detail) {
      lastSig = sig;
      renderUI(state);
      window.dispatchEvent(new CustomEvent('sti:services-updated', { detail: { services: state, snapDetail: detail } }));
    }
    return state;
  }

  function scoreColor(v) {
    if (v >= 72) return '#34d399';
    if (v >= 50) return '#facc15';
    if (v >= 32) return '#f97316';
    return '#f43f5e';
  }

  function injectUI() {
    if (document.getElementById('stiServiciosCard')) return;
    const dock = ensureV6Dock();

    const st = document.createElement('style');
    st.textContent = `
      #stiServiciosCard {
        background: rgba(11, 20, 38, 0.92);
        border: 1px solid rgba(52, 211, 153, 0.30);
        border-radius: 8px;
        padding: 7px 10px;
        color: #e2e8f0;
        font-size: 0.74rem;
      }
      #stiServiciosCard summary {
        cursor: pointer;
        list-style: none;
        display: flex;
        justify-content: space-between;
        align-items: center;
        font-weight: 700;
        color: #6ee7b7;
        user-select: none;
      }
      #stiServiciosCard summary::-webkit-details-marker { display: none; }
      .sti-sse-grid {
        display: grid;
        grid-template-columns: repeat(auto-fit, minmax(150px, 1fr));
        gap: 6px;
        margin-top: 7px;
      }
      .sti-sse-item {
        background: rgba(15, 23, 42, 0.80);
        border: 1px solid rgba(148, 163, 184, 0.18);
        border-radius: 6px;
        padding: 5px 7px;
      }
      .sti-sse-head {
        display: flex;
        justify-content: space-between;
        align-items: baseline;
        gap: 4px;
        font-size: 0.68rem;
        margin-bottom: 3px;
      }
      .sti-sse-bar {
        height: 5px;
        border-radius: 3px;
        background: rgba(148, 163, 184, 0.16);
        overflow: hidden;
        margin-bottom: 4px;
      }
      .sti-sse-bar > i { display: block; height: 100%; border-radius: 3px; transition: width 0.25s; }
      .sti-sse-meta { font-size: 0.63rem; color: #94a3b8; line-height: 1.25; }
    `;
    document.head.appendChild(st);

    const card = document.createElement('details');
    card.id = 'stiServiciosCard';
    card.open = true;
    card.innerHTML = `
      <summary>
        <span>SERVICIOS SOCIO-ECOSISTÉMICOS (v7.1 · ISSE)</span>
        <span id="stiIssePill" style="font-size:0.70rem; padding:1px 7px; border-radius:10px; background:rgba(16,185,129,0.18); border:1px solid rgba(52,211,153,0.4);">ISSE --/100</span>
      </summary>
      <div id="stiSseGrid" class="sti-sse-grid"></div>
      <div id="stiSseFoot" style="margin-top:6px; font-size:0.66rem; color:#94a3b8; display:flex; justify-content:space-between; flex-wrap:wrap; gap:6px;"></div>
    `;
    dock.appendChild(card);
  }

  function renderUI(s) {
    injectUI();
    const pill = document.getElementById('stiIssePill');
    const grid = document.getElementById('stiSseGrid');
    const foot = document.getElementById('stiSseFoot');
    if (!pill || !grid) return;

    const col = scoreColor(s.isse);
    const dTxt = s.deltaIsse === 0 ? '' : ` (${s.deltaIsse > 0 ? '+' : ''}${s.deltaIsse})`;
    pill.textContent = `ISSE ${s.isse}/100${dTxt} · Año ${s.simYear}`;
    pill.style.color = col;
    pill.style.borderColor = col;

    grid.innerHTML = s.items.map(it => {
      const c = scoreColor(it.score);
      const dt = it.delta === 0 ? '' : ` <span style="color:${it.delta > 0 ? '#34d399' : '#fb7185'};">(${it.delta > 0 ? '+' : ''}${it.delta})</span>`;
      return `<div class="sti-sse-item">
        <div class="sti-sse-head">
          <span style="color:#e2e8f0; font-weight:600;">${it.icon} ${it.name}</span>
          <strong style="color:${c};">${it.score}%${dt}</strong>
        </div>
        <div class="sti-sse-bar"><i style="width:${it.score}%; background:${c};"></i></div>
        <div class="sti-sse-meta">${it.metric}</div>
      </div>`;
    }).join('');

    if (foot) {
      const lossTxt = s.lostForestHa > 0
        ? `Pérdida acumulada: <strong style="color:#fb7185;">-${s.lostForestHa.toLocaleString('es-CO')} ha bosque</strong> (${s.lostCo2T.toLocaleString('es-CO')} tCO₂e emitidas)`
        : `Sin pérdida neta de bosque respecto al Año 0 (${s.calYear})`;
      const protTxt = s.prediosCount > 0
        ? `Escudo de conservación: <strong style="color:#6ee7b7;">${s.prediosCount} predios (${s.prediosHa.toLocaleString('es-CO')} ha · ${s.protectedCarbonT.toLocaleString('es-CO')} tC)</strong>`
        : 'Sin predios de conservación registrados en esta unidad';
      foot.innerHTML = `<span>${lossTxt}</span><span>${protTxt}</span>`;
    }
  }

  function init() {
    injectUI();
    evaluateServices(null);

    window.addEventListener('sti:snapshot', e => {
      lastSnapDetail = e && e.detail ? e.detail : null;
      evaluateServices(lastSnapDetail);
    });

    window.addEventListener('sti:demo-calibrated', () => {
      lastSnapDetail = null;
      lastSig = '';
      evaluateServices(null);
    });

    window.addEventListener('sti:hp-updated', () => {
      lastSig = '';
      evaluateServices(lastSnapDetail);
    });

    // Observador ligero en vivo: garantiza sincronía inmediata en Año 0 y Año 1..N
    setInterval(() => evaluateServices(lastSnapDetail), 700);

    window.STIServicios = {
      getState: () => currentState,
      getBaseline: () => baseline,
      refresh: () => { lastSig = ''; evaluateServices(lastSnapDetail); }
    };
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => setTimeout(init, 260));
  } else {
    setTimeout(init, 260);
  }
})();