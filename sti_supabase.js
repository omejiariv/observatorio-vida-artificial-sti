/* ============================================================================
   OBSERVATORIO DE VIDA ARTIFICIAL Y SEGURIDAD TERRITORIAL v5.4
   Módulo: sti_supabase.js
   - Conector PostGIS (Supabase RPC):
       * obs_catalogo_cuencas / obs_cuenca_geojson (codificación IDEAM)
       * obs_cuenca_capas (red_drenaje, bocatomas, cabeceras_municipales,
         centros_poblados recortados a la cuenca activa)
   - Máscara real (celdas externas = -2), recorte vectorial e inspector real
   ============================================================================ */
(() => {
  const SUPABASE_URL = 'https://ldunpssoxvifemoyeuac.supabase.co';
  const KEY_STORAGE  = 'obs_sihcli_anon_key';

  const catalogCache = {};
  let activeBasin = null;
  let activeLayers = null;
  const layerVis = {
    drenaje: true,
    bocatomas: true,
    cabeceras: true,
    centros: true
  };

  function getApiKey() {
    try { return (localStorage.getItem(KEY_STORAGE) || '').trim(); }
    catch { return ''; }
  }

  function setApiKey(k) {
    try { localStorage.setItem(KEY_STORAGE, String(k || '').trim()); }
    catch { /* ignore */ }
  }

  async function callRPC(fnName, body) {
    const key = getApiKey();
    if (!key) throw new Error('Pega primero tu llave pública (anon / publishable) de Supabase.');
    const headers = { 'apikey': key, 'Content-Type': 'application/json' };
    if (key.startsWith('eyJ')) headers['Authorization'] = `Bearer ${key}`;
    const res = await fetch(`${SUPABASE_URL}/rest/v1/rpc/${fnName}`, {
      method: 'POST',
      headers,
      body: JSON.stringify(body || {})
    });
    if (!res.ok) {
      let detail = '';
      try { detail = (await res.json()).message || ''; } catch { /* ignore */ }
      throw new Error(`HTTP ${res.status}${detail ? ': ' + detail : ''}`);
    }
    return res.json();
  }

  const BASIN_LEVELS = new Set(['ah', 'zh', 'szh', 'nss1', 'nss2', 'nss3']);
  function isBasinLevel(nivel) {
    return BASIN_LEVELS.has(String(nivel || '').trim().toLowerCase());
  }

  async function fetchCatalog(nivel, force = false) {
    const lv = String(nivel || 'nss1').trim().toLowerCase();
    if (!force && catalogCache[lv]) return catalogCache[lv];
    let rows;
    try {
      rows = await callRPC('obs_catalogo_territorio', { p_nivel: lv });
    } catch (err) {
      if (isBasinLevel(lv) && /404|PGRST202|Could not find/i.test(String(err.message || ''))) {
        rows = await callRPC('obs_catalogo_cuencas', { p_nivel: lv });
      } else {
        throw err;
      }
    }
    catalogCache[lv] = Array.isArray(rows) ? rows : [];
    return catalogCache[lv];
  }

  async function fetchBasin(nivel, codigo) {
    const lv = String(nivel || 'nss1').trim().toLowerCase();
    const cod = String(codigo || '').trim();
    let data;
    try {
      data = await callRPC('obs_territorio_geojson', { p_nivel: lv, p_codigo: cod });
    } catch (err) {
      if (isBasinLevel(lv) && /404|PGRST202|Could not find/i.test(String(err.message || ''))) {
        data = await callRPC('obs_cuenca_geojson', { p_nivel: lv, p_codigo: cod });
      } else {
        throw err;
      }
    }
    const payload = Array.isArray(data) ? data[0] : data;
    if (!payload || !payload.feature || !payload.feature.geometry) {
      throw new Error('No se encontró geometría válida para esa unidad territorial.');
    }
    return payload;
  }

  async function fetchBasinLayers(payload) {
    if (!payload || !payload.feature || !payload.feature.geometry) {
      activeLayers = null;
      return null;
    }
    const res = await callRPC('obs_cuenca_capas', {
      p_geojson: payload.feature.geometry,
      p_area_km2: Number(payload.area_km2) || 50
    });
    activeLayers = res || null;
    return activeLayers;
  }

  // ================= GEOMETRÍA Y PROYECCIÓN DE ASPECTO REAL =================
  function getPolygons(geom) {
    if (!geom) return [];
    if (geom.type === 'Polygon') return [geom.coordinates];
    if (geom.type === 'MultiPolygon') return geom.coordinates;
    return [];
  }

  function pointInRing(x, y, ring) {
    let inside = false;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const xi = ring[i][0], yi = ring[i][1];
      const xj = ring[j][0], yj = ring[j][1];
      const hit = ((yi > y) !== (yj > y)) &&
        (x < ((xj - xi) * (y - yi)) / ((yj - yi) || 1e-12) + xi);
      if (hit) inside = !inside;
    }
    return inside;
  }

  function pointInPolys(x, y, polys) {
    for (const rings of polys) {
      if (!rings || !rings.length || !pointInRing(x, y, rings[0])) continue;
      let inHole = false;
      for (let h = 1; h < rings.length; h++) {
        if (pointInRing(x, y, rings[h])) { inHole = true; break; }
      }
      if (!inHole) return true;
    }
    return false;
  }

  function computeViewport(bbox, mapW = 780, mapH = 420) {
    const [xmin, ymin, xmax, ymax] = bbox;
    const midLat = (ymin + ymax) * 0.5;
    const cosLat = Math.max(0.2, Math.cos((midLat * Math.PI) / 180));
    const padX = Math.max(1e-5, (xmax - xmin) * 0.06);
    const padY = Math.max(1e-5, (ymax - ymin) * 0.06);

    let dx = (xmax - xmin) + 2 * padX;
    let dy = (ymax - ymin) + 2 * padY;
    const cx = (xmin + xmax) * 0.5;
    const cy = (ymin + ymax) * 0.5;

    const targetRatio = mapW / mapH;
    const curRatio = (dx * cosLat) / dy;
    if (curRatio < targetRatio) dx = (dy * targetRatio) / cosLat;
    else dy = (dx * cosLat) / targetRatio;

    return {
      vxMin: cx - dx * 0.5,
      vxMax: cx + dx * 0.5,
      vyMin: cy - dy * 0.5,
      vyMax: cy + dy * 0.5,
      spanX: dx,
      spanY: dy
    };
  }

  // ================= RASTERIZACIÓN DE MÁSCARA REAL DE CUENCA =================
  function buildFromBasin(payload, cols, rows, opts = {}) {
    const polys = getPolygons(payload.feature.geometry);
    const vp = computeViewport(payload.bbox, 780, 420);
    const emptyInside = !!opts.emptyInside;

    const grid = Array.from({ length: rows }, () => new Array(cols).fill(-2));
    const aqMask = Array.from({ length: rows }, () => new Array(cols).fill(0));
    const insideMask = Array.from({ length: rows }, () => new Array(cols).fill(0));
    const insideCells = [];

    for (let r = 0; r < rows; r++) {
      const cy = vp.vyMax - ((r + 0.5) / rows) * vp.spanY;
      for (let c = 0; c < cols; c++) {
        const cx = vp.vxMin + ((c + 0.5) / cols) * vp.spanX;
        if (pointInPolys(cx, cy, polys)) {
          insideMask[r][c] = 1;
          grid[r][c] = emptyInside ? -1 : 1;
          insideCells.push({ r, c });
        }
      }
    }

    if (!insideCells.length) {
      const mr = Math.floor(rows / 2), mc = Math.floor(cols / 2);
      insideMask[mr][mc] = 1;
      grid[mr][mc] = emptyInside ? -1 : 1;
      insideCells.push({ r: mr, c: mc });
    }

    activeBasin = {
      nivel: payload.nivel,
      codigo: payload.codigo,
      nombre: payload.nombre,
      area_km2: Number(payload.area_km2) || 50,
      n_poligonos: payload.n_poligonos || 1,
      feature: payload.feature,
      polys,
      viewport: vp
    };
    if (Array.isArray(insideCells) && cols > 0 && rows > 0) {
      const _inMask = new Uint8Array(cols * rows);
      for (const pt of insideCells) {
        if (pt && pt.r >= 0 && pt.r < rows && pt.c >= 0 && pt.c < cols) {
          _inMask[pt.r * cols + pt.c] = 1;
        }
      }
      activeBasin.cols = cols;
      activeBasin.rows = rows;
      activeBasin.insideMask = _inMask;
    }

    let minC = cols, maxC = 0, minR = rows, maxR = 0;
    let sumC = 0, sumR = 0;
    for (const pt of insideCells) {
      if (pt.c < minC) minC = pt.c;
      if (pt.c > maxC) maxC = pt.c;
      if (pt.r < minR) minR = pt.r;
      if (pt.r > maxR) maxR = pt.r;
      sumC += pt.c; sumR += pt.r;
    }
    const cSpan = Math.max(1, maxC - minC);
    const centC = Math.round(sumC / insideCells.length);
    const centR = Math.round(sumR / insideCells.length);

    const riverRows = new Array(cols).fill(centR);
    const profileElev = new Array(cols);
    const riverPath = [];

    for (let c = 0; c < cols; c++) {
      const t = Math.max(0, Math.min(1, (c - minC) / cSpan));
      profileElev[c] = Math.round(2200 - Math.pow(t, 0.85) * 1100);
      const colInside = [];
      for (let r = 0; r < rows; r++) if (insideMask[r][c]) colInside.push(r);
      if (colInside.length) {
        const rr = colInside[Math.floor(colInside.length * 0.5)];
        riverRows[c] = rr;
        riverPath.push({ r: rr, c });
      } else if (c > 0) {
        riverRows[c] = riverRows[c - 1];
      }
    }

    const pickOnRiver = frac => {
      if (!riverPath.length) return { r: centR, c: centC };
      const idx = Math.max(0, Math.min(riverPath.length - 1, Math.floor(riverPath.length * frac)));
      return { r: riverPath[idx].r, c: riverPath[idx].c };
    };

    const bocPt = pickOnRiver(0.24);
    const embPt = pickOnRiver(0.38);
    const brgPt = pickOnRiver(0.54);
    const schPt = pickOnRiver(0.68);

    if (emptyInside) {
      return {
        grid, aqMask, riverRows, profileElev,
        bocatoma: { c: bocPt.c, r: bocPt.r, active: false },
        bridge:   { c: brgPt.c, r: brgPt.r, active: false },
        embalse:  { c: embPt.c, r: embPt.r, active: false },
        school:   { c: schPt.c, r: schPt.r },
        wells: [],
        activeCellCount: insideCells.length,
        areaKm2: activeBasin.area_km2
      };
    }

    for (const { r, c } of insideCells) {
      const t = (c - minC) / cSpan;
      const dRiv = Math.abs(r - riverRows[c]);
      if (t < 0.30) grid[r][c] = dRiv <= 6 ? 5 : 0;
      else if (t < 0.88) {
        const h = (r * 13 + c * 17) % 10;
        if (h < 2) grid[r][c] = 2;
        else if (h < 5) grid[r][c] = 3;
        else grid[r][c] = 1;
      } else grid[r][c] = 0;
      if (t >= 0.44 && dRiv <= 5) aqMask[r][c] = 1;
    }

    for (const { r, c } of riverPath) {
      for (let w = -2; w <= 2; w++) {
        const nr = r + w;
        if (nr >= 0 && nr < rows && insideMask[nr][c]) grid[nr][c] = 4;
      }
      grid[r][c] = 6;
    }

    const urbR = Math.max(1, Math.min(rows - 2, schPt.r - 3));
    const urbC = schPt.c;
    for (let dr = -2; dr <= 2; dr++) {
      for (let dc = -2; dc <= 2; dc++) {
        const nr = urbR + dr, nc = urbC + dc;
        if (nr >= 0 && nr < rows && nc >= 0 && nc < cols && insideMask[nr][nc] && grid[nr][nc] !== 6) {
          grid[nr][nc] = (Math.abs(dr) <= 1 && Math.abs(dc) <= 1) ? 9 : 7;
        }
      }
    }
    if (insideMask[urbR] && insideMask[urbR][urbC]) grid[urbR][urbC] = 8;

    const coalPt = pickOnRiver(0.45);
    for (let dr = -4; dr <= -2; dr++)
      for (let dc = -1; dc <= 2; dc++) {
        const nr = coalPt.r + dr, nc = coalPt.c + dc;
        if (nr >= 0 && nr < rows && nc >= 0 && nc < cols && insideMask[nr][nc] && grid[nr][nc] !== 6) grid[nr][nc] = 12;
      }

    const lowPt = pickOnRiver(0.86);
    for (let dr = -2; dr <= 0; dr++)
      for (let dc = 0; dc <= 2; dc++) {
        const nr = lowPt.r + dr, nc = lowPt.c + dc;
        if (nr >= 0 && nr < rows && nc >= 0 && nc < cols && insideMask[nr][nc] && grid[nr][nc] !== 6) grid[nr][nc] = 13;
      }

    for (let c = minC; c <= maxC; c++) {
      const cr = Math.max(0, Math.min(rows - 1, urbR));
      if (insideMask[cr][c] && ![6, 7, 8, 9, 13].includes(grid[cr][c])) grid[cr][c] = 10;
    }

    return {
      grid, aqMask, riverRows, profileElev,
      bocatoma: { c: bocPt.c, r: bocPt.r, active: true },
      bridge:   { c: brgPt.c, r: brgPt.r, active: true },
      embalse:  { c: embPt.c, r: embPt.r, active: !!opts.embalse },
      school:   { c: urbC, r: urbR },
      wells: [],
      activeCellCount: insideCells.length,
      areaKm2: activeBasin.area_km2
    };
  }

  // ================= CAPAS REALES DE SUPABASE (RED, BOCATOMAS, CABECERAS, CENTROS) =================
  function traceGeoJSON(ctx, geom, toX, toY) {
    if (!geom) return;
    const drawLine = coords => {
      for (let i = 0; i < coords.length; i++) {
        const x = toX(coords[i][0]), y = toY(coords[i][1]);
        if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      }
    };
    const drawPoly = rings => {
      for (const ring of rings) {
        if (!ring || ring.length < 2) continue;
        drawLine(ring);
        ctx.closePath();
      }
    };

    if (geom.type === 'LineString') drawLine(geom.coordinates);
    else if (geom.type === 'MultiLineString') geom.coordinates.forEach(drawLine);
    else if (geom.type === 'Polygon') drawPoly(geom.coordinates);
    else if (geom.type === 'MultiPolygon') geom.coordinates.forEach(drawPoly);
    else if (geom.type === 'GeometryCollection' && Array.isArray(geom.geometries)) {
      geom.geometries.forEach(g => traceGeoJSON(ctx, g, toX, toY));
    }
  }

  function drawHaloText(ctx, text, x, y, fillStyle, font) {
    ctx.font = font;
    ctx.lineWidth = 2.6;
    ctx.strokeStyle = 'rgba(5, 10, 20, 0.88)';
    ctx.strokeText(text, x, y);
    ctx.fillStyle = fillStyle;
    ctx.fillText(text, x, y);
  }

  function renderOverlayLayers(ctx, ox, oy, mapW, mapH, visOverride) {
    if (!activeBasin || !activeBasin.viewport || !activeLayers) return;
    const _ov = visOverride || window._stiOverlayVisOverride || null;
    const lv = _ov || layerVis;
    const _isThemed = Boolean(_ov);
    const vp = activeBasin.viewport;
    const toX = lon => ox + ((lon - vp.vxMin) / vp.spanX) * mapW;
    const toY = lat => oy + ((vp.vyMax - lat) / vp.spanY) * mapH;

    // 1. Geometrías recortadas estrictamente al polígono de la cuenca
    ctx.save();
    clipToBasin(ctx, ox, oy, mapW, mapH);

    // 1a. Red de drenaje
    if (lv.drenaje && Array.isArray(activeLayers.red_drenaje) && activeLayers.red_drenaje.length) {
      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';
      // Tributarios sin nombre (trazo fino)
      ctx.beginPath();
      for (const d of activeLayers.red_drenaje) {
        if (!d.nombre && d.geom) traceGeoJSON(ctx, d.geom, toX, toY);
      }
      const _fine = Boolean(_ov && _ov.fineStreams);
      ctx.strokeStyle = _fine ? 'rgba(56, 189, 248, 0.36)' : (_isThemed ? 'rgba(56, 189, 248, 0.78)' : 'rgba(56, 189, 248, 0.55)');
      ctx.lineWidth = _fine ? 0.5 : (_isThemed ? 1.05 : 0.85);
      ctx.stroke();

      // Cauces nombrados (trazo principal)
      ctx.beginPath();
      for (const d of activeLayers.red_drenaje) {
        if (d.nombre && d.geom) traceGeoJSON(ctx, d.geom, toX, toY);
      }
      ctx.strokeStyle = _fine ? 'rgba(125, 211, 252, 0.88)' : (_isThemed ? 'rgba(186, 230, 253, 0.98)' : 'rgba(125, 211, 252, 0.92)');
      ctx.lineWidth = _fine ? 1.15 : (_isThemed ? 1.85 : 1.45);
      ctx.stroke();
    }

    // 1b. Cabeceras municipales
    if (lv.cabeceras && Array.isArray(activeLayers.cabeceras_municipales) && activeLayers.cabeceras_municipales.length) {
      ctx.beginPath();
      for (const c of activeLayers.cabeceras_municipales) {
        if (c.geom) traceGeoJSON(ctx, c.geom, toX, toY);
      }
      ctx.fillStyle = _isThemed ? 'rgba(244, 63, 94, 0.54)' : 'rgba(244, 63, 94, 0.34)';
      ctx.fill('evenodd');
      ctx.strokeStyle = _isThemed ? '#fecdd3' : '#fda4af';
      ctx.lineWidth = _isThemed ? 1.85 : 1.3;
      ctx.stroke();
    }

    // 1c. Centros poblados
    if (lv.centros && Array.isArray(activeLayers.centros_poblados) && activeLayers.centros_poblados.length) {
      ctx.beginPath();
      for (const cp of activeLayers.centros_poblados) {
        if (cp.geom) traceGeoJSON(ctx, cp.geom, toX, toY);
      }
      ctx.fillStyle = _isThemed ? 'rgba(250, 204, 21, 0.56)' : 'rgba(250, 204, 21, 0.38)';
      ctx.fill('evenodd');
      ctx.strokeStyle = _isThemed ? '#fef08a' : '#fde047';
      ctx.lineWidth = _isThemed ? 1.55 : 1.1;
      ctx.stroke();
    }
    ctx.restore();

    // 2. Puntos y etiquetas (sin cortar texto en el borde)
    ctx.save();
    if (lv.bocatomas && Array.isArray(activeLayers.bocatomas) && activeLayers.bocatomas.length) {
      for (const b of activeLayers.bocatomas) {
        const bx = toX(b.lon), by = toY(b.lat);
        if (bx < ox || bx > ox + mapW || by < oy || by > oy + mapH) continue;
        const isMun = String(b.tipo || '').toUpperCase().includes('MUNICIPAL');
        ctx.fillStyle = isMun ? '#38bdf8' : '#22d3ee';
        ctx.beginPath();
        ctx.arc(bx, by, isMun ? 3.8 : 2.7, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = '#082f49';
        ctx.lineWidth = 1.1;
        ctx.stroke();
      }
    }

    // Etiquetas de cabeceras municipales
    if (lv.cabeceras && Array.isArray(activeLayers.cabeceras_municipales)) {
      const maxLbl = _isThemed ? 28 : (activeLayers.cabeceras_municipales.length <= 16 ? 16 : 8);
      activeLayers.cabeceras_municipales.slice(0, maxLbl).forEach(c => {
        const cx = toX(c.lon), cy = toY(c.lat);
        if (cx >= ox + 8 && cx <= ox + mapW - 45 && cy >= oy + 14 && cy <= oy + mapH - 6) {
          if (_isThemed) { ctx.beginPath(); ctx.arc(cx, cy, 3.2, 0, Math.PI * 2); ctx.fillStyle = '#f43f5e'; ctx.fill(); ctx.strokeStyle = '#fff1f2'; ctx.lineWidth = 1.1; ctx.stroke(); }
          drawHaloText(ctx, c.nombre, cx + 5, cy + 3, '#ffe4e6', _isThemed ? 'bold 9.2px system-ui' : 'bold 8.5px system-ui');
        }
      });
    }

    // Etiquetas de centros poblados (solo si no saturan la vista)
    if (lv.centros && Array.isArray(activeLayers.centros_poblados) && activeLayers.centros_poblados.length <= (_isThemed ? 40 : 22)) {
      activeLayers.centros_poblados.forEach(cp => {
        const cx = toX(cp.lon), cy = toY(cp.lat);
        if (cx >= ox + 8 && cx <= ox + mapW - 45 && cy >= oy + 14 && cy <= oy + mapH - 6) {
          if (_isThemed) { ctx.beginPath(); ctx.arc(cx, cy, 2.3, 0, Math.PI * 2); ctx.fillStyle = '#facc15'; ctx.fill(); ctx.strokeStyle = '#422006'; ctx.lineWidth = 0.9; ctx.stroke(); }
          drawHaloText(ctx, cp.nombre, cx + 4, cy - 3, '#fef08a', _isThemed ? 'bold 8.2px system-ui' : '7.8px system-ui');
        }
      });
    }
    ctx.restore();
  }

  function inspectRealLayerAt(px, py, ox, oy, mapW, mapH) {
    if (!activeBasin || !activeBasin.viewport || !activeLayers) return '';
    const vp = activeBasin.viewport;
    const toX = lon => ox + ((lon - vp.vxMin) / vp.spanX) * mapW;
    const toY = lat => oy + ((vp.vyMax - lat) / vp.spanY) * mapH;
    const lon = vp.vxMin + ((px - ox) / mapW) * vp.spanX;
    const lat = vp.vyMax - ((py - oy) / mapH) * vp.spanY;
    const hits = [];

    if (layerVis.bocatomas && Array.isArray(activeLayers.bocatomas)) {
      let best = null, bestD = 10;
      for (const b of activeLayers.bocatomas) {
        const d = Math.hypot(toX(b.lon) - px, toY(b.lat) - py);
        if (d < bestD) { bestD = d; best = b; }
      }
      if (best) {
        const qTxt = best.q ? ` · Q=${best.q}` : '';
        const susTxt = best.suscriptor ? ` · Susc: ${best.suscriptor}` : '';
        hits.push(`<br/><span style="color:#22d3ee;">Bocatoma:</span> <strong>${best.nombre}</strong> (${best.tipo || 'Acueducto'}, ${best.municipio}${qTxt}${susTxt})`);
      }
    }

    if (layerVis.cabeceras && Array.isArray(activeLayers.cabeceras_municipales)) {
      const hitCab = activeLayers.cabeceras_municipales.find(c =>
        (c.geom && pointInPolys(lon, lat, getPolygons(c.geom))) ||
        Math.hypot(toX(c.lon) - px, toY(c.lat) - py) < 10
      );
      if (hitCab) hits.push(`<br/><span style="color:#fda4af;">Cabecera municipal:</span> <strong>${hitCab.nombre}</strong> (${hitCab.cod_mpio})`);
    }

    if (layerVis.centros && Array.isArray(activeLayers.centros_poblados)) {
      const hitCp = activeLayers.centros_poblados.find(cp =>
        (cp.geom && pointInPolys(lon, lat, getPolygons(cp.geom))) ||
        Math.hypot(toX(cp.lon) - px, toY(cp.lat) - py) < 9
      );
      if (hitCp) hits.push(`<br/><span style="color:#fde047;">Centro poblado:</span> <strong>${hitCp.nombre}</strong> (${hitCp.municipio})`);
    }

    if (layerVis.drenaje && Array.isArray(activeLayers.red_drenaje)) {
      let bestName = '', bestD = 8;
      const scanCoords = (coords, nm) => {
        for (let i = 0; i < coords.length; i++) {
          const d = Math.hypot(toX(coords[i][0]) - px, toY(coords[i][1]) - py);
          if (d < bestD) { bestD = d; bestName = nm; }
        }
      };
      for (const r of activeLayers.red_drenaje) {
        if (!r.nombre || !r.geom) continue;
        if (r.geom.type === 'LineString') scanCoords(r.geom.coordinates, r.nombre);
        else if (r.geom.type === 'MultiLineString') r.geom.coordinates.forEach(c => scanCoords(c, r.nombre));
      }
      if (bestName) hits.push(`<br/><span style="color:#7dd3fc;">Drenaje:</span> <strong>${bestName}</strong>`);
    }

    return hits.join('');
  }

  // ================= CONTORNO Y RECORTE VECTORIAL REAL =================
  function renderContour(ctx, ox, oy, mapW, mapH) {
    if (!activeBasin || !activeBasin.polys || !activeBasin.viewport) return;
    const vp = activeBasin.viewport;
    const toX = lon => ox + ((lon - vp.vxMin) / vp.spanX) * mapW;
    const toY = lat => oy + ((vp.vyMax - lat) / vp.spanY) * mapH;

    ctx.save();
    ctx.strokeStyle = '#38bdf8';
    ctx.lineWidth = 1.9;
    ctx.shadowColor = 'rgba(56, 189, 248, 0.45)';
    ctx.shadowBlur = 4;

    for (const rings of activeBasin.polys) {
      for (const ring of rings) {
        if (!ring || ring.length < 2) continue;
        ctx.beginPath();
        for (let i = 0; i < ring.length; i++) {
          const x = toX(ring[i][0]);
          const y = toY(ring[i][1]);
          if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
        }
        ctx.closePath();
        ctx.stroke();
      }
    }

    ctx.shadowBlur = 0;
    const tag = `${activeBasin.nivel.toUpperCase()} ${activeBasin.codigo} · ${activeBasin.nombre} (${activeBasin.area_km2.toLocaleString('es-CO')} km²)`;
    ctx.font = 'bold 10px system-ui';
    const tw = Math.min(mapW - 20, ctx.measureText(tag).width + 14);
    ctx.fillStyle = 'rgba(8, 15, 28, 0.86)';
    ctx.fillRect(ox + 6, oy + 6, tw, 18);
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.55)';
    ctx.lineWidth = 1;
    ctx.strokeRect(ox + 6, oy + 6, tw, 18);
    ctx.fillStyle = '#bae6fd';
    ctx.fillText(tag, ox + 12, oy + 18);
    ctx.restore();
  }

  function clipToBasin(ctx, ox, oy, mapW, mapH) {
    if (!activeBasin || !activeBasin.polys || !activeBasin.viewport) return false;
    const vp = activeBasin.viewport;
    const toX = lon => ox + ((lon - vp.vxMin) / vp.spanX) * mapW;
    const toY = lat => oy + ((vp.vyMax - lat) / vp.spanY) * mapH;
    ctx.beginPath();
    let traced = 0;
    for (const rings of activeBasin.polys) {
      if (!Array.isArray(rings)) continue;
      for (const ring of rings) {
        if (!ring || ring.length < 3) continue;
        for (let i = 0; i < ring.length; i++) {
          const x = toX(ring[i][0]);
          const y = toY(ring[i][1]);
          if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
        }
        ctx.closePath();
        traced++;
      }
    }
    if (traced > 0) {
      ctx.clip('evenodd');
      return true;
    }
    return false;
  }

  function clearActiveBasin() { activeBasin = null; activeLayers = null; }
  function getActiveBasin() { return activeBasin; }
  function getActiveLayers() { return activeLayers; }
  function setLayerVisibility(key, val) { if (key in layerVis) layerVis[key] = !!val; }
  function getLayerVisibility() { return { ...layerVis }; }

  window.STISupabase = {
    SUPABASE_URL,
    getApiKey,
    setApiKey,
    isBasinLevel,
    fetchCatalog,
    fetchBasin,
    fetchBasinLayers,
    buildFromBasin,
    renderOverlayLayers,
    inspectRealLayerAt,
    renderContour,
    clipToBasin,
    clearActiveBasin,
    getActiveBasin,
    getActiveLayers,
    setLayerVisibility,
    getLayerVisibility
  };
})();

/* === Enlace mágico de clase (#key=...) — sin guardar llave en GitHub === */
(() => {
  function runMagicKey() {
    const hash = window.location.hash || '';
    if (!hash || !hash.includes('key=')) return;
    const params = new URLSearchParams(hash.replace(/^#/, ''));
    const rawKey = (params.get('key') || '').trim();
    if (!rawKey) return;

    try {
      history.replaceState(null, '', window.location.pathname + window.location.search);
    } catch (_) {}

    let tries = 0;
    const timer = setInterval(() => {
      tries++;
      const input = Array.from(document.querySelectorAll('input')).find(el =>
        /llave|anon|publishable/i.test(el.placeholder || '')
      );
      const btn = (input && input.parentElement && Array.from(input.parentElement.querySelectorAll('button')).find(b => /conectar/i.test(b.textContent || '')))
        || Array.from(document.querySelectorAll('button')).find(b => /^conectar$/i.test((b.textContent || '').trim()));

      if (input && btn) {
        clearInterval(timer);
        input.value = rawKey;
        input.dispatchEvent(new Event('input', { bubbles: true }));
        input.dispatchEvent(new Event('change', { bubbles: true }));
        setTimeout(() => btn.click(), 120);
      } else if (tries >= 12) {
        clearInterval(timer);
      }
    }, 250);
  }

  window.addEventListener('hashchange', runMagicKey);
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', runMagicKey);
  } else {
    runMagicKey();
  }
})();