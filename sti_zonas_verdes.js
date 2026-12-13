/* ============================================================================
   OBSERVATORIO DE VIDA ARTIFICIAL Y SEGURIDAD TERRITORIAL v7.3.1
   Módulo: sti_zonas_verdes.js
   - Consume public.obs_territorio_zonas_verdes(p_geojson, p_area_km2, p_max_features)
     bajo demanda desde Supabase PostGIS (2.082 zonas verdes activas del AMVA;
     excluye los 2 duplicados exactos marcados en Bello).
   - Modo dual:
       1) Vista exclusiva bajo el mapa (data-stiview="zonas_verdes") con mapa
          base opcional (OSM Calles / Satélite Esri / Híbrido) y opacidad.
       2) Checkbox superpuesto (#chkZonasVerdes) en Capas Temáticas Extendidas
          para dibujar sobre Mapa Base, Coberturas, Conservación o Áreas Urbanas.
   - Simbología por DENS_Jerar, filtro temporal acumulado (1948–2016), m²/hab
     dinámico sobre población activa, inspector al clic y modal con Top 10.
   ============================================================================ */
(() => {
  const AMVA_BBOX = [-75.68, 6.13, -75.31, 6.45];
  const MAX_CACHE = 24;
  const MAX_FEATURES = 2200;
  const YEAR_CUTS = [1948, 1970, 1985, 1996, 2006, 2014, 2016];
  const TREE = '🌳';

  const STYLES = {
    Metropolitano: { rgb: '0, 229, 163',  hex: '#00e5a3', stroke: '#a7f3d0', lw: 1.9 },
    Municipal:     { rgb: '16, 185, 129', hex: '#10b981', stroke: '#d1fae5', lw: 1.5 },
    Zonal:         { rgb: '74, 222, 128', hex: '#4ade80', stroke: '#dcfce7', lw: 1.2 },
    Barrial:       { rgb: '163, 230, 53', hex: '#a3e635', stroke: '#ecfccb', lw: 0.9 }
  };
  const ORDER_CLASSES = ['Metropolitano', 'Municipal', 'Zonal', 'Barrial'];
  const EMPTY_META = {
    n_total: 0, n_devueltos: 0, n_duplicados_omitidos: 0,
    area_total_m2: 0, area_total_ha: 0,
    por_dens_jerar: [], por_jerarquia: [], por_anio: [], por_municipio: [], top_parques: []
  };

  const cache = new Map();
  let overlayEnabled = false;
  let activeKey = null;
  let activeTarget = null;
  let activeGeomHint = null;
  let selectedOid = null;
  let yearCutoff = 0;
  let renderCb = null;
  let legendCb = null;
  let legendTimer = null;
  let panelMounted = false;
  let mountAttempts = 0;
  let lastPanelSig = '';
  let lastLegendPop = -1;

  function isExclusiveViewActive() {
    return window._stiActiveView === 'zonas_verdes' || !!document.querySelector('#stiOverlayBar .chip-btn.active[data-stiview="zonas_verdes"]');
  }

  function setCallbacks(onRender, onLegend) {
    if (typeof onRender === 'function') renderCb = onRender;
    if (typeof onLegend === 'function') legendCb = onLegend;
  }

  function triggerRender() {
    if (renderCb) {
      try { renderCb(); } catch (e) { console.warn('[STIZonasVerdes] render:', e); }
    }
  }

  function scheduleLegend() {
    if (legendTimer) return;
    legendTimer = setTimeout(() => {
      legendTimer = null;
      if (legendCb) {
        try { legendCb(); } catch (e) { console.warn('[STIZonasVerdes] legend:', e); }
      }
    }, 0);
  }

  function escHTML(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;')
      .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  function fmtInt(n) {
    return Math.round(Number(n) || 0).toLocaleString('es-CO');
  }

  function fmtNum(n, dec) {
    const v = Number(n);
    if (!Number.isFinite(v)) return '0';
    return v.toLocaleString('es-CO', { minimumFractionDigits: dec, maximumFractionDigits: dec });
  }

  function fmtAreaSmart(m2) {
    const v = Number(m2) || 0;
    if (v >= 10000) return `${fmtNum(v / 10000, 2)} ha`;
    return `${fmtInt(v)} m²`;
  }

  function getActivePop() {
    const p = Number(window._stiLivePop);
    return (Number.isFinite(p) && p > 0) ? p : 0;
  }

  function isValidWGS84(target) {
    const vp = target && target.viewport;
    if (!vp) return false;
    if (![vp.vxMin, vp.vxMax, vp.vyMin, vp.vyMax, vp.spanX, vp.spanY].every(Number.isFinite)) return false;
    if (vp.spanX <= 0 || vp.spanY <= 0) return false;
    if (vp.vxMin < -180 || vp.vxMax > 180 || vp.vyMin < -85.1 || vp.vyMax > 85.1) return false;
    if (vp.vxMin >= 0 && vp.vxMax <= 10.5 && vp.vyMin >= 0 && vp.vyMax <= 5.5) return false;
    return true;
  }

  function getTargetBBox(target) {
    if (Array.isArray(target.bbox) && target.bbox.length >= 4) return target.bbox.map(Number);
    if (Array.isArray(target.rawBounds) && target.rawBounds.length >= 4) return target.rawBounds.map(Number);
    if (Array.isArray(target.bounds) && target.bounds.length >= 4) return target.bounds.map(Number);
    const vp = target.viewport;
    return [vp.vxMin, vp.vyMin, vp.vxMax, vp.vyMax];
  }

  function intersectsAMVA(target) {
    const b = getTargetBBox(target);
    if (!b.every(Number.isFinite)) return true;
    return !(b[2] < AMVA_BBOX[0] || b[0] > AMVA_BBOX[2] || b[3] < AMVA_BBOX[1] || b[1] > AMVA_BBOX[3]);
  }

  function getTargetKey(target) {
    if (!isValidWGS84(target)) return null;
    if (target.nivel && target.codigo && target.codigo !== 'GEOJSON') {
      return `${String(target.nivel).toLowerCase()}|${target.codigo}|${target.area_km2 || ''}`;
    }
    const b = getTargetBBox(target).map(v => (Number.isFinite(v) ? v.toFixed(4) : '0')).join(',');
    return `geo|${target.nombre || 'local'}|${b}`;
  }

  function closeRing(ring) {
    if (!Array.isArray(ring) || ring.length < 3) return null;
    const out = [];
    for (let i = 0; i < ring.length; i++) {
      const pt = ring[i];
      if (!pt || !Number.isFinite(pt[0]) || !Number.isFinite(pt[1])) continue;
      out.push([pt[0], pt[1]]);
    }
    if (out.length < 3) return null;
    const a = out[0], b = out[out.length - 1];
    if (a[0] !== b[0] || a[1] !== b[1]) out.push([a[0], a[1]]);
    return out.length >= 4 ? out : null;
  }

  function extractGeoJSONGeometry(target, geomHint) {
    if (geomHint && geomHint.type && geomHint.coordinates) return geomHint;
    if (target && target.feature && target.feature.geometry && target.feature.geometry.coordinates) {
      return target.feature.geometry;
    }
    if (target && target.geometry && target.geometry.type && target.geometry.coordinates) {
      return target.geometry;
    }
    if (target && Array.isArray(target.polys) && target.polys.length) {
      const mp = [];
      for (const rings of target.polys) {
        if (!Array.isArray(rings)) continue;
        const cleanRings = [];
        for (const r of rings) {
          const cr = closeRing(r);
          if (cr) cleanRings.push(cr);
        }
        if (cleanRings.length) mp.push(cleanRings);
      }
      if (mp.length) return { type: 'MultiPolygon', coordinates: mp };
    }
    return null;
  }

  function normalizeFeatures(rawList) {
    const out = [];
    if (!Array.isArray(rawList)) return out;
    for (const f of rawList) {
      const g = f && f.g;
      if (!g || !Array.isArray(g.coordinates)) continue;
      const polys = g.type === 'Polygon' ? [g.coordinates]
        : (g.type === 'MultiPolygon' ? g.coordinates : []);
      if (!polys.length) continue;
      let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
      for (const poly of polys) {
        if (!Array.isArray(poly) || !poly.length) continue;
        const ext = poly[0];
        for (let i = 0; i < ext.length; i++) {
          const x = ext[i][0], y = ext[i][1];
          if (x < minX) minX = x;
          if (x > maxX) maxX = x;
          if (y < minY) minY = y;
          if (y > maxY) maxY = y;
        }
      }
      if (!Number.isFinite(minX)) continue;
      const dj = STYLES[f.dj] ? f.dj : 'Barrial';
      out.push({
        oid: f.oid,
        n: f.n || 'Zona Verde',
        m: f.m || 'Sin dato',
        b: f.b || '',
        j: f.j || 'Sin dato',
        dj,
        y: (f.y != null && Number.isFinite(Number(f.y))) ? Number(f.y) : null,
        a: Number(f.a) || 0,
        polys,
        bbox: [minX, minY, maxX, maxY],
        cx: (minX + maxX) * 0.5,
        cy: (minY + maxY) * 0.5
      });
    }
    return out;
  }

  function setCache(key, entry) {
    if (cache.has(key)) cache.delete(key);
    else if (cache.size >= MAX_CACHE) {
      const oldest = cache.keys().next().value;
      if (oldest !== undefined) cache.delete(oldest);
    }
    cache.set(key, entry);
  }

  function syncTarget(target, geomHint) {
    const key = getTargetKey(target);
    activeTarget = isValidWGS84(target) ? target : null;
    if (geomHint !== undefined) activeGeomHint = geomHint;
    if (key !== activeKey) {
      activeKey = key;
      selectedOid = null;
      if (geomHint === undefined) activeGeomHint = null;
      const box = document.getElementById('stiInspectBox');
      if (box && box.querySelector('[data-zv-inspect="1"]')) {
        box.innerHTML = 'Haz clic sobre una zona verde en el mapa para inspeccionar su ficha técnica.';
      }
      lastPanelSig = '';
      updatePanelUI();
      if (isExclusiveViewActive()) scheduleLegend();
    } else {
      updatePanelUI();
    }
    return key;
  }

  function ensureForTarget(target, geomHint) {
    const key = syncTarget(target, geomHint);
    if (!key) return null;
    const existing = cache.get(key);
    if (existing && (existing.status === 'ok' || existing.status === 'loading')) return existing;

    if (!intersectsAMVA(target)) {
      const emptyEntry = { status: 'ok', outside: true, meta: EMPTY_META, features: [], error: '' };
      setCache(key, emptyEntry);
      updatePanelUI();
      if (isExclusiveViewActive()) scheduleLegend();
      return emptyEntry;
    }

    const Supa = window.STISupabase;
    const apiKey = Supa && Supa.getApiKey ? Supa.getApiKey() : '';
    if (!Supa || !apiKey) {
      const noKey = { status: 'nokey', outside: false, meta: EMPTY_META, features: [], error: 'Conecta tu llave Supabase para consultar Zonas Verdes AMVA.' };
      updatePanelUI(noKey);
      return noKey;
    }

    const geom = extractGeoJSONGeometry(target, geomHint || activeGeomHint);
    if (!geom) {
      const noGeom = { status: 'err', outside: false, meta: EMPTY_META, features: [], error: 'No se pudo obtener la geometría del territorio activo.' };
      setCache(key, noGeom);
      updatePanelUI();
      return noGeom;
    }

    const entry = { status: 'loading', outside: false, meta: EMPTY_META, features: [], error: '' };
    setCache(key, entry);
    updatePanelUI();

    const headers = { 'apikey': apiKey, 'Content-Type': 'application/json' };
    if (apiKey.startsWith('eyJ')) headers['Authorization'] = `Bearer ${apiKey}`;

    const areaKm2 = Math.max(0.01, Number(target.area_km2) || 50);
    fetch(`${Supa.SUPABASE_URL}/rest/v1/rpc/obs_territorio_zonas_verdes`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ p_geojson: geom, p_area_km2: areaKm2, p_max_features: MAX_FEATURES })
    })
      .then(async res => {
        if (!res.ok) {
          let msg = '';
          try { msg = (await res.json()).message || ''; } catch (_) {}
          throw new Error(`HTTP ${res.status}${msg ? ': ' + msg : ''}`);
        }
        return res.json();
      })
      .then(data => {
        const meta = (data && data.meta) ? data.meta : EMPTY_META;
        const features = normalizeFeatures(data && data.features);
        const done = { status: 'ok', outside: (meta.n_total === 0), meta, features, error: '' };
        setCache(key, done);
        if (activeKey === key) {
          lastPanelSig = '';
          updatePanelUI();
          if (isExclusiveViewActive()) scheduleLegend();
          triggerRender();
        }
      })
      .catch(err => {
        const fail = { status: 'err', outside: false, meta: EMPTY_META, features: [], error: String(err.message || err) };
        setCache(key, fail);
        if (activeKey === key) {
          lastPanelSig = '';
          updatePanelUI();
          if (isExclusiveViewActive()) scheduleLegend();
          triggerRender();
        }
      });

    return entry;
  }

  function getFilteredStats(entry) {
    const counts = { Metropolitano: 0, Municipal: 0, Zonal: 0, Barrial: 0 };
    if (!entry || entry.status !== 'ok') {
      return { list: [], n: 0, areaM2: 0, counts };
    }
    if (!yearCutoff) {
      const areaM2 = Number(entry.meta.area_total_m2) || 0;
      const byD = Array.isArray(entry.meta.por_dens_jerar) ? entry.meta.por_dens_jerar : [];
      for (const row of byD) {
        if (counts[row.clase] !== undefined) counts[row.clase] = Number(row.n) || 0;
      }
      return { list: entry.features, n: Number(entry.meta.n_total) || entry.features.length, areaM2, counts };
    }
    const list = [];
    let areaM2 = 0;
    for (const f of entry.features) {
      if (f.y !== null && f.y <= yearCutoff) {
        list.push(f);
        areaM2 += f.a;
        counts[f.dj] = (counts[f.dj] || 0) + 1;
      }
    }
    return { list, n: list.length, areaM2, counts };
  }

  function applyTerritoryClip(ctx, target, ox, oy, mapW, mapH, Supa) {
    if (Supa && Supa.getActiveBasin && Supa.getActiveBasin() && Supa.clipToBasin) {
      if (Supa.clipToBasin(ctx, ox, oy, mapW, mapH)) return true;
    }
    if (target && Array.isArray(target.polys) && target.polys.length && target.viewport) {
      const vp = target.viewport;
      const toX = lon => ox + ((lon - vp.vxMin) / vp.spanX) * mapW;
      const toY = lat => oy + ((vp.vyMax - lat) / vp.spanY) * mapH;
      ctx.beginPath();
      let traced = 0;
      for (const rings of target.polys) {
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
      if (traced > 0) {
        ctx.clip('evenodd');
        return true;
      }
    }
    return false;
  }

  function drawTerritoryContour(ctx, target, ox, oy, mapW, mapH, Supa) {
    if (Supa && Supa.getActiveBasin && Supa.getActiveBasin() && Supa.renderContour) {
      Supa.renderContour(ctx, ox, oy, mapW, mapH);
      return;
    }
    if (target && Array.isArray(target.polys) && target.polys.length && target.viewport) {
      const vp = target.viewport;
      const toX = lon => ox + ((lon - vp.vxMin) / vp.spanX) * mapW;
      const toY = lat => oy + ((vp.vyMax - lat) / vp.spanY) * mapH;
      ctx.save();
      ctx.beginPath();
      ctx.rect(ox, oy, mapW, mapH);
      ctx.clip();
      ctx.strokeStyle = 'rgba(248, 250, 252, 0.90)';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      for (const rings of target.polys) {
        if (!Array.isArray(rings)) continue;
        for (const ring of rings) {
          if (!ring || ring.length < 3) continue;
          for (let i = 0; i < ring.length; i++) {
            const x = toX(ring[i][0]), y = toY(ring[i][1]);
            if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
          }
          ctx.closePath();
        }
      }
      ctx.stroke();
      ctx.restore();
    }
  }

  function tracePolys(ctx, polys, toX, toY) {
    ctx.beginPath();
    for (let p = 0; p < polys.length; p++) {
      const rings = polys[p];
      if (!Array.isArray(rings)) continue;
      for (let r = 0; r < rings.length; r++) {
        const ring = rings[r];
        if (!ring || ring.length < 3) continue;
        ctx.moveTo(toX(ring[0][0]), toY(ring[0][1]));
        for (let i = 1; i < ring.length; i++) {
          ctx.lineTo(toX(ring[i][0]), toY(ring[i][1]));
        }
        ctx.closePath();
      }
    }
  }

  function paintPolygons(ctx, features, target, ox, oy, mapW, mapH, fillAlpha, Supa, reserveBottom) {
    if (!features.length || !isValidWGS84(target)) return;
    const vp = target.viewport;
    const toX = lon => ox + ((lon - vp.vxMin) / vp.spanX) * mapW;
    const toY = lat => oy + ((vp.vyMax - lat) / vp.spanY) * mapH;
    const fa = Math.max(0.12, Math.min(0.88, fillAlpha));
    let selectedFeat = null;

    ctx.save();
    ctx.beginPath();
    ctx.rect(ox, oy, mapW, Math.max(10, mapH - (reserveBottom || 0)));
    ctx.clip();
    applyTerritoryClip(ctx, target, ox, oy, mapW, mapH, Supa);

    for (let i = 0; i < features.length; i++) {
      const f = features[i];
      if (f.bbox[2] < vp.vxMin || f.bbox[0] > vp.vxMax || f.bbox[3] < vp.vyMin || f.bbox[1] > vp.vyMax) continue;
      if (selectedOid !== null && f.oid === selectedOid) {
        selectedFeat = f;
        continue;
      }
      const st = STYLES[f.dj] || STYLES.Barrial;
      tracePolys(ctx, f.polys, toX, toY);
      ctx.fillStyle = `rgba(${st.rgb}, ${fa.toFixed(2)})`;
      ctx.fill('evenodd');
      ctx.strokeStyle = st.stroke;
      ctx.lineWidth = st.lw;
      ctx.stroke();
    }

    if (selectedFeat) {
      tracePolys(ctx, selectedFeat.polys, toX, toY);
      ctx.fillStyle = 'rgba(250, 204, 21, 0.58)';
      ctx.fill('evenodd');
      ctx.strokeStyle = '#fef08a';
      ctx.lineWidth = 2.6;
      ctx.stroke();
    }
    ctx.restore();
  }

  function drawBanner(ctx, ox, oy, text, accent) {
    ctx.save();
    ctx.font = '600 10.5px system-ui, -apple-system, sans-serif';
    const padX = 9;
    const tw = Math.ceil(ctx.measureText(text).width) + padX * 2;
    const bx = ox + 10, by = oy + 26;
    ctx.fillStyle = 'rgba(6, 13, 26, 0.84)';
    ctx.strokeStyle = accent || 'rgba(52, 211, 153, 0.65)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.rect(bx, by, Math.min(tw, 740), 22);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#e2e8f0';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, bx + padX, by + 11);
    ctx.restore();
  }

  function drawBottomRibbon(ctx, ox, oy, mapW, mapH, items) {
    if (!items.length) return;
    ctx.save();
    ctx.font = '600 9.5px system-ui, -apple-system, sans-serif';
    const padX = 8, gap = 10, bh = 20;
    let bw = padX * 2 - gap;
    for (const it of items) {
      bw += (it.color ? 13 : 0) + ctx.measureText(it.text).width + gap;
    }
    const bx = ox + 8, by = oy + mapH - bh - 6;
    ctx.fillStyle = 'rgba(5, 10, 20, 0.84)';
    ctx.strokeStyle = 'rgba(52, 211, 153, 0.48)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.rect(bx, by, Math.min(bw, mapW - 16), bh);
    ctx.fill();
    ctx.stroke();
    let cx = bx + padX;
    const cy = by + bh / 2;
    ctx.textBaseline = 'middle';
    for (const it of items) {
      if (it.color) {
        ctx.fillStyle = it.color;
        ctx.strokeStyle = it.stroke || '#ecfccb';
        ctx.lineWidth = 1;
        ctx.fillRect(cx, cy - 4, 9, 8);
        ctx.strokeRect(cx, cy - 4, 9, 8);
        cx += 13;
      }
      ctx.fillStyle = it.textColor || '#e2e8f0';
      ctx.fillText(it.text, cx, cy + 0.5);
      cx += ctx.measureText(it.text).width + gap;
    }
    ctx.restore();
  }

  function renderView(ctx, target, ox, oy, mapW, mapH, opts) {
    const Supa = (opts && opts.Supa) || window.STISupabase || null;
    const Basemap = (opts && opts.Basemap) || window.STIBasemap || null;
    const alpha = (opts && Number.isFinite(opts.alpha)) ? opts.alpha : 0.72;
    const geomHint = opts ? opts.geom : undefined;

    ctx.save();
    ctx.fillStyle = '#060d1a';
    ctx.fillRect(ox, oy, mapW, mapH);
    ctx.restore();

    const bmOn = !!(Basemap && Basemap.draw && Basemap.draw(ctx, target, ox, oy, mapW, mapH, { Supa }));

    if (!isValidWGS84(target)) {
      drawBanner(ctx, ox, oy, 'Selecciona una unidad territorial del Valle de Aburrá o sube un GeoJSON WGS84 para ver Zonas Verdes AMVA.', 'rgba(148,163,184,0.6)');
      return 0;
    }

    ctx.save();
    if (applyTerritoryClip(ctx, target, ox, oy, mapW, mapH, Supa)) {
      ctx.fillStyle = bmOn ? `rgba(11, 22, 41, ${(0.08 + 0.34 * alpha).toFixed(2)})` : '#0b1629';
      ctx.fillRect(ox, oy, mapW, mapH);
    }
    ctx.restore();

    const entry = ensureForTarget(target, geomHint);
    const _liveP = getActivePop();
    if (_liveP !== lastLegendPop) {
      lastLegendPop = _liveP;
      const _yrEl = document.getElementById('zvYearSel');
      if (isExclusiveViewActive() && document.activeElement !== _yrEl) scheduleLegend();
    }
    let drawn = 0;

    if (entry && entry.status === 'loading') {
      drawTerritoryContour(ctx, target, ox, oy, mapW, mapH, Supa);
      drawBanner(ctx, ox, oy, 'Consultando zonas verdes AMVA en PostGIS...', 'rgba(56,189,248,0.75)');
    } else if (entry && (entry.status === 'nokey' || entry.status === 'err')) {
      drawTerritoryContour(ctx, target, ox, oy, mapW, mapH, Supa);
      drawBanner(ctx, ox, oy, entry.error, 'rgba(248,113,113,0.75)');
    } else if (entry && entry.status === 'ok') {
      const st = getFilteredStats(entry);
      const fillAlpha = bmOn ? Math.max(0.16, Math.min(0.86, 0.14 + 0.72 * alpha)) : 0.72;
      paintPolygons(ctx, st.list, target, ox, oy, mapW, mapH, fillAlpha, Supa, 0);
      drawn = st.list.length;
      drawTerritoryContour(ctx, target, ox, oy, mapW, mapH, Supa);

      if (entry.meta.n_total === 0) {
        drawBanner(ctx, ox, oy, '0 zonas verdes AMVA en esta unidad (cobertura: 8 mpios. del Valle de Aburrá; sin Caldas ni La Estrella).', 'rgba(251,191,36,0.65)');
      } else {
        const pop = getActivePop();
        const m2Hab = pop > 0 ? ` · ${fmtNum(st.areaM2 / pop, 2)} m²/hab*` : '';
        const yrTag = yearCutoff ? ` (≤ ${yearCutoff})` : '';
        const items = [
          { text: `${fmtInt(st.n)} zonas${yrTag} · ${fmtAreaSmart(st.areaM2)}${m2Hab}`, textColor: '#6ee7b7' }
        ];
        for (const cls of ORDER_CLASSES) {
          if (st.counts[cls] > 0) {
            items.push({ color: STYLES[cls].hex, stroke: STYLES[cls].stroke, text: `${cls} (${fmtInt(st.counts[cls])})` });
          }
        }
        drawBottomRibbon(ctx, ox, oy, mapW, mapH, items);
      }
    }
    return drawn;
  }

  function renderOverlay(ctx, target, ox, oy, mapW, mapH, opts) {
    const geomHint = opts ? opts.geom : undefined;
    syncTarget(target, geomHint);
    if (!overlayEnabled || !isValidWGS84(target)) return 0;
    const Supa = (opts && opts.Supa) || window.STISupabase || null;
    const alpha = (opts && Number.isFinite(opts.alpha)) ? opts.alpha : 0.75;
    const reserveBottom = (opts && Number.isFinite(opts.reserveBottom)) ? opts.reserveBottom : 0;
    const entry = ensureForTarget(target, geomHint);
    if (!entry || entry.status !== 'ok' || !entry.features.length) return 0;
    const st = getFilteredStats(entry);
    paintPolygons(ctx, st.list, target, ox, oy, mapW, mapH, Math.min(0.80, 0.25 + 0.55 * alpha), Supa, reserveBottom);
    return st.list.length;
  }

  function pointInRing(x, y, ring) {
    let inside = false;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const xi = ring[i][0], yi = ring[i][1];
      const xj = ring[j][0], yj = ring[j][1];
      const hit = ((yi > y) !== (yj > y)) && (x < (xj - xi) * (y - yi) / ((yj - yi) || 1e-12) + xi);
      if (hit) inside = !inside;
    }
    return inside;
  }

  function pointInFeature(lon, lat, f) {
    const b = f.bbox;
    if (lon < b[0] || lon > b[2] || lat < b[1] || lat > b[3]) return false;
    for (let p = 0; p < f.polys.length; p++) {
      const rings = f.polys[p];
      if (!rings || !rings.length) continue;
      if (!pointInRing(lon, lat, rings[0])) continue;
      let inHole = false;
      for (let h = 1; h < rings.length; h++) {
        if (pointInRing(lon, lat, rings[h])) { inHole = true; break; }
      }
      if (!inHole) return true;
    }
    return false;
  }

  function showFeatureInInspectBox(f, entry) {
    const box = document.getElementById('stiInspectBox');
    if (!box || !f) return;
    const st = STYLES[f.dj] || STYLES.Barrial;
    const totM2 = Number(entry && entry.meta && entry.meta.area_total_m2) || 0;
    const pct = totM2 > 0 ? (f.a / totM2) * 100 : 0;
    const pop = getActivePop();
    const m2HabTxt = pop > 0 ? ` · Territorio: <strong>${fmtNum(totM2 / pop, 2)} m²/hab*</strong>` : '';
    box.innerHTML =
      `<div data-zv-inspect="1" style="display:flex; align-items:center; gap:6px; flex-wrap:wrap; margin-bottom:3px;">` +
      `<span style="display:inline-block; width:9px; height:9px; border-radius:2px; background:${st.hex}; border:1px solid ${st.stroke};"></span>` +
      `<strong>${escHTML(f.n)}</strong>` +
      `<span style="font-size:0.68rem; padding:1px 5px; border-radius:4px; background:rgba(${st.rgb},0.22); color:${st.stroke};">${escHTML(f.dj)}</span>` +
      `</div>` +
      `<div style="font-size:0.72rem; line-height:1.4; color:#cbd5e1;">` +
      `Área: <strong>${fmtInt(f.a)} m²</strong> (${fmtNum(f.a / 10000, 2)} ha · ${fmtNum(pct, 1)}% del total)` +
      `<br>Municipio: <strong>${escHTML(f.m)}</strong>` + (f.b ? ` · Barrio: ${escHTML(f.b)}` : '') +
      `<br>Jerarquía orig.: ${escHTML(f.j)} · Año: <strong>${f.y || 'Sin dato'}</strong> · OID: ${escHTML(f.oid)}${m2HabTxt}` +
      `</div>`;
  }

  function handleCanvasClick(px, py, target, ox, oy, mapW, mapH, viewName) {
    const isExclusive = (viewName === 'zonas_verdes');
    if (!isExclusive && !overlayEnabled) return false;
    if (px < ox || px > ox + mapW || py < oy || py > oy + mapH) return false;
    if (!isValidWGS84(target)) return false;

    const key = getTargetKey(target);
    const entry = key ? cache.get(key) : null;
    if (!entry || entry.status !== 'ok') return isExclusive;

    const vp = target.viewport;
    const lon = vp.vxMin + ((px - ox) / mapW) * vp.spanX;
    const lat = vp.vyMax - ((py - oy) / mapH) * vp.spanY;
    const list = getFilteredStats(entry).list;

    let hit = null;
    for (let i = list.length - 1; i >= 0; i--) {
      if (pointInFeature(lon, lat, list[i])) {
        hit = list[i];
        break;
      }
    }
    if (!hit && isExclusive && list.length) {
      const tolDeg = (6 / Math.max(1, mapW)) * vp.spanX;
      let bestD2 = tolDeg * tolDeg;
      for (let i = list.length - 1; i >= 0; i--) {
        const f = list[i], b = f.bbox;
        if (lon < b[0] - tolDeg || lon > b[2] + tolDeg || lat < b[1] - tolDeg || lat > b[3] + tolDeg) continue;
        const dx = lon - f.cx, dy = lat - f.cy;
        const d2 = dx * dx + dy * dy;
        if (d2 <= bestD2) { bestD2 = d2; hit = f; }
      }
    }

    if (hit) {
      selectedOid = hit.oid;
      showFeatureInInspectBox(hit, entry);
      triggerRender();
      return true;
    }
    if (isExclusive) {
      if (selectedOid !== null) { selectedOid = null; triggerRender(); }
      return true;
    }
    return false;
  }

  function getLegendHTML(target) {
    const key = getTargetKey(target);
    const entry = key ? cache.get(key) : null;
    const swatches = ORDER_CLASSES.map(cls =>
      `<span class="legend-item"><span class="swatch" style="background:${STYLES[cls].hex}; border:1px solid ${STYLES[cls].stroke};"></span>${cls}</span>`
    ).join('');

    if (!key) {
      return `${swatches}<span style="font-size:0.7rem; color:#94a3b8; margin-left:6px;">Carga una unidad WGS84 del AMVA.</span>`;
    }
    if (!entry || entry.status === 'loading') {
      return `${swatches}<span style="font-size:0.7rem; color:#38bdf8; margin-left:6px;">Consultando PostGIS...</span>`;
    }
    if (entry.status === 'nokey' || entry.status === 'err') {
      return `${swatches}<span style="font-size:0.7rem; color:#fca5a5; margin-left:6px;">${escHTML(entry.error)}</span>`;
    }

    const st = getFilteredStats(entry);
    const pop = getActivePop();
    const m2Hab = (pop > 0 && entry.meta.n_total > 0)
      ? ` · <strong style="color:#6ee7b7;" title="Calculado sobre población activa del simulador (${fmtInt(pop)} hab)">${fmtNum(st.areaM2 / pop, 2)} m²/hab*</strong>`
      : '';
    const optsYr = [`<option value="0"${yearCutoff === 0 ? ' selected' : ''}>Año: Todos</option>`]
      .concat(YEAR_CUTS.map(y => `<option value="${y}"${yearCutoff === y ? ' selected' : ''}>≤ ${y}</option>`)).join('');
    const btnSum = entry.meta.n_total > 0
      ? ` <button type="button" class="btn sm" id="btnZvLegendSummary" style="font-size:0.67rem; padding:1px 6px;">Resumen / Top 10</button>`
      : '';
    const dupNote = entry.meta.n_duplicados_omitidos > 0
      ? ` · ${entry.meta.n_duplicados_omitidos} dup. omit.` : '';

    return `${swatches}` +
      `<span style="font-size:0.7rem; color:#cbd5e1; margin-left:6px; font-family:var(--mono);">` +
      `Total: <strong>${fmtInt(st.n)}</strong> · <strong>${fmtAreaSmart(st.areaM2)}</strong>${m2Hab}${dupNote}</span>` +
      (entry.meta.n_total > 0
        ? ` <select id="zvYearSel" style="font-size:0.7rem; font-weight:600; padding:2px 6px; width:auto; margin-left:6px; background:#0f2922; color:#a7f3d0; border:1px solid rgba(52,211,153,0.75); border-radius:4px; cursor:pointer;" title="Filtrar zonas verdes acumuladas hasta el año de corte">${optsYr}</select>${btnSum}`
        : '') +
      `<span style="font-size:0.66rem; color:#94a3b8; width:100%; display:block; margin-top:2px;">` +
      `Cobertura: 8 mpios. AMVA (sin Caldas ni La Estrella). *m²/hab usa población activa (oficial DANE/Alcaldía cuando la escala tiene serie). Clic en un polígono para inspeccionar.</span>`;
  }

  function bindLegendControls(container) {
    if (!container) return;
    const sel = container.querySelector('#zvYearSel');
    if (sel) {
      sel.addEventListener('change', () => {
        yearCutoff = Number(sel.value) || 0;
        lastPanelSig = '';
        updatePanelUI();
        scheduleLegend();
        triggerRender();
      });
    }
    const btn = container.querySelector('#btnZvLegendSummary');
    if (btn) btn.addEventListener('click', openSummaryModal);
  }

  function renderBars(rows, labelKey, maxVal, colorFn) {
    if (!rows || !rows.length) return '<div style="color:#64748b; font-size:0.74rem;">Sin registros.</div>';
    const den = Math.max(1, maxVal);
    return rows.map(r => {
      const aHa = Number(r.area_ha) || 0;
      const aM2 = Number(r.area_m2) || 0;
      const pct = Math.max(2, Math.round((aM2 / den) * 100));
      const lbl = r[labelKey] == null ? 'Sin dato' : String(r[labelKey]);
      const col = colorFn ? colorFn(lbl) : '#10b981';
      return `<div style="margin-bottom:5px;">` +
        `<div style="display:flex; justify-content:space-between; font-size:0.73rem; color:#e2e8f0; margin-bottom:2px;">` +
        `<span>${escHTML(lbl)} <span style="color:#94a3b8;">(${fmtInt(r.n)})</span></span>` +
        `<span style="font-family:var(--mono); color:#cbd5e1;">${fmtAreaSmart(aM2)}</span>` +
        `</div>` +
        `<div style="height:6px; background:rgba(30,41,59,0.9); border-radius:3px; overflow:hidden;">` +
        `<div style="width:${pct}%; height:100%; background:${col};"></div>` +
        `</div></div>`;
    }).join('');
  }

  function openSummaryModal() {
    if (!activeKey) return;
    const entry = cache.get(activeKey);
    if (!entry || entry.status !== 'ok') return;
    const m = entry.meta;
    const pop = getActivePop();
    const m2Hab = pop > 0 ? fmtNum((Number(m.area_total_m2) || 0) / pop, 2) : 'N/D';
    const tName = (activeTarget && activeTarget.nombre) ? activeTarget.nombre : 'Territorio activo';

    const old = document.getElementById('stiZvModal');
    if (old) old.remove();

    const maxD = Math.max(1, ...(m.por_dens_jerar || []).map(r => Number(r.area_m2) || 0));
    const maxY = Math.max(1, ...(m.por_anio || []).map(r => Number(r.area_m2) || 0));
    const maxM = Math.max(1, ...(m.por_municipio || []).map(r => Number(r.area_m2) || 0));

    const topRows = (m.top_parques || []).map((p, idx) =>
      `<tr data-zvoid="${escHTML(p.objectid)}" style="cursor:pointer; border-bottom:1px solid rgba(51,65,85,0.45);" title="Clic para resaltar en el mapa">` +
      `<td style="padding:4px 6px; color:#94a3b8;">${idx + 1}</td>` +
      `<td style="padding:4px 6px; color:#f1f5f9;">${escHTML(p.nombre)}</td>` +
      `<td style="padding:4px 6px; color:#cbd5e1;">${escHTML(p.municipio)}</td>` +
      `<td style="padding:4px 6px; color:#a7f3d0;">${escHTML(p.dens_jerar)}</td>` +
      `<td style="padding:4px 6px; font-family:var(--mono); color:#94a3b8;">${p.anio || '—'}</td>` +
      `<td style="padding:4px 6px; text-align:right; font-family:var(--mono); color:#6ee7b7;">${fmtAreaSmart(p.area_m2 != null ? p.area_m2 : (Number(p.area_ha) || 0) * 10000)}</td>` +
      `</tr>`
    ).join('');

    const mpioBlock = (m.por_municipio && m.por_municipio.length > 1)
      ? `<div style="margin-top:12px;"><h4 style="margin:0 0 6px; font-size:0.78rem; color:#93c5fd;">Por municipio</h4>` +
        renderBars(m.por_municipio, 'municipio', maxM, () => '#34d399') + `</div>`
      : '';

    const wrap = document.createElement('div');
    wrap.id = 'stiZvModal';
    wrap.style.cssText = 'position:fixed; inset:0; z-index:9999; background:rgba(2,6,23,0.78); display:flex; align-items:center; justify-content:center; padding:16px;';
    wrap.innerHTML =
      `<div style="background:#0b1324; border:1px solid rgba(52,211,153,0.45); border-radius:10px; max-width:680px; width:100%; max-height:86vh; overflow-y:auto; padding:16px 18px; color:#e2e8f0; box-shadow:0 20px 50px rgba(0,0,0,0.6);">` +
      `<div style="display:flex; align-items:center; justify-content:space-between; gap:10px; border-bottom:1px solid rgba(51,65,85,0.6); padding-bottom:8px; margin-bottom:12px;">` +
      `<div><h3 style="margin:0; font-size:0.98rem; color:#6ee7b7;">${TREE} Zonas Verdes AMVA — ${escHTML(tName)}</h3>` +
      `<div style="font-size:0.7rem; color:#94a3b8;">Fuente: public.zonas_verdes_amva (PostGIS · recorte geodésico exacto)</div></div>` +
      `<button type="button" id="stiZvModalClose" class="btn sm" style="padding:3px 9px;">Cerrar</button></div>` +
      `<div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(130px, 1fr)); gap:8px; margin-bottom:14px;">` +
      `<div style="background:rgba(15,23,42,0.85); border:1px solid rgba(51,65,85,0.6); border-radius:7px; padding:8px;"><div style="font-size:0.66rem; color:#94a3b8;">Zonas activas</div><div style="font-size:1.1rem; font-weight:700; font-family:var(--mono); color:#f8fafc;">${fmtInt(m.n_total)}</div></div>` +
      `<div style="background:rgba(15,23,42,0.85); border:1px solid rgba(51,65,85,0.6); border-radius:7px; padding:8px;"><div style="font-size:0.66rem; color:#94a3b8;">Área total</div><div style="font-size:1.1rem; font-weight:700; font-family:var(--mono); color:#6ee7b7;">${fmtNum(m.area_total_ha, 2)} ha</div><div style="font-size:0.64rem; color:#94a3b8; font-family:var(--mono);">${fmtInt(m.area_total_m2)} m²</div></div>` +
      `<div style="background:rgba(15,23,42,0.85); border:1px solid rgba(51,65,85,0.6); border-radius:7px; padding:8px;"><div style="font-size:0.66rem; color:#94a3b8;">Dotación aprox.*</div><div style="font-size:1.1rem; font-weight:700; font-family:var(--mono); color:#a3e635;">${m2Hab} m²/hab</div><div style="font-size:0.64rem; color:#94a3b8;">Pob.: ${pop > 0 ? fmtInt(pop) : 'sin dato'}</div></div>` +
      `<div style="background:rgba(15,23,42,0.85); border:1px solid rgba(51,65,85,0.6); border-radius:7px; padding:8px;"><div style="font-size:0.66rem; color:#94a3b8;">Dup. omitidos</div><div style="font-size:1.1rem; font-weight:700; font-family:var(--mono); color:#cbd5e1;">${fmtInt(m.n_duplicados_omitidos)}</div></div>` +
      `</div>` +
      `<div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(240px, 1fr)); gap:14px;">` +
      `<div><h4 style="margin:0 0 6px; font-size:0.78rem; color:#93c5fd;">Por jerarquía (DENS_Jerar)</h4>` +
      renderBars(m.por_dens_jerar, 'clase', maxD, lbl => (STYLES[lbl] ? STYLES[lbl].hex : '#a3e635')) + `</div>` +
      `<div><h4 style="margin:0 0 6px; font-size:0.78rem; color:#93c5fd;">Por año de registro (1948–2016)</h4>` +
      renderBars(m.por_anio, 'anio', maxY, () => '#38bdf8') + `</div>` +
      `</div>` +
      mpioBlock +
      `<div style="margin-top:14px;"><h4 style="margin:0 0 6px; font-size:0.78rem; color:#93c5fd;">Top 10 zonas verdes (clic para ubicar)</h4>` +
      `<div style="overflow-x:auto;"><table style="width:100%; border-collapse:collapse; font-size:0.72rem;">` +
      `<thead><tr style="border-bottom:1px solid #334155; color:#94a3b8; text-align:left;">` +
      `<th style="padding:4px 6px;">#</th><th style="padding:4px 6px;">Nombre</th><th style="padding:4px 6px;">Municipio</th><th style="padding:4px 6px;">Clase</th><th style="padding:4px 6px;">Año</th><th style="padding:4px 6px; text-align:right;">Área</th>` +
      `</tr></thead><tbody>${topRows}</tbody></table></div></div>` +
      `<div style="margin-top:10px; font-size:0.67rem; color:#94a3b8; line-height:1.35;">` +
      `Cobertura: Medellín, Bello, Itagüí, Girardota, Barbosa, Sabaneta, Envigado y Copacabana (sin datos de Caldas ni La Estrella). ` +
      `*m²/hab usa la población activa del simulador (DANE/Alcaldía cuando la escala tiene serie conectada; si no, estimada desde raster).` +
      `</div></div>`;

    document.body.appendChild(wrap);
    const onEsc = e => { if (e.key === 'Escape') close(); };
    const close = () => {
      document.removeEventListener('keydown', onEsc);
      wrap.remove();
    };
    document.addEventListener('keydown', onEsc);
    wrap.querySelector('#stiZvModalClose').addEventListener('click', close);
    wrap.addEventListener('click', e => { if (e.target === wrap) close(); });
    wrap.querySelectorAll('tr[data-zvoid]').forEach(tr => {
      tr.addEventListener('click', () => {
        const oid = Number(tr.dataset.zvoid);
        const found = entry.features.find(f => f.oid === oid);
        if (found) {
          selectedOid = found.oid;
          if (!overlayEnabled && !isExclusiveViewActive()) {
            overlayEnabled = true;
            const chk = document.getElementById('chkZonasVerdes');
            if (chk) chk.checked = true;
          }
          showFeatureInInspectBox(found, entry);
          triggerRender();
        }
        close();
      });
    });
  }

  function updatePanelUI(overrideEntry) {
    const cnt = document.getElementById('cntZonasVerdes');
    const metaEl = document.getElementById('stiZvPanelMeta');
    const btn = document.getElementById('btnZvPanelSummary');
    if (!cnt && !metaEl) return;

    const entry = overrideEntry || (activeKey ? cache.get(activeKey) : null);
    let cntTxt = '', metaTxt = 'Bajo demanda · 8 mpios. AMVA (PostGIS)', metaCol = '#94a3b8', showBtn = false;

    if (activeKey && !entry) {
      metaTxt = 'Activa para recortar en PostGIS';
    } else if (entry && entry.status === 'loading') {
      cntTxt = '(...)'; metaCol = '#38bdf8'; metaTxt = 'Consultando PostGIS...';
    } else if (entry && (entry.status === 'nokey' || entry.status === 'err')) {
      cntTxt = '(!)'; metaCol = '#fca5a5'; metaTxt = entry.error;
    } else if (entry && entry.status === 'ok') {
      const st = getFilteredStats(entry);
      const pop = getActivePop();
      const m2Hab = (pop > 0 && st.n > 0) ? ` · ${fmtNum(st.areaM2 / pop, 2)} m²/hab*` : '';
      const yr = yearCutoff ? ` (≤${yearCutoff})` : '';
      cntTxt = `(${fmtInt(st.n)})`;
      metaCol = st.n > 0 ? '#a7f3d0' : '#94a3b8';
      metaTxt = st.n > 0 ? `${fmtAreaSmart(st.areaM2)}${m2Hab}${yr}` : 'Sin registros AMVA en esta unidad';
      showBtn = (entry.meta.n_total > 0);
    }

    const yrSel = document.getElementById('zvPanelYearSel');
    const sig = `${cntTxt}|${metaTxt}|${metaCol}|${showBtn}|${yearCutoff}`;
    if (sig === lastPanelSig) return;
    lastPanelSig = sig;
    if (cnt) cnt.textContent = cntTxt;
    if (metaEl) { metaEl.style.color = metaCol; metaEl.textContent = metaTxt; }
    if (btn) btn.style.display = showBtn ? 'inline-block' : 'none';
    if (yrSel) {
      yrSel.style.display = showBtn ? 'inline-block' : 'none';
      yrSel.value = String(yearCutoff);
    }
  }

  function mountPanelControl() {
    if (panelMounted || document.getElementById('stiZonasVerdesRow')) {
      panelMounted = true;
      return true;
    }
    const rBox = document.getElementById('stiRurhSummary');
    const cRef = document.getElementById('cntRurh') || document.getElementById('cntPredios');
    const bmBar = document.getElementById('stiBasemapBar');
    let anchor = rBox || (cRef ? (cRef.closest('div') || cRef.parentElement) : null);
    let compact = false;
    if (!anchor && mountAttempts >= 12 && bmBar) {
      anchor = bmBar;
      compact = true;
    }
    if (!anchor) return false;

    const row = document.createElement('div');
    row.id = 'stiZonasVerdesRow';
    row.style.cssText = compact
      ? 'display:inline-flex; align-items:center; gap:5px; margin-left:6px; font-size:0.7rem; color:#cbd5e1;'
      : 'margin-top:6px; padding:5px 7px; background:rgba(16,185,129,0.08); border:1px solid rgba(52,211,153,0.34); border-radius:6px; font-size:0.72rem; color:#cbd5e1;';
    row.innerHTML = compact
      ? `<label class="slider-inline" title="Superponer zonas verdes públicas AMVA (8 municipios)"><input type="checkbox" id="chkZonasVerdes" /><span>${TREE} Zonas Verdes <strong id="cntZonasVerdes" style="color:#6ee7b7;"></strong></span></label>`
      : `<div style="display:flex; align-items:center; gap:6px;">` +
        `<label style="display:inline-flex; align-items:center; gap:5px; cursor:pointer; margin:0;" title="Superponer zonas verdes públicas AMVA sobre la vista activa">` +
        `<input type="checkbox" id="chkZonasVerdes" />` +
        `<span>${TREE} Zonas Verdes AMVA <strong id="cntZonasVerdes" style="color:#6ee7b7; font-family:var(--mono); font-size:0.7rem;"></strong></span>` +
        `</label>` +
        `<button type="button" class="btn sm" id="btnZvPanelSummary" style="margin-left:auto; font-size:0.65rem; padding:1px 6px; display:none;">Resumen</button>` +
        `</div>` +
        `<div style="display:flex; align-items:center; justify-content:space-between; gap:6px; margin-top:3px;">` +
        `<div id="stiZvPanelMeta" style="font-size:0.66rem; color:#94a3b8; font-family:var(--mono);">Bajo demanda · 8 mpios. AMVA (PostGIS)</div>` +
        `<select id="zvPanelYearSel" style="display:none; font-size:0.65rem; font-weight:600; padding:1px 4px; width:auto; background:#0f2922; color:#a7f3d0; border:1px solid rgba(52,211,153,0.65); border-radius:4px; cursor:pointer;" title="Filtrar zonas verdes acumuladas hasta el año de corte">` +
        `<option value="0">Año: Todos</option>` +
        YEAR_CUTS.map(y => `<option value="${y}">≤ ${y}</option>`).join('') +
        `</select></div>`;

    if (compact) anchor.appendChild(row);
    else anchor.insertAdjacentElement('afterend', row);

    const chk = row.querySelector('#chkZonasVerdes');
    if (chk) {
      chk.checked = overlayEnabled;
      chk.addEventListener('change', () => {
        overlayEnabled = !!chk.checked;
        if (overlayEnabled && activeTarget) ensureForTarget(activeTarget, activeGeomHint);
        lastPanelSig = '';
        updatePanelUI();
        triggerRender();
      });
    }
    const btn = row.querySelector('#btnZvPanelSummary');
    if (btn) btn.addEventListener('click', openSummaryModal);
    const yrSel = row.querySelector('#zvPanelYearSel');
    if (yrSel) {
      yrSel.value = String(yearCutoff);
      yrSel.addEventListener('change', () => {
        yearCutoff = Number(yrSel.value) || 0;
        lastPanelSig = '';
        updatePanelUI();
        scheduleLegend();
        triggerRender();
      });
    }

    panelMounted = true;
    lastPanelSig = '';
    updatePanelUI();
    return true;
  }

  function scheduleMount() {
    if (mountPanelControl()) return;
    const t = setInterval(() => {
      mountAttempts++;
      if (mountPanelControl() || mountAttempts > 15) clearInterval(t);
    }, 300);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', scheduleMount);
  } else {
    scheduleMount();
  }

  window.STIZonasVerdes = {
    setCallbacks,
    isOverlayEnabled: () => overlayEnabled,
    ensureForTarget,
    renderView,
    renderOverlay,
    handleCanvasClick,
    getLegendHTML,
    bindLegendControls,
    openSummaryModal,
    clearCache: () => { cache.clear(); selectedOid = null; lastPanelSig = ''; updatePanelUI(); }
  };
})();
