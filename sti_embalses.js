/* ============================================================================
   OBSERVATORIO DE INTELIGENCIA HIDROTERRITORIAL v6.4.1
   Módulo: sti_embalses.js
   Capa Nacional de Embalses de Colombia (IDEAM/IGAC/UPIT) + Tabla Técnica CSV
   ============================================================================ */
(() => {
  const LOCAL_GEO_URL = 'Embalses_Colombia_optimizado.geojson';
  const SUPA_GEO_URL  = 'https://ldunpssoxvifemoyeuac.supabase.co/storage/v1/object/public/geojson/Embalses_optimizado.geojson';
  const IDEAM_FS_URL  = 'https://dhime.ideam.gov.co/server/rest/services/OSPA/Embalses/FeatureServer/0/query?where=1%3D1&outFields=*&outSR=4326&f=geojson';
  const UPIT_FS_URL   = 'https://gis.upit.gov.co/wa_server/rest/services/E_Hidrocarburos/Energia_Electrica/FeatureServer/18/query?where=1%3D1&outFields=*&outSR=4326&f=geojson';
  const CSV_URL       = 'https://ldunpssoxvifemoyeuac.supabase.co/storage/v1/object/public/sihcli_maestros/Area_Volumen_Embalses_Antioquia.csv';

  let loaded = false;
  let loadError = null;
  let geoSourceLabel = 'Cargando...';
  let showLayer = true;
  let coupleEngine = true;
  let reservoirs = [];
  let geoFeatures = [];
  let lastBasinMatch = { basinName: '', inside: [], nearby: [], volUtilMm3: 0, volMaxMm3: 0, areaHa: 0, qMedM3s: 0 };
  let modalEl = null;
  let modalFilter = 'all';
  let modalQuery = '';

  function normName(str) {
    return String(str || '')
      .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
      .toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  }

  function parseNum(v) {
    if (v == null) return 0;
    const s = String(v).trim().replace(/\s+/g, '');
    if (!s || /^nan$/i.test(s)) return 0;
    const cleaned = (s.includes(',') && !s.includes('.')) ? s.replace(',', '.') : s.replace(/,/g, '');
    const n = Number(cleaned);
    return Number.isFinite(n) ? n : 0;
  }

  function cleanText(v) {
    const s = String(v == null ? '' : v).trim();
    return /^(nan|null|none|undefined)$/i.test(s) ? '' : s;
  }

  function parseDelimitedCSV(text, delim) {
    const rows = [];
    let cur = '', inQ = false, row = [];
    for (let i = 0; i < text.length; i++) {
      const ch = text[i];
      const nxt = text[i + 1];
      if (ch === '"') {
        if (inQ && nxt === '"') { cur += '"'; i++; }
        else inQ = !inQ;
      } else if (ch === delim && !inQ) {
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

  function geomMeta(geom) {
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    let sumX = 0, sumY = 0, cnt = 0;
    const visit = arr => {
      if (!Array.isArray(arr) || !arr.length) return;
      if (typeof arr[0] === 'number' && typeof arr[1] === 'number') {
        const x = arr[0], y = arr[1];
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
        sumX += x; sumY += y; cnt++;
      } else {
        for (const sub of arr) visit(sub);
      }
    };
    if (geom && geom.coordinates) visit(geom.coordinates);
    return {
      bbox: [minX, minY, maxX, maxY],
      lon: cnt ? sumX / cnt : 0,
      lat: cnt ? sumY / cnt : 0
    };
  }

  function pickPropName(p, fallback) {
    if (!p) return fallback;
    for (const k of ['NOM_EMBALS', 'NOMBRE_GEOGRAFICO', 'NOMBRE', 'Nombre', 'nombre_geografico', 'nombre', 'EMBALSE', 'Embalse', 'NAME', 'name']) {
      const v = cleanText(p[k]);
      if (v) return v;
    }
    return fallback;
  }

  function findColIdx(headers, patterns) {
    const normH = headers.map(h => normName(h));
    for (const pat of patterns) {
      const idx = normH.findIndex(h => pat.test(h));
      if (idx >= 0) return idx;
    }
    return -1;
  }

  function matchFeatureForCsvRow(csvName, lat, lon, features, usedSet) {
    const nCsv = normName(csvName);
    const tokens = nCsv.split(' ').filter(t => t.length >= 4);

    for (const f of features) {
      if (usedSet.has(f)) continue;
      const gName = normName(pickPropName(f.properties, ''));
      if (!gName) continue;
      if (gName === nCsv || nCsv.includes(gName) || gName.includes(nCsv) ||
          (tokens.length && tokens.some(t => gName.includes(t)))) {
        return f;
      }
    }
    if (Number.isFinite(lat) && Number.isFinite(lon) && lat !== 0 && lon !== 0) {
      let best = null, bestD = 0.06;
      for (const f of features) {
        if (usedSet.has(f) || !f._meta) continue;
        const d = Math.hypot(f._meta.lon - lon, f._meta.lat - lat);
        if (d < bestD) { bestD = d; best = f; }
      }
      if (best) return best;
    }
    return null;
  }

  async function fetchGeoFromUrl(url, timeoutMs = 12000) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    try {
      const res = await fetch(url, { signal: ctrl.signal });
      if (!res.ok) return null;
      const gj = await res.json();
      if (gj && Array.isArray(gj.features) && gj.features.length) return gj.features;
      return null;
    } catch (_) {
      return null;
    } finally {
      clearTimeout(timer);
    }
  }

  async function loadNationalGeometries() {
    let feats = await fetchGeoFromUrl(LOCAL_GEO_URL, 10000);
    if (feats && feats.length >= 5) {
      geoSourceLabel = 'Capa Nacional (IDEAM/IGAC local)';
      return feats;
    }
    const supaFeats = await fetchGeoFromUrl(SUPA_GEO_URL, 12000);
    if (supaFeats && supaFeats.length >= 5) {
      geoSourceLabel = 'Capa Nacional (Supabase GeoJSON)';
      return supaFeats;
    }
    const liveIdeam = await fetchGeoFromUrl(IDEAM_FS_URL, 15000);
    if (liveIdeam && liveIdeam.length) {
      geoSourceLabel = 'IDEAM DHIME FeatureServer (en vivo)';
      return supaFeats ? [...liveIdeam, ...supaFeats] : liveIdeam;
    }
    const liveUpit = await fetchGeoFromUrl(UPIT_FS_URL, 15000);
    if (liveUpit && liveUpit.length) {
      geoSourceLabel = 'UPIT MinEnergía FeatureServer (en vivo)';
      return supaFeats ? [...liveUpit, ...supaFeats] : liveUpit;
    }
    geoSourceLabel = supaFeats ? 'Supabase base + CSV Antioquia' : 'Tabla CSV Antioquia';
    return supaFeats || [];
  }

  async function loadAllData() {
    try {
      const [csvRes, rawFeats] = await Promise.all([
        fetch(CSV_URL).catch(() => null),
        loadNationalGeometries()
      ]);

      const feats = (rawFeats || []).filter(f => f && f.geometry);
      feats.forEach(f => { f._meta = geomMeta(f.geometry); });
      geoFeatures = feats;

      const list = [];
      const usedFeats = new Set();

      if (csvRes && csvRes.ok) {
        const rawText = (await csvRes.text()).replace(/^\uFEFF/, '');
        const firstLine = rawText.split(/\r?\n/)[0] || '';
        const delim = (firstLine.split(';').length > firstLine.split(',').length) ? ';' : ',';
        const rows = parseDelimitedCSV(rawText, delim);
        if (rows.length > 1) {
          const hdr = rows[0];
          const iNom   = findColIdx(hdr, [/^embalse/, /nombre/]);
          const iLat   = findColIdx(hdr, [/latitud/, /^lat$/]);
          const iLon   = findColIdx(hdr, [/longitud/, /^lon$/]);
          const iArea  = findColIdx(hdr, [/area max/]);
          const iVMax  = findColIdx(hdr, [/volumen max/]);
          const iVUtil = findColIdx(hdr, [/volumen util/]);
          const iCMin  = findColIdx(hdr, [/nivel min/, /regla segura/]);
          const iCMax  = findColIdx(hdr, [/cota max/, /altura promedio/]);
          const iPMax  = findColIdx(hdr, [/profundidad max/]);
          const iPMed  = findColIdx(hdr, [/profundidad med/]);
          const iNota  = findColIdx(hdr, [/notas estado/]);
          const iQMed  = findColIdx(hdr, [/caudal medio/]);
          const iQMin  = findColIdx(hdr, [/caudal min/]);
          const iTec   = findColIdx(hdr, [/notas tecnicas/, /afluentes/]);

          for (let r = 1; r < rows.length; r++) {
            const cols = rows[r];
            const nombre = cleanText(cols[iNom >= 0 ? iNom : 0]);
            if (!nombre) continue;
            const latCsv = parseNum(cols[iLat]);
            const lonCsv = parseNum(cols[iLon]);
            const feat = matchFeatureForCsvRow(nombre, latCsv, lonCsv, feats, usedFeats);
            if (feat) usedFeats.add(feat);

            const lat = (feat && feat._meta && feat._meta.lat) ? feat._meta.lat : latCsv;
            const lon = (feat && feat._meta && feat._meta.lon) ? feat._meta.lon : lonCsv;
            const props = (feat && feat.properties) || {};
            const areaHa = parseNum(cols[iArea]) || parseNum(props.AREA_HA) || (props.Shape_Area ? Number(props.Shape_Area) / 10000 : 0);

            list.push({
              id: normName(nombre) + '_' + r,
              nombre,
              depto: cleanText(props.DEPARTAMENTO || props.DEPTO || (normName(nombre).includes('chingaza') ? 'Cundinamarca / Meta' : 'Antioquia')),
              lat,
              lon,
              areaHa,
              volMaxMm3: parseNum(cols[iVMax]),
              volUtilMm3: parseNum(cols[iVUtil]),
              cotaMinM: parseNum(cols[iCMin]),
              cotaMaxM: parseNum(cols[iCMax]),
              profMaxM: parseNum(cols[iPMax]),
              profMedM: parseNum(cols[iPMed]),
              notasEstado: cleanText(cols[iNota]),
              qMedM3s: parseNum(cols[iQMed]),
              qMinM3s: parseNum(cols[iQMin]),
              notasTec: cleanText(cols[iTec]),
              hasTechData: true,
              geometry: feat ? feat.geometry : null,
              hasPolygon: Boolean(feat && feat.geometry && feat.geometry.type !== 'Point'),
              bbox: feat && feat._meta ? feat._meta.bbox : [lon, lat, lon, lat],
              fuente: cleanText(props.FUENTE) || 'CSV+GIS'
            });
          }
        }
      }

      let extraIdx = 0;
      for (const f of feats) {
        if (usedFeats.has(f)) continue;
        extraIdx++;
        const p = f.properties || {};
        const nombre = pickPropName(p, `Embalse Colombia #${p.OBJECTID || extraIdx}`);
        const areaHa = parseNum(p.AREA_HA) || (p.Shape_Area ? Number(p.Shape_Area) / 10000 : 0);
        list.push({
          id: 'gis_' + extraIdx + '_' + normName(nombre),
          nombre,
          depto: cleanText(p.DEPARTAMENTO || p.DEPTO || p.NOM_DEPTO || 'Colombia'),
          lat: f._meta.lat,
          lon: f._meta.lon,
          areaHa,
          volMaxMm3: parseNum(p.VOL_MAX || p.VOLUMEN_MAX || 0),
          volUtilMm3: parseNum(p.VOL_UTIL || p.VOLUMEN_UTIL || 0),
          cotaMinM: 0,
          cotaMaxM: 0,
          profMaxM: 0,
          profMedM: 0,
          notasEstado: cleanText(p.OBSERVACION || p.USO || p.TIPO || ''),
          qMedM3s: 0,
          qMinM3s: 0,
          notasTec: cleanText(p.FUENTE ? `Fuente GIS: ${p.FUENTE}` : 'Capa Nacional IDEAM/IGAC'),
          hasTechData: false,
          geometry: f.geometry,
          hasPolygon: Boolean(f.geometry && f.geometry.type !== 'Point'),
          bbox: f._meta.bbox,
          fuente: cleanText(p.FUENTE) || 'IDEAM/IGAC'
        });
      }

      reservoirs = list;
      loaded = true;
      loadError = null;
      console.info(`[v6.4.1 Embalses] Cargados ${reservoirs.length} embalses de Colombia (${feats.length} entidades GIS · ${geoSourceLabel}).`);
      updatePanelUI();
      updateTopButton();
      if (window.App && window.App.render) window.App.render();
    } catch (err) {
      loadError = err.message || 'Error cargando embalses';
      console.warn('[v6.4.1 Embalses]', err);
      updatePanelUI();
    }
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
        if (rr >= 0 && rr < rows && cc >= 0 && cc < cols && grid[rr] && grid[rr][cc] >= 0) {
          return true;
        }
      }
    }
    return false;
  }

  function evaluateBasin(ab, grid, cols, rows) {
    const vp = getViewport(ab);
    const basinName = ab ? (ab.nombre || ab.codigo || 'Cuenca activa') : 'Sin cuenca real';
    if (!vp || !reservoirs.length) {
      lastBasinMatch = { basinName, inside: [], nearby: [], volUtilMm3: 0, volMaxMm3: 0, areaHa: 0, qMedM3s: 0 };
      updatePanelUI();
      updateTopButton();
      return lastBasinMatch;
    }

    const inside = [];
    const nearby = [];
    const padX = vp.spanX * 0.10;
    const padY = vp.spanY * 0.10;

    for (const res of reservoirs) {
      if (!Number.isFinite(res.lon) || !Number.isFinite(res.lat)) continue;
      const inPad = (res.lon >= vp.minX - padX && res.lon <= vp.maxX + padX &&
                     res.lat >= vp.minY - padY && res.lat <= vp.maxY + padY);
      const bbIn = res.bbox && !(res.bbox[2] < vp.minX - padX || res.bbox[0] > vp.maxX + padX || res.bbox[3] < vp.minY - padY || res.bbox[1] > vp.maxY + padY);
      if (!inPad && !bbIn) continue;

      const c = Math.max(0, Math.min((cols || 200) - 1, Math.floor(((res.lon - vp.minX) / vp.spanX) * (cols || 200))));
      const r = Math.max(0, Math.min((rows || 100) - 1, Math.floor(((vp.maxY - res.lat) / vp.spanY) * (rows || 100))));
      const strictInVp = (res.lon >= vp.minX && res.lon <= vp.maxX && res.lat >= vp.minY && res.lat <= vp.maxY);

      if (strictInVp && isCellInsideBasin(grid, cols, rows, r, c)) {
        inside.push({ ...res, gridR: r, gridC: c });
      } else {
        nearby.push({ ...res, gridR: r, gridC: c });
      }
    }

    inside.sort((a, b) => (b.volUtilMm3 || 0) - (a.volUtilMm3 || 0) || (b.areaHa || 0) - (a.areaHa || 0));
    lastBasinMatch = {
      basinName,
      inside,
      nearby,
      volUtilMm3: inside.reduce((s, x) => s + (x.volUtilMm3 || 0), 0),
      volMaxMm3: inside.reduce((s, x) => s + (x.volMaxMm3 || 0), 0),
      areaHa: inside.reduce((s, x) => s + (x.areaHa || 0), 0),
      qMedM3s: inside.reduce((s, x) => s + (x.qMedM3s || 0), 0)
    };
    updatePanelUI();
    updateTopButton();
    return lastBasinMatch;
  }

  function getBasinCoupling(ab, grid, cols, rows) {
    const m = evaluateBasin(ab, grid, cols, rows);
    if (!coupleEngine || !m.inside.length) return null;
    const totalMm3 = m.volUtilMm3 > 0 ? m.volUtilMm3 : m.inside.reduce((s, x) => s + ((x.areaHa || 0) * 0.12), 0);
    if (totalMm3 <= 0) return null;
    const primary = m.inside[0];
    return {
      count: m.inside.length,
      names: m.inside.map(x => x.nombre),
      volUtilMm3: totalMm3,
      volUtilM3: totalMm3 * 1e6,
      volMaxMm3: m.volMaxMm3,
      areaHa: m.areaHa,
      qMedM3s: m.qMedM3s,
      primaryR: primary.gridR,
      primaryC: primary.gridC,
      primaryName: primary.nombre
    };
  }

  function drawRing(ctx, ring, vp, ox, oy, mapW, mapH) {
    if (!Array.isArray(ring) || ring.length < 3) return;
    ctx.beginPath();
    for (let i = 0; i < ring.length; i++) {
      const x = ox + ((ring[i][0] - vp.minX) / vp.spanX) * mapW;
      const y = oy + ((vp.maxY - ring[i][1]) / vp.spanY) * mapH;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  }

  function renderOnMap(ctx, ab, ox, oy, mapW, mapH, grid, cols, rows) {
    if (!showLayer || !loaded || !reservoirs.length) return;
    const vp = getViewport(ab);
    if (!vp || vp.spanX <= 0 || vp.spanY <= 0) return;

    ctx.save();
    ctx.beginPath();
    ctx.rect(ox, oy, mapW, mapH);
    ctx.clip();

    let labeled = 0;
    for (const res of reservoirs) {
      const inFrame = (res.lon >= vp.minX && res.lon <= vp.maxX && res.lat >= vp.minY && res.lat <= vp.maxY);
      const bbOverlap = res.bbox && !(res.bbox[2] < vp.minX || res.bbox[0] > vp.maxX || res.bbox[3] < vp.minY || res.bbox[1] > vp.maxY);
      if (!inFrame && !bbOverlap) continue;

      const c = Math.max(0, Math.min((cols || 200) - 1, Math.floor(((res.lon - vp.minX) / vp.spanX) * (cols || 200))));
      const r = Math.max(0, Math.min((rows || 100) - 1, Math.floor(((vp.maxY - res.lat) / vp.spanY) * (rows || 100))));
      const inside = inFrame && isCellInsideBasin(grid, cols, rows, r, c);

      if (res.geometry && res.geometry.type !== 'Point') {
        ctx.fillStyle = inside ? 'rgba(14, 165, 233, 0.62)' : 'rgba(99, 102, 241, 0.34)';
        ctx.strokeStyle = inside ? '#38bdf8' : '#a5b4fc';
        ctx.lineWidth = inside ? 1.8 : 1.1;
        if (!inside) ctx.setLineDash([3, 2]); else ctx.setLineDash([]);
        if (res.geometry.type === 'Polygon') {
          drawRing(ctx, res.geometry.coordinates[0], vp, ox, oy, mapW, mapH);
        } else if (res.geometry.type === 'MultiPolygon') {
          for (const poly of res.geometry.coordinates) {
            drawRing(ctx, poly[0], vp, ox, oy, mapW, mapH);
          }
        }
        ctx.setLineDash([]);
      }

      const px = ox + ((res.lon - vp.minX) / vp.spanX) * mapW;
      const py = oy + ((vp.maxY - res.lat) / vp.spanY) * mapH;
      const rad = Math.max(4, Math.min(10, 3.6 + Math.log10(Math.max(1, res.volUtilMm3 || (res.areaHa / 10) || 1)) * 2.0));

      if (!res.hasPolygon) {
        ctx.beginPath();
        ctx.arc(px, py, rad + 2.2, 0, Math.PI * 2);
        ctx.fillStyle = inside ? 'rgba(56, 189, 248, 0.25)' : 'rgba(129, 140, 248, 0.18)';
        ctx.fill();

        ctx.beginPath();
        ctx.arc(px, py, rad, 0, Math.PI * 2);
        ctx.fillStyle = inside ? '#0284c7' : '#4f46e5';
        ctx.fill();
        ctx.strokeStyle = '#e0f2fe';
        ctx.lineWidth = 1.3;
        ctx.stroke();
      }

      if (inside || res.hasTechData || labeled < 14) {
        labeled++;
        const metricTxt = res.volUtilMm3 > 0
          ? ` (${res.volUtilMm3.toFixed(res.volUtilMm3 < 10 ? 1 : 0)} Mm³)`
          : (res.areaHa > 0 ? ` (${Math.round(res.areaHa)} ha)` : '');
        const tag = `${res.nombre}${metricTxt}${inside ? '' : ' [reg.]'}`;
        ctx.font = 'bold 9.2px system-ui';
        const tw = ctx.measureText(tag).width;
        const lx = Math.max(ox + 4, Math.min(ox + mapW - tw - 10, px + rad + 4));
        const ly = Math.max(oy + 12, Math.min(oy + mapH - 6, py + 3));
        ctx.fillStyle = 'rgba(2, 6, 23, 0.78)';
        ctx.fillRect(lx - 3, ly - 9, tw + 6, 12);
        ctx.fillStyle = inside ? '#7dd3fc' : '#c7d2fe';
        ctx.fillText(tag, lx, ly);
      }
    }
    ctx.restore();
  }

  function exportRegionalPdf() {
    const techList = reservoirs.filter(r => r.hasTechData || r.volUtilMm3 > 0);
    const listToPrint = techList.length ? techList : reservoirs.slice(0, 60);
    const totUtil = reservoirs.reduce((s, x) => s + (x.volUtilMm3 || 0), 0);
    const totMax  = reservoirs.reduce((s, x) => s + (x.volMaxMm3 || 0), 0);
    const totArea = reservoirs.reduce((s, x) => s + (x.areaHa || 0), 0);
    const rows = listToPrint.map(r => `<tr>
      <td><strong>${r.nombre}</strong>${r.hasPolygon ? ' <span style="color:#0284c7;font-size:10px;">[Polígono]</span>' : ''}</td>
      <td>${r.depto || '—'}</td>
      <td style="text-align:right;">${r.areaHa.toLocaleString('es-CO', { maximumFractionDigits: 1 })} ha</td>
      <td style="text-align:right;">${r.volMaxMm3 > 0 ? r.volMaxMm3.toLocaleString('es-CO', { maximumFractionDigits: 1 }) : '—'}</td>
      <td style="text-align:right;font-weight:700;color:#0369a1;">${r.volUtilMm3 > 0 ? r.volUtilMm3.toLocaleString('es-CO', { maximumFractionDigits: 2 }) : '—'}</td>
      <td style="text-align:right;">${r.cotaMaxM > 0 ? `${r.cotaMinM}–${r.cotaMaxM} m` : '—'}</td>
      <td style="text-align:right;">${r.qMedM3s > 0 ? `${r.qMedM3s} / ${r.qMinM3s} m³/s` : '—'}</td>
      <td style="font-size:10.5px;">${r.notasEstado || r.notasTec || '—'}</td>
    </tr>`).join('');

    const html = `<!DOCTYPE html><html lang="es"><head><meta charset="UTF-8"/>
      <title>Red Nacional y Regional de Embalses — Colombia</title>
      <style>
        body{font-family:'Segoe UI',system-ui,sans-serif;margin:18px;color:#0f172a;background:#f1f5f9;}
        .sheet{max-width:1080px;margin:0 auto;background:#fff;padding:22px 26px;border-radius:10px;}
        h1{margin:0 0 4px;font-size:18px;color:#0c4a6e;}
        .sub{font-size:12px;color:#475569;margin-bottom:14px;}
        .kpis{display:grid;grid-template-columns:repeat(4,1fr);gap:8px;margin-bottom:14px;}
        .kpi{background:#f8fafc;border:1px solid #cbd5e1;border-radius:6px;padding:8px 10px;}
        .kpi span{display:block;font-size:10px;text-transform:uppercase;color:#64748b;}
        .kpi strong{font-size:15px;color:#0c4a6e;}
        table{width:100%;border-collapse:collapse;font-size:11.5px;}
        th,td{padding:6px 7px;border-bottom:1px solid #cbd5e1;}
        th{background:#e2e8f0;font-size:10.5px;text-transform:uppercase;text-align:left;}
        .bar{display:flex;justify-content:flex-end;margin-bottom:10px;}
        button{border:none;border-radius:6px;padding:7px 14px;background:#0369a1;color:#fff;font-weight:600;cursor:pointer;}
        @media print{@page{size:letter landscape;margin:10mm;}body{background:#fff;margin:0;}.bar{display:none;}.sheet{padding:0;}}
      </style></head><body>
      <div class="bar"><button onclick="window.print()">🖨️ Imprimir / Guardar PDF</button></div>
      <div class="sheet">
        <h1>Red Estratégica de Embalses de Colombia · Seguridad Hídrica y Energética</h1>
        <div class="sub">Observatorio de Inteligencia HidroTerritorial v6.4.1 · Fuente: ${geoSourceLabel} + Area_Volumen_Embalses_Antioquia.csv · Total entidades: ${reservoirs.length} · Generado: ${new Date().toLocaleString('es-CO')}</div>
        <div class="kpis">
          <div class="kpi"><span>Embalses en capa</span><strong>${reservoirs.length}</strong></div>
          <div class="kpi"><span>Vol. Útil con Ficha</span><strong>${totUtil.toLocaleString('es-CO', { maximumFractionDigits: 1 })} Mm³</strong></div>
          <div class="kpi"><span>Vol. Máx con Ficha</span><strong>${totMax.toLocaleString('es-CO', { maximumFractionDigits: 1 })} Mm³</strong></div>
          <div class="kpi"><span>Espejo Total</span><strong>${totArea.toLocaleString('es-CO', { maximumFractionDigits: 0 })} ha</strong></div>
        </div>
        <table>
          <thead><tr><th>Embalse</th><th>Depto / Región</th><th style="text-align:right;">Área</th><th style="text-align:right;">Vol. Máx (Mm³)</th><th style="text-align:right;">Vol. Útil (Mm³)</th><th style="text-align:right;">Cota Op.</th><th style="text-align:right;">Qmed / Qmín</th><th>Rol hídrico / energético</th></tr></thead>
          <tbody>${rows}</tbody>
        </table>
      </div></body></html>`;
    const win = window.open('', '_blank');
    if (win) { win.document.write(html); win.document.close(); }
  }

  function openRegionalModal() {
    if (!modalEl) {
      modalEl = document.createElement('div');
      modalEl.id = 'stiEmbalsesModal';
      modalEl.style.cssText = 'position:fixed;inset:0;z-index:99998;display:none;background:rgba(2,6,23,0.85);align-items:center;justify-content:center;padding:14px;';
      modalEl.addEventListener('click', e => { if (e.target === modalEl) modalEl.style.display = 'none'; });
      document.body.appendChild(modalEl);
    }

    const totUtil = reservoirs.reduce((s, x) => s + (x.volUtilMm3 || 0), 0);
    const totArea = reservoirs.reduce((s, x) => s + (x.areaHa || 0), 0);
    const polyCount = reservoirs.filter(r => r.hasPolygon).length;
    const insideSet = new Set(lastBasinMatch.inside.map(x => x.id));

    const techSorted = reservoirs.filter(r => r.volUtilMm3 > 0).sort((a, b) => b.volUtilMm3 - a.volUtilMm3);
    const maxUtil = Math.max(1, ...techSorted.map(r => r.volUtilMm3));
    const barsHtml = techSorted.map(r => {
      const pct = Math.max(1.5, (r.volUtilMm3 / maxUtil) * 100);
      const isIn = insideSet.has(r.id);
      return `<div style="display:grid;grid-template-columns:165px 1fr 90px;gap:8px;align-items:center;margin-bottom:4px;font-size:11px;">
        <div style="text-align:right;color:${isIn ? '#34d399' : '#cbd5e1'};font-weight:${isIn ? '700' : '500'};">${r.nombre}${isIn ? ' ★' : ''}</div>
        <div style="background:#0f172a;border-radius:4px;height:11px;overflow:hidden;border:1px solid rgba(56,189,248,0.2);">
          <div style="height:100%;width:${pct.toFixed(1)}%;background:${isIn ? '#10b981' : '#0ea5e9'};"></div>
        </div>
        <div style="color:#7dd3fc;font-weight:700;">${r.volUtilMm3.toLocaleString('es-CO', { maximumFractionDigits: 1 })} Mm³</div>
      </div>`;
    }).join('');

    const q = normName(modalQuery);
    let filtered = reservoirs.slice();
    if (modalFilter === 'tech') filtered = filtered.filter(r => r.hasTechData || r.volUtilMm3 > 0);
    else if (modalFilter === 'basin') filtered = filtered.filter(r => insideSet.has(r.id));
    if (q) filtered = filtered.filter(r => normName(`${r.nombre} ${r.depto} ${r.notasEstado} ${r.notasTec}`).includes(q));
    filtered.sort((a, b) => (insideSet.has(b.id) - insideSet.has(a.id)) || (b.volUtilMm3 - a.volUtilMm3) || (b.areaHa - a.areaHa));

    const rowsHtml = filtered.length ? filtered.slice(0, 150).map(r => {
      const isIn = insideSet.has(r.id);
      return `<tr style="${isIn ? 'background:rgba(16,185,129,0.12);' : ''}">
        <td><strong>${r.nombre}</strong> ${isIn ? '<span style="color:#34d399;font-size:10px;font-weight:700;">[En cuenca]</span>' : ''} ${r.hasPolygon ? '<span style="color:#38bdf8;font-size:9.5px;" title="Polígono GIS">⬡</span>' : '<span style="color:#94a3b8;font-size:9.5px;" title="Coordenada CSV">●</span>'}</td>
        <td style="font-size:10.5px;color:#94a3b8;">${r.depto || '—'}</td>
        <td style="text-align:right;">${r.areaHa > 0 ? r.areaHa.toLocaleString('es-CO', { maximumFractionDigits: 1 }) + ' ha' : '—'}</td>
        <td style="text-align:right;">${r.volMaxMm3 > 0 ? r.volMaxMm3.toLocaleString('es-CO', { maximumFractionDigits: 1 }) : '—'}</td>
        <td style="text-align:right;color:#7dd3fc;font-weight:700;">${r.volUtilMm3 > 0 ? r.volUtilMm3.toLocaleString('es-CO', { maximumFractionDigits: 2 }) : '—'}</td>
        <td style="text-align:right;white-space:nowrap;">${r.cotaMaxM > 0 ? `${r.cotaMinM}–${r.cotaMaxM} m` : '—'}</td>
        <td style="text-align:right;white-space:nowrap;">${r.qMedM3s > 0 ? `${r.qMedM3s} / ${r.qMinM3s}` : '—'}</td>
        <td style="font-size:10.5px;color:#cbd5e1;">${r.notasEstado || r.notasTec || '—'}</td>
      </tr>`;
    }).join('') : `<tr><td colspan="8" style="text-align:center;padding:14px;color:#94a3b8;">Sin embalses para el filtro seleccionado.</td></tr>`;

    modalEl.innerHTML = `
      <div style="width:min(1140px,96vw);max-height:90vh;overflow-y:auto;background:#0b1426;border:1px solid #38bdf8;border-radius:10px;padding:16px 18px;color:#e2e8f0;box-shadow:0 18px 46px rgba(0,0,0,0.75);">
        <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;border-bottom:1px solid rgba(56,189,248,0.3);padding-bottom:8px;">
          <div>
            <strong style="font-size:14.5px;color:#7dd3fc;">💧 Embalses Estratégicos de Colombia · Seguridad Hídrica y Energética (v6.4.1)</strong>
            <div style="font-size:11px;color:#94a3b8;">Cuenca activa: <strong style="color:#e2e8f0;">${lastBasinMatch.basinName}</strong> · Fuente GIS: <strong style="color:#38bdf8;">${geoSourceLabel}</strong> (${polyCount} polígonos)</div>
          </div>
          <div style="display:flex;gap:6px;">
            <button type="button" id="embBtnPdf" class="btn sm" style="border-color:#38bdf8;color:#7dd3fc;">🖨️ Ficha Embalses PDF</button>
            <button type="button" id="embBtnClose" class="btn sm">Cerrar ✕</button>
          </div>
        </div>

        <div style="display:grid;grid-template-columns:repeat(4,1fr);gap:8px;margin-top:10px;">
          <div style="background:#0f172a;border:1px solid rgba(56,189,248,0.28);border-radius:7px;padding:8px 10px;">
            <div style="font-size:10px;color:#94a3b8;text-transform:uppercase;">Embalses Colombia</div>
            <div style="font-size:16px;font-weight:700;color:#e2e8f0;">${reservoirs.length} <span style="font-size:11px;color:#38bdf8;">(${polyCount} políg.)</span></div>
          </div>
          <div style="background:#0f172a;border:1px solid rgba(56,189,248,0.28);border-radius:7px;padding:8px 10px;">
            <div style="font-size:10px;color:#94a3b8;text-transform:uppercase;">Vol. Útil con Ficha</div>
            <div style="font-size:16px;font-weight:700;color:#7dd3fc;">${totUtil.toLocaleString('es-CO', { maximumFractionDigits: 1 })} Mm³</div>
          </div>
          <div style="background:#0f172a;border:1px solid rgba(56,189,248,0.28);border-radius:7px;padding:8px 10px;">
            <div style="font-size:10px;color:#94a3b8;text-transform:uppercase;">Espejo de Agua Total</div>
            <div style="font-size:16px;font-weight:700;color:#34d399;">${totArea.toLocaleString('es-CO', { maximumFractionDigits: 0 })} ha</div>
          </div>
          <div style="background:#0f172a;border:1px solid rgba(16,185,129,0.4);border-radius:7px;padding:8px 10px;">
            <div style="font-size:10px;color:#94a3b8;text-transform:uppercase;">En Cuenca Activa</div>
            <div style="font-size:16px;font-weight:700;color:#34d399;">${lastBasinMatch.inside.length} (${lastBasinMatch.volUtilMm3.toLocaleString('es-CO', { maximumFractionDigits: 2 })} Mm³)</div>
          </div>
        </div>

        <div style="background:#070e1d;border:1px solid rgba(56,189,248,0.24);border-radius:8px;padding:10px 12px;margin-top:10px;">
          <div style="font-size:10.5px;color:#94a3b8;text-transform:uppercase;margin-bottom:6px;">Volumen útil embalses con ficha técnica (Mm³ · ★ en cuenca activa)</div>
          ${barsHtml}
        </div>

        <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;margin-top:10px;">
          <div style="display:flex;gap:6px;flex-wrap:wrap;">
            <button type="button" class="btn sm emb-flt" data-f="all" style="${modalFilter === 'all' ? 'border-color:#38bdf8;color:#7dd3fc;background:rgba(56,189,248,0.16);' : ''}">Todos (${reservoirs.length})</button>
            <button type="button" class="btn sm emb-flt" data-f="tech" style="${modalFilter === 'tech' ? 'border-color:#38bdf8;color:#7dd3fc;background:rgba(56,189,248,0.16);' : ''}">Con Ficha Vol. Útil (${techSorted.length})</button>
            <button type="button" class="btn sm emb-flt" data-f="basin" style="${modalFilter === 'basin' ? 'border-color:#34d399;color:#6ee7b7;background:rgba(16,185,129,0.16);' : ''}">En Cuenca Activa (${lastBasinMatch.inside.length})</button>
          </div>
          <input type="text" id="embSearchInput" value="${modalQuery.replace(/"/g, '&quot;')}" placeholder="Buscar embalse o departamento..." style="background:#0f172a;color:#e2e8f0;border:1px solid rgba(56,189,248,0.4);border-radius:6px;padding:4px 8px;font-size:11.5px;width:240px;" />
        </div>

        <div style="overflow-x:auto;margin-top:8px;">
          <table style="width:100%;border-collapse:collapse;font-size:11.2px;">
            <thead>
              <tr style="background:#0f172a;color:#7dd3fc;font-size:10px;text-transform:uppercase;">
                <th style="padding:6px;text-align:left;">Embalse (⬡ políg. · ● pt)</th>
                <th style="padding:6px;text-align:left;">Depto</th>
                <th style="padding:6px;text-align:right;">Área</th>
                <th style="padding:6px;text-align:right;">Vol. Máx</th>
                <th style="padding:6px;text-align:right;">Vol. Útil</th>
                <th style="padding:6px;text-align:right;">Cota Op.</th>
                <th style="padding:6px;text-align:right;">Qmed / Qmín</th>
                <th style="padding:6px;text-align:left;">Rol / Fuente</th>
              </tr>
            </thead>
            <tbody>${rowsHtml}</tbody>
          </table>
        </div>
      </div>`;

    modalEl.style.display = 'flex';
    document.getElementById('embBtnClose')?.addEventListener('click', () => { modalEl.style.display = 'none'; });
    document.getElementById('embBtnPdf')?.addEventListener('click', exportRegionalPdf);
    modalEl.querySelectorAll('.emb-flt').forEach(b => {
      b.addEventListener('click', () => { modalFilter = b.dataset.f; openRegionalModal(); });
    });
    const inp = document.getElementById('embSearchInput');
    inp?.addEventListener('input', () => {
      modalQuery = inp.value;
      openRegionalModal();
      const again = document.getElementById('embSearchInput');
      if (again) { again.focus(); again.setSelectionRange(again.value.length, again.value.length); }
    });
  }

  function updateTopButton() {
    const btn = document.getElementById('btnEmbalsesTop');
    if (!btn) return;
    const inCnt = lastBasinMatch.inside.length;
    btn.textContent = inCnt > 0 ? `💧 Embalses (${inCnt}/${reservoirs.length})` : `💧 Embalses (${reservoirs.length})`;
    btn.style.borderColor = inCnt > 0 ? '#34d399' : '#38bdf8';
    btn.style.color = inCnt > 0 ? '#6ee7b7' : '#7dd3fc';
  }

  function attachTopButton() {
    const anchor = document.getElementById('btnMatrizPoter') || document.getElementById('btnSaveScenario') || document.getElementById('btnFreezeGhost');
    if (!anchor || !anchor.parentElement || document.getElementById('btnEmbalsesTop')) return;
    const btn = document.createElement('button');
    btn.id = 'btnEmbalsesTop';
    btn.type = 'button';
    btn.className = 'btn sm';
    btn.title = 'Abrir Red Nacional y Regional de Embalses (Seguridad Hídrica y Energética)';
    btn.style.cssText = 'font-size:0.72rem; margin-right:4px;';
    btn.addEventListener('click', openRegionalModal);
    anchor.parentElement.insertBefore(btn, anchor);
    updateTopButton();
  }

  function ensurePanelUI() {
    if (document.getElementById('stiEmbalsesCard')) return;
    const anchor = document.getElementById('stiAreasProtegidasBox')
      || document.getElementById('stiLyrCentros')?.closest('div')?.parentElement
      || document.getElementById('stiSupaBasin')?.closest('.card, section, div');
    if (!anchor || !anchor.parentElement) return;

    const card = document.createElement('div');
    card.id = 'stiEmbalsesCard';
    card.style.cssText = 'margin-top:8px;padding:8px 10px;background:rgba(14,165,233,0.09);border:1px solid rgba(56,189,248,0.42);border-radius:7px;font-size:11px;color:#e2e8f0;';
    card.innerHTML = `
      <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;">
        <strong style="color:#7dd3fc;font-size:11.3px;">💧 Embalses Estratégicos (v6.4.1)</strong>
        <button type="button" id="btnOpenEmbalsesModal" class="btn sm" style="padding:2px 7px;font-size:10px;border-color:#38bdf8;color:#7dd3fc;">Red Nacional</button>
      </div>
      <div style="display:flex;gap:10px;flex-wrap:wrap;margin-top:5px;font-size:10.5px;">
        <label style="display:inline-flex;align-items:center;gap:4px;cursor:pointer;">
          <input type="checkbox" id="chkShowEmbalses" checked /> Mostrar en mapa
        </label>
        <label style="display:inline-flex;align-items:center;gap:4px;cursor:pointer;">
          <input type="checkbox" id="chkCoupleEmbalses" checked /> Acoplar Vol. Útil real
        </label>
      </div>
      <div id="stiEmbalsesBody" style="margin-top:5px;font-size:10.5px;color:#cbd5e1;">Cargando capa nacional y tabla de embalses...</div>
    `;
    anchor.parentElement.insertBefore(card, anchor.nextSibling);

    document.getElementById('btnOpenEmbalsesModal')?.addEventListener('click', openRegionalModal);
    document.getElementById('chkShowEmbalses')?.addEventListener('change', e => {
      showLayer = Boolean(e.target.checked);
      if (window.App && window.App.render) window.App.render();
    });
    document.getElementById('chkCoupleEmbalses')?.addEventListener('change', e => {
      coupleEngine = Boolean(e.target.checked);
      updatePanelUI();
    });
  }

  function updatePanelUI() {
    ensurePanelUI();
    const body = document.getElementById('stiEmbalsesBody');
    const btn = document.getElementById('btnOpenEmbalsesModal');
    if (btn && loaded) btn.textContent = `Red Colombia (${reservoirs.length})`;
    if (!body) return;
    if (loadError) {
      body.innerHTML = `<span style="color:#fca5a5;">Error al cargar embalses: ${loadError}</span>`;
      return;
    }
    if (!loaded) {
      body.textContent = 'Cargando capa nacional y tabla de embalses...';
      return;
    }
    const totUtil = reservoirs.reduce((s, x) => s + (x.volUtilMm3 || 0), 0);
    if (lastBasinMatch.inside.length) {
      const items = lastBasinMatch.inside.slice(0, 6).map(r =>
        `<div style="margin-top:3px;padding:3px 6px;background:rgba(15,23,42,0.75);border-left:2px solid #38bdf8;border-radius:3px;">
          <strong style="color:#e0f2fe;">${r.nombre}</strong>${r.volUtilMm3 > 0 ? ` · Útil: <strong>${r.volUtilMm3.toLocaleString('es-CO', { maximumFractionDigits: 2 })} Mm³</strong>` : ''} · Área: ${Math.round(r.areaHa)} ha
        </div>`
      ).join('');
      body.innerHTML = `
        <div style="color:#34d399;font-weight:700;">En cuenca: ${lastBasinMatch.inside.length} embalse(s)${lastBasinMatch.volUtilMm3 > 0 ? ` · ${lastBasinMatch.volUtilMm3.toLocaleString('es-CO', { maximumFractionDigits: 2 })} Mm³ útiles` : ''} (${Math.round(lastBasinMatch.areaHa)} ha)</div>
        ${items}
        ${lastBasinMatch.nearby.length ? `<div style="margin-top:4px;color:#a5b4fc;font-size:10px;">Entorno próximo: ${lastBasinMatch.nearby.slice(0, 4).map(x => x.nombre).join(', ')}</div>` : ''}
      `;
    } else {
      body.innerHTML = `
        <div style="color:#94a3b8;">Sin embalses dentro de esta cuenca.${lastBasinMatch.nearby.length ? ` Próximos: <span style="color:#a5b4fc;">${lastBasinMatch.nearby.slice(0, 4).map(x => x.nombre).join(', ')}</span>.` : ''}</div>
        <div style="margin-top:2px;color:#7dd3fc;">Capa nacional (${geoSourceLabel}): ${reservoirs.length} embalses · ${totUtil.toLocaleString('es-CO', { maximumFractionDigits: 0 })} Mm³ con ficha.</div>
      `;
    }
  }

  function init() {
    attachTopButton();
    ensurePanelUI();
    setInterval(() => { attachTopButton(); ensurePanelUI(); }, 1800);
    loadAllData();

    window.STIEmbalses = {
      isLoaded: () => loaded,
      getAll: () => reservoirs.slice(),
      getBasinSummary: () => lastBasinMatch,
      evaluateBasin,
      getBasinCoupling,
      renderOnMap,
      openModal: openRegionalModal
    };
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => setTimeout(init, 650));
  } else {
    setTimeout(init, 650);
  }
})();