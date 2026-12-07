$embalsesCode = @'
/* ============================================================================
   OBSERVATORIO DE INTELIGENCIA HIDROTERRITORIAL v6.4
   Módulo: sti_embalses.js
   Integración de Capa Espacial + Tabla Maestra de Embalses (Antioquia / Nacional)
   Fuentes Supabase Storage:
   - GeoJSON: geojson/Embalses_optimizado.geojson
   - CSV:     sihcli_maestros/Area_Volumen_Embalses_Antioquia.csv
   ============================================================================ */
(() => {
  const GEO_URL = 'https://ldunpssoxvifemoyeuac.supabase.co/storage/v1/object/public/geojson/Embalses_optimizado.geojson';
  const CSV_URL = 'https://ldunpssoxvifemoyeuac.supabase.co/storage/v1/object/public/sihcli_maestros/Area_Volumen_Embalses_Antioquia.csv';

  let loaded = false;
  let loadError = null;
  let showLayer = true;
  let coupleEngine = true;
  let reservoirs = [];
  let geoFeatures = [];
  let lastBasinMatch = { basinName: '', inside: [], nearby: [], volUtilMm3: 0, volMaxMm3: 0, areaHa: 0, qMedM3s: 0 };
  let modalEl = null;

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
    return /^nan$/i.test(s) ? '' : s;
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

  function geomCentroidAndBBox(geom) {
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

  function findColIdx(headers, patterns) {
    const normH = headers.map(h => normName(h));
    for (const pat of patterns) {
      const idx = normH.findIndex(h => pat.test(h));
      if (idx >= 0) return idx;
    }
    return -1;
  }

  function matchGeoFeature(csvName, features) {
    const nCsv = normName(csvName);
    if (!nCsv) return null;
    for (const f of features) {
      const p = f.properties || {};
      const gName = normName(p.NOM_EMBALS || p.NOMBRE || p.Embalse || p.name || '');
      if (!gName) continue;
      if (gName === nCsv || nCsv.includes(gName) || gName.includes(nCsv)) return f;
    }
    return null;
  }

  async function loadAllData() {
    try {
      const [csvRes, geoRes] = await Promise.all([
        fetch(CSV_URL).catch(() => null),
        fetch(GEO_URL).catch(() => null)
      ]);

      let feats = [];
      if (geoRes && geoRes.ok) {
        const gj = await geoRes.json();
        if (gj && Array.isArray(gj.features)) {
          feats = gj.features.filter(f => f && f.geometry);
          feats.forEach(f => { f._meta = geomCentroidAndBBox(f.geometry); });
        }
      }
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
          const iVarA  = findColIdx(hdr, [/variacion espejo/]);
          const iVMax  = findColIdx(hdr, [/volumen max/]);
          const iVUtil = findColIdx(hdr, [/volumen util/]);
          const iCMin  = findColIdx(hdr, [/nivel min/, /regla segura/]);
          const iCMax  = findColIdx(hdr, [/cota max/, /altura promedio/]);
          const iPMax  = findColIdx(hdr, [/profundidad max/]);
          const iPMin  = findColIdx(hdr, [/profundidad min/]);
          const iPMed  = findColIdx(hdr, [/profundidad med/]);
          const iCCap  = findColIdx(hdr, [/cota de captacion/, /altura cota/]);
          const iLCap  = findColIdx(hdr, [/lugar de captacion/]);
          const iNota  = findColIdx(hdr, [/notas estado/]);
          const iQMed  = findColIdx(hdr, [/caudal medio/]);
          const iQMax  = findColIdx(hdr, [/caudal max/]);
          const iQMin  = findColIdx(hdr, [/caudal min/]);
          const iTec   = findColIdx(hdr, [/notas tecnicas/, /afluentes/]);

          for (let r = 1; r < rows.length; r++) {
            const cols = rows[r];
            const nombre = cleanText(cols[iNom >= 0 ? iNom : 0]);
            if (!nombre) continue;
            const feat = matchGeoFeature(nombre, feats);
            if (feat) usedFeats.add(feat);

            const latCsv = parseNum(cols[iLat]);
            const lonCsv = parseNum(cols[iLon]);
            const lat = latCsv || (feat && feat._meta ? feat._meta.lat : 0);
            const lon = lonCsv || (feat && feat._meta ? feat._meta.lon : 0);
            const areaHa = parseNum(cols[iArea]) || (feat && feat.properties && feat.properties.Shape_Area ? Number(feat.properties.Shape_Area) / 10000 : 0);

            list.push({
              id: normName(nombre),
              nombre,
              lat,
              lon,
              areaHa,
              varEspejoHa: parseNum(cols[iVarA]),
              volMaxMm3: parseNum(cols[iVMax]),
              volUtilMm3: parseNum(cols[iVUtil]),
              cotaMinM: parseNum(cols[iCMin]),
              cotaMaxM: parseNum(cols[iCMax]),
              profMaxM: parseNum(cols[iPMax]),
              profMinM: parseNum(cols[iPMin]),
              profMedM: parseNum(cols[iPMed]),
              cotaCap: cleanText(cols[iCCap]),
              lugarCap: cleanText(cols[iLCap]),
              notasEstado: cleanText(cols[iNota]),
              qMedM3s: parseNum(cols[iQMed]),
              qMaxM3s: parseNum(cols[iQMax]),
              qMinM3s: parseNum(cols[iQMin]),
              notasTec: cleanText(cols[iTec]),
              geometry: feat ? feat.geometry : null,
              hasPolygon: Boolean(feat),
              bbox: feat && feat._meta ? feat._meta.bbox : [lon, lat, lon, lat]
            });
          }
        }
      }

      for (const f of feats) {
        if (usedFeats.has(f)) continue;
        const p = f.properties || {};
        const nombre = cleanText(p.NOM_EMBALS || p.NOMBRE || `Embalse #${p.OBJECTID || list.length + 1}`);
        list.push({
          id: normName(nombre),
          nombre,
          lat: f._meta.lat,
          lon: f._meta.lon,
          areaHa: p.Shape_Area ? Number(p.Shape_Area) / 10000 : 0,
          varEspejoHa: 0,
          volMaxMm3: 0,
          volUtilMm3: 0,
          cotaMinM: 0,
          cotaMaxM: 0,
          profMaxM: 0,
          profMinM: 0,
          profMedM: 0,
          cotaCap: '',
          lugarCap: '',
          notasEstado: 'Polígono espacial (sin fila en CSV)',
          qMedM3s: 0,
          qMaxM3s: 0,
          qMinM3s: 0,
          notasTec: '',
          geometry: f.geometry,
          hasPolygon: true,
          bbox: f._meta.bbox
        });
      }

      reservoirs = list;
      loaded = true;
      loadError = null;
      console.info(`[v6.4 Embalses] Cargados: ${reservoirs.length} embalses (${feats.length} polígonos GeoJSON).`);
      updatePanelUI();
    } catch (err) {
      loadError = err.message || 'Error cargando embalses';
      console.warn('[v6.4 Embalses]', err);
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
      return lastBasinMatch;
    }

    const inside = [];
    const nearby = [];
    const padX = vp.spanX * 0.08;
    const padY = vp.spanY * 0.08;

    for (const res of reservoirs) {
      if (!Number.isFinite(res.lon) || !Number.isFinite(res.lat)) continue;
      const inVp = (res.lon >= vp.minX - padX && res.lon <= vp.maxX + padX &&
                    res.lat >= vp.minY - padY && res.lat <= vp.maxY + padY);
      if (!inVp) continue;

      const c = Math.max(0, Math.min((cols || 200) - 1, Math.floor(((res.lon - vp.minX) / vp.spanX) * (cols || 200))));
      const r = Math.max(0, Math.min((rows || 100) - 1, Math.floor(((vp.maxY - res.lat) / vp.spanY) * (rows || 100))));
      const strictInVp = (res.lon >= vp.minX && res.lon <= vp.maxX && res.lat >= vp.minY && res.lat <= vp.maxY);

      if (strictInVp && isCellInsideBasin(grid, cols, rows, r, c)) {
        inside.push({ ...res, gridR: r, gridC: c });
      } else {
        nearby.push({ ...res, gridR: r, gridC: c });
      }
    }

    inside.sort((a, b) => (b.volUtilMm3 || 0) - (a.volUtilMm3 || 0));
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
    return lastBasinMatch;
  }

  function getBasinCoupling(ab, grid, cols, rows) {
    const m = evaluateBasin(ab, grid, cols, rows);
    if (!coupleEngine || !m.inside.length || m.volUtilMm3 <= 0) return null;
    const primary = m.inside[0];
    return {
      count: m.inside.length,
      names: m.inside.map(x => x.nombre),
      volUtilMm3: m.volUtilMm3,
      volUtilM3: m.volUtilMm3 * 1e6,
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

    for (const res of reservoirs) {
      const inFrame = (res.lon >= vp.minX && res.lon <= vp.maxX && res.lat >= vp.minY && res.lat <= vp.maxY);
      const bbOverlap = res.bbox && !(res.bbox[2] < vp.minX || res.bbox[0] > vp.maxX || res.bbox[3] < vp.minY || res.bbox[1] > vp.maxY);
      if (!inFrame && !bbOverlap) continue;

      const c = Math.max(0, Math.min((cols || 200) - 1, Math.floor(((res.lon - vp.minX) / vp.spanX) * (cols || 200))));
      const r = Math.max(0, Math.min((rows || 100) - 1, Math.floor(((vp.maxY - res.lat) / vp.spanY) * (rows || 100))));
      const inside = inFrame && isCellInsideBasin(grid, cols, rows, r, c);

      if (res.geometry) {
        ctx.fillStyle = inside ? 'rgba(14, 165, 233, 0.58)' : 'rgba(99, 102, 241, 0.34)';
        ctx.strokeStyle = inside ? '#38bdf8' : '#a5b4fc';
        ctx.lineWidth = inside ? 1.8 : 1.2;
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
      const rad = Math.max(4.5, Math.min(11, 3.8 + Math.log10(Math.max(1, res.volUtilMm3 || 1)) * 2.2));

      if (!res.hasPolygon) {
        ctx.beginPath();
        ctx.arc(px, py, rad + 2.5, 0, Math.PI * 2);
        ctx.fillStyle = inside ? 'rgba(56, 189, 248, 0.25)' : 'rgba(129, 140, 248, 0.20)';
        ctx.fill();

        ctx.beginPath();
        ctx.arc(px, py, rad, 0, Math.PI * 2);
        ctx.fillStyle = inside ? '#0284c7' : '#4f46e5';
        ctx.fill();
        ctx.strokeStyle = '#e0f2fe';
        ctx.lineWidth = 1.4;
        ctx.stroke();
      }

      const tag = `${res.nombre}${res.volUtilMm3 > 0 ? ` (${res.volUtilMm3.toFixed(res.volUtilMm3 < 10 ? 1 : 0)} Mm³)` : ''}${inside ? '' : ' [reg.]'}`;
      ctx.font = 'bold 9.5px system-ui';
      const tw = ctx.measureText(tag).width;
      const lx = Math.max(ox + 4, Math.min(ox + mapW - tw - 10, px + rad + 4));
      const ly = Math.max(oy + 12, Math.min(oy + mapH - 6, py + 3));
      ctx.fillStyle = 'rgba(2, 6, 23, 0.78)';
      ctx.fillRect(lx - 3, ly - 9, tw + 6, 12);
      ctx.fillStyle = inside ? '#7dd3fc' : '#c7d2fe';
      ctx.fillText(tag, lx, ly);
    }
    ctx.restore();
  }

  function exportRegionalPdf() {
    const totUtil = reservoirs.reduce((s, x) => s + (x.volUtilMm3 || 0), 0);
    const totMax  = reservoirs.reduce((s, x) => s + (x.volMaxMm3 || 0), 0);
    const totArea = reservoirs.reduce((s, x) => s + (x.areaHa || 0), 0);
    const rows = reservoirs.map(r => `<tr>
      <td><strong>${r.nombre}</strong>${r.hasPolygon ? ' <span style="color:#0284c7;font-size:10px;">[Polígono]</span>' : ''}</td>
      <td style="text-align:right;">${r.areaHa.toLocaleString('es-CO', { maximumFractionDigits: 1 })} ha</td>
      <td style="text-align:right;">${r.volMaxMm3.toLocaleString('es-CO', { maximumFractionDigits: 2 })}</td>
      <td style="text-align:right;font-weight:700;color:#0369a1;">${r.volUtilMm3.toLocaleString('es-CO', { maximumFractionDigits: 2 })}</td>
      <td style="text-align:right;">${r.cotaMinM}–${r.cotaMaxM} m</td>
      <td style="text-align:right;">${r.qMedM3s} / ${r.qMinM3s} m³/s</td>
      <td style="font-size:10.5px;">${r.notasEstado || r.notasTec || '—'}</td>
    </tr>`).join('');

    const html = `<!DOCTYPE html><html lang="es"><head><meta charset="UTF-8"/>
      <title>Red Regional de Embalses — Antioquia y Sistemas Estratégicos</title>
      <style>
        body{font-family:'Segoe UI',system-ui,sans-serif;margin:18px;color:#0f172a;background:#f1f5f9;}
        .sheet{max-width:1060px;margin:0 auto;background:#fff;padding:22px 26px;border-radius:10px;}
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
        <h1>Red Estratégica de Embalses · Seguridad Hídrica y Energética</h1>
        <div class="sub">Observatorio de Inteligencia HidroTerritorial v6.4 · Fuente: Area_Volumen_Embalses_Antioquia.csv + Embalses_optimizado.geojson · Generado: ${new Date().toLocaleString('es-CO')}</div>
        <div class="kpis">
          <div class="kpi"><span>Embalses registrados</span><strong>${reservoirs.length}</strong></div>
          <div class="kpi"><span>Volumen Útil Total</span><strong>${totUtil.toLocaleString('es-CO', { maximumFractionDigits: 1 })} Mm³</strong></div>
          <div class="kpi"><span>Volumen Máximo Total</span><strong>${totMax.toLocaleString('es-CO', { maximumFractionDigits: 1 })} Mm³</strong></div>
          <div class="kpi"><span>Espejo de Agua Total</span><strong>${totArea.toLocaleString('es-CO', { maximumFractionDigits: 0 })} ha</strong></div>
        </div>
        <table>
          <thead><tr><th>Embalse</th><th style="text-align:right;">Área máx.</th><th style="text-align:right;">Vol. Máx (Mm³)</th><th style="text-align:right;">Vol. Útil (Mm³)</th><th style="text-align:right;">Cota Op.</th><th style="text-align:right;">Qmed / Qmín</th><th>Notas técnicas y rol</th></tr></thead>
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
    const totMax  = reservoirs.reduce((s, x) => s + (x.volMaxMm3 || 0), 0);
    const totArea = reservoirs.reduce((s, x) => s + (x.areaHa || 0), 0);
    const maxUtil = Math.max(1, ...reservoirs.map(r => r.volUtilMm3 || 0));
    const insideSet = new Set(lastBasinMatch.inside.map(x => x.id));

    const sorted = [...reservoirs].sort((a, b) => (b.volUtilMm3 || 0) - (a.volUtilMm3 || 0));
    const barsHtml = sorted.map(r => {
      const pct = Math.max(1.5, (r.volUtilMm3 / maxUtil) * 100);
      const isIn = insideSet.has(r.id);
      return `<div style="display:grid;grid-template-columns:165px 1fr 90px;gap:8px;align-items:center;margin-bottom:5px;font-size:11px;">
        <div style="text-align:right;color:${isIn ? '#34d399' : '#cbd5e1'};font-weight:${isIn ? '700' : '500'};">${r.nombre}${isIn ? ' ★' : ''}</div>
        <div style="background:#0f172a;border-radius:4px;height:12px;overflow:hidden;border:1px solid rgba(56,189,248,0.2);">
          <div style="height:100%;width:${pct.toFixed(1)}%;background:${isIn ? '#10b981' : '#0ea5e9'};"></div>
        </div>
        <div style="color:#7dd3fc;font-weight:700;">${r.volUtilMm3.toLocaleString('es-CO', { maximumFractionDigits: 1 })} Mm³</div>
      </div>`;
    }).join('');

    const rowsHtml = sorted.map(r => {
      const isIn = insideSet.has(r.id);
      return `<tr style="${isIn ? 'background:rgba(16,185,129,0.12);' : ''}">
        <td><strong>${r.nombre}</strong> ${isIn ? '<span style="color:#34d399;font-size:10px;font-weight:700;">[En cuenca]</span>' : ''} ${r.hasPolygon ? '<span style="color:#38bdf8;font-size:9.5px;">⬡</span>' : '<span style="color:#94a3b8;font-size:9.5px;">●</span>'}</td>
        <td style="text-align:right;">${r.areaHa.toLocaleString('es-CO', { maximumFractionDigits: 0 })} ha</td>
        <td style="text-align:right;">${r.volMaxMm3.toLocaleString('es-CO', { maximumFractionDigits: 1 })}</td>
        <td style="text-align:right;color:#7dd3fc;font-weight:700;">${r.volUtilMm3.toLocaleString('es-CO', { maximumFractionDigits: 2 })}</td>
        <td style="text-align:right;white-space:nowrap;">${r.cotaMinM}–${r.cotaMaxM} m</td>
        <td style="text-align:right;white-space:nowrap;">${r.profMedM} m (${r.profMaxM})</td>
        <td style="text-align:right;white-space:nowrap;">${r.qMedM3s} / ${r.qMinM3s}</td>
        <td style="font-size:10.5px;color:#cbd5e1;">${r.notasEstado || r.notasTec || '—'}</td>
      </tr>`;
    }).join('');

    modalEl.innerHTML = `
      <div style="width:min(1120px,96vw);max-height:90vh;overflow-y:auto;background:#0b1426;border:1px solid #38bdf8;border-radius:10px;padding:16px 18px;color:#e2e8f0;box-shadow:0 18px 46px rgba(0,0,0,0.75);">
        <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;border-bottom:1px solid rgba(56,189,248,0.3);padding-bottom:8px;">
          <div>
            <strong style="font-size:14.5px;color:#7dd3fc;">💧 Red Estratégica de Embalses · Seguridad Hídrica y Energética (v6.4)</strong>
            <div style="font-size:11px;color:#94a3b8;">Cuenca activa: <strong style="color:#e2e8f0;">${lastBasinMatch.basinName}</strong> · Polígonos GeoJSON: ${geoFeatures.length} · Registros CSV: ${reservoirs.length}</div>
          </div>
          <div style="display:flex;gap:6px;">
            <button type="button" id="embBtnPdf" class="btn sm" style="border-color:#38bdf8;color:#7dd3fc;">🖨️ Ficha Embalses PDF</button>
            <button type="button" id="embBtnClose" class="btn sm">Cerrar ✕</button>
          </div>
        </div>

        <div style="display:grid;grid-template-columns:repeat(4,1fr);gap:8px;margin-top:10px;">
          <div style="background:#0f172a;border:1px solid rgba(56,189,248,0.28);border-radius:7px;padding:8px 10px;">
            <div style="font-size:10px;color:#94a3b8;text-transform:uppercase;">Vol. Útil Regional</div>
            <div style="font-size:16px;font-weight:700;color:#7dd3fc;">${totUtil.toLocaleString('es-CO', { maximumFractionDigits: 1 })} Mm³</div>
          </div>
          <div style="background:#0f172a;border:1px solid rgba(56,189,248,0.28);border-radius:7px;padding:8px 10px;">
            <div style="font-size:10px;color:#94a3b8;text-transform:uppercase;">Vol. Máximo Regional</div>
            <div style="font-size:16px;font-weight:700;color:#e2e8f0;">${totMax.toLocaleString('es-CO', { maximumFractionDigits: 1 })} Mm³</div>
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
          <div style="font-size:10.5px;color:#94a3b8;text-transform:uppercase;margin-bottom:6px;">Volumen útil por embalse (Mm³ · ★ en cuenca activa)</div>
          ${barsHtml}
        </div>

        <div style="overflow-x:auto;margin-top:10px;">
          <table style="width:100%;border-collapse:collapse;font-size:11.2px;">
            <thead>
              <tr style="background:#0f172a;color:#7dd3fc;font-size:10px;text-transform:uppercase;">
                <th style="padding:6px;text-align:left;">Embalse (⬡ políg. · ● pt)</th>
                <th style="padding:6px;text-align:right;">Área máx.</th>
                <th style="padding:6px;text-align:right;">Vol. Máx</th>
                <th style="padding:6px;text-align:right;">Vol. Útil</th>
                <th style="padding:6px;text-align:right;">Cota Op.</th>
                <th style="padding:6px;text-align:right;">Prof. Med (Máx)</th>
                <th style="padding:6px;text-align:right;">Qmed / Qmín</th>
                <th style="padding:6px;text-align:left;">Rol hídrico / energético</th>
              </tr>
            </thead>
            <tbody>${rowsHtml}</tbody>
          </table>
        </div>
      </div>`;

    modalEl.style.display = 'flex';
    document.getElementById('embBtnClose')?.addEventListener('click', () => { modalEl.style.display = 'none'; });
    document.getElementById('embBtnPdf')?.addEventListener('click', exportRegionalPdf);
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
        <strong style="color:#7dd3fc;font-size:11.3px;">💧 Embalses Estratégicos (v6.4)</strong>
        <button type="button" id="btnOpenEmbalsesModal" class="btn sm" style="padding:2px 7px;font-size:10px;border-color:#38bdf8;color:#7dd3fc;">Red Regional (11)</button>
      </div>
      <div style="display:flex;gap:10px;flex-wrap:wrap;margin-top:5px;font-size:10.5px;">
        <label style="display:inline-flex;align-items:center;gap:4px;cursor:pointer;">
          <input type="checkbox" id="chkShowEmbalses" checked /> Mostrar en mapa
        </label>
        <label style="display:inline-flex;align-items:center;gap:4px;cursor:pointer;">
          <input type="checkbox" id="chkCoupleEmbalses" checked /> Acoplar Vol. Útil real
        </label>
      </div>
      <div id="stiEmbalsesBody" style="margin-top:5px;font-size:10.5px;color:#cbd5e1;">Cargando capa y tabla de embalses...</div>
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
    if (btn && loaded) btn.textContent = `Red Regional (${reservoirs.length})`;
    if (!body) return;
    if (loadError) {
      body.innerHTML = `<span style="color:#fca5a5;">Error al cargar embalses: ${loadError}</span>`;
      return;
    }
    if (!loaded) {
      body.textContent = 'Cargando capa y tabla de embalses...';
      return;
    }
    const totUtil = reservoirs.reduce((s, x) => s + (x.volUtilMm3 || 0), 0);
    if (lastBasinMatch.inside.length) {
      const items = lastBasinMatch.inside.map(r =>
        `<div style="margin-top:3px;padding:3px 6px;background:rgba(15,23,42,0.75);border-left:2px solid #38bdf8;border-radius:3px;">
          <strong style="color:#e0f2fe;">${r.nombre}</strong> · Útil: <strong>${r.volUtilMm3.toLocaleString('es-CO', { maximumFractionDigits: 2 })} Mm³</strong> · Espejo: ${r.areaHa} ha · Qmed: ${r.qMedM3s} m³/s
        </div>`
      ).join('');
      body.innerHTML = `
        <div style="color:#34d399;font-weight:700;">En cuenca: ${lastBasinMatch.inside.length} embalse(s) · ${lastBasinMatch.volUtilMm3.toLocaleString('es-CO', { maximumFractionDigits: 2 })} Mm³ útiles (${lastBasinMatch.areaHa.toLocaleString('es-CO', { maximumFractionDigits: 0 })} ha)</div>
        ${items}
        ${lastBasinMatch.nearby.length ? `<div style="margin-top:4px;color:#a5b4fc;font-size:10px;">Entorno próximo: ${lastBasinMatch.nearby.map(x => `${x.nombre} (${x.volUtilMm3} Mm³)`).join(', ')}</div>` : ''}
      `;
    } else {
      body.innerHTML = `
        <div style="color:#94a3b8;">Sin embalses mayores dentro de esta cuenca.${lastBasinMatch.nearby.length ? ` Próximos: <span style="color:#a5b4fc;">${lastBasinMatch.nearby.map(x => `${x.nombre} (${x.volUtilMm3} Mm³)`).join(', ')}</span>.` : ''}</div>
        <div style="margin-top:2px;color:#7dd3fc;">Sistema regional cargado: ${reservoirs.length} embalses · ${totUtil.toLocaleString('es-CO', { maximumFractionDigits: 0 })} Mm³ útiles.</div>
      `;
    }
  }

  function init() {
    ensurePanelUI();
    setInterval(ensurePanelUI, 2000);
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
'@

$outPath = "C:\Users\coord.restauracion\Desktop\Observatorio_V6.0\sti_embalses.js"
[System.IO.File]::WriteAllText($outPath, $embalsesCode, (New-Object System.Text.UTF8Encoding $false))
Get-Item $outPath | Select-Object Name, Length