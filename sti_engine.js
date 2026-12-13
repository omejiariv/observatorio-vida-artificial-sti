/* ============================================================================
   OBSERVATORIO DE VIDA ARTIFICIAL Y SEGURIDAD TERRITORIAL v5.2
   Archivo: sti_engine.js (Parte 1 de 2 — Motor físico, PTAP/PTAR, Movilidad,
            Liebig 4F, Cuencas IDEAM y Rasters Reales Cob2026 + DEM + PPAM)
   ============================================================================ */
(() => {
  const App     = window.ObsApp;
  const Geo     = window.STIGeo;
  const IT      = window.STIInfraTech;
  const Supa    = window.STISupabase || null;
  const Rasters = window.STIRasters  || null;
  if (!App || !Geo || !IT) return;

  const MONTHS = ['Ene','Feb','Mar','Abr','May','Jun','Jul','Ago','Sep','Oct','Nov','Dic'];
  const BASE_RAIN_MM = [65, 75, 90, 125, 110, 60, 50, 40, 100, 140, 120, 90];
  const AGE_LABELS = ['0-8','9-17','18-26','27-35','36-44','45-53','54-62','63-71','72-80','>80'];
  const FEMALE_RATIOS = [0.50, 0.49, 0.48, 0.50, 0.50, 0.49, 0.46, 0.53, 0.45, 0.50];
  const AGE_PROFILES = {
    cortiocho:    [18, 16, 15, 13, 11, 9, 7, 5, 4, 2],
    bono:         [10, 12, 18, 18, 15, 11, 7, 5, 3, 1],
    envejecido:   [7, 8, 9, 10, 11, 13, 14, 13, 10, 5],
    estacionario: [11, 11, 11, 11, 11, 11, 10, 9, 8, 7]
  };

  const CELL_NAMES = {
    '-2': 'Fuera de la cuenca (máscara)',
    '-1': 'Sin asignar (Escenario Cero)',
    0: 'Territorio Colectivo / Arbustiva', 1: 'Parcela / Pastos', 2: 'Cultivo de Maíz / Transitorio',
    3: 'Cultivo de Fríjol / Permanente', 4: 'Bosque protector / galería', 5: 'Zona de recarga / Páramo',
    6: 'Río / Red hídrica', 7: 'Zona Urbana', 8: 'Equipamientos / Centralidad',
    9: 'Parque / Zona verde', 10: 'Camino vecinal', 11: 'Servidumbre',
    12: 'Afloramiento de Carbón', 13: 'Relleno Sanitario', 14: 'Movimientos en Masa / Degradado',
    15: 'Bocatoma', 16: 'Puente', 17: 'Embalse multipropósito'
  };

  const SCENARIOS = {
    empty: {
      template: 'empty', archetype: 'rural', pop: 1000, area: 50, pmax: 10000, model: 'logistic', feedback: true,
      birth: 32, death: 26, profile: 'cortiocho', enso: 'neutral', ccT: 0, ccR: 0,
      waterCons: 150, schoolRooms: 5, aqPump: 50, compost: 0, energy: 0, agri: 0, embalse: false,
      effStoves: false, woodSub: 2.2, woodBio: 120, woodIma: 5.0, coalRecov: 40,
      aqPor: 5, aqPerm: 1.0, aqThick: 1.0, aqArea: 3.0, aqInfilt: 14, bocatomaC: 20, bridgeC: 42
    },
    cortiocho: {
      template: 'cortiocho', archetype: 'rural', pop: 2400, area: 50, pmax: 20000, model: 'logistic', feedback: true,
      birth: 35, death: 29, profile: 'cortiocho', enso: 'cycle', ccT: 0, ccR: 0,
      waterCons: 150, schoolRooms: 5, aqPump: 50, compost: 0, energy: 0, agri: 0, embalse: false,
      effStoves: false, woodSub: 2.2, woodBio: 120, woodIma: 5.0, coalRecov: 40,
      aqPor: 5, aqPerm: 1.0, aqThick: 1.0, aqArea: 3.0, aqInfilt: 14, bocatomaC: 20, bridgeC: 42
    },
    nino_crisis: {
      template: 'cortiocho', archetype: 'rural', pop: 3200, area: 50, pmax: 20000, model: 'logistic', feedback: true,
      birth: 36, death: 28, profile: 'cortiocho', enso: 'nino', ccT: 1.5, ccR: -15,
      waterCons: 165, schoolRooms: 6, aqPump: 70, compost: 0, energy: 0, agri: 0, embalse: false, deforest: true,
      effStoves: false, woodSub: 2.4, woodBio: 110, woodIma: 4.5, coalRecov: 40,
      aqPor: 5, aqPerm: 1.0, aqThick: 1.0, aqArea: 3.0, aqInfilt: 12, bocatomaC: 18, bridgeC: 42
    },
    cambio_climatico: {
      template: 'canon_andino', archetype: 'rural', pop: 2400, area: 50, pmax: 25000, model: 'logistic', feedback: true,
      birth: 34, death: 28, profile: 'cortiocho', enso: 'cycle', ccT: 2.5, ccR: -12,
      waterCons: 150, schoolRooms: 5, aqPump: 60, compost: 10, energy: 15, agri: 10, embalse: false,
      effStoves: false, woodSub: 2.2, woodBio: 120, woodIma: 5.0, coalRecov: 40,
      aqPor: 6, aqPerm: 1.2, aqThick: 1.5, aqArea: 3.5, aqInfilt: 14, bocatomaC: 20, bridgeC: 42
    },
    metropoli: {
      template: 'valle_aluvial', archetype: 'urbano', pop: 1000000, area: 1000, pmax: 2500000, model: 'logistic', feedback: true,
      birth: 24, death: 18, profile: 'bono', enso: 'cycle', ccT: 1.8, ccR: -6,
      waterCons: 145, schoolRooms: 14, aqPump: 60, compost: 25, energy: 50, agri: 30, embalse: true,
      effStoves: true, woodSub: 2.0, woodBio: 120, woodIma: 5.0, coalRecov: 40,
      aqPor: 12, aqPerm: 6.0, aqThick: 12.0, aqArea: 60.0, aqInfilt: 16, bocatomaC: 46, bridgeC: 55
    },
    pacto_sostenible: {
      template: 'cortiocho', archetype: 'mixto', pop: 2400, area: 50, pmax: 20000, model: 'logistic', feedback: true,
      birth: 30, death: 26, profile: 'cortiocho', enso: 'cycle', ccT: 1.2, ccR: -5,
      waterCons: 105, schoolRooms: 12, aqPump: 40, compost: 45, energy: 75, agri: 45, embalse: true,
      effStoves: true, woodSub: 2.2, woodBio: 120, woodIma: 5.5, coalRecov: 40,
      aqPor: 6, aqPerm: 1.5, aqThick: 1.5, aqArea: 3.5, aqInfilt: 18, bocatomaC: 28, bridgeC: 46
    },
    colapso_libre: {
      template: 'cortiocho', archetype: 'rural', pop: 3000, area: 50, pmax: 50000, model: 'constant', feedback: true,
      birth: 42, death: 24, profile: 'cortiocho', enso: 'cycle', ccT: 2.0, ccR: -10,
      waterCons: 180, schoolRooms: 5, aqPump: 90, compost: 0, energy: 0, agri: 0, embalse: false,
      effStoves: false, woodSub: 2.2, woodBio: 120, woodIma: 5.0, coalRecov: 40,
      aqPor: 5, aqPerm: 1.0, aqThick: 1.0, aqArea: 3.0, aqInfilt: 14, bocatomaC: 20, bridgeC: 36
    },
    mixto_periurbano: {
      template: 'valle_aluvial', archetype: 'mixto', pop: 45000, area: 100, pmax: 140000, model: 'logistic', feedback: true,
      birth: 28, death: 20, profile: 'bono', enso: 'cycle', ccT: 1.5, ccR: -8,
      waterCons: 140, schoolRooms: 10, aqPump: 55, compost: 15, energy: 30, agri: 20, embalse: true,
      effStoves: true, woodSub: 2.1, woodBio: 120, woodIma: 5.0, coalRecov: 40,
      aqPor: 8, aqPerm: 3.0, aqThick: 5.0, aqArea: 14.0, aqInfilt: 15, bocatomaC: 34, bridgeC: 48
    }
  };

  // ================= ESTADO GENERAL STI v5.2 =================
  let initialized = false;
  let SCOLS = 100, SROWS = 50;
  let gridResMode = 'auto';
  let currentScenarioKey = 'cortiocho';
  let currentTemplateKey = 'cortiocho';
  let customGeoJSON = null;
  let customBasinPayload = null;
  let customBasinEmpty = false;
  let activeCellCount = 0;

  // Capas biofísicas reales (v5.2: Coberturas 2026 + DEM 25m + PPAM)
  let realElevGrid = null;
  let realRainGrid = null;
  let realBioMeta = null;
  let realCobNative = null;
  const Profiles = window.STIProfiles || null;
  let profileCanvasBox = null;
  let profileCanvasBound = false;

  function getProfileState() {
    const ab = (Supa && Supa.getActiveBasin()) || window._stiCustomGeoContext || null;
    return {
      cols: SCOLS,
      rows: SROWS,
      grid: stiGrid,
      aqMask,
      elevGrid: realElevGrid,
      rainGrid: realRainGrid,
      drawdownGrid: (typeof lastWellHydraulics !== 'undefined' && lastWellHydraulics) ? lastWellHydraulics.drawdown : null,
      waterTableDepth: (typeof waterTableDepth !== 'undefined') ? waterTableDepth : 4.0,
      cobNative: realCobNative,
      activeBasin: ab,
      profileElev: (typeof profileElev !== 'undefined') ? profileElev : null,
      baseRainMm: baseAnnualRainMm,
      cellNames: (typeof CELL_NAMES !== 'undefined') ? CELL_NAMES : {},
      areaKm2: ab ? ab.area_km2 : ((typeof areaKm2 !== 'undefined') ? areaKm2 : 50),
      activeCellCount: (typeof activeCellCount !== 'undefined') ? activeCellCount : (SCOLS * SROWS)
    };
  }

  function syncProfileUI() {
    if (!Profiles) return;
    const isDrw = Profiles.isDrawing();
    const hasP = Profiles.hasProfile();
    const nPts = Profiles.getPointCount();
    const bDraw = document.getElementById('btnProfDraw');
    const bFin  = document.getElementById('btnProfFinish');
    const bUndo = document.getElementById('btnProfUndo');
    const bClr  = document.getElementById('btnProfClear');
    const bCsv  = document.getElementById('btnProfCsv');
    if (bDraw) {
      bDraw.textContent = isDrw ? 'Trazando...' : 'Trazar Perfil';
      bDraw.style.background = isDrw ? '#d97706' : '';
      bDraw.style.color = isDrw ? '#0f172a' : '#fde68a';
    }
    if (bFin)  bFin.style.display = (isDrw && nPts >= 2) ? '' : 'none';
    if (bUndo) bUndo.style.display = (isDrw && nPts >= 1) ? '' : 'none';
    if (bClr)  bClr.disabled = !hasP && !isDrw;
    if (bCsv)  bCsv.disabled = !hasP;
  }

  function bindProfileCanvas(cv) {
    if (profileCanvasBound || !cv || !Profiles) return;
    profileCanvasBound = true;

    const toLogical = e => {
      const rect = cv.getBoundingClientRect();
      const box = profileCanvasBox || { lw: rect.width, lh: rect.height };
      return {
        px: ((e.clientX - rect.left) / Math.max(1, rect.width)) * box.lw,
        py: ((e.clientY - rect.top) / Math.max(1, rect.height)) * box.lh
      };
    };

    const inMap = (px, py) => {
      if (!profileCanvasBox) return null;
      const { ox, oy, mapW, mapH } = profileCanvasBox;
      if (px < ox || px > ox + mapW || py < oy || py > oy + mapH) return null;
      return { nx: (px - ox) / mapW, ny: (py - oy) / mapH };
    };

    // Interceptar en fase de captura cuando está activo el modo Trazar Perfil
    cv.addEventListener('mousedown', e => {
      if (!Profiles.isDrawing() || e.button !== 0) return;
      const { px, py } = toLogical(e);
      const norm = inMap(px, py);
      if (!norm) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      Profiles.addPoint(norm.nx, norm.ny);
      if (e.detail >= 2 && Profiles.getPointCount() >= 2) {
        Profiles.finishDrawing();
      }
      syncProfileUI();
      App.render();
    }, true);

    cv.addEventListener('click', e => {
      if (!Profiles.isDrawing()) return;
      const { px, py } = toLogical(e);
      if (!inMap(px, py)) return;
      e.preventDefault();
      e.stopImmediatePropagation();
    }, true);

    cv.addEventListener('dblclick', e => {
      if (!Profiles.isDrawing()) return;
      const { px, py } = toLogical(e);
      if (!inMap(px, py)) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      Profiles.finishDrawing();
      syncProfileUI();
      App.render();
    }, true);

    cv.addEventListener('mousemove', e => {
      const { px, py } = toLogical(e);
      if (Profiles.isDrawing()) {
        const norm = inMap(px, py);
        Profiles.setMapHover(norm ? norm.nx : null, norm ? norm.ny : null);
        App.render();
        return;
      }
      if (Profiles.hasProfile() && Profiles.handlePanelHover(px, py)) {
        App.render();
      }
    });

    cv.addEventListener('mouseleave', () => {
      let dirty = false;
      if (Profiles.isDrawing()) { Profiles.setMapHover(null, null); dirty = true; }
      if (Profiles.clearPanelHover()) dirty = true;
      if (dirty) App.render();
    });

    window.addEventListener('keydown', e => {
      if (!Profiles.isDrawing()) return;
      if (e.key === 'Escape') {
        Profiles.clear();
        syncProfileUI();
        App.render();
      } else if (e.key === 'Enter' && Profiles.getPointCount() >= 2) {
        Profiles.finishDrawing();
        syncProfileUI();
        App.render();
      } else if (e.key === 'Backspace' || (e.ctrlKey && e.key.toLowerCase() === 'z')) {
        Profiles.undoPoint();
        syncProfileUI();
        App.render();
      }
    });
  }

  let savedBasinInit = null;
  let baseAnnualRainMm = 1065;

  let stiGrid = [], aqMask = [], riverRows = [], profileElev = [];
  let wells = [];
  let wellQDefault = 180;
  let lastWellHydraulics = null;

  let monthIndex = 0;
  let stiView = 'base';
  let stiTool = 'paint';
  let paintLayer = '4';
  let brushRadius = 1;

  // Escala, demografía y clima
  let initPop = 2400, areaKm2 = 50, pMax = 20000;
  let growthModel = 'logistic', feedbackEnabled = true;
  let birthRate = 35, deathRate = 29;
  let ageWeights = AGE_PROFILES.cortiocho.slice();

  let ensoMode = 'cycle', shockType = null, shockMonthsLeft = 0;
  let ccTemp = 0.0, ccRain = 0;
  let trasvaseM3s = 0, baseLandfillCapTon = 0;

  // Acuífero editable
  let aqPorosity = 5.0, aqPerm = 1.0, aqThick = 1.0, aqAreaKm2 = 3.0, aqInfiltPct = 14, aqPumpAllow = 50;

  // Gobernanza y Bioenergía
  let waterCons = 150, schoolRooms = 5, compostPct = 0, energySavePct = 0, agriTechPct = 0;
  let effStoves = false, woodSubFactor = 2.2, woodBioPerHa = 120, woodIma = 5.0, coalRecovPct = 40;

  // Infraestructura vs Tecnología (v5.0/5.2)
  let infraCfg = IT.getDefaultState('rural');
  let showVectorLayer = true;

  // Infraestructura móvil
  let bocatoma = { c: 20, r: 10, active: true };
  let bridge = { c: 42, r: 21, active: true };
  let embalse = { c: 32, r: 16, active: false };
  let school = { c: 63, r: 22 };

  // Demografía 0..99
  let popM = new Float64Array(100), popF = new Float64Array(100);
  let officialPyr = null, initGroups21M = null, initGroups21F = null;
  function clearOfficialPyramid() { officialPyr = null; initGroups21M = null; initGroups21F = null; }
  let initGroups = new Array(10).fill(0);

  // Stocks físicos
  let initForestHa = 300;
  let coalCapTon = 104000, coalRemTon = 104000;
  let landfillCapTon = 24000, landfillUsedTon = 0;
  let aquiferCapM3 = 150000, aquiferM3 = 150000;
  let embalseCapM3 = 450000, embalseM3 = 0, embalseSediment = 0;
  let deforestAccumHa = 0, totalWoodDeforestHa = 0;

  // Telemetría, Liebig 4F y Escenario A congelado
  let stiHistory = [], ghostHistory = null;
  let eventLog = [], loggedFlags = {};
  let firstLimit = null;
  let breachByStave = {};
  let lastSnapshot = null;

  // ================= UTILIDADES =================
  function areaRatio() { return areaKm2 / 50; }
  function haPerCell() {
    const denom = activeCellCount > 0 ? activeCellCount : Math.max(1, SCOLS * SROWS);
    return (areaKm2 * 100) / denom;
  }
  function fmtCellArea(h) {
    const v = Number.isFinite(h) ? h : haPerCell();
    if (v < 0.1) return `${Math.round(v * 10000).toLocaleString('es-CO')} m²`;
    if (v < 1) return `${v.toFixed(2)} ha`;
    return `${v.toFixed(1)} ha`;
  }
  function cellSideKm() { return Math.sqrt(haPerCell()) * 0.1; }
  function flowScale() { return Math.pow(areaRatio(), 0.85); }

  function getTargetDims() {
    if (gridResMode === '260x130') return { cols: 260, rows: 130 };
    if (gridResMode === '200x100') return { cols: 200, rows: 100 };
    if (gridResMode === 'auto' && customBasinPayload) return { cols: 200, rows: 100 };
    return Geo.getGridDims(areaKm2, gridResMode);
  }

  function clearRealBioData() {
    realElevGrid = null;
    realRainGrid = null;
    realBioMeta = null;
    window._stiHighForestMask = null;
    window._stiHighForestDims = null;
    realCobNative = null;
    savedBasinInit = null;
    baseAnnualRainMm = 1065;
  }

  function fmtNum(n) {
    if (n >= 1e6) return (n / 1e6).toFixed(2) + 'M';
    if (n >= 1e4) return (n / 1e3).toFixed(1) + 'k';
    return Math.round(n).toLocaleString('es-CO');
  }

  function addLog(text, level = 'info') {
    const yr = Math.floor(monthIndex / 12);
    const mo = MONTHS[monthIndex % 12];
    eventLog.unshift({ tag: `A${yr}·${mo}`, text, level });
    if (eventLog.length > 40) eventLog.pop();
    renderEventLog();
  }

  function renderEventLog() {
    const box = document.getElementById('stiEventLog');
    if (!box) return;
    box.innerHTML = eventLog.map(e => `<div class="log-entry log-${e.level}">[${e.tag}] ${e.text}</div>`).join('');
  }

  // ================= DEMOGRAFÍA POR COHORTES =================
  function buildAgeSliders() {
    const box = document.getElementById('ageSlidersBox');
    if (!box) return;
    box.innerHTML = '';
    AGE_LABELS.forEach((lbl, idx) => {
      const row = document.createElement('div');
      row.className = 'age-row';
      row.innerHTML = `
        <span>${lbl}a</span>
        <input type="range" min="1" max="35" step="0.5" value="${ageWeights[idx]}" data-ageidx="${idx}" />
        <span id="agePct-${idx}">${ageWeights[idx].toFixed(1)}%</span>
      `;
      row.querySelector('input').addEventListener('input', e => {
        normalizeAgeWeights(idx, Number(e.target.value));
        resetSim({ keepMap: currentTemplateKey === 'empty' || !!customGeoJSON || !!customBasinPayload });
      });
      box.appendChild(row);
    });
  }

  function normalizeAgeWeights(changedIdx, newVal) {
    clearOfficialPyramid();
    newVal = Math.max(1, Math.min(55, newVal));
    const othersSum = ageWeights.reduce((acc, v, i) => i === changedIdx ? acc : acc + v, 0);
    const remain = Math.max(1, 100 - newVal);
    for (let i = 0; i < 10; i++) {
      if (i === changedIdx) ageWeights[i] = newVal;
      else ageWeights[i] = othersSum > 0 ? (ageWeights[i] / othersSum) * remain : remain / 9;
    }
    syncAgeSlidersUI();
  }

  function syncAgeSlidersUI() {
    ageWeights.forEach((v, i) => {
      const inp = document.querySelector(`#ageSlidersBox input[data-ageidx="${i}"]`);
      const sp = document.getElementById(`agePct-${i}`);
      if (inp) inp.value = v.toFixed(1);
      if (sp) sp.textContent = `${v.toFixed(1)}%`;
    });
  }

  function initDemography() {
    popM = new Float64Array(100);
    popF = new Float64Array(100);
    if (officialPyr && Array.isArray(officialPyr.m100) && Array.isArray(officialPyr.f100)) {
      for (let a = 0; a < 100; a++) { popM[a] = initPop * officialPyr.m100[a]; popF[a] = initPop * officialPyr.f100[a]; }
      const b21 = getAgeGroups21(officialPyr);
      initGroups21M = b21.male.slice(); initGroups21F = b21.female.slice();
      initGroups = getAgeGroups().totals.slice();
      return;
    }
    initGroups21M = null; initGroups21F = null;
    const sumW = ageWeights.reduce((a, b) => a + b, 0) || 100;
    for (let g = 0; g < 10; g++) {
      const gPop = initPop * (ageWeights[g] / sumW);
      const fRatio = FEMALE_RATIOS[g];
      const sA = g * 9, eA = g < 9 ? sA + 8 : 99, span = eA - sA + 1;
      for (let a = sA; a <= eA; a++) {
        const taper = g === 9 ? Math.exp(-(a - 81) * 0.14) : 1;
        popF[a] = gPop * fRatio * taper;
        popM[a] = gPop * (1 - fRatio) * taper;
      }
      if (g === 9) {
        let s = 0;
        for (let a = 81; a <= 99; a++) s += popF[a] + popM[a];
        const sc = s > 0 ? gPop / s : 0;
        for (let a = 81; a <= 99; a++) { popF[a] *= sc; popM[a] *= sc; }
      } else {
        for (let a = sA; a <= eA; a++) { popF[a] /= span; popM[a] /= span; }
      }
    }
    initGroups = getAgeGroups().totals.slice();
  }

  // v5.8: Calibración de pirámide etaria real y semillas urbanas (cabeceras + c. poblados)
  window.addEventListener('sti:demo-cleared', () => {
    if (!officialPyr || monthIndex !== 0) return;
    clearOfficialPyramid(); initDemography();
    if (window.App && window.App.render) window.App.render();
  });
  window.addEventListener('sti:demo-calibrated', e => {
    const d = e && e.detail;
    if (!d) return;
    const doApply = (monthIndex === 0 || d.fromLoad || d.forceApply);
    if (doApply) {
      if (d.officialPyramid && Array.isArray(d.officialPyramid.m100) && Array.isArray(d.officialPyramid.f100)) officialPyr = d.officialPyramid;
      else clearOfficialPyramid();
    }
    if (Array.isArray(d.pyramidWeights) && d.pyramidWeights.length === 10) {
      ageWeights = d.pyramidWeights.slice();
      syncAgeSlidersUI();
    }
    if (doApply) {
      if (d.p2026) initPop = d.p2026;
      if (d.pMax) pMax = d.pMax;
      if (d.suggestedArchetype && typeof infraCfg !== 'undefined') {
        if (infraCfg.archetype !== d.suggestedArchetype && window.STIInfraTech && window.STIInfraTech.getDefaultState) {
          infraCfg = window.STIInfraTech.getDefaultState(d.suggestedArchetype);
        } else {
          infraCfg.archetype = d.suggestedArchetype;
        }
        const archSel = Array.from(document.querySelectorAll('select')).find(sel =>
          Array.from(sel.options).some(o => o.value === 'urbano') &&
          Array.from(sel.options).some(o => o.value === 'mixto')
        );
        if (archSel) archSel.value = d.suggestedArchetype;
        schoolRooms = d.suggestedArchetype === 'urbano' ? 12 : (d.suggestedArchetype === 'mixto' ? 8 : 5);
      }
      if (window.STIDemografia && window.STIDemografia.seedInitialUrban) {
        window.STIDemografia.seedInitialUrban({
          grid: stiGrid, elevGrid: realElevGrid, cols: SCOLS, rows: SROWS,
          activeBasin: Supa ? Supa.getActiveBasin() : null
        });
      }
      resetSim({ keepMap: true });
      if (window.App && window.App.render) window.App.render();
    }
  });

  function getAgeGroups() {
    const male = new Array(10).fill(0), female = new Array(10).fill(0), totals = new Array(10).fill(0);
    let totalPop = 0;
    for (let a = 0; a < 100; a++) {
      const g = Math.min(9, Math.floor(a / 9));
      male[g] += popM[a]; female[g] += popF[a]; totals[g] += popM[a] + popF[a]; totalPop += popM[a] + popF[a];
    }
    return { male, female, totals, totalPop };
  }
  function getAgeGroups21(pyr) {
    const male = new Array(21).fill(0), female = new Array(21).fill(0), totals = new Array(21).fill(0);
    let totalPop = 0, totalM = 0, totalF = 0;
    for (let a = 0; a < 99; a++) { const b = Math.floor(a / 5); male[b] += popM[a]; female[b] += popF[a]; }
    const m100p = popM[99] * (pyr ? (Number(pyr.frac100M) || 0) : 0), f100p = popF[99] * (pyr ? (Number(pyr.frac100F) || 0) : 0);
    male[19] += popM[99] - m100p; female[19] += popF[99] - f100p; male[20] = m100p; female[20] = f100p;
    for (let b = 0; b < 21; b++) { totals[b] = male[b] + female[b]; totalM += male[b]; totalF += female[b]; totalPop += totals[b]; }
    return { male, female, totals, totalM, totalF, totalPop };
  }

  function stepDemographyYear(stress) {
    const { totalPop } = getAgeGroups();
    if (totalPop <= 10) return;

    const rawRisk = new Float64Array(100);
    let weightedRisk = 0;
    for (let a = 0; a < 100; a++) {
      rawRisk[a] = (a === 0 ? 0.022 : (a < 5 ? 0.005 : 0)) + 0.0018 * Math.exp(0.068 * a);
      weightedRisk += rawRisk[a] * (popM[a] + popF[a]);
    }
    const targetDeaths = totalPop * ((deathRate * stress.mortMult) / 1000);
    const mortScale = weightedRisk > 0 ? targetDeaths / weightedRisk : 1;

    let fertileWomen = 0;
    for (let a = 15; a <= 44; a++) fertileWomen += popF[a];
    const logisticFactor = growthModel === 'logistic' ? Math.max(0.04, 1 - totalPop / Math.max(1000, pMax)) : 1.0;
    const newBirths = Math.max(0, fertileWomen * (((birthRate * stress.birthMult) / 1000) / 0.22) * logisticFactor);

    const nextM = new Float64Array(100), nextF = new Float64Array(100);
    nextM[0] = newBirths * 0.505;
    nextF[0] = newBirths * 0.495;
    const migKeep = Math.max(0.82, 1 - stress.migrationRate);
    for (let a = 0; a < 99; a++) {
      const q = Math.min(0.85, rawRisk[a] * mortScale);
      const youngMig = (a >= 18 && a <= 44) ? migKeep : (1 - stress.migrationRate * 0.45);
      nextM[a + 1] = popM[a] * (1 - q * 1.04) * youngMig;
      nextF[a + 1] = popF[a] * (1 - q * 0.96) * youngMig;
    }
    nextM[99] += popM[99] * 0.55;
    nextF[99] += popF[99] * 0.60;
    popM = nextM; popF = nextF;
    if (window.STIDemografia && window.STIDemografia.reconcileCohorts) {
      window.STIDemografia.reconcileCohorts(popM, popF, totalPop, Math.floor(monthIndex / 12), stress, feedbackEnabled);
    }
  }

  // ================= HIDROCLIMA REAL (PPAM + DEM), CAUDAL Y ACCESIBILIDAD =================
  function getClimateState(mIdx) {
    const year = mIdx / 12, month = mIdx % 12, ccFrac = Math.min(1.5, year / 100);
    let ensoRainMult = 1.0, ensoTempAdd = 0.0, ensoLabel = 'Neutro';

    if (shockMonthsLeft > 0 && shockType) {
      if (shockType === 'nino') { ensoRainMult = 0.64; ensoTempAdd = 1.5; ensoLabel = 'El Niño (Shock)'; }
      else { ensoRainMult = 1.32; ensoTempAdd = -0.6; ensoLabel = 'La Niña (Shock)'; }
    } else if (ensoMode === 'nino') { ensoRainMult = 0.68; ensoTempAdd = 1.4; ensoLabel = 'El Niño'; }
    else if (ensoMode === 'nina') { ensoRainMult = 1.28; ensoTempAdd = -0.6; ensoLabel = 'La Niña'; }
    else if (ensoMode === 'cycle') {
      const wave = Math.sin((mIdx / 54) * Math.PI * 2);
      ensoRainMult = 1 - wave * 0.26; ensoTempAdd = wave * 1.0;
      if (wave > 0.45) ensoLabel = 'El Niño'; else if (wave < -0.45) ensoLabel = 'La Niña';
    }

    const tempAdd = ccTemp * ccFrac + ensoTempAdd;
    const rainMult = Math.max(0.35, ensoRainMult * (1 + (ccRain / 100) * ccFrac));
    const rainScale = baseAnnualRainMm / 1065;
    const monthRainMm = BASE_RAIN_MM[month] * rainScale * rainMult;
    const annualRainMm = baseAnnualRainMm * rainMult;

    const zMin = realBioMeta ? realBioMeta.minElevM : 1000;
    const zMid = realBioMeta ? realBioMeta.meanElevM : 1500;
    const zMax = realBioMeta ? realBioMeta.maxElevM : 2000;
    const lapse = z => 22.8 - ((z - 1000) / 1000) * 6.4 + tempAdd;

    return {
      year, month, monthRainMm, annualRainMm, rainMult, tempAdd, ensoLabel,
      tLow: lapse(zMin), tMid: lapse(zMid), tHigh: lapse(zMax)
    };
  }

  function classifyHoldridge(tempC, rainMm) {
    if (tempC >= 24) return rainMm < 1000 ? 'bms-T (Muy seco Trop.)' : (rainMm < 2000 ? 'bs-T (Seco Tropical)' : (rainMm < 4000 ? 'bh-T (Húmedo Trop.)' : 'bmh-T (Muy húm. Trop.)'));
    if (tempC >= 18) return rainMm < 1000 ? 'bs-PM (Seco Premont.)' : (rainMm < 2000 ? 'bh-PM (Húmedo Premont.)' : (rainMm < 4000 ? 'bmh-PM (Muy húm. PM)' : 'bp-PM (Pluvial PM)'));
    if (tempC >= 12) return rainMm < 1000 ? 'bs-MB (Seco Mont. Bajo)' : (rainMm < 2000 ? 'bh-MB (Húmedo Mont. Bajo)' : (rainMm < 4000 ? 'bmh-MB (Muy húm. MB)' : 'bp-MB (Pluvial MB)'));
    return rainMm < 1000 ? 'bh-M (Húmedo Montano)' : (rainMm < 2000 ? 'bmh-M (Muy húm. Mont.)' : 'bp-M / Páramo Pluvial');
  }

  function bocatomaBaseFlowM3s(c) {
    let frac;
    if (realBioMeta) {
      const zBoc = (realElevGrid && realElevGrid[bocatoma.r]) ? realElevGrid[bocatoma.r][c] : (profileElev[c] || realBioMeta.meanElevM);
      const relief = Math.max(80, realBioMeta.maxElevM - realBioMeta.minElevM);
      frac = Math.max(0.14, Math.min(0.95, (realBioMeta.maxElevM - zBoc) / relief));
    } else {
      frac = Math.max(0.05, c / Math.max(1, SCOLS - 1));
    }
    const base50 = 0.012 * Math.pow(frac / 0.202, 3.08);
    return Math.min(1.66, Math.max(0.004, base50)) * flowScale();
  }

  function computeBridgeTravel() {
    const far = { r: Math.floor(SROWS * 0.92), c: Math.floor(SCOLS * 0.06) };
    const ck = cellSideKm();
    const totalKm = (Math.hypot(far.r - bridge.r, far.c - bridge.c) + Math.hypot(bridge.r - school.r, bridge.c - school.c)) * ck * 1.15;
    return { totalKm, minFoot: (totalKm / 4) * 60, minHorse: (totalKm / 7) * 60 };
  }

  function computeAquiferCapacityM3() {
    return Math.max(10000, aqAreaKm2 * 1e6 * aqThick * (aqPorosity / 100));
  }

  // ================= EVALUACIÓN INTEGRAL v5.2 (4 FAMILIAS EN LIEBIG) =================
  function evaluateSystem(clim, applyMonthlyFlux = false) {
    const { totals, totalPop } = getAgeGroups();
    const children08 = totals[0], families = totalPop / 5;
    const hpc = haPerCell();

    let maizeC = 0, beanC = 0, forestC = 0, highForestC = 0, rechargeC = 0, riverC = 0, urbanC = 0, parkC = 0;
    const _hfMask = (realBioMeta && window._stiHighForestMask && window._stiHighForestMask.length === SROWS * SCOLS) ? window._stiHighForestMask : null;
    for (let r = 0; r < SROWS; r++) {
      for (let c = 0; c < SCOLS; c++) {
        const v = stiGrid[r][c];
        if (v === 2) maizeC++;
        else if (v === 3) beanC++;
        else if (v === 4) forestC++;
        else if (v === 5) {
          rechargeC++;
          if (_hfMask && _hfMask[r * SCOLS + c] === 1) highForestC++;
        }
        else if (v === 6) riverC++;
        else if (v === 7) urbanC++;
        else if (v === 9) parkC++;
      }
    }

    const maizeHa = maizeC * hpc, beanHa = beanC * hpc;
    const forestHa = (forestC + highForestC) * hpc, rechargeHa = rechargeC * hpc;
    const refForestHa = Math.max(50, initForestHa || (300 * areaRatio()));
    const forestPct = Math.min(100, (forestHa / refForestHa) * 100);
    // [v7.1.3] Sin doble conteo: bosque altoandino (>=2.650 m) ya esta contenido en rechargeHa
    const forestShare = (forestC * hpc + rechargeHa) / Math.max(100, 580 * areaRatio());

    // 1. HIDROLOGÍA + EMBALSE POR USO + ACUÍFERO + POZOS
    aquiferCapM3 = computeAquiferCapacityM3();
    if (aquiferM3 > aquiferCapM3) aquiferM3 = aquiferCapM3;
    const aqPctBefore = Math.max(0, Math.min(100, (aquiferM3 / aquiferCapM3) * 100));

    const seasonFactor = (clim.monthRainMm / 88.75) * 0.65 + 0.35 * Math.min(1.2, forestShare);
    const hpMod = (window.STIHidroPecuaria && window.STIHidroPecuaria.isActive && window.STIHidroPecuaria.isActive())
      ? window.STIHidroPecuaria : null;
    const simYrNow = Math.floor(monthIndex / 12);
    const hpSup = hpMod ? hpMod.getRealSupplyM3Day(clim.month, clim.rainMult, forestPct / 100) : null;
    const hpPec = hpMod ? hpMod.getLivestockAtYear(simYrNow) : null;

    const hasRiver = riverC > 0 && bocatoma.active;
    const qRiverBocatoma = hasRiver ? bocatomaBaseFlowM3s(bocatoma.c) * Math.max(0.22, seasonFactor) : 0;
    const qUsableM3Day = ((hpSup && hasRiver) ? hpSup.qAvailM3Day : (qRiverBocatoma * 0.90 * 86400)) + (trasvaseM3s * 86400);
    const pecWaterM3Day = hpPec ? hpPec.totalWaterM3Day : 0;
    const waterDemandM3Day = Math.max(1, (totalPop * waterCons) / 1000 + pecWaterM3Day);

    const monthInflowM3 = qUsableM3Day * 30;
    const monthDemandM3 = waterDemandM3Day * 30;
    let suppliedRawM3 = Math.min(monthInflowM3, monthDemandM3);
    let surplusM3 = Math.max(0, monthInflowM3 - monthDemandM3);
    let deficitM3 = Math.max(0, monthDemandM3 - monthInflowM3);

    const embState = { active: embalse.active, capM3: embalseCapM3, volM3: embalseM3, sediment: embalseSediment };
    const embRes = IT.operateReservoir(infraCfg, embState, {
      monthInflowM3, monthDemandM3, deficitM3, surplusM3, forestShare,
      tempMid: clim.tMid, month: clim.month, applyFlux: applyMonthlyFlux
    });
    if (applyMonthlyFlux) {
      embalseM3 = embState.volM3;
      embalseSediment = embState.sediment;
    }
    suppliedRawM3 += embRes.potableReleaseM3;
    deficitM3 = Math.max(0, deficitM3 - embRes.potableReleaseM3);

    const wellHyd = Geo.computeWellDrawdown(
      SCOLS, SROWS, aqMask, wells,
      { permeability: aqPerm, thickness: aqThick, porosity: aqPorosity },
      aqPctBefore, cellSideKm()
    );
    lastWellHydraulics = wellHyd;

    const wellExtractMonthM3 = Math.min(aquiferM3 * 0.65, wellHyd.actualExtractM3d * 30);
    if (wellExtractMonthM3 > 0) {
      const usefulWell = Math.min(deficitM3, wellExtractMonthM3);
      suppliedRawM3 += usefulWell;
      deficitM3 -= usefulWell;
    }

    let aqEmergencyM3 = 0;
    const aqAvailForEmerg = Math.max(0, aquiferM3 - wellExtractMonthM3);
    if (deficitM3 > 0 && aqAvailForEmerg > aquiferCapM3 * 0.06 && aqPumpAllow > 0) {
      aqEmergencyM3 = Math.min(deficitM3 * (aqPumpAllow / 100), aqAvailForEmerg * 0.14);
      suppliedRawM3 += aqEmergencyM3;
      deficitM3 -= aqEmergencyM3;
    }

    // 2. MOVILIDAD, CALIDAD DEL AIRE (PM2.5) Y SELLAMIENTO
    const tr = computeBridgeTravel();
    const mob = IT.evaluateMobilityAndUrban(infraCfg, {
      totalPop, areaKm2, forestHa, urbanCells: urbanC, parkCells: parkC,
      totalCells: activeCellCount > 0 ? activeCellCount : SCOLS * SROWS,
      waterCons, compostPct, bridgeTravelMin: tr.minFoot
    });

    const effectiveCatchM2 = Math.max(aqAreaKm2 * 1e6 * 0.35, (rechargeHa + forestHa * 0.65) * 10000);
    const infiltEff = Math.max(0.15, 1 - mob.sealingPenalty);
    const rechargeMonthM3 = (clim.monthRainMm / 1000) * effectiveCatchM2 * (aqInfiltPct / 100) * infiltEff;
    const baseflowLossM3 = aquiferM3 * Math.min(0.06, 0.01 + (aqPerm / 400));

    if (applyMonthlyFlux) {
      aquiferM3 = Math.max(0, Math.min(aquiferCapM3, aquiferM3 + rechargeMonthM3 - wellExtractMonthM3 - aqEmergencyM3 - baseflowLossM3));
    }

    const aqPct = Math.max(0, Math.min(100, (aquiferM3 / aquiferCapM3) * 100));
    const waterTableDepth = 4.0 + (1 - aqPct / 100) * Math.max(4.0, aqThick * 4.5) + wellHyd.maxDrawdown * 0.35;
    const rawWaterAvailM3Day = qUsableM3Day + wellHyd.actualExtractM3d + (embRes.potableReleaseM3 + aqEmergencyM3) / 30;
    const rawWaterCov = Math.min(100, (suppliedRawM3 / Math.max(1, monthDemandM3)) * 100);

    // 3. PTAP + PTAR + BIOSÓLIDOS + CALIDAD DEL RÍO
    const landfillFreePctPre = landfillCapTon > 1 ? Math.max(0, ((landfillCapTon - landfillUsedTon) / landfillCapTon) * 100) : 0;
    const _abNow = (window.STISupabase && window.STISupabase.getActiveBasin) ? window.STISupabase.getActiveBasin() : null;
    const _isMainAburra = !!(_abNow && (String(_abNow.codigo || '').trim() === '2701-01' || (/aburr|medell/i.test(String(_abNow.nombre || '')) && areaKm2 > 600)));
    const _metroReturnM3Day = (_isMainAburra && trasvaseM3s < 1.0) ? (9.5 * 86400) : 0;
    const qOutM3Day = (hpSup
    ? Math.max(100, hpSup.qInstM3Day)
    : ((riverC > 0 ? 1.66 : 0.05) * flowScale() * Math.max(0.3, seasonFactor) * 86400)) + (trasvaseM3s * 86400) + _metroReturnM3Day;
    const wt = IT.evaluateWaterTech(infraCfg, {
      rawWaterAvailM3Day, waterDemandM3Day, forestPct, totalPop,
      landfillFreePct: landfillFreePctPre, qOutM3Day, tempAdd: clim.tempAdd, forestHa, areaRatio: areaRatio(),
      areaKm2, isMainAburra: _isMainAburra
    });
    if (wt && Number.isFinite(wt.netDboKgDay)) window._stiLastNetDboKgDay = Math.round(wt.netDboKgDay);
    if (hpPec && hpPec.totalDboNetKgDay > 0 && qOutM3Day > 100) {
      const pecDboMgL = hpPec.totalDboNetKgDay / (qOutM3Day / 1000);
      if (Number.isFinite(wt.odMgL)) {
        // [v7.0.2] Integrar carga pecuaria en la curva exponencial Streeter-Phelps
        const _odSat = Math.max(6.8, 8.25 - 0.16 * (clim && clim.tempAdd ? clim.tempAdd : 0));
        const _hasDbo = Number.isFinite(wt.dboMgL);
        const _totDbo = _hasDbo ? Math.max(0, wt.dboMgL + pecDboMgL) : pecDboMgL;
        if (_hasDbo) wt.dboMgL = _totDbo;
        wt.odMgL = _hasDbo
          ? Math.max(0.8, Math.min(8.6, _odSat - (_odSat - 0.8) * (1 - Math.exp(-_totDbo / 32.0))))
          : Math.max(0.3, wt.odMgL - Math.min(5.5, pecDboMgL * 0.14));
        wt.riverOdScore = Math.max(0, Math.min(100, ((wt.odMgL - 1.5) / 6.5) * 100));
      } else if (Number.isFinite(wt.od)) {
        wt.od = Math.max(0.3, wt.od - odDropPec);
        wt.riverOdScore = Math.max(0, Math.min(100, (wt.od / 8.0) * 100));
      }
    }

    // 4. RELLENO SANITARIO
    const wasteMonthTon = ((totalPop * 0.65 * 30) / 1000) * (1 - compostPct / 100) + wt.biosolidsToLandfillTon;
    if (applyMonthlyFlux && landfillCapTon > 1) {
      landfillUsedTon = Math.min(landfillCapTon, landfillUsedTon + wasteMonthTon);
    }
    const landfillFreePct = landfillCapTon > 1 ? Math.max(0, ((landfillCapTon - landfillUsedTon) / landfillCapTon) * 100) : 0;

    // 5. SEGURIDAD ALIMENTARIA
    const droughtFactor = Math.min(1.12, Math.max(0.40, clim.rainMult));
    const agriMult = (1 + agriTechPct / 100) * embRes.irrigBoost * (1 + wt.biosolidsAgriBoost);
    const maizeClimMult = Math.max(0.35, droughtFactor * (1 - Math.max(0, clim.tempAdd - 1.2) * 0.07));
    const beanClimMult  = Math.max(0.25, Math.pow(droughtFactor, 1.35) * (1 - Math.max(0, clim.tempAdd - 0.6) * 0.14));
    const foodNeedKgYr = Math.max(1, totalPop * 0.3 * 365);

    const maizeCov = Math.min(100, ((maizeHa * 6000 * agriMult * maizeClimMult) / foodNeedKgYr) * 100);
    const beanCov  = Math.min(100, ((beanHa  * 1000 * agriMult * beanClimMult)  / foodNeedKgYr) * 100);
    const localFoodMix = maizeCov * 0.45 + beanCov * 0.55;
    const wLocal = mob.arch.localFoodWeight;
    const externalSupplyScore = Math.min(100, 62 + mob.mobInfraScore * 0.38);
    const foodSecurityScore = localFoodMix * wLocal + externalSupplyScore * (1 - wLocal);

    // 6. CARBÓN + HIDROENERGÍA EMBALSE -> LEÑA Y DEFORESTACIÓN NETA
    const archEnergyKey = String((infraCfg && infraCfg.archetype) || '').toLowerCase();
    const sinEnergyRealBasin = Boolean(realBioMeta) || archEnergyKey.includes('urbano') || archEnergyKey.includes('metro') || totalPop >= 250000;
    const effEnergySave = Math.min(0.95, (energySavePct / 100) + embRes.hydroEnergyShare * (1 - energySavePct / 100));
    const coalNeedMonthTon = sinEnergyRealBasin ? 0 : (((totalPop * 1.0 * 30) / 1000) * (1 - effEnergySave));

    if (applyMonthlyFlux && !sinEnergyRealBasin) {
      const coalUsed = Math.min(coalRemTon, coalNeedMonthTon);
      coalRemTon = Math.max(0, coalRemTon - coalUsed);
      const coalGapTon = Math.max(0, coalNeedMonthTon - coalUsed);

      if (coalGapTon > 0.01) {
        const effFsub = woodSubFactor * (effStoves ? 0.55 : 1.0);
        const woodDemandMonthTon = coalGapTon * effFsub;
        const regenMonthTon = (forestHa * woodIma) / 12;
        const netWoodDeficit = Math.max(0, woodDemandMonthTon - regenMonthTon);
        const deforestMonthHa = netWoodDeficit / Math.max(20, woodBioPerHa);
        deforestAccumHa += deforestMonthHa;
        totalWoodDeforestHa += deforestMonthHa;

        const cellsToCut = Math.floor(deforestAccumHa / hpc);
        if (cellsToCut > 0 && forestC > 0) {
          deforestAccumHa -= cellsToCut * hpc;
          cutForestCells(Math.min(cellsToCut, forestC));
        }
      }
    }
    const coalPct = sinEnergyRealBasin ? 100 : (coalCapTon > 1 ? Math.max(0, (coalRemTon / coalCapTon) * 100) : 0);
    // 7. EQUIPAMIENTOS Y GOBERNANZA
    const popRoomScale = initPop >= 100000 ? Math.round((initPop * 0.115) / 16) : 0;
    const capPerRoom = Math.max(40, Math.round(40 * Math.pow(areaRatio(), 0.9) * (initPop >= 100000 ? 12 : 1)), popRoomScale);
    const schoolCap = Math.max(40, schoolRooms * capPerRoom);
    const schoolScore = Math.min(100, (schoolCap / Math.max(1, children08)) * 100);
    const refTimeMin = 95 * Math.sqrt(areaRatio());
    const accessScore = Math.max(15, Math.min(100, 100 - Math.max(0, tr.minFoot - refTimeMin * 0.65) * (55 / refTimeMin)));
    const socialScore = Math.min(100, Math.max(15,
      ((220 - waterCons) / 150) * 30 + (compostPct / 60) * 22 + (energySavePct / 90) * 18 +
      (agriTechPct / 80) * 15 + (effStoves ? 15 : 0)
    ));

    const targetPtarCov = infraCfg.archetype === 'urbano' ? 95 : (infraCfg.archetype === 'mixto' ? 65 : 30);
    const ptarInfraAdequacy = Math.min(100, (infraCfg.ptarCovPct / targetPtarCov) * 100);

    // 8. BARRIL DE LIEBIG DE 4 FAMILIAS
    const archKey = String((infraCfg && infraCfg.archetype) || '').toLowerCase();
    const isMetroOrUrban = archKey.includes('urbano') || archKey.includes('metro') || totalPop >= 400000;
    const foodStaveVal = isMetroOrUrban
      ? Math.max(foodSecurityScore, Math.min(95, foodSecurityScore * 0.20 + mob.mobInfraScore * 0.55 + socialScore * 0.25))
      : foodSecurityScore;
    const foodStaveThresh = isMetroOrUrban ? 45 : 85;

    const staves = [
      { id: 'agua',     label: 'Agua Cruda',   family: 'Natural',         val: rawWaterCov,         thresh: 90 },
      { id: 'acuifero', label: 'Acuífero',     family: 'Natural',         val: aqPct,               thresh: 35 },
      { id: 'bosque',   label: 'Bosque',       family: 'Natural',         val: forestPct,           thresh: 45 },
      { id: 'alimento', label: 'Alimentos',    family: 'Natural',         val: foodStaveVal,        thresh: foodStaveThresh },
      { id: 'calidad',  label: 'Río (OD)',     family: 'Natural',         val: wt.riverOdScore,     thresh: 45 },
      { id: 'aire',     label: 'Aire PM2.5',   family: 'Natural',         val: mob.airQualityScore, thresh: 50 },
      { id: 'carbon',   label: 'Carbón',       family: 'Natural',         val: coalPct,             thresh: 5  },
      { id: 'ptap_inf', label: 'PTAP Cap.',    family: 'Infraestructura', val: wt.ptapInfraScore,   thresh: 85 },
      { id: 'ptar_inf', label: 'PTAR Cob.',    family: 'Infraestructura', val: ptarInfraAdequacy,   thresh: 70 },
      { id: 'mov_inf',  label: 'Mov. Infra',   family: 'Infraestructura', val: mob.mobInfraScore,   thresh: 60 },
      { id: 'relleno',  label: 'Relleno San.', family: 'Infraestructura', val: landfillFreePct,     thresh: 5  },
      { id: 'escuela',  label: 'Escuela',      family: 'Infraestructura', val: schoolScore,         thresh: 75 },
      { id: 'ptap_tec', label: 'PTAP Efic.',   family: 'Tecnología',      val: wt.ptapTechScore,    thresh: 60 },
      { id: 'ptar_tec', label: 'PTAR DBO',     family: 'Tecnología',      val: wt.ptarTechScore,    thresh: 55 },
      { id: 'mov_tec',  label: 'Mov. Tec.',    family: 'Tecnología',      val: mob.mobTechScore,    thresh: 45 },
      { id: 'social',   label: 'Gobernanza',   family: 'Social',          val: socialScore,         thresh: 0  }
    ];

    const supportStaves = staves.filter(s => s.id !== 'social');
    let limiting = supportStaves[0];
    for (const st of supportStaves) if (st.val < limiting.val) limiting = st;

    const rawIsti = wt.potableCoveragePct * 0.18 + aqPct * 0.07 + forestPct * 0.08 + foodSecurityScore * 0.13 +
                    wt.riverOdScore * 0.12 + mob.airQualityScore * 0.08 + coalPct * 0.05 + landfillFreePct * 0.08 +
                    schoolScore * 0.06 + mob.mobInfraScore * 0.05 + wt.ptapTechScore * 0.05 + socialScore * 0.05;
    const isti = Math.max(0, Math.min(100, rawIsti * 0.65 + limiting.val * 0.35));
    const _dSum = (window.STIDemografia && window.STIDemografia.getSummary) ? window.STIDemografia.getSummary() : null;
    const densMetrics = IT.computeDensUrbamMetrics(infraCfg.archetype, totalPop, areaKm2, limiting.val, { urbanHa: urbanC * hpc, urbanFrac: _dSum ? _dSum.urbanFrac : null, simYear: simYrNow, dhvOverride: _dSum ? _dSum.dhvOverride : null, dhvSource: _dSum ? _dSum.dhvSource : null });
    window._stiLastDensMeta = Object.assign({ totalPop, areaKm2 }, densMetrics);

    return {
      clim, totalPop, families, children08, maizeHa, beanHa, forestHa, forestPct, rechargeHa,
      waterDemandM3Day, rawWaterAvailM3Day, potableCoveragePct: wt.potableCoveragePct, rawWaterCov,
      aqPct, waterTableDepth, wellHyd, embRes, wt, mob, densMetrics,
      maizeCov, beanCov, foodSecurityScore, foodStaveVal, coalPct, landfillFreePct, odMgL: wt.odMgL,
      schoolScore, accessScore, socialScore, staves, limiting, isti, tr
    };
  }

  function cutForestCells(count) {
    const ab = (typeof Supa !== 'undefined' && Supa && Supa.getActiveBasin) ? Supa.getActiveBasin() : null;
    const legalMask = (ab && window.STIAreasProtegidas && window.STIAreasProtegidas.buildLegalMask)
      ? window.STIAreasProtegidas.buildLegalMask(SCOLS, SROWS, ab) : null;
    const predioMask = (ab && window.STIDemografia && window.STIDemografia.buildProtectedMask)
      ? window.STIDemografia.buildProtectedMask(SCOLS, SROWS, ab) : null;
    const volRangeEl = document.getElementById('stiVolResRange');
    const volResProb = volRangeEl ? Math.max(0, Math.min(1, Number(volRangeEl.value || 50) / 100)) : 0.85;

    let left = count;
    for (let tries = 0; tries < count * 60 + 200 && left > 0; tries++) {
      const r = Math.floor(Math.random() * SROWS);
      const c = Math.floor(Math.random() * SCOLS);
      if (stiGrid[r][c] !== 4) continue;
      const idx = r * SCOLS + c;
      const _legChkCut = document.getElementById('stiLegalShieldToggle');
      if ((!_legChkCut || _legChkCut.checked) && legalMask && legalMask[idx]) continue; // Escudo legal inviolable (100%)
      if (predioMask && predioMask[idx] && Math.random() < volResProb) continue; // Escudo PSA / conservación
      stiGrid[r][c] = 0;
      left--;
    }
  }

  function plantForestCells(count) {
    let planted = 0;
    const hasBioNeighbor = (r, c) => {
      for (let dr = -1; dr <= 1; dr++) {
        for (let dc = -1; dc <= 1; dc++) {
          if (!dr && !dc) continue;
          const nr = r + dr, nc = c + dc;
          if (nr >= 0 && nr < SROWS && nc >= 0 && nc < SCOLS) {
            const v = stiGrid[nr][nc];
            if (v === 4 || v === 6 || v === 1 || v === 2) return true;
          }
        }
      }
      return false;
    };
    for (let tries = 0; tries < count * 80 + 300 && planted < count; tries++) {
      const r = Math.floor(Math.random() * SROWS);
      const c = Math.floor(Math.random() * SCOLS);
      if (stiGrid[r][c] !== 0) continue;
      if (!hasBioNeighbor(r, c)) continue; // Restauración riparia y conectividad dentro de la cuenca
      stiGrid[r][c] = 4;
      planted++;
    }
    return planted;
  }

  // ================= PASO MENSUAL =================
  function stepSim() {
    monthIndex++;
    if (shockMonthsLeft > 0) {
      shockMonthsLeft--;
      if (shockMonthsLeft === 0) shockType = null;
    }

    if (window.STIMatrizPoter && window.STIMatrizPoter.onMonthStep) {
      let activeCells = 0;
      for (let rr = 0; rr < SROWS; rr++) {
        for (let cc = 0; cc < SCOLS; cc++) {
          if (stiGrid[rr][cc] >= 0) activeCells++;
        }
      }
      const approxHpc = (areaKm2 * 100) / Math.max(1, activeCells);
      window.STIMatrizPoter.onMonthStep({
        monthIndex,
        year: Math.floor(monthIndex / 12),
        month: (monthIndex % 12) + 1,
        monthName: MONTHS[monthIndex % 12],
        addLog,
        triggerShock: (type, dur) => { shockType = type; shockMonthsLeft = Math.max(1, Number(dur) || 12); },
        plantForestHa: (ha) => {
          const n = Math.max(1, Math.round(ha / Math.max(0.2, approxHpc)));
          return plantForestCells(n) * approxHpc;
        },
        getTrasvaseM3s: () => trasvaseM3s,
        setTrasvaseM3s: (v) => {
          trasvaseM3s = Math.max(0, Number(v) || 0);
          window.__stiTrasvaseM3s = trasvaseM3s;
        },
        expandLandfillPct: (pct) => {
          if (baseLandfillCapTon <= 0) baseLandfillCapTon = landfillCapTon;
          const addTon = baseLandfillCapTon * (Math.max(1, Number(pct) || 100) / 100);
          landfillCapTon += addTon;
        }
      });
    }

    const clim = getClimateState(monthIndex);
    const snap = evaluateSystem(clim, true);
    App.generation = Math.floor(monthIndex / 12);

    for (const st of snap.staves) {
      if (st.thresh > 0 && st.val < st.thresh && !breachByStave[st.id]) {
        const yr = App.generation, mo = MONTHS[monthIndex % 12];
        breachByStave[st.id] = { year: yr, month: mo };
        const lvl = st.family === 'Natural' ? 'crit' : 'warn';
        addLog(`Límite en ${st.label} (${st.val.toFixed(0)}%) — Cap. ${st.family}.`, lvl);
        if (!firstLimit) firstLimit = { id: st.id, name: st.label, family: st.family, year: yr, month: mo };
      }
    }

    if (snap.coalPct < 1 && !loggedFlags.woodStart && energySavePct < 90) {
      loggedFlags.woodStart = true;
      addLog('Carbón agotado: iniciada sustitución por leña sobre el bosque.', 'warn');
    }

    if (monthIndex % 12 === 0) {
      let mortMult = 1.0, birthMult = 1.0, migrationRate = 0.0;
      if (feedbackEnabled) {
        const effFood = Number.isFinite(snap.foodStaveVal) ? snap.foodStaveVal : snap.foodSecurityScore;
        const minVital = Math.min(snap.potableCoveragePct, effFood);
        if (minVital < 90) {
          const gap = (90 - minVital) / 90;
          const isMetro = snap.totalPop >= 400000;
          mortMult += gap * (isMetro ? 0.35 : 0.90);
          birthMult = Math.max(isMetro ? 0.65 : 0.45, 1 - gap * (isMetro ? 0.30 : 0.55));
          migrationRate += gap * (isMetro ? 0.018 : 0.07);
        }
        if (snap.odMgL < 4.5) mortMult += 0.12;
        if (snap.mob.pm25UgM3 > 35) mortMult += 0.10;
        if (snap.landfillFreePct < 5) mortMult += 0.10;
      }
      stepDemographyYear({ mortMult, birthMult, migrationRate });
      if (window.STIDemografia && window.STIDemografia.expandUrbanYear) {
        window.STIDemografia.expandUrbanYear({
          grid: stiGrid, elevGrid: realElevGrid, cols: SCOLS, rows: SROWS,
          haPerCell: haPerCell(), totalPop: getAgeGroups().totalPop,
          activeBasin: Supa ? Supa.getActiveBasin() : null,
          simYear: Math.floor(monthIndex / 12), addLog
        });
      }

      if (snap.mob.arch.localFoodWeight > 0.4) {
        const expandCrop = (code, cov) => {
          if (cov >= 95) return;
          let need = Math.min(12, Math.ceil((95 - cov) * 0.22));
          for (let t = 0; t < 180 && need > 0; t++) {
            const r = 2 + Math.floor(Math.random() * (SROWS - 4));
            const c = 10 + Math.floor(Math.random() * (SCOLS - 14));
            if (stiGrid[r][c] === 1 || (cov < 72 && stiGrid[r][c] === 0)) { stiGrid[r][c] = code; need--; }
          }
        };
        expandCrop(3, snap.beanCov);
        expandCrop(2, snap.maizeCov);
      }

      if (clim.rainMult > 1.22 && Math.random() < 0.35) {
        const r = 4 + Math.floor(Math.random() * Math.floor(SROWS * 0.6));
        const c = 3 + Math.floor(Math.random() * Math.floor(SCOLS * 0.25));
        if (stiGrid[r][c] === 0 || stiGrid[r][c] === 1) stiGrid[r][c] = 14;
      }
    }

    lastSnapshot = evaluateSystem(clim, false);
    recordHistory(lastSnapshot);
  }

  function recordHistory(s) {
    stiHistory.push({
      m: monthIndex, yr: +(monthIndex / 12).toFixed(2),
      pop: s.totalPop, waterSup: s.rawWaterAvailM3Day, waterDem: s.waterDemandM3Day,
      waterCov: s.potableCoveragePct, aqPct: s.aqPct, embPct: s.embRes.embalsePct,
      maize: s.maizeCov, bean: s.beanCov, isti: s.isti, od: s.odMgL,
      coal: s.coalPct, forest: s.forestPct, landfill: s.landfillFreePct,
      pm25: s.mob.pm25UgM3, dhs: s.densMetrics.dhsHabHa,
      limitName: s.limiting.label, limitVal: s.limiting.val
    });
    if (stiHistory.length > 1200) stiHistory.shift();
  }

  // ================= RESET Y ESCENARIOS =================
  function recalcInitialStocksFromMap() {
    const hpc = haPerCell();
    let fCells = 0, coalCells = 0, landCells = 0, aqCells = 0;
    const _hfMaskInit = (window._stiHighForestMask && window._stiHighForestMask.length === SROWS * SCOLS) ? window._stiHighForestMask : null;
    for (let r = 0; r < SROWS; r++)
      for (let c = 0; c < SCOLS; c++) {
        if (stiGrid[r][c] === 4 || (stiGrid[r][c] === 5 && _hfMaskInit && _hfMaskInit[r * SCOLS + c] === 1)) fCells++;
        else if (stiGrid[r][c] === 12) coalCells++;
        else if (stiGrid[r][c] === 13) landCells++;
        if (aqMask[r][c] === 1) aqCells++;
      }

    initForestHa = Math.max(10, fCells * hpc);
    coalCapTon = coalCells > 0 ? (coalCells * hpc * 13000 * (coalRecovPct / 100)) : 0;
    coalRemTon = coalCapTon;

    const arch = IT.ARCHETYPES[infraCfg.archetype] || IT.ARCHETYPES.rural;
    landfillCapTon = landCells > 0 ? Math.max(24000 * areaRatio(), landCells * hpc * 2000 * (arch.landfillDensity / 0.8)) * (initPop >= 100000 ? 14 : 1) : 0;
    landfillUsedTon = 0;

    if (aqCells > 0 && currentTemplateKey !== 'cortiocho') {
      aqAreaKm2 = Math.max(0.5, Math.min(150, +(aqCells * hpc / 100).toFixed(1)));
    }
    aquiferCapM3 = computeAquiferCapacityM3();
    aquiferM3 = aquiferCapM3;

    embalseCapM3 = 450000 * flowScale();
    const activeBasinEmb = (typeof Supa !== 'undefined' && Supa && Supa.getActiveBasin) ? Supa.getActiveBasin() : null;
    const realEmb = (activeBasinEmb && window.STIEmbalses && window.STIEmbalses.getBasinCoupling)
      ? window.STIEmbalses.getBasinCoupling(activeBasinEmb, stiGrid, SCOLS, SROWS) : null;
    if (realEmb && realEmb.volUtilM3 > 0) {
      embalse.active = true;
      embalse.r = realEmb.primaryR;
      embalse.c = realEmb.primaryC;
      embalseCapM3 = realEmb.volUtilM3;
      embalseM3 = embalseCapM3 * 0.72;
      addLog(`[Embalses v6.4] Acoplados (${realEmb.count}): ${realEmb.names.join(', ')} (${realEmb.volUtilMm3.toFixed(1)} Mm³ útiles).`, 'info');
    } else {
      embalseM3 = embalse.active ? embalseCapM3 * 0.72 : 0;
    }
    embalseSediment = 0;
    deforestAccumHa = 0;
    totalWoodDeforestHa = 0;
  }

  function resetSim(opts = {}) {
    monthIndex = 0;
    App.generation = 0;
    shockType = null; shockMonthsLeft = 0;
    stiHistory = []; eventLog = []; loggedFlags = {};
    firstLimit = null; breachByStave = {};
    trasvaseM3s = 0;
    baseLandfillCapTon = 0;
    window.__stiTrasvaseM3s = 0;
    if (window.STIMatrizPoter && window.STIMatrizPoter.onReset) window.STIMatrizPoter.onReset();

    const dims = getTargetDims();
    const dimsChanged = (dims.cols !== SCOLS || dims.rows !== SROWS);
    SCOLS = dims.cols; SROWS = dims.rows;

    if (!opts.keepMap || dimsChanged || stiGrid.length !== SROWS) {
      let tpl;
      if (customBasinPayload && Supa && opts.useBasin !== false) {
        clearRealBioData();
        tpl = Supa.buildFromBasin(customBasinPayload, SCOLS, SROWS, {
          emptyInside: customBasinEmpty,
          embalse: embalse.active
        });
        activeCellCount = tpl.activeCellCount || 0;
      } else if (customGeoJSON && opts.useGeo !== false) {
        if (Supa) Supa.clearActiveBasin();
        clearRealBioData();
        tpl = Geo.rasterizeGeoJSON(customGeoJSON, SCOLS, SROWS);
        activeCellCount = tpl.activeCellCount || 0;
        const _gm = tpl.meta || {};
        if (_gm.isWGS84) {
          const _prev = window._stiCustomGeoContext || {};
          const _vp = _gm.viewport || {
            vxMin: _gm.bounds[0], vyMin: _gm.bounds[1],
            vxMax: _gm.bounds[2], vyMax: _gm.bounds[3],
            spanX: Math.max(1e-6, _gm.bounds[2] - _gm.bounds[0]),
            spanY: Math.max(1e-6, _gm.bounds[3] - _gm.bounds[1])
          };
          window._stiCustomGeoContext = {
            ..._prev,
            nombre: _prev.nombre || _gm.name || 'GeoJSON local',
            codigo: 'GEOJSON',
            nivel: 'LOCAL',
            bounds: [_vp.vxMin, _vp.vyMin, _vp.vxMax, _vp.vyMax],
            rawBounds: _gm.rawBounds || _gm.bounds,
            viewport: _vp,
            polys: tpl.contourPolys || [],
            insideMask: tpl.insideMask || null,
            area_km2: _gm.areaKm2 > 0 ? _gm.areaKm2 : areaKm2,
            cols: SCOLS,
            rows: SROWS
          };
        } else {
          window._stiCustomGeoContext = null;
        }
      } else {
        window._stiCustomGeoContext = null;
        window._stiCustomGeoReqSeq = (window._stiCustomGeoReqSeq || 0) + 1;
        if (Supa) Supa.clearActiveBasin();
        clearRealBioData();
        activeCellCount = 0;
        tpl = Geo.generateTemplate(currentTemplateKey, SCOLS, SROWS, {
          deforest: !!opts.deforest,
          embalse: embalse.active,
          bocatomaC: opts.bocatomaC || 20,
          bridgeC: opts.bridgeC || 42,
          seed: opts.seed
        });
      }
      stiGrid = tpl.grid; aqMask = tpl.aqMask;
      riverRows = tpl.riverRows; profileElev = tpl.profileElev;
      bocatoma = tpl.bocatoma; bridge = tpl.bridge; embalse = tpl.embalse;
      school = tpl.school; wells = tpl.wells || [];
    }

    initDemography();
    recalcInitialStocksFromMap();

    const clim = getClimateState(0);
    lastSnapshot = evaluateSystem(clim, false);
    recordHistory(lastSnapshot);

    const srcName = customBasinPayload
      ? `${customBasinPayload.nivel.toUpperCase()} ${customBasinPayload.codigo} (${customBasinPayload.nombre})`
      : (customGeoJSON ? 'GeoJSON' : currentTemplateKey);
    const bioTag = realBioMeta ? ` · Cob2026+DEM+PPAM (${realBioMeta.meanRainMm}mm/a)` : '';
    addLog(`Listo: ${srcName}${bioTag} [${infraCfg.archetype}] (${SCOLS}×${SROWS}, ${areaKm2} km², ${fmtNum(initPop)} hab).`, 'info');
    syncControlsFromState();
    App.render();
  }

  function applyScenario(key) {
    const sc = SCENARIOS[key];
    if (!sc) return;
    currentScenarioKey = key;
    currentTemplateKey = sc.template;
    customGeoJSON = null;
    customBasinPayload = null;
    customBasinEmpty = false;
    activeCellCount = 0;
    clearRealBioData();
    if (Supa) Supa.clearActiveBasin();

    initPop = sc.pop; areaKm2 = sc.area; pMax = sc.pmax;
    growthModel = sc.model; feedbackEnabled = sc.feedback;
    birthRate = sc.birth; deathRate = sc.death;
    clearOfficialPyramid(); ageWeights = AGE_PROFILES[sc.profile].slice();
    ensoMode = sc.enso; ccTemp = sc.ccT; ccRain = sc.ccR;
    waterCons = sc.waterCons; schoolRooms = sc.schoolRooms || 5;
    aqPumpAllow = sc.aqPump;
    compostPct = sc.compost; energySavePct = sc.energy; agriTechPct = sc.agri;
    effStoves = sc.effStoves; woodSubFactor = sc.woodSub;
    woodBioPerHa = sc.woodBio; woodIma = sc.woodIma; coalRecovPct = sc.coalRecov;
    aqPorosity = sc.aqPor; aqPerm = sc.aqPerm; aqThick = sc.aqThick;
    aqAreaKm2 = sc.aqArea; aqInfiltPct = sc.aqInfilt;
    embalse.active = sc.embalse;

    infraCfg = IT.getDefaultState(sc.archetype || 'rural');
    const tplSel = document.getElementById('stiTemplateSelect');
    if (tplSel) tplSel.value = currentTemplateKey;
    resetSim({ deforest: !!sc.deforest, bocatomaC: sc.bocatomaC, bridgeC: sc.bridgeC });
  }
  // === FIN PARTE 1 DE 2 v5.2 (pegar Parte 2 de 2 inmediatamente debajo) ===

// ================= RAMPAS DE COLOR BIOFÍSICAS (DEM Y PPAM) =================
  function interpRamp(t, stops) {
    const x = Math.max(0, Math.min(1, t)) * (stops.length - 1);
    const i = Math.min(stops.length - 2, Math.floor(x));
    const f = x - i;
    const a = stops[i], b = stops[i + 1];
    const r = Math.round(a[0] + (b[0] - a[0]) * f);
    const g = Math.round(a[1] + (b[1] - a[1]) * f);
    const bl = Math.round(a[2] + (b[2] - a[2]) * f);
    return `rgb(${r},${g},${bl})`;
  }

  const DEM_STOPS = [
    [22, 101, 52],   // Valle bajo
    [132, 204, 22],  // Premontano bajo
    [234, 179, 8],   // Ladera media
    [194, 65, 12],   // Alta montaña
    [226, 232, 240]  // Cumbres / Páramo
  ];

  const PPAM_STOPS = [
    [217, 119, 6],   // Seco
    [250, 204, 21],  // Subhúmedo
    [34, 211, 238],  // Húmedo
    [37, 99, 235],   // Muy húmedo
    [124, 58, 237]   // Pluvial
  ];

  // ================= SINCRONIZACIÓN DE CONTROLES v5.2 =================
  function syncControlsFromState() {
    const setVal = (id, val) => { const el = document.getElementById(id); if (el) el.value = val; };
    const setTxt = (id, txt) => { const el = document.getElementById(id); if (el) el.textContent = txt; };
    const setChk = (id, chk) => { const el = document.getElementById(id); if (el) el.checked = !!chk; };

    setVal('stiScenarioSelect', currentScenarioKey);
    setVal('stiInitPop', initPop);
    setVal('stiPmaxInput', pMax);
    setVal('stiGrowthModel', growthModel);
    setChk('stiFeedbackToggle', feedbackEnabled);

    setVal('stiBirthSlider', birthRate); setTxt('stiBirthVal', `${birthRate}‰`);
    setVal('stiDeathSlider', deathRate); setTxt('stiDeathVal', `${deathRate}‰`);
    setVal('stiEnsoMode', ensoMode);
    setVal('stiCCTemp', ccTemp); setTxt('stiCCTempVal', `+${ccTemp.toFixed(1)} °C`);
    setVal('stiCCRain', ccRain); setTxt('stiCCRainVal', `${ccRain > 0 ? '+' : ''}${ccRain}%`);

    // Acuífero y Pozos
    setVal('stiAqPorosity', aqPorosity); setTxt('stiAqPorVal', `${aqPorosity.toFixed(1)}%`);
    setVal('stiAqPerm', aqPerm);         setTxt('stiAqPermVal', `${aqPerm.toFixed(1)} m/d`);
    setVal('stiAqThick', aqThick);       setTxt('stiAqThickVal', `${aqThick.toFixed(1)} m`);
    setVal('stiAqArea', aqAreaKm2);      setTxt('stiAqAreaVal', `${aqAreaKm2.toFixed(1)} km²`);
    setVal('stiAqInfilt', aqInfiltPct);  setTxt('stiAqInfiltVal', `${aqInfiltPct}%`);
    setVal('stiAqPump', aqPumpAllow);    setTxt('stiAqPumpVal', `${aqPumpAllow}%`);
    setVal('stiWellQ', wellQDefault);    setTxt('stiWellQVal', `${wellQDefault} m³/d`);

    // Sub-pestaña 5: Infraestructura vs Tecnología
    setVal('stiArchetypeSelect', infraCfg.archetype);
    setVal('stiEmbalseUse', infraCfg.embalseUse);
    setVal('stiPtapCap', infraCfg.ptapCapPct); setTxt('stiPtapCapVal', `${infraCfg.ptapCapPct}%`);
    setVal('stiPtapEff', infraCfg.ptapEffPct); setTxt('stiPtapEffVal', `${infraCfg.ptapEffPct}%`);
    setVal('stiPtarCov', infraCfg.ptarCovPct); setTxt('stiPtarCovVal', `${infraCfg.ptarCovPct}%`);
    setVal('stiPtarEff', infraCfg.ptarEffPct); setTxt('stiPtarEffVal', `${infraCfg.ptarEffPct}%`);
    setVal('stiBiosolidsMode', infraCfg.biosolidsMode);

    setChk('stiHasCiclo', infraCfg.hasCiclorrutas);
    setChk('stiHasAuto', infraCfg.hasAutopistas);
    setChk('stiHasRail', infraCfg.hasFerrocarril);
    setChk('stiHasMetro', infraCfg.hasMetro);
    setChk('stiHasAero', infraCfg.hasAeropuerto);
    setChk('stiShowVector', showVectorLayer);
    setVal('stiMobTechEff', infraCfg.mobTechEffPct); setTxt('stiMobTechEffVal', `${infraCfg.mobTechEffPct}%`);

    // Asamblea y Bioenergía
    setVal('stiWaterCons', waterCons);   setTxt('stiWaterConsVal', `${waterCons} L`);
    const capPerRoom = Math.max(40, Math.round(40 * Math.pow(areaRatio(), 0.9) * (initPop >= 100000 ? 12 : 1)));
    setVal('stiSchoolRooms', schoolRooms);
    setTxt('stiSchoolRoomsVal', `${schoolRooms} sal. (${fmtNum(schoolRooms * capPerRoom)} cup.)`);
    setVal('stiCompost', compostPct);    setTxt('stiCompostVal', `${compostPct}%`);
    setVal('stiAgri', agriTechPct);      setTxt('stiAgriVal', `+${agriTechPct}%`);
    setVal('stiEnergy', energySavePct);  setTxt('stiEnergyVal', `${energySavePct}%`);

    setChk('stiEffStoves', effStoves);
    setVal('stiWoodSub', woodSubFactor); setTxt('stiWoodSubVal', woodSubFactor.toFixed(1));
    setVal('stiWoodBio', woodBioPerHa);  setTxt('stiWoodBioVal', `${woodBioPerHa} t/ha`);
    setVal('stiWoodIma', woodIma);       setTxt('stiWoodImaVal', `${woodIma.toFixed(1)} t/ha·a`);
    setVal('stiCoalRecov', coalRecovPct);setTxt('stiCoalRecovVal', `${coalRecovPct}%`);

    setTxt('stiAreaVal', `${areaKm2.toLocaleString('es-CO')} km²`);
    setTxt('stiScaleTag', `${areaKm2.toLocaleString('es-CO')} km² · ${SCOLS}×${SROWS} (${fmtCellArea()})`);
    document.querySelectorAll('#popScaleRow .scale-pill').forEach(b => b.classList.toggle('active', Number(b.dataset.pop) === initPop));
    document.querySelectorAll('#areaScaleRow .scale-pill').forEach(b => b.classList.toggle('active', Number(b.dataset.area) === areaKm2));
    syncAgeSlidersUI();
    updateLegend();
  }

  function updateWellStatsUI() {
    const box = document.getElementById('stiWellStatsBox');
    if (!box) return;
    if (!wells.length) {
      box.innerHTML = 'Sin pozos activos. Activa <strong>+ Ubicar Pozo</strong> y haz clic sobre el acuífero para evaluar abatimiento e interferencia.';
      return;
    }
    const h = lastWellHydraulics || { totalReqM3d: 0, actualExtractM3d: 0, maxDrawdown: 0, dryWells: 0, interferencePct: 0 };
    const T = (aqPerm * Math.max(0.1, aqThick * ((lastSnapshot ? lastSnapshot.aqPct : 100) / 100))).toFixed(2);
    box.innerHTML = `
      <strong>Pozos activos: ${wells.length}</strong> · Transmisividad T = <strong>${T} m²/d</strong><br/>
      Extracción: <strong>${Math.round(h.actualExtractM3d)}</strong> / ${Math.round(h.totalReqM3d)} m³/d<br/>
      Abatimiento máx: <strong>${h.maxDrawdown.toFixed(2)} m</strong> · Interferencia: <strong>${h.interferencePct.toFixed(0)}%</strong>
      ${h.dryWells > 0 ? `<br/><span style="color:#fca5a5;">Alerta: ${h.dryWells} pozo(s) con estrés o fuera del acuífero.</span>` : ''}
    `;
  }

  function updateInfraSummaryUI() {
    const box = document.getElementById('stiInfraSummary');
    if (!box || !lastSnapshot) return;
    const s = lastSnapshot;
    const dm = s.densMetrics;
    const m = s.mob;
    const w = s.wt;
    box.innerHTML = `
      <strong>Morfología Urbana:</strong> DHS <strong>${dm.dhsHabHa.toFixed(1)} hab/ha</strong> (bruta ${dm.curDens.toFixed(1)} · s/APH ${dm.densNetaAph.toFixed(1)}) · Altura req.: <strong>${dm.pisos.toFixed(1)} pisos</strong> (sost. ${dm.pisosSost.toFixed(1)}) · <strong>${fmtNum(Math.round(dm.viviendas))} viv.</strong> (${dm.dhvNow.toFixed(1)} hab/viv)<br/>
      <strong>Movilidad y Aire:</strong> Huella vial <strong>${m.mobSpaceM2Hab.toFixed(1)} m²/hab</strong> · PM2.5: <strong>${m.pm25UgM3.toFixed(1)} µg/m³</strong><br/>
      <strong>PTAP/PTAR:</strong> Pérdidas red ${(w.networkLossFrac * 100).toFixed(0)}% · Lodos PTAR ${w.biosolidsTonMonth.toFixed(1)} t/mes (${infraCfg.biosolidsMode}) · Esfuerzo gris: <strong>${m.grayEffort}%</strong>
    `;
  }

  // ================= RENDERIZADO DEL MAPA + VISTAS DEM / PPAM / HOLDRIDGE =================
  function ensureRealBasinAquiferMask(grid, mask, elevGrid, rRows, cols, rows) {
    if (!grid || !mask || !rows || !cols) return;
    let active = 0, aqCnt = 0;
    let zMin = Infinity, zMax = -Infinity;
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        if (grid[r] && grid[r][c] !== -2) {
          active++;
          if (mask[r] && mask[r][c] === 1) aqCnt++;
          if (elevGrid && elevGrid[r] && Number.isFinite(elevGrid[r][c])) {
            if (elevGrid[r][c] < zMin) zMin = elevGrid[r][c];
            if (elevGrid[r][c] > zMax) zMax = elevGrid[r][c];
          }
        }
      }
    }
    if (active === 0 || aqCnt >= active * 0.25) return;
    const hasZ = Number.isFinite(zMin) && Number.isFinite(zMax) && (zMax - zMin) > 20;
    const zCut = hasZ ? (zMin + (zMax - zMin) * 0.72) : Infinity;
    for (let r = 0; r < rows; r++) {
      if (!mask[r]) mask[r] = new Array(cols).fill(0);
      for (let c = 0; c < cols; c++) {
        if (!grid[r] || grid[r][c] === -2) { mask[r][c] = 0; continue; }
        const distR = Math.abs(r - ((rRows && rRows[c] != null) ? rRows[c] : Math.floor(rows / 2)));
        const z = (elevGrid && elevGrid[r] && Number.isFinite(elevGrid[r][c])) ? elevGrid[r][c] : zMin;
        if (grid[r][c] === 6 || distR <= 10 || !hasZ || z <= zCut) {
          mask[r][c] = 1;
        }
      }
    }
  }

  // [v7.3.7] Tooltip hover contextual sobre el mapa principal (#simCanvas)
  let mapTipEl = null, mapTipTimer = null, mapVecCache = { px: -999, py: -999, t: 0, ab: null, v: '', html: '' };
  const MAP_VIEW_LABELS = {
    base: 'Mapa Base', gee: 'Coberturas (GEE)', aquifer: 'Acuífero + Pozos',
    dem: 'Relieve (DEM)', rain: 'Lluvia (PPAM)', ppam: 'Lluvia (PPAM)',
    holdridge: 'Zonas Holdridge', isochrone: 'Isocronas Puente', isochrones: 'Isocronas Puente', isocronas: 'Isocronas Puente',
    escuelas: 'Escuelas Rurales', vias: 'Red Vial',
    conservacion: 'Conservación + Hídrica', urbano: 'Áreas Urbanas', zonas_verdes: 'Zonas Verdes AMVA'
  };
  function getMapTip() {
    if (!mapTipEl) {
      mapTipEl = document.createElement('div');
      mapTipEl.id = 'stiMapHoverTip';
      mapTipEl.style.cssText = 'position:fixed;z-index:100002;pointer-events:none;display:none;max-width:335px;background:rgba(11,20,38,0.96);color:#e2e8f0;border:1px solid #38bdf8;border-radius:8px;padding:7px 10px;box-shadow:0 12px 28px rgba(0,0,0,0.65);font-size:10.8px;line-height:1.4;backdrop-filter:blur(4px);';
    }
    const host = document.fullscreenElement || document.body;
    if (mapTipEl.parentNode !== host) host.appendChild(mapTipEl);
    return mapTipEl;
  }
  function posMapTip(ev) {
    if (!mapTipEl || mapTipEl.style.display === 'none') return;
    const tw = mapTipEl.offsetWidth || 250, th = mapTipEl.offsetHeight || 78;
    let lx = ev.clientX + 14, ty = ev.clientY - th - 12;
    if (lx + tw > window.innerWidth - 10) lx = Math.max(10, ev.clientX - tw - 14);
    if (ty < 10) ty = Math.min(window.innerHeight - th - 10, ev.clientY + 16);
    mapTipEl.style.left = `${lx}px`; mapTipEl.style.top = `${ty}px`;
  }
  function hideMapTip() {
    if (mapTipTimer) { clearTimeout(mapTipTimer); mapTipTimer = null; }
    if (mapTipEl) mapTipEl.style.display = 'none';
  }
  function hasValidNeighbor(r, c, rad) {
    for (let dr = -rad; dr <= rad; dr++) {
      const row = stiGrid[r + dr];
      if (!row) continue;
      for (let dc = -rad; dc <= rad; dc++) { const v = row[c + dc]; if (v != null && v !== -2) return true; }
    }
    return false;
  }
  function readNativeCobLabel(r, c) {
    if (!realCobNative) return '';
    try {
      let raw = null;
      if (Array.isArray(realCobNative) && realCobNative[r]) raw = realCobNative[r][c];
      else if (realCobNative.grid && realCobNative.grid[r]) raw = realCobNative.grid[r][c];
      else if (realCobNative.data && realCobNative.data.length === SROWS * SCOLS) raw = realCobNative.data[r * SCOLS + c];
      if (raw == null || raw < 0) return '';
      const lbl = (realCobNative.labels && realCobNative.labels[raw]) || (realCobNative.names && realCobNative.names[raw]) || '';
      return lbl ? `${lbl} (cód. ${raw})` : `Cód. nativo ${raw}`;
    } catch (_) { return ''; }
  }
  function calcLocalSlope(r, c) {
    if (!realElevGrid || !realElevGrid[r]) return null;
    const z0 = Number(realElevGrid[r][c]);
    if (!Number.isFinite(z0)) return null;
    const cellM = Math.sqrt(Math.max(0.001, (typeof haPerCell === 'function' ? haPerCell() : 1)) * 10000);
    const okZ = (rr, cc) => rr >= 0 && rr < SROWS && cc >= 0 && cc < SCOLS && stiGrid[rr] && stiGrid[rr][cc] !== -2 && realElevGrid[rr] && Number.isFinite(realElevGrid[rr][cc]);
    const hL = okZ(r, c - 1), hR = okZ(r, c + 1), hU = okZ(r - 1, c), hD = okZ(r + 1, c);
    const dzdx = (hL || hR) ? ((hR ? realElevGrid[r][c + 1] : z0) - (hL ? realElevGrid[r][c - 1] : z0)) / (((hL ? 1 : 0) + (hR ? 1 : 0)) * cellM) : 0;
    const dzdy = (hU || hD) ? ((hD ? realElevGrid[r + 1][c] : z0) - (hU ? realElevGrid[r - 1][c] : z0)) / (((hU ? 1 : 0) + (hD ? 1 : 0)) * cellM) : 0;
    const grad = Math.hypot(dzdx, dzdy);
    return { pct: grad * 100, deg: Math.atan(grad) * (180 / Math.PI) };
  }
  function queryModelNodesAt(px, py, box) {
    const items = [];
    const toP = (cc, rr) => [box.ox + ((cc + 0.5) / SCOLS) * box.mapW, box.oy + ((rr + 0.5) / SROWS) * box.mapH];
    if (Array.isArray(wells)) {
      for (let i = 0; i < wells.length; i++) {
        const w = wells[i];
        if (!w || !Number.isFinite(w.c) || !Number.isFinite(w.r)) continue;
        const [wx, wy] = toP(w.c, w.r);
        if (Math.hypot(wx - px, wy - py) <= 10) { items.push(`<span style="color:#f8fafc;">Pozo P${i + 1}:</span> <strong>${Math.round(Number(w.qM3d) || 0)} m³/d</strong>`); break; }
      }
    }
    const checkPt = (obj, lbl, col, reqAct) => {
      if (!obj || (reqAct && !obj.active) || !Number.isFinite(obj.c) || !Number.isFinite(obj.r)) return;
      const [ix, iy] = toP(obj.c, obj.r);
      if (Math.hypot(ix - px, iy - py) <= 9) items.push(`<span style="color:${col};">${lbl}</span>`);
    };
    checkPt(bocatoma, 'Bocatoma del modelo', '#22d3ee', true);
    checkPt(embalse, 'Embalse del modelo', '#38bdf8', true);
    checkPt(bridge, 'Puente principal', '#fbbf24', true);
    checkPt(school, 'Escuela del modelo', '#c084fc', false);
    return items;
  }
  function getVectorHoverHtml(px, py, box, ab, viewKey, force) {
    const now = performance.now(), sameCtx = (mapVecCache.ab === ab && mapVecCache.v === viewKey);
    const moved = Math.hypot(px - mapVecCache.px, py - mapVecCache.py);
    if (!force && sameCtx && ((moved < 3 && (now - mapVecCache.t) < 90) || (now - mapVecCache.t) < 45)) return mapVecCache.html;
    let raw = '';
    if (Supa && typeof Supa.inspectRealLayerAt === 'function') {
      try { raw = Supa.inspectRealLayerAt(px, py, box.ox, box.oy, box.mapW, box.mapH) || ''; } catch (_) { raw = ''; }
    }
    const clean = String(raw).replace(/^(?:\s*<br\s*\/?>)+/i, '').trim();
    mapVecCache = { px, py, t: now, ab, v: viewKey, html: clean };
    return clean;
  }
  function buildMapHoverHtml(px, py, box, forceVec) {
    if (!stiGrid || !stiGrid.length || !lastSnapshot) return '';
    const c = Math.max(0, Math.min(SCOLS - 1, Math.floor(((px - box.ox) / box.mapW) * SCOLS)));
    const r = Math.max(0, Math.min(SROWS - 1, Math.floor(((py - box.oy) / box.mapH) * SROWS)));
    const code = stiGrid[r] ? stiGrid[r][c] : -2, outside = (code === -2 || code == null);
    if (outside && !hasValidNeighbor(r, c, 2)) return '';
    const ab = (Supa && Supa.getActiveBasin && Supa.getActiveBasin()) || window._stiCustomGeoContext || null;
    const vp = ab && ab.viewport, viewKey = String(stiView || 'base');
    let coordTxt = `Celda (${c}, ${r})`;
    if (vp && Number.isFinite(vp.vxMin) && Number.isFinite(vp.vyMax) && vp.spanX > 0 && vp.spanY > 0) {
      const lon = vp.vxMin + ((px - box.ox) / box.mapW) * vp.spanX;
      const lat = vp.vyMax - ((py - box.oy) / box.mapH) * vp.spanY;
      coordTxt = `${lat.toFixed(4)}°, ${lon.toFixed(4)}° <span style="color:#64748b;">· (${c},${r})</span>`;
    }
    const vecHtml = getVectorHoverHtml(px, py, box, ab, viewKey, forceVec);
    const nodes = queryModelNodesAt(px, py, box);
    if (outside) {
      if (!vecHtml && !nodes.length) return '';
      return `<div style="color:#94a3b8;font-size:9.8px;margin-bottom:3px;">${coordTxt}</div><div>${[nodes.join('<br/>'), vecHtml].filter(Boolean).join('<br/>')}</div>`;
    }
    const clim = lastSnapshot.clim || {};
    const cellZ = (realElevGrid && realElevGrid[r] && Number.isFinite(realElevGrid[r][c])) ? Math.round(realElevGrid[r][c]) : Math.round((profileElev && profileElev[c]) || 1500);
    const cellP = (realRainGrid && realRainGrid[r] && Number.isFinite(realRainGrid[r][c])) ? Math.round(realRainGrid[r][c]) : Math.round(baseAnnualRainMm);
    const useName = (CELL_NAMES && CELL_NAMES[code]) ? CELL_NAMES[code] : `Uso ${code}`;
    const onAq = !!(aqMask && aqMask[r] && aqMask[r][c] === 1);
    const ddVal = (lastWellHydraulics && lastWellHydraulics.drawdown && lastWellHydraulics.drawdown[r]) ? (Number(lastWellHydraulics.drawdown[r][c]) || 0) : 0;
    const viewLbl = MAP_VIEW_LABELS[viewKey] || viewKey, lines = [];
    if (viewKey === 'dem') {
      const sl = calcLocalSlope(r, c);
      const slTxt = sl ? ` · Pend.: <b>${sl.pct.toFixed(1)}%</b> (${sl.deg.toFixed(1)}°)` : '';
      lines.push(`<div style="color:#fcd34d;">Cota: <b>${cellZ.toLocaleString('es-CO')} m s. n. m.</b>${slTxt}</div>`);
      lines.push(`<div>Uso: <b>${useName}</b> · PPAM: <b>${cellP.toLocaleString('es-CO')} mm/a</b></div>`);
    } else if (viewKey === 'rain' || viewKey === 'ppam') {
      const pEff = Math.round(cellP * (Number(clim.rainMult) || 1));
      const enso = clim.ensoLabel ? ` (${clim.ensoLabel})` : '';
      lines.push(`<div style="color:#38bdf8;">PPAM base: <b>${cellP.toLocaleString('es-CO')} mm/a</b> · Act.: <b>${pEff.toLocaleString('es-CO')} mm/a</b>${enso}</div>`);
      lines.push(`<div>Cota: <b>${cellZ.toLocaleString('es-CO')} m</b> · Uso: <b>${useName}</b></div>`);
    } else if (viewKey === 'aquifer') {
      const aqClr = onAq ? '#22d3ee' : '#94a3b8';
      const wtTxt = Number.isFinite(lastSnapshot.waterTableDepth) ? ` · Freático -${lastSnapshot.waterTableDepth.toFixed(1)} m` : '';
      lines.push(`<div>Acuífero: <b style="color:${aqClr};">${onAq ? 'Libre / zona saturada' : 'Sin acuífero'}</b>${onAq ? wtTxt : ''}</div>`);
      if (ddVal > 0.01) lines.push(`<div style="color:${ddVal >= 8 ? '#fca5a5' : '#fdba74'};">Abatimiento local: <b>${ddVal.toFixed(2)} m</b></div>`);
      lines.push(`<div>Uso: <b>${useName}</b> · Cota: <b>${cellZ.toLocaleString('es-CO')} m</b></div>`);
    } else if (viewKey === 'holdridge') {
      const minZ = realBioMeta ? realBioMeta.minElevM : ((profileElev && profileElev.length) ? Math.min(...profileElev) : 1000);
      const maxZ = realBioMeta ? Math.max(minZ + 80, realBioMeta.maxElevM) : Math.max(minZ + 100, (profileElev && profileElev.length) ? Math.max(...profileElev) : 2500);
      const tLoc = (Number.isFinite(clim.tLow) && Number.isFinite(clim.tHigh) && maxZ > minZ)
        ? (clim.tLow + ((cellZ - minZ) / (maxZ - minZ)) * (clim.tHigh - clim.tLow))
        : Math.max(2, 28 - 0.006 * cellZ);
      const rainLoc = cellP * (Number(clim.rainMult) || 1);
      let hz = '';
      if (typeof classifyHoldridge === 'function') { try { hz = classifyHoldridge(tLoc, rainLoc) || ''; } catch (_) {} }
      if (hz) lines.push(`<div style="color:#6ee7b7;">Zona de vida: <b>${hz}</b></div>`);
      lines.push(`<div>T est.: <b>${tLoc.toFixed(1)} °C</b> · Cota: <b>${cellZ.toLocaleString('es-CO')} m</b> · PPAM: <b>${Math.round(rainLoc).toLocaleString('es-CO')} mm/a</b></div>`);
    } else if (viewKey === 'gee') {
      const nat = readNativeCobLabel(r, c);
      lines.push(`<div>Cobertura: <b style="color:#6ee7b7;">${useName}</b>${nat ? ` <span style="color:#94a3b8;">[${nat}]</span>` : ''}</div>`);
      lines.push(`<div>Cota: <b>${cellZ.toLocaleString('es-CO')} m</b> · PPAM: <b>${cellP.toLocaleString('es-CO')} mm/a</b></div>`);
    } else {
      const aqChip = onAq ? ' · <span style="color:#22d3ee;">Acuífero</span>' : '';
      lines.push(`<div>Uso: <b style="color:#e0f2fe;">${useName}</b>${aqChip}</div>`);
      lines.push(`<div>Cota: <b>${cellZ.toLocaleString('es-CO')} m</b> · PPAM: <b>${cellP.toLocaleString('es-CO')} mm/a</b>${ddVal > 0.05 ? ` · Abat.: <b>${ddVal.toFixed(1)} m</b>` : ''}</div>`);
    }
    const extra = [nodes.join('<br/>'), vecHtml].filter(Boolean).join('<br/>');
    const extraBlock = extra ? `<div style="margin-top:4px;padding-top:4px;border-top:1px solid rgba(148,163,184,0.24);font-size:10.2px;line-height:1.36;">${extra}</div>` : '';
    return `<div style="display:flex;justify-content:space-between;gap:10px;align-items:baseline;margin-bottom:2px;"><strong style="color:#7dd3fc;font-size:10.6px;">${viewLbl}</strong><span style="color:#94a3b8;font-size:9.6px;">${coordTxt}</span></div>${lines.join('')}${extraBlock}`;
  }
  function bindMapHover() {
    const cv = document.getElementById('simCanvas');
    if (!cv || cv._stiMapHoverBound) return;
    cv._stiMapHoverBound = true;
    const getBox = () => (profileCanvasBox && profileCanvasBox.mapW > 0) ? profileCanvasBox : { ox: 6, oy: 6, mapW: 780, mapH: 420, lw: 792, lh: 528 };
    const updateAt = (ev, forceVec) => {
      const pyr = document.getElementById('pyramidCanvas');
      if (!document.fullscreenElement && pyr && pyr.offsetParent === null) { hideMapTip(); return; }
      if (ev.buttons !== 0 || (cv.parentElement && cv.parentElement.classList.contains('pan-dragging'))) { hideMapTip(); return; }
      if (Profiles && Profiles.isDrawing && Profiles.isDrawing()) { hideMapTip(); return; }
      const rect = cv.getBoundingClientRect();
      if (!rect.width || !rect.height) { hideMapTip(); return; }
      const box = getBox();
      const px = ((ev.clientX - rect.left) / rect.width) * (box.lw || 792);
      const py = ((ev.clientY - rect.top) / rect.height) * (box.lh || 528);
      if (px < box.ox || px >= box.ox + box.mapW || py < box.oy || py >= box.oy + box.mapH) { hideMapTip(); return; }
      const html = buildMapHoverHtml(px, py, box, forceVec);
      if (!html) { hideMapTip(); return; }
      const tip = getMapTip();
      tip.innerHTML = html; tip.style.display = 'block';
      posMapTip(ev);
    };
    cv.addEventListener('mousemove', ev => {
      updateAt(ev, false);
      if (mapTipTimer) clearTimeout(mapTipTimer);
      const snapEv = { clientX: ev.clientX, clientY: ev.clientY, buttons: ev.buttons };
      mapTipTimer = setTimeout(() => { mapTipTimer = null; updateAt(snapEv, true); }, 55);
    });
    cv.addEventListener('mouseleave', hideMapTip);
    cv.addEventListener('mousedown', hideMapTip);
    cv.addEventListener('wheel', hideMapTip, { passive: true });
  }

  function ensureSimCanvasHiDpi(ctx) {
    const cv = ctx && ctx.canvas; if (!cv) return 1;
    const rect = cv.getBoundingClientRect(), dpr = Math.min(2, window.devicePixelRatio || 1);
    const target = ((rect.width || 792) * dpr) > 1800 ? 3 : 2;
    const tw = 792 * target, th = 528 * target;
    if (cv.width !== tw || cv.height !== th) { cv.width = tw; cv.height = th; }
    ctx.setTransform(target, 0, 0, target, 0, 0);
    ctx.fillStyle = '#050a14'; ctx.fillRect(0, 0, 792, 528);
    window._stiCanvasScale = target;
    window._stiGetTool = () => (typeof stiTool !== 'undefined' ? stiTool : 'inspect');
    if (App && typeof App.render === 'function' && !App._stiHiDpiWrapped) {
      const origRender = App.render.bind(App);
      App.render = function(...args) {
        const c0 = App.ctx && App.ctx.canvas;
        if (c0 && App.simEngine !== 'sti' && (c0.width !== 792 || c0.height !== 528)) { c0.width = 792; c0.height = 528; App.ctx.setTransform(1, 0, 0, 1, 0, 0); window._stiCanvasScale = 1; }
        const out = origRender(...args);
        if (window.STIUX && typeof window.STIUX.syncPinnedProfile === 'function') window.STIUX.syncPinnedProfile();
        return out;
      };
      App._stiHiDpiWrapped = true;
    }
    return target;
  }

  function renderMap() {
    bindMapHover();
    const ctx = App.ctx;
    ensureSimCanvasHiDpi(ctx);
    const ox = 6, oy = 6, mapW = 780, mapH = 420;
    const cw = mapW / SCOLS, ch = mapH / SROWS;
    const s = lastSnapshot;
    const clim = s.clim;
    window._stiActiveView = stiView;
    if (Number.isFinite(s.totalPop) && s.totalPop > 0) window._stiLivePop = s.totalPop;
    if (typeof monthIndex === 'number') {
      if (monthIndex === 0 && (window._stiPrevMonthIdx || 0) > 0) {
        window._stiLivePop = 0;
        if (window.STIDemografia && window.STIDemografia.clearExpansion) window.STIDemografia.clearExpansion();
      }
      window._stiPrevMonthIdx = monthIndex;
    }
    window._stiLiveClimate = clim;
    try {
      const _limCand = s.limiting || s.limitingStave || s.limitStave || s.minStave || s.weakest ||
        (Array.isArray(s.staves) && s.staves.length ? s.staves.reduce((a, b) => (Number(a.val ?? a.pct ?? 100) <= Number(b.val ?? b.pct ?? 100) ? a : b)) : null);
      if (_limCand && (_limCand.name || _limCand.label)) {
        window._stiLiveLimit = {
          label: String(_limCand.name || _limCand.label),
          val: Math.round(Number(_limCand.val ?? _limCand.pct ?? _limCand.value ?? 0))
        };
      } else {
        window._stiLiveLimit = null;
      }
    } catch (_) {}
    if (stiView === 'aquifer') ensureRealBasinAquiferMask(stiGrid, aqMask, realElevGrid, riverRows, SCOLS, SROWS);
    const dd = (lastWellHydraulics && lastWellHydraulics.drawdown) ? lastWellHydraulics.drawdown : null;

    const minZ = realBioMeta ? realBioMeta.minElevM : Math.min(...profileElev);
    const maxZ = realBioMeta ? Math.max(minZ + 80, realBioMeta.maxElevM) : Math.max(minZ + 100, ...profileElev);
    const minP = realBioMeta ? realBioMeta.minRainMm : Math.round(baseAnnualRainMm * 0.75);
    const maxP = realBioMeta ? Math.max(minP + 150, realBioMeta.maxRainMm) : Math.round(baseAnnualRainMm * 1.25);

    ctx.fillStyle = '#050a14';
    ctx.fillRect(ox, oy, mapW, mapH);
    const _bm = window.STIBasemap;
    const _bmTarget = (Supa && Supa.getActiveBasin()) || window._stiCustomGeoContext || null;
    if (_bm && _bm.setRenderCallback) _bm.setRenderCallback(() => App.render());
    const _bmExclusive = (stiView === 'gee' || stiView === 'conservacion' || stiView === 'urbano' || stiView === 'zonas_verdes');
    const _bmDrawn = (!_bmExclusive) && !!(_bm && _bm.draw && _bm.draw(ctx, _bmTarget, ox, oy, mapW, mapH, { Supa }));
    const _bmAlpha = (_bm && _bm.getOverlayAlpha) ? _bm.getOverlayAlpha() : 1;
    if (_bmDrawn) {
      ctx.save();
      ctx.globalAlpha = _bmAlpha;
    }

    for (let r = 0; r < SROWS; r++) {
      for (let c = 0; c < SCOLS; c++) {
        const v = stiGrid[r][c];
        const x = ox + c * cw, y = oy + r * ch;

        if (v === -2) continue;

        if (stiView === 'dem') {
          const z = (realElevGrid && realElevGrid[r]) ? realElevGrid[r][c] : ((profileElev[c] || 1500) + Math.abs(r - riverRows[c]) * 8);
          ctx.fillStyle = v === 6 ? '#0ea5e9' : interpRamp((z - minZ) / Math.max(50, maxZ - minZ), DEM_STOPS);
          ctx.fillRect(x, y, cw + 0.35, ch + 0.35);
          continue;
        }

        if (stiView === 'ppam') {
          const baseP = (realRainGrid && realRainGrid[r]) ? realRainGrid[r][c] : baseAnnualRainMm;
          const pLoc = baseP * clim.rainMult;
          ctx.fillStyle = interpRamp((pLoc - minP * clim.rainMult) / Math.max(120, (maxP - minP) * clim.rainMult), PPAM_STOPS);
          ctx.fillRect(x, y, cw + 0.35, ch + 0.35);
          if (v === 6) { ctx.fillStyle = 'rgba(255,255,255,0.28)'; ctx.fillRect(x, y, cw + 0.35, ch + 0.35); }
          continue;
        }

        if (stiView === 'isochrone') {
          const ck = cellSideKm();
          const sameSide = !bridge.active || ((r - riverRows[c]) * (school.r - riverRows[school.c]) >= 0);
          const km = sameSide
            ? Math.hypot(r - school.r, c - school.c) * ck * 1.15
            : (Math.hypot(r - bridge.r, c - bridge.c) + Math.hypot(bridge.r - school.r, bridge.c - school.c)) * ck * 1.15;
          const speedBoost = (infraCfg.hasMetro ? 0.65 : 1.0) * (infraCfg.hasCiclorrutas ? 0.85 : 1.0);
          const mins = (km / 4) * 60 * speedBoost;
          const scM = Math.sqrt(areaRatio());
          if (v === 6) ctx.fillStyle = '#0ea5e9';
          else if (mins < 30 * scM) ctx.fillStyle = '#15803d';
          else if (mins < 60 * scM) ctx.fillStyle = '#84cc16';
          else if (mins < 95 * scM) ctx.fillStyle = '#facc15';
          else if (mins < 135 * scM) ctx.fillStyle = '#f97316';
          else ctx.fillStyle = '#dc2626';
          ctx.fillRect(x, y, cw - 0.15, ch - 0.15);
          continue;
        }

        if (stiView === 'holdridge') {
          const z = (realElevGrid && realElevGrid[r]) ? realElevGrid[r][c] : ((profileElev[c] || 1500) + Math.abs(r - riverRows[c]) * 7);
          const rainLoc = ((realRainGrid && realRainGrid[r]) ? realRainGrid[r][c] : baseAnnualRainMm) * clim.rainMult;
          const tLoc = 22.8 - ((z - 1000) / 1000) * 6.4 + clim.tempAdd;
          if (v === 6) ctx.fillStyle = '#0ea5e9';
          else if (tLoc >= 24) ctx.fillStyle = rainLoc < 1000 ? '#b45309' : (rainLoc < 2000 ? '#d97706' : '#65a30d');
          else if (tLoc >= 18) ctx.fillStyle = rainLoc < 1000 ? '#ca8a04' : (rainLoc < 2000 ? '#16a34a' : '#059669');
          else if (tLoc >= 12) ctx.fillStyle = rainLoc < 2000 ? '#0f766e' : '#0284c7';
          else ctx.fillStyle = '#6366f1'; // Montano / Páramo (< 12 °C)
          ctx.fillRect(x, y, cw - 0.15, ch - 0.15);
          continue;
        }

        if (v === -1) { ctx.fillStyle = '#0c1526'; ctx.fillRect(x, y, cw - 0.4, ch - 0.4); }
        else if (v === 0) {
          ctx.fillStyle = '#dcfce7'; ctx.fillRect(x, y, cw, ch);
          ctx.fillStyle = '#65a30d'; ctx.fillRect(x + ((r + c) % 2) * (cw * 0.4), y, cw * 0.42, ch);
        } else if (v === 1) { ctx.fillStyle = '#4d7c3f'; ctx.fillRect(x, y, cw - 0.25, ch - 0.25); }
        else if (v === 2) {
          ctx.fillStyle = '#eab308'; ctx.fillRect(x, y, cw - 0.25, ch - 0.25);
          ctx.fillStyle = '#a16207'; ctx.fillRect(x + cw * 0.25, y + ch * 0.25, cw * 0.35, ch * 0.35);
        } else if (v === 3) { ctx.fillStyle = '#84cc16'; ctx.fillRect(x, y, cw - 0.25, ch - 0.25); }
        else if (v === 4) {
          ctx.fillStyle = '#14532d'; ctx.fillRect(x, y, cw - 0.2, ch - 0.2);
          ctx.fillStyle = '#22c55e'; ctx.fillRect(x + 1, y + 1, Math.max(1.4, cw * 0.25), Math.max(1.4, ch * 0.25));
        } else if (v === 5) {
          ctx.fillStyle = '#1e3a8a'; ctx.fillRect(x, y, cw - 0.2, ch - 0.2);
          ctx.fillStyle = '#84cc16'; ctx.fillRect(x + ((r + c) % 2) * (cw * 0.35), y + ch * 0.25, cw * 0.35, ch * 0.32);
        } else if (v === 6) {
          ctx.fillStyle = s.odMgL < 4.5 ? '#7c3aed' : '#0ea5e9';
          ctx.fillRect(x, y, cw, ch);
        } else if (v === 7) {
          ctx.fillStyle = '#f8fafc'; ctx.fillRect(x, y, cw - 0.2, ch - 0.2);
          ctx.fillStyle = '#dc2626';
          ctx.fillRect(x, y + ch * 0.42, cw - 0.2, 1.3);
          ctx.fillRect(x + cw * 0.42, y, 1.3, ch - 0.2);
        } else if (v === 8) { ctx.fillStyle = '#881337'; ctx.fillRect(x, y, cw - 0.2, ch - 0.2); }
        else if (v === 9) { ctx.fillStyle = '#facc15'; ctx.fillRect(x, y, cw - 0.2, ch - 0.2); }
        else if (v === 10) {
          ctx.fillStyle = '#78350f'; ctx.fillRect(x, y, cw, ch);
          ctx.fillStyle = '#d6d3d1'; ctx.fillRect(x + cw * 0.38, y, Math.max(1.1, cw * 0.2), ch);
        } else if (v === 11) {
          ctx.fillStyle = '#facc15'; ctx.fillRect(x, y, cw, ch);
          ctx.fillStyle = '#dc2626'; ctx.fillRect(x + ((r + c) % 2) * (cw * 0.38), y, cw * 0.35, ch);
        } else if (v === 12) { ctx.fillStyle = s.coalPct < 5 ? '#3f3f46' : '#09090b'; ctx.fillRect(x, y, cw, ch); }
        else if (v === 13) { ctx.fillStyle = s.landfillFreePct < 5 ? '#ef4444' : '#22c55e'; ctx.fillRect(x, y, cw, ch); }
        else if (v === 14) { ctx.fillStyle = '#f97316'; ctx.fillRect(x, y, cw - 0.2, ch - 0.2); }

        if (aqMask[r][c] === 1) {
          const localDD = dd ? dd[r][c] : 0;
          const ddNorm = Math.min(1, localDD / Math.max(0.4, aqThick * 0.85));
          if (stiView === 'aquifer') {
            const distRiv = Math.abs(r - (riverRows[c] ?? Math.floor(SROWS / 2)));
            const isAlluvial = (v === 6) || (distRiv <= 4) || (v === 4 && distRiv <= 9);
            const zLoc = (realElevGrid && realElevGrid[r]) ? realElevGrid[r][c] : (profileElev[c] || 1500);
            const zBand = Math.floor((zLoc - minZ) / Math.max(25, (maxZ - minZ) / 8));
            const isIso = ((r + c) % 2 === 0) && (r > 0 && realElevGrid && realElevGrid[r - 1] && Math.floor((realElevGrid[r - 1][c] - minZ) / Math.max(25, (maxZ - minZ) / 8)) !== zBand);

            if (s.aqPct < 35 || ddNorm > 0.55) {
              // Zona critica de sobreexplotacion
              const aCrit = 0.58 + Math.min(0.32, ddNorm * 0.35);
              ctx.fillStyle = `rgba(239, 68, 68, ${aCrit.toFixed(2)})`;
            } else if (ddNorm > 0.05) {
              // Cono de abatimiento por bombeo (ambar -> naranja)
              const t = Math.min(1, (ddNorm - 0.05) / 0.50);
              const R = Math.round(245 + t * 10);
              const G = Math.round(195 - t * 105);
              const B = Math.round(45 - t * 30);
              ctx.fillStyle = `rgba(${R},${G},${B},0.84)`;
            } else if (isAlluvial) {
              // Nivel freatico somero y corredor de recarga aluvial
              const aRec = 0.52 + (s.aqPct / 100) * 0.34;
              ctx.fillStyle = `rgba(20, 184, 166, ${aRec.toFixed(2)})`;
            } else {
              // Acuifero libre / zona saturada con gradiente piezometrico
              const grad = Math.max(0, Math.min(1, 1 - (zLoc - minZ) / Math.max(80, maxZ - minZ)));
              const aSat = 0.38 + (s.aqPct / 100) * 0.34 + grad * 0.14;
              ctx.fillStyle = `rgba(14, 116, 184, ${Math.min(0.86, aSat).toFixed(2)})`;
            }
            ctx.fillRect(x, y, cw + 0.25, ch + 0.25);
            if (isIso && ddNorm <= 0.05) {
              ctx.fillStyle = 'rgba(186, 230, 253, 0.32)';
              ctx.fillRect(x, y, cw + 0.25, ch + 0.25);
            }
          } else {
            ctx.fillStyle = ddNorm > 0.25
              ? `rgba(251, 191, 36, ${(0.18 + ddNorm * 0.35).toFixed(2)})`
              : (s.aqPct < 35 ? 'rgba(248,113,113,0.18)' : 'rgba(56,189,248,0.14)');
            ctx.fillRect(x, y, cw, ch);
          }
        } else if (stiView === 'aquifer') {
          // Zonas de recarga de ladera fuera del acuifero aluvial
          ctx.fillStyle = 'rgba(15, 23, 42, 0.48)';
          ctx.fillRect(x, y, cw + 0.2, ch + 0.2);
        }
      }
    }
    if (_bmDrawn) ctx.restore();

    // Capa vectorial de infraestructura (PTAP, PTAR y movilidad) recortada a la cuenca
    if (showVectorLayer && stiView === 'base') {
      ctx.save();
      if (Supa && Supa.getActiveBasin() && Supa.clipToBasin) {
        Supa.clipToBasin(ctx, ox, oy, mapW, mapH);
      }
      IT.renderVectorOverlay(ctx, infraCfg, {
        ox, oy, mapW, mapH, cols: SCOLS, rows: SROWS, riverRows, bocatoma, school, embalse
      });
      ctx.restore();
    }

    // Contorno vectorial real de la cuenca IDEAM (Supabase)
    if (Supa && Supa.getActiveBasin()) {
      Supa.renderContour(ctx, ox, oy, mapW, mapH);
    }

    // Pestañas seleccionables: Escuelas Rurales y Red Vial (v6.6.1)
    const _geoOrBasin = (Supa && Supa.getActiveBasin()) || window._stiCustomGeoContext || null;
    if (window.STIViasEscuelas && window.STIViasEscuelas.setGrid) {
      window.STIViasEscuelas.setGrid(_geoOrBasin, stiGrid, SCOLS, SROWS);
    }
    if (stiView === 'vias' && window.STIViasEscuelas && window.STIViasEscuelas.renderViasTab) {
      window.STIViasEscuelas.renderViasTab(ctx, _geoOrBasin, ox, oy, mapW, mapH, stiGrid, SCOLS, SROWS);
      if (Supa && Supa.getActiveBasin() && Supa.renderContour) Supa.renderContour(ctx, ox, oy, mapW, mapH);
    } else if (stiView === 'escuelas' && window.STIViasEscuelas && window.STIViasEscuelas.renderEscuelasTab) {
      window.STIViasEscuelas.renderEscuelasTab(ctx, _geoOrBasin, ox, oy, mapW, mapH, stiGrid, SCOLS, SROWS);
    }

    // Mini barra de escala en vistas DEM y PPAM
    if (stiView === 'dem' || stiView === 'ppam') {
      const bx = ox + 8, by = oy + mapH - 26, bw = 186, bh = 20;
      ctx.save();
      ctx.fillStyle = 'rgba(8, 15, 28, 0.88)';
      ctx.fillRect(bx, by, bw, bh);
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.35)';
      ctx.strokeRect(bx, by, bw, bh);
      const stops = stiView === 'dem' ? DEM_STOPS : PPAM_STOPS;
      for (let i = 0; i < 64; i++) {
        ctx.fillStyle = interpRamp(i / 63, stops);
        ctx.fillRect(bx + 6 + i * 1.4, by + 6, 1.8, 8);
      }
      ctx.fillStyle = '#e2e8f0';
      ctx.font = 'bold 9px monospace';
      const lbl = stiView === 'dem'
        ? `${minZ}–${maxZ}m`
        : `${Math.round(minP * clim.rainMult)}–${Math.round(maxP * clim.rainMult)}mm`;
      ctx.fillText(lbl, bx + 100, by + 13);
      ctx.restore();
    }

    // Embalse
    if (stiView !== 'conservacion' && stiView !== 'urbano' && window.STIEmbalses && window.STIEmbalses.renderOnMap) {
      window.STIEmbalses.renderOnMap(ctx, Supa ? Supa.getActiveBasin() : null, ox, oy, mapW, mapH, stiGrid, SCOLS, SROWS);
    }
    if (embalse.active && !(Supa && Supa.getActiveBasin())) {
      const ex = ox + embalse.c * cw, ey = oy + embalse.r * ch;
      ctx.fillStyle = '#0369a1';
      ctx.beginPath(); ctx.ellipse(ex - 5, ey - 2, 18, 9, 0.45, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = '#7dd3fc'; ctx.lineWidth = 1.6; ctx.stroke();
      ctx.strokeStyle = '#e2e8f0'; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.moveTo(ex + 5, ey - 8); ctx.lineTo(ex - 4, ey + 8); ctx.stroke();
      ctx.font = 'bold 9px system-ui'; ctx.fillStyle = '#e0f2fe';
      ctx.fillText(`Embalse (${infraCfg.embalseUse.slice(0, 4)}) ${s.embRes.embalsePct.toFixed(0)}%`, Math.min(660, ex + 9), ey - 5);
    }

    // Marcadores
    const drawPin = (r, c, fill, label) => {
      const mx = ox + (c + 0.5) * cw, my = oy + (r + 0.5) * ch;
      ctx.fillStyle = fill;
      ctx.beginPath(); ctx.arc(mx, my, 5.2, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = '#fff'; ctx.lineWidth = 1.5; ctx.stroke();
      ctx.font = 'bold 9.5px system-ui'; ctx.fillStyle = '#ffffff';
      ctx.fillText(label, Math.min(685, mx + 7), my + 3);
    };

    const bocZ = (realElevGrid && realElevGrid[bocatoma.r]) ? Math.round(realElevGrid[bocatoma.r][bocatoma.c]) : (profileElev[bocatoma.c] || 0);
    if (bocatoma.active && bocatoma.userPlaced) drawPin(bocatoma.r, bocatoma.c, '#3b82f6', `Bocatoma ${bocZ}m`);
    if (bridge && bridge.active && bridge.userPlaced) drawPin(bridge.r, bridge.c, '#ef4444', 'Puente');
    if (currentTemplateKey !== 'empty' && !customBasinEmpty && !(Supa && Supa.getActiveBasin())) drawPin(school.r, school.c, '#facc15', 'Centralidad');

    // Vista exclusiva: Coberturas GEE (Dynamic World) o coberturas del GeoJSON local
    if (stiView === 'gee') {
      if (realCobNative && Rasters && Rasters.renderPureGEE) {
        Rasters.renderPureGEE(
          ctx, realCobNative, (Supa && Supa.getActiveBasin()) || window._stiCustomGeoContext || null, Supa,
          ox, oy, mapW, mapH, realBioMeta ? realBioMeta.geeBreakdown : []
        );
      } else {
        const cw = mapW / SCOLS, ch = mapH / SROWS;
        const pal = {
          0: '#1e3a5f', 1: '#4d7c3f', 2: '#eab308', 3: '#84cc16', 4: '#15803d',
          5: '#0d9488', 6: '#0ea5e9', 7: '#f43f5e', 8: '#a855f7', 9: '#facc15',
          10: '#94a3b8', 11: '#64748b', 12: '#18181b', 13: '#22c55e', 14: '#f97316', 17: '#0284c7'
        };
        ctx.save();
        ctx.fillStyle = '#060d1a';
        ctx.fillRect(ox, oy, mapW, mapH);
        const _bmGeeFb = !!(_bm && _bm.draw && _bm.draw(ctx, _bmTarget, ox, oy, mapW, mapH, { Supa }));
        if (_bmGeeFb) ctx.globalAlpha = _bmAlpha;
        for (let r = 0; r < SROWS; r++) {
          for (let c = 0; c < SCOLS; c++) {
            const v = stiGrid[r][c];
            if (v === -2) continue;
            ctx.fillStyle = pal[v] || '#334155';
            ctx.fillRect(ox + c * cw, oy + r * ch, Math.ceil(cw), Math.ceil(ch));
          }
        }
        ctx.globalAlpha = 1;
        ctx.fillStyle = 'rgba(6,13,26,0.82)';
        ctx.fillRect(ox + 8, oy + 8, 360, 22);
        ctx.fillStyle = '#7dd3fc';
        ctx.font = '600 10.5px system-ui, sans-serif';
        ctx.fillText('Coberturas rasterizadas desde GeoJSON / mapa local (sin GEE externo)', ox + 16, oy + 22);
        ctx.restore();
      }
    }

    // Capas vectoriales reales de Supabase (red drenaje, bocatomas, cabeceras, centros) + contorno
    const _drawThemedLegend = (items) => {
      if (!items || !items.length) return;
      ctx.save();
      ctx.font = '600 9.5px system-ui, -apple-system, sans-serif';
      const padX = 9, gap = 12, bh = 22;
      let bw = padX * 2 - gap;
      for (const it of items) bw += 14 + ctx.measureText(it.text).width + gap;
      bw = Math.min(mapW - 16, Math.ceil(bw));
      const bx = ox + 8, by = oy + mapH - bh - 6;
      ctx.fillStyle = 'rgba(6, 13, 26, 0.90)';
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.42)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.rect(bx, by, bw, bh);
      ctx.fill();
      ctx.stroke();
      let cx = bx + padX;
      const cy = by + bh / 2;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      for (const it of items) {
        if (it.kind === 'line') {
          ctx.strokeStyle = it.stroke;
          ctx.lineWidth = 2.4;
          ctx.beginPath();
          ctx.moveTo(cx, cy); ctx.lineTo(cx + 10, cy);
          ctx.stroke();
        } else {
          ctx.fillStyle = it.fill;
          ctx.strokeStyle = it.stroke;
          ctx.lineWidth = 1.2;
          ctx.fillRect(cx, cy - 4.5, 10, 9);
          ctx.strokeRect(cx, cy - 4.5, 10, 9);
        }
        ctx.fillStyle = '#e2e8f0';
        ctx.fillText(it.text, cx + 14, cy + 0.5);
        cx += 14 + ctx.measureText(it.text).width + gap;
      }
      ctx.restore();
    };

    const _abCur = Supa ? Supa.getActiveBasin() : null;
    if (stiView === 'conservacion') {
      ctx.save();
      ctx.fillStyle = '#060d1a';
      ctx.fillRect(ox, oy, mapW, mapH);
      ctx.restore();
      const _bmCons = !!(_bm && _bm.draw && _bm.draw(ctx, _bmTarget, ox, oy, mapW, mapH, { Supa }));
      if (_abCur) {
        ctx.save();
        if (Supa.clipToBasin && Supa.clipToBasin(ctx, ox, oy, mapW, mapH)) {
          ctx.fillStyle = _bmCons ? `rgba(11, 22, 41, ${(0.12 + 0.45 * _bmAlpha).toFixed(2)})` : '#0b1629';
          ctx.fillRect(ox, oy, mapW, mapH);
        }
        ctx.restore();
        const _apMod = window.STIAreasProtegidas;
        const nApRaw = (_apMod && _apMod.renderOverlay)
          ? (_apMod.renderOverlay(ctx, ox, oy, mapW, mapH, _abCur, { forceShow: true, clean: true, drawLabels: false }) || 0) : 0;
        const _apSt = (_apMod && _apMod.getFeatureBasinStats) ? _apMod.getFeatureBasinStats(_abCur) : null;
        const nAp = (_apSt && Number.isFinite(_apSt.insideCount)) ? _apSt.insideCount : nApRaw;
        const nPr = (window.STICapasExt && window.STICapasExt.renderPrediosOnly)
          ? (window.STICapasExt.renderPrediosOnly(ctx, ox, oy, mapW, mapH) || 0) : 0;
        const _ovCons = { drenaje: true, cabeceras: false, centros: false, bocatomas: false, fineStreams: true };
        window._stiOverlayVisOverride = _ovCons;
        try {
          if (Supa.renderOverlayLayers) Supa.renderOverlayLayers(ctx, ox, oy, mapW, mapH, _ovCons);
        } finally {
          window._stiOverlayVisOverride = null;
        }
        ctx.save();
        ctx.globalAlpha = 0.72;
        Supa.renderContour(ctx, ox, oy, mapW, mapH);
        ctx.restore();
        if (_apMod && _apMod.renderLabels) {
          _apMod.renderLabels(ctx, ox, oy, mapW, mapH, _abCur, { forceShow: true, clean: true });
        }
        const _hasParamo = Boolean(_apMod && _apMod.getBasinFeatures && _apMod.getBasinFeatures().some((f, idx) => {
          const uid = _apMod.getFeatureUid ? _apMod.getFeatureUid(f, idx) : '';
          const fst = _apSt && _apSt.byUid ? _apSt.byUid[uid] : null;
          if (fst && !fst.inBasin) return false;
          return /p[aá]ramo/i.test(String((f && f.properties && (f.properties.categoria || f.properties.CATEGORIA)) || ''));
        }));
        const lyrs = (Supa.getActiveLayers && Supa.getActiveLayers()) || {};
        const nRed = Array.isArray(lyrs.red_drenaje) ? lyrs.red_drenaje.length : 0;
        const _legItems = [
          { fill: 'rgba(16,185,129,0.42)', stroke: 'rgba(52,211,153,0.85)', text: _hasParamo ? `SIDAP / DMI (${nAp})` : `SIDAP (${nAp})` }
        ];
        if (_hasParamo) _legItems.push({ fill: 'rgba(56,189,248,0.46)', stroke: 'rgba(125,211,252,0.85)', text: 'Páramo' });
        _legItems.push(
          { fill: 'rgba(251,191,36,0.82)', stroke: 'rgba(251,191,36,0.82)', text: `Predios interv. (${nPr})` },
          { kind: 'line', stroke: '#7dd3fc', text: `Red hídrica (${nRed} tramos)` }
        );
        _drawThemedLegend(_legItems);
      } else {
        ctx.save();
        ctx.fillStyle = '#cbd5e1';
        ctx.font = '600 12px system-ui, sans-serif';
        const _gCtx = window._stiCustomGeoContext;
        const cw = mapW / SCOLS, ch = mapH / SROWS;
        for (let r = 0; r < SROWS; r++) {
          for (let c = 0; c < SCOLS; c++) {
            const v = stiGrid[r][c];
            if (v === 4) { ctx.fillStyle = 'rgba(21,128,61,0.75)'; ctx.fillRect(ox + c * cw, oy + r * ch, Math.ceil(cw), Math.ceil(ch)); }
            else if (v === 5) { ctx.fillStyle = 'rgba(13,148,136,0.72)'; ctx.fillRect(ox + c * cw, oy + r * ch, Math.ceil(cw), Math.ceil(ch)); }
            else if (v === 6) { ctx.fillStyle = '#38bdf8'; ctx.fillRect(ox + c * cw, oy + r * ch, Math.ceil(cw), Math.ceil(ch)); }
          }
        }
        const _apMod2 = window.STIAreasProtegidas;
        const nAp2 = (_gCtx && _apMod2 && _apMod2.renderOverlay)
          ? (_apMod2.renderOverlay(ctx, ox, oy, mapW, mapH, _gCtx, { forceShow: true, clean: true, drawLabels: true }) || 0) : 0;
        ctx.fillStyle = '#bae6fd';
        ctx.font = '600 10.5px system-ui, sans-serif';
        ctx.fillText(_gCtx ? `Conservación + Hídrica (${_gCtx.nombre}) · SIDAP intersectado: ${nAp2}` : '🛡️ Carga una cuenca real o GeoJSON con bosques/ríos para ver conservación.', ox + 14, oy + 22);
        ctx.restore();
      }
    } else if (stiView === 'urbano') {
      ctx.save();
      ctx.fillStyle = '#060d1a';
      ctx.fillRect(ox, oy, mapW, mapH);
      ctx.restore();
      const _bmUrb = !!(_bm && _bm.draw && _bm.draw(ctx, _bmTarget, ox, oy, mapW, mapH, { Supa }));
      if (_abCur) {
        ctx.save();
        if (Supa.clipToBasin && Supa.clipToBasin(ctx, ox, oy, mapW, mapH)) {
          ctx.fillStyle = _bmUrb ? `rgba(11, 22, 41, ${(0.10 + 0.42 * _bmAlpha).toFixed(2)})` : '#0b1629';
          ctx.fillRect(ox, oy, mapW, mapH);
        }
        ctx.restore();
        const _ovUrb = { drenaje: false, cabeceras: true, centros: true, bocatomas: false };
        window._stiOverlayVisOverride = _ovUrb;
        try {
          if (Supa.renderOverlayLayers) Supa.renderOverlayLayers(ctx, ox, oy, mapW, mapH, _ovUrb);
        } finally {
          window._stiOverlayVisOverride = null;
        }
        if (window.STIDemografia && window.STIDemografia.renderUrbanSeeds) {
          window.STIDemografia.renderUrbanSeeds(ctx, ox, oy, mapW, mapH, true);
        }
        const nCoral = (window.STIDemografia && window.STIDemografia.getNewUrbanCount)
          ? window.STIDemografia.getNewUrbanCount() : 0;
        Supa.renderContour(ctx, ox, oy, mapW, mapH);
        const lyrs = (Supa.getActiveLayers && Supa.getActiveLayers()) || {};
        const nCab = Array.isArray(lyrs.cabeceras_municipales) ? lyrs.cabeceras_municipales.length : 0;
        const nCp = Array.isArray(lyrs.centros_poblados) ? lyrs.centros_poblados.length : 0;
        let _inC = 0;
        for (let rr = 0; rr < SROWS; rr++) for (let cc = 0; cc < SCOLS; cc++) if (stiGrid[rr] && stiGrid[rr][cc] !== -2) _inC++;
        const _coralHa = Math.round(nCoral * ((Number(_abCur.area_km2) || 50) * 100) / Math.max(1, _inC));
        _drawThemedLegend([
          { fill: 'rgba(244,63,94,0.58)', stroke: '#fecdd3', text: `Cabeceras (${nCab})` },
          { fill: 'rgba(250,204,21,0.60)', stroke: '#fef08a', text: `C. poblados (${nCp})` },
          { fill: 'rgba(255,107,74,0.80)', stroke: '#ffedd5', text: `Expansión coral (+${nCoral} · ${_coralHa.toLocaleString('es-CO')} ha)` }
        ]);
      } else {
        ctx.save();
        let nU = 0;
        ctx.fillStyle = 'rgba(255, 107, 74, 0.78)';
        for (let rr = 0; rr < SROWS; rr++) {
          for (let cc = 0; cc < SCOLS; cc++) {
            if (stiGrid[rr] && stiGrid[rr][cc] === 7) { ctx.fillRect(ox + cc * cw, oy + rr * ch, cw, ch); nU++; }
          }
        }
        ctx.fillStyle = '#cbd5e1';
        ctx.font = '600 11.5px system-ui, sans-serif';
        ctx.fillText(`🏙️ Áreas urbanas (${nU} celdas). Huella urbana y expansión simulada en coral sobre el territorio activo.`, ox + 20, oy + 32);
        ctx.restore();
      }
    } else if (_abCur) {
      if (Supa.renderOverlayLayers) Supa.renderOverlayLayers(ctx, ox, oy, mapW, mapH);
      if (window.STIAreasProtegidas && window.STIAreasProtegidas.renderOverlay) window.STIAreasProtegidas.renderOverlay(ctx, ox, oy, mapW, mapH);
      Supa.renderContour(ctx, ox, oy, mapW, mapH);
    }
    // [v7.2.7] Contorno vectorial del GeoJSON local activo
    if (!(Supa && Supa.getActiveBasin()) && window._stiCustomGeoContext && Array.isArray(window._stiCustomGeoContext.polys) && window._stiCustomGeoContext.viewport) {
      const _gc = window._stiCustomGeoContext;
      const _vp = _gc.viewport;
      const _toX = lon => ox + ((lon - _vp.vxMin) / _vp.spanX) * mapW;
      const _toY = lat => oy + ((_vp.vyMax - lat) / _vp.spanY) * mapH;
      ctx.save();
      ctx.beginPath();
      ctx.rect(ox, oy, mapW, mapH);
      ctx.clip();
      ctx.beginPath();
      for (const rings of _gc.polys) {
        if (!Array.isArray(rings)) continue;
        for (const ring of rings) {
          if (!ring || ring.length < 3) continue;
          for (let i = 0; i < ring.length; i++) {
            const gx = _toX(ring[i][0]), gy = _toY(ring[i][1]);
            if (i === 0) ctx.moveTo(gx, gy); else ctx.lineTo(gx, gy);
          }
          ctx.closePath();
        }
      }
      ctx.strokeStyle = 'rgba(226, 232, 240, 0.78)';
      ctx.lineWidth = 1.3;
      ctx.stroke();
      ctx.restore();
    }
    const _zv = window.STIZonasVerdes;
    if (_zv) {
      if (_zv.setCallbacks) _zv.setCallbacks(() => App.render(), () => updateLegend());
      const _zvGeom = (_abCur && customBasinPayload && customBasinPayload.feature && customBasinPayload.feature.geometry)
        ? customBasinPayload.feature.geometry : undefined;
      if (stiView === 'zonas_verdes' && _zv.renderView) {
        _zv.renderView(ctx, _bmTarget, ox, oy, mapW, mapH, { Supa, Basemap: _bm, alpha: _bmAlpha, geom: _zvGeom });
      } else if (_zv.renderOverlay) {
        _zv.renderOverlay(ctx, _bmTarget, ox, oy, mapW, mapH, {
          Supa,
          alpha: _bmDrawn ? _bmAlpha : 0.9,
          geom: _zvGeom,
          reserveBottom: (stiView === 'gee' || stiView === 'conservacion' || stiView === 'urbano') ? 28 : 0
        });
      }
    }
    if (_bm && _bm.drawTopOverlay) _bm.drawTopOverlay(ctx, _bmTarget, ox, oy, mapW, mapH, { Supa });
    // Pozos subterraneos reales RURH (AMVA + CORPOURABA + CORANTIOQUIA) en vista Acuifero + Pozos
    if (stiView === 'aquifer' && window.STICapasExt && window.STICapasExt.renderRealWells) {
      window.STICapasExt.renderRealWells(ctx, ox, oy, mapW, mapH);
    }

    // Capa superior de Hidrogeologia: conos de abatimiento, pozos profundos activos y HUD (encima de Hidrogeo)
    if (stiView === 'aquifer' && wells.length > 0) {
      ctx.save();
      if (Supa && Supa.getActiveBasin() && Supa.clipToBasin) {
        Supa.clipToBasin(ctx, ox, oy, mapW, mapH);
      }
      wells.forEach((w) => {
        const onAq = aqMask[w.r] && aqMask[w.r][w.c] === 1;
        if (!onAq) return;
        const wx = ox + (w.c + 0.5) * cw, wy = oy + (w.r + 0.5) * ch;
        const qW = w.qM3d || wellQDefault;
        const locDD = (dd && dd[w.r]) ? (dd[w.r][w.c] || 0) : 0;
        const stress = Math.min(1, locDD / Math.max(0.4, aqThick * 0.75));
        const radOuter = Math.max(22, Math.min(72, 18 + Math.sqrt(Math.max(20, qW)) * 1.55));
        const grad = ctx.createRadialGradient(wx, wy, 2, wx, wy, radOuter);
        if (stress > 0.55 || s.aqPct < 35) {
          grad.addColorStop(0, 'rgba(239, 68, 68, 0.88)');
          grad.addColorStop(0.42, 'rgba(249, 115, 22, 0.62)');
          grad.addColorStop(0.75, 'rgba(250, 204, 21, 0.34)');
          grad.addColorStop(1, 'rgba(250, 204, 21, 0.0)');
        } else {
          grad.addColorStop(0, 'rgba(249, 115, 22, 0.78)');
          grad.addColorStop(0.45, 'rgba(251, 191, 36, 0.48)');
          grad.addColorStop(1, 'rgba(251, 191, 36, 0.0)');
        }
        ctx.fillStyle = grad;
        ctx.beginPath(); ctx.arc(wx, wy, radOuter, 0, Math.PI * 2); ctx.fill();
        ctx.setLineDash([4, 3]);
        ctx.strokeStyle = stress > 0.55 ? 'rgba(254, 202, 202, 0.92)' : 'rgba(253, 224, 71, 0.85)';
        ctx.lineWidth = 1.4;
        ctx.beginPath(); ctx.arc(wx, wy, radOuter * 0.48, 0, Math.PI * 2); ctx.stroke();
        ctx.strokeStyle = 'rgba(253, 224, 71, 0.50)';
        ctx.beginPath(); ctx.arc(wx, wy, radOuter * 0.85, 0, Math.PI * 2); ctx.stroke();
        ctx.setLineDash([]);
      });
      ctx.restore();
    }

    wells.forEach((w, idx) => {
      const wx = ox + (w.c + 0.5) * cw, wy = oy + (w.r + 0.5) * ch;
      const onAq = aqMask[w.r] && aqMask[w.r][w.c] === 1;
      const locDD = (dd && dd[w.r]) ? (dd[w.r][w.c] || 0) : 0;
      const crit = locDD > aqThick * 0.65 || s.aqPct < 35;
      ctx.fillStyle = !onAq ? '#f87171' : (crit ? '#ef4444' : '#06b6d4');
      ctx.beginPath(); ctx.arc(wx, wy, stiView === 'aquifer' ? 6.5 : 5, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 2.0; ctx.stroke();
      ctx.fillStyle = '#ffffff'; ctx.beginPath(); ctx.arc(wx, wy, 2.2, 0, Math.PI * 2); ctx.fill();
      ctx.font = 'bold 9.5px monospace';
      ctx.fillStyle = '#020617';
      const wLbl = stiView === 'aquifer' ? `P${idx + 1} (${Math.round(w.qM3d || wellQDefault)} m3/d)` : `P${idx + 1}`;
      ctx.fillText(wLbl, Math.min(715, wx + 9), wy + 4);
      ctx.fillStyle = '#e0f2fe';
      ctx.fillText(wLbl, Math.min(714, wx + 8), wy + 3);
    });

    if (stiView === 'aquifer') {
      const hW = lastWellHydraulics || { actualExtractM3d: 0, maxDrawdown: 0, interferencePct: 0 };
      const rw = (window.STICapasExt && window.STICapasExt.getRealWellsSummary) ? window.STICapasExt.getRealWellsSummary() : null;
      const hasReal = !!(rw && (rw.total > 0 || rw.error));
      const bx = ox + 10, bw = 405, bh = hasReal ? 64 : 50, by = oy + mapH - (bh + 8);
      ctx.save();
      ctx.fillStyle = 'rgba(6, 14, 28, 0.90)';
      ctx.fillRect(bx, by, bw, bh);
      ctx.strokeStyle = s.aqPct < 35 || hW.maxDrawdown > aqThick * 0.55 ? '#ef4444' : '#38bdf8';
      ctx.lineWidth = 1.4;
      ctx.strokeRect(bx, by, bw, bh);
      ctx.fillStyle = '#7dd3fc';
      ctx.font = 'bold 10px system-ui';
      ctx.fillText(`Hidrogeologia · Freatico: -${s.waterTableDepth.toFixed(1)} m · Sat: ${s.aqPct.toFixed(0)}%`, bx + 8, by + 15);
      ctx.fillStyle = '#e2e8f0';
      ctx.font = '9.5px system-ui';
      if (wells.length > 0) {
        ctx.fillText(`Simulados: ${wells.length} · Bombeo: ${Math.round(hW.actualExtractM3d)} m3/d · Abat. max: ${hW.maxDrawdown.toFixed(2)} m · Interf: ${hW.interferencePct.toFixed(0)}%`, bx + 8, by + 30);
      } else {
        ctx.fillText('Turquesa: recarga aluvial · Azul: acuifero libre · + Ubicar Pozo (Acuif.)', bx + 8, by + 30);
      }
      if (hasReal) {
        if (rw.total > 0) {
          const autLabel = (k) => {
            if (k.includes('AMVA')) return 'Morado: AMVA';
            if (k.includes('CORPOURABA')) return 'Naranja: Corpouraba';
            if (k.includes('CORANTIOQUIA')) return 'Cian: Corant.';
            return `Verde: ${k}`;
          };
          const autParts = Object.entries(rw.by_aut || {})
            .sort((a, b) => b[1] - a[1])
            .map(([k, v]) => `${autLabel(k)} (${v})`)
            .join(' · ');
          ctx.fillStyle = '#d8b4fe';
          ctx.font = 'bold 9.5px system-ui';
          ctx.fillText(`Pozos reales RURH: ${rw.vigentes} vig. (${rw.total} tot.) · Q=${rw.q_lps.toFixed(1)} L/s`, bx + 8, by + 44);
          ctx.fillStyle = '#cbd5e1';
          ctx.font = '9px system-ui';
          ctx.fillText(autParts || 'Sin pozos vigentes en la cuenca', bx + 8, by + 57);
        } else {
          ctx.fillStyle = '#fca5a5';
          ctx.font = '9px system-ui';
          ctx.fillText(`Pozos RURH: ${rw.error}`, bx + 8, by + 44);
        }
      } else {
        ctx.fillStyle = '#fbbf24';
        ctx.fillText('Sin pozos simulados aun: pestana Acuif. -> + Ubicar Pozo y clic en mapa', bx + 8, by + 43);
      }
      ctx.restore();
    }

    // Perfiles Multicapa Interactivos (v5.5)
    if (Profiles) {
      const tf = ctx.getTransform ? ctx.getTransform() : { a: 1, d: 1 };
      const lw = ctx.canvas.width / (tf.a || 1);
      const lh = ctx.canvas.height / (tf.d || 1);
      profileCanvasBox = { ox, oy, mapW, mapH, lw, lh };
      bindProfileCanvas(ctx.canvas);
      const pState = getProfileState();
      Profiles.renderOverlay(ctx, ox, oy, mapW, mapH, pState);
      if (Profiles.hasProfile()) {
        const profY = oy + mapH + 10;
        const profH = Math.max(78, lh - profY - 6);
        Profiles.renderProfilePanel(ctx, ox, profY, mapW, profH, pState);
        return;
      }
    }

    // Perfil Longitudinal

    const py = 438, ph = 80, px = 42, pw = 736;
    ctx.fillStyle = '#08101f'; ctx.fillRect(6, py - 4, 780, ph + 10);
    ctx.strokeStyle = '#243758'; ctx.strokeRect(6, py - 4, 780, ph + 10);

    const lp = (realBioMeta && realBioMeta.longProfile && realBioMeta.longProfile.elevs.length >= 2)
      ? realBioMeta.longProfile : null;
    const profArr = lp ? lp.elevs : profileElev;
    const pMinZ = Math.min(...profArr), pMaxZ = Math.max(pMinZ + 80, ...profArr);

    ctx.fillStyle = '#93a7c6'; ctx.font = '9.5px monospace';
    ctx.fillText(`${pMaxZ}m`, 8, py + 10);
    ctx.fillText(`${Math.round((pMaxZ + pMinZ) / 2)}m`, 8, py + ph * 0.5 + 3);
    ctx.fillText(`${pMinZ}m`, 8, py + ph - 2);
    const lenKm = (lp && lp.lenKm) ? lp.lenKm.toFixed(0) : (15 * Math.sqrt(areaRatio())).toFixed(0);
    const srcTag = realBioMeta ? `Cauce Principal DEM (Cabecera→Desemb.) · PPAM ${Math.round(clim.annualRainMm)}mm/a` : clim.ensoLabel;
    ctx.fillText(`Perfil (${lenKm} km) · ${srcTag} · N.Freático -${s.waterTableDepth.toFixed(1)}m · PM2.5: ${s.mob.pm25UgM3.toFixed(1)} µg/m³`, px + 6, py + 10);

    ctx.beginPath();
    for (let i = 0; i < profArr.length; i++) {
      const x = px + (i / Math.max(1, profArr.length - 1)) * pw;
      const y = py + ph - ((profArr[i] - pMinZ) / (pMaxZ - pMinZ)) * (ph - 16) - 4;
      if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    }
    ctx.strokeStyle = '#38bdf8'; ctx.lineWidth = 2.2; ctx.stroke();

    const findProfIdx = pt => {
      if (!lp) return pt.c;
      let bestI = 0, bestD = Infinity;
      for (let i = 0; i < lp.points.length; i++) {
        const d = (lp.points[i].r - pt.r) ** 2 + (lp.points[i].c - pt.c) ** 2;
        if (d < bestD) { bestD = d; bestI = i; }
      }
      return bestI;
    };

    const pins = [];
    if (bocatoma && bocatoma.active && bocatoma.userPlaced) pins.push({ idx: findProfIdx(bocatoma), col: '#3b82f6', txt: 'Bocatoma' });
    if (bridge && bridge.active && bridge.userPlaced)       pins.push({ idx: findProfIdx(bridge),   col: '#ef4444', txt: 'Puente' });
    if (embalse && embalse.active && !(Supa && Supa.getActiveBasin())) pins.push({ idx: findProfIdx(embalse), col: '#0ea5e9', txt: 'Embalse' });
    pins.forEach(p => {
      const i = Math.max(0, Math.min(profArr.length - 1, p.idx));
      const x = px + (i / Math.max(1, profArr.length - 1)) * pw;
      const y = py + ph - ((profArr[i] - pMinZ) / Math.max(1, pMaxZ - pMinZ)) * (ph - 16) - 4;
      ctx.fillStyle = p.col; ctx.beginPath(); ctx.arc(x, y, 4, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#e2e8f0'; ctx.fillText(`${p.txt} (${profArr[i]}m)`, Math.min(680, x + 5), y - 4);
    });

    const clk = document.getElementById('stiClockBadge');
    if (clk) clk.textContent = `Año ${Math.floor(monthIndex / 12)} · ${MONTHS[monthIndex % 12]} · ${clim.ensoLabel}`;

    const hBox = document.getElementById('stiHoldridgeBox');
    if (hBox) {
      const zMid = realBioMeta ? realBioMeta.meanElevM : Math.round((maxZ + minZ) / 2);
      const topCob = (realBioMeta && realBioMeta.clcBreakdown.length)
        ? `<br/><span style="color:#7dd3fc;">Cob2026:</span> ${realBioMeta.clcBreakdown.slice(0, 3).map(k => `${k.name} (${k.pct.toFixed(0)}%)`).join(' · ')}`
        : '';
      hBox.innerHTML = `
        <strong>Zonas de Vida (Holdridge · ${Math.round(clim.annualRainMm)} mm/año):</strong><br/>
        • Baja (${minZ}m · ${clim.tLow.toFixed(1)}°C): <strong>${classifyHoldridge(clim.tLow, clim.annualRainMm)}</strong><br/>
        • Media (${zMid}m · ${clim.tMid.toFixed(1)}°C): <strong>${classifyHoldridge(clim.tMid, clim.annualRainMm)}</strong><br/>
        • Alta (${maxZ}m · ${clim.tHigh.toFixed(1)}°C): <strong>${classifyHoldridge(clim.tHigh, clim.annualRainMm)}</strong>${topCob}
      `;
    }

    const narr = document.getElementById('stiNarrativeBox');
    if (narr) {
      narr.innerHTML = IT.buildNarrative(Math.floor(monthIndex / 12), infraCfg, s.wt, s.mob, s.embRes, s.limiting);
    }

    updateWellStatsUI();
    updateInfraSummaryUI();
  }

  // ================= DECK DE 4 GRÁFICAS MULTIVARIABLES =================
  function renderMultiCharts() {
    const drawMini = (id, seriesList, ghostList = [], opts = {}) => {
      const cv = document.getElementById(id);
      if (!cv) return;
      const card = cv.closest('.mini-chart-card');
      const isZoomed = Boolean(card && (card.classList.contains('panel-zoomed') || card.classList.contains('panel-fullscreen')));
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const cssW = isZoomed ? Math.max(540, Math.round(cv.clientWidth || 720)) : Math.max(300, Math.round(cv.clientWidth || 380));
      const cssH = isZoomed ? Math.max(260, Math.round(cv.clientHeight || 360)) : 118;

      if (cv.width !== Math.round(cssW * dpr) || cv.height !== Math.round(cssH * dpr)) {
        cv.width = Math.round(cssW * dpr);
        cv.height = Math.round(cssH * dpr);
      }

      const c = cv.getContext('2d');
      c.save();
      c.setTransform(dpr, 0, 0, dpr, 0, 0);
      const w = cssW, h = cssH;

      c.fillStyle = isZoomed ? '#071122' : '#081224';
      c.fillRect(0, 0, w, h);

      const padL = isZoomed ? 56 : 34;
      const padR = isZoomed ? 22 : 10;
      const padT = isZoomed ? 34 : 20;
      const padB = isZoomed ? 28 : 14;
      const pw = Math.max(40, w - padL - padR);
      const ph = Math.max(30, h - padT - padB);

      const yFmt = opts.yFmt || (t => `${Math.round(t * 100)}%`);
      const ticks = isZoomed ? [0, 0.25, 0.5, 0.75, 1] : [0, 0.5, 1];
      c.font = isZoomed ? '600 11.5px system-ui' : '600 8.8px system-ui';
      c.textAlign = 'right';
      c.textBaseline = 'middle';
      ticks.forEach(t => {
        const y = padT + ph * (1 - t);
        c.strokeStyle = t === 0 ? 'rgba(148, 163, 184, 0.35)' : 'rgba(148, 163, 184, 0.16)';
        c.lineWidth = 1;
        c.beginPath(); c.moveTo(padL, y); c.lineTo(padL + pw, y); c.stroke();
        c.fillStyle = isZoomed ? '#cbd5e1' : '#94a3b8';
        c.fillText(yFmt(t), padL - 5, y);
      });

      const maxYr = Math.max(1, Math.floor(monthIndex / 12));
      if (isZoomed) {
        c.textAlign = 'center';
        c.textBaseline = 'top';
        const stepsX = Math.min(6, Math.max(2, maxYr));
        for (let i = 0; i <= stepsX; i++) {
          const frac = i / stepsX;
          const x = padL + frac * pw;
          c.strokeStyle = 'rgba(148, 163, 184, 0.12)';
          c.beginPath(); c.moveTo(x, padT); c.lineTo(x, padT + ph); c.stroke();
          c.fillStyle = '#94a3b8';
          c.fillText(`Año ${Math.round(frac * maxYr)}`, x, padT + ph + 7);
        }
      } else {
        c.textAlign = 'left'; c.textBaseline = 'top'; c.fillStyle = '#64748b'; c.font = '8.5px system-ui';
        c.fillText('A0', padL, padT + ph + 2);
        c.textAlign = 'right';
        c.fillText(`A${Math.floor(monthIndex / 12)}`, padL + pw, padT + ph + 2);
      }

      const plotSeries = (vals, color, fill, dashed) => {
        if (!vals || !vals.length) return;
        const m = vals.length;
        c.save();
        c.beginPath();
        for (let i = 0; i < m; i++) {
          const v = Math.max(0, Math.min(1.02, Number(vals[i]) || 0));
          const x = padL + (m === 1 ? 0 : (i / (m - 1)) * pw);
          const y = padT + ph * (1 - Math.min(1, v));
          if (i === 0) c.moveTo(x, y);
          else c.lineTo(x, y);
        }
        if (dashed) c.setLineDash(isZoomed ? [6, 5] : [4, 3]);
        c.strokeStyle = color;
        c.lineWidth = isZoomed ? (dashed ? 2.2 : 2.9) : (dashed ? 1.4 : 1.9);
        c.lineJoin = 'round';
        c.stroke();
        c.setLineDash([]);

        if (fill && m > 1) {
          c.lineTo(padL + pw, padT + ph);
          c.lineTo(padL, padT + ph);
          c.closePath();
          const grad = c.createLinearGradient(0, padT, 0, padT + ph);
          grad.addColorStop(0, color + '38');
          grad.addColorStop(1, color + '04');
          c.fillStyle = grad;
          c.fill();
        }
        const lastV = Math.max(0, Math.min(1, Number(vals[m - 1]) || 0));
        const lx = padL + (m === 1 ? 0 : pw);
        const ly = padT + ph * (1 - lastV);
        c.beginPath();
        c.arc(lx, ly, isZoomed ? 4.2 : 2.5, 0, Math.PI * 2);
        c.fillStyle = color;
        c.fill();
        c.restore();
      };

      ghostList.forEach(g => plotSeries(g.vals, g.color, false, true));
      seriesList.forEach(sr => plotSeries(sr.vals, sr.color, !!sr.fill, false));

      const legItems = [
        ...seriesList.map(sr => ({ name: sr.label || '', color: sr.color, dashed: false })),
        ...ghostList.map(g => ({ name: g.label || 'Congelado A', color: g.color, dashed: true }))
      ].filter(x => x.name);

      let lx = padL;
      const ly = isZoomed ? 16 : 9;
      c.font = isZoomed ? '600 11.5px system-ui' : '600 8.8px system-ui';
      c.textAlign = 'left';
      c.textBaseline = 'middle';
      legItems.forEach(it => {
        const sw = isZoomed ? 14 : 9;
        c.strokeStyle = it.color;
        c.lineWidth = isZoomed ? 3 : 2.2;
        if (it.dashed) c.setLineDash([3, 2]);
        c.beginPath(); c.moveTo(lx, ly); c.lineTo(lx + sw, ly); c.stroke();
        c.setLineDash([]);
        c.fillStyle = '#e2e8f0';
        c.fillText(it.name, lx + sw + 4, ly);
        lx += sw + 4 + c.measureText(it.name).width + (isZoomed ? 16 : 9);
      });

      c.restore();
    };

    const setTxt = (id, txt) => { const el = document.getElementById(id); if (el) el.textContent = txt; };

    const s = lastSnapshot;
    const maxW = Math.max(100, ...stiHistory.map(d => Math.max(d.waterSup, d.waterDem)));
    const peakP = Math.max(initPop * 1.15, ...stiHistory.map(d => d.pop));
    const maxP = Math.min(pMax * 1.05, Math.max(peakP * 1.35, 1000));

    drawMini('stiChartWater', [
      { vals: stiHistory.map(d => d.waterSup / maxW), color: '#38bdf8', fill: true, label: 'Oferta PTAP' },
      { vals: stiHistory.map(d => d.waterDem / maxW), color: '#f87171', label: 'Demanda' },
      { vals: stiHistory.map(d => d.aqPct / 100), color: '#34d399', label: 'Acuífero' }
    ], ghostHistory ? [{ vals: ghostHistory.map(d => d.waterCov / 100), color: '#fbbf24', label: 'Congelado A' }] : []);
    setTxt('lblWaterChart', `PTAP ${s.potableCoveragePct.toFixed(0)}% · Aq ${s.aqPct.toFixed(0)}%`);

    const popSeries = [{ vals: stiHistory.map(d => d.pop / maxP), color: '#38bdf8', fill: true, label: 'Población' }];
    if (pMax <= maxP * 1.02) popSeries.push({ vals: stiHistory.map(() => pMax / maxP), color: '#fbbf24', label: 'Techo Pmax' });
    drawMini('stiChartPop', popSeries, ghostHistory ? [{ vals: ghostHistory.map(d => d.pop / maxP), color: '#fde68a', label: 'Congelado A' }] : [], {
      yFmt: t => fmtNum(t * maxP)
    });
    setTxt('lblPopChart', `${fmtNum(s.totalPop)} / ${fmtNum(pMax)}`);

    drawMini('stiChartFood', [
      { vals: stiHistory.map(d => d.maize / 100), color: '#facc15', fill: true, label: 'Maíz' },
      { vals: stiHistory.map(d => d.bean / 100), color: '#84cc16', label: 'Fríjol' }
    ], ghostHistory ? [{ vals: ghostHistory.map(d => d.bean / 100), color: '#fde68a', label: 'Congelado A' }] : []);
    setTxt('lblFoodChart', `M ${s.maizeCov.toFixed(0)}% · F ${s.beanCov.toFixed(0)}%`);

    drawMini('stiChartHealth', [
      { vals: stiHistory.map(d => d.isti / 100), color: '#34d399', fill: true, label: 'ISTI' },
      { vals: stiHistory.map(d => d.forest / 100), color: '#22c55e', label: 'Bosque' },
      { vals: stiHistory.map(d => d.coal / 100), color: '#94a3b8', label: 'Energía' },
      { vals: stiHistory.map(d => d.landfill / 100), color: '#e879f9', label: 'Relleno' }
    ], ghostHistory ? [{ vals: ghostHistory.map(d => d.isti / 100), color: '#fde68a', label: 'Congelado A' }] : []);
    setTxt('lblHealthChart', `ISTI ${s.isti.toFixed(0)} · B ${s.forestPct.toFixed(0)}%`);
  }
  window.STIRenderCharts = renderMultiCharts;

  // ================= PIRÁMIDE ETARIA, BARRIL LIEBIG Y LLUVIA REAL =================
  function renderPyramid() {
    const cv = document.getElementById('pyramidCanvas');
    if (!cv) return;
    const c = cv.getContext('2d');
    const w = cv.width, h = cv.height;
    c.clearRect(0, 0, w, h);

    const sub = document.getElementById('pyramidSub');
    if (officialPyr) {
      const g21 = getAgeGroups21(officialPyr), rM = initGroups21M || g21.male, rF = initGroups21F || g21.female;
      const maxV = Math.max(1, ...g21.male, ...g21.female, ...rM, ...rF);
      const midX = w / 2, gap = 21, barW = w * 0.33, top = 16, rowH = (h - top - 3) / 21;
      const mP = g21.totalPop > 0 ? ((g21.totalM / g21.totalPop) * 100).toFixed(1) : '50.0';
      const fP = g21.totalPop > 0 ? ((g21.totalF / g21.totalPop) * 100).toFixed(1) : '50.0';
      if (sub) {
        sub.textContent = `Año ${Math.floor(monthIndex / 12)} · ${fmtNum(g21.totalPop)} hab · ${officialPyr.inherited ? 'Heredada 21g' : 'DANE 21g'}`;
        sub.style.color = officialPyr.inherited ? '#fcd34d' : '#6ee7b7';
        sub.title = officialPyr.inherited
          ? `Pirámide 2026 heredada proporcionalmente del correg. ${officialPyr.corregPadre || ''} (21g · H ${mP}% / M ${fP}%)`
          : `Pirámide oficial DANE/Alcaldía 2026 (21g · H ${mP}% / M ${fP}%)`;
      }
      c.font = 'bold 9px system-ui';
      c.fillStyle = '#38bdf8'; c.textAlign = 'right'; c.fillText(`← HOM ${mP}%`, midX - gap, 11);
      c.fillStyle = '#34d399'; c.textAlign = 'left';  c.fillText(`MUJ ${fP}% →`, midX + gap, 11);
      const showAll = rowH >= 10; c.font = '7.5px monospace'; c.textBaseline = 'middle';
      pyrHitboxes = [];
      for (let b = 0; b < 21; b++) {
        const y = top + (20 - b) * rowH, bh = Math.max(2, rowH - (showAll ? 1.8 : 1.4)), cy = y + bh / 2;
        const mw = (g21.male[b] / maxV) * barW, fw = (g21.female[b] / maxV) * barW;
        const isHov = (hoverPyrIdx === b);
        if (isHov) { c.fillStyle = 'rgba(125,211,252,0.14)'; c.fillRect(4, y - 0.5, w - 8, bh + 1); }
        c.fillStyle = isHov ? '#38bdf8' : '#0284c7'; c.fillRect(midX - gap - mw, y, mw, bh);
        c.fillStyle = isHov ? '#34d399' : '#10b981'; c.fillRect(midX + gap, y, fw, bh);
        pyrHitboxes.push({ idx: b, y1: y - 0.5, y2: y + rowH, x1: 4, x2: w - 4, label: officialPyr.labels[b], male: g21.male[b], female: g21.female[b], totalPop: g21.totalPop, initTot: rM[b] + rF[b], mode: officialPyr.inherited ? 'Heredada 21g' : 'DANE 21g' });
        if (monthIndex > 0) {
          const rmw = (rM[b] / maxV) * barW, rfw = (rF[b] / maxV) * barW;
          c.strokeStyle = 'rgba(251,191,36,0.75)'; c.setLineDash([2, 2]); c.lineWidth = 0.9;
          c.strokeRect(midX - gap - rmw, y, rmw, bh); c.strokeRect(midX + gap, y, rfw, bh); c.setLineDash([]);
        }
        if (showAll || b % 2 === 0) {
          c.fillStyle = '#cbd5e1'; c.textAlign = 'center'; c.fillText(officialPyr.labels[b], midX, cy);
          const rp = g21.totalPop > 0 ? (g21.totals[b] / g21.totalPop) * 100 : 0;
          c.fillStyle = '#93a7c6'; c.textAlign = 'left'; c.fillText(rp >= 10 ? `${rp.toFixed(0)}%` : `${rp.toFixed(1)}%`, midX + gap + 3 + fw, cy);
        }
      }
      c.textBaseline = 'alphabetic'; return;
    }
    if (sub) { sub.style.color = 'var(--accent-2)'; sub.title = ''; }
    const { male, female, totals, totalPop } = getAgeGroups();
    const maxVal = Math.max(10, ...male, ...female, ...initGroups.map(v => v * 0.55));
    const midX = w / 2, barW = w * 0.30, rowH = (h - 24) / 10;
    if (sub) sub.textContent = `Año ${Math.floor(monthIndex / 12)} · ${fmtNum(totalPop)} hab`;

    c.font = 'bold 9.5px system-ui';
    c.fillStyle = '#38bdf8'; c.textAlign = 'right'; c.fillText('← HOM', midX - 24, 12);
    c.fillStyle = '#34d399'; c.textAlign = 'left';  c.fillText('MUJ →', midX + 24, 12);

    pyrHitboxes = [];
    for (let g = 0; g < 10; g++) {
      const y = 18 + (9 - g) * rowH, bh = rowH - 3.5;
      const mw = (male[g] / maxVal) * barW, fw = (female[g] / maxVal) * barW;
      const isHov = (hoverPyrIdx === g);
      if (isHov) { c.fillStyle = 'rgba(125,211,252,0.14)'; c.fillRect(4, y - 1, w - 8, bh + 2); }
      c.fillStyle = isHov ? '#38bdf8' : '#0284c7'; c.fillRect(midX - 20 - mw, y, mw, bh);
      c.fillStyle = isHov ? '#34d399' : '#10b981'; c.fillRect(midX + 20, y, fw, bh);
      pyrHitboxes.push({ idx: g, y1: y - 1, y2: y + rowH, x1: 4, x2: w - 4, label: AGE_LABELS[g], male: male[g], female: female[g], totalPop, initTot: initGroups[g], mode: '10 grupos' });

      const ih = (initGroups[g] * 0.5 / maxVal) * barW;
      c.strokeStyle = 'rgba(251,191,36,0.7)'; c.setLineDash([2, 2]); c.lineWidth = 1;
      c.strokeRect(midX - 20 - ih, y, ih, bh); c.strokeRect(midX + 20, y, ih, bh);
      c.setLineDash([]);

      c.fillStyle = '#cbd5e1'; c.font = '8.5px monospace'; c.textAlign = 'center';
      c.fillText(AGE_LABELS[g], midX, y + bh - 2.5);
      const pct = totalPop > 0 ? ((totals[g] / totalPop) * 100).toFixed(0) : '0';
      c.fillStyle = '#93a7c6'; c.textAlign = 'left';
      c.fillText(`${pct}%`, midX + 23 + fw, y + bh - 2.5);
    }
  }

  let pyrHitboxes = [], liebigHitboxes = [], hoverPyrIdx = -1, hoverLiebigIdx = -1, chartTipEl = null;
  function getChartTip() {
    if (chartTipEl) return chartTipEl;
    chartTipEl = document.createElement('div');
    chartTipEl.id = 'stiChartHoverTip';
    chartTipEl.style.cssText = 'position:fixed;z-index:100001;pointer-events:none;display:none;max-width:270px;background:rgba(11,20,38,0.96);color:#e2e8f0;border:1px solid #38bdf8;border-radius:8px;padding:7px 10px;box-shadow:0 10px 26px rgba(0,0,0,0.6);font-size:11px;line-height:1.42;backdrop-filter:blur(4px);';
    document.body.appendChild(chartTipEl);
    return chartTipEl;
  }
  function showChartTip(ev, html) {
    const el = getChartTip();
    el.innerHTML = html;
    el.style.display = 'block';
    const tw = el.offsetWidth || 220, th = el.offsetHeight || 84;
    let lx = ev.clientX + 12, ty = ev.clientY - th - 10;
    if (lx + tw > window.innerWidth - 10) lx = Math.max(10, ev.clientX - tw - 12);
    if (ty < 10) ty = Math.min(window.innerHeight - th - 10, ev.clientY + 14);
    el.style.left = `${lx}px`; el.style.top = `${ty}px`;
  }
  function hideChartTip() {
    if (chartTipEl) chartTipEl.style.display = 'none';
  }
  function canvasCoords(cv, ev) {
    const r = cv.getBoundingClientRect();
    if (!r.width || !r.height) return { x: -1, y: -1 };
    return { x: ((ev.clientX - r.left) / r.width) * cv.width, y: ((ev.clientY - r.top) / r.height) * cv.height };
  }
  function bindChartHover() {
    const pCv = document.getElementById('pyramidCanvas');
    if (pCv && !pCv._stiHoverBound) {
      pCv._stiHoverBound = true;
      pCv.addEventListener('mousemove', ev => {
        const pt = canvasCoords(pCv, ev);
        const hit = pyrHitboxes.find(b => pt.x >= b.x1 && pt.x <= b.x2 && pt.y >= b.y1 && pt.y <= b.y2);
        if (!hit) {
          pCv.style.cursor = '';
          if (hoverPyrIdx !== -1) { hoverPyrIdx = -1; renderPyramid(); }
          hideChartTip(); return;
        }
        pCv.style.cursor = 'crosshair';
        if (hoverPyrIdx !== hit.idx) { hoverPyrIdx = hit.idx; renderPyramid(); }
        const tot = hit.male + hit.female;
        const pctT = hit.totalPop > 0 ? ((tot / hit.totalPop) * 100).toFixed(1) : '0.0';
        const pctM = hit.totalPop > 0 ? ((hit.male / hit.totalPop) * 100).toFixed(1) : '0.0';
        const pctF = hit.totalPop > 0 ? ((hit.female / hit.totalPop) * 100).toFixed(1) : '0.0';
        let deltaHtml = '';
        if (monthIndex > 0 && Number.isFinite(hit.initTot)) {
          const diff = Math.round(tot - hit.initTot);
          const sgn = diff >= 0 ? '+' : '';
          deltaHtml = `<div style="color:#fbbf24;font-size:10px;margin-top:3px;border-top:1px solid rgba(148,163,184,0.2);padding-top:2px;">Vs. Año 0: ${sgn}${fmtNum(diff)} hab (base ${fmtNum(Math.round(hit.initTot))})</div>`;
        }
        showChartTip(ev, `<strong style="color:#7dd3fc;display:block;margin-bottom:2px;">Cohorte ${hit.label} años (${hit.mode})</strong>` +
          `<div><span style="color:#38bdf8;">■ Hombres:</span> <b>${fmtNum(Math.round(hit.male))}</b> (${pctM}%)</div>` +
          `<div><span style="color:#34d399;">■ Mujeres:</span> <b>${fmtNum(Math.round(hit.female))}</b> (${pctF}%)</div>` +
          `<div style="color:#e2e8f0;margin-top:2px;">Total franja: <b>${fmtNum(Math.round(tot))}</b> (<b>${pctT}%</b>)</div>${deltaHtml}`);
      });
      pCv.addEventListener('mouseleave', () => {
        pCv.style.cursor = '';
        if (hoverPyrIdx !== -1) { hoverPyrIdx = -1; renderPyramid(); }
        hideChartTip();
      });
    }
    const lCv = document.getElementById('liebigCanvas');
    if (lCv && !lCv._stiHoverBound) {
      lCv._stiHoverBound = true;
      lCv.addEventListener('mousemove', ev => {
        const pt = canvasCoords(lCv, ev);
        const hit = liebigHitboxes.find(b => pt.x >= b.x1 && pt.x <= b.x2 && pt.y >= b.y1 && pt.y <= b.y2);
        if (!hit) {
          lCv.style.cursor = '';
          if (hoverLiebigIdx !== -1) { hoverLiebigIdx = -1; renderLiebigBarrel(); }
          hideChartTip(); return;
        }
        lCv.style.cursor = 'crosshair';
        if (hoverLiebigIdx !== hit.idx) { hoverLiebigIdx = hit.idx; renderLiebigBarrel(); }
        const stTag = hit.isLimiting
          ? '<div style="color:#fca5a5;font-weight:700;margin-top:3px;">⚠ Duela limitante activa (fija nivel del barril)</div>'
          : (hit.val < 15 ? '<div style="color:#fca5a5;margin-top:3px;">⚠ Duela en ruptura (&lt;15%)</div>' : '');
        const thTxt = hit.thresh > 0 ? ` · Umbral ref.: ${hit.thresh}%` : '';
        showChartTip(ev, `<strong style="color:#7dd3fc;display:block;margin-bottom:2px;">${hit.label}</strong>` +
          `<div style="color:#94a3b8;font-size:10.2px;">Familia: <b style="color:${hit.color};">${hit.family}</b>${thTxt}</div>` +
          `<div style="margin-top:2px;">Nivel actual: <b style="color:#fff;font-size:12px;">${hit.val.toFixed(1)}%</b></div>${stTag}`);
      });
      lCv.addEventListener('mouseleave', () => {
        lCv.style.cursor = '';
        if (hoverLiebigIdx !== -1) { hoverLiebigIdx = -1; renderLiebigBarrel(); }
        hideChartTip();
      });
    }
  }

  function renderLiebigBarrel() {
    const cv = document.getElementById('liebigCanvas');
    if (!cv) return;
    const c = cv.getContext('2d');
    const w = cv.width, h = cv.height;
    c.clearRect(0, 0, w, h);

    const s = lastSnapshot, staves = s.staves, lim = s.limiting;
    const brLim = breachByStave[lim.id];
    const sub = document.getElementById('liebigSub');
    if (sub) sub.textContent = `Duela: ${lim.label} (${lim.val.toFixed(0)}%${brLim ? ` · A${brLim.year}` : ''})`;

    const padL = 6, padR = 6, topY = 30, botY = h - 46;
    const usableH = botY - topY, bw = (w - padL - padR) / staves.length;

    const waterY = botY - (lim.val / 100) * usableH;
    c.fillStyle = 'rgba(56, 189, 248, 0.14)';
    c.fillRect(padL, waterY, w - padL - padR, botY - waterY);

    const famColor = f => {
      if (f === 'Natural') return '#10b981';
      if (f === 'Infraestructura') return '#38bdf8';
      if (f === 'Tecnología') return '#f59e0b';
      return '#a855f7';
    };

    liebigHitboxes = [];
    staves.forEach((st, i) => {
      const x = padL + i * bw + 1.5, barW = Math.max(4, bw - 3);
      const barH = Math.max(4, (st.val / 100) * usableH), y = botY - barH;
      const isShort = st.id === lim.id, isHov = (hoverLiebigIdx === i);
      const col = isShort ? '#ef4444' : famColor(st.family);
      liebigHitboxes.push({ idx: i, x1: x - 1, x2: x + barW + 1, y1: topY - 8, y2: h - 2, label: st.label, family: st.family, val: st.val, thresh: Number(st.thresh) || 0, isLimiting: isShort, color: col });

      c.fillStyle = isHov ? 'rgba(56, 189, 248, 0.22)' : 'rgba(30, 41, 59, 0.7)'; c.fillRect(x, topY, barW, usableH);
      c.fillStyle = col; c.fillRect(x, y, barW, barH);
      if (isHov) { c.strokeStyle = '#e0f2fe'; c.lineWidth = 1.2; c.strokeRect(x + 0.5, topY + 0.5, barW - 1, usableH - 1); }

      c.fillStyle = isShort ? '#fca5a5' : '#e2e8f0';
      c.font = 'bold 7.2px monospace'; c.textAlign = 'center';
      c.fillText(`${Math.round(st.val)}`, x + barW / 2, Math.max(24, y - 3));

      c.save();
      c.translate(x + barW / 2 + 2, botY + 5);
      c.rotate(Math.PI / 4);
      c.fillStyle = isShort ? '#fca5a5' : '#93a7c6';
      c.font = '7.5px system-ui'; c.textAlign = 'left';
      c.fillText(st.label.slice(0, 9), 0, 0);
      c.restore();
    });

    c.strokeStyle = '#ef4444'; c.setLineDash([4, 3]); c.lineWidth = 1.6;
    c.beginPath(); c.moveTo(padL, waterY); c.lineTo(w - padR, waterY); c.stroke();
    c.setLineDash([]);

    c.font = '8px system-ui'; c.textAlign = 'left';
    c.fillStyle = '#34d399'; c.fillText('■ Natural', 6, 11);
    c.fillStyle = '#38bdf8'; c.fillText('■ Infraest.', 64, 11);
    c.fillStyle = '#fbbf24'; c.fillText('■ Tecnol.', 128, 11);
    c.fillStyle = '#c084fc'; c.fillText('■ Social', 186, 11);
    bindChartHover();
  }

  function renderRainChart() {
    const cv = document.getElementById('stiRainCanvas');
    if (!cv) return;
    const c = cv.getContext('2d');
    const w = cv.width, h = cv.height;
    c.clearRect(0, 0, w, h);

    const clim = lastSnapshot.clim, curM = monthIndex % 12, bw = (w - 10) / 12;
    const rainScale = baseAnnualRainMm / 1065;
    const peakBase = Math.max(...BASE_RAIN_MM) * rainScale;
    const maxMm = Math.max(200, peakBase * Math.max(1.35, clim.rainMult * 1.15));

    const lbl = document.getElementById('stiAnnualRainVal');
    if (lbl) lbl.textContent = `${Math.round(clim.annualRainMm)} mm/año (${clim.ensoLabel})`;

    for (let m = 0; m < 12; m++) {
      const x = 5 + m * bw + 2, barW = bw - 4;
      const baseV = BASE_RAIN_MM[m] * rainScale;
      const val = baseV * clim.rainMult;
      const bh = Math.min(h - 18, (val / maxMm) * (h - 18));
      const baseH = Math.min(h - 18, (baseV / maxMm) * (h - 18));
      c.fillStyle = 'rgba(148,163,184,0.22)'; c.fillRect(x, h - 14 - baseH, barW, baseH);
      c.fillStyle = m === curM ? '#fbbf24' : '#38bdf8'; c.fillRect(x, h - 14 - bh, barW, bh);
      c.fillStyle = m === curM ? '#fde68a' : '#93a7c6'; c.font = '8px monospace'; c.textAlign = 'center';
      c.fillText(MONTHS[m][0], x + barW / 2, h - 3);
    }
  }

  // ================= KPIs SUPERIORES =================
  function renderKPIs() {
    const s = lastSnapshot;
    const kpiBar = document.getElementById('kpiBar');
    if (!kpiBar) return;
    const limCol = s.limiting.val < 50 ? '#f87171' : (s.limiting.val < 80 ? '#fbbf24' : '#34d399');
    const istiCol = s.isti >= 70 ? '#34d399' : (s.isti >= 45 ? '#fbbf24' : '#f87171');

    const limBreach = breachByStave[s.limiting.id];
    const limSub = `Cap. ${s.limiting.family} · ` + (limBreach ? `Superado Año ${limBreach.year} (${limBreach.month})` : 'Sin cruce de umbral');

    const firstTxt = firstLimit ? firstLimit.name : 'Sin superar aún';
    const firstSub = firstLimit
      ? `Año ${firstLimit.year} (${firstLimit.month}) · Cap. ${firstLimit.family}`
      : `Duela menor: ${s.limiting.label} (${s.limiting.val.toFixed(0)}%)`;

    kpiBar.innerHTML = `
      <div class="kpi">
        <div class="label">Tiempo · Arquetipo</div>
        <div class="value">Año ${Math.floor(monthIndex / 12)} · ${MONTHS[monthIndex % 12]}</div>
        <div class="sub">${s.mob.arch.label} · ${Math.round(s.clim.annualRainMm)} mm/a</div>
      </div>
      <div class="kpi">
        <div class="label">Población · DHS</div>
        <div class="value" style="color:#38bdf8">${fmtNum(s.totalPop)} <span style="color:#34d399;font-size:0.74rem;" title="Altura media requerida (${s.densMetrics.urbanFrac < 0.05 ? `rural s/APH ${(s.densMetrics.aphFrac*100).toFixed(0)}%` : `IO ${(s.densMetrics.ioFrac*100).toFixed(0)}%`}) · Sostenible s/APH: ${s.densMetrics.pisosSost.toFixed(1)} pisos · ${fmtNum(Math.round(s.densMetrics.viviendas))} viv. (${s.densMetrics.dhvSource})">· ${s.densMetrics.pisos.toFixed(1)} piso${s.densMetrics.pisos === 1 ? '' : 's'}</span></div>
        <div class="sub">DHS ${s.densMetrics.dhsHabHa.toFixed(1)} (act. ${s.densMetrics.curDens.toFixed(1)}) hab/ha · ${s.densMetrics.dhvNow.toFixed(1)} h/v · ${fmtNum(s.children08)} niños</div>
      </div>
      <div class="kpi">
        <div class="label">PTAP · Acuífero</div>
        <div class="value" style="color:${s.potableCoveragePct < 85 ? '#f87171' : '#34d399'}">${s.potableCoveragePct.toFixed(0)}% <span style="color:#93a7c6;font-size:0.74rem;">/ ${s.aqPct.toFixed(0)}%</span></div>
        <div class="sub">Freático -${s.waterTableDepth.toFixed(1)}m · Pozos: ${wells.length}</div>
      </div>
      <div class="kpi">
        <div class="label">ISTI · OD · Aire PM2.5</div>
        <div class="value" style="color:${istiCol}">${s.isti.toFixed(0)}/100 <span style="color:#93a7c6;font-size:0.74rem;">· ${s.odMgL.toFixed(1)}mg/L</span></div>
        <div class="sub">PM2.5 ${s.mob.pm25UgM3.toFixed(1)} µg/m³ · Bosq ${Math.round(s.forestHa)} ha</div>
      </div>
      <div class="kpi ${s.limiting.val < 70 ? 'alert-card' : 'ok-card'}">
        <div class="label">Factor Limitante (Liebig)</div>
        <div class="value" style="color:${limCol}">${s.limiting.label} (${s.limiting.val.toFixed(0)}%)</div>
        <div class="sub">${limSub}</div>
      </div>
      <div class="kpi ${firstLimit ? 'alert-card' : 'ok-card'}">
        <div class="label">1er Límite Superado</div>
        <div class="value" style="font-size:0.86rem; color:${firstLimit ? '#fca5a5' : '#34d399'}">${firstTxt}</div>
        <div class="sub">${firstSub}</div>
      </div>
    `;
  }

  // ================= INTERACCIÓN CON EL MAPA (INSPECTOR DEM + PPAM REAL) =================
  function handlePointer(px, py, isFirstClick) {
    const _cvP = App && App.ctx && App.ctx.canvas;
    if (_cvP && _cvP.width > 0 && _cvP.height > 0) { px *= 792 / _cvP.width; py *= 528 / _cvP.height; }
    const ox = 6, oy = 6, mapW = 780, mapH = 420;
    if (stiView === 'escuelas' && isFirstClick && window.STIViasEscuelas && window.STIViasEscuelas.handleCanvasClick) {
      if (window.STIViasEscuelas.handleCanvasClick(px, py, (Supa && Supa.getActiveBasin()) || window._stiCustomGeoContext || null, ox, oy, mapW, mapH)) return;
    }
    if (isFirstClick && window.STIZonasVerdes && window.STIZonasVerdes.handleCanvasClick) {
      if (window.STIZonasVerdes.handleCanvasClick(px, py, (Supa && Supa.getActiveBasin()) || window._stiCustomGeoContext || null, ox, oy, mapW, mapH, stiView)) return;
    }
    const c = Math.floor(((px - ox) / mapW) * SCOLS);
    const r = Math.floor(((py - oy) / mapH) * SROWS);
    if (r < 0 || r >= SROWS || c < 0 || c >= SCOLS) return;
    if (stiGrid[r][c] === -2) return;

    const info = document.getElementById('stiInspectBox');
    const setInfo = html => { if (info) info.innerHTML = html; };
    const cellZ = (realElevGrid && realElevGrid[r]) ? Math.round(realElevGrid[r][c]) : (profileElev[c] || 1500);
    const cellP = (realRainGrid && realRainGrid[r]) ? Math.round(realRainGrid[r][c]) : Math.round(baseAnnualRainMm);

    if (stiTool === 'bocatoma') {
      const hasRiverAtC = stiGrid.some(row => row[c] === 6);
      bocatoma = { c: Math.max(2, Math.min(SCOLS - 3, c)), r: hasRiverAtC ? riverRows[c] : r, active: true, userPlaced: true };
      const q = bocatomaBaseFlowM3s(bocatoma.c);
      setInfo(`<strong>Bocatoma ubicada</strong> en cota <strong>${cellZ} m</strong> (caudal medio base: <strong>${q.toFixed(3)} m³/s</strong>).`);
    } else if (stiTool === 'bridge') {
      const hasRiverAtC = stiGrid.some(row => row[c] === 6);
      bridge = { c: Math.max(2, Math.min(SCOLS - 3, c)), r: hasRiverAtC ? riverRows[c] : r, active: true };
      const tr = computeBridgeTravel();
      setInfo(`<strong>Puente ubicado</strong> en cota ${cellZ} m · Viaje parcela lejana: <strong>${Math.round(tr.minFoot)} min</strong> pie.`);
    } else if (stiTool === 'embalse') {
      if (!isFirstClick) return;
      if (embalse.active && Math.abs(embalse.c - c) < 5) {
        embalse.active = false; embalseM3 = 0;
        setInfo('<strong>Embalse removido.</strong>');
      } else {
        embalse = { c: Math.max(6, Math.min(SCOLS - 8, c)), r: riverRows[c] || r, active: true };
        embalseM3 = embalseCapM3 * 0.72;
        setInfo(`<strong>Embalse construido</strong> (${infraCfg.embalseUse}) en cota ${cellZ} m.`);
      }
    } else if (stiTool === 'well') {
      if (!isFirstClick) return;
      ensureRealBasinAquiferMask(stiGrid, aqMask, realElevGrid, riverRows, SCOLS, SROWS);
      const existing = wells.findIndex(w => Math.hypot(w.r - r, w.c - c) <= 2.2);
      if (existing !== -1) {
        wells.splice(existing, 1);
        setInfo(`<strong>Pozo removido.</strong> Pozos activos: ${wells.length}.`);
      } else {
        if (stiGrid[r] && stiGrid[r][c] !== -2) {
          for (let dr = -2; dr <= 2; dr++) {
            for (let dc = -2; dc <= 2; dc++) {
              const nr = r + dr, nc = c + dc;
              if (nr >= 0 && nr < SROWS && nc >= 0 && nc < SCOLS && stiGrid[nr][nc] !== -2 && aqMask[nr]) {
                aqMask[nr][nc] = 1;
              }
            }
          }
        }
        wells.push({ r, c, qM3d: wellQDefault });
        const onAq = aqMask[r] && aqMask[r][c] === 1;
        setInfo(onAq
          ? `<strong>Pozo P${wells.length} perforado</strong> sobre el acuifero (${wellQDefault} m3/d).`
          : `<strong>Pozo P${wells.length} fuera de la cuenca</strong> (celda seca).`);
      }
    } else if (stiTool === 'paint') {
      for (let dr = -brushRadius; dr <= brushRadius; dr++) {
        for (let dc = -brushRadius; dc <= brushRadius; dc++) {
          const nr = r + dr, nc = c + dc;
          if (nr < 0 || nr >= SROWS || nc < 0 || nc >= SCOLS) continue;
          if (stiGrid[nr][nc] === -2) continue;
          if (paintLayer === 'aq_add') aqMask[nr][nc] = 1;
          else {
            const code = Number(paintLayer);
            stiGrid[nr][nc] = code;
            if (code === 6) riverRows[nc] = nr;
            if (code === 8) school = { r: nr, c: nc };
            if (code === -1) aqMask[nr][nc] = 0;
          }
        }
      }
      if (monthIndex === 0) recalcInitialStocksFromMap();
    } else if (stiTool === 'inspect') {
      const aqTxt = aqMask[r][c] ? 'Sí (Acuífero libre)' : 'No';
      const ddVal = (lastWellHydraulics && lastWellHydraulics.drawdown) ? lastWellHydraulics.drawdown[r][c] : 0;
      const realHit = (Supa && Supa.inspectRealLayerAt) ? Supa.inspectRealLayerAt(px, py, ox, oy, mapW, mapH) : '';
      setInfo(`Celda (${c},${r}) · Cota: <strong>${cellZ} m</strong> · PPAM: <strong>${cellP} mm/a</strong> · Uso: <strong>${CELL_NAMES[stiGrid[r][c]]}</strong> · Acuífero: <strong>${aqTxt}</strong>${ddVal > 0.05 ? ` · Abatimiento: <strong>${ddVal.toFixed(2)} m</strong>` : ''}${realHit}.`);
    }

    lastSnapshot = evaluateSystem(getClimateState(monthIndex), false);
    updateWellStatsUI();
    App.render();
  }

  function updateLegend() {
    const hint = document.getElementById('canvasHint');
    if (hint) {
      const _abHint = Supa ? Supa.getActiveBasin() : null;
      const _lvSing = {
        depto: 'Departamento', region: 'Región', car: 'CAR', subregion: 'Subregión',
        territorial: 'Territorial CAR', mpio: 'Municipio',
        comuna_med: 'Comuna', correg_med: 'Corregimiento',
        barrio_med: 'Barrio', vereda_med: 'Vereda'
      };
      const _abLbl = _abHint ? (_lvSing[String(_abHint.nivel || '').toLowerCase()] || 'Cuenca') : '';
      const bInfo = _abHint
        ? ` · ${_abLbl} ${_abHint.nombre} (${activeCellCount} celdas)`
        : '';
      const bioInfo = realBioMeta
        ? ` · Biofísica real (${realBioMeta.cobSourceLabel || 'Cob25m'} + DEM ${realBioMeta.minElevM}–${realBioMeta.maxElevM}m + PPAM ${realBioMeta.meanRainMm}mm/a)`
        : ' · 18 coberturas + capa vectorial PTAP/PTAR y movilidad urbana';
      hint.textContent = `Mapa ${SCOLS}×${SROWS} (${fmtCellArea()}/celda)${bInfo}${bioInfo}.`;
    }
    const leg = document.getElementById('legendBox');
    if (leg) {
      if ((stiView === 'vias' || stiView === 'escuelas') && window.STIViasEscuelas && window.STIViasEscuelas.getLegendHTML) {
        leg.innerHTML = window.STIViasEscuelas.getLegendHTML(stiView);
        return;
      }
      if (stiView === 'zonas_verdes' && window.STIZonasVerdes && window.STIZonasVerdes.getLegendHTML) {
        leg.innerHTML = window.STIZonasVerdes.getLegendHTML((Supa && Supa.getActiveBasin()) || window._stiCustomGeoContext || null);
        if (window.STIZonasVerdes.bindLegendControls) window.STIZonasVerdes.bindLegendControls(leg);
        return;
      }
      if (stiView === 'gee' && Rasters && Rasters.renderGEELegendHTML) {
        leg.innerHTML = Rasters.renderGEELegendHTML(realBioMeta);
        return;
      }
      leg.innerHTML = `
        <span class="legend-item"><span class="swatch" style="background:#4d7c3f;"></span>Parcelas/Pastos</span>
        <span class="legend-item"><span class="swatch" style="background:#eab308;"></span>Maíz/Trans.</span>
        <span class="legend-item"><span class="swatch" style="background:#84cc16;"></span>Fríjol/Perm.</span>
        <span class="legend-item"><span class="swatch sw-urbano"></span>Urbano</span>
        <span class="legend-item"><span class="swatch" style="background:#09090b;"></span>Carbón</span>
        <span class="legend-item"><span class="swatch sw-colect"></span>Terr.Colect</span>
        <span class="legend-item"><span class="swatch sw-servid"></span>Servidumbres</span>
        <span class="legend-item"><span class="swatch" style="background:#ef4444;"></span>Puente</span>
        <span class="legend-item"><span class="swatch sw-recarga"></span>Z.Recarga</span>
        <span class="legend-item"><span class="swatch" style="background:#facc15;"></span>Parque</span>
        <span class="legend-item"><span class="swatch" style="background:#22c55e;"></span>Rell.Sanit</span>
        <span class="legend-item"><span class="swatch sw-bosque"></span>Bosque</span>
        <span class="legend-item"><span class="swatch sw-bocatoma"></span>Bocatoma</span>
        <span class="legend-item"><span class="swatch" style="background:#f97316;"></span>Mov.Masa</span>
        <span class="legend-item"><span class="swatch sw-caminos"></span>Caminos</span>
        <span class="legend-item"><span class="swatch" style="background:#881337;"></span>Equipam.</span>
        <span class="legend-item"><span class="swatch" style="background:#0ea5e9;"></span>Río/Agua</span>
        <span class="legend-item"><span class="swatch" style="background:#0369a1;"></span>Embalse</span>
        <span class="legend-item"><span class="swatch sw-acuifero"></span>Acuífero</span>
        <span class="legend-item"><span class="swatch sw-pozo"></span>Pozo</span>
      `;
    }
  }

  // ================= CONEXIÓN DE EVENTOS UI (6 SUB-PESTAÑAS + SUPABASE + RASTERS) =================
  function selectSTITool(toolName) {
    stiTool = toolName;
    document.querySelectorAll('#stiToolGrid .brush-btn').forEach(b => b.classList.toggle('active', b.dataset.stitool === toolName));
  }

  function refreshNow() {
    lastSnapshot = evaluateSystem(getClimateState(monthIndex), false);
    App.render();
  }

  function snapshotBasinInit() {
    savedBasinInit = {
      cols: SCOLS,
      rows: SROWS,
      grid: stiGrid.map(row => row.slice()),
      aqMask: aqMask.map(row => row.slice()),
      riverRows: riverRows.slice(),
      profileElev: profileElev.slice(),
      bocatoma: { ...bocatoma },
      bridge: { ...bridge },
      embalse: { ...embalse },
      school: { ...school }
    };
  }

  function restoreBasinInit() {
    if (!savedBasinInit || savedBasinInit.cols !== SCOLS || savedBasinInit.rows !== SROWS) return false;
    stiGrid = savedBasinInit.grid.map(row => row.slice());
    aqMask = savedBasinInit.aqMask.map(row => row.slice());
    riverRows = savedBasinInit.riverRows.slice();
    profileElev = savedBasinInit.profileElev.slice();
    bocatoma = { ...savedBasinInit.bocatoma };
    bridge = { ...savedBasinInit.bridge };
    embalse = { ...savedBasinInit.embalse };
    school = { ...savedBasinInit.school };
    wells = [];
    return true;
  }

  function bindUI() {
    const on = (id, ev, fn) => { const el = document.getElementById(id); if (el) el.addEventListener(ev, fn); };
    const clearRealBasin = () => {
      customBasinPayload = null;
      customBasinEmpty = false;
      activeCellCount = 0;
      clearRealBioData();
      if (Supa) Supa.clearActiveBasin();
    };

    buildAgeSliders();

    // 6 sub-pestañas
    document.querySelectorAll('#panelSTI .subtab-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('#panelSTI .subtab-btn').forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
        const target = btn.dataset.subtab;
        ['escenarios', 'demo', 'clima', 'acuifero', 'infratec', 'asamblea'].forEach(k => {
          const el = document.getElementById(`sub-${k}`);
          if (el) el.classList.toggle('hidden', k !== target);
        });
        if (target === 'clima' && lastSnapshot) renderRainChart();
      });
    });

    // Vistas superpuestas del mapa (Base, Acuífero, DEM, PPAM, Isocronas, Holdridge)
    document.querySelectorAll('#stiOverlayBar .chip-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('#stiOverlayBar .chip-btn').forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
        stiView = btn.dataset.stiview;
        if (stiView === 'zonas_verdes' && window.STIZonasVerdes && window.STIZonasVerdes.ensureForTarget) {
          const _abNow = Supa ? Supa.getActiveBasin() : null;
          const _gNow = (_abNow && customBasinPayload && customBasinPayload.feature && customBasinPayload.feature.geometry)
            ? customBasinPayload.feature.geometry : undefined;
          window.STIZonasVerdes.ensureForTarget(_abNow || window._stiCustomGeoContext || null, _gNow);
        }
        updateLegend();
        App.render();
      });
    });

    // Escenarios, Plantillas y Aleatorio
    on('stiScenarioSelect', 'change', e => applyScenario(e.target.value));
    on('stiTemplateSelect', 'change', e => {
      currentTemplateKey = e.target.value;
      customGeoJSON = null;
      clearRealBasin();
      resetSim({ useGeo: false, useBasin: false });
    });
    on('btnGenRandomMap', 'click', () => {
      currentTemplateKey = 'aleatorio';
      customGeoJSON = null;
      clearRealBasin();
      const tplSel = document.getElementById('stiTemplateSelect');
      if (tplSel) tplSel.value = 'aleatorio';
      resetSim({ useGeo: false, useBasin: false, seed: Math.floor(Math.random() * 1e9) });
    });

    // GeoJSON local
    on('btnLoadGeo', 'click', () => { const f = document.getElementById('stiGeoInput'); if (f) f.click(); });
    on('btnDownloadGeoSample', 'click', () => {
      App.triggerDownload(JSON.stringify(Geo.buildSampleGeoJSON(), null, 2), 'plantilla_cuenca_v5.geojson', 'application/geo+json');
    });
    on('stiGeoInput', 'change', e => {
      const file = e.target.files[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = async ev => {
        const reqId = (window._stiCustomGeoReqSeq = (window._stiCustomGeoReqSeq || 0) + 1);
        const setGeoSt = (msg, color) => {
          ['stiSupaStatus', 'stiRealBasinStatus'].forEach(id => {
            const el = document.getElementById(id);
            if (el) { el.textContent = msg; if (color) el.style.color = color; }
          });
        };
        try {
          const parsed = JSON.parse(ev.target.result);
          clearRealBasin();
          let tpl = Geo.rasterizeGeoJSON(parsed, SCOLS, SROWS);
          customGeoJSON = parsed;
          let gMeta = tpl.meta || {};

          if (gMeta.areaKm2 > 0) {
            areaKm2 = gMeta.areaKm2;
            aqAreaKm2 = Math.max(0.5, Math.min(150, +(3.0 * areaRatio()).toFixed(1)));
            const aInp = document.getElementById('stiAreaKm2');
            if (aInp) aInp.value = String(areaKm2);
          }

          // [v7.2.9] Ajustar SCOLS/SROWS antes de construir geoCtx y llamar a resetSim
          const targetDims = getTargetDims();
          if (targetDims.cols !== SCOLS || targetDims.rows !== SROWS) {
            SCOLS = targetDims.cols;
            SROWS = targetDims.rows;
            tpl = Geo.rasterizeGeoJSON(parsed, SCOLS, SROWS);
            gMeta = tpl.meta || {};
          }

          const gVp = gMeta.viewport || {
            vxMin: gMeta.bounds[0], vyMin: gMeta.bounds[1],
            vxMax: gMeta.bounds[2], vyMax: gMeta.bounds[3],
            spanX: Math.max(1e-6, gMeta.bounds[2] - gMeta.bounds[0]),
            spanY: Math.max(1e-6, gMeta.bounds[3] - gMeta.bounds[1])
          };
          if (gMeta.totalPop > 0) {
            initPop = gMeta.totalPop;
            if (pMax < initPop * 1.6) pMax = Math.round(initPop * 1.8);
            const pInp = document.getElementById('stiInitPop');
            if (pInp) pInp.value = String(initPop);
            const pmInp = document.getElementById('stiPmax');
            if (pmInp) pmInp.value = String(pMax);
          }

          const geoCtx = gMeta.isWGS84 ? {
            nombre: gMeta.name || file.name.replace(/\.geojson$/i, ''),
            codigo: 'GEOJSON',
            nivel: 'LOCAL',
            bounds: [gVp.vxMin, gVp.vyMin, gVp.vxMax, gVp.vyMax],
            rawBounds: gMeta.rawBounds || gMeta.bounds,
            viewport: gVp,
            polys: tpl.contourPolys || [],
            insideMask: tpl.insideMask || null,
            area_km2: gMeta.areaKm2 > 0 ? gMeta.areaKm2 : areaKm2,
            cols: SCOLS, rows: SROWS
          } : null;
          window._stiCustomGeoContext = geoCtx;

          setGeoSt(`GeoJSON local activo: ${gMeta.name || file.name} (${tpl.count} entidades · ${areaKm2} km²)`, '#38bdf8');
          ['stiCntDrenaje', 'stiCntBocatomas', 'stiCntCabeceras', 'stiCntCentros'].forEach(id => {
            const el = document.getElementById(id);
            if (el) el.textContent = '0';
          });

          activeCellCount = tpl.activeCellCount || 0;
          stiGrid = tpl.grid; aqMask = tpl.aqMask;
          ensureRealBasinAquiferMask(stiGrid, aqMask, realElevGrid, tpl.riverRows || riverRows, SCOLS, SROWS);
          riverRows = tpl.riverRows; profileElev = tpl.profileElev;
          bocatoma = tpl.bocatoma; bridge = tpl.bridge; embalse = tpl.embalse;
          school = tpl.school; wells = tpl.wells || [];
          resetSim({ keepMap: true });

          if (gMeta.ageGroups && typeof ageCohorts !== 'undefined' && Array.isArray(ageCohorts)) {
            const totA = gMeta.ageGroups.reduce((a, b) => a + b, 0);
            if (totA > 0) {
              for (let k = 0; k < Math.min(4, ageCohorts.length); k++) {
                ageCohorts[k] = Math.round(initPop * (gMeta.ageGroups[k] / totA));
              }
            }
          }
          if (window.STIAreasProtegidas) {
            if (window.STIAreasProtegidas.buildMaskForActiveBasin) window.STIAreasProtegidas.buildMaskForActiveBasin();
            if (window.STIAreasProtegidas.refresh) window.STIAreasProtegidas.refresh();
          }
          App.render();
          addLog(`GeoJSON "${file.name}" rasterizado (${tpl.count} entidades -> ${SCOLS}×${SROWS}, ${areaKm2} km²${gMeta.totalPop > 0 ? ', ' + gMeta.totalPop.toLocaleString('es-CO') + ' hab' : ''}).`, 'info');

          // [v7.2.7] Acoplar rasters reales (PPAM + DEM 25m + Coberturas HD) preservando Mapa Base e initPop del GeoJSON
          const chkRast = document.getElementById('stiSupaRealRasters');
          const wantRasters = chkRast ? !!chkRast.checked : true;
          if (geoCtx && wantRasters && Rasters && Rasters.enrichBasinTemplate) {
            try {
              const cobSource = document.getElementById('stiSupaCobSrc')?.value || 'cob25';
              const tplClone = {
                ...tpl,
                grid: stiGrid.map(row => row.slice()),
                aqMask: aqMask.map(row => row.slice()),
                activeCellCount: tpl.activeCellCount || activeCellCount || (SCOLS * SROWS)
              };
              setGeoSt('GeoJSON · Conectando rasters reales (PPAM + DEM 25m + Coberturas HD)...', '#38bdf8');
              const enriched = await Rasters.enrichBasinTemplate(tplClone, geoCtx, SCOLS, SROWS, {
                emptyInside: false,
                embalse: embalse.active,
                cobSource,
                onProgress: msg => {
                  if (reqId === window._stiCustomGeoReqSeq) setGeoSt(`GeoJSON · ${msg}`, '#38bdf8');
                }
              });
              if (reqId !== window._stiCustomGeoReqSeq || window._stiCustomGeoContext !== geoCtx) return;

              realElevGrid = enriched.elevGrid || null;
              realRainGrid = enriched.rainGrid || null;
              realBioMeta  = enriched.realBio || null;
              realCobNative = enriched.cobNative || null;
              if (enriched.realBio && Number.isFinite(enriched.realBio.meanRainMm)) {
                baseAnnualRainMm = enriched.realBio.meanRainMm;
              }
              if (enriched.aqMask) aqMask = enriched.aqMask;
              ensureRealBasinAquiferMask(stiGrid, aqMask, realElevGrid, enriched.riverRows || riverRows, SCOLS, SROWS);
              if (enriched.riverRows) riverRows = enriched.riverRows;
              if (enriched.profileElev) profileElev = enriched.profileElev;

              updateLegend();
              if (typeof updateUI === 'function') updateUI();
              App.render();
              const rm = enriched.realBio || {};
              const zTxt = (rm.minElevM != null && rm.maxElevM != null) ? `${Math.round(rm.minElevM)}–${Math.round(rm.maxElevM)} m` : 'DEM OK';
              const pTxt = rm.meanRainMm ? `PPAM ${Math.round(rm.meanRainMm)} mm/a` : 'PPAM OK';
              setGeoSt(`GeoJSON local (Real): ${geoCtx.nombre} · ${geoCtx.area_km2} km² · ${zTxt} · ${pTxt}`, '#34d399');
              addLog(`Rasters reales acoplados a "${file.name}" (${zTxt}, ${pTxt}).`, 'info');
            } catch (rErr) {
              if (reqId !== window._stiCustomGeoReqSeq) return;
              console.warn('[GeoJSON Rasters v7.2.9]', rErr);
              setGeoSt(`GeoJSON local: ${geoCtx.nombre} (${areaKm2} km² · sin rasters reales: ${rErr.message})`, '#fbbf24');
              addLog(`No se pudieron cargar rasters reales para el GeoJSON: ${rErr.message}`, 'warn');
            }
          }
        } catch (err) {
          console.error('[GeoJSON v7.2.7]', err);
          addLog(`Error cargando GeoJSON: ${err.message}`, 'crit');
        }
      };
      reader.readAsText(file);
      e.target.value = '';
    });

    // Multiescala
    document.querySelectorAll('#popScaleRow .scale-pill').forEach(btn => {
      btn.addEventListener('click', () => {
        initPop = Number(btn.dataset.pop);
        if (pMax < initPop * 2) pMax = initPop * 4;
        resetSim({ keepMap: currentTemplateKey === 'empty' || !!customGeoJSON || !!customBasinPayload });
      });
    });
    on('stiInitPop', 'change', e => {
      initPop = Math.max(100, Math.min(20000000, Number(e.target.value) || 2400));
      resetSim({ keepMap: currentTemplateKey === 'empty' || !!customGeoJSON || !!customBasinPayload });
    });
    document.querySelectorAll('#areaScaleRow .scale-pill').forEach(btn => {
      btn.addEventListener('click', () => {
        areaKm2 = Number(btn.dataset.area);
        aqAreaKm2 = Math.max(0.5, Math.min(150, +(3.0 * areaRatio()).toFixed(1)));
        clearRealBasin();
        resetSim({ useBasin: false });
      });
    });
    on('stiGridRes', 'change', e => {
      gridResMode = e.target.value;
      if (customBasinPayload && document.getElementById('btnSupaLoad')) {
        document.getElementById('btnSupaLoad').click();
      } else {
        resetSim();
      }
    });
    on('stiPmaxInput', 'change', e => { pMax = Math.max(1000, Math.min(50000000, Number(e.target.value) || 20000)); window._stiLivePmax = pMax; window._stiManualPmax = true; App.render(); });
    on('stiGrowthModel', 'change', e => { growthModel = e.target.value; resetSim({ keepMap: true }); });
    on('stiFeedbackToggle', 'change', e => { feedbackEnabled = e.target.checked; });

    // Demografía
    on('stiBirthSlider', 'input', e => {
      birthRate = Number(e.target.value);
      const l = document.getElementById('stiBirthVal'); if (l) l.textContent = `${birthRate}‰`;
    });
    on('stiDeathSlider', 'input', e => {
      deathRate = Number(e.target.value);
      const l = document.getElementById('stiDeathVal'); if (l) l.textContent = `${deathRate}‰`;
    });
    on('stiAgeProfile', 'change', e => {
      const p = AGE_PROFILES[e.target.value];
      if (p) {
        clearOfficialPyramid(); ageWeights = p.slice();
        syncAgeSlidersUI();
        resetSim({ keepMap: currentTemplateKey === 'empty' || !!customGeoJSON || !!customBasinPayload });
      }
    });

    // Hidroclima
    on('stiEnsoMode', 'change', e => { ensoMode = e.target.value; refreshNow(); });
    on('btnShockNino', 'click', () => { shockType = 'nino'; shockMonthsLeft = 24; addLog('Shock El Niño activado (24 meses).', 'warn'); refreshNow(); });
    on('btnShockNina', 'click', () => { shockType = 'nina'; shockMonthsLeft = 24; addLog('Shock La Niña activado (24 meses).', 'info'); refreshNow(); });

    const bindRange = (id, lblId, setter, fmt, recalcAq = false) => {
      const el = document.getElementById(id);
      if (!el) return;
      el.addEventListener('input', e => {
        const v = Number(e.target.value);
        setter(v);
        const l = document.getElementById(lblId); if (l) l.textContent = fmt(v);
        if (recalcAq) {
          const oldCap = Math.max(1, aquiferCapM3);
          const frac = aquiferM3 / oldCap;
          aquiferCapM3 = computeAquiferCapacityM3();
          aquiferM3 = aquiferCapM3 * frac;
        }
        refreshNow();
      });
    };

    bindRange('stiCCTemp', 'stiCCTempVal', v => { ccTemp = v; }, v => `+${v.toFixed(1)} °C`);
    bindRange('stiCCRain', 'stiCCRainVal', v => { ccRain = v; }, v => `${v > 0 ? '+' : ''}${v}%`);

    // Acuífero y Pozos
    bindRange('stiAqPorosity', 'stiAqPorVal', v => { aqPorosity = v; }, v => `${v.toFixed(1)}%`, true);
    bindRange('stiAqPerm', 'stiAqPermVal', v => { aqPerm = v; }, v => `${v.toFixed(1)} m/d`);
    bindRange('stiAqThick', 'stiAqThickVal', v => { aqThick = v; }, v => `${v.toFixed(1)} m`, true);
    bindRange('stiAqArea', 'stiAqAreaVal', v => { aqAreaKm2 = v; }, v => `${v.toFixed(1)} km²`, true);
    bindRange('stiAqInfilt', 'stiAqInfiltVal', v => { aqInfiltPct = v; }, v => `${v}%`);
    bindRange('stiAqPump', 'stiAqPumpVal', v => { aqPumpAllow = v; }, v => `${v}%`);
    bindRange('stiWellQ', 'stiWellQVal', v => { wellQDefault = v; }, v => `${v} m³/d`);

    on('btnSelectWellTool', 'click', () => {
      selectSTITool('well');
      stiView = 'aquifer';
      document.querySelectorAll('#stiOverlayBar .chip-btn').forEach(b => b.classList.toggle('active', b.dataset.stiview === 'aquifer'));
      updateLegend();
      App.render();
    });
    on('btnClearWells', 'click', () => { wells = []; refreshNow(); });

    // Sub-pestaña 5: Infraestructura vs Tecnología
    on('stiArchetypeSelect', 'change', e => {
      infraCfg = IT.getDefaultState(e.target.value);
      syncControlsFromState();
      refreshNow();
    });
    on('stiEmbalseUse', 'change', e => { infraCfg.embalseUse = e.target.value; refreshNow(); });
    bindRange('stiPtapCap', 'stiPtapCapVal', v => { infraCfg.ptapCapPct = v; }, v => `${v}%`);
    bindRange('stiPtapEff', 'stiPtapEffVal', v => { infraCfg.ptapEffPct = v; }, v => `${v}%`);
    bindRange('stiPtarCov', 'stiPtarCovVal', v => { infraCfg.ptarCovPct = v; }, v => `${v}%`);
    bindRange('stiPtarEff', 'stiPtarEffVal', v => { infraCfg.ptarEffPct = v; }, v => `${v}%`);
    on('stiBiosolidsMode', 'change', e => { infraCfg.biosolidsMode = e.target.value; refreshNow(); });

    const bindInfraChk = (id, prop) => on(id, 'change', e => { infraCfg[prop] = e.target.checked; refreshNow(); });
    bindInfraChk('stiHasCiclo', 'hasCiclorrutas');
    bindInfraChk('stiHasAuto', 'hasAutopistas');
    bindInfraChk('stiHasRail', 'hasFerrocarril');
    bindInfraChk('stiHasMetro', 'hasMetro');
    bindInfraChk('stiHasAero', 'hasAeropuerto');
    on('stiShowVector', 'change', e => { showVectorLayer = e.target.checked; App.render(); });
    bindRange('stiMobTechEff', 'stiMobTechEffVal', v => { infraCfg.mobTechEffPct = v; }, v => `${v}%`);

    // Asamblea, Pinceles, Salones y Bioenergía
    document.querySelectorAll('#stiToolGrid .brush-btn').forEach(btn => {
      btn.addEventListener('click', () => selectSTITool(btn.dataset.stitool));
    });
    on('stiPaintLayer', 'change', e => { paintLayer = e.target.value; selectSTITool('paint'); });
    on('stiBrushSize', 'change', e => { brushRadius = Number(e.target.value); });

    bindRange('stiWaterCons', 'stiWaterConsVal', v => { waterCons = v; }, v => `${v} L`);
    bindRange('stiSchoolRooms', 'stiSchoolRoomsVal', v => { schoolRooms = v; }, v => {
      const cpr = Math.max(40, Math.round(40 * Math.pow(areaRatio(), 0.9) * (initPop >= 100000 ? 12 : 1)));
      return `${v} sal. (${fmtNum(v * cpr)} cup.)`;
    });
    bindRange('stiCompost', 'stiCompostVal', v => { compostPct = v; }, v => `${v}%`);
    bindRange('stiAgri', 'stiAgriVal', v => { agriTechPct = v; }, v => `+${v}%`);
    bindRange('stiEnergy', 'stiEnergyVal', v => { energySavePct = v; }, v => `${v}%`);
    bindRange('stiWoodSub', 'stiWoodSubVal', v => { woodSubFactor = v; }, v => v.toFixed(1));
    bindRange('stiWoodBio', 'stiWoodBioVal', v => { woodBioPerHa = v; }, v => `${v} t/ha`);
    bindRange('stiWoodIma', 'stiWoodImaVal', v => { woodIma = v; }, v => `${v.toFixed(1)} t/ha·a`);
    on('stiCoalRecov', 'input', e => {
      coalRecovPct = Number(e.target.value);
      const l = document.getElementById('stiCoalRecovVal'); if (l) l.textContent = `${coalRecovPct}%`;
      if (monthIndex === 0) { recalcInitialStocksFromMap(); refreshNow(); }
    });
    on('stiEffStoves', 'change', e => { effStoves = e.target.checked; refreshNow(); });

    // Conector Cuencas Reales IDEAM (Supabase PostGIS + Rasters Reales v5.2)
    if (Supa) {
      const inpKey = document.getElementById('stiSupaKey');
      const selLv  = document.getElementById('stiSupaLevel');
      const inpFlt = document.getElementById('stiSupaFilter');
      const selBas = document.getElementById('stiSupaBasin');
      const lblCnt = document.getElementById('stiSupaCount');
      const lblSt  = document.getElementById('stiSupaStatus');
      const btnLd  = document.getElementById('btnSupaLoad');
      let currentCatalog = [];

      const LEVEL_LABELS = {
        depto: 'departamento',
        region: 'regiones',
        car: 'CARs',
        subregion: 'subregiones',
        territorial: 'territoriales CAR',
        mpio: 'municipios',
        comuna_med: 'comunas (Medellín)',
        correg_med: 'corregimientos (Medellín)',
        barrio_med: 'barrios (Medellín)',
        vereda_med: 'veredas (Medellín)'
      };
      const SHOW_PARENT_LV = new Set(['mpio', 'territorial', 'barrio_med', 'vereda_med']);
      const normTxt = s => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
      const escAttr = s => String(s || '').replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');

      const renderBasinOptions = () => {
        if (!selBas) return;
        const lv = selLv ? selLv.value : 'nss1';
        const showParent = SHOW_PARENT_LV.has(lv);
        const q = normTxt((inpFlt ? inpFlt.value : '').trim());
        const filtered = q
          ? currentCatalog.filter(b => normTxt(`${b.codigo} ${b.nombre} ${b.padre}`).includes(q))
          : currentCatalog;
        if (lblCnt) lblCnt.textContent = `${filtered.length} / ${currentCatalog.length}`;
        selBas.innerHTML = filtered.length
          ? filtered.slice(0, 400).map(b => {
              const a = Number(b.area_km2);
              const aTxt = Number.isFinite(a)
                ? a.toLocaleString('es-CO', { maximumFractionDigits: a < 10 ? 2 : 1 })
                : '?';
              const padTxt = (showParent && b.padre) ? ` (${b.padre})` : '';
              return `<option value="${escAttr(b.codigo)}">${b.nombre}${padTxt} [${b.codigo}] · ${aTxt} km²</option>`;
            }).join('')
          : '<option value="">Sin coincidencias para ese filtro</option>';
      };

      const loadCatalogUI = async (force = false) => {
        if (!selLv || !lblSt) return;
        const lv = selLv.value;
        const lvLbl = LEVEL_LABELS[lv] || `cuencas ${lv.toUpperCase()}`;
        lblSt.style.color = '#38bdf8';
        lblSt.textContent = `Consultando ${lvLbl} en Supabase...`;
        try {
          currentCatalog = await Supa.fetchCatalog(lv, force);
          renderBasinOptions();
          lblSt.style.color = '#34d399';
          lblSt.textContent = `Conectado · ${currentCatalog.length} ${lvLbl} disponibles.`;
        } catch (err) {
          lblSt.style.color = '#fca5a5';
          lblSt.textContent = `Error: ${err.message}`;
        }
      };

      if (inpKey) {
        const saved = Supa.getApiKey();
        if (saved) {
          inpKey.value = saved;
          loadCatalogUI(false);
        }
      }

      on('btnSupaConnect', 'click', () => {
        if (inpKey) Supa.setApiKey(inpKey.value);
        loadCatalogUI(true);
      });
      on('stiSupaLevel', 'change', () => { if (Supa.getApiKey()) loadCatalogUI(false); });
      on('stiSupaFilter', 'input', renderBasinOptions);

      on('btnSupaLoad', 'click', async () => {
        if (!selBas || !selBas.value) return;
        const lv = selLv.value;
        const cod = selBas.value;
        const wantRasters = !!(document.getElementById('stiSupaRealRasters')?.checked);
        const wantEmpty   = !!(document.getElementById('stiSupaEmpty')?.checked);

        if (btnLd) btnLd.disabled = true;
        lblSt.style.color = '#38bdf8';
        lblSt.textContent = `1/4 Descargando polígono ${lv.toUpperCase()} ${cod}...`;
        try {
          const payload = await Supa.fetchBasin(lv, cod);
          customBasinPayload = payload;
          customBasinEmpty = wantEmpty;
          customGeoJSON = null;
          window._stiCustomGeoContext = null;
          window._stiCustomGeoReqSeq = (window._stiCustomGeoReqSeq || 0) + 1;
          currentTemplateKey = 'supabase_cuenca';
          clearRealBioData();

          const _rawArea = Number(payload.area_km2) || 1;
          areaKm2 = _rawArea < 10
            ? Math.max(0.05, Math.round(_rawArea * 100) / 100)
            : Math.round(_rawArea * 10) / 10;
          aqAreaKm2 = _rawArea < 10
            ? Math.max(0.05, Math.min(areaKm2, +(3.0 * areaRatio()).toFixed(2)))
            : Math.max(0.5, Math.min(150, +(3.0 * areaRatio()).toFixed(1)));

          const dims = getTargetDims();
          SCOLS = dims.cols; SROWS = dims.rows;

          let tpl = Supa.buildFromBasin(payload, SCOLS, SROWS, {
            emptyInside: wantEmpty,
            embalse: embalse.active
          });
          activeCellCount = tpl.activeCellCount || 0;

          if (wantRasters && Rasters) {
            const cobSource = document.getElementById('stiSupaCobSrc')?.value || 'cob25';
            tpl = await Rasters.enrichBasinTemplate(tpl, Supa.getActiveBasin(), SCOLS, SROWS, {
              emptyInside: wantEmpty,
              embalse: embalse.active,
              cobSource,
              onProgress: msg => { lblSt.textContent = msg; }
            });

            realElevGrid = tpl.elevGrid;
            realRainGrid = tpl.rainGrid;
            realBioMeta  = tpl.realBio;
            realCobNative = tpl.cobNative || null;
            baseAnnualRainMm = tpl.realBio.meanRainMm;
            if (!wantEmpty && tpl.realBio.suggestedArchetype) {
              infraCfg = IT.getDefaultState(tpl.realBio.suggestedArchetype);
            }
            if (!wantEmpty && tpl.realBio.estimatedPop) {
              initPop = tpl.realBio.estimatedPop;
              pMax = Math.max(Math.round(initPop * 2.5), 20000);
              clearOfficialPyramid();
              if (tpl.realBio.suggestedArchetype !== 'rural') {
                birthRate = tpl.realBio.suggestedArchetype === 'urbano' ? 22 : 28;
                deathRate = tpl.realBio.suggestedArchetype === 'urbano' ? 16 : 20;
                ageWeights = AGE_PROFILES.bono.slice();
              }
            }
          }

          stiGrid = tpl.grid; aqMask = tpl.aqMask;
          riverRows = tpl.riverRows; profileElev = tpl.profileElev;
          bocatoma = tpl.bocatoma; bridge = tpl.bridge; embalse = tpl.embalse;
          school = tpl.school; wells = tpl.wells || [];

          // 4/4 Capas vectoriales reales de Supabase (red_drenaje, bocatomas, cabeceras, centros)
          lblSt.textContent = '4/4 Consultando red de drenaje, bocatomas y cabeceras...';
          try {
            const lyrs = await Supa.fetchBasinLayers(payload);
            const m = lyrs && lyrs.meta ? lyrs.meta : {};
            const setC = (id, n) => { const el = document.getElementById(id); if (el) el.textContent = n != null ? `(${n})` : ''; };
            setC('cntDrenaje', m.n_drenaje);
            setC('cntBocatomas', m.n_bocatomas);
            setC('cntCabeceras', m.n_cabeceras);
            setC('cntCentros', m.n_centros);
            if (m.drenaje_error) addLog(`Aviso red_drenaje: ${m.drenaje_error}`, 'warn');
          } catch (lErr) {
            ['cntDrenaje', 'cntBocatomas', 'cntCabeceras', 'cntCentros'].forEach(id => {
              const el = document.getElementById(id); if (el) el.textContent = '';
            });
            addLog(`Capas vectoriales omitidas: ${lErr.message}`, 'warn');
          }
          if (payload.es_cuenca === false) {
            addLog(`Unidad territorial (${LEVEL_LABELS[lv] || lv}): ${payload.nombre}. No es una cuenca hidrológica cerrada.`, 'info');
          }

          snapshotBasinInit();
          if (window.STIDemografia && window.STIDemografia.getActiveRow && window.STIDemografia.getActiveRow()) {
            window.STIDemografia.applyToCabin(false, true);
          } else {
            clearOfficialPyramid();
            resetSim({ keepMap: true });
          }

          lblSt.style.color = '#34d399';
          if (realBioMeta) {
            lblSt.textContent = `Cargada (Real): ${payload.nombre} · ${realBioMeta.minElevM}–${realBioMeta.maxElevM}m · PPAM ${realBioMeta.meanRainMm}mm/a (${realBioMeta.fetchModes.cob}).`;
          } else {
            lblSt.textContent = `Cargada: ${payload.nombre} (${payload.area_km2} km² · ${activeCellCount} celdas).`;
          }
        } catch (err) {
          lblSt.style.color = '#fca5a5';
          lblSt.textContent = `Error al cargar territorio: ${err.message}`;
          addLog(`Error Supabase/Rasters: ${err.message}`, 'crit');
        } finally {
          if (btnLd) btnLd.disabled = false;
        }
      });

      // Interruptores de las 4 capas vectoriales reales de Supabase
      const bindSupaLyr = (id, key) => on(id, 'change', e => {
        Supa.setLayerVisibility(key, e.target.checked);
        App.render();
      });
      bindSupaLyr('stiLyrDrenaje', 'drenaje');
      bindSupaLyr('stiLyrBocatomas', 'bocatomas');
      bindSupaLyr('stiLyrCabeceras', 'cabeceras');
      bindSupaLyr('stiLyrCentros', 'centros');
      on('stiSupaCobSrc', 'change', () => {
        if (customBasinPayload && document.getElementById('stiSupaRealRasters')?.checked && btnLd) {
          btnLd.click();
        }
      });

      // Botón sincronizado: abrir cuenca activa en Global Nature Watch (WRI)
      on('btnOpenGNW', 'click', () => {
        const b = Supa.getActiveBasin();
        let lat = 6.98646, lng = -75.02962, zoom = 7.2;
        if (b && b.viewport) {
          const vp = b.viewport;
          lat = (vp.vyMin + vp.vyMax) * 0.5;
          lng = (vp.vxMin + vp.vxMax) * 0.5;
          const span = Math.max(0.02, vp.spanX, vp.spanY);
          zoom = Math.max(6.5, Math.min(14.5, Math.log2(360 / span) + 0.35));
        }
        const mapState = {
          center: { lat, lng },
          zoom,
          datasets: [
            { dataset: 'carbon-removals', opacity: 1, visibility: true, layers: ['carbon-removals-2001-2020'] },
            { dataset: 'political-boundaries', layers: ['disputed-political-boundaries', 'political-boundaries'], opacity: 1, visibility: true },
            { dataset: 'tree-cover-gain-5y', layers: ['tree-cover-gain-5y'], opacity: 1, visibility: true, timelineParams: { startDate: '2000-01-01', endDate: '2020-12-31', trimEndDate: '2020-12-31' } },
            { dataset: 'tree-cover-loss', layers: ['tree-cover-loss'], opacity: 1, visibility: true, timelineParams: { startDate: '2001-01-01', endDate: '2025-12-31', trimEndDate: '2025-12-31' } },
            { dataset: 'tree-cover', layers: ['tree-cover-2010'], opacity: 1, visibility: true }
          ]
        };
        const mapMenu = { menuSection: 'datasets', datasetCategory: 'climate' };
        const url = `https://www.globalnaturewatch.org/map/?map=${encodeURIComponent(btoa(JSON.stringify(mapState)))}&mapMenu=${encodeURIComponent(btoa(JSON.stringify(mapMenu)))}`;
        window.open(url, '_blank', 'noopener');
      });
    }

    // Controles de Perfiles Multicapa Interactivos (v5.5)
    if (Profiles) {
      on('btnProfDraw', 'click', () => {
        if (Profiles.isDrawing()) {
          if (Profiles.getPointCount() >= 2) Profiles.finishDrawing();
          else Profiles.clear();
        } else {
          Profiles.startDrawing();
        }
        syncProfileUI();
        App.render();
      });
      on('btnProfFinish', 'click', () => {
        Profiles.finishDrawing();
        syncProfileUI();
        App.render();
      });
      on('btnProfUndo', 'click', () => {
        Profiles.undoPoint();
        syncProfileUI();
        App.render();
      });
      on('btnProfClear', 'click', () => {
        Profiles.clear();
        syncProfileUI();
        App.render();
      });
      on('profLyrDem', 'change', e => { Profiles.setLayer('dem', e.target.checked); App.render(); });
      on('profLyrAq', 'change', e => { Profiles.setLayer('aquifer', e.target.checked); App.render(); });
      on('profLyrPpam', 'change', e => { Profiles.setLayer('ppam', e.target.checked); App.render(); });
      on('profBandSel', 'change', e => { Profiles.setLayer('band', e.target.value); App.render(); });
      on('btnProfCsv', 'click', () => {
        if (Profiles.exportCSV(getProfileState())) {
          addLog('Perfil multicapa exportado a CSV (180 muestras).', 'info');
        }
      });
      syncProfileUI();
    }
  }

  // ================= REGISTRO DEL MÓDULO EN CORE =================
  App.registerSTI({
    bindUI,
    onActivate() {
      if (!initialized) {
        initialized = true;
        applyScenario('cortiocho');
      }
    },
    reset() {
      if (customBasinPayload && restoreBasinInit()) {
        resetSim({ keepMap: true });
      } else {
        resetSim({ keepMap: currentTemplateKey === 'empty' });
      }
    },
    step() { stepSim(); },
    render() {
      if (!lastSnapshot) return;
      renderMap();
      renderMultiCharts();
      renderPyramid();
      renderLiebigBarrel();
      renderRainChart();
    },
    renderKPIs() { if (lastSnapshot) renderKPIs(); },
    handlePointer,
    updateLegend,
    freezeGhost() {
      ghostHistory = stiHistory.map(d => ({ ...d }));
      const gb = document.getElementById('ghostBadge');
      if (gb) {
        gb.textContent = `Escenario A congelado (${ghostHistory.length} meses)`;
        gb.style.color = '#fde68a';
      }
      addLog('Escenario A congelado en curvas punteadas para comparación.', 'info');
      App.render();
    },
    getCSV() {
      const head = 'mes,anio,poblacion,dhs_hab_ha,agua_oferta_m3d,agua_demanda_m3d,cobertura_ptap_pct,acuifero_pct,embalse_pct,maiz_pct,frijol_pct,bosque_pct,pm25_ug_m3,isti,od_mg_l,carbon_pct,relleno_libre_pct,factor_limitante\n';
      return head + stiHistory.map(d =>
        `${d.m},${d.yr},${Math.round(d.pop)},${d.dhs.toFixed(2)},${d.waterSup.toFixed(1)},${d.waterDem.toFixed(1)},${d.waterCov.toFixed(1)},${d.aqPct.toFixed(1)},${d.embPct.toFixed(1)},${d.maize.toFixed(1)},${d.bean.toFixed(1)},${d.forest.toFixed(1)},${d.pm25.toFixed(1)},${d.isti.toFixed(1)},${d.od.toFixed(2)},${d.coal.toFixed(1)},${d.landfill.toFixed(1)},"${d.limitName}"`
      ).join('\n');
    },
    getJSON() {
      return {
        schema: 'SIHCLI-POTER-STI-v5.2',
        author: 'omejiar-2026',
        scenario: currentScenarioKey,
        template: currentTemplateKey,
        basin: (Supa && Supa.getActiveBasin()) ? {
          nivel: Supa.getActiveBasin().nivel,
          codigo: Supa.getActiveBasin().codigo,
          nombre: Supa.getActiveBasin().nombre,
          area_km2: Supa.getActiveBasin().area_km2
        } : null,
        realBio: realBioMeta ? {
          meanRainMm: realBioMeta.meanRainMm,
          minElevM: realBioMeta.minElevM,
          maxElevM: realBioMeta.maxElevM,
          meanElevM: realBioMeta.meanElevM,
          clcBreakdown: realBioMeta.clcBreakdown
        } : null,
        gridDims: { cols: SCOLS, rows: SROWS, haPerCell: haPerCell() },
        params: {
          initPop, areaKm2, pMax, growthModel, feedbackEnabled, birthRate, deathRate, ageWeights,
          ensoMode, ccTemp, ccRain, waterCons, schoolRooms, compostPct, energySavePct, agriTechPct,
          infraTech: infraCfg,
          bioenergy: { effStoves, woodSubFactor, woodBioPerHa, woodIma, coalRecovPct, totalWoodDeforestHa },
          aquifer: { aqPorosity, aqPerm, aqThick, aqAreaKm2, aqInfiltPct, aqPumpAllow, wells },
          bocatoma, bridge, embalse
        },
        firstLimit,
        breachByStave,
        eventLog,
        series: stiHistory
      };
    }
  });
})();

