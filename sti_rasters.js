/* ============================================================================
   OBSERVATORIO DE VIDA ARTIFICIAL Y SEGURIDAD TERRITORIAL v5.4.1
   Módulo: sti_rasters.js
   - Lectura remota parcial (GeoTIFF teselado) desde Supabase Storage:
       1a. Cob25m_WGS84.tif (EPSG:4326 · Corine 1-13 · NoData=15 · Centro Ant.)
       1b. Cob2026_Actualizada.tif (EPSG:4326 · Dynamic World 0-8 · Antioquia)
       2.  DemAntioquia_EPSG3116.tif (Proyección real verificada: EPSG:9377)
       3.  PPAMAnt.tif (EPSG:4326 · Precipitación Media Multianual mm/año)
   - v5.4.1: Selector Cob25m vs Cob2026 con fallback automático por BBox,
     detector de esquema corregido (no confunde CLC 10 con ESA), preservación
     de embalses en malla HD y leyenda nativa CLC 1-13 / Dynamic World.
   ============================================================================ */
(() => {

  function buildHydroMainStem(insideMask, elevGrid, rows, cols, cellMeters) {
    let outR = -1, outC = -1, minZ = Infinity;
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        if (!insideMask[r][c]) continue;
        const z = elevGrid[r][c];
        if (z < minZ) { minZ = z; outR = r; outC = c; }
      }
    }
    if (outR < 0) return null;

    const total = rows * cols;
    const visited = new Uint8Array(total);
    const parent = new Int32Array(total).fill(-1);
    const order = [];

    const heapZ = [];
    const heapIdx = [];
    const pushH = (z, idx) => {
      let i = heapZ.length;
      heapZ.push(z); heapIdx.push(idx);
      while (i > 0) {
        const p = (i - 1) >> 1;
        if (heapZ[p] <= heapZ[i]) break;
        const tz = heapZ[p], ti = heapIdx[p];
        heapZ[p] = heapZ[i]; heapIdx[p] = heapIdx[i];
        heapZ[i] = tz; heapIdx[i] = ti;
        i = p;
      }
    };
    const popH = () => {
      const z = heapZ[0], idx = heapIdx[0];
      const lz = heapZ.pop(), li = heapIdx.pop();
      if (heapZ.length) {
        heapZ[0] = lz; heapIdx[0] = li;
        let i = 0, n = heapZ.length;
        while (true) {
          let l = (i << 1) + 1, r = l + 1, sm = i;
          if (l < n && heapZ[l] < heapZ[sm]) sm = l;
          if (r < n && heapZ[r] < heapZ[sm]) sm = r;
          if (sm === i) break;
          const tz = heapZ[i], ti = heapIdx[i];
          heapZ[i] = heapZ[sm]; heapIdx[i] = heapIdx[sm];
          heapZ[sm] = tz; heapIdx[sm] = ti;
          i = sm;
        }
      }
      return { z, idx };
    };

    const startIdx = outR * cols + outC;
    visited[startIdx] = 1;
    pushH(minZ, startIdx);

    const dirs = [[-1,0],[1,0],[0,-1],[0,1],[-1,-1],[-1,1],[1,-1],[1,1]];
    while (heapZ.length) {
      const { z: fz, idx } = popH();
      order.push(idx);
      const r = Math.floor(idx / cols), c = idx % cols;
      for (let d = 0; d < 8; d++) {
        const nr = r + dirs[d][0], nc = c + dirs[d][1];
        if (nr < 0 || nr >= rows || nc < 0 || nc >= cols || !insideMask[nr][nc]) continue;
        const nIdx = nr * cols + nc;
        if (visited[nIdx]) continue;
        visited[nIdx] = 1;
        parent[nIdx] = idx;
        const nfz = Math.max(elevGrid[nr][nc], fz + 0.001);
        pushH(nfz, nIdx);
      }
    }

    const acc = new Int32Array(total).fill(1);
    for (let i = order.length - 1; i >= 0; i--) {
      const idx = order[i], p = parent[idx];
      if (p >= 0) acc[p] += acc[idx];
    }

    const revPath = [];
    const seen = new Uint8Array(total);
    let cur = startIdx;
    while (cur >= 0 && !seen[cur]) {
      seen[cur] = 1;
      const r = Math.floor(cur / cols), c = cur % cols;
      revPath.push({ r, c, z: elevGrid[r][c] });
      let bestChild = -1, bestScore = -1;
      for (let d = 0; d < 8; d++) {
        const nr = r + dirs[d][0], nc = c + dirs[d][1];
        if (nr < 0 || nr >= rows || nc < 0 || nc >= cols) continue;
        const nIdx = nr * cols + nc;
        if (parent[nIdx] === cur && !seen[nIdx]) {
          const sc = acc[nIdx] * 1000 + elevGrid[nr][nc] * 0.01;
          if (sc > bestScore) { bestScore = sc; bestChild = nIdx; }
        }
      }
      cur = bestChild;
    }

    if (revPath.length < 4) return null;
    const points = revPath.reverse(); // Cabecera -> Desembocadura

    const sm = points.map((pt, i) => {
      let s = 0, cnt = 0;
      for (let k = Math.max(0, i - 1); k <= Math.min(points.length - 1, i + 1); k++) {
        s += points[k].z; cnt++;
      }
      return s / cnt;
    });
    const elevs = new Array(points.length);
    elevs[0] = Math.round(sm[0]);
    for (let i = 1; i < points.length; i++) {
      elevs[i] = Math.min(elevs[i - 1], Math.round(sm[i]));
    }
    elevs[points.length - 1] = Math.min(elevs[points.length - 2], Math.round(minZ));

    let lenM = 0;
    for (let i = 1; i < points.length; i++) {
      lenM += Math.hypot(points[i].r - points[i - 1].r, points[i].c - points[i - 1].c) * (cellMeters || 200);
    }
    return { points, elevs, lenKm: Math.max(1, lenM / 1000) };
  }
  const BASE_RASTER_URL = 'https://ldunpssoxvifemoyeuac.supabase.co/storage/v1/object/public/rasters';
  const RASTER_URLS = {
    cob25:   `${BASE_RASTER_URL}/Cob25m_WGS84.tif`,
    cob2026: `${BASE_RASTER_URL}/Cob2026_Actualizada.tif`,
    dem:     `${BASE_RASTER_URL}/DemAntioquia_EPSG3116.tif`,
    ppam:    `${BASE_RASTER_URL}/PPAMAnt.tif`
  };

  const PROJ_9377 = '+proj=tmerc +lat_0=4 +lon_0=-73 +k=0.9992 +x_0=5000000 +y_0=2000000 +ellps=GRS80 +units=m +no_defs';

  // Paleta oficial Google Earth Engine (Dynamic World V1 — Sentinel-2)
  const GEE_DW_META = {
    0: { name: 'Agua',                   hex: '#2b8cbe', rgb: [43, 140, 190]  },
    1: { name: 'Bosques',                hex: '#397d49', rgb: [57, 125, 73]   },
    2: { name: 'Pastos',                 hex: '#88b053', rgb: [136, 176, 83]  },
    3: { name: 'Veg. Inundable/Humedal', hex: '#7a87c6', rgb: [122, 135, 198] },
    4: { name: 'Cultivos',               hex: '#e49635', rgb: [228, 150, 53]  },
    5: { name: 'Matorrales',             hex: '#dfc35a', rgb: [223, 195, 90]  },
    6: { name: 'Urbano/Infraestructura', hex: '#c4281b', rgb: [196, 40, 27]   },
    7: { name: 'Suelo Desnudo',          hex: '#a59b8f', rgb: [165, 155, 143] },
    8: { name: 'Nieve / Nubes',          hex: '#b39fe1', rgb: [179, 159, 225] }
  };

  // Leyenda y paleta oficial Corine Land Cover (1–13 · homologada SIHCLI-POTER)
  const CLC_META = {
    1:  { name: 'Zonas Urbanas',                hex: '#c4281b', rgb: [196, 40, 27]   },
    2:  { name: 'Zonas industriales/comerc.',   hex: '#f59e0b', rgb: [245, 158, 11]  },
    3:  { name: 'Zonas degradadas / minas',     hex: '#ea580c', rgb: [234, 88, 12]   },
    4:  { name: 'Zonas verdes urbanas',         hex: '#facc15', rgb: [250, 204, 21]  },
    5:  { name: 'Cultivos transitorios',        hex: '#e49635', rgb: [228, 150, 53]  },
    6:  { name: 'Cultivos permanentes',         hex: '#65a30d', rgb: [101, 163, 13]  },
    7:  { name: 'Pastos',                       hex: '#a3be5b', rgb: [163, 190, 91]  },
    8:  { name: 'Áreas agrícolas heterogéneas', hex: '#6b9b47', rgb: [107, 155, 71]  },
    9:  { name: 'Bosque',                       hex: '#1f6f3b', rgb: [31, 111, 59]   },
    10: { name: 'Veg. herbácea / arbustiva',    hex: '#d4be54', rgb: [212, 190, 84]  },
    11: { name: 'Áreas abiertas / desnudo',     hex: '#a59b8f', rgb: [165, 155, 143] },
    12: { name: 'Humedales',                    hex: '#06b6d4', rgb: [6, 182, 212]   },
    13: { name: 'Agua / Cuerpos de agua',       hex: '#1d74e8', rgb: [29, 116, 232]  }
  };

  const CLC_LEGEND = Object.fromEntries(Object.entries(CLC_META).map(([k, v]) => [k, v.name]));

  const imgCache = {};
  let projReady = false;

  function ensureProj() {
    if (projReady) return true;
    if (typeof window.proj4 === 'undefined') return false;
    window.proj4.defs('EPSG:9377', PROJ_9377);
    projReady = true;
    return true;
  }

  async function openRaster(key) {
    if (imgCache[key]) return imgCache[key];
    if (typeof window.GeoTIFF === 'undefined') {
      throw new Error('La librería geotiff.js no está cargada en index.html.');
    }
    const tiff = await window.GeoTIFF.fromUrl(RASTER_URLS[key]);
    const img = await tiff.getImage(0);
    const meta = {
      tiff,
      img,
      width: img.getWidth(),
      height: img.getHeight(),
      tileW: img.getTileWidth() || 256,
      tileH: img.getTileHeight() || 256,
      bbox: img.getBoundingBox(),
      nodata: img.getGDALNoData()
    };
    imgCache[key] = meta;
    return meta;
  }

  // ================= PIEDRA ROSETTA CORREGIDA (SIN FALSO POSITIVO ESA EN CLASE 10) =================
  function detectSatelliteScheme(rawArray, nodata) {
    let maxV = -1;
    let hasEsaHigh = false;
    let hasClcMid = false; // valores 9..13 propios de CLC (excepto 10)
    const step = Math.max(1, Math.floor(rawArray.length / 8000));
    for (let i = 0; i < rawArray.length; i += step) {
      const v = rawArray[i];
      if (v === 255 || v === nodata || v < 0 || Number.isNaN(v)) continue;
      if (v > maxV) maxV = v;
      if (v >= 20) hasEsaHigh = true;
      if (v === 9 || v === 11 || v === 12 || v === 13) hasClcMid = true;
    }
    if (hasEsaHigh && !hasClcMid) return 'esa';
    if (maxV >= 0 && maxV <= 8) return 'dw';
    return 'clc';
  }

  function mapToCLC(v, scheme, nodata) {
    if (v === 255 || v === nodata || v < 0 || Number.isNaN(v)) return 0;
    if (scheme === 'esa') {
      const m = { 10: 9, 20: 10, 30: 7, 40: 5, 50: 1, 60: 11, 80: 13, 90: 12 };
      return m[v] || 0;
    }
    if (scheme === 'dw') {
      const m = { 0: 13, 1: 9, 2: 7, 3: 12, 4: 5, 5: 10, 6: 1, 7: 11, 8: 11 };
      return m[v] !== undefined ? m[v] : 0;
    }
    return (v >= 1 && v <= 13) ? v : 0;
  }

  function clcToObsLayer(clc, elevM, slopeDeg, r, c) {
    const _hfM = window._stiHighForestMask;
    const _hfD = window._stiHighForestDims;
    if (_hfM && _hfD && r >= 0 && r < _hfD.rows && c >= 0 && c < _hfD.cols) {
      _hfM[r * _hfD.cols + c] = (clc === 9 && elevM >= 2650) ? 1 : 0;
    }
    switch (clc) {
      case 1:
      case 2: return 7; // Zona Urbana
      case 3: return 14; // Degradado / Mov. en masa
      case 4: return 9; // Parque comunal / Zona verde
      case 5: return ((r + c) % 3 === 0) ? 3 : 2; // Cultivos transitorios -> Maíz y Fríjol
      case 6: return 3; // Cultivos permanentes -> Fríjol
      case 7: return 1; // Pastos -> Parcelas
      case 8: return ((r + c) % 2 === 0) ? 2 : 3; // Agrícolas heterogéneas
      case 9: return (elevM >= 2650) ? 5 : 4; // Bosque (alta montaña refuerza recarga)
      case 10: return (elevM >= 2350) ? 5 : 0; // Arbustiva/Herbácea
      case 11: return (slopeDeg >= 26) ? 14 : 1; // Suelo desnudo en ladera empinada
      case 12: return 5; // Humedales -> Zona de recarga
      case 13: return 6; // Agua / Cuerpos de agua (embalses, ríos)
      default: return 1;
    }
  }

  // ================= LECTOR CONTINUO (DEM / PPAM) =================
  async function sampleRasterToGrid(key, coordMode, vp, cols, rows, insideMask, maxTiles, isValidFn, interpMode = 'nearest') {
    const meta = await openRaster(key);
    const [rMinX, rMinY, rMaxX, rMaxY] = meta.bbox;
    const spanRX = rMaxX - rMinX;
    const spanRY = rMaxY - rMinY;

    const toNative = (lon, lat) => {
      if (coordMode === '9377') return window.proj4('EPSG:4326', 'EPSG:9377', [lon, lat]);
      return [lon, lat];
    };

    let pxMin = meta.width, pxMax = 0, pyMin = meta.height, pyMax = 0;
    const validInsideCells = [];

    for (let r = 0; r < rows; r++) {
      const lat = vp.vyMax - ((r + 0.5) / rows) * vp.spanY;
      for (let c = 0; c < cols; c++) {
        if (!insideMask[r][c]) continue;
        const lon = vp.vxMin + ((c + 0.5) / cols) * vp.spanX;
        const [nx, ny] = toNative(lon, lat);
        const px = Math.floor(((nx - rMinX) / spanRX) * meta.width);
        const py = Math.floor(((rMaxY - ny) / spanRY) * meta.height);
        if (px >= 0 && px < meta.width && py >= 0 && py < meta.height) {
          validInsideCells.push({ r, c, px, py });
          if (px < pxMin) pxMin = px;
          if (px > pxMax) pxMax = px;
          if (py < pyMin) pyMin = py;
          if (py > pyMax) pyMax = py;
        }
      }
    }

    const out = Array.from({ length: rows }, () => new Float64Array(cols).fill(NaN));
    if (!validInsideCells.length || pxMin > pxMax || pyMin > pyMax) {
      return { grid: out, mode: 'empty', tiles: 0 };
    }

    const x0 = Math.max(0, pxMin);
    const y0 = Math.max(0, pyMin);
    const x1 = Math.min(meta.width, pxMax + 1);
    const y1 = Math.min(meta.height, pyMax + 1);

    const tilesX = Math.floor((x1 - 1) / meta.tileW) - Math.floor(x0 / meta.tileW) + 1;
    const tilesY = Math.floor((y1 - 1) / meta.tileH) - Math.floor(y0 / meta.tileH) + 1;
    const totalTiles = tilesX * tilesY;

    if (totalTiles <= maxTiles) {
      const winW = x1 - x0;
      const winH = y1 - y0;
      const outW = Math.max(1, Math.min(winW, cols * 2));
      const outH = Math.max(1, Math.min(winH, rows * 2));
      const ras = await meta.img.readRasters({
        window: [x0, y0, x1, y1],
        width: outW,
        height: outH,
        samples: [0],
        resampleMethod: 'nearest'
      });
      const buf = ras[0];

      for (const { r, c, px, py } of validInsideCells) {
        const ix = Math.max(0, Math.min(outW - 1, Math.floor(((px - x0) / winW) * outW)));
        const iy = Math.max(0, Math.min(outH - 1, Math.floor(((py - y0) / winH) * outH)));
        let val = buf[iy * outW + ix];
        if (!isValidFn(val, meta.nodata)) {
          for (const [dx, dy] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) {
            const nx = ix + dx, ny = iy + dy;
            if (nx >= 0 && nx < outW && ny >= 0 && ny < outH) {
              const cand = buf[ny * outW + nx];
              if (isValidFn(cand, meta.nodata)) { val = cand; break; }
            }
          }
        }
        if (isValidFn(val, meta.nodata)) out[r][c] = val;
      }
      return { grid: out, mode: 'window', tiles: totalTiles };
    }

    // Respaldo muestreado 100% interno con IDW para escalas gigantes (SZH/ZH/AH)
    const TARGET_SAMPLES = 120;
    const stride = Math.max(1, validInsideCells.length / TARGET_SAMPLES);
    const samplePts = [];
    for (let i = 0; i < validInsideCells.length && samplePts.length < 130; i = Math.floor((samplePts.length + 1) * stride)) {
      const pt = validInsideCells[Math.min(validInsideCells.length - 1, i)];
      samplePts.push({ r: pt.r, c: pt.c, px: pt.px, py: pt.py, val: NaN });
    }

    const BATCH = 12;
    for (let i = 0; i < samplePts.length; i += BATCH) {
      const slice = samplePts.slice(i, i + BATCH);
      await Promise.all(slice.map(async p => {
        try {
          const ras = await meta.img.readRasters({
            window: [p.px, p.py, p.px + 1, p.py + 1],
            samples: [0]
          });
          const v = ras[0][0];
          if (isValidFn(v, meta.nodata)) p.val = v;
        } catch { /* ignorar fallo puntual */ }
      }));
    }

    const validSamples = samplePts.filter(p => !Number.isNaN(p.val));
    if (validSamples.length) {
      for (const { r, c } of validInsideCells) {
        if (interpMode === 'idw') {
          const kBest = [];
          let exactVal = null;
          for (const sp of validSamples) {
            const d2 = (sp.r - r) * (sp.r - r) + (sp.c - c) * (sp.c - c);
            if (d2 === 0) { exactVal = sp.val; break; }
            if (kBest.length < 6) kBest.push({ d2, val: sp.val });
            else {
              let worstIdx = 0;
              for (let j = 1; j < kBest.length; j++) if (kBest[j].d2 > kBest[worstIdx].d2) worstIdx = j;
              if (d2 < kBest[worstIdx].d2) kBest[worstIdx] = { d2, val: sp.val };
            }
          }
          if (exactVal !== null) out[r][c] = exactVal;
          else {
            let num = 0, den = 0;
            for (const nb of kBest) { const w = 1 / nb.d2; num += w * nb.val; den += w; }
            out[r][c] = den > 0 ? num / den : validSamples[0].val;
          }
        } else {
          let best = validSamples[0], bestD = Infinity;
          for (const sp of validSamples) {
            const d = (sp.r - r) * (sp.r - r) + (sp.c - c) * (sp.c - c);
            if (d < bestD) { bestD = d; best = sp; }
          }
          out[r][c] = best.val;
        }
      }
    }
    return { grid: out, mode: 'sampled', tiles: validSamples.length };
  }

  // ================= LECTOR NATIVO HD DE COBERTURAS (COB25M CORINE O COB2026 GEE) =================
  async function readCobNativeAndGrid(requestedKey, vp, cols, rows, insideMask, maxTiles) {
    let usedKey = requestedKey === 'cob25' ? 'cob25' : 'cob2026';
    let fellBack = false;
    let meta = await openRaster(usedKey);

    const scanCoverage = m => {
      const [rMinX, rMinY, rMaxX, rMaxY] = m.bbox;
      const spanRX = rMaxX - rMinX, spanRY = rMaxY - rMinY;
      let pxMin = m.width, pxMax = 0, pyMin = m.height, pyMax = 0;
      let totalIn = 0, hitIn = 0;
      for (let r = 0; r < rows; r++) {
        const lat = vp.vyMax - ((r + 0.5) / rows) * vp.spanY;
        for (let c = 0; c < cols; c++) {
          if (!insideMask[r][c]) continue;
          totalIn++;
          const lon = vp.vxMin + ((c + 0.5) / cols) * vp.spanX;
          const px = Math.floor(((lon - rMinX) / spanRX) * m.width);
          const py = Math.floor(((rMaxY - lat) / spanRY) * m.height);
          if (px >= 0 && px < m.width && py >= 0 && py < m.height) {
            hitIn++;
            if (px < pxMin) pxMin = px;
            if (px > pxMax) pxMax = px;
            if (py < pyMin) pyMin = py;
            if (py > pyMax) pyMax = py;
          }
        }
      }
      return { pxMin, pxMax, pyMin, pyMax, totalIn, hitIn, frac: totalIn ? hitIn / totalIn : 0 };
    };

    let cov = scanCoverage(meta);
    // Si la cuenca cae fuera del BBox de Cob25m (Centro Antioquia), usar Cob2026 automáticamente
    if (usedKey === 'cob25' && cov.frac < 0.96) {
      usedKey = 'cob2026';
      fellBack = true;
      meta = await openRaster(usedKey);
      cov = scanCoverage(meta);
    }

    const emptyOut = () => ({
      grid: Array.from({ length: rows }, () => new Float64Array(cols).fill(NaN)),
      mode: 'empty', tiles: 0, scheme: 'clc', usedKey, fellBack,
      sourceLabel: usedKey === 'cob25' ? 'Cob25m Corine (1–13)' : 'Cob2026 GEE (DW)',
      geeBreakdown: [], cobNative: null
    });
    if (!cov.hitIn || cov.pxMin > cov.pxMax || cov.pyMin > cov.pyMax) return emptyOut();

    const [rMinX, rMinY, rMaxX, rMaxY] = meta.bbox;
    const spanRX = rMaxX - rMinX, spanRY = rMaxY - rMinY;

    const x0 = Math.max(0, cov.pxMin - 2);
    const y0 = Math.max(0, cov.pyMin - 2);
    const x1 = Math.min(meta.width, cov.pxMax + 3);
    const y1 = Math.min(meta.height, cov.pyMax + 3);

    const tilesX = Math.floor((x1 - 1) / meta.tileW) - Math.floor(x0 / meta.tileW) + 1;
    const tilesY = Math.floor((y1 - 1) / meta.tileH) - Math.floor(y0 / meta.tileH) + 1;
    const totalTiles = tilesX * tilesY;

    const sourceLabel = usedKey === 'cob25'
      ? 'Cob25m Corine (1–13)'
      : (fellBack ? 'Cob2026 GEE (auto-respaldo)' : 'Cob2026 GEE (DW)');

    // Caso A: Ventana completa en resolución nativa HD
    if (totalTiles <= maxTiles) {
      const winW = x1 - x0;
      const winH = y1 - y0;
      const winLonMin = rMinX + (x0 / meta.width) * spanRX;
      const winLonMax = rMinX + (x1 / meta.width) * spanRX;
      const winLatMax = rMaxY - (y0 / meta.height) * spanRY;
      const winLatMin = rMaxY - (y1 / meta.height) * spanRY;

      const scrW = Math.ceil(((winLonMax - winLonMin) / vp.spanX) * 780);
      const scrH = Math.ceil(((winLatMax - winLatMin) / vp.spanY) * 420);
      const outW = Math.max(cols, Math.min(winW, Math.max(scrW * 2, 460), 920));
      const outH = Math.max(rows, Math.min(winH, Math.max(scrH * 2, 320), 620));

      const ras = await meta.img.readRasters({
        window: [x0, y0, x1, y1],
        width: outW,
        height: outH,
        samples: [0],
        resampleMethod: 'nearest'
      });
      const buf = ras[0];
      const scheme = detectSatelliteScheme(buf, meta.nodata);

      const cv = document.createElement('canvas');
      cv.width = outW;
      cv.height = outH;
      const cctx = cv.getContext('2d');
      const imgData = cctx.createImageData(outW, outH);
      const pxArr = imgData.data;

      // Siempre almacenamos histograma en espacio CLC (1..13) para la malla de simulación
      const cellClcHist = new Uint16Array(rows * cols * 14);
      const paletteMeta = (scheme === 'dw') ? GEE_DW_META : CLC_META;
      const maxClassId = (scheme === 'dw') ? 8 : 13;
      const nativeCounts = new Uint32Array(maxClassId + 1);
      let totalValid = 0;

      const dLon = winLonMax - winLonMin;
      const dLat = winLatMax - winLatMin;

      for (let iy = 0; iy < outH; iy++) {
        const lat = winLatMax - ((iy + 0.5) / outH) * dLat;
        const r = Math.floor(((vp.vyMax - lat) / vp.spanY) * rows);
        const rValid = (r >= 0 && r < rows);
        for (let ix = 0; ix < outW; ix++) {
          const idx = iy * outW + ix;
          const rawV = buf[idx];
          const p4 = idx * 4;

          if (Number.isNaN(rawV) || rawV === meta.nodata || rawV === 255 || rawV < 0) {
            pxArr[p4 + 3] = 0;
            continue;
          }

          const clc = mapToCLC(rawV, scheme, meta.nodata);
          const dispId = (scheme === 'dw') ? rawV : clc;
          const metaObj = paletteMeta[dispId];

          if (metaObj) {
            pxArr[p4]     = metaObj.rgb[0];
            pxArr[p4 + 1] = metaObj.rgb[1];
            pxArr[p4 + 2] = metaObj.rgb[2];
            pxArr[p4 + 3] = 255;

            if (rValid) {
              const lon = winLonMin + ((ix + 0.5) / outW) * dLon;
              const c = Math.floor(((lon - vp.vxMin) / vp.spanX) * cols);
              if (c >= 0 && c < cols && insideMask[r][c]) {
                if (dispId >= 0 && dispId <= maxClassId) nativeCounts[dispId]++;
                totalValid++;
                if (clc >= 1 && clc <= 13) cellClcHist[(r * cols + c) * 14 + clc]++;
              }
            }
          } else {
            pxArr[p4 + 3] = 0;
          }
        }
      }
      cctx.putImageData(imgData, 0, 0);

      // Agregación por bloques a la malla de simulación (preserva agua/embalses si >= 14%)
      const grid = Array.from({ length: rows }, () => new Float64Array(cols).fill(NaN));
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          if (!insideMask[r][c]) continue;
          const base = (r * cols + c) * 14;
          let sum = 0, bestK = -1, bestCnt = 0;
          for (let k = 1; k <= 13; k++) {
            const cnt = cellClcHist[base + k];
            sum += cnt;
            if (cnt > bestCnt) { bestCnt = cnt; bestK = k; }
          }
          if (sum > 0) {
            const waterFrac = cellClcHist[base + 13] / sum;
            grid[r][c] = (waterFrac >= 0.14) ? 13 : bestK;
          }
        }
      }

      const breakdown = [];
      for (let k = 0; k <= maxClassId; k++) {
        if (nativeCounts[k] > 0 && paletteMeta[k]) {
          breakdown.push({
            id: k,
            name: paletteMeta[k].name,
            hex: paletteMeta[k].hex,
            pct: totalValid ? (nativeCounts[k] / totalValid) * 100 : 0
          });
        }
      }
      breakdown.sort((a, b) => b.pct - a.pct);

      return {
        grid, // ya normalizado a CLC 1..13
        mode: 'window',
        tiles: totalTiles,
        scheme,
        usedKey,
        fellBack,
        sourceLabel,
        geeBreakdown: breakdown,
        cobNative: {
          canvas: cv,
          bounds: [winLonMin, winLatMin, winLonMax, winLatMax],
          outW,
          outH,
          scheme,
          sourceLabel
        }
      };
    }

    // Caso B: Macrocuenca gigante (SZH/ZH/AH) -> respaldo muestreado
    const fallback = await sampleRasterToGrid(
      usedKey, '4326', vp, cols, rows, insideMask, 0,
      (v, nd) => Number.isFinite(v) && v >= 0 && v !== 255 && v !== nd,
      'nearest'
    );
    const rawVals = [];
    for (let r = 0; r < rows; r++)
      for (let c = 0; c < cols; c++)
        if (insideMask[r][c] && !Number.isNaN(fallback.grid[r][c])) rawVals.push(fallback.grid[r][c]);
    const scheme = detectSatelliteScheme(rawVals, meta.nodata);

    const paletteMeta = (scheme === 'dw') ? GEE_DW_META : CLC_META;
    const maxClassId = (scheme === 'dw') ? 8 : 13;
    const nativeCounts = new Uint32Array(maxClassId + 1);
    let totalValid = 0;

    const cv = document.createElement('canvas');
    cv.width = cols; cv.height = rows;
    const cctx = cv.getContext('2d');
    const imgData = cctx.createImageData(cols, rows);
    const pxArr = imgData.data;

    const clcGrid = Array.from({ length: rows }, () => new Float64Array(cols).fill(NaN));
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        if (!insideMask[r][c]) continue;
        const rawV = Math.round(fallback.grid[r][c]);
        const clc = mapToCLC(rawV, scheme, meta.nodata);
        const dispId = (scheme === 'dw') ? rawV : clc;
        if (clc >= 1 && clc <= 13) clcGrid[r][c] = clc;
        if (paletteMeta[dispId]) {
          if (dispId >= 0 && dispId <= maxClassId) nativeCounts[dispId]++;
          totalValid++;
          const rgb = paletteMeta[dispId].rgb;
          const p4 = (r * cols + c) * 4;
          pxArr[p4] = rgb[0]; pxArr[p4 + 1] = rgb[1]; pxArr[p4 + 2] = rgb[2]; pxArr[p4 + 3] = 255;
        }
      }
    }
    cctx.putImageData(imgData, 0, 0);

    const breakdown = [];
    for (let k = 0; k <= maxClassId; k++) {
      if (nativeCounts[k] > 0 && paletteMeta[k]) {
        breakdown.push({
          id: k,
          name: paletteMeta[k].name,
          hex: paletteMeta[k].hex,
          pct: totalValid ? (nativeCounts[k] / totalValid) * 100 : 0
        });
      }
    }
    breakdown.sort((a, b) => b.pct - a.pct);

    return {
      grid: clcGrid,
      mode: fallback.mode,
      tiles: fallback.tiles,
      scheme,
      usedKey,
      fellBack,
      sourceLabel,
      geeBreakdown: breakdown,
      cobNative: {
        canvas: cv,
        bounds: [vp.vxMin, vp.vyMin, vp.vxMax, vp.vyMax],
        outW: cols,
        outH: rows,
        scheme,
        sourceLabel
      }
    };
  }

  // ================= TRAZADO CONTINUO DEL EJE FLUVIAL (THALWEG) =================
  function traceValleyThalweg(insideMask, elevGrid, rows, cols, relief) {
    let minR = rows, maxR = 0, minC = cols, maxC = 0;
    let outletR = Math.floor(rows / 2), outletC = Math.floor(cols / 2), outletZ = Infinity;

    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        if (!insideMask[r][c]) continue;
        if (r < minR) minR = r;
        if (r > maxR) maxR = r;
        if (c < minC) minC = c;
        if (c > maxC) maxC = c;
        if (elevGrid[r][c] < outletZ) {
          outletZ = elevGrid[r][c];
          outletR = r;
          outletC = c;
        }
      }
    }

    const rSpan = Math.max(1, maxR - minR);
    const cSpan = Math.max(1, maxC - minC);
    const isVertical = rSpan * 1.15 >= cSpan;
    const stepPenalty = Math.max(4, relief * 0.015);
    const path = [];

    if (isVertical) {
      const colByRow = new Array(rows).fill(-1);
      colByRow[outletR] = outletC;
      const pickBestCol = (r, prevC) => {
        let bestC = -1, bestScore = Infinity;
        for (let c = minC; c <= maxC; c++) {
          if (!insideMask[r][c]) continue;
          const score = elevGrid[r][c] + Math.abs(c - prevC) * stepPenalty;
          if (score < bestScore) { bestScore = score; bestC = c; }
        }
        return bestC;
      };
      let prev = outletC;
      for (let r = outletR - 1; r >= minR; r--) { const bc = pickBestCol(r, prev); if (bc !== -1) { colByRow[r] = bc; prev = bc; } }
      prev = outletC;
      for (let r = outletR + 1; r <= maxR; r++) { const bc = pickBestCol(r, prev); if (bc !== -1) { colByRow[r] = bc; prev = bc; } }
      for (let r = minR; r <= maxR; r++) if (colByRow[r] !== -1) path.push({ r, c: colByRow[r], z: elevGrid[r][colByRow[r]] });
    } else {
      const rowByCol = new Array(cols).fill(-1);
      rowByCol[outletC] = outletR;
      const pickBestRow = (c, prevR) => {
        let bestR = -1, bestScore = Infinity;
        for (let r = minR; r <= maxR; r++) {
          if (!insideMask[r][c]) continue;
          const score = elevGrid[r][c] + Math.abs(r - prevR) * stepPenalty;
          if (score < bestScore) { bestScore = score; bestR = r; }
        }
        return bestR;
      };
      let prev = outletR;
      for (let c = outletC - 1; c >= minC; c--) { const br = pickBestRow(c, prev); if (br !== -1) { rowByCol[c] = br; prev = br; } }
      prev = outletR;
      for (let c = outletC + 1; c <= maxC; c++) { const br = pickBestRow(c, prev); if (br !== -1) { rowByCol[c] = br; prev = br; } }
      for (let c = minC; c <= maxC; c++) if (rowByCol[c] !== -1) path.push({ r: rowByCol[c], c, z: elevGrid[rowByCol[c]][c] });
    }

    if (path.length >= 4) {
      const q = Math.max(1, Math.floor(path.length * 0.25));
      let headAvg = 0, tailAvg = 0;
      for (let i = 0; i < q; i++) { headAvg += path[i].z; tailAvg += path[path.length - 1 - i].z; }
      if (headAvg < tailAvg) path.reverse();
    }
    return { path, minR, maxR, minC, maxC, isVertical };
  }

  // ================= ENRIQUECER PLANTILLA DE CUENCA CON LOS 3 RASTERS REALES =================
  async function enrichBasinTemplate(tpl, activeBasin, cols, rows, opts = {}) {
    // [v7.1.3] Mascara de bosque altoandino real (CLC 9 con elev >= 2650 m)
    if (Number(cols) > 0 && Number(rows) > 0) {
      window._stiHighForestMask = new Uint8Array(Number(cols) * Number(rows));
      window._stiHighForestDims = { cols: Number(cols), rows: Number(rows) };
    }
    const onProgress = typeof opts.onProgress === 'function' ? opts.onProgress : () => {};
    const emptyInside = !!opts.emptyInside;
    const cobSource = opts.cobSource || 'cob25';

    if (!ensureProj()) {
      throw new Error('proj4.js no está cargado (necesario para reproyectar el DEM EPSG:9377).');
    }

    const vp = activeBasin.viewport;
    const insideCells = [];
    const insideMask = Array.from({ length: rows }, (_, r) =>
      Array.from({ length: cols }, (_, c) => {
        if (tpl.grid[r][c] !== -2) { insideCells.push({ r, c }); return 1; }
        return 0;
      })
    );

    // 1. PPAM (EPSG:4326)
    onProgress('1/3 Leyendo Precipitación real (PPAMAnt.tif)...');
    const ppamRes = await sampleRasterToGrid(
      'ppam', '4326', vp, cols, rows, insideMask, 350,
      v => Number.isFinite(v) && v > 100 && v < 15000,
      'idw'
    );

    // 2. DEM (EPSG:9377)
    onProgress('2/3 Leyendo Elevación real (DEM 25m · EPSG:9377)...');
    const demRes = await sampleRasterToGrid(
      'dem', '9377', vp, cols, rows, insideMask, 480,
      v => Number.isFinite(v) && v > -50 && v < 5800,
      'idw'
    );

    // 3. Coberturas HD (Cob25m Corine o Cob2026 GEE)
    const cobName = cobSource === 'cob25' ? 'Cob25m_WGS84.tif' : 'Cob2026_Actualizada.tif';
    onProgress(`3/3 Leyendo Coberturas HD (${cobName})...`);
    const cobRes = await readCobNativeAndGrid(cobSource, vp, cols, rows, insideMask, 650);

    // Estadísticas elevación y lluvia
    let sumElev = 0, cntElev = 0, minElev = Infinity, maxElev = -Infinity;
    let sumRain = 0, cntRain = 0, minRain = Infinity, maxRain = -Infinity;
    for (const { r, c } of insideCells) {
      const z = demRes.grid[r][c];
      if (!Number.isNaN(z)) { sumElev += z; cntElev++; if (z < minElev) minElev = z; if (z > maxElev) maxElev = z; }
      const p = ppamRes.grid[r][c];
      if (!Number.isNaN(p)) { sumRain += p; cntRain++; if (p < minRain) minRain = p; if (p > maxRain) maxRain = p; }
    }

    const meanElev = cntElev ? sumElev / cntElev : 1650;
    const meanRainMm = cntRain ? sumRain / cntRain : 1800;
    if (!cntElev) { minElev = 1100; maxElev = 2200; }
    if (!cntRain) { minRain = meanRainMm; maxRain = meanRainMm; }
    const relief = Math.max(60, maxElev - minElev);

    const elevGrid = Array.from({ length: rows }, (_, r) => {
      const arr = new Float32Array(cols);
      for (let c = 0; c < cols; c++) arr[c] = Number.isNaN(demRes.grid[r][c]) ? meanElev : demRes.grid[r][c];
      return arr;
    });
    const rainGrid = Array.from({ length: rows }, (_, r) => {
      const arr = new Float32Array(cols);
      for (let c = 0; c < cols; c++) arr[c] = Number.isNaN(ppamRes.grid[r][c]) ? meanRainMm : ppamRes.grid[r][c];
      return arr;
    });

    const cellMeters = Math.max(50, Math.sqrt((activeBasin.area_km2 * 1e6) / Math.max(1, tpl.activeCellCount)));
    const getSlopeDeg = (r, c) => {
      const z0 = elevGrid[r][c];
      let maxDz = 0;
      for (const [dr, dc] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) {
        const nr = r + dr, nc = c + dc;
        if (nr >= 0 && nr < rows && nc >= 0 && nc < cols && insideMask[nr][nc]) {
          maxDz = Math.max(maxDz, Math.abs(elevGrid[nr][nc] - z0));
        }
      }
      return (Math.atan(maxDz / cellMeters) * 180) / Math.PI;
    };

    const thalweg = traceValleyThalweg(insideMask, elevGrid, rows, cols, relief);
    const valleyPath = thalweg.path;

    const newRiverRows = new Array(cols).fill(Math.floor(rows / 2));
    const newProfileElev = new Array(cols).fill(Math.round(meanElev));
    for (let c = 0; c < cols; c++) {
      if (valleyPath.length) {
        let best = valleyPath[0], bestDc = Infinity;
        for (const pt of valleyPath) {
          const dc = Math.abs(pt.c - c);
          if (dc < bestDc || (dc === bestDc && pt.z < best.z)) { bestDc = dc; best = pt; }
        }
        newRiverRows[c] = best.r;
        newProfileElev[c] = Math.round(best.z);
      }
    }

    const hydroStem = buildHydroMainStem(insideMask, elevGrid, rows, cols, cellMeters);
    const longProfPoints = (hydroStem && hydroStem.points.length >= 4) ? hydroStem.points : valleyPath;
    const longProfLenKm = (hydroStem && hydroStem.lenKm) ? hydroStem.lenKm : null;
    const smoothElevs = (hydroStem && hydroStem.elevs.length >= 4) ? hydroStem.elevs : (() => {
      const raw = valleyPath.map((pt, i) => {
        let s = 0, n = 0;
        for (let k = Math.max(0, i - 1); k <= Math.min(valleyPath.length - 1, i + 1); k++) { s += valleyPath[k].z; n++; }
        return Math.round(s / n);
      });
      for (let i = 1; i < raw.length; i++) raw[i] = Math.min(raw[i - 1], raw[i]);
      return raw;
    })();

    // Acuífero aluvial real
    const aqMask = Array.from({ length: rows }, () => new Array(cols).fill(0));
    const aqMaxZ = minElev + relief * 0.34;
    const aqRad = Math.max(6, Math.round(rows * 0.12));
    const aqRad2 = aqRad * aqRad;
    for (const { r, c } of insideCells) {
      if (elevGrid[r][c] > aqMaxZ) continue;
      let minDist2 = Infinity;
      for (const pt of valleyPath) {
        const d2 = (pt.r - r) * (pt.r - r) + (pt.c - c) * (pt.c - c);
        if (d2 < minDist2) minDist2 = d2;
      }
      if (minDist2 <= aqRad2) aqMask[r][c] = 1;
    }

    const seedNear = (targetPt, layerCode, needed) => {
      if (!targetPt || needed <= 0) return;
      const cands = insideCells
        .filter(pt => tpl.grid[pt.r][pt.c] !== 6 && tpl.grid[pt.r][pt.c] !== 8 && tpl.grid[pt.r][pt.c] !== 12 && tpl.grid[pt.r][pt.c] !== 13)
        .map(pt => ({ r: pt.r, c: pt.c, d2: (pt.r - targetPt.r) ** 2 + (pt.c - targetPt.c) ** 2 }))
        .sort((a, b) => a.d2 - b.d2);
      for (let i = 0; i < Math.min(needed, cands.length); i++) tpl.grid[cands[i].r][cands[i].c] = layerCode;
    };

    const pickIdx = frac => valleyPath.length
      ? Math.max(0, Math.min(valleyPath.length - 1, Math.floor(valleyPath.length * frac)))
      : 0;

    // Poblar malla de simulación desde el raster agregado (ya normalizado a CLC 1..13)
    const clcCounts = {};
    let totalCobValid = 0;
    let urbSumR = 0, urbSumC = 0, urbCnt = 0;
    let waterCells = 0;
    let schPt = valleyPath[pickIdx(0.55)] || { r: Math.floor(rows / 2), c: Math.floor(cols / 2) };

    if (!emptyInside && cobRes) {
      for (const { r, c } of insideCells) {
        const clcVal = cobRes.grid[r][c];
        const clc = Number.isNaN(clcVal) ? 7 : Math.round(clcVal);
        if (clc >= 1 && clc <= 13) { clcCounts[clc] = (clcCounts[clc] || 0) + 1; totalCobValid++; }
        const layer = clcToObsLayer(clc, elevGrid[r][c], getSlopeDeg(r, c), r, c);
        tpl.grid[r][c] = layer;
        if (layer === 7) { urbSumR += r; urbSumC += c; urbCnt++; }
        if (layer === 6) waterCells++;
      }

      if (waterCells < Math.max(10, valleyPath.length * 0.25)) {
        for (const pt of valleyPath) if (tpl.grid[pt.r][pt.c] !== 7) tpl.grid[pt.r][pt.c] = 6;
      }

      if (urbCnt > 0) {
        const cr = urbSumR / urbCnt, cc = urbSumC / urbCnt;
        let best = insideCells[0], bestD = Infinity;
        for (const pt of insideCells) {
          const d = (pt.r - cr) ** 2 + (pt.c - cc) ** 2;
          if (d < bestD) { bestD = d; best = pt; }
        }
        schPt = { r: best.r, c: best.c };
      }
      tpl.school = { c: schPt.c, r: schPt.r };
      tpl.grid[schPt.r][schPt.c] = 8;

      seedNear(valleyPath[pickIdx(0.84)] || schPt, 13, 3);
      seedNear(valleyPath[pickIdx(0.45)] || schPt, 12, 3);
    }

    let brgIdx = pickIdx(0.55);
    if (valleyPath.length) {
      let bestD = Infinity;
      for (let i = 0; i < valleyPath.length; i++) {
        const d = (valleyPath[i].r - schPt.r) ** 2 + (valleyPath[i].c - schPt.c) ** 2;
        if (d < bestD) { bestD = d; brgIdx = i; }
      }
    }
    const bocIdx = Math.max(Math.min(valleyPath.length - 1, Math.floor(valleyPath.length * 0.16)), Math.min(brgIdx - 2, Math.floor(brgIdx * 0.55)));
    const embIdx = Math.max(Math.min(valleyPath.length - 1, Math.floor(valleyPath.length * 0.28)), Math.min(brgIdx - 1, Math.floor(brgIdx * 0.72)));
    const safePt = idx => valleyPath[Math.max(0, Math.min(valleyPath.length - 1, idx))] || schPt;

    const clcBreakdown = Object.entries(clcCounts)
      .map(([id, cnt]) => ({ id: Number(id), name: CLC_LEGEND[id] || `Clase ${id}`, pct: totalCobValid ? (cnt / totalCobValid) * 100 : 0 }))
      .sort((a, b) => b.pct - a.pct);

    let urbanPct = (((clcCounts[1] || 0) + (clcCounts[2] || 0)) / Math.max(1, totalCobValid)) * 100;
    if (cobRes && cobRes.geeBreakdown && cobRes.geeBreakdown.length) {
      if (cobRes.scheme === 'dw') {
        const u = cobRes.geeBreakdown.find(x => x.id === 6);
        if (u) urbanPct = u.pct;
      } else {
        const uSum = cobRes.geeBreakdown.filter(x => x.id === 1 || x.id === 2).reduce((a, b) => a + b.pct, 0);
        urbanPct = uSum;
      }
    }

    const suggestedArchetype = urbanPct >= 18 ? 'urbano' : (urbanPct >= 3.5 ? 'mixto' : 'rural');
    const urbanHa = (activeBasin.area_km2 * 100) * (urbanPct / 100);
    const ruralHa = Math.max(0, activeBasin.area_km2 * 100 - urbanHa);
    const urbDens = suggestedArchetype === 'urbano' ? 140 : (suggestedArchetype === 'mixto' ? 65 : 35);
    const estimatedPop = Math.max(500, Math.round((urbanHa * urbDens + ruralHa * 0.35) / 100) * 100);

    tpl.aqMask = aqMask;
    tpl.riverRows = newRiverRows;
    tpl.profileElev = newProfileElev;
    tpl.elevGrid = elevGrid;
    tpl.rainGrid = rainGrid;
    tpl.cobNative = cobRes ? cobRes.cobNative : null;
    tpl.bocatoma = { c: safePt(Math.max(0, bocIdx)).c, r: safePt(Math.max(0, bocIdx)).r, active: !emptyInside };
    tpl.bridge   = { c: safePt(brgIdx).c, r: safePt(brgIdx).r, active: !emptyInside };
    tpl.embalse  = { c: safePt(Math.max(0, embIdx)).c, r: safePt(Math.max(0, embIdx)).r, active: !!opts.embalse && !emptyInside };
    tpl.realBio = {
      meanRainMm: Math.round(meanRainMm),
      minRainMm: Math.round(minRain),
      maxRainMm: Math.round(maxRain),
      minElevM: Math.round(minElev),
      maxElevM: Math.round(maxElev),
      meanElevM: Math.round(meanElev),
      scheme: cobRes ? cobRes.scheme : 'clc',
      cobSourceKey: cobRes ? cobRes.usedKey : cobSource,
      cobSourceLabel: cobRes ? cobRes.sourceLabel : 'Cob25m Corine',
      cobFellBack: cobRes ? cobRes.fellBack : false,
      urbanPct,
      urbanHa: Math.round(urbanHa),
      suggestedArchetype,
      estimatedPop,
      clcBreakdown,
      geeBreakdown: cobRes ? cobRes.geeBreakdown : [],
      longProfile: {
        elevs: smoothElevs,
        bocIdx: Math.max(0, bocIdx),
        embIdx: Math.max(0, embIdx),
        brgIdx: Math.max(0, brgIdx),
        points: valleyPath.map(p => ({ r: p.r, c: p.c, z: Math.round(p.z) }))
      },
      fetchModes: {
        cob: cobRes ? `${cobRes.sourceLabel} · ${cobRes.mode} (${cobRes.tiles}t · ${cobRes.cobNative ? cobRes.cobNative.outW + '×' + cobRes.cobNative.outH : ''})` : 'omitido',
        dem: `${demRes.mode} (${demRes.tiles}t)`,
        ppam: `${ppamRes.mode} (${ppamRes.tiles}t)`
      }
    };

    return tpl;
  }

  // ================= RENDERIZADO CAPA PURA DE COBERTURAS (CORINE 1–13 O GEE DW) =================
  function renderPureGEE(ctx, cobNative, activeBasin, Supa, ox, oy, mapW, mapH, geeBreakdown) {
    ctx.save();
    ctx.fillStyle = '#050a14';
    ctx.fillRect(ox, oy, mapW, mapH);
    const _bmMod = window.STIBasemap;
    const _bmOn = !!(_bmMod && _bmMod.draw && _bmMod.draw(ctx, activeBasin, ox, oy, mapW, mapH, { Supa }));

    if (!cobNative || !cobNative.canvas || !activeBasin || !activeBasin.viewport) {
      // Franja discreta inferior (no tapa etiquetas de cabeceras ni red de drenaje)
      const msg = 'Activa "Rasters reales (Cob+DEM+PPAM)" y pulsa Cargar cuenca real para ver Coberturas en HD.';
      ctx.font = 'bold 9.5px system-ui';
      const tw = Math.min(mapW - 16, ctx.measureText(msg).width + 16);
      ctx.fillStyle = 'rgba(8, 15, 28, 0.90)';
      ctx.fillRect(ox + 6, oy + mapH - 24, tw, 18);
      ctx.strokeStyle = 'rgba(251, 191, 36, 0.5)';
      ctx.strokeRect(ox + 6, oy + mapH - 24, tw, 18);
      ctx.fillStyle = '#fde68a';
      ctx.fillText(msg, ox + 13, oy + mapH - 12);
      ctx.restore();
      return;
    }

    const vp = activeBasin.viewport;
    const [wLonMin, wLatMin, wLonMax, wLatMax] = cobNative.bounds;
    const sx = ox + ((wLonMin - vp.vxMin) / vp.spanX) * mapW;
    const sy = oy + ((vp.vyMax - wLatMax) / vp.spanY) * mapH;
    const sw = ((wLonMax - wLonMin) / vp.spanX) * mapW;
    const sh = ((wLatMax - wLatMin) / vp.spanY) * mapH;

    const clippedBySupa = !!(Supa && Supa.clipToBasin && Supa.clipToBasin(ctx, ox, oy, mapW, mapH));
    if (!clippedBySupa && activeBasin && Array.isArray(activeBasin.polys) && activeBasin.polys.length) {
      const toX = lon => ox + ((lon - vp.vxMin) / vp.spanX) * mapW;
      const toY = lat => oy + ((vp.vyMax - lat) / vp.spanY) * mapH;
      ctx.beginPath();
      let traced = 0;
      for (const rings of activeBasin.polys) {
        if (!Array.isArray(rings)) continue;
        for (const ring of rings) {
          if (!ring || ring.length < 3) continue;
          for (let i = 0; i < ring.length; i++) {
            const x = toX(ring[i][0]), y = toY(ring[i][1]);
            if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
          }
          ctx.closePath();
          traced++;
        }
      }
      if (traced > 0) ctx.clip('evenodd');
    }
    if (_bmOn && _bmMod.getOverlayAlpha) ctx.globalAlpha = _bmMod.getOverlayAlpha();
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(cobNative.canvas, sx, sy, sw, sh);
    ctx.restore();

    if (Array.isArray(geeBreakdown) && geeBreakdown.length) {
      ctx.save();
      const prefix = cobNative.sourceLabel || 'Coberturas HD';
      const topTxt = `${prefix} · ` + geeBreakdown.slice(0, 4).map(k => `${k.name} ${k.pct.toFixed(1)}%`).join(' · ');
      ctx.font = 'bold 9.5px system-ui';
      const tw = Math.min(mapW - 16, ctx.measureText(topTxt).width + 14);
      ctx.fillStyle = 'rgba(8, 15, 28, 0.88)';
      ctx.fillRect(ox + 6, oy + mapH - 24, tw, 18);
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.35)';
      ctx.strokeRect(ox + 6, oy + mapH - 24, tw, 18);
      ctx.fillStyle = '#e2e8f0';
      ctx.fillText(topTxt, ox + 12, oy + mapH - 12);
      ctx.restore();
    }
  }

  function renderGEELegendHTML(realBioMeta) {
    const items = (realBioMeta && Array.isArray(realBioMeta.geeBreakdown) && realBioMeta.geeBreakdown.length)
      ? realBioMeta.geeBreakdown
      : Object.entries(CLC_META).map(([id, m]) => ({ id: Number(id), name: m.name, hex: m.hex, pct: null }));
    return items.map(it =>
      `<span class="legend-item"><span class="swatch" style="background:${it.hex};"></span>${it.name}${it.pct !== null ? ` (${it.pct.toFixed(1)}%)` : ''}</span>`
    ).join('');
  }

  window.STIRasters = {
    RASTER_URLS,
    GEE_DW_META,
    CLC_META,
    CLC_LEGEND,
    enrichBasinTemplate,
    renderPureGEE,
    renderGEELegendHTML
  };
})();