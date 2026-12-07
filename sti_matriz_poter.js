/* ============================================================================
   OBSERVATORIO DE INTELIGENCIA HIDROTERRITORIAL v6.4.3
   Módulo: sti_matriz_poter.js
   Matriz Prospectiva de Intervenciones en el Tiempo (Año, Mes · Estilo POTER)
   - Catálogo de 6 familias: Saneamiento (incl. Trasvase + PTAR Terciario),
     Pecuario, Conservación/SbN, Urbano, Energía/RS (incl. Nuevo Vaso RS) y Clima
   - Ejecución determinística mensual (instantánea o en rampa gradual)
   - Línea de tiempo visual SVG (Gantt 2026–2060) + portafolios preconfigurados
   ============================================================================ */
(() => {
  const STORAGE_KEY = 'sti_matriz_poter_v63';
  const BASE_YEAR = 2026;
  const MONTHS = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];

  const FAMILIES = {
    saneamiento:  { label: 'Agua y Saneamiento',   color: '#38bdf8' },
    pecuario:     { label: 'Pecuario y Rural',     color: '#f59e0b' },
    conservacion: { label: 'Conservación y SbN',   color: '#10b981' },
    urbano:       { label: 'Urbano y Movilidad',   color: '#a855f7' },
    energia:      { label: 'Energía y Residuos',   color: '#eab308' },
    clima:        { label: 'Clima (Stress-Test)',  color: '#f43f5e' }
  };

  const ACTIONS = {
    ptar_cov:        { fam: 'saneamiento',  label: 'Cobertura PTAR (%)',                      el: 'stiPtarCov',     unit: '%',       min: 0,   max: 100,   step: 5,   defVal: 80,   defDur: 36, mode: 'slider' },
    ptar_eff:        { fam: 'saneamiento',  label: 'Eficiencia remoción PTAR (%)',            el: 'stiPtarEff',     unit: '%',       min: 30,  max: 96,    step: 2,   defVal: 84,   defDur: 24, mode: 'slider' },
    ptar_terciario:  { fam: 'saneamiento',  label: 'PTAR Terciario (Cob. 100% + Rem. %)',     el: null,             unit: '%',       min: 86,  max: 96,    step: 2,   defVal: 96,   defDur: 36, mode: 'ptar_terciario' },
    trasvase_m3s:    { fam: 'saneamiento',  label: 'Trasvase / Oferta importada (+m³/s)',     el: null,             unit: ' m³/s',   min: 0,   max: 40,    step: 0.5, defVal: 12,   defDur: 24, mode: 'trasvase' },
    ptap_cap:        { fam: 'saneamiento',  label: 'Capacidad PTAP (%)',                      el: 'stiPtapCap',     unit: '%',       min: 20,  max: 150,   step: 5,   defVal: 110,  defDur: 24, mode: 'slider' },
    ptap_eff:        { fam: 'saneamiento',  label: 'Eficiencia PTAP / ANC (%)',               el: 'stiPtapEff',     unit: '%',       min: 40,  max: 98,    step: 2,   defVal: 88,   defDur: 24, mode: 'slider' },
    water_cons:      { fam: 'saneamiento',  label: 'Dotación agua (L/hab/d)',                 el: 'stiWaterCons',   unit: ' L/h/d',  min: 70,  max: 220,   step: 5,   defVal: 125,  defDur: 36, mode: 'slider' },
    biodig:          { fam: 'pecuario',     label: 'Biodigestores / excretas (%)',            el: '__BIODIG__',     unit: '%',       min: 0,   max: 100,   step: 5,   defVal: 75,   defDur: 24, mode: 'slider' },
    agri_tech:       { fam: 'pecuario',     label: 'Tecnificación / Silvopastoril',           el: 'stiAgri',        unit: '%',       min: 0,   max: 80,    step: 5,   defVal: 50,   defDur: 36, mode: 'slider' },
    restauracion_ha: { fam: 'conservacion', label: 'Restauración riparia (+ha)',              el: null,             unit: ' ha',     min: 50,  max: 15000, step: 50,  defVal: 1200, defDur: 36, mode: 'reforest' },
    psa_res:         { fam: 'conservacion', label: 'Resistencia PSA predios (%)',             el: 'stiVolResRange', unit: '%',       min: 0,   max: 100,   step: 5,   defVal: 90,   defDur: 12, mode: 'slider' },
    aq_infilt:       { fam: 'conservacion', label: 'Recarga / Infiltración SbN (%)',          el: 'stiAqInfilt',    unit: '%',       min: 2,   max: 35,    step: 1,   defVal: 22,   defDur: 36, mode: 'slider' },
    mob_eff:         { fam: 'urbano',       label: 'Movilidad limpia / PM2.5 (%)',            el: 'stiMobTechEff',  unit: '%',       min: 15,  max: 95,    step: 5,   defVal: 75,   defDur: 36, mode: 'slider' },
    school_rooms:    { fam: 'urbano',       label: 'Equipamientos / aulas',                   el: 'stiSchoolRooms', unit: ' aulas',  min: 2,   max: 30,    step: 1,   defVal: 18,   defDur: 24, mode: 'slider' },
    nuevo_vaso_rs:   { fam: 'energia',      label: 'Nuevo Vaso Relleno Sanitario (+% cap.)',  el: null,             unit: '% cap.',  min: 25,  max: 300,   step: 25,  defVal: 100,  defDur: 1,  mode: 'landfill_expand' },
    compost:         { fam: 'energia',      label: 'Compostaje / Economía Circ. RS (%)',      el: 'stiCompost',     unit: '%',       min: 0,   max: 60,    step: 5,   defVal: 45,   defDur: 24, mode: 'slider' },
    energy_save:     { fam: 'energia',      label: 'Transición / Ahorro energético (%)',      el: 'stiEnergy',      unit: '%',       min: 0,   max: 90,    step: 5,   defVal: 70,   defDur: 36, mode: 'slider' },
    shock_nino:      { fam: 'clima',        label: 'Pulso El Niño severo (meses)',            el: null,             unit: ' m',      min: 6,   max: 48,    step: 6,   defVal: 18,   defDur: 1,  mode: 'shock_nino' },
    shock_nina:      { fam: 'clima',        label: 'Pulso La Niña intensa (meses)',           el: null,             unit: ' m',      min: 6,   max: 48,    step: 6,   defVal: 18,   defDur: 1,  mode: 'shock_nina' },
    cc_temp:         { fam: 'clima',        label: 'Calentamiento regional (+°C)',            el: 'stiCCTemp',      unit: ' °C',     min: 0,   max: 3.5,   step: 0.1, defVal: 1.5,  defDur: 60, mode: 'slider' },
    cc_rain:         { fam: 'clima',        label: 'Anomalía precipitación (%)',              el: 'stiCCRain',      unit: '%',       min: -25, max: 25,    step: 1,   defVal: -10,  defDur: 60, mode: 'slider' }
  };

  const PRESETS = {
    tendencial: {
      name: '0. Tendencial (Sin intervenciones)',
      items: []
    },
    pacto_hidrico: {
      name: '1. Pacto Territorial por la Seguridad Hídrica (2026–2050)',
      items: [
        { anio: 1,  mes: 6,  accion: 'biodig',          valor: 55,   modo: 'rampa',       dur: 24, capex: 18,  nota: 'Reconversión porcícola y biodigestores Fase I', activo: true },
        { anio: 2,  mes: 1,  accion: 'psa_res',         valor: 90,   modo: 'rampa',       dur: 12, capex: 12,  nota: 'Blindaje financiero PSA y predios estratégicos', activo: true },
        { anio: 2,  mes: 6,  accion: 'trasvase_m3s',    valor: 12,   modo: 'rampa',       dur: 24, capex: 85,  nota: 'Optimización oferta importada (Riogrande II / La Fe)', activo: true },
        { anio: 3,  mes: 1,  accion: 'ptar_cov',        valor: 85,   modo: 'rampa',       dur: 36, capex: 145, nota: 'Ampliación saneamiento urbano e interceptores Fase I', activo: true },
        { anio: 3,  mes: 1,  accion: 'ptar_eff',        valor: 86,   modo: 'rampa',       dur: 24, capex: 35,  nota: 'Optimización biológica remoción DBO₅ en PTAR', activo: true },
        { anio: 4,  mes: 3,  accion: 'restauracion_ha', valor: 1500, modo: 'rampa',       dur: 48, capex: 22,  nota: 'Restauración riparia y conectividad cuenca alta', activo: true },
        { anio: 4,  mes: 1,  accion: 'school_rooms',    valor: 18,   modo: 'rampa',       dur: 36, capex: 45,  nota: 'Plan maestro de infraestructura educativa (100% cob.)', activo: true },
        { anio: 5,  mes: 1,  accion: 'ptap_eff',        valor: 90,   modo: 'rampa',       dur: 24, capex: 28,  nota: 'Reducción de pérdidas ANC y modernización PTAP', activo: true },
        { anio: 5,  mes: 1,  accion: 'water_cons',      valor: 125,  modo: 'rampa',       dur: 36, capex: 8,   nota: 'Cultura del agua y micromedición eficiente', activo: true },
        { anio: 6,  mes: 1,  accion: 'nuevo_vaso_rs',   valor: 125,  modo: 'instantaneo', dur: 1,  capex: 48,  nota: 'Habilitación Nuevo Vaso RS (La Pradera Fase II)', activo: true },
        { anio: 7,  mes: 1,  accion: 'mob_eff',         valor: 75,   modo: 'rampa',       dur: 36, capex: 65,  nota: 'Electromovilidad y control de emisiones PM2.5', activo: true },
        { anio: 7,  mes: 1,  accion: 'compost',         valor: 50,   modo: 'rampa',       dur: 24, capex: 18,  nota: 'Economía circular y valorización de orgánicos', activo: true },
        { anio: 10, mes: 1,  accion: 'ptar_terciario',  valor: 96,   modo: 'rampa',       dur: 36, capex: 165, nota: 'Interceptores 100% + Tratamiento Terciario PTAR', activo: true },
        { anio: 10, mes: 1,  accion: 'biodig',          valor: 90,   modo: 'rampa',       dur: 24, capex: 15,  nota: 'Cierre de brecha manejo de excretas (90%)', activo: true },
        { anio: 16, mes: 1,  accion: 'nuevo_vaso_rs',   valor: 150,  modo: 'instantaneo', dur: 1,  capex: 55,  nota: 'Vaso RS Fase III + aprovechamiento energético', activo: true },
        { anio: 26, mes: 1,  accion: 'nuevo_vaso_rs',   valor: 150,  modo: 'instantaneo', dur: 1,  capex: 60,  nota: 'Expansión horizonte residuos sólidos 2052–2070', activo: true }
      ]
    },
    stress_nino: {
      name: '2. Stress-Test El Niño Recurrente (Sin medidas)',
      items: [
        { anio: 3,  mes: 12, accion: 'shock_nino', valor: 18,  modo: 'instantaneo', dur: 1,  capex: 0, nota: 'El Niño severo 2029–2031 (18 meses)', activo: true },
        { anio: 6,  mes: 1,  accion: 'cc_temp',    valor: 1.5, modo: 'rampa',       dur: 60, capex: 0, nota: 'Tendencia cálida regional +1.5 °C', activo: true },
        { anio: 11, mes: 12, accion: 'shock_nino', valor: 24,  modo: 'instantaneo', dur: 1,  capex: 0, nota: 'El Niño extremo 2037–2039 (24 meses)', activo: true },
        { anio: 12, mes: 1,  accion: 'cc_rain',    valor: -10, modo: 'rampa',       dur: 48, capex: 0, nota: 'Déficit estructural de precipitación -10%', activo: true }
      ]
    },
    pacto_resiliente: {
      name: '3. Pacto Hídrico + Stress-Test Climático (Resiliencia)',
      items: []
    },
    cuenca_abastecedora: {
      name: '4. Cuenca Abastecedora / Rural (SbN + Pecuario + Saneamiento)',
      items: [
        { anio: 1, mes: 1, accion: 'ptap_cap',        valor: 115,  modo: 'rampa', dur: 18, capex: 14, nota: 'Ampliación capacidad PTAP cabeceras y acueductos rurales', activo: true },
        { anio: 1, mes: 3, accion: 'biodig',          valor: 65,   modo: 'rampa', dur: 24, capex: 12, nota: 'Reconversión porcícola/lechera y biodigestores Fase I', activo: true },
        { anio: 1, mes: 6, accion: 'psa_res',         valor: 90,   modo: 'rampa', dur: 12, capex: 10, nota: 'Blindaje financiero PSA y adquisición predios estratégicos', activo: true },
        { anio: 2, mes: 1, accion: 'ptar_cov',        valor: 80,   modo: 'rampa', dur: 30, capex: 32, nota: 'Saneamiento cabeceras municipales y sistemas rurales', activo: true },
        { anio: 2, mes: 1, accion: 'ptar_eff',        valor: 86,   modo: 'rampa', dur: 24, capex: 12, nota: 'Optimización remoción DBO₅ en PTAR subregionales', activo: true },
        { anio: 2, mes: 6, accion: 'ptap_eff',        valor: 90,   modo: 'rampa', dur: 24, capex: 9,  nota: 'Reducción pérdidas ANC y micromedición eficiente', activo: true },
        { anio: 3, mes: 3, accion: 'restauracion_ha', valor: 1200, modo: 'rampa', dur: 48, capex: 18, nota: 'Restauración riparia y protección rondas afluentes embalse', activo: true },
        { anio: 4, mes: 1, accion: 'agri_tech',       valor: 55,   modo: 'rampa', dur: 36, capex: 14, nota: 'Sistemas silvopastoriles y reconversión ganadera sostenible', activo: true },
        { anio: 4, mes: 1, accion: 'aq_infilt',       valor: 22,   modo: 'rampa', dur: 36, capex: 7,  nota: 'Soluciones basadas en la Naturaleza (SbN) para recarga', activo: true },
        { anio: 5, mes: 1, accion: 'school_rooms',    valor: 14,   modo: 'rampa', dur: 24, capex: 12, nota: 'Cierre de brecha equipamientos educativos subregionales', activo: true },
        { anio: 6, mes: 1, accion: 'compost',         valor: 45,   modo: 'rampa', dur: 24, capex: 6,  nota: 'Valorización de orgánicos y economía circular rural', activo: true },
        { anio: 7, mes: 1, accion: 'mob_eff',         valor: 75,   modo: 'rampa', dur: 30, capex: 16, nota: 'Movilidad limpia subregional y control PM2.5', activo: true },
        { anio: 8, mes: 1, accion: 'biodig',          valor: 90,   modo: 'rampa', dur: 24, capex: 10, nota: 'Cierre de brecha manejo excretas pecuarias (90%)', activo: true },
        { anio: 8, mes: 1, accion: 'ptar_cov',        valor: 95,   modo: 'rampa', dur: 24, capex: 22, nota: 'Consolidación saneamiento integral cuenca abastecedora (95%)', activo: true }
      ]
    }
  };
  PRESETS.pacto_resiliente.items = [
    ...PRESETS.pacto_hidrico.items.map(x => ({ ...x })),
    ...PRESETS.stress_nino.items.map(x => ({ ...x }))
  ];

  let state = { presetKey: 'tendencial', portfolioName: PRESETS.tendencial.name, items: [] };
  let runtime = {};
  let currentMonthIdx = 0;
  let modalEl = null;

  function uid() {
    return 'pot_' + Math.random().toString(36).slice(2, 9);
  }

  function normalizeItem(raw) {
    const act = ACTIONS[raw.accion] ? raw.accion : 'ptar_cov';
    const def = ACTIONS[act];
    const instantOnly = def.mode === 'shock_nino' || def.mode === 'shock_nina' || def.mode === 'landfill_expand';
    return {
      id: raw.id || uid(),
      anio: Math.max(0, Math.min(60, Math.round(Number(raw.anio) || 0))),
      mes: Math.max(1, Math.min(12, Math.round(Number(raw.mes) || 1))),
      accion: act,
      valor: Number.isFinite(Number(raw.valor)) ? Number(raw.valor) : def.defVal,
      modo: instantOnly ? 'instantaneo' : (raw.modo === 'instantaneo' ? 'instantaneo' : 'rampa'),
      dur: instantOnly ? 1 : Math.max(1, Math.min(120, Math.round(Number(raw.dur) || def.defDur))),
      capex: Math.max(0, Number(raw.capex) || 0),
      nota: String(raw.nota || '').trim(),
      activo: raw.activo !== false
    };
  }

  function sortItems() {
    state.items.sort((a, b) => (a.anio * 12 + a.mes) - (b.anio * 12 + b.mes));
  }

  function loadStore() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && Array.isArray(parsed.items)) {
          state = {
            presetKey: String(parsed.presetKey || ''),
            portfolioName: String(parsed.portfolioName || 'Portafolio Personalizado'),
            items: parsed.items.map(normalizeItem)
          };
          sortItems();
        }
      }
    } catch (_) {}
  }

  function saveStore() {
    sortItems();
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(state)); } catch (_) {}
    updateTopButton();
  }

  function findControlElement(elKey) {
    if (!elKey) return null;
    if (elKey === '__BIODIG__') {
      const byId = document.getElementById('stiBioDigSlider') || document.getElementById('stiBiodigSlider') || document.getElementById('hpBiodigSlider');
      if (byId) return byId;
      const ranges = Array.from(document.querySelectorAll('input[type="range"]'));
      return ranges.find(inp => {
        const box = inp.closest('div') || inp.parentElement;
        return box && /biodigestor|excreta|porcinaza/i.test(box.textContent || '');
      }) || null;
    }
    return document.getElementById(elKey);
  }

  function setSliderValue(el, val, step) {
    if (!el) return;
    const min = el.min !== '' ? Number(el.min) : -Infinity;
    const max = el.max !== '' ? Number(el.max) : Infinity;
    let v = Math.max(min, Math.min(max, Number(val)));
    if (step && step >= 1) v = Math.round(v / step) * step;
    else v = Number(v.toFixed(2));
    v = Math.max(min, Math.min(max, v));
    el.value = String(v);
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
  }

  function onReset() {
    runtime = {};
    currentMonthIdx = 0;
    if (modalEl && modalEl.style.display === 'flex') renderModal();
  }

  function onMonthStep(ctx) {
    if (!ctx) return;
    currentMonthIdx = Number(ctx.monthIndex) || 0;
    const activeItems = state.items.filter(it => it.activo);
    if (!activeItems.length) return;

    for (const it of activeItems) {
      const def = ACTIONS[it.accion];
      if (!def) continue;
      const startM = Math.max(1, it.anio * 12 + (it.mes - 1));
      const rt = runtime[it.id] || (runtime[it.id] = { started: false, done: false, startVal: null, startVal2: null, plantedHa: 0 });
      if (rt.done || currentMonthIdx < startM) continue;

      if (def.mode === 'shock_nino' || def.mode === 'shock_nina') {
        if (currentMonthIdx === startM) {
          const stype = def.mode === 'shock_nino' ? 'nino' : 'nina';
          if (typeof ctx.triggerShock === 'function') ctx.triggerShock(stype, it.valor);
          if (typeof ctx.addLog === 'function') {
            ctx.addLog(`[POTER] ${def.label}: ${it.valor} meses${it.nota ? ' · ' + it.nota : ''}.`, 'warn');
          }
          rt.started = true;
          rt.done = true;
        }
        continue;
      }

      if (def.mode === 'landfill_expand') {
        if (currentMonthIdx === startM) {
          if (typeof ctx.expandLandfillPct === 'function') ctx.expandLandfillPct(it.valor);
          if (typeof ctx.addLog === 'function') {
            ctx.addLog(`[POTER] Nuevo Vaso RS habilitado (+${it.valor}% cap. base)${it.nota ? ' · ' + it.nota : ''}.`, 'info');
          }
          rt.started = true;
          rt.done = true;
        }
        continue;
      }

      if (def.mode === 'trasvase') {
        if (typeof ctx.setTrasvaseM3s !== 'function') continue;
        const dur = it.modo === 'rampa' ? Math.max(1, it.dur) : 1;
        if (!rt.started) {
          rt.started = true;
          rt.startVal = typeof ctx.getTrasvaseM3s === 'function' ? ctx.getTrasvaseM3s() : 0;
          if (typeof ctx.addLog === 'function') {
            ctx.addLog(`[POTER] Inicia Trasvase hídrico (${rt.startVal.toFixed(1)} → +${it.valor} m³/s${dur > 1 ? ` en ${dur}m` : ''}).`, 'info');
          }
        }
        const elapsed = currentMonthIdx - startM + 1;
        const frac = Math.min(1, elapsed / dur);
        const curVal = Number((rt.startVal + (it.valor - rt.startVal) * frac).toFixed(2));
        ctx.setTrasvaseM3s(curVal);
        if (frac >= 1) {
          rt.done = true;
          if (dur > 1 && typeof ctx.addLog === 'function') {
            ctx.addLog(`[POTER] Trasvase en operación plena: +${it.valor} m³/s.`, 'info');
          }
        }
        continue;
      }

      if (def.mode === 'ptar_terciario') {
        const elCov = findControlElement('stiPtarCov');
        const elEff = findControlElement('stiPtarEff');
        if (!elCov && !elEff) continue;
        const dur = it.modo === 'rampa' ? Math.max(1, it.dur) : 1;
        if (!rt.started) {
          rt.started = true;
          rt.startVal = elCov ? Number(elCov.value) || 0 : 100;
          rt.startVal2 = elEff ? Number(elEff.value) || 50 : 80;
          if (typeof ctx.addLog === 'function') {
            ctx.addLog(`[POTER] Inicia PTAR Terciario (Cob. ${rt.startVal}→100% · Rem. ${rt.startVal2}→${it.valor}% en ${dur}m).`, 'info');
          }
        }
        const elapsed = currentMonthIdx - startM + 1;
        const frac = Math.min(1, elapsed / dur);
        if (elCov) setSliderValue(elCov, rt.startVal + (100 - rt.startVal) * frac, 5);
        if (elEff) setSliderValue(elEff, rt.startVal2 + (it.valor - rt.startVal2) * frac, 2);
        if (frac >= 1) {
          rt.done = true;
          if (typeof ctx.addLog === 'function') {
            ctx.addLog(`[POTER] PTAR Terciario consolidado (Cob. 100% · Remoción DBO ${it.valor}%).`, 'info');
          }
        }
        continue;
      }

      if (def.mode === 'reforest') {
        const dur = it.modo === 'rampa' ? Math.max(1, it.dur) : 1;
        const elapsed = currentMonthIdx - startM + 1;
        const frac = Math.min(1, elapsed / dur);
        const cumTarget = it.valor * frac;
        const deltaHa = Math.max(0, cumTarget - rt.plantedHa);

        if (!rt.started) {
          rt.started = true;
          if (typeof ctx.addLog === 'function') {
            ctx.addLog(`[POTER] Inicia ${def.label} (+${it.valor.toLocaleString('es-CO')} ha${dur > 1 ? ` en ${dur}m` : ''}).`, 'info');
          }
        }
        if (deltaHa >= 1 && typeof ctx.plantForestHa === 'function') {
          const planted = ctx.plantForestHa(deltaHa);
          rt.plantedHa += planted > 0 ? planted : deltaHa;
        }
        if (frac >= 1) {
          rt.done = true;
          if (dur > 1 && typeof ctx.addLog === 'function') {
            ctx.addLog(`[POTER] Completada ${def.label} (+${it.valor.toLocaleString('es-CO')} ha).`, 'info');
          }
        }
        continue;
      }

      const el = findControlElement(def.el);
      if (!el) continue;

      if (it.modo === 'instantaneo' || it.dur <= 1) {
        if (currentMonthIdx === startM) {
          setSliderValue(el, it.valor, def.step);
          if (typeof ctx.addLog === 'function') {
            ctx.addLog(`[POTER] ${def.label} → ${it.valor}${def.unit}${it.nota ? ' · ' + it.nota : ''}.`, 'info');
          }
          rt.started = true;
          rt.done = true;
        }
      } else {
        const dur = Math.max(1, it.dur);
        if (!rt.started) {
          rt.started = true;
          rt.startVal = Number(el.value);
          if (!Number.isFinite(rt.startVal)) rt.startVal = def.min;
          if (typeof ctx.addLog === 'function') {
            ctx.addLog(`[POTER] Inicia rampa: ${def.label} (${rt.startVal} → ${it.valor}${def.unit} en ${dur}m).`, 'info');
          }
        }
        const elapsed = currentMonthIdx - startM + 1;
        const frac = Math.min(1, elapsed / dur);
        const curVal = rt.startVal + (it.valor - rt.startVal) * frac;
        setSliderValue(el, curVal, def.step);
        if (frac >= 1) {
          rt.done = true;
          if (typeof ctx.addLog === 'function') {
            ctx.addLog(`[POTER] Meta alcanzada: ${def.label} = ${it.valor}${def.unit}.`, 'info');
          }
        }
      }
    }
  }

  function ensureStyles() {
    if (document.getElementById('stiPoterStyles')) return;
    const st = document.createElement('style');
    st.id = 'stiPoterStyles';
    st.textContent = `
      #stiPoterModal {
        position: fixed; inset: 0; z-index: 99998; display: none;
        background: rgba(2, 6, 23, 0.84); align-items: center; justify-content: center; padding: 14px;
      }
      #stiPoterBox {
        width: min(1140px, 97vw); max-height: 90vh; overflow-y: auto;
        background: #0b1426; border: 1px solid #38bdf8; border-radius: 10px;
        padding: 16px 18px; color: #e2e8f0; box-shadow: 0 18px 46px rgba(0,0,0,0.75);
      }
      .pot-grid-add {
        display: grid; grid-template-columns: 62px 72px 230px 86px 96px 72px 84px 1fr auto;
        gap: 6px; align-items: end; background: rgba(15,23,42,0.85);
        border: 1px solid rgba(56,189,248,0.28); border-radius: 8px; padding: 8px 10px; margin-top: 10px;
      }
      .pot-grid-add label { display: block; font-size: 9.8px; color: #94a3b8; text-transform: uppercase; margin-bottom: 2px; }
      .pot-grid-add input, .pot-grid-add select {
        width: 100%; background: #0f172a; color: #e2e8f0; border: 1px solid rgba(148,163,184,0.35);
        border-radius: 5px; padding: 4px 6px; font-size: 11.5px;
      }
      .pot-tbl { width: 100%; border-collapse: collapse; font-size: 11.5px; margin-top: 10px; }
      .pot-tbl th, .pot-tbl td { padding: 5px 7px; border-bottom: 1px solid rgba(148,163,184,0.18); text-align: left; }
      .pot-tbl th { background: rgba(15,23,42,0.94); color: #7dd3fc; font-size: 10.3px; text-transform: uppercase; }
      .pot-tag {
        display: inline-block; padding: 2px 6px; border-radius: 999px; font-size: 10px; font-weight: 700;
        border: 1px solid currentColor; white-space: nowrap;
      }
      .pot-pill {
        display: inline-flex; align-items: center; gap: 5px; padding: 3px 9px; border-radius: 999px;
        background: rgba(30,41,59,0.9); border: 1px solid rgba(56,189,248,0.35); font-size: 11px; color: #cbd5e1;
      }
    `;
    document.head.appendChild(st);
  }

  function buildGanttSvg() {
    const active = state.items.filter(x => x.activo);
    if (!active.length) {
      return `<div style="margin-top:10px; padding:14px; text-align:center; background:#070e1d; border:1px dashed rgba(148,163,184,0.3); border-radius:8px; font-size:11.5px; color:#94a3b8;">
        Sin intervenciones activas (Escenario Tendencial). Carga un portafolio arriba o agrega filas abajo para construir tu ruta prospectiva.
      </div>`;
    }
    const maxEndYear = Math.max(
      28,
      ...active.map(it => {
        const def = ACTIONS[it.accion];
        const spanM = (def && (def.mode === 'shock_nino' || def.mode === 'shock_nina')) ? Number(it.valor) : (it.modo === 'rampa' ? it.dur : 1);
        return Math.ceil((it.anio * 12 + it.mes + spanM) / 12) + 2;
      })
    );
    const w = 1040, padL = 248, padR = 24, padT = 26, rowH = 20;
    const plotW = w - padL - padR;
    const h = padT + active.length * rowH + 14;
    const xOfMonth = m => padL + (m / (maxEndYear * 12)) * plotW;

    let ticks = '';
    const stepYr = maxEndYear > 36 ? 5 : 4;
    for (let yr = 0; yr <= maxEndYear; yr += stepYr) {
      const x = xOfMonth(yr * 12);
      ticks += `<line x1="${x}" y1="${padT - 4}" x2="${x}" y2="${h - 8}" stroke="rgba(148,163,184,0.16)" stroke-dasharray="2,3"/>
                <text x="${x}" y="15" fill="#94a3b8" font-size="9.8" text-anchor="middle">${BASE_YEAR + yr} (A${yr})</text>`;
    }

    const nowX = currentMonthIdx > 0 ? xOfMonth(Math.min(currentMonthIdx, maxEndYear * 12)) : null;
    const nowLine = nowX != null
      ? `<line x1="${nowX}" y1="${padT - 6}" x2="${nowX}" y2="${h - 6}" stroke="#fbbf24" stroke-width="1.6"/>`
      : '';

    const rows = active.map((it, idx) => {
      const def = ACTIONS[it.accion] || ACTIONS.ptar_cov;
      const fam = FAMILIES[def.fam] || FAMILIES.saneamiento;
      const y = padT + idx * rowH;
      const startM = it.anio * 12 + (it.mes - 1);
      const spanM = (def.mode === 'shock_nino' || def.mode === 'shock_nina')
        ? Math.max(2, Number(it.valor) || 12)
        : (it.modo === 'rampa' ? Math.max(2, it.dur) : 2);
      const x1 = xOfMonth(startM);
      const bw = Math.max(7, xOfMonth(startM + spanM) - x1);
      const rt = runtime[it.id];
      const statusTxt = rt ? (rt.done ? '✓' : (rt.started ? '▶' : '')) : '';
      const shortLbl = `${def.label} (${it.valor}${def.unit})`;
      const lbl = shortLbl.length > 36 ? shortLbl.slice(0, 35) + '…' : shortLbl;
      return `
        <text x="${padL - 8}" y="${y + 13}" fill="#e2e8f0" font-size="10.1" text-anchor="end">${lbl}</text>
        <rect x="${x1}" y="${y + 3}" width="${bw}" height="12" rx="3" fill="${fam.color}" fill-opacity="${rt && rt.done ? '0.92' : '0.68'}" stroke="${fam.color}" stroke-width="1"/>
        <text x="${x1 + bw + 4}" y="${y + 12}" fill="${fam.color}" font-size="9.2" font-weight="700">A${it.anio}·${MONTHS[it.mes - 1]} ${statusTxt}</text>
      `;
    }).join('');

    return `
      <svg viewBox="0 0 ${w} ${h}" width="100%" style="background:#070e1d; border:1px solid rgba(56,189,248,0.28); border-radius:8px; margin-top:10px;">
        ${ticks}${rows}${nowLine}
      </svg>`;
  }

  function exportPrintableMatrix() {
    const active = state.items.filter(x => x.activo);
    const totalCapex = active.reduce((s, x) => s + (Number(x.capex) || 0), 0);
    const trs = state.items.map(it => {
      const def = ACTIONS[it.accion] || ACTIONS.ptar_cov;
      const fam = FAMILIES[def.fam] || FAMILIES.saneamiento;
      return `<tr>
        <td><strong>Año ${it.anio} · ${MONTHS[it.mes - 1]}</strong> (${BASE_YEAR + it.anio})</td>
        <td>${fam.label}</td>
        <td>${def.label}</td>
        <td><strong>${it.valor}${def.unit}</strong></td>
        <td>${it.modo === 'rampa' ? `Rampa (${it.dur} meses)` : 'Instantáneo'}</td>
        <td>${it.capex > 0 ? `$${it.capex.toLocaleString('es-CO')} M` : '—'}</td>
        <td>${it.nota || '—'}</td>
        <td>${it.activo ? 'Activa' : 'Pausada'}</td>
      </tr>`;
    }).join('');
    const html = `<!DOCTYPE html><html lang="es"><head><meta charset="UTF-8"/>
      <title>Matriz Prospectiva POTER — ${state.portfolioName}</title>
      <style>
        body{font-family:'Segoe UI',system-ui,sans-serif;margin:18px;color:#0f172a;background:#f1f5f9;}
        .sheet{max-width:1040px;margin:0 auto;background:#fff;padding:22px 26px;border-radius:10px;}
        h1{margin:0 0 4px;font-size:18px;color:#0c4a6e;}
        .sub{font-size:12px;color:#475569;margin-bottom:14px;}
        table{width:100%;border-collapse:collapse;font-size:11.5px;}
        th,td{padding:6px 7px;border-bottom:1px solid #cbd5e1;text-align:left;}
        th{background:#e2e8f0;font-size:10.5px;text-transform:uppercase;}
        .bar{display:flex;justify-content:flex-end;margin-bottom:10px;}
        button{border:none;border-radius:6px;padding:7px 14px;background:#0369a1;color:#fff;font-weight:600;cursor:pointer;}
        @media print{@page{size:letter landscape;margin:10mm;}body{background:#fff;margin:0;}.bar{display:none;}.sheet{padding:0;}}
      </style></head><body>
      <div class="bar"><button onclick="window.print()">🖨️ Imprimir / Guardar PDF</button></div>
      <div class="sheet">
        <h1>Matriz Prospectiva de Intervenciones (Estilo POTER) · ${state.portfolioName}</h1>
        <div class="sub">Observatorio de Inteligencia HidroTerritorial v6.4.3 · Intervenciones activas: ${active.length} · CAPEX estimado: $${totalCapex.toLocaleString('es-CO')} M USD · Generado: ${new Date().toLocaleString('es-CO')}</div>
        <table>
          <thead><tr><th>Fecha (Año · Mes)</th><th>Familia</th><th>Intervención</th><th>Meta / Valor</th><th>Ejecución</th><th>CAPEX</th><th>Observación</th><th>Estado</th></tr></thead>
          <tbody>${trs || '<tr><td colspan="8" style="text-align:center;">Sin intervenciones programadas (Tendencial).</td></tr>'}</tbody>
        </table>
      </div></body></html>`;
    const win = window.open('', '_blank');
    if (win) { win.document.write(html); win.document.close(); }
  }

  function renderModal() {
    if (!modalEl) {
      modalEl = document.createElement('div');
      modalEl.id = 'stiPoterModal';
      modalEl.addEventListener('click', e => { if (e.target === modalEl) modalEl.style.display = 'none'; });
      document.body.appendChild(modalEl);
    }

    const activeItems = state.items.filter(x => x.activo);
    const totalCapex = activeItems.reduce((s, x) => s + (Number(x.capex) || 0), 0);
    const actOpts = Object.entries(ACTIONS).map(([k, a]) =>
      `<option value="${k}">[${FAMILIES[a.fam].label}] ${a.label}</option>`
    ).join('');
    const monthOpts = MONTHS.map((m, i) => `<option value="${i + 1}">${m}</option>`).join('');
    const presetOpts = Object.entries(PRESETS).map(([k, p]) =>
      `<option value="${k}" ${state.presetKey === k ? 'selected' : ''}>${p.name}</option>`
    ).join('');

    const rowsHtml = state.items.length ? state.items.map(it => {
      const def = ACTIONS[it.accion] || ACTIONS.ptar_cov;
      const fam = FAMILIES[def.fam] || FAMILIES.saneamiento;
      const rt = runtime[it.id];
      const badge = rt
        ? (rt.done ? '<span style="color:#34d399;font-weight:700;">✓ Aplicada</span>'
          : (rt.started ? '<span style="color:#fbbf24;font-weight:700;">▶ En rampa</span>' : '<span style="color:#94a3b8;">Programada</span>'))
        : '<span style="color:#94a3b8;">Programada</span>';
      return `<tr style="${it.activo ? '' : 'opacity:0.45;'}">
        <td style="text-align:center;"><input type="checkbox" class="pot-chk" data-id="${it.id}" ${it.activo ? 'checked' : ''} /></td>
        <td style="white-space:nowrap;"><strong>A${it.anio} · ${MONTHS[it.mes - 1]}</strong> <span style="color:#94a3b8;font-size:10px;">(${BASE_YEAR + it.anio})</span></td>
        <td><span class="pot-tag" style="color:${fam.color};">${fam.label}</span></td>
        <td>${def.label}</td>
        <td><strong>${it.valor}${def.unit}</strong></td>
        <td style="white-space:nowrap;">${it.modo === 'rampa' ? `Rampa ${it.dur}m` : 'Instantáneo'}</td>
        <td>${it.capex > 0 ? `$${it.capex} M` : '—'}</td>
        <td style="font-size:10.8px;color:#cbd5e1;">${it.nota || '—'}</td>
        <td style="font-size:10.5px;">${badge}</td>
        <td><button type="button" class="btn sm pot-del" data-id="${it.id}" style="padding:2px 6px;font-size:10px;border-color:#f43f5e;color:#fda4af;">✕</button></td>
      </tr>`;
    }).join('') : `<tr><td colspan="10" style="text-align:center;padding:14px;color:#94a3b8;">Matriz vacía (Escenario Tendencial). Elige un portafolio preconfigurado o añade tu primera intervención.</td></tr>`;

    modalEl.innerHTML = `
      <div id="stiPoterBox">
        <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px; border-bottom:1px solid rgba(56,189,248,0.3); padding-bottom:8px;">
          <div>
            <strong style="font-size:14.5px; color:#7dd3fc;">📅 Matriz Prospectiva de Intervenciones en el Tiempo (Estilo POTER · v6.4.3)</strong>
            <div style="font-size:11px; color:#94a3b8;">Portafolio activo: <strong style="color:#e2e8f0;">${state.portfolioName}</strong> · Se ejecuta automáticamente al pulsar <strong>Iniciar</strong>.</div>
          </div>
          <div style="display:flex; gap:6px; flex-wrap:wrap;">
            <button type="button" id="potBtnExportJson" class="btn sm">Exportar JSON</button>
            <button type="button" id="potBtnImportJson" class="btn sm">Importar JSON</button>
            <button type="button" id="potBtnPrint" class="btn sm" style="border-color:#38bdf8;color:#7dd3fc;">🖨️ Cronograma PDF</button>
            <button type="button" id="potBtnClose" class="btn sm">Cerrar ✕</button>
          </div>
        </div>

        <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px; margin-top:10px;">
          <div style="display:flex; gap:6px; align-items:center; flex-wrap:wrap;">
            <span style="font-size:11px; color:#94a3b8;">Portafolio base:</span>
            <select id="potPresetSel" style="background:#0f172a;color:#e2e8f0;border:1px solid rgba(56,189,248,0.45);border-radius:6px;padding:4px 8px;font-size:11.5px;">
              <option value="">— Personalizado / Elegir portafolio —</option>
              ${presetOpts}
            </select>
            <button type="button" id="potBtnApplyPreset" class="btn sm" style="border-color:#34d399;color:#6ee7b7;">Cargar Portafolio</button>
          </div>
          <div style="display:flex; gap:6px; flex-wrap:wrap;">
            <span class="pot-pill">Activas: <strong style="color:#7dd3fc;">${activeItems.length}</strong></span>
            <span class="pot-pill">CAPEX est.: <strong style="color:#34d399;">$${totalCapex.toLocaleString('es-CO')} M USD</strong></span>
            <span class="pot-pill">Reloj: <strong style="color:#fbbf24;">Año ${Math.floor(currentMonthIdx / 12)} · ${MONTHS[currentMonthIdx % 12]}</strong></span>
          </div>
        </div>

        ${buildGanttSvg()}

        <div class="pot-grid-add">
          <div><label>Año (0–50)</label><input type="number" id="potInAnio" min="0" max="50" value="3" /></div>
          <div><label>Mes</label><select id="potInMes">${monthOpts}</select></div>
          <div><label>Intervención / Evento</label><select id="potInAccion">${actOpts}</select></div>
          <div><label>Meta / Valor</label><input type="number" id="potInValor" step="any" value="80" /></div>
          <div><label>Modo</label><select id="potInModo"><option value="rampa">Rampa gradual</option><option value="instantaneo">Instantáneo</option></select></div>
          <div><label>Rampa (m)</label><input type="number" id="potInDur" min="1" max="120" value="24" /></div>
          <div><label>CAPEX (M$)</label><input type="number" id="potInCapex" min="0" step="1" value="0" /></div>
          <div><label>Descripción / Hito</label><input type="text" id="potInNota" placeholder="Ej. Nuevo Vaso RS / Trasvase / PTAR..." /></div>
          <div><button type="button" id="potBtnAdd" class="btn sm" style="border-color:#34d399;color:#6ee7b7;height:28px;">+ Añadir</button></div>
        </div>

        <div style="overflow-x:auto;">
          <table class="pot-tbl">
            <thead><tr><th style="width:32px;">On</th><th>Año · Mes</th><th>Familia</th><th>Intervención</th><th>Meta</th><th>Ejecución</th><th>CAPEX</th><th>Hito / Nota</th><th>Estado</th><th></th></tr></thead>
            <tbody>${rowsHtml}</tbody>
          </table>
        </div>
        <input type="file" id="potFileIn" accept=".json" style="display:none;" />
      </div>`;

    modalEl.style.display = 'flex';

    const selAct = document.getElementById('potInAccion');
    selAct?.addEventListener('change', () => {
      const d = ACTIONS[selAct.value];
      if (!d) return;
      const vEl = document.getElementById('potInValor');
      const dEl = document.getElementById('potInDur');
      const mEl = document.getElementById('potInModo');
      if (vEl) { vEl.value = d.defVal; vEl.min = d.min; vEl.max = d.max; vEl.step = d.step; }
      if (dEl) dEl.value = d.defDur;
      if (mEl) mEl.value = (d.mode === 'shock_nino' || d.mode === 'shock_nina' || d.mode === 'landfill_expand') ? 'instantaneo' : 'rampa';
    });

    document.getElementById('potBtnClose')?.addEventListener('click', () => { modalEl.style.display = 'none'; });
    document.getElementById('potBtnPrint')?.addEventListener('click', exportPrintableMatrix);
    document.getElementById('potBtnApplyPreset')?.addEventListener('click', () => {
      const k = document.getElementById('potPresetSel')?.value;
      if (!k || !PRESETS[k]) return;
      state = {
        presetKey: k,
        portfolioName: PRESETS[k].name,
        items: PRESETS[k].items.map(normalizeItem)
      };
      runtime = {};
      saveStore();
      renderModal();
    });
    document.getElementById('potBtnAdd')?.addEventListener('click', () => {
      const item = normalizeItem({
        anio: document.getElementById('potInAnio')?.value,
        mes: document.getElementById('potInMes')?.value,
        accion: document.getElementById('potInAccion')?.value,
        valor: document.getElementById('potInValor')?.value,
        modo: document.getElementById('potInModo')?.value,
        dur: document.getElementById('potInDur')?.value,
        capex: document.getElementById('potInCapex')?.value,
        nota: document.getElementById('potInNota')?.value,
        activo: true
      });
      state.items.push(item);
      state.presetKey = '';
      if (state.portfolioName.startsWith('0. Tendencial')) state.portfolioName = 'Portafolio Personalizado';
      saveStore();
      renderModal();
    });
    document.getElementById('potBtnExportJson')?.addEventListener('click', () => {
      const blob = new Blob([JSON.stringify(state, null, 2)], { type: 'application/json' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = `Matriz_POTER_${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
    });
    document.getElementById('potBtnImportJson')?.addEventListener('click', () => document.getElementById('potFileIn')?.click());
    document.getElementById('potFileIn')?.addEventListener('change', e => {
      const f = e.target.files && e.target.files[0];
      if (!f) return;
      const r = new FileReader();
      r.onload = () => {
        try {
          const obj = JSON.parse(String(r.result || '{}'));
          if (obj && Array.isArray(obj.items)) {
            loadState(obj);
            renderModal();
          }
        } catch (err) { alert('JSON de Matriz POTER inválido: ' + err.message); }
      };
      r.readAsText(f);
    });
    modalEl.querySelectorAll('.pot-chk').forEach(chk => {
      chk.addEventListener('change', () => {
        const it = state.items.find(x => x.id === chk.dataset.id);
        if (it) { it.activo = chk.checked; saveStore(); renderModal(); }
      });
    });
    modalEl.querySelectorAll('.pot-del').forEach(btn => {
      btn.addEventListener('click', () => {
        state.items = state.items.filter(x => x.id !== btn.dataset.id);
        delete runtime[btn.dataset.id];
        state.presetKey = '';
        saveStore();
        renderModal();
      });
    });
  }

  function updateTopButton() {
    const btn = document.getElementById('btnMatrizPoter');
    if (!btn) return;
    const cnt = state.items.filter(x => x.activo).length;
    btn.textContent = `📅 Matriz POTER (${cnt})`;
    btn.style.borderColor = cnt > 0 ? '#f59e0b' : '#38bdf8';
    btn.style.color = cnt > 0 ? '#fde68a' : '#7dd3fc';
    btn.style.background = cnt > 0 ? 'rgba(245,158,11,0.16)' : '';
  }

  function attachTopButton() {
    const anchor = document.getElementById('btnSaveScenario') || document.getElementById('btnFreezeGhost');
    if (!anchor || !anchor.parentElement || document.getElementById('btnMatrizPoter')) return;
    const btn = document.createElement('button');
    btn.id = 'btnMatrizPoter';
    btn.type = 'button';
    btn.className = 'btn sm';
    btn.title = 'Abrir Matriz Prospectiva de Intervenciones en el Tiempo (Año, Mes · Estilo POTER)';
    btn.style.cssText = 'font-size:0.72rem; margin-right:4px;';
    btn.addEventListener('click', renderModal);
    anchor.parentElement.insertBefore(btn, anchor);
    updateTopButton();
  }

  function getState() {
    return {
      presetKey: state.presetKey || '',
      portfolioName: state.portfolioName,
      items: state.items.map(x => ({ ...x }))
    };
  }

  function loadState(next) {
    if (!next || !Array.isArray(next.items)) return;
    state = {
      presetKey: String(next.presetKey || ''),
      portfolioName: String(next.portfolioName || 'Portafolio Cargado'),
      items: next.items.map(normalizeItem)
    };
    runtime = {};
    saveStore();
  }

  function init() {
    ensureStyles();
    loadStore();
    attachTopButton();
    setInterval(attachTopButton, 1800);

    window.STIMatrizPoter = {
      open: renderModal,
      onMonthStep,
      onReset,
      getState,
      loadState,
      getSummary: () => ({
        name: state.portfolioName,
        activeCount: state.items.filter(x => x.activo).length,
        capexMUsd: state.items.filter(x => x.activo).reduce((s, x) => s + (Number(x.capex) || 0), 0)
      })
    };
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => setTimeout(init, 600));
  } else {
    setTimeout(init, 600);
  }
})();