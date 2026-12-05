/* ============================================================================
   OBSERVATORIO DE VIDA ARTIFICIAL Y SEGURIDAD TERRITORIAL v5.5
   Módulo: sti_profiles.js
   - Herramienta de Perfiles Multicapa Interactivos (líneas rectas y polilíneas)
   - Muestreo sincronizado de:
       1. Relieve real (DEM 25m, interpolación bilineal)
       2. Hidrogeología (Acuífero libre + nivel freático + abatimiento de pozos)
       3. Lluvia multianual (PPAM mm/año, eje Y secundario)
       4. Banda temática inferior: Coberturas nativas (Corine 1-13 / GEE DW / 18 capas)
          o Zonas de Vida de Holdridge
   - Cursor enlazado Perfil <-> Mapa y exportación a CSV (UTF-8 con BOM)
   ============================================================================ */
(() => {
  const DEFAULT_CELL_COLORS = {
    '-1': '#0f172a',
    0:  '#166534',
    1:  '#4d7c3f',
    2:  '#eab308',
    3:  '#84cc16',
    4:  '#15803d',
    5:  '#0d9488',
    6:  '#0ea5e9',
    7:  '#e11d48',
    8:  '#881337',
    9:  '#facc15',
    10: '#a8a29e',
    11: '#f97316',
    12: '#27272a',
    13: '#22c55e',
    14: '#ea580c',
    15: '#65a30d',
    16: '#0369a1'
  };

  const HOLDRIDGE_COLORS = {
    'me-T':   '#d97706', 'bs-T':   '#eab308', 'bh-T':   '#65a30d', 'bmh-T':  '#16a34a', 'bp-T':  '#047857',
    'bs-PM':  '#ca8a04', 'bh-PM':  '#4d7c0f', 'bmh-PM': '#15803d', 'bp-PM':  '#0f766e',
    'bs-MB':  '#a16207', 'bh-MB':  '#3f6212', 'bmh-MB': '#0d9488', 'bp-MB':  '#0369a1',
    'bh-M':   '#2563eb', 'bmh-M':  '#4f46e5', 'bp-M':   '#6d28d9',
    'Páramo': '#9333ea'
  };

  let drawing = false;
  let points = [];          // [{ nx, ny }] normalizados en [0,1] dentro del rectángulo del mapa
  let hoverMapPt = null;    // { nx, ny } puntero en vivo sobre el mapa durante el trazo
  let hoverSampleIdx = -1;  // índice activo al pasar el mouse por la gráfica del perfil
  let lastProfile = null;   // caché del último muestreo calculado
  let lastPlotBox = null;   // geometría del área de dibujo del perfil para interacción de hover

  const layers = {
    dem: true,
    aquifer: true,
    ppam: true,
    band: 'cob' // 'cob' | 'holdridge' | 'none'
  };

  // Caché de lectura de píxeles nativos (cobNative.canvas -> ImageData + tabla RGB)
  let cachedCobCanvas = null;
  let cachedCobImgData = null;
  let cachedRgbLookup = null;
  let cachedPaletteList = null;

  // ================= UTILIDADES GEOGRÁFICAS Y DE MUESTREO =================
  function clamp(v, lo, hi) { return v < lo ? lo : (v > hi ? hi : v); }

  function haversineKm(lon1, lat1, lon2, lat2) {
    const R = 6371.0088;
    const toRad = Math.PI / 180;
    const dLat = (lat2 - lat1) * toRad;
    const dLon = (lon2 - lon1) * toRad;
    const a = Math.sin(dLat * 0.5) ** 2 +
      Math.cos(lat1 * toRad) * Math.cos(lat2 * toRad) * Math.sin(dLon * 0.5) ** 2;
    return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  }

  function normToGeo(nx, ny, activeBasin) {
    if (!activeBasin || !activeBasin.viewport) return null;
    const vp = activeBasin.viewport;
    return {
      lon: vp.vxMin + nx * vp.spanX,
      lat: vp.vyMax - ny * vp.spanY
    };
  }

  function segmentDistanceKm(p1, p2, state) {
    const ab = state && state.activeBasin;
    if (ab && ab.viewport) {
      const g1 = normToGeo(p1.nx, p1.ny, ab);
      const g2 = normToGeo(p2.nx, p2.ny, ab);
      return haversineKm(g1.lon, g1.lat, g2.lon, g2.lat);
    }
    const cols = (state && state.cols) || 100;
    const rows = (state && state.rows) || 50;
    const areaKm2 = (state && state.areaKm2) || 50;
    const activeCells = Math.max(1, (state && state.activeCellCount) || (cols * rows));
    const cellKm = Math.sqrt(areaKm2 / activeCells);
    const dx = (p2.nx - p1.nx) * cols * cellKm;
    const dy = (p2.ny - p1.ny) * rows * cellKm;
    return Math.hypot(dx, dy);
  }

  function bilinearSample(grid2d, nx, ny, cols, rows, insideGrid) {
    if (!grid2d) return NaN;
    const fx = clamp(nx * cols - 0.5, 0, cols - 1);
    const fy = clamp(ny * rows - 0.5, 0, rows - 1);
    const c0 = Math.floor(fx), r0 = Math.floor(fy);
    const c1 = Math.min(cols - 1, c0 + 1), r1 = Math.min(rows - 1, r0 + 1);
    const tx = fx - c0, ty = fy - r0;

    const coords = [
      [r0, c0, (1 - tx) * (1 - ty)],
      [r0, c1, tx * (1 - ty)],
      [r1, c0, (1 - tx) * ty],
      [r1, c1, tx * ty]
    ];
    let num = 0, den = 0;
    for (const [r, c, w] of coords) {
      if (insideGrid && insideGrid[r][c] === -2) continue;
      const val = grid2d[r] && grid2d[r][c];
      if (Number.isFinite(val)) { num += val * w; den += w; }
    }
    return den > 0 ? num / den : NaN;
  }

  function classifyHoldridge(elevM, ppamMm) {
    const tempC = Math.max(1.5, 28.0 - 0.006 * elevM);
    let code = 'bh-PM';
    if (tempC < 6.0) {
      code = 'Páramo';
    } else {
      const belt = tempC >= 24 ? 'T' : (tempC >= 18 ? 'PM' : (tempC >= 12 ? 'MB' : 'M'));
      let hum = 'bh';
      if (ppamMm < 500 && belt === 'T') hum = 'me';
      else if (ppamMm < 1000) hum = 'bs';
      else if (ppamMm < 2000) hum = 'bh';
      else if (ppamMm < 4000) hum = 'bmh';
      else hum = 'bp';
      if (belt === 'M' && hum === 'bs') hum = 'bh';
      code = `${hum}-${belt}`;
    }
    return {
      code,
      tempC,
      hex: HOLDRIDGE_COLORS[code] || '#10b981'
    };
  }

  function ensureNativeCobCache(cobNative) {
    if (!cobNative || !cobNative.canvas) return null;
    if (cachedCobCanvas === cobNative.canvas && cachedCobImgData) {
      return { imgData: cachedCobImgData, lookup: cachedRgbLookup, list: cachedPaletteList };
    }
    try {
      const cv = cobNative.canvas;
      const ctx = cv.getContext('2d', { willReadFrequently: true });
      cachedCobImgData = ctx.getImageData(0, 0, cv.width, cv.height);
      cachedCobCanvas = cv;

      const R = window.STIRasters;
      const metaMap = (cobNative.scheme === 'dw')
        ? (R && R.GEE_DW_META)
        : (R && R.CLC_META);

      cachedRgbLookup = Object.create(null);
      cachedPaletteList = [];
      if (metaMap) {
        for (const [id, m] of Object.entries(metaMap)) {
          if (!m || !m.rgb) continue;
          const entry = { id: Number(id), name: m.name, hex: m.hex, rgb: m.rgb };
          cachedRgbLookup[`${m.rgb[0]},${m.rgb[1]},${m.rgb[2]}`] = entry;
          cachedPaletteList.push(entry);
        }
      }
      return { imgData: cachedCobImgData, lookup: cachedRgbLookup, list: cachedPaletteList };
    } catch {
      return null;
    }
  }

  function sampleNativeCoverage(lon, lat, cobNative) {
    const cache = ensureNativeCobCache(cobNative);
    if (!cache || !cobNative.bounds) return null;
    const [wLonMin, wLatMin, wLonMax, wLatMax] = cobNative.bounds;
    if (lon < wLonMin || lon > wLonMax || lat < wLatMin || lat > wLatMax) return null;

    const w = cobNative.canvas.width;
    const h = cobNative.canvas.height;
    const ix = clamp(Math.floor(((lon - wLonMin) / (wLonMax - wLonMin)) * w), 0, w - 1);
    const iy = clamp(Math.floor(((wLatMax - lat) / (wLatMax - wLatMin)) * h), 0, h - 1);
    const p4 = (iy * w + ix) * 4;
    const data = cache.imgData.data;
    if (data[p4 + 3] < 128) return null;

    const r = data[p4], g = data[p4 + 1], b = data[p4 + 2];
    const exact = cache.lookup[`${r},${g},${b}`];
    if (exact) return exact;

    if (cache.list.length) {
      let best = cache.list[0], bestD = Infinity;
      for (const item of cache.list) {
        const d = (item.rgb[0] - r) ** 2 + (item.rgb[1] - g) ** 2 + (item.rgb[2] - b) ** 2;
        if (d < bestD) { bestD = d; best = item; }
      }
      return best;
    }
    return { name: 'Cobertura', hex: `rgb(${r},${g},${b})` };
  }

  // ================= MOTOR DE MUESTREO DEL PERFIL MULTICAPA =================
  function computeProfile(state, numSamples = 180) {
    if (!points || points.length < 2 || !state || !state.grid) {
      lastProfile = null;
      return null;
    }

    const cols = state.cols;
    const rows = state.rows;
    const segLens = [];
    const vertCumKm = [0];
    let totalKm = 0;

    for (let i = 0; i < points.length - 1; i++) {
      const d = Math.max(1e-6, segmentDistanceKm(points[i], points[i + 1], state));
      segLens.push(d);
      totalKm += d;
      vertCumKm.push(totalKm);
    }

    const n = Math.max(24, numSamples);
    const samples = [];
    const baseDepthM = Math.abs(Number(state.waterTableDepth) || 4.0);
    const cellColors = state.cellColors || DEFAULT_CELL_COLORS;
    const cellNames = state.cellNames || {};

    let minElev = Infinity, maxElev = -Infinity;
    let minPpam = Infinity, maxPpam = -Infinity, sumPpam = 0, cntPpam = 0;
    let minPiezo = Infinity;
    let validCnt = 0, aqCnt = 0, maxDrawdown = 0;
    let climbM = 0, descentM = 0, prevElev = null;
    const cobCounts = Object.create(null);

    for (let i = 0; i < n; i++) {
      const targetKm = (i / (n - 1)) * totalKm;
      let segIdx = segLens.length - 1;
      for (let s = 0; s < segLens.length; s++) {
        if (targetKm <= vertCumKm[s + 1] + 1e-9) { segIdx = s; break; }
      }
      const segStartKm = vertCumKm[segIdx];
      const frac = clamp((targetKm - segStartKm) / segLens[segIdx], 0, 1);
      const pA = points[segIdx];
      const pB = points[segIdx + 1];
      const nx = pA.nx + (pB.nx - pA.nx) * frac;
      const ny = pA.ny + (pB.ny - pA.ny) * frac;

      const c = clamp(Math.floor(nx * cols), 0, cols - 1);
      const r = clamp(Math.floor(ny * rows), 0, rows - 1);
      const cellCode = state.grid[r] ? state.grid[r][c] : -2;
      const inside = cellCode !== -2;
      const geo = normToGeo(nx, ny, state.activeBasin);

      let elev = NaN;
      let ppam = NaN;
      let inAq = false;
      let drawdown = 0;
      let piezo = NaN;
      let cobName = 'Fuera de cuenca';
      let cobHex = '#0b1324';
      let holdridge = null;

      if (inside) {
        validCnt++;
        if (state.elevGrid) {
          elev = bilinearSample(state.elevGrid, nx, ny, cols, rows, state.grid);
        }
        if (!Number.isFinite(elev)) {
          elev = (state.profileElev && Number.isFinite(state.profileElev[c])) ? state.profileElev[c] : 1600;
        }

        if (state.rainGrid) {
          ppam = bilinearSample(state.rainGrid, nx, ny, cols, rows, state.grid);
        }
        if (!Number.isFinite(ppam)) {
          ppam = Number.isFinite(state.baseRainMm) ? state.baseRainMm : 1800;
        }

        inAq = !!(state.aqMask && state.aqMask[r] && state.aqMask[r][c] === 1);
        drawdown = (state.drawdownGrid && state.drawdownGrid[r] && Number.isFinite(state.drawdownGrid[r][c]))
          ? Math.max(0, state.drawdownGrid[r][c])
          : 0;
        if (inAq) {
          aqCnt++;
          piezo = elev - baseDepthM - drawdown;
          if (piezo < minPiezo) minPiezo = piezo;
          if (drawdown > maxDrawdown) maxDrawdown = drawdown;
        }

        // Cobertura: prioriza raster nativo HD (Corine 1-13 / GEE DW) si existe
        const nat = (geo && state.cobNative) ? sampleNativeCoverage(geo.lon, geo.lat, state.cobNative) : null;
        if (nat) {
          cobName = nat.name;
          cobHex = nat.hex;
        } else {
          cobName = cellNames[cellCode] || `Capa ${cellCode}`;
          cobHex = cellColors[cellCode] || '#475569';
        }
        cobCounts[cobName] = (cobCounts[cobName] || 0) + 1;

        holdridge = classifyHoldridge(elev, ppam);

        if (elev < minElev) minElev = elev;
        if (elev > maxElev) maxElev = elev;
        if (ppam < minPpam) minPpam = ppam;
        if (ppam > maxPpam) maxPpam = ppam;
        sumPpam += ppam;
        cntPpam++;

        if (prevElev !== null) {
          const dz = elev - prevElev;
          if (dz > 0) climbM += dz; else descentM += Math.abs(dz);
        }
        prevElev = elev;
      } else {
        prevElev = null;
      }

      samples.push({
        idx: i,
        distKm: targetKm,
        nx, ny, c, r,
        lon: geo ? geo.lon : null,
        lat: geo ? geo.lat : null,
        inside,
        elev,
        ppam,
        inAq,
        drawdown,
        piezo,
        cobName,
        cobHex,
        holdridge
      });
    }

    if (!Number.isFinite(minElev)) { minElev = 1000; maxElev = 2000; }
    if (!Number.isFinite(minPpam)) { minPpam = 1000; maxPpam = 2500; }
    const meanPpam = cntPpam ? sumPpam / cntPpam : 0;
    const avgSlopePct = totalKm > 0.01 ? ((climbM + descentM) / (totalKm * 1000)) * 100 : 0;

    let domCob = '—', domCnt = 0;
    for (const [k, v] of Object.entries(cobCounts)) {
      if (v > domCnt) { domCnt = v; domCob = k; }
    }

    const vertices = points.map((p, idx) => ({
      label: String.fromCharCode(65 + (idx % 26)),
      nx: p.nx,
      ny: p.ny,
      distKm: vertCumKm[idx]
    }));

    lastProfile = {
      samples,
      vertices,
      stats: {
        totalKm,
        minElev,
        maxElev,
        minPiezo: Number.isFinite(minPiezo) ? minPiezo : minElev,
        minPpam,
        maxPpam,
        meanPpam,
        climbM,
        descentM,
        avgSlopePct,
        aqPct: validCnt ? (aqCnt / validCnt) * 100 : 0,
        maxDrawdown,
        dominantCob: domCob,
        dominantCobPct: validCnt ? (domCnt / validCnt) * 100 : 0,
        validCnt
      }
    };
    return lastProfile;
  }

  // ================= DIBUJO DE LA LÍNEA DE PERFIL SOBRE EL MAPA =================
  function renderOverlay(ctx, ox, oy, mapW, mapH, state) {
    if (!drawing && points.length < 2) return;

    const toX = nx => ox + nx * mapW;
    const toY = ny => oy + ny * mapH;

    ctx.save();

    // Línea principal trazada (halo oscuro + trazo ámbar brillante)
    if (points.length >= 2) {
      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';
      ctx.beginPath();
      points.forEach((p, i) => {
        const x = toX(p.nx), y = toY(p.ny);
        if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      });
      ctx.strokeStyle = 'rgba(5, 10, 20, 0.85)';
      ctx.lineWidth = 4.2;
      ctx.stroke();

      ctx.strokeStyle = '#fbbf24';
      ctx.lineWidth = 2.1;
      ctx.stroke();
    }

    // Segmento elástico en vivo mientras se dibuja
    if (drawing && points.length >= 1 && hoverMapPt) {
      const last = points[points.length - 1];
      const x1 = toX(last.nx), y1 = toY(last.ny);
      const x2 = toX(hoverMapPt.nx), y2 = toY(hoverMapPt.ny);

      ctx.beginPath();
      ctx.setLineDash([5, 4]);
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
      ctx.strokeStyle = '#fde047';
      ctx.lineWidth = 1.6;
      ctx.stroke();
      ctx.setLineDash([]);

      // Etiqueta flotante con distancia parcial en vivo
      let accKm = 0;
      for (let i = 0; i < points.length - 1; i++) accKm += segmentDistanceKm(points[i], points[i + 1], state);
      const segKm = segmentDistanceKm(last, hoverMapPt, state);
      const tip = `${(accKm + segKm).toFixed(1)} km (doble clic: fin)`;
      ctx.font = 'bold 9.5px system-ui';
      const tw = ctx.measureText(tip).width + 10;
      const bx = clamp(x2 + 8, ox + 4, ox + mapW - tw - 4);
      const by = clamp(y2 - 20, oy + 4, oy + mapH - 18);
      ctx.fillStyle = 'rgba(8, 15, 28, 0.90)';
      ctx.fillRect(bx, by, tw, 16);
      ctx.strokeStyle = 'rgba(251, 191, 36, 0.75)';
      ctx.lineWidth = 1;
      ctx.strokeRect(bx, by, tw, 16);
      ctx.fillStyle = '#fef08a';
      ctx.fillText(tip, bx + 5, by + 11.5);
    }

    // Vértices A, B, C...
    points.forEach((p, idx) => {
      const x = toX(p.nx), y = toY(p.ny);
      const lbl = String.fromCharCode(65 + (idx % 26));
      ctx.beginPath();
      ctx.arc(x, y, 6.5, 0, Math.PI * 2);
      ctx.fillStyle = '#0f172a';
      ctx.fill();
      ctx.lineWidth = 1.8;
      ctx.strokeStyle = '#fbbf24';
      ctx.stroke();

      ctx.fillStyle = '#fef08a';
      ctx.font = 'bold 8.5px system-ui';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(lbl, x, y + 0.5);
    });

    // Baliza sincronizada si el usuario está pasando el mouse sobre la gráfica del perfil
    if (lastProfile && hoverSampleIdx >= 0 && hoverSampleIdx < lastProfile.samples.length) {
      const sp = lastProfile.samples[hoverSampleIdx];
      const hx = toX(sp.nx), hy = toY(sp.ny);
      ctx.beginPath();
      ctx.arc(hx, hy, 8.5, 0, Math.PI * 2);
      ctx.strokeStyle = 'rgba(56, 189, 248, 0.95)';
      ctx.lineWidth = 2;
      ctx.stroke();

      ctx.beginPath();
      ctx.arc(hx, hy, 3.2, 0, Math.PI * 2);
      ctx.fillStyle = '#ffffff';
      ctx.fill();
    }

    // Aviso discreto mientras está activo el modo de trazo
    if (drawing) {
      const banner = points.length === 0
        ? 'MODO PERFIL: Haz clic en el mapa para fijar el punto A (recta o polilínea)'
        : `MODO PERFIL (${points.length} vértice${points.length > 1 ? 's' : ''}): Clic para añadir tramo · Doble clic para cerrar`;
      ctx.font = 'bold 9.5px system-ui';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'alphabetic';
      const tw = Math.min(mapW - 16, ctx.measureText(banner).width + 14);
      ctx.fillStyle = 'rgba(120, 53, 15, 0.90)';
      ctx.fillRect(ox + 6, oy + 28, tw, 17);
      ctx.strokeStyle = '#fbbf24';
      ctx.lineWidth = 1;
      ctx.strokeRect(ox + 6, oy + 28, tw, 17);
      ctx.fillStyle = '#fef3c7';
      ctx.fillText(banner, ox + 12, oy + 40);
    }

    ctx.restore();
  }

  // ================= DIBUJO DE LA GRÁFICA MULTICAPA EN EL PANEL INFERIOR =================
  function renderProfilePanel(ctx, x, y, w, h, state) {
    const prof = computeProfile(state, 180);
    if (!prof) return false;

    const { samples, vertices, stats } = prof;
    const bandH = layers.band === 'none' ? 0 : 12;
    const padL = 44;
    const padR = layers.ppam ? 46 : 12;
    const padT = 18;
    const padB = bandH + 14;
    const plotX = x + padL;
    const plotY = y + padT;
    const plotW = Math.max(40, w - padL - padR);
    const plotH = Math.max(26, h - padT - padB);

    lastPlotBox = { x, y, w, h, plotX, plotY, plotW, plotH };

    const zLowBase = layers.aquifer ? Math.min(stats.minElev, stats.minPiezo) : stats.minElev;
    const zSpan = Math.max(25, stats.maxElev - zLowBase);
    const zMin = zLowBase - zSpan * 0.08;
    const zMax = stats.maxElev + zSpan * 0.08;

    const pSpan = Math.max(120, stats.maxPpam - stats.minPpam);
    const pMin = Math.max(0, stats.minPpam - pSpan * 0.12);
    const pMax = stats.maxPpam + pSpan * 0.12;

    const xOf = distKm => plotX + (stats.totalKm > 0 ? (distKm / stats.totalKm) * plotW : 0);
    const yOfZ = z => plotY + plotH - ((z - zMin) / (zMax - zMin)) * plotH;
    const yOfP = p => plotY + plotH - ((p - pMin) / (pMax - pMin)) * plotH;

    ctx.save();

    // Fondo del panel
    ctx.fillStyle = '#07101f';
    ctx.fillRect(x, y, w, h);
    ctx.strokeStyle = 'rgba(251, 191, 36, 0.45)';
    ctx.lineWidth = 1;
    ctx.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1);

    // Rejilla horizontal sutil (3 niveles)
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.14)';
    ctx.lineWidth = 0.8;
    for (let g = 0; g <= 2; g++) {
      const gy = plotY + (g / 2) * plotH;
      ctx.beginPath();
      ctx.moveTo(plotX, gy);
      ctx.lineTo(plotX + plotW, gy);
      ctx.stroke();
    }

    // 1. Relieve real (DEM): polígono relleno + línea superior
    if (layers.dem) {
      const grad = ctx.createLinearGradient(0, plotY, 0, plotY + plotH);
      grad.addColorStop(0, 'rgba(56, 189, 248, 0.34)');
      grad.addColorStop(1, 'rgba(14, 116, 144, 0.05)');

      // Dibujar por segmentos contiguos dentro de la cuenca (evita caídas artificiales en huecos)
      let seg = [];
      const flushDemSeg = () => {
        if (seg.length < 2) { seg = []; return; }
        ctx.beginPath();
        ctx.moveTo(xOf(seg[0].distKm), plotY + plotH);
        for (const sp of seg) ctx.lineTo(xOf(sp.distKm), yOfZ(sp.elev));
        ctx.lineTo(xOf(seg[seg.length - 1].distKm), plotY + plotH);
        ctx.closePath();
        ctx.fillStyle = grad;
        ctx.fill();

        ctx.beginPath();
        seg.forEach((sp, k) => {
          const sx = xOf(sp.distKm), sy = yOfZ(sp.elev);
          if (k === 0) ctx.moveTo(sx, sy); else ctx.lineTo(sx, sy);
        });
        ctx.strokeStyle = '#38bdf8';
        ctx.lineWidth = 1.7;
        ctx.stroke();
        seg = [];
      };
      for (const sp of samples) {
        if (sp.inside && Number.isFinite(sp.elev)) seg.push(sp);
        else flushDemSeg();
      }
      flushDemSeg();
    }

    // 2. Acuífero: nivel freático (línea punteada cian) + cono de abatimiento (franja naranja)
    if (layers.aquifer) {
      let aqSeg = [];
      const flushAq = () => {
        if (aqSeg.length < 2) { aqSeg = []; return; }
        // Zona de abatimiento por bombeo de pozos
        const hasDD = aqSeg.some(sp => sp.drawdown > 0.15);
        if (hasDD) {
          ctx.beginPath();
          aqSeg.forEach((sp, k) => {
            const sx = xOf(sp.distKm), sy = yOfZ(sp.piezo + sp.drawdown);
            if (k === 0) ctx.moveTo(sx, sy); else ctx.lineTo(sx, sy);
          });
          for (let k = aqSeg.length - 1; k >= 0; k--) {
            ctx.lineTo(xOf(aqSeg[k].distKm), yOfZ(aqSeg[k].piezo));
          }
          ctx.closePath();
          ctx.fillStyle = 'rgba(249, 115, 22, 0.35)';
          ctx.fill();
        }

        ctx.beginPath();
        ctx.setLineDash([4, 3]);
        aqSeg.forEach((sp, k) => {
          const sx = xOf(sp.distKm), sy = yOfZ(sp.piezo);
          if (k === 0) ctx.moveTo(sx, sy); else ctx.lineTo(sx, sy);
        });
        ctx.strokeStyle = '#22d3ee';
        ctx.lineWidth = 1.4;
        ctx.stroke();
        ctx.setLineDash([]);
        aqSeg = [];
      };
      for (const sp of samples) {
        if (sp.inside && sp.inAq && Number.isFinite(sp.piezo)) aqSeg.push(sp);
        else flushAq();
      }
      flushAq();
    }

    // 3. Precipitación (PPAM mm/año en eje derecho)
    if (layers.ppam) {
      let pSeg = [];
      const flushP = () => {
        if (pSeg.length < 2) { pSeg = []; return; }
        ctx.beginPath();
        pSeg.forEach((sp, k) => {
          const sx = xOf(sp.distKm), sy = yOfP(sp.ppam);
          if (k === 0) ctx.moveTo(sx, sy); else ctx.lineTo(sx, sy);
        });
        ctx.strokeStyle = '#c084fc';
        ctx.lineWidth = 1.45;
        ctx.stroke();
        pSeg = [];
      };
      for (const sp of samples) {
        if (sp.inside && Number.isFinite(sp.ppam)) pSeg.push(sp);
        else flushP();
      }
      flushP();
    }

    // 4. Guías verticales de vértices A, B, C...
    ctx.font = 'bold 8px system-ui';
    ctx.textAlign = 'center';
    for (const v of vertices) {
      const vx = xOf(v.distKm);
      ctx.strokeStyle = 'rgba(251, 191, 36, 0.30)';
      ctx.lineWidth = 0.8;
      ctx.beginPath();
      ctx.moveTo(vx, plotY);
      ctx.lineTo(vx, plotY + plotH);
      ctx.stroke();
    }

    // 5. Banda temática inferior (Coberturas o Zonas de Vida Holdridge)
    if (layers.band !== 'none') {
      const bandY = plotY + plotH + 2;
      const stepW = plotW / Math.max(1, samples.length - 1);
      for (let i = 0; i < samples.length; i++) {
        const sp = samples[i];
        const bx = xOf(sp.distKm) - stepW * 0.5;
        const bw = Math.ceil(stepW) + 0.5;
        if (!sp.inside) {
          ctx.fillStyle = '#0b1324';
        } else if (layers.band === 'holdridge') {
          ctx.fillStyle = sp.holdridge ? sp.holdridge.hex : '#10b981';
        } else {
          ctx.fillStyle = sp.cobHex;
        }
        ctx.fillRect(clamp(bx, plotX, plotX + plotW), bandY, Math.min(bw, plotX + plotW - bx), bandH - 1);
      }
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.35)';
      ctx.lineWidth = 0.8;
      ctx.strokeRect(plotX, bandY, plotW, bandH - 1);

      // Etiqueta izquierda de la banda
      ctx.fillStyle = '#94a3b8';
      ctx.font = '7.5px system-ui';
      ctx.textAlign = 'right';
      ctx.fillText(layers.band === 'holdridge' ? 'Holdr.' : 'Cobert.', plotX - 4, bandY + 8.5);
    }

    // 6. Ejes Y (izquierdo: DEM m, derecho: PPAM mm/a) y eje X (km + vértices)
    ctx.font = '8px monospace';
    ctx.textAlign = 'right';
    ctx.fillStyle = '#7dd3fc';
    ctx.fillText(`${Math.round(zMax)}m`, plotX - 4, plotY + 7);
    ctx.fillText(`${Math.round((zMax + zMin) * 0.5)}m`, plotX - 4, plotY + plotH * 0.5 + 3);
    ctx.fillText(`${Math.round(zMin)}m`, plotX - 4, plotY + plotH);

    if (layers.ppam) {
      ctx.textAlign = 'left';
      ctx.fillStyle = '#d8b4fe';
      ctx.fillText(`${Math.round(pMax)}mm`, plotX + plotW + 4, plotY + 7);
      ctx.fillText(`${Math.round((pMax + pMin) * 0.5)}mm`, plotX + plotW + 4, plotY + plotH * 0.5 + 3);
      ctx.fillText(`${Math.round(pMin)}mm`, plotX + plotW + 4, plotY + plotH);
    }

    // Marcas de distancia X
    ctx.fillStyle = '#94a3b8';
    ctx.font = '8px monospace';
    const xLblY = y + h - 3;
    ctx.textAlign = 'left';
    ctx.fillText(`0 km (${vertices[0].label})`, plotX, xLblY);
    ctx.textAlign = 'center';
    ctx.fillText(`${(stats.totalKm * 0.5).toFixed(1)} km`, plotX + plotW * 0.5, xLblY);
    ctx.textAlign = 'right';
    ctx.fillText(`${stats.totalKm.toFixed(1)} km (${vertices[vertices.length - 1].label})`, plotX + plotW, xLblY);

    // 7. Encabezado superior (resumen global o telemetría puntual al hover)
    ctx.font = 'bold 9px system-ui';
    ctx.textAlign = 'left';
    const pathLbl = vertices.map(v => v.label).join('→');

    if (hoverSampleIdx >= 0 && hoverSampleIdx < samples.length) {
      const sp = samples[hoverSampleIdx];
      const hx = xOf(sp.distKm);

      ctx.strokeStyle = 'rgba(255, 255, 255, 0.72)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(hx, plotY);
      ctx.lineTo(hx, plotY + plotH + bandH);
      ctx.stroke();

      if (sp.inside && Number.isFinite(sp.elev)) {
        ctx.beginPath();
        ctx.arc(hx, yOfZ(sp.elev), 3.3, 0, Math.PI * 2);
        ctx.fillStyle = '#38bdf8';
        ctx.fill();
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 1;
        ctx.stroke();
      }
      if (layers.ppam && sp.inside && Number.isFinite(sp.ppam)) {
        ctx.beginPath();
        ctx.arc(hx, yOfP(sp.ppam), 2.8, 0, Math.PI * 2);
        ctx.fillStyle = '#c084fc';
        ctx.fill();
      }

      const aqPart = sp.inAq
        ? ` · N.F. ${Math.round(sp.piezo)}m${sp.drawdown > 0.05 ? ` (-${sp.drawdown.toFixed(1)}m)` : ''}`
        : '';
      const hldPart = sp.holdridge ? ` · ${sp.holdridge.code}` : '';
      const readTxt = sp.inside
        ? `km ${sp.distKm.toFixed(2)} · Cota ${Math.round(sp.elev)}m · PPAM ${Math.round(sp.ppam)}mm/a${aqPart} · ${sp.cobName}${hldPart}`
        : `km ${sp.distKm.toFixed(2)} · Fuera del polígono de la cuenca`;
      ctx.fillStyle = '#fef08a';
      ctx.fillText(readTxt, x + 8, y + 12);
    } else {
      const aqTxt = stats.aqPct > 0.5 ? ` · Acuíf. ${stats.aqPct.toFixed(0)}%` : '';
      const summary = `Perfil ${pathLbl} (${stats.totalKm.toFixed(1)} km) · DEM ${Math.round(stats.minElev)}–${Math.round(stats.maxElev)}m (Pend. ${stats.avgSlopePct.toFixed(1)}%) · PPAM ${Math.round(stats.meanPpam)}mm/a${aqTxt} · Dom: ${stats.dominantCob}`;
      ctx.fillStyle = '#fde68a';
      ctx.fillText(summary, x + 8, y + 12);
    }

    ctx.restore();
    return true;
  }

  // ================= EXPORTACIÓN CSV (UTF-8 BOM PARA EXCEL) =================
  function exportCSV(state) {
    const prof = computeProfile(state, 180);
    if (!prof || !prof.samples.length) return false;

    const header = [
      'muestra', 'distancia_km', 'lon', 'lat', 'en_cuenca',
      'cota_m', 'ppam_mm_a', 'temp_estimada_c',
      'acuifero', 'nivel_freatico_m', 'abatimiento_pozos_m',
      'cobertura', 'zona_holdridge'
    ];
    const lines = [header.join(',')];
    const esc = s => `"${String(s ?? '').replace(/"/g, '""')}"`;

    for (const sp of prof.samples) {
      lines.push([
        sp.idx + 1,
        sp.distKm.toFixed(3),
        sp.lon !== null ? sp.lon.toFixed(6) : '',
        sp.lat !== null ? sp.lat.toFixed(6) : '',
        sp.inside ? 1 : 0,
        Number.isFinite(sp.elev) ? sp.elev.toFixed(1) : '',
        Number.isFinite(sp.ppam) ? sp.ppam.toFixed(1) : '',
        sp.holdridge ? sp.holdridge.tempC.toFixed(1) : '',
        sp.inAq ? 1 : 0,
        Number.isFinite(sp.piezo) ? sp.piezo.toFixed(2) : '',
        sp.drawdown ? sp.drawdown.toFixed(2) : '0.00',
        esc(sp.cobName),
        esc(sp.holdridge ? sp.holdridge.code : '')
      ].join(','));
    }

    const basinSlug = (state && state.activeBasin && state.activeBasin.nombre)
      ? state.activeBasin.nombre.replace(/[^a-zA-Z0-9_-]+/g, '_').slice(0, 32)
      : 'cuenca';
    const blob = new Blob(['\uFEFF' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `perfil_multicapa_${basinSlug}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    return true;
  }

  // ================= API DE CONTROL E INTERACCIÓN =================
  function startDrawing() {
    drawing = true;
    points = [];
    hoverMapPt = null;
    hoverSampleIdx = -1;
    lastProfile = null;
  }

  function addPoint(nx, ny) {
    const pt = { nx: clamp(nx, 0, 1), ny: clamp(ny, 0, 1) };
    // Evitar doble vértice accidental exactamente encima del anterior
    if (points.length) {
      const prev = points[points.length - 1];
      if (Math.hypot(pt.nx - prev.nx, pt.ny - prev.ny) < 0.004) return points.length;
    }
    points.push(pt);
    return points.length;
  }

  function finishDrawing() {
    drawing = false;
    hoverMapPt = null;
    if (points.length < 2) {
      points = [];
      lastProfile = null;
      return false;
    }
    return true;
  }

  function undoPoint() {
    if (points.length) points.pop();
    if (points.length < 2) lastProfile = null;
    return points.length;
  }

  function clear() {
    drawing = false;
    points = [];
    hoverMapPt = null;
    hoverSampleIdx = -1;
    lastProfile = null;
  }

  function setMapHover(nx, ny) {
    if (!drawing) { hoverMapPt = null; return false; }
    hoverMapPt = (nx === null || ny === null) ? null : { nx: clamp(nx, 0, 1), ny: clamp(ny, 0, 1) };
    return true;
  }

  function handlePanelHover(px, py) {
    if (!lastPlotBox || !lastProfile || !lastProfile.samples.length) {
      if (hoverSampleIdx !== -1) { hoverSampleIdx = -1; return true; }
      return false;
    }
    const b = lastPlotBox;
    const inside = px >= b.plotX && px <= b.plotX + b.plotW && py >= b.y && py <= b.y + b.h;
    if (!inside) {
      if (hoverSampleIdx !== -1) { hoverSampleIdx = -1; return true; }
      return false;
    }
    const frac = clamp((px - b.plotX) / b.plotW, 0, 1);
    const idx = Math.round(frac * (lastProfile.samples.length - 1));
    if (idx !== hoverSampleIdx) { hoverSampleIdx = idx; return true; }
    return false;
  }

  function clearPanelHover() {
    if (hoverSampleIdx !== -1) { hoverSampleIdx = -1; return true; }
    return false;
  }

  function setLayer(key, val) {
    if (key === 'band') layers.band = String(val || 'cob');
    else if (key in layers) layers[key] = !!val;
  }

  window.STIProfiles = {
    isDrawing: () => drawing,
    hasProfile: () => points.length >= 2,
    getPointCount: () => points.length,
    getPoints: () => points.slice(),
    getLayers: () => ({ ...layers }),
    setLayer,
    startDrawing,
    addPoint,
    finishDrawing,
    undoPoint,
    clear,
    setMapHover,
    handlePanelHover,
    clearPanelHover,
    computeProfile,
    renderOverlay,
    renderProfilePanel,
    exportCSV
  };
})();