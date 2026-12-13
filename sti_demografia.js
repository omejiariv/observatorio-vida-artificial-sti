/* ============================================================================
   OBSERVATORIO DE VIDA ARTIFICIAL Y SEGURIDAD TERRITORIAL v5.8 (Final)
   Módulo: sti_demografia.js
   - Conecta matriz_maestra_demografica vía RPC obs_cuenca_demografia
   - Evalúa los 4 modelos (Logístico, Exponencial, Lineal, Polinomial_3) +
     Auto SIHCLI seguro (protegido contra divergencia cúbica post-2042)
   - Calibra Población Inicial (2026), Pmax exacto (Log_K), Arquetipo territorial
     y Pirámide Etaria diferenciada por fracción urbana y tasa r
   - Reconcilia las 100 cohortes vivas con la ecuación real (con freno Liebig)
   - Ancla Cabeceras/Centros Poblados de borde al interior del polígono,
     expande suelo urbano respetando Predios CuencaVerde y pendientes >35%,
     y resalta en coral las celdas recién urbanizadas (Año t vs. Año 0)
   ============================================================================ */
(() => {
  const BASE_SIM_YEAR = 2026;
  let demoData = null;
  let activeRow = null;
  let urbanRow = null;
  let ruralRow = null;
  let modelMode = 'auto';
  let showSeeds = true;
  let prediosShieldEnabled = true;
  let legalShieldEnabled = true;   // false = contrafactual SIN barrera de predios de conservacion
  let edgeAndLeapEnabled = true;     // true = riesgo de invasion de bordes + salto de barrera a zonas altas/externas

  let cachedProtKey = '';
  let cachedProtMask = null;
  let lastUrbanPop = 0;
  let pendingUrbanHa = 0;
  let urbanStats = { seeded: 0, added: 0, blockedLegal: 0, legalLostNoShield: 0, blockedPredios: 0, blockedVoluntaryBreached: 0, edgeEncroached: 0, leapfrogged: 0, prediosLostNoShield: 0, blockedSlope: 0, blockedLogged: 0 };
  let newUrbanCells = new Set();
  let lastGridDims = { cols: 200, rows: 100 };
  let activeSeedsCache = [];
  let lastSimYear = 0;

  // ================= LLAMADA RPC =================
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

  // ================= EVALUADOR DE ECUACIONES DEMOGRÁFICAS =================
  function evalRaw(row, year, kind) {
    if (!row) return NaN;
    const t = year - (Number(row.anio_base) || 1985);
    if (kind === 'logistico') {
      const K = Number(row.log_k) || 0;
      const a = Number(row.log_a) || 0;
      const r = Number(row.log_r) || 0;
      if (K <= 0 || r <= 0) return NaN;
      return K / (1 + a * Math.exp(-r * t));
    }
    if (kind === 'exponencial') {
      const ea = Number(row.exp_a) || 0;
      const eb = Number(row.exp_b) || 0;
      if (ea <= 0) return NaN;
      return ea * Math.exp(Math.max(-12, Math.min(12, eb * t)));
    }
    if (kind === 'lineal') {
      const m = Number(row.lin_m);
      const b = Number(row.lin_b);
      if (!Number.isFinite(m) || !Number.isFinite(b) || (m === 0 && b === 0)) return NaN;
      return Math.max(0, m * t + b);
    }
    if (kind === 'polinomial') {
      const A = Number(row.poly_a) || 0;
      const B = Number(row.poly_b) || 0;
      const C = Number(row.poly_c) || 0;
      const D = Number(row.poly_d) || 0;
      if (A === 0 && B === 0 && C === 0 && D === 0) return NaN;
      return A * t * t * t + B * t * t + C * t + D;
    }
    return NaN;
  }

  function evalPopulation(row, year, mode = modelMode) {
    if (!row) return NaN;
    if (mode !== 'auto') {
      const v = evalRaw(row, year, mode);
      if (Number.isFinite(v) && v >= 0) return v;
    }

    const vLog = evalRaw(row, year, 'logistico');
    if (Number.isFinite(vLog) && vLog > 0) {
      if (year === BASE_SIM_YEAR && Number(row.pob_2026_exact) > 0) return Number(row.pob_2026_exact);
      return vLog;
    }

    const vExp = evalRaw(row, year, 'exponencial');
    const vPoly = evalRaw(row, year, 'polinomial');
    const vLin = evalRaw(row, year, 'lineal');

    if (year <= 2042 && Number.isFinite(vPoly) && vPoly > 0) {
      if (!Number.isFinite(vExp) || (vPoly >= vExp * 0.65 && vPoly <= vExp * 1.45)) {
        return vPoly;
      }
    }
    if (Number.isFinite(vExp) && vExp > 0) return vExp;
    if (Number.isFinite(vLin) && vLin > 0) return vLin;
    return Math.max(10, Number(row.pob_base) || 100);
  }

  const PYR_LABELS_21 = ['0-4','5-9','10-14','15-19','20-24','25-29','30-34','35-39','40-44','45-49','50-54','55-59','60-64','65-69','70-74','75-79','80-84','85-89','90-94','95-99','100+'];
  function buildOfficialPyramid(row) {
    const raw = row && Array.isArray(row.piramide_2026) ? row.piramide_2026 : null;
    if (!raw || raw.length !== 21) return null;
    const h21 = new Array(21).fill(0), m21 = new Array(21).fill(0);
    let totH = 0, totM = 0;
    for (let i = 0; i < 21; i++) {
      const it = raw[i] || {};
      h21[i] = Math.max(0, Number(it.h) || 0); m21[i] = Math.max(0, Number(it.m) || 0);
      totH += h21[i]; totM += m21[i];
    }
    const total = totH + totM;
    if (!(total > 0)) return null;
    const m100 = new Array(100).fill(0), f100 = new Array(100).fill(0);
    for (let b = 0; b < 20; b++) {
      const hm = (h21[b] / 5) / total, fm = (m21[b] / 5) / total;
      for (let k = 0; k < 5; k++) { m100[b * 5 + k] += hm; f100[b * 5 + k] += fm; }
    }
    const h99b = h21[19] / 5, m99b = m21[19] / 5;
    m100[99] += h21[20] / total; f100[99] += m21[20] / total;
    let s100 = 0;
    for (let a = 0; a < 100; a++) s100 += m100[a] + f100[a];
    if (s100 > 0) for (let a = 0; a < 100; a++) { m100[a] /= s100; f100[a] /= s100; }
    const w10 = new Array(10).fill(0);
    for (let a = 0; a < 100; a++) w10[Math.min(9, Math.floor(a / 9))] += (m100[a] + f100[a]) * 100;
    const src = String(row.fuente || '');
    const inherited = /pir[a\u00e1]mide heredada/i.test(src) || String(row.nivel || '').toUpperCase() === 'VEREDA_MED';
    const cm = src.match(/correg\.\s*(\d{2})/i) || String(row.llave || '').match(/^VEREDA_MED_(\d)/);
    return {
      labels: PYR_LABELS_21.slice(), m100, f100, weights10: w10.map(v => Number(v.toFixed(2))),
      frac100M: (h99b + h21[20]) > 0 ? h21[20] / (h99b + h21[20]) : 0,
      frac100F: (m99b + m21[20]) > 0 ? m21[20] / (m99b + m21[20]) : 0,
      malePct: (totH / total) * 100, femalePct: (totM / total) * 100,
      inherited, corregPadre: (inherited && cm) ? (cm[1].length === 1 ? cm[1] + '0' : cm[1]) : ''
    };
  }

  function resolveDhvOverride(row) {
    const k = String((row && row.llave) || '').toUpperCase();
    if (/^(?:CORREG_MED_50_|VEREDA_MED_50)/.test(k)) return { dhv: 1.68, source: 'ECV 2025 · Palmitas' };
    if (/^(?:COMUNA_MED_14_|BARRIO_MED_14\d{2}_)/.test(k)) return { dhv: 2.36, source: 'ECV 2025 · El Poblado' };
    if (/^(?:COMUNA_MED_11_|BARRIO_MED_11\d{2}_)/.test(k)) return { dhv: 2.61, source: 'ECV 2025 · Laureles-Estadio' };
    if (/^(?:COMUNA_MED_05_|BARRIO_MED_05\d{2}_)/.test(k)) return { dhv: 2.63, source: 'ECV 2025 · Castilla' };
    return null;
  }

  function computePyramidWeights(urbanFrac, rAnual) {
    const ruralProf = [14.5, 16.0, 14.5, 12.5, 11.5, 10.5, 8.5, 6.0, 4.0, 2.0];
    const urbanProf = [10.0, 12.5, 16.5, 16.0, 13.5, 11.5, 8.5, 6.0, 3.5, 2.0];
    const u = Math.max(0, Math.min(1, urbanFrac));
    const growthBoost = Math.max(-0.15, Math.min(0.22, rAnual * 7));
    const w = ruralProf.map((rv, i) => {
      let val = rv * (1 - u) + urbanProf[i] * u;
      if (i <= 2) val *= (1 + growthBoost);
      if (i >= 6) val *= (1 - growthBoost * 0.45);
      return Math.max(0.8, val);
    });
    const sum = w.reduce((a, b) => a + b, 0);
    return w.map(v => Number(((v / sum) * 100).toFixed(2)));
  }

  function computeSummary(row) {
    if (!row) return null;
    const p1985 = Math.max(1, Number(row.pob_base) || evalPopulation(row, 1985));
    const p2026 = Math.max(10, Math.round(evalPopulation(row, 2026)));
    const p2027 = Math.max(10, evalPopulation(row, 2027));
    const p2042 = Math.max(10, Math.round(evalPopulation(row, 2042)));
    const p2050 = Math.max(10, Math.round(evalPopulation(row, 2050)));
    const rAnual = (p2027 - p2026) / Math.max(1, p2026);

    const logK = Number(row.log_k) || 0;
    const pMax = (logK >= p2026 && Number(row.log_r) > 0)
      ? Math.round(logK)
      : Math.max(Math.round(p2026 * 1.25), Math.round(p2042 * 1.15), 500);

    let urbanFrac = 0.25;
    if (urbanRow && ruralRow) {
      const pu = Math.max(0, evalPopulation(urbanRow, 2026));
      const pr = Math.max(0, evalPopulation(ruralRow, 2026));
      if (pu + pr > 0) urbanFrac = pu / (pu + pr);
    } else if (urbanRow && !ruralRow) {
      urbanFrac = 1.0;
    } else if (!urbanRow && ruralRow) {
      urbanFrac = 0.0;
    } else {
      const lyrs = window.STISupabase && window.STISupabase.getActiveLayers && window.STISupabase.getActiveLayers();
      const nCab = (lyrs && Array.isArray(lyrs.cabeceras_municipales)) ? lyrs.cabeceras_municipales.length : 0;
      const nCp  = (lyrs && Array.isArray(lyrs.centros_poblados)) ? lyrs.centros_poblados.length : 0;
      if (p2026 >= 300000) urbanFrac = 0.88;
      else if (nCab >= 3 || p2026 >= 40000) urbanFrac = 0.52;
      else if (nCab >= 1) urbanFrac = 0.38;
      else if (nCp >= 1) urbanFrac = 0.24;
      else urbanFrac = 0.14;
    }

    const ab = window.STISupabase && window.STISupabase.getActiveBasin && window.STISupabase.getActiveBasin();
    const areaKm2 = Math.max(0.5, Number(ab && ab.area_km2) || 50);
    const densKm2 = p2026 / areaKm2;
    const _nivMed = String(row.nivel || '').toUpperCase();
    if (_nivMed === 'BARRIO_MED' || _nivMed === 'COMUNA_MED') urbanFrac = 1.0;
    const suggestedArchetype = (_nivMed === 'VEREDA_MED' && urbanFrac <= 0)
      ? 'rural'
      : ((_nivMed === 'BARRIO_MED' || _nivMed === 'COMUNA_MED' || p2026 >= 500000 || densKm2 >= 800 || urbanFrac >= 0.72)
          ? 'urbano'
          : ((p2026 >= 50000 || densKm2 >= 120 || urbanFrac >= 0.45) ? 'mixto' : 'rural'));

    const officialPyramid = buildOfficialPyramid(row);
    const dhvOvr = resolveDhvOverride(row);
    return {
      p1985, p2026, p2042, p2050, pMax,
      rAnualPct: rAnual * 100,
      urbanFrac,
      suggestedArchetype,
      pyramidWeights: officialPyramid ? officialPyramid.weights10.slice() : computePyramidWeights(urbanFrac, rAnual),
      officialPyramid,
      dhvOverride: dhvOvr ? dhvOvr.dhv : null,
      dhvSource: dhvOvr ? dhvOvr.source : null,
      usedModel: (modelMode === 'auto')
        ? ((Number(row.log_k) > 0 && Number(row.log_r) > 0) ? 'Logístico (Auto)' : 'Exponencial/Poly (Auto)')
        : modelMode
    };
  }

  // ================= RECONCILIACIÓN DE COHORTES CON ECUACIÓN MAESTRA =================
  function reconcileCohorts(popM, popF, prevTotalPop, simYear, stress, feedbackEnabled) {
    if (!activeRow || !popM || !popF || simYear <= 0 || prevTotalPop <= 10) return false;
    const sum = computeSummary(activeRow);
    const pmaxEl = document.getElementById('stiPmaxInput');
    const livePmax = pmaxEl ? Number(pmaxEl.value) : 0;
    const basePmax = sum ? Number(sum.pMax) : 0;
    const gmEl = document.getElementById('stiGrowthModel');
    const gmVal = gmEl ? String(gmEl.value) : 'logistic';
    const isManualPmax = Number.isFinite(livePmax) && livePmax >= 1000 && (
      window._stiManualPmax === true ||
      (basePmax > 0 && Math.abs(livePmax - basePmax) / basePmax > 0.03)
    );

    let eqRatio = 1.0;
    if (gmVal === 'constant') {
      const rConst = Math.max(0.015, Math.min(0.045, Math.abs((sum && sum.rAnual) || 0.018)));
      eqRatio = 1.0 + rConst;
    } else if (isManualPmax) {
      const rInt = Math.max(0.045, Math.min(0.075, Math.abs((sum && sum.rAnual) || 0.02) * 2.2));
      eqRatio = Math.max(0.94, Math.min(1.06, 1.0 + rInt * (1.0 - prevTotalPop / livePmax)));
    } else {
      const eqPrev = evalPopulation(activeRow, BASE_SIM_YEAR + simYear - 1, modelMode);
      const eqNow  = evalPopulation(activeRow, BASE_SIM_YEAR + simYear, modelMode);
      if (!Number.isFinite(eqPrev) || !Number.isFinite(eqNow) || eqPrev <= 0 || eqNow < 0) return false;
      eqRatio = Math.max(0.88, Math.min(1.12, eqNow / eqPrev));
    }
    let brake = 1.0;
    if (feedbackEnabled && stress) {
      const extraMort = Math.max(0, (stress.mortMult || 1) - 1);
      const birthDrop = Math.max(0, 1 - (stress.birthMult || 1));
      const mig = Math.max(0, stress.migrationRate || 0);
      brake = Math.max(0.86, 1 - mig * 0.70 - extraMort * 0.035 - birthDrop * 0.02);
    }

    const desiredPop = Math.max(10, prevTotalPop * eqRatio * brake);
    let curTotal = 0;
    for (let a = 0; a < 100; a++) curTotal += popM[a] + popF[a];
    if (curTotal <= 1) return false;

    const scale = Math.max(0.75, Math.min(1.30, desiredPop / curTotal));
    for (let a = 0; a < 100; a++) {
      popM[a] *= scale;
      popF[a] *= scale;
    }
    return true;
  }

  // ================= GEOMETRÍA Y BARRERA DE PREDIOS DE CONSERVACIÓN =================
  function pointInRing(x, y, ring) {
    let inside = false;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const xi = ring[i][0], yi = ring[i][1];
      const xj = ring[j][0], yj = ring[j][1];
      const hit = ((yi > y) !== (yj > y)) && (x < ((xj - xi) * (y - yi)) / ((yj - yi) || 1e-12) + xi);
      if (hit) inside = !inside;
    }
    return inside;
  }

  function pointInGeom(lon, lat, geom) {
    if (!geom) return false;
    const polys = geom.type === 'Polygon' ? [geom.coordinates]
      : (geom.type === 'MultiPolygon' ? geom.coordinates : []);
    for (const rings of polys) {
      if (!rings || !rings.length || !pointInRing(lon, lat, rings[0])) continue;
      let inHole = false;
      for (let h = 1; h < rings.length; h++) {
        if (pointInRing(lon, lat, rings[h])) { inHole = true; break; }
      }
      if (!inHole) return true;
    }
    return false;
  }

  function geomBBox(geom) {
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    const visit = arr => {
      if (!Array.isArray(arr)) return;
      if (typeof arr[0] === 'number') {
        if (arr[0] < minX) minX = arr[0];
        if (arr[0] > maxX) maxX = arr[0];
        if (arr[1] < minY) minY = arr[1];
        if (arr[1] > maxY) maxY = arr[1];
      } else {
        for (const sub of arr) visit(sub);
      }
    };
    if (geom && geom.coordinates) visit(geom.coordinates);
    return { minX, minY, maxX, maxY };
  }

  function buildProtectedMask(cols, rows, activeBasin) {
    const ext = window.STICapasExt && window.STICapasExt.getData && window.STICapasExt.getData();
    const predios = (ext && Array.isArray(ext.predios)) ? ext.predios : [];
    const vp = activeBasin && activeBasin.viewport;
    if (!vp || !predios.length) return new Uint8Array(cols * rows);

    const key = `${activeBasin.codigo || ''}_${cols}x${rows}_${predios.length}`;
    if (cachedProtKey === key && cachedProtMask) return cachedProtMask;

    const mask = new Uint8Array(cols * rows);
    for (const p of predios) {
      if (!p || !p.geom) continue;
      const bb = geomBBox(p.geom);
      if (!Number.isFinite(bb.minX)) continue;
      const c0 = Math.max(0, Math.floor(((bb.minX - vp.vxMin) / vp.spanX) * cols));
      const c1 = Math.min(cols - 1, Math.ceil(((bb.maxX - vp.vxMin) / vp.spanX) * cols));
      const r0 = Math.max(0, Math.floor(((vp.vyMax - bb.maxY) / vp.spanY) * rows));
      const r1 = Math.min(rows - 1, Math.ceil(((vp.vyMax - bb.minY) / vp.spanY) * rows));

      let marked = 0;
      for (let r = r0; r <= r1; r++) {
        const lat = vp.vyMax - ((r + 0.5) / rows) * vp.spanY;
        for (let c = c0; c <= c1; c++) {
          if (mask[r * cols + c]) continue;
          const lon = vp.vxMin + ((c + 0.5) / cols) * vp.spanX;
          if (pointInGeom(lon, lat, p.geom)) {
            mask[r * cols + c] = 1;
            marked++;
          }
        }
      }
      if (marked === 0 && Number.isFinite(p.lon) && Number.isFinite(p.lat)) {
        const cc = Math.max(0, Math.min(cols - 1, Math.floor(((p.lon - vp.vxMin) / vp.spanX) * cols)));
        const rr = Math.max(0, Math.min(rows - 1, Math.floor(((vp.vyMax - p.lat) / vp.spanY) * rows)));
        mask[rr * cols + cc] = 1;
      }
    }

    cachedProtKey = key;
    cachedProtMask = mask;
    return mask;
  }

  function snapToBasin(r0, c0, cols, rows, grid) {
    const cr = Math.max(0, Math.min(rows - 1, r0));
    const cc = Math.max(0, Math.min(cols - 1, c0));
    if (!grid) return { r: cr, c: cc, snapped: false };
    if (grid[cr] && grid[cr][cc] !== -2) return { r: cr, c: cc, snapped: (cr !== r0 || cc !== c0) };

    const maxRad = Math.min(40, Math.max(18, Math.round(Math.max(cols, rows) * 0.20)));
    for (let rad = 1; rad <= maxRad; rad++) {
      let best = null, bestD2 = Infinity;
      const rMin = Math.max(0, cr - rad), rMax = Math.min(rows - 1, cr + rad);
      const cMin = Math.max(0, cc - rad), cMax = Math.min(cols - 1, cc + rad);
      for (let r = rMin; r <= rMax; r++) {
        for (let c = cMin; c <= cMax; c++) {
          if (Math.abs(r - cr) !== rad && Math.abs(c - cc) !== rad) continue;
          if (grid[r] && grid[r][c] !== -2) {
            const d2 = (r - r0) * (r - r0) + (c - c0) * (c - c0);
            if (d2 < bestD2) { bestD2 = d2; best = { r, c, snapped: true }; }
          }
        }
      }
      if (best) return best;
    }
    return null;
  }

  function getSeedCells(cols, rows, activeBasin, grid) {
    const vp = activeBasin && activeBasin.viewport;
    const lyrs = window.STISupabase && window.STISupabase.getActiveLayers && window.STISupabase.getActiveLayers();
    if (!vp || !lyrs) return [];
    const seeds = [];
    const pushList = (arr, weight, kind) => {
      if (!Array.isArray(arr)) return;
      for (const item of arr) {
        if (!Number.isFinite(item.lon) || !Number.isFinite(item.lat)) continue;
        const rawC = Math.floor(((item.lon - vp.vxMin) / vp.spanX) * cols);
        const rawR = Math.floor(((vp.vyMax - item.lat) / vp.spanY) * rows);
        const hit = snapToBasin(rawR, rawC, cols, rows, grid);
        if (!hit) continue;
        const snapLon = vp.vxMin + ((hit.c + 0.5) / cols) * vp.spanX;
        const snapLat = vp.vyMax - ((hit.r + 0.5) / rows) * vp.spanY;
        seeds.push({
          r: hit.r, c: hit.c, snapped: hit.snapped,
          lon: item.lon, lat: item.lat, snapLon, snapLat,
          weight, kind, name: item.nombre || ''
        });
      }
    };
    pushList(lyrs.cabeceras_municipales, 3.0, 'cabecera');
    pushList(lyrs.centros_poblados, 1.5, 'centro_poblado');
    return seeds;
  }

  const HARD_BARRIERS = new Set([-2, 6, 7, 8, 12, 13, 14, 15, 16]);

  function clearExpansion() {
    newUrbanCells.clear();
    lastUrbanPop = 0;
    lastSimYear = 0;
    urbanStats.added = 0;
    urbanStats.blockedLegal = 0;
    urbanStats.legalLostNoShield = 0;
    urbanStats.blockedPredios = 0;
    urbanStats.blockedVoluntaryBreached = 0;
    urbanStats.edgeEncroached = 0;
    urbanStats.leapfrogged = 0;
    urbanStats.prediosLostNoShield = 0;
    urbanStats.blockedLogged = 0;
    const noteEl = document.getElementById('stiDemoApplyNote');
    if (noteEl && /Expansi[o\u00f3]n nueva/i.test(noteEl.textContent || '')) {
      noteEl.textContent = noteEl.dataset.baseText || '';
      noteEl.style.color = '#94a3b8';
    }
  }

  function seedInitialUrban({ grid, cols, rows, activeBasin }) {
    lastUrbanPop = 0;
    lastSimYear = 0;
    window._stiManualPmax = false;
    window._stiLivePmax = 0;
    pendingUrbanHa = 0;
    newUrbanCells.clear();
    lastGridDims = { cols, rows };
    urbanStats = { seeded: 0, added: 0, blockedLegal: 0, legalLostNoShield: 0, blockedPredios: 0, blockedVoluntaryBreached: 0, edgeEncroached: 0, leapfrogged: 0, prediosLostNoShield: 0, blockedSlope: 0, blockedLogged: 0 };
    if (!grid || !activeBasin || !activeBasin.viewport) { activeSeedsCache = []; return 0; }

    const seeds = getSeedCells(cols, rows, activeBasin, grid);
    activeSeedsCache = seeds;
    if (!seeds.length) return 0;
    const protMask = buildProtectedMask(cols, rows, activeBasin);
    const apMod = window.STIAreasProtegidas;
    const legalMask = (apMod && apMod.buildLegalMask) ? apMod.buildLegalMask(cols, rows, activeBasin) : null;

    let seeded = 0;
    for (const s of seeds) {
      const code = grid[s.r] && grid[s.r][s.c];
      if (code === -2 || HARD_BARRIERS.has(code)) continue;
      if (legalMask && legalMask[s.r * cols + s.c]) continue;
      if (protMask[s.r * cols + s.c]) continue;
      grid[s.r][s.c] = 7;
      seeded++;
    }
    urbanStats.seeded = seeded;
    ensureBarrierControlsUI();
    return seeded;
  }

  function ensureBarrierControlsUI() {
    if (document.getElementById('stiPrediosShieldToggle')) return;
    const noteEl = document.getElementById('stiDemoApplyNote');
    if (!noteEl || !noteEl.parentElement) return;
    const box = document.createElement('div');
    box.id = 'stiUrbanBarrierControls';
    box.style.cssText = 'margin-top:6px;padding:6px 8px;border-radius:6px;background:rgba(15,23,42,0.72);border:1px solid rgba(56,189,248,0.28);font-size:0.70rem;display:flex;flex-direction:column;gap:4px;';
    box.innerHTML = `
      <label style="display:flex;align-items:center;gap:6px;cursor:pointer;color:#e2e8f0;" title="Desactivalo para simular un escenario contrafactual SIN la barrera protectora de los predios de conservacion.">
        <input type="checkbox" id="stiPrediosShieldToggle" ${prediosShieldEnabled ? 'checked' : ''} />
        <span>🛡️ <strong>Barrera Predios de Conservación</strong> <em style="color:#94a3b8;">(apagar = contrafactual)</em></span>
      </label>
      <label style="display:flex;align-items:center;gap:6px;cursor:pointer;color:#e2e8f0;" title="Desactivalo para simular sin restriccion de figuras legales reales (resguardos/parques/reservas).">
        <input type="checkbox" id="stiLegalShieldToggle" ${legalShieldEnabled ? 'checked' : ''} />
        <span>⚖️ <strong>Barrera Legal (SIDAP)</strong></span>
      </label>
      <label style="display:flex;align-items:center;gap:6px;cursor:pointer;color:#cbd5e1;" title="Modela la presion real en bordes de predios voluntarios y el salto urbano sobre barreras hacia zonas externas o mas altas sin proteccion.">
        <input type="checkbox" id="stiEdgeLeapToggle" ${edgeAndLeapEnabled ? 'checked' : ''} />
        <span>⚠️ Presión en bordes y salto de barrera (zonas altas/externas)</span>
      </label>
    `;
    noteEl.parentElement.insertBefore(box, noteEl);
    const cbS = document.getElementById('stiPrediosShieldToggle');
    const cbLeg = document.getElementById('stiLegalShieldToggle');
    if (cbLeg) cbLeg.addEventListener('change', e => { legalShieldEnabled = !!e.target.checked; if (window.App && window.App.render) window.App.render(); });
    const cbL = document.getElementById('stiEdgeLeapToggle');
    if (cbS) cbS.addEventListener('change', e => {
      prediosShieldEnabled = !!e.target.checked;
      if (window.App && window.App.render) window.App.render();
    });
    if (cbL) cbL.addEventListener('change', e => {
      edgeAndLeapEnabled = !!e.target.checked;
      if (window.App && window.App.render) window.App.render();
    });
  }

  let lastUrbanHomes = 0;
  function expandUrbanYear({ grid, elevGrid, cols, rows, haPerCell, totalPop, activeBasin, simYear, addLog }) {
    ensureBarrierControlsUI();
    if (!grid || !activeBasin || !activeBasin.viewport || !Number.isFinite(totalPop)) return null;

    if (simYear < lastSimYear || simYear === 0 || lastUrbanPop <= 0) {
      if (simYear < lastSimYear || simYear === 0) {
        newUrbanCells.clear();
        pendingUrbanHa = 0;
        urbanStats.added = 0;
        urbanStats.blockedVoluntaryBreached = 0;
        urbanStats.edgeEncroached = 0;
        urbanStats.leapfrogged = 0;
        urbanStats.prediosLostNoShield = 0;
      }
      lastUrbanPop = totalPop; lastUrbanHomes = 0;
    }
    lastSimYear = simYear;
    lastGridDims = { cols, rows };

    const sum = computeSummary(activeRow);
    const urbanFrac = sum ? sum.urbanFrac : 0.35;
    const archId = (sum && sum.suggestedArchetype) || (urbanFrac > 0.7 ? 'urbano' : (urbanFrac > 0.4 ? 'mixto' : 'rural'));
    const itMod = window.STIInfraTech;
    const dhvNow = (itMod && itMod.getDynamicDhv) ? itMod.getDynamicDhv(archId, simYear, sum && sum.dhvOverride) : (urbanFrac > 0.7 ? 2.9 : (urbanFrac > 0.4 ? 3.0 : 3.1));
    const curHomes = totalPop / Math.max(1, dhvNow);
    if (lastUrbanHomes <= 0) lastUrbanHomes = curHomes;
    const vivPerHa = urbanFrac > 0.7 ? 38 : (urbanFrac > 0.4 ? 22 : 12);
    const densHabHa = vivPerHa * dhvNow;
    const cellHa = Math.max(0.005, Number(haPerCell) || 1);
    const cellMeters = Math.sqrt(cellHa * 10000);

    const deltaHomes = Math.max(0, curHomes - lastUrbanHomes);
    lastUrbanPop = totalPop; lastUrbanHomes = curHomes;
    if (deltaHomes > 0 && urbanFrac > 0.02) pendingUrbanHa += (deltaHomes * Math.max(0.35, urbanFrac)) / vivPerHa;

    let curUrban = 0;
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        if (grid[r][c] === 7) curUrban++;
      }
    }

    const targetCells = Math.ceil(((totalPop * urbanFrac) / densHabHa) / cellHa);
    const needFromTarget = Math.max(0, Math.min(8, targetCells - curUrban));
    const needFromDelta = Math.floor(pendingUrbanHa / cellHa);
    if (needFromDelta > 0) pendingUrbanHa -= needFromDelta * cellHa;

    const need = Math.min(18, Math.max(needFromDelta, needFromTarget));
    if (need <= 0) return null;

    const seeds = getSeedCells(cols, rows, activeBasin, grid);
    activeSeedsCache = seeds;
    const protMask = buildProtectedMask(cols, rows, activeBasin);
    const apMod = window.STIAreasProtegidas;
    const legalMask = (apMod && apMod.buildLegalMask) ? apMod.buildLegalMask(cols, rows, activeBasin) : null;
    const volResistPct = (apMod && apMod.getVoluntaryResistancePct) ? apMod.getVoluntaryResistancePct() : 50;

    const candidates = [];
    const seen = new Uint8Array(cols * rows);
    let blockedLegalNow = 0;
    let blockedPrediosNow = 0;
    let breachedVoluntaryNow = 0;
    let legalLostNoShieldNow = 0;
    let edgeEncroachedNow = 0;
    let leapfroggedNow = 0;
    let prediosLostNoShieldNow = 0;
    let blockedSlopeNow = 0;

    const evalCandidate = (r, c, isLeapfrog = false) => {
      if (r < 0 || r >= rows || c < 0 || c >= cols) return;
      const idx = r * cols + c;
      if (seen[idx]) return;
      seen[idx] = 1;

      const code = grid[r][c];
      if (HARD_BARRIERS.has(code)) return;

      let isNoShieldLegal = false;
      if (legalMask && legalMask[idx]) {
        if (legalShieldEnabled) {
          blockedLegalNow++;
          return;
        }
        isNoShieldLegal = true;
      }

      let urbNb = 0;
      for (let dr = -1; dr <= 1; dr++) {
        for (let dc = -1; dc <= 1; dc++) {
          if (dr === 0 && dc === 0) continue;
          const nr = r + dr, nc = c + dc;
          if (nr >= 0 && nr < rows && nc >= 0 && nc < cols && grid[nr][nc] === 7) urbNb++;
        }
      }

      let isVoluntaryPredio = false;
      let isEdgeBreach = false;
      let isNoShieldPredio = false;
      if (protMask[idx]) {
        isVoluntaryPredio = true;
        if (!prediosShieldEnabled) {
          isNoShieldPredio = true;
        } else {
          const baseResist = Math.max(0, Math.min(1, volResistPct / 100));
          const edgePenalty = (edgeAndLeapEnabled && urbNb >= 2) ? 0.28 : ((edgeAndLeapEnabled && urbNb === 1) ? 0.12 : 0.0);
          const effResist = Math.max(0.15, baseResist - edgePenalty);
          if (Math.random() < effResist) {
            blockedPrediosNow++;
            return;
          }
          if (urbNb >= 1) isEdgeBreach = true;
        }
      }

      let slopePct = 8;
      if (elevGrid && elevGrid[r] && Number.isFinite(elevGrid[r][c])) {
        const z0 = elevGrid[r][c];
        let maxDz = 0;
        const nbs = [[r - 1, c], [r + 1, c], [r, c - 1], [r, c + 1]];
        for (const [nr, nc] of nbs) {
          if (nr >= 0 && nr < rows && nc >= 0 && nc < cols && elevGrid[nr] && Number.isFinite(elevGrid[nr][nc])) {
            const dz = Math.abs(elevGrid[nr][nc] - z0);
            if (dz > maxDz) maxDz = dz;
          }
        }
        slopePct = (maxDz / Math.max(20, cellMeters)) * 100;
        const maxAllowedSlope = edgeAndLeapEnabled ? 48 : 38;
        if (slopePct > maxAllowedSlope) {
          blockedSlopeNow++;
          return;
        }
      }

      let seedScore = 0;
      if (seeds.length) {
        let bestSeed = 0;
        for (const s of seeds) {
          const d = Math.hypot(r - s.r, c - s.c);
          const sc = (s.weight * 16) / (1 + d * 0.35);
          if (sc > bestSeed) bestSeed = sc;
        }
        seedScore = bestSeed;
      }

      const landScore = (code === 0 || code === 1) ? 28 : ((code === 2 || code === 3) ? 14 : (code === 4 ? 4 : 8));
      const flatScore = Math.max(0, 22 - slopePct * 0.45);
      const voluntaryPenalty = (isVoluntaryPredio && prediosShieldEnabled) ? 10 : 0;
      const leapPenalty = isLeapfrog ? 6 : 0;
      const score = landScore + seedScore + flatScore + urbNb * 5.5 - voluntaryPenalty - leapPenalty + Math.random() * 2.5;
      candidates.push({ r, c, score, isVoluntaryPredio, isEdgeBreach, isNoShieldPredio, isNoShieldLegal, isLeapfrog });
    };

    for (const s of seeds) {
      for (let dr = -1; dr <= 1; dr++) {
        for (let dc = -1; dc <= 1; dc++) evalCandidate(s.r + dr, s.c + dc, false);
      }
    }
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        if (grid[r][c] !== 7) continue;
        for (let dr = -1; dr <= 1; dr++) {
          for (let dc = -1; dc <= 1; dc++) {
            if (dr !== 0 || dc !== 0) evalCandidate(r + dr, c + dc, false);
          }
        }
      }
    }

    const barrierPressure = (blockedPrediosNow + blockedLegalNow + blockedSlopeNow) > 0;
    if (edgeAndLeapEnabled && (candidates.length < need || barrierPressure)) {
      const leapOffsets = [
        [-2, 0], [2, 0], [0, -2], [0, 2], [-2, -2], [-2, 2], [2, -2], [2, 2],
        [-3, 0], [3, 0], [0, -3], [0, 3], [-4, 0], [4, 0], [0, -4], [0, 4],
        [-3, -3], [-3, 3], [3, -3], [3, 3], [-5, 0], [5, 0], [0, -5], [0, 5]
      ];
      for (const s of seeds) {
        for (const [dr, dc] of leapOffsets) evalCandidate(s.r + dr, s.c + dc, true);
      }
      for (let r = 0; r < rows; r += 2) {
        for (let c = 0; c < cols; c += 2) {
          if (grid[r][c] !== 7) continue;
          for (const [dr, dc] of leapOffsets) evalCandidate(r + dr, c + dc, true);
        }
      }
    }

    candidates.sort((a, b) => b.score - a.score);
    let added = 0;
    for (let i = 0; i < Math.min(need, candidates.length); i++) {
      const pick = candidates[i];
      grid[pick.r][pick.c] = 7;
      newUrbanCells.add(pick.r * cols + pick.c);
      if (pick.isVoluntaryPredio) breachedVoluntaryNow++;
      if (pick.isEdgeBreach) edgeEncroachedNow++;
      if (pick.isNoShieldPredio) prediosLostNoShieldNow++;
      if (pick.isNoShieldLegal) legalLostNoShieldNow++;
      if (pick.isLeapfrog) leapfroggedNow++;
      added++;
    }

    urbanStats.added += added;
    urbanStats.blockedLegal = Math.max(urbanStats.blockedLegal || 0, blockedLegalNow);
    urbanStats.blockedPredios = Math.max(urbanStats.blockedPredios, blockedPrediosNow);
    urbanStats.blockedVoluntaryBreached = (urbanStats.blockedVoluntaryBreached || 0) + breachedVoluntaryNow;
    urbanStats.edgeEncroached = (urbanStats.edgeEncroached || 0) + edgeEncroachedNow;
    urbanStats.prediosLostNoShield = (urbanStats.prediosLostNoShield || 0) + prediosLostNoShieldNow;
    urbanStats.legalLostNoShield = (urbanStats.legalLostNoShield || 0) + legalLostNoShieldNow;
    urbanStats.leapfrogged = (urbanStats.leapfrogged || 0) + leapfroggedNow;
    urbanStats.blockedSlope = Math.max(urbanStats.blockedSlope, blockedSlopeNow);

    const noteEl = document.getElementById('stiDemoApplyNote');
    if (noteEl && (urbanStats.added > 0 || urbanStats.blockedLegal > 0 || urbanStats.blockedPredios > 0)) {
      const blkL = urbanStats.blockedLegal > 0 ? ` \u00b7 \u{1F6E1}\uFE0F ${urbanStats.blockedLegal} SIDAP bloq.` : '';
      const brL  = urbanStats.legalLostNoShield > 0 ? ` \u00b7 \u{1F6A8} ${urbanStats.legalLostNoShield} SIDAP inv.` : '';
      const blkP = urbanStats.blockedPredios > 0 ? ` \u00b7 \u{1F33F} ${urbanStats.blockedPredios} PSA bloq.` : '';
      const brP  = urbanStats.blockedVoluntaryBreached > 0 ? ` \u00b7 \u26A0\uFE0F ${urbanStats.blockedVoluntaryBreached} PSA inv.` : '';
      if (!noteEl.dataset.baseText && !/Expansi[o\u00f3]n nueva/i.test(noteEl.textContent || '')) noteEl.dataset.baseText = noteEl.textContent || '';
      noteEl.textContent = `Expansi\u00f3n nueva (coral): +${urbanStats.added} celdas urb.${blkL}${brL}${blkP}${brP}`;
      noteEl.style.color = '#fda4af';
    }

    if ((blockedLegalNow > 0 || blockedPrediosNow > 0) && urbanStats.blockedLogged === 0 && typeof addLog === 'function') {
      urbanStats.blockedLogged = 1;
      const parts = [];
      if (blockedLegalNow > 0) parts.push(`Áreas Protegidas legales blindaron ${blockedLegalNow} celdas`);
      if (blockedPrediosNow > 0) parts.push(`predios voluntarios (${volResistPct}% resistencia) frenaron ${blockedPrediosNow} celdas`);
      addLog(`Barrera activa: ${parts.join(' y ')}.`, 'info');
    }

    return {
      added,
      blockedLegal: blockedLegalNow,
      blockedPredios: blockedPrediosNow,
      breachedVoluntary: breachedVoluntaryNow,
      blockedSlope: blockedSlopeNow
    };
  }

  // ================= APLICAR MAGNITUDES REALES A LA CABINA (IDs EXACTOS) =================
  function applyToCabin(silent = false, fromLoad = false) {
    const sum = computeSummary(activeRow);
    if (!sum) return false;

    const popInp  = document.getElementById('stiInitPop');
    const pmaxInp = document.getElementById('stiPmaxInput');

    if (popInp) {
      popInp.value = String(sum.p2026);
      popInp.dispatchEvent(new Event('input', { bubbles: true }));
    }
    if (pmaxInp) {
      pmaxInp.value = String(sum.pMax);
      pmaxInp.dispatchEvent(new Event('input', { bubbles: true }));
    }
    window.dispatchEvent(new CustomEvent('sti:demo-calibrated', { detail: Object.assign({}, sum, { fromLoad, forceApply: !silent }) }));

    if (!silent) {
      const st = document.getElementById('stiDemoApplyNote');
      if (st) {
        const uPct = Math.round(sum.urbanFrac * 100);
        const pyrTag = sum.officialPyramid ? (sum.officialPyramid.inherited ? ` · pirámide heredada 21g (correg. ${sum.officialPyramid.corregPadre || '?'})` : ' · pirámide oficial 21g') : '';
        st.textContent = `Calibrado: P(2026)=${sum.p2026.toLocaleString('es-CO')} · Pmax=${sum.pMax.toLocaleString('es-CO')} · ${sum.suggestedArchetype} (${uPct}%)${pyrTag}`;
        st.style.color = '#6ee7b7';
      }
    }
    return true;
  }

  // ================= VISUALIZACIÓN DE EXPANSIÓN NUEVA Y SEMILLAS =================
  function renderUrbanSeeds(ctx, ox, oy, mapW, mapH, forceMode) {
    const _v = window._stiActiveView;
    if (_v === 'conservacion') return 0;
    if (_v === 'urbano' && !forceMode) return 0;
    const Supa = window.STISupabase;
    const ab = Supa && Supa.getActiveBasin();
    if (!ab || !ab.viewport) return 0;

    if (newUrbanCells.size > 0 && lastGridDims.cols > 0 && lastGridDims.rows > 0) {
      const cw = mapW / lastGridDims.cols;
      const ch = mapH / lastGridDims.rows;
      ctx.save();
    ctx.beginPath(); ctx.rect(ox, oy, mapW, mapH); ctx.clip();
      if (Supa.clipToBasin) Supa.clipToBasin(ctx, ox, oy, mapW, mapH);
      ctx.fillStyle = forceMode ? 'rgba(255, 107, 74, 0.78)' : 'rgba(244, 63, 94, 0.56)';
      ctx.strokeStyle = forceMode ? 'rgba(255, 237, 213, 0.90)' : 'rgba(253, 164, 175, 0.85)';
      ctx.lineWidth = Math.max(0.6, Math.min(1.3, cw * 0.18));
      for (const idx of newUrbanCells) {
        const r = Math.floor(idx / lastGridDims.cols);
        const c = idx % lastGridDims.cols;
        const x = ox + c * cw;
        const y = oy + r * ch;
        ctx.fillRect(x, y, cw, ch);
        if (cw >= 3) ctx.strokeRect(x + 0.3, y + 0.3, cw - 0.6, ch - 0.6);
      }
      ctx.restore();
    }

    if (!showSeeds) return newUrbanCells.size;
    const vp = ab.viewport;
    const toX = lon => ox + ((lon - vp.vxMin) / vp.spanX) * mapW;
    const toY = lat => oy + ((vp.vyMax - lat) / vp.spanY) * mapH;
    const sum = computeSummary(activeRow);
    const growthFactor = sum ? Math.max(0.85, Math.min(2.1, 1 + sum.rAnualPct * 0.25)) : 1;

    const list = activeSeedsCache.length ? activeSeedsCache : (() => {
      const lyrs = Supa.getActiveLayers && Supa.getActiveLayers();
      if (!lyrs) return [];
      return [
        ...(lyrs.cabeceras_municipales || []).map(x => ({ ...x, snapLon: x.lon, snapLat: x.lat, snapped: false, kind: 'cabecera' })),
        ...(lyrs.centros_poblados || []).map(x => ({ ...x, snapLon: x.lon, snapLat: x.lat, snapped: false, kind: 'centro_poblado' }))
      ];
    })();

    ctx.save();
    for (const s of list) {
      const sx = toX(s.snapLon), sy = toY(s.snapLat);
      if (sx < ox || sx > ox + mapW || sy < oy || sy > oy + mapH) continue;

      if (s.snapped) {
        const rx = toX(s.lon), ry = toY(s.lat);
        ctx.beginPath();
        ctx.moveTo(rx, ry);
        ctx.lineTo(sx, sy);
        ctx.strokeStyle = 'rgba(244, 63, 94, 0.45)';
        ctx.lineWidth = 1;
        ctx.setLineDash([2, 2]);
        ctx.stroke();
        ctx.setLineDash([]);
      }

      const isCab = s.kind === 'cabecera';
      ctx.beginPath();
      ctx.arc(sx, sy, (isCab ? 10 : 6.5) * growthFactor, 0, Math.PI * 2);
      ctx.strokeStyle = isCab ? 'rgba(244, 63, 94, 0.80)' : 'rgba(250, 204, 21, 0.76)';
      ctx.lineWidth = isCab ? 1.4 : 1.1;
      ctx.setLineDash(isCab ? [3, 2] : [2, 2]);
      ctx.stroke();
      ctx.setLineDash([]);
    }
    ctx.restore();
  }

  // ================= MINI-GRÁFICA 1985–2060 Y PANEL EN CABINA =================
  function drawDemoChart() {
    const cv = document.getElementById('cvDemoCurve');
    if (!cv || !activeRow) return;
    const ctx = cv.getContext('2d');
    const w = cv.width, h = cv.height;
    ctx.clearRect(0, 0, w, h);

    const years = [];
    for (let y = 1985; y <= 2060; y += 3) years.push(y);
    const activePts = years.map(y => Math.max(0, evalPopulation(activeRow, y, modelMode)));
    const expPts    = years.map(y => Math.max(0, evalRaw(activeRow, y, 'exponencial') || 0));

    const maxV = Math.max(100, ...activePts, ...expPts) * 1.12;
    const pL = 36, pR = 6, pT = 8, pB = 15;
    const pw = w - pL - pR, ph = h - pT - pB;
    const xOf = y => pL + ((y - 1985) / (2060 - 1985)) * pw;
    const yOf = v => pT + ph - (Math.max(0, v) / maxV) * ph;

    ctx.strokeStyle = 'rgba(148,163,184,0.16)';
    ctx.beginPath();
    ctx.moveTo(pL, pT); ctx.lineTo(pL + pw, pT);
    ctx.moveTo(pL, pT + ph * 0.5); ctx.lineTo(pL + pw, pT + ph * 0.5);
    ctx.moveTo(pL, pT + ph); ctx.lineTo(pL + pw, pT + ph);
    ctx.stroke();

    const x26 = xOf(2026);
    ctx.strokeStyle = 'rgba(250, 204, 21, 0.55)';
    ctx.setLineDash([3, 2]);
    ctx.beginPath();
    ctx.moveTo(x26, pT); ctx.lineTo(x26, pT + ph);
    ctx.stroke();
    ctx.setLineDash([]);

    if (expPts.some(v => v > 0)) {
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.45)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      years.forEach((y, i) => {
        const x = xOf(y), py = yOf(expPts[i]);
        if (i === 0) ctx.moveTo(x, py); else ctx.lineTo(x, py);
      });
      ctx.stroke();
    }

    ctx.strokeStyle = '#38bdf8';
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    years.forEach((y, i) => {
      const x = xOf(y), py = yOf(activePts[i]);
      if (i === 0) ctx.moveTo(x, py); else ctx.lineTo(x, py);
    });
    ctx.stroke();

    const p26 = evalPopulation(activeRow, 2026, modelMode);
    ctx.beginPath();
    ctx.arc(x26, yOf(p26), 3, 0, Math.PI * 2);
    ctx.fillStyle = '#fde047';
    ctx.fill();

    const fmt = v => v >= 1e6 ? `${(v / 1e6).toFixed(1)}M` : (v >= 1000 ? `${(v / 1000).toFixed(1)}k` : String(Math.round(v)));
    ctx.fillStyle = '#94a3b8'; ctx.font = '8px monospace'; ctx.textAlign = 'right';
    ctx.fillText(fmt(maxV), pL - 3, pT + 6);
    ctx.fillText(fmt(maxV * 0.5), pL - 3, pT + ph * 0.5 + 3);
    ctx.fillText('0', pL - 3, pT + ph);

    ctx.textAlign = 'left'; ctx.fillText('1985', pL, h - 3);
    ctx.fillStyle = '#fde047'; ctx.textAlign = 'center'; ctx.fillText('2026', x26, h - 3);
    ctx.fillStyle = '#94a3b8'; ctx.textAlign = 'right'; ctx.fillText('2060', pL + pw, h - 3);
  }

  function updateDemoUI() {
    const box = document.getElementById('stiDemoBox');
    if (!box) return;
    if (!activeRow) {
      box.style.display = 'none';
      return;
    }
    box.style.display = 'block';
    const sum = computeSummary(activeRow);
    const metaEl = document.getElementById('stiDemoMeta');
    const kpiEl  = document.getElementById('stiDemoKpis');

    if (metaEl) {
      const srcTag = demoData.modo === 'exacta'
        ? 'Ajuste exacto en matriz'
        : `Agregada de ${demoData.n_subcuencas} subcuencas`;
      const r2Txt = activeRow.mejor_r2 ? ` · R² ${Number(activeRow.mejor_r2).toFixed(3)}` : '';
      metaEl.textContent = `${srcTag}${r2Txt} · ${sum.usedModel}`;
    }

    if (kpiEl) {
      const sign = sum.rAnualPct >= 0 ? '+' : '';
      kpiEl.innerHTML = `
        <div><span>P(1985)</span><strong>${Math.round(sum.p1985).toLocaleString('es-CO')}</strong></div>
        <div><span>P(2026)</span><strong style="color:#fde047;">${sum.p2026.toLocaleString('es-CO')}</strong></div>
        <div><span>P(2042)</span><strong>${sum.p2042.toLocaleString('es-CO')}</strong></div>
        <div><span>Pmax / r</span><strong>${sum.pMax.toLocaleString('es-CO')} (${sign}${sum.rAnualPct.toFixed(2)}%/a)</strong></div>
      `;
    }
    drawDemoChart();
  }

  function injectCabinUI() {
    if (document.getElementById('stiDemoBox')) return;
    const gnwBtn = document.getElementById('btnOpenGNW');
    if (!gnwBtn || !gnwBtn.parentNode) return;

    const st = document.createElement('style');
    st.textContent = `
      #stiDemoKpis { display:grid; grid-template-columns:1fr 1fr; gap:4px; margin:5px 0; font-size:0.70rem; }
      #stiDemoKpis > div { background:rgba(15,23,42,0.75); border:1px solid rgba(56,189,248,0.22); border-radius:4px; padding:3px 5px; }
      #stiDemoKpis span { display:block; color:#94a3b8; font-size:0.64rem; }
      #stiDemoKpis strong { color:#bae6fd; }
    `;
    document.head.appendChild(st);

    const box = document.createElement('div');
    box.id = 'stiDemoBox';
    box.style.cssText = 'display:none; margin-top:7px; padding-top:6px; border-top:1px solid rgba(56,189,248,0.28); font-size:0.72rem;';
    box.innerHTML = `
      <div style="font-size:0.71rem; color:#7dd3fc; font-weight:700; margin-bottom:2px;">Motor Demográfico Real (v7.1 · Matriz Maestra)</div>
      <div id="stiDemoMeta" style="font-size:0.68rem; color:#94a3b8; margin-bottom:4px;"></div>
      <div id="stiDemoKpis"></div>
      <canvas id="cvDemoCurve" width="250" height="82" style="width:100%; height:82px; background:#050b16; border:1px solid rgba(148,163,184,0.2); border-radius:5px; display:block;"></canvas>
      <div style="display:flex; gap:4px; margin-top:5px; align-items:center;">
        <select id="stiDemoModelSel" style="flex:1; font-size:0.70rem; padding:2px 4px;">
          <option value="auto" selected>Modelo: Auto SIHCLI (seguro)</option>
          <option value="logistico">Logístico (K)</option>
          <option value="exponencial">Exponencial</option>
          <option value="lineal">Lineal</option>
          <option value="polinomial">Polinomial 3 (1985–2042)</option>
        </select>
        <button class="btn sm" id="btnDemoApply" style="font-size:0.69rem;" title="Aplicar P(2026), Pmax y pirámide real">Aplicar</button>
      </div>
      <label class="slider-inline" style="margin-top:4px; font-size:0.70rem;">
        <input type="checkbox" id="stiDemoSeedsChk" />
        <span>Halos semillas urbanas (cabeceras + c. poblados)</span>
      </label>
      <div id="stiDemoApplyNote" style="font-size:0.67rem; color:#94a3b8; margin-top:3px;"></div>
    `;
    gnwBtn.parentNode.insertBefore(box, gnwBtn);

    document.getElementById('stiDemoModelSel')?.addEventListener('change', e => {
      modelMode = e.target.value;
      updateDemoUI();
      applyToCabin(false);
    });
    document.getElementById('btnDemoApply')?.addEventListener('click', () => applyToCabin(false));
    document.getElementById('stiDemoSeedsChk')?.addEventListener('change', e => {
      showSeeds = !!e.target.checked;
      if (window.App && window.App.render) window.App.render();
    });
  }

  // ================= ENLACE CON STISupabase =================
  let demoLoadSeq = 0;
  async function loadForBasin(payload, deferApply = false) {
    if (!payload) return;
    const mySeq = ++demoLoadSeq;
    demoData = null; activeRow = null; urbanRow = null; ruralRow = null;
    cachedProtKey = ''; cachedProtMask = null; newUrbanCells.clear(); activeSeedsCache = [];
    try {
      const res = await callRPC('obs_cuenca_demografia', { p_nivel: String(payload.nivel || 'nss1').toLowerCase(), p_codigo: String(payload.codigo || ''), p_nombre: String(payload.nombre || '') });
      if (mySeq !== demoLoadSeq) return;
      demoData = res;
      const filas = (res && Array.isArray(res.filas)) ? res.filas : [];
      activeRow = filas.find(f => String(f.area || '').toLowerCase() === 'total') || filas[0] || null;
      urbanRow  = filas.find(f => String(f.area || '').toLowerCase() === 'urbana') || null;
      ruralRow  = filas.find(f => String(f.area || '').toLowerCase() === 'rural') || null;
      updateDemoUI();
      if (!deferApply) {
        if (activeRow) setTimeout(() => { if (mySeq === demoLoadSeq) applyToCabin(false, true); }, 180);
        else window.dispatchEvent(new CustomEvent('sti:demo-cleared'));
      }
    } catch (err) {
      if (mySeq !== demoLoadSeq) return;
      console.warn('[v5.8] Error consultando demografía maestra:', err);
      demoData = null; activeRow = null; urbanRow = null; ruralRow = null;
      window.dispatchEvent(new CustomEvent('sti:demo-cleared')); updateDemoUI();
    }
  }

  function hookSupabase() {
    const Supa = window.STISupabase;
    if (!Supa || Supa._demoHooked) return;
    Supa._demoHooked = true;

    const origFetch = Supa.fetchBasinLayers;
    const origRender = Supa.renderOverlayLayers;
    const origClear = Supa.clearActiveBasin;

    Supa.fetchBasinLayers = async function(payload) {
      const [baseRes] = await Promise.allSettled([
        origFetch ? origFetch.call(Supa, payload) : Promise.resolve(null),
        loadForBasin(payload, true)
      ]);
      // [v7.3.5] La aplicacion determinista se dispara en sti_engine.js al finalizar todos los wrappers
      if (baseRes.status === 'fulfilled') return baseRes.value;
      throw baseRes.reason;
    };

    Supa.renderOverlayLayers = function(ctx, ox, oy, mapW, mapH) {
      if (origRender) origRender.call(Supa, ctx, ox, oy, mapW, mapH);
      renderUrbanSeeds(ctx, ox, oy, mapW, mapH);
    };

    Supa.clearActiveBasin = function() {
      demoData = null;
      activeRow = null;
      urbanRow = null;
      ruralRow = null;
      cachedProtKey = '';
      cachedProtMask = null;
      newUrbanCells.clear();
      activeSeedsCache = [];
      updateDemoUI();
      if (origClear) return origClear.call(Supa);
    };
  }

  function init() {
    hookSupabase();
    injectCabinUI();
    window.STIDemografia = {
      getData: () => demoData,
      getActiveRow: () => activeRow,
      getSummary: () => computeSummary(activeRow),
      getPopulationAtSimYear: simYear => activeRow ? Math.max(10, Math.round(evalPopulation(activeRow, BASE_SIM_YEAR + (Number(simYear) || 0)))) : null,
      getPyramidWeights: () => { const s = computeSummary(activeRow); return s ? s.pyramidWeights : null; },
      getOfficialPyramid: () => buildOfficialPyramid(activeRow),
      clearExpansion,
      renderUrbanSeeds,
      reconcileCohorts,
      seedInitialUrban,
      expandUrbanYear,
      getUrbanStats: () => ({ ...urbanStats }),
      getNewUrbanCount: () => newUrbanCells.size,
      getUrbanExpansionMeta: () => ({
        legalShieldEnabled,
        legalLostNoShield: urbanStats.legalLostNoShield || 0,
        blockedVoluntaryBreached: urbanStats.blockedVoluntaryBreached || 0,
        prediosShieldEnabled,
        edgeAndLeapEnabled,
        added: urbanStats.added || 0,
        edgeEncroached: urbanStats.edgeEncroached || 0,
        leapfrogged: urbanStats.leapfrogged || 0,
        prediosLostNoShield: urbanStats.prediosLostNoShield || 0,
        blockedPredios: urbanStats.blockedPredios || 0,
        blockedLegal: urbanStats.blockedLegal || 0
      }),
      applyToCabin
    };
  }

  hookSupabase();
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => setTimeout(init, 160));
  } else {
    setTimeout(init, 160);
  }
})();