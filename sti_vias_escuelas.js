/* ============================================================================
   OBSERVATORIO DE INTELIGENCIA HIDROTERRITORIAL v6.6
   Módulo: sti_vias_escuelas.js
   Integración de Red Vial + Sedes Educativas Rurales y Tabla Oficial Antioquia
   ============================================================================ */
(() => {
  const VIAS_URL     = 'https://ldunpssoxvifemoyeuac.supabase.co/storage/v1/object/public/geojson/vias_wgs84.geojson';
  const ESC_GEO_URL  = 'https://ldunpssoxvifemoyeuac.supabase.co/storage/v1/object/public/geojson/Sede_EducativasRurales_wgs84.geojson';
  const ESC_CSV_URL  = 'https://ldunpssoxvifemoyeuac.supabase.co/storage/v1/object/public/sihcli_maestros/Sedes_de_los_Establecimientos_Educativos_del_Departamento_de_Antioquia_20261207.csv';

  let viasLoaded = false, viasLoading = false, viasError = null;
  let escLoaded  = false, escLoading  = false, escError  = null;
  let csvLoaded  = false, csvLoading  = false;

  let allVias = [];
  let allEscGeo = [];
  let allEscCsv = [];
  let csvBySede = new Map();

  let viasCacheKey = '';
  let viasBasin = { basinName: '', inside: [], nearby: [], totalKm: 0, byCat: {} };

  let escCacheKey = '';
  let escBasin = { basinName: '', inside: [], nearby: [], muns: new Set(), byLevel: { media: 0, sec: 0, prim: 0 }, escuelaNueva: 0 };

  let selectedSchool = null;
  let modalEl = null;
  let modalTab = 'basin';
  let lastGrid = null, lastCols = 0, lastRows = 0;
  let modalPollTimer = null;
  let modalQuery = '';
  let modalZone = 'ALL';

  function norm(s) {
    return String(s || '')
      .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
      .toLowerCase().replace(/\s+/g, ' ').trim();
  }

  function clean(s) {
    const t = String(s == null ? '' : s).trim();
    return /^(nan|null|none|undefined)$/i.test(t) ? '' : t;
  }

  function parseCSV(text) {
    const rows = [];
    let cur = '', inQ = false, row = [];
    for (let i = 0; i < text.length; i++) {
      const ch = text[i], nxt = text[i + 1];
      if (ch === '"') {
        if (inQ && nxt === '"') { cur += '"'; i++; }
        else inQ = !inQ;
      } else if (ch === ',' && !inQ) {
        row.push(cur); cur = '';
      } else if ((ch === '\n' || ch === '\r') && !inQ) {
        if (ch === '\r' && nxt === '\n') i++;
        row.push(cur); cur = '';
        if (row.some(c => c.trim() !== '')) rows.push(row);
        row = [];
      } else {
        cur += ch;
      }
    }
    if (cur.length || row.length) {
      row.push(cur);
      if (row.some(c => c.trim() !== '')) rows.push(row);
    }
    return rows;
  }

  function getViewport(ab) {
    const vp = ab && ab.viewport;
    if (!vp) return null;
    if (Number.isFinite(Number(vp.vxMin)) && Number.isFinite(Number(vp.spanX)) &&
        Number.isFinite(Number(vp.vyMax)) && Number.isFinite(Number(vp.spanY))) {
      const minX = Number(vp.vxMin);
      const maxX = minX + Number(vp.spanX);
      const maxY = Number(vp.vyMax);
      const minY = maxY - Number(vp.spanY);
      return { minX, minY, maxX, maxY, spanX: Number(vp.spanX), spanY: Number(vp.spanY) };
    }
    return null;
  }

  function isCellInsideBasin(grid, cols, rows, r, c) {
    if (!grid || !rows || !cols) return true;
    for (let dr = -1; dr <= 1; dr++) {
      for (let dc = -1; dc <= 1; dc++) {
        const rr = r + dr, cc = c + dc;
        if (rr >= 0 && rr < rows && cc >= 0 && cc < cols && grid[rr] && grid[rr][cc] !== -2 && grid[rr][cc] !== undefined) {
          return true;
        }
      }
    }
    return false;
  }

  function lineBBoxAndMid(geom) {
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    let midLon = 0, midLat = 0;
    const scanLine = pts => {
      if (!Array.isArray(pts) || !pts.length) return;
      for (let i = 0; i < pts.length; i++) {
        const x = pts[i][0], y = pts[i][1];
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    };
    if (geom.type === 'LineString') {
      const pts = geom.coordinates || [];
      scanLine(pts);
      const mid = pts[Math.floor(pts.length / 2)] || [0, 0];
      midLon = mid[0]; midLat = mid[1];
    } else if (geom.type === 'MultiLineString') {
      const lines = geom.coordinates || [];
      for (const ln of lines) scanLine(ln);
      const first = lines[0] || [];
      const mid = first[Math.floor(first.length / 2)] || [0, 0];
      midLon = mid[0]; midLat = mid[1];
    }
    return { bbox: [minX, minY, maxX, maxY], midLon, midLat };
  }

  function viaStyle(tipo, cat) {
    const t = Number(tipo);
    const c = norm(cat);
    if (t === 1 || c.includes('tipo 1') || c.includes('primar')) return { color: '#ef4444', width: 2.3, label: 'Tipo 1 (Primaria)' };
    if (t === 2 || c.includes('tipo 2') || c.includes('secund')) return { color: '#f59e0b', width: 1.8, label: 'Tipo 2 (Secundaria)' };
    if (t === 3 || c.includes('tipo 3') || c.includes('terciar')) return { color: '#38bdf8', width: 1.4, label: 'Tipo 3 (Terciaria)' };
    if (t === 4 || c.includes('tipo 4')) return { color: '#a78bfa', width: 1.15, label: 'Tipo 4 (Carreteable)' };
    if (t === 5 || c.includes('tipo 5')) return { color: '#34d399', width: 1.1, label: 'Tipo 5 (Rural / Ramal)' };
    return { color: '#cbd5e1', width: 0.95, label: cat || `Tipo ${tipo || '?'}` };
  }

  function classifyLevelTier(niveles) {
    const n = norm(niveles);
    if (n.includes('media')) return 'media';
    if (n.includes('secundaria')) return 'sec';
    return 'prim';
  }

  function levelColor(tier) {
    if (tier === 'media') return '#34d399';
    if (tier === 'sec')   return '#38bdf8';
    return '#facc15';
  }

  async function ensureViasLoaded() {
    if (viasLoaded || viasLoading) return;
    viasLoading = true;
    viasError = null;
    if (window.App && window.App.render) window.App.render();
    try {
      const res = await fetch(VIAS_URL);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const gj = await res.json();
      const feats = (gj && Array.isArray(gj.features)) ? gj.features : [];
      const out = new Array(feats.length);
      let k = 0;
      for (let i = 0; i < feats.length; i++) {
        const f = feats[i];
        if (!f || !f.geometry) continue;
        const p = f.properties || {};
        const meta = lineBBoxAndMid(f.geometry);
        out[k++] = {
          bbox: meta.bbox,
          midLon: meta.midLon,
          midLat: meta.midLat,
          geom: f.geometry,
          tipo: Number(p.TIPO_VIA) || 0,
          cat: clean(p.Categoria) || `Tipo ${p.TIPO_VIA || '?'}`,
          km: Number(p.long_km) || 0
        };
      }
      out.length = k;
      allVias = out;
      viasLoaded = true;
      viasCacheKey = '';
      console.info(`[v6.6 Vías] Cargados ${allVias.length} tramos viales de Antioquia.`);
    } catch (err) {
      viasError = err.message || 'Error cargando vías';
      console.warn('[v6.6 Vías]', err);
    } finally {
      viasLoading = false;
      updateSideCard();
      if (window.App && window.App.render) window.App.render();
    }
  }

  async function ensureEscuelasCsvLoaded() {
    if (csvLoaded || csvLoading) return;
    csvLoading = true;
    try {
      const res = await fetch(ESC_CSV_URL);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const txt = (await res.text()).replace(/^\uFEFF/, '');
      const rows = parseCSV(txt);
      if (rows.length > 1) {
        const hdr = rows[0].map(h => norm(h));
        const idxOf = pats => {
          for (const p of pats) {
            const i = hdr.findIndex(h => p.test(h));
            if (i >= 0) return i;
          }
          return -1;
        };
        const iSec  = idxOf([/secretaria/]);
        const iCMun = idxOf([/codigo municipio/]);
        const iMun  = idxOf([/nombre municipio/]);
        const iCEst = idxOf([/codigo establecimiento/]);
        const iEst  = idxOf([/nombre establecimiento/]);
        const iCSed = idxOf([/codigo sede/]);
        const iSed  = idxOf([/nombre sede/]);
        const iZon  = idxOf([/zona sede/]);
        const iDir  = idxOf([/direccion/]);
        const iTel  = idxOf([/telefono/]);
        const iSta  = idxOf([/estado sede/]);
        const iNiv  = idxOf([/niveles/]);
        const iMod  = idxOf([/modelos/]);
        const iGra  = idxOf([/grados/]);

        const list = [];
        const map = new Map();
        for (let r = 1; r < rows.length; r++) {
          const c = rows[r];
          const codSede = clean(c[iCSed]);
          const rec = {
            sec: clean(c[iSec]),
            codMun: clean(c[iCMun]),
            mun: clean(c[iMun]),
            munNorm: norm(c[iMun]),
            codEst: clean(c[iCEst]),
            est: clean(c[iEst]),
            codSede,
            nombre: clean(c[iSed]),
            zona: clean(c[iZon]).toUpperCase(),
            dir: clean(c[iDir]),
            tel: clean(c[iTel]),
            estado: clean(c[iSta]),
            niveles: clean(c[iNiv]),
            modelos: clean(c[iMod]),
            grados: clean(c[iGra]),
            levelTier: classifyLevelTier(c[iNiv])
          };
          list.push(rec);
          if (codSede) map.set(codSede, rec);
        }
        allEscCsv = list;
        csvBySede = map;
        csvLoaded = true;
        console.info(`[v6.6 Escuelas CSV] Cargadas ${allEscCsv.length} sedes oficiales de Antioquia.`);
      }
    } catch (err) {
      console.warn('[v6.6 Escuelas CSV]', err);
    } finally {
      csvLoading = false;
      updateSideCard();
    }
  }

  async function ensureEscuelasLoaded() {
    if (escLoaded || escLoading) return;
    escLoading = true;
    escError = null;
    if (window.App && window.App.render) window.App.render();
    try {
      const [geoRes] = await Promise.all([
        fetch(ESC_GEO_URL),
        ensureEscuelasCsvLoaded()
      ]);
      if (!geoRes.ok) throw new Error(`HTTP ${geoRes.status}`);
      const gj = await geoRes.json();
      const feats = (gj && Array.isArray(gj.features)) ? gj.features : [];
      const list = [];
      for (let i = 0; i < feats.length; i++) {
        const f = feats[i];
        if (!f || !f.geometry || f.geometry.type !== 'Point') continue;
        const p = f.properties || {};
        const coords = f.geometry.coordinates || [];
        const lon = Number(coords[0] ?? p.longitud);
        const lat = Number(coords[1] ?? p.latitud);
        if (!Number.isFinite(lon) || !Number.isFinite(lat)) continue;
        const codSede = clean(p['Código Sede'] || p.Codigo_Sede || '');
        const csvRec = codSede ? csvBySede.get(codSede) : null;
        const niveles = clean(p.Niveles) || (csvRec ? csvRec.niveles : '');
        const modelos = clean(p.Modelos) || (csvRec ? csvRec.modelos : '');
        const mun = clean(p['Nombre municipio']) || (csvRec ? csvRec.mun : '');
        list.push({
          lon,
          lat,
          codSede,
          nombre: clean(p['Nombre Sede']) || (csvRec ? csvRec.nombre : 'Sede Rural'),
          vereda: clean(p.nombre_sede_vereda),
          est: clean(p['Nombre Establecimiento Educativo']) || (csvRec ? csvRec.est : ''),
          mun,
          munNorm: norm(mun),
          codMun: clean(p['Código Municipio']) || (csvRec ? csvRec.codMun : ''),
          sec: clean(p['Secretaría']) || (csvRec ? csvRec.sec : 'ANTIOQUIA'),
          zona: clean(p['Zona Sede']) || 'RURAL',
          dir: clean(p['Dirección']) || (csvRec ? csvRec.dir : ''),
          tel: clean(p['Teléfono']) || (csvRec ? csvRec.tel : ''),
          estado: clean(p['Estado Sede']) || (csvRec ? csvRec.estado : ''),
          niveles,
          modelos,
          grados: clean(p.Grados) || (csvRec ? csvRec.grados : ''),
          cert: clean(p.certidumbre_coord),
          levelTier: classifyLevelTier(niveles),
          isEscuelaNueva: norm(modelos).includes('escuela nueva')
        });
      }
      allEscGeo = list;
      escLoaded = true;
      escCacheKey = '';
      console.info(`[v6.6 Escuelas GIS] Cargadas ${allEscGeo.length} sedes rurales georreferenciadas.`);
    } catch (err) {
      escError = err.message || 'Error cargando escuelas rurales';
      console.warn('[v6.6 Escuelas GIS]', err);
    } finally {
      escLoading = false;
      updateSideCard();
      if (window.App && window.App.render) window.App.render();
    }
  }

  function filterViasForBasin(ab, grid, cols, rows) {
    const vp = getViewport(ab);
    const key = ab ? `${ab.codigo || ab.nombre}|${cols}x${rows}|${allVias.length}` : 'none';
    if (key === viasCacheKey) return viasBasin;
    viasCacheKey = key;

    const basinName = ab ? (ab.nombre || ab.codigo || 'Cuenca activa') : 'Sin cuenca real';
    if (!vp || !allVias.length) {
      viasBasin = { basinName, inside: [], nearby: [], totalKm: 0, byCat: {} };
      updateSideCard();
      return viasBasin;
    }

    const inside = [], nearby = [];
    const byCat = {};
    let totalKm = 0;

    for (let i = 0; i < allVias.length; i++) {
      const v = allVias[i];
      const bb = v.bbox;
      if (bb[2] < vp.minX || bb[0] > vp.maxX || bb[3] < vp.minY || bb[1] > vp.maxY) continue;
      const c = Math.max(0, Math.min((cols || 200) - 1, Math.floor(((v.midLon - vp.minX) / vp.spanX) * (cols || 200))));
      const r = Math.max(0, Math.min((rows || 100) - 1, Math.floor(((vp.maxY - v.midLat) / vp.spanY) * (rows || 100))));
      const inB = (v.midLon >= vp.minX && v.midLon <= vp.maxX && v.midLat >= vp.minY && v.midLat <= vp.maxY)
        && isCellInsideBasin(grid, cols, rows, r, c);
      if (inB) {
        inside.push(v);
        totalKm += v.km;
        const lbl = viaStyle(v.tipo, v.cat).label;
        byCat[lbl] = (byCat[lbl] || 0) + v.km;
      } else {
        nearby.push(v);
      }
    }
    viasBasin = { basinName, inside, nearby, totalKm, byCat };
    updateSideCard();
    return viasBasin;
  }

  function filterEscuelasForBasin(ab, grid, cols, rows) {
    const vp = getViewport(ab);
    const key = ab ? `${ab.codigo || ab.nombre}|${cols}x${rows}|${allEscGeo.length}` : 'none';
    if (key === escCacheKey) return escBasin;
    escCacheKey = key;

    const basinName = ab ? (ab.nombre || ab.codigo || 'Cuenca activa') : 'Sin cuenca real';
    if (!vp || !allEscGeo.length) {
      escBasin = { basinName, inside: [], nearby: [], muns: new Set(), byLevel: { media: 0, sec: 0, prim: 0 }, escuelaNueva: 0 };
      updateSideCard();
      return escBasin;
    }

    const inside = [], nearby = [];
    const muns = new Set();
    const byLevel = { media: 0, sec: 0, prim: 0 };
    let escuelaNueva = 0;

    for (let i = 0; i < allEscGeo.length; i++) {
      const e = allEscGeo[i];
      if (e.lon < vp.minX || e.lon > vp.maxX || e.lat < vp.minY || e.lat > vp.maxY) continue;
      const c = Math.max(0, Math.min((cols || 200) - 1, Math.floor(((e.lon - vp.minX) / vp.spanX) * (cols || 200))));
      const r = Math.max(0, Math.min((rows || 100) - 1, Math.floor(((vp.maxY - e.lat) / vp.spanY) * (rows || 100))));
      if (isCellInsideBasin(grid, cols, rows, r, c)) {
        inside.push(e);
        if (e.munNorm) muns.add(e.munNorm);
        byLevel[e.levelTier] = (byLevel[e.levelTier] || 0) + 1;
        if (e.isEscuelaNueva) escuelaNueva++;
      } else {
        nearby.push(e);
      }
    }
    escBasin = { basinName, inside, nearby, muns, byLevel, escuelaNueva };
    updateSideCard();
    return escBasin;
  }

  function drawPolyline(ctx, pts, vp, ox, oy, mapW, mapH) {
    if (!pts || pts.length < 2) return;
    ctx.beginPath();
    for (let i = 0; i < pts.length; i++) {
      const x = ox + ((pts[i][0] - vp.minX) / vp.spanX) * mapW;
      const y = oy + ((vp.maxY - pts[i][1]) / vp.spanY) * mapH;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();
  }

  function renderViasTab(ctx, ab, ox, oy, mapW, mapH, grid, cols, rows) {
    if (!ab) {
      ctx.save();
      ctx.fillStyle = 'rgba(2, 6, 23, 0.78)';
      ctx.fillRect(ox + 18, oy + 26, 360, 44);
      ctx.strokeStyle = '#38bdf8';
      ctx.strokeRect(ox + 18, oy + 26, 360, 44);
      ctx.fillStyle = '#e0f2fe';
      ctx.font = 'bold 11px system-ui';
      ctx.fillText('🛣️ Carga una cuenca real IDEAM para visualizar la Red Vial de Antioquia.', ox + 28, oy + 52);
      ctx.restore();
      return;
    }
    if (!viasLoaded) {
      ensureViasLoaded();
      ctx.save();
      ctx.fillStyle = 'rgba(2, 6, 23, 0.84)';
      ctx.fillRect(ox + 18, oy + 26, 320, 42);
      ctx.strokeStyle = '#f59e0b';
      ctx.strokeRect(ox + 18, oy + 26, 320, 42);
      ctx.fillStyle = '#fde68a';
      ctx.font = 'bold 11px system-ui';
      ctx.fillText(viasError ? `Error cargando vías: ${viasError}` : '⏳ Cargando Red Vial de Antioquia (12.887 tramos)...', ox + 28, oy + 51);
      ctx.restore();
      return;
    }

    const vp = getViewport(ab);
    if (!vp) return;
    const vb = filterViasForBasin(ab, grid, cols, rows);

    ctx.save();
    ctx.beginPath();
    ctx.rect(ox, oy, mapW, mapH);
    ctx.clip();

    ctx.fillStyle = 'rgba(2, 6, 23, 0.36)';
    ctx.fillRect(ox, oy, mapW, mapH);

    ctx.globalAlpha = 0.25;
    ctx.lineCap = 'round';
    for (let i = 0; i < vb.nearby.length; i++) {
      const v = vb.nearby[i];
      const st = viaStyle(v.tipo, v.cat);
      ctx.strokeStyle = st.color;
      ctx.lineWidth = Math.max(0.7, st.width * 0.65);
      if (v.geom.type === 'LineString') drawPolyline(ctx, v.geom.coordinates, vp, ox, oy, mapW, mapH);
      else if (v.geom.type === 'MultiLineString') {
        for (const ln of v.geom.coordinates) drawPolyline(ctx, ln, vp, ox, oy, mapW, mapH);
      }
    }

    ctx.globalAlpha = 0.94;
    for (let i = 0; i < vb.inside.length; i++) {
      const v = vb.inside[i];
      const st = viaStyle(v.tipo, v.cat);
      ctx.strokeStyle = st.color;
      ctx.lineWidth = st.width;
      if (v.geom.type === 'LineString') drawPolyline(ctx, v.geom.coordinates, vp, ox, oy, mapW, mapH);
      else if (v.geom.type === 'MultiLineString') {
        for (const ln of v.geom.coordinates) drawPolyline(ctx, ln, vp, ox, oy, mapW, mapH);
      }
    }

    ctx.globalAlpha = 1;
    const bx = ox + 10, by = oy + mapH - 58, bw = 246, bh = 48;
    ctx.fillStyle = 'rgba(2, 6, 23, 0.84)';
    ctx.fillRect(bx, by, bw, bh);
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.5)';
    ctx.lineWidth = 1;
    ctx.strokeRect(bx, by, bw, bh);
    ctx.fillStyle = '#7dd3fc';
    ctx.font = 'bold 10px system-ui';
    ctx.fillText(`🛣️ Red Vial en cuenca: ${vb.inside.length} tramos`, bx + 8, by + 16);
    ctx.fillStyle = '#e2e8f0';
    ctx.font = '10px system-ui';
    ctx.fillText(`Longitud estimada: ${vb.totalKm.toLocaleString('es-CO', { maximumFractionDigits: 1 })} km`, bx + 8, by + 31);
    ctx.fillStyle = '#94a3b8';
    ctx.font = '9px system-ui';
    ctx.fillText('Rojo T1 · Ámbar T2 · Cian T3 · Morado T4 · Verde T5', bx + 8, by + 43);
    ctx.restore();
  }

  function renderEscuelasTab(ctx, ab, ox, oy, mapW, mapH, grid, cols, rows) {
    if (!ab) {
      ctx.save();
      ctx.fillStyle = 'rgba(2, 6, 23, 0.78)';
      ctx.fillRect(ox + 18, oy + 26, 390, 44);
      ctx.strokeStyle = '#34d399';
      ctx.strokeRect(ox + 18, oy + 26, 390, 44);
      ctx.fillStyle = '#d1fae5';
      ctx.font = 'bold 11px system-ui';
      ctx.fillText('🏫 Carga una cuenca real IDEAM para visualizar las Escuelas Rurales.', ox + 28, oy + 52);
      ctx.restore();
      return;
    }
    if (!escLoaded) {
      ensureEscuelasLoaded();
      ctx.save();
      ctx.fillStyle = 'rgba(2, 6, 23, 0.84)';
      ctx.fillRect(ox + 18, oy + 26, 340, 42);
      ctx.strokeStyle = '#34d399';
      ctx.strokeRect(ox + 18, oy + 26, 340, 42);
      ctx.fillStyle = '#6ee7b7';
      ctx.font = 'bold 11px system-ui';
      ctx.fillText(escError ? `Error cargando escuelas: ${escError}` : '⏳ Cargando Sedes Educativas Rurales (3.982 puntos)...', ox + 28, oy + 51);
      ctx.restore();
      return;
    }

    const vp = getViewport(ab);
    if (!vp) return;
    const eb = filterEscuelasForBasin(ab, grid, cols, rows);

    ctx.save();
    ctx.beginPath();
    ctx.rect(ox, oy, mapW, mapH);
    ctx.clip();

    ctx.fillStyle = 'rgba(2, 6, 23, 0.28)';
    ctx.fillRect(ox, oy, mapW, mapH);

    ctx.globalAlpha = 0.28;
    for (let i = 0; i < eb.nearby.length; i++) {
      const e = eb.nearby[i];
      const x = ox + ((e.lon - vp.minX) / vp.spanX) * mapW;
      const y = oy + ((vp.maxY - e.lat) / vp.spanY) * mapH;
      ctx.fillStyle = levelColor(e.levelTier);
      ctx.beginPath();
      ctx.arc(x, y, 2.3, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.globalAlpha = 0.96;
    for (let i = 0; i < eb.inside.length; i++) {
      const e = eb.inside[i];
      const x = ox + ((e.lon - vp.minX) / vp.spanX) * mapW;
      const y = oy + ((vp.maxY - e.lat) / vp.spanY) * mapH;
      const isSel = selectedSchool && selectedSchool.codSede === e.codSede && selectedSchool.nombre === e.nombre;
      const rad = isSel ? 6.2 : 3.7;
      ctx.beginPath();
      ctx.arc(x, y, rad, 0, Math.PI * 2);
      ctx.fillStyle = levelColor(e.levelTier);
      ctx.fill();
      ctx.strokeStyle = isSel ? '#ffffff' : '#0b1426';
      ctx.lineWidth = isSel ? 2.0 : 1.0;
      ctx.stroke();
    }

    if (selectedSchool && selectedSchool.lon >= vp.minX && selectedSchool.lon <= vp.maxX &&
        selectedSchool.lat >= vp.minY && selectedSchool.lat <= vp.maxY) {
      const sx = ox + ((selectedSchool.lon - vp.minX) / vp.spanX) * mapW;
      const sy = oy + ((vp.maxY - selectedSchool.lat) / vp.spanY) * mapH;
      const title = selectedSchool.nombre.slice(0, 42);
      const sub1 = `${selectedSchool.mun} · ${selectedSchool.vereda || selectedSchool.dir || 'Zona Rural'}`.slice(0, 48);
      const sub2 = `Niveles: ${selectedSchool.niveles || 'N/D'}`.slice(0, 50);
      const cw = 264, ch = 50;
      const cx = Math.max(ox + 6, Math.min(ox + mapW - cw - 6, sx + 10));
      const cy = Math.max(oy + 6, Math.min(oy + mapH - ch - 6, sy - ch - 8));
      ctx.fillStyle = 'rgba(2, 6, 23, 0.92)';
      ctx.fillRect(cx, cy, cw, ch);
      ctx.strokeStyle = '#34d399';
      ctx.lineWidth = 1.4;
      ctx.strokeRect(cx, cy, cw, ch);
      ctx.fillStyle = '#6ee7b7';
      ctx.font = 'bold 10px system-ui';
      ctx.fillText(`🏫 ${title}`, cx + 7, cy + 15);
      ctx.fillStyle = '#e2e8f0';
      ctx.font = '9.5px system-ui';
      ctx.fillText(sub1, cx + 7, cy + 29);
      ctx.fillStyle = '#94a3b8';
      ctx.font = '9px system-ui';
      ctx.fillText(sub2, cx + 7, cy + 42);
    }

    const bx = ox + 10, by = oy + mapH - 58, bw = 274, bh = 48;
    ctx.fillStyle = 'rgba(2, 6, 23, 0.84)';
    ctx.fillRect(bx, by, bw, bh);
    ctx.strokeStyle = 'rgba(52, 211, 153, 0.55)';
    ctx.lineWidth = 1;
    ctx.strokeRect(bx, by, bw, bh);
    ctx.fillStyle = '#6ee7b7';
    ctx.font = 'bold 10px system-ui';
    ctx.fillText(`🏫 Escuelas rurales en cuenca: ${eb.inside.length} (${eb.muns.size} mun.)`, bx + 8, by + 16);
    ctx.fillStyle = '#e2e8f0';
    ctx.font = '9.5px system-ui';
    ctx.fillText(`Media: ${eb.byLevel.media} · Sec.: ${eb.byLevel.sec} · Prim.: ${eb.byLevel.prim} · Esc.Nueva: ${eb.escuelaNueva}`, bx + 8, by + 30);
    ctx.fillStyle = '#94a3b8';
    ctx.font = '9px system-ui';
    ctx.fillText('Clic en un punto para inspeccionar sede · Verde=Media · Cian=Sec · Amar=Prim', bx + 8, by + 43);
    ctx.restore();
  }

  function handleCanvasClick(mouseX, mouseY, ab, ox, oy, mapW, mapH) {
    if (!escLoaded || !ab || !escBasin.inside.length) return false;
    const vp = getViewport(ab);
    if (!vp) return false;
    let best = null, bestDist = 11;
    for (let i = 0; i < escBasin.inside.length; i++) {
      const e = escBasin.inside[i];
      const x = ox + ((e.lon - vp.minX) / vp.spanX) * mapW;
      const y = oy + ((vp.maxY - e.lat) / vp.spanY) * mapH;
      const d = Math.hypot(mouseX - x, mouseY - y);
      if (d < bestDist) { bestDist = d; best = e; }
    }
    if (best) {
      selectedSchool = best;
      if (window.App && window.App.render) window.App.render();
      return true;
    }
    return false;
  }

  function getLegendHTML(mode) {
    if (mode === 'vias') {
      return `
        <strong style="color:#7dd3fc;">Red Vial Antioquia (WGS84):</strong>
        <span class="legend-item"><span class="swatch" style="background:#ef4444;"></span>Tipo 1 (Primaria)</span>
        <span class="legend-item"><span class="swatch" style="background:#f59e0b;"></span>Tipo 2 (Secundaria)</span>
        <span class="legend-item"><span class="swatch" style="background:#38bdf8;"></span>Tipo 3 (Terciaria)</span>
        <span class="legend-item"><span class="swatch" style="background:#a78bfa;"></span>Tipo 4 (Carreteable)</span>
        <span class="legend-item"><span class="swatch" style="background:#34d399;"></span>Tipo 5 (Rural)</span>
        <button type="button" class="btn sm" onclick="window.STIViasEscuelas && window.STIViasEscuelas.openModal('vias')" style="margin-left:8px;padding:1px 7px;font-size:10px;border-color:#38bdf8;color:#7dd3fc;">📊 Ver resumen vial</button>
      `;
    }
    if (mode === 'escuelas') {
      return `
        <strong style="color:#6ee7b7;">Escuelas Rurales Antioquia:</strong>
        <span class="legend-item"><span class="swatch" style="background:#34d399;border-radius:50%;"></span>Con Media (10°–11°)</span>
        <span class="legend-item"><span class="swatch" style="background:#38bdf8;border-radius:50%;"></span>Básica Secundaria</span>
        <span class="legend-item"><span class="swatch" style="background:#facc15;border-radius:50%;"></span>Preescolar / Primaria</span>
        <button type="button" class="btn sm" onclick="window.STIViasEscuelas && window.STIViasEscuelas.openModal('basin')" style="margin-left:8px;padding:1px 7px;font-size:10px;border-color:#34d399;color:#6ee7b7;">📋 Directorio educativo (${escBasin.inside.length})</button>
      `;
    }
    return '';
  }

  function exportEscuelasPdf(rows, title) {
    const trs = rows.slice(0, 350).map(r => `<tr>
      <td><strong>${r.nombre}</strong><br/><span style="color:#64748b;font-size:10px;">${r.est || ''}</span></td>
      <td>${r.mun || '—'}</td>
      <td>${r.zona || 'RURAL'}</td>
      <td>${r.vereda || r.dir || '—'}</td>
      <td style="font-size:10px;">${r.niveles || '—'}</td>
      <td style="font-size:10px;">${r.modelos || '—'}</td>
    </tr>`).join('');
    const html = `<!DOCTYPE html><html lang="es"><head><meta charset="UTF-8"/><title>${title}</title>
      <style>
        body{font-family:'Segoe UI',system-ui,sans-serif;margin:16px;color:#0f172a;background:#f1f5f9;}
        .sheet{max-width:1080px;margin:0 auto;background:#fff;padding:20px 24px;border-radius:10px;}
        h1{margin:0 0 4px;font-size:17px;color:#065f46;}
        .sub{font-size:11.5px;color:#475569;margin-bottom:12px;}
        table{width:100%;border-collapse:collapse;font-size:11px;}
        th,td{padding:5px 6px;border-bottom:1px solid #cbd5e1;vertical-align:top;}
        th{background:#e2e8f0;text-align:left;font-size:10px;text-transform:uppercase;}
        .bar{display:flex;justify-content:flex-end;margin-bottom:10px;}
        button{border:none;border-radius:6px;padding:7px 14px;background:#059669;color:#fff;font-weight:600;cursor:pointer;}
        @media print{@page{size:letter landscape;margin:10mm;}body{background:#fff;margin:0;}.bar{display:none;}.sheet{padding:0;}}
      </style></head><body>
      <div class="bar"><button onclick="window.print()">🖨️ Imprimir / Guardar PDF</button></div>
      <div class="sheet">
        <h1>${title}</h1>
        <div class="sub">Observatorio de Inteligencia HidroTerritorial v6.6 · Registros mostrados: ${Math.min(350, rows.length)} de ${rows.length} · Generado: ${new Date().toLocaleString('es-CO')}</div>
        <table>
          <thead><tr><th>Sede / Establecimiento</th><th>Municipio</th><th>Zona</th><th>Vereda / Dirección</th><th>Niveles</th><th>Modelos</th></tr></thead>
          <tbody>${trs}</tbody>
        </table>
      </div></body></html>`;
    const win = window.open('', '_blank');
    if (win) { win.document.write(html); win.document.close(); }
  }

  function setGrid(ab, grid, cols, rows) {
    if (grid) { lastGrid = grid; lastCols = cols || 0; lastRows = rows || 0; }
    if (ab && lastGrid) {
      const id = ab.codigo || ab.nombre || '';
      const vKey = `${id}|${lastCols}x${lastRows}|${allVias.length}`;
      const eKey = `${id}|${lastCols}x${lastRows}|${allEscGeo.length}`;
      if (viasLoaded && vKey !== viasCacheKey) filterViasForBasin(ab, lastGrid, lastCols, lastRows);
      if (escLoaded && eKey !== escCacheKey) filterEscuelasForBasin(ab, lastGrid, lastCols, lastRows);
    }
  }

  function openModal(tab) {
    if (tab) modalTab = tab;
    if (!escLoaded && !escLoading) ensureEscuelasLoaded();
    if (!viasLoaded && !viasLoading) ensureViasLoaded();
    const abNow = ((window.STISupabase && window.STISupabase.getActiveBasin) ? window.STISupabase.getActiveBasin() : null) || window._stiCustomGeoContext || null;
    if (abNow) {
      if (viasLoaded) filterViasForBasin(abNow, lastGrid, lastCols, lastRows);
      if (escLoaded) filterEscuelasForBasin(abNow, lastGrid, lastCols, lastRows);
    }
    if (modalPollTimer) { clearTimeout(modalPollTimer); modalPollTimer = null; }
    if (escLoading || viasLoading) {
      modalPollTimer = setTimeout(() => {
        if (modalEl && modalEl.style.display === 'flex') openModal();
      }, 650);
    }

    if (!modalEl) {
      modalEl = document.createElement('div');
      modalEl.id = 'stiViasEscuelasModal';
      modalEl.style.cssText = 'position:fixed;inset:0;z-index:99999;display:none;background:rgba(2,6,23,0.86);align-items:center;justify-content:center;padding:14px;';
      modalEl.addEventListener('click', e => { if (e.target === modalEl) modalEl.style.display = 'none'; });
      document.body.appendChild(modalEl);
    }

    const q = norm(modalQuery);
    let bodyHtml = '';
    let exportRows = [];

    if (modalTab === 'vias') {
      const cats = Object.entries(viasBasin.byCat || {}).sort((a, b) => b[1] - a[1]);
      const maxKm = Math.max(1, ...cats.map(x => x[1]));
      const catBars = cats.length ? cats.map(([lbl, km]) => `
        <div style="display:grid;grid-template-columns:180px 1fr 90px;gap:8px;align-items:center;margin-bottom:6px;font-size:11.5px;">
          <div style="text-align:right;color:#cbd5e1;">${lbl}</div>
          <div style="background:#0f172a;height:12px;border-radius:4px;overflow:hidden;border:1px solid rgba(56,189,248,0.25);">
            <div style="height:100%;width:${((km / maxKm) * 100).toFixed(1)}%;background:#38bdf8;"></div>
          </div>
          <div style="color:#7dd3fc;font-weight:700;">${km.toLocaleString('es-CO', { maximumFractionDigits: 1 })} km</div>
        </div>`).join('') : '<div style="color:#94a3b8;font-size:12px;">Cargando o sin tramos viales intersectados en la cuenca activa.</div>';

      bodyHtml = `
        <div style="display:grid;grid-template-columns:repeat(3,1fr);gap:8px;margin-top:10px;">
          <div style="background:#0f172a;border:1px solid rgba(56,189,248,0.3);border-radius:7px;padding:9px 11px;">
            <div style="font-size:10px;color:#94a3b8;text-transform:uppercase;">Tramos en Cuenca</div>
            <div style="font-size:17px;font-weight:700;color:#7dd3fc;">${viasBasin.inside.length.toLocaleString('es-CO')}</div>
          </div>
          <div style="background:#0f172a;border:1px solid rgba(56,189,248,0.3);border-radius:7px;padding:9px 11px;">
            <div style="font-size:10px;color:#94a3b8;text-transform:uppercase;">Longitud Vial en Cuenca</div>
            <div style="font-size:17px;font-weight:700;color:#34d399;">${viasBasin.totalKm.toLocaleString('es-CO', { maximumFractionDigits: 1 })} km</div>
          </div>
          <div style="background:#0f172a;border:1px solid rgba(56,189,248,0.3);border-radius:7px;padding:9px 11px;">
            <div style="font-size:10px;color:#94a3b8;text-transform:uppercase;">Red Antioquia Cargada</div>
            <div style="font-size:17px;font-weight:700;color:#e2e8f0;">${allVias.length.toLocaleString('es-CO')} tramos</div>
          </div>
        </div>
        <div style="background:#070e1d;border:1px solid rgba(56,189,248,0.25);border-radius:8px;padding:12px;margin-top:10px;">
          <div style="font-size:10.5px;color:#94a3b8;text-transform:uppercase;margin-bottom:8px;">Distribución por categoría vial en ${viasBasin.basinName || (abNow && (abNow.nombre || abNow.codigo)) || 'la cuenca activa'}</div>
          ${catBars}
        </div>`;
    } else {
      let src = [];
      if (modalTab === 'basin') src = escBasin.inside;
      else if (modalTab === 'muns') src = allEscCsv.filter(r => escBasin.muns.has(r.munNorm));
      else src = allEscCsv;

      if (modalZone !== 'ALL') src = src.filter(r => (r.zona || '').toUpperCase().includes(modalZone));
      if (q) src = src.filter(r => norm(`${r.nombre} ${r.est} ${r.mun} ${r.vereda || ''} ${r.niveles} ${r.modelos}`).includes(q));
      exportRows = src;

      const trs = src.slice(0, 120).map(r => `<tr>
        <td><strong>${r.nombre}</strong><div style="font-size:10px;color:#94a3b8;">${r.est || ''}</div></td>
        <td>${r.mun || '—'}</td>
        <td><span style="padding:1px 6px;border-radius:999px;font-size:10px;background:${(r.zona || '').includes('URB') ? 'rgba(56,189,248,0.2)' : 'rgba(16,185,129,0.2)'};color:${(r.zona || '').includes('URB') ? '#7dd3fc' : '#6ee7b7'};">${r.zona || 'RURAL'}</span></td>
        <td style="font-size:10.5px;">${r.vereda || r.dir || '—'}</td>
        <td style="font-size:10px;color:#cbd5e1;">${r.niveles || '—'}</td>
        <td style="font-size:10px;color:#94a3b8;">${r.modelos || '—'}</td>
      </tr>`).join('') || `<tr><td colspan="6" style="text-align:center;padding:14px;color:#94a3b8;">Sin registros para este filtro (o cargando catálogo...).</td></tr>`;

      bodyHtml = `
        <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;margin-top:10px;">
          <div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center;">
            <span style="font-size:11px;color:#94a3b8;">Zona:</span>
            <button type="button" class="btn sm esc-z" data-z="ALL" style="${modalZone === 'ALL' ? 'border-color:#38bdf8;color:#7dd3fc;' : ''}">Todas</button>
            <button type="button" class="btn sm esc-z" data-z="RURAL" style="${modalZone === 'RURAL' ? 'border-color:#34d399;color:#6ee7b7;' : ''}">Rural</button>
            <button type="button" class="btn sm esc-z" data-z="URB" style="${modalZone === 'URB' ? 'border-color:#38bdf8;color:#7dd3fc;' : ''}">Urbana</button>
            <span style="font-size:11px;color:#cbd5e1;margin-left:6px;">Mostrando ${Math.min(120, src.length)} de <strong>${src.length.toLocaleString('es-CO')}</strong></span>
          </div>
          <div style="display:flex;gap:6px;align-items:center;">
            <input type="text" id="escSearchInp" value="${modalQuery.replace(/"/g, '&quot;')}" placeholder="Buscar sede, vereda, municipio..." style="background:#0f172a;color:#e2e8f0;border:1px solid rgba(56,189,248,0.4);border-radius:6px;padding:4px 8px;font-size:11.5px;width:230px;" />
            <button type="button" id="btnEscPdf" class="btn sm" style="border-color:#34d399;color:#6ee7b7;">🖨️ Ficha PDF</button>
          </div>
        </div>
        <div style="overflow-x:auto;margin-top:8px;">
          <table style="width:100%;border-collapse:collapse;font-size:11px;">
            <thead>
              <tr style="background:#0f172a;color:#6ee7b7;font-size:10px;text-transform:uppercase;">
                <th style="padding:6px;text-align:left;">Sede / Establecimiento</th>
                <th style="padding:6px;text-align:left;">Municipio</th>
                <th style="padding:6px;text-align:left;">Zona</th>
                <th style="padding:6px;text-align:left;">Vereda / Dirección</th>
                <th style="padding:6px;text-align:left;">Niveles</th>
                <th style="padding:6px;text-align:left;">Modelos</th>
              </tr>
            </thead>
            <tbody>${trs}</tbody>
          </table>
        </div>`;
    }

    const munCsvCount = allEscCsv.filter(r => escBasin.muns.has(r.munNorm)).length;
    modalEl.innerHTML = `
      <div style="width:min(1140px,96vw);max-height:90vh;overflow-y:auto;background:#0b1426;border:1px solid #34d399;border-radius:10px;padding:16px 18px;color:#e2e8f0;box-shadow:0 18px 46px rgba(0,0,0,0.78);">
        <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;border-bottom:1px solid rgba(52,211,153,0.3);padding-bottom:8px;">
          <div>
            <strong style="font-size:14.5px;color:#6ee7b7;">🏫 Infraestructura Educativa y 🛣️ Red Vial de Antioquia (v7.1)</strong>
            <div style="font-size:11px;color:#94a3b8;">Cuenca activa: <strong style="color:#e2e8f0;">${(abNow && (abNow.nombre || abNow.codigo)) || viasBasin.basinName || escBasin.basinName || 'Sin cuenca real'}</strong> · Sedes rurales GIS: ${allEscGeo.length.toLocaleString('es-CO')} · Catálogo CSV Antioquia: ${allEscCsv.length.toLocaleString('es-CO')}</div>
          </div>
          <button type="button" id="btnVeClose" class="btn sm">Cerrar ✕</button>
        </div>
        <div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:10px;">
          <button type="button" class="btn sm ve-tab" data-t="basin" style="${modalTab === 'basin' ? 'border-color:#34d399;color:#6ee7b7;background:rgba(16,185,129,0.16);' : ''}">🏫 Rurales en Cuenca (${escBasin.inside.length})</button>
          <button type="button" class="btn sm ve-tab" data-t="muns" style="${modalTab === 'muns' ? 'border-color:#34d399;color:#6ee7b7;background:rgba(16,185,129,0.16);' : ''}">🏛️ Municipios de la Cuenca — Rural+Urb (${munCsvCount})</button>
          <button type="button" class="btn sm ve-tab" data-t="all" style="${modalTab === 'all' ? 'border-color:#38bdf8;color:#7dd3fc;background:rgba(56,189,248,0.16);' : ''}">📋 Todo Antioquia CSV (${allEscCsv.length.toLocaleString('es-CO')})</button>
          <button type="button" class="btn sm ve-tab" data-t="vias" style="${modalTab === 'vias' ? 'border-color:#f59e0b;color:#fde68a;background:rgba(245,158,11,0.16);' : ''}">🛣️ Red Vial Cuenca (${viasBasin.inside.length})</button>
        </div>
        ${bodyHtml}
      </div>`;

    modalEl.style.display = 'flex';
    document.getElementById('btnVeClose')?.addEventListener('click', () => { modalEl.style.display = 'none'; });
    modalEl.querySelectorAll('.ve-tab').forEach(b => b.addEventListener('click', () => openModal(b.dataset.t)));
    modalEl.querySelectorAll('.esc-z').forEach(b => b.addEventListener('click', () => { modalZone = b.dataset.z; openModal(); }));
    document.getElementById('btnEscPdf')?.addEventListener('click', () => {
      const ttl = modalTab === 'basin' ? `Sedes Educativas Rurales — ${escBasin.basinName}` : `Establecimientos Educativos de Antioquia`;
      exportEscuelasPdf(exportRows, ttl);
    });
    const inp = document.getElementById('escSearchInp');
    inp?.addEventListener('input', () => {
      modalQuery = inp.value;
      openModal();
      const again = document.getElementById('escSearchInp');
      if (again) { again.focus(); again.setSelectionRange(again.value.length, again.value.length); }
    });
  }

  function updateSideCard() {
    let card = document.getElementById('stiViasEscuelasCard');
    if (!card) {
      const anchor = document.getElementById('stiEmbalsesCard');
      if (!anchor || !anchor.parentElement) return;
      card = document.createElement('div');
      card.id = 'stiViasEscuelasCard';
      card.style.cssText = 'margin-top:8px;padding:8px 10px;background:rgba(16,185,129,0.08);border:1px solid rgba(52,211,153,0.4);border-radius:7px;font-size:11px;color:#e2e8f0;';
      anchor.parentElement.insertBefore(card, anchor.nextSibling);
    }
    card.innerHTML = `
      <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;">
        <strong style="color:#6ee7b7;font-size:11.2px;">🏫 Escuelas y 🛣️ Vías (v7.1)</strong>
        <button type="button" id="btnOpenVeModal" class="btn sm" style="padding:2px 7px;font-size:10px;border-color:#34d399;color:#6ee7b7;">Directorio</button>
      </div>
      <div style="margin-top:4px;font-size:10.3px;color:#cbd5e1;">
        ${escLoaded ? `<div>🏫 Rurales en cuenca: <strong style="color:#6ee7b7;">${escBasin.inside.length}</strong> (${escBasin.escuelaNueva} Esc. Nueva) · CSV Ant.: ${allEscCsv.length.toLocaleString('es-CO')}</div>`
                    : `<div style="color:#94a3b8;">🏫 Escuelas: activa la pestaña <em>Escuelas Rurales</em> del mapa para cargar.</div>`}
        ${viasLoaded ? `<div>🛣️ Red vial en cuenca: <strong style="color:#7dd3fc;">${viasBasin.inside.length} tramos</strong> (${viasBasin.totalKm.toLocaleString('es-CO', { maximumFractionDigits: 1 })} km)</div>`
                     : `<div style="color:#94a3b8;">🛣️ Vías: activa la pestaña <em>Red Vial</em> del mapa para cargar.</div>`}
      </div>`;
    document.getElementById('btnOpenVeModal')?.addEventListener('click', () => openModal('basin'));
  }

  function init() {
    setInterval(updateSideCard, 2200);
    window.STIViasEscuelas = {
      ensureViasLoaded,
      ensureEscuelasLoaded,
      renderViasTab,
      renderEscuelasTab,
      handleCanvasClick,
      getLegendHTML,
      setGrid,
      openModal,
      getStats: () => ({ vias: viasBasin, escuelas: escBasin })
    };
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => setTimeout(init, 700));
  } else {
    setTimeout(init, 700);
  }
})();