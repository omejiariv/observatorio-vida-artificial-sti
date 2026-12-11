/* ============================================================================
   OBSERVATORIO DE VIDA ARTIFICIAL Y SEGURIDAD TERRITORIAL v5.7
   Módulo: sti_capas_ext.js
   - Conecta 6 capas reales de Supabase sin modificar sti_engine.js:
       1. zonas_hidrogeologicas (polígonos por potencial hidrogeológico)
       2. suelos (polígonos por clima/paisaje/UCS)
       3. predios (predios de conservación CuencaVerde)
       4. estaciones (estaciones IDEAM / PIRAGUA — clicables)
       5. precipitacion (pluviograma mensual + serie histórica anual por estación)
       6. concesiones_maestras_rurh_raw (puntos top 600 + balance total m³/s)
   ============================================================================ */
(() => {
  let extData = null;
  let lastBox = null;
  let selectedStationId = null;
  const precipCache = Object.create(null);

  const extVis = {
    hidrogeo: false,   // polígono denso: apagado por defecto para no tapar el mapa base
    suelos: false,     // polígono denso: apagado por defecto
    predios: true,     // predios de conservación CuencaVerde: activos por defecto
    estaciones: true,  // estaciones clicables: activas por defecto
    rurh: false        // concesiones RURH: apagado por defecto (resumen siempre visible)
  };

  const MESES = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];

  // ================= PALETAS TEMÁTICAS =================
  function hidrogeoStyle(pot) {
    const p = String(pot || '').toLowerCase();
    if (p.includes('muy alto')) return { fill: 'rgba(2, 132, 199, 0.48)',  stroke: '#38bdf8' };
    if (p.includes('alto'))     return { fill: 'rgba(6, 182, 212, 0.40)',  stroke: '#22d3ee' };
    if (p.includes('medio') || p.includes('moder')) return { fill: 'rgba(234, 179, 8, 0.36)', stroke: '#facc15' };
    if (p.includes('muy bajo')) return { fill: 'rgba(100, 116, 139, 0.32)', stroke: '#94a3b8' };
    if (p.includes('bajo'))     return { fill: 'rgba(249, 115, 22, 0.36)', stroke: '#fb923c' };
    return { fill: 'rgba(148, 163, 184, 0.25)', stroke: '#94a3b8' };
  }

  function sueloStyle(clima, ucs) {
    const c = String(clima || '').toLowerCase();
    if (c.includes('páramo') || c.includes('paramo') || c.includes('muy frío') || c.includes('muy frio'))
      return { fill: 'rgba(139, 92, 246, 0.34)', stroke: '#c4b5fd' };
    if (c.includes('frío') || c.includes('frio'))
      return { fill: 'rgba(59, 130, 246, 0.32)', stroke: '#93c5fd' };
    if (c.includes('templado'))
      return { fill: 'rgba(34, 197, 94, 0.30)', stroke: '#86efac' };
    if (c.includes('cálido') || c.includes('calido'))
      return { fill: 'rgba(245, 158, 11, 0.32)', stroke: '#fcd34d' };
    // Hash estable por UCS si no hay clima
    let h = 0;
    const s = String(ucs || 'X');
    for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) % 360;
    return { fill: `hsla(${h}, 60%, 50%, 0.30)`, stroke: `hsl(${h}, 75%, 72%)` };
  }

  function rurhColor(uso) {
    const u = String(uso || '').toLowerCase();
    if (u.includes('dom') || u.includes('human') || u.includes('acued')) return '#38bdf8';
    if (u.includes('pec') || u.includes('ganad') || u.includes('abrev')) return '#f59e0b';
    if (u.includes('agr') || u.includes('riego')) return '#84cc16';
    if (u.includes('ind') || u.includes('ener') || u.includes('min')) return '#f43f5e';
    return '#c084fc';
  }

  // ================= LLAMADAS RPC DIRECTAS A SUPABASE =================
  async function callRPC(fnName, body) {
    const Supa = window.STISupabase;
    if (!Supa) throw new Error('STISupabase no está disponible.');
    const key = Supa.getApiKey();
    if (!key) throw new Error('Sin llave Supabase activa.');
    const headers = { 'apikey': key, 'Content-Type': 'application/json' };
    if (key.startsWith('eyJ')) headers['Authorization'] = `Bearer ${key}`;
    const res = await fetch(`${Supa.SUPABASE_URL}/rest/v1/rpc/${fnName}`, {
      method: 'POST',
      headers,
      body: JSON.stringify(body || {})
    });
    if (!res.ok) {
      let msg = '';
      try { msg = (await res.json()).message || ''; } catch { /* ignore */ }
      throw new Error(`HTTP ${res.status}${msg ? ': ' + msg : ''}`);
    }
    return res.json();
  }


  // ================= POZOS SUBTERRANEOS REALES RURH (AMVA + CORPOURABA + CORANTIOQUIA) =================
  function geomBbox(geom) {
    let minLon = Infinity, maxLon = -Infinity, minLat = Infinity, maxLat = -Infinity;
    const walk = coords => {
      if (!Array.isArray(coords) || !coords.length) return;
      if (typeof coords[0] === 'number' && typeof coords[1] === 'number') {
        const lo = coords[0], la = coords[1];
        if (lo < minLon) minLon = lo;
        if (lo > maxLon) maxLon = lo;
        if (la < minLat) minLat = la;
        if (la > maxLat) maxLat = la;
        return;
      }
      for (const c of coords) walk(c);
    };
    if (geom) {
      if (geom.type === 'GeometryCollection' && Array.isArray(geom.geometries)) {
        geom.geometries.forEach(g => { if (g && g.coordinates) walk(g.coordinates); });
      } else if (geom.coordinates) {
        walk(geom.coordinates);
      }
    }
    if (!Number.isFinite(minLon)) return null;
    return { minLon, maxLon, minLat, maxLat };
  }

  function isWellActive(w) {
    if (w && w.es_vigente === false) return false;
    const est = String((w && w.estado) || '').toLowerCase();
    return !/(archiv|vencid|inactiv|abandon|sellad)/.test(est);
  }

  function wellAuthColor(aut, active) {
    if (!active) return '#94a3b8';
    const a = String(aut || '').toUpperCase();
    if (a.includes('AMVA')) return '#c084fc';
    if (a.includes('CORPOURABA')) return '#fb923c';
    if (a.includes('CORANTIOQUIA')) return '#38bdf8';
    return '#34d399';
  }

  async function fetchRealWellsForBasin(payload) {
    const empty = { rows: [], resumen: { total: 0, vigentes: 0, q_lps: 0, by_aut: {}, error: null } };
    const Supa = window.STISupabase;
    const key = Supa && Supa.getApiKey ? Supa.getApiKey() : '';
    const geom = payload && payload.feature && payload.feature.geometry;
    if (!Supa || !key || !geom) return empty;

    const bb = geomBbox(geom);
    if (!bb) return empty;
    const pad = 0.002;
    const headers = { 'apikey': key, 'Accept': 'application/json' };
    if (key.startsWith('eyJ')) headers['Authorization'] = `Bearer ${key}`;

    const selectCols = 'autoridad,expediente,estado,es_vigente,usuario,municipio,fuente,uso_principal,q_lps,lon,lat';
    const tables = ['vw_sihcli_rurh_concesiones', 'rurh_concesiones_maestra'];
    let raw = [];
    let lastErr = null;

    for (const tbl of tables) {
      raw = [];
      lastErr = null;
      let okTable = true;
      for (let page = 0; page < 3; page++) {
        const offset = page * 1000;
        const url = `${Supa.SUPABASE_URL}/rest/v1/${tbl}?select=${selectCols}`
          + `&tipo_recurso=ilike.*subterr*`
          + `&lon=gte.${(bb.minLon - pad).toFixed(5)}&lon=lte.${(bb.maxLon + pad).toFixed(5)}`
          + `&lat=gte.${(bb.minLat - pad).toFixed(5)}&lat=lte.${(bb.maxLat + pad).toFixed(5)}`
          + `&order=q_lps.desc&limit=1000&offset=${offset}`;
        try {
          const r = await fetch(url, { headers });
          if (!r.ok) {
            lastErr = `HTTP ${r.status} (${tbl})`;
            okTable = false;
            break;
          }
          const batch = await r.json();
          if (!Array.isArray(batch) || !batch.length) break;
          raw.push(...batch);
          if (batch.length < 1000) break;
        } catch (err) {
          lastErr = String(err && err.message ? err.message : err);
          okTable = false;
          break;
        }
      }
      if (okTable) break;
    }

    const inside = [];
    const by_aut = {};
    let vigentes = 0;
    let q_lps = 0;
    for (const w of raw) {
      const lo = Number(w.lon), la = Number(w.lat);
      if (!Number.isFinite(lo) || !Number.isFinite(la)) continue;
      if (!pointInGeom(lo, la, geom)) continue;
      const act = isWellActive(w);
      const q = Math.max(0, Number(w.q_lps) || 0);
      const aut = String(w.autoridad || 'CAR').toUpperCase();
      inside.push({
        autoridad: aut,
        expediente: w.expediente || '',
        estado: w.estado || 'Vigente',
        es_vigente: act,
        usuario: w.usuario || '',
        municipio: w.municipio || '',
        fuente: w.fuente || 'Subterranea',
        uso_principal: w.uso_principal || 'No especificado',
        q_lps: q,
        lon: lo,
        lat: la
      });
      if (act) {
        vigentes++;
        q_lps += q;
        by_aut[aut] = (by_aut[aut] || 0) + 1;
      }
    }
    return {
      rows: inside,
      resumen: {
        total: inside.length,
        vigentes,
        q_lps: Number(q_lps.toFixed(2)),
        by_aut,
        error: inside.length === 0 ? lastErr : null
      }
    };
  }

  function renderRealWells(ctx, ox, oy, mapW, mapH) {
    const Supa = window.STISupabase;
    const ab = Supa && Supa.getActiveBasin();
    if (!ab || !ab.viewport || !extData || !Array.isArray(extData.pozos_rurh) || !extData.pozos_rurh.length) return;

    const vp = ab.viewport;
    const toX = lon => ox + ((lon - vp.vxMin) / vp.spanX) * mapW;
    const toY = lat => oy + ((vp.vyMax - lat) / vp.spanY) * mapH;

    ctx.save();
    if (Supa.clipToBasin) Supa.clipToBasin(ctx, ox, oy, mapW, mapH);

    for (let pass = 0; pass < 2; pass++) {
      const wantAct = pass === 1;
      for (const w of extData.pozos_rurh) {
        const act = w.es_vigente !== false;
        if (act !== wantAct) continue;
        const x = toX(w.lon), y = toY(w.lat);
        if (x < ox - 4 || x > ox + mapW + 4 || y < oy - 4 || y > oy + mapH + 4) continue;
        const q = Math.max(0, Number(w.q_lps) || 0);
        const rad = act ? (q > 0 ? Math.min(5.6, 2.7 + Math.log10(q + 1) * 1.45) : 2.3) : 1.9;
        ctx.beginPath();
        ctx.arc(x, y, rad, 0, Math.PI * 2);
        ctx.fillStyle = wellAuthColor(w.autoridad, act);
        ctx.globalAlpha = act ? 0.90 : 0.42;
        ctx.fill();
        ctx.globalAlpha = act ? 0.95 : 0.45;
        ctx.strokeStyle = (act && q >= 1.0) ? '#ffffff' : '#090d16';
        ctx.lineWidth = (act && q >= 1.0) ? 1.0 : 0.7;
        ctx.stroke();
      }
    }
    ctx.restore();
  }

  async function fetchExtLayers(payload) {
    if (!payload || !payload.feature || !payload.feature.geometry) {
      extData = null;
      updateExtUI();
      return null;
    }
    const [rpcRes, wellsRes] = await Promise.allSettled([
      callRPC('obs_cuenca_capas_ext', {
        p_geojson: payload.feature.geometry,
        p_area_km2: Number(payload.area_km2) || 50
      }),
      fetchRealWellsForBasin(payload)
    ]);
    if (rpcRes.status === 'rejected') throw rpcRes.reason;
    const res = rpcRes.value;
    if (res && wellsRes.status === 'fulfilled' && wellsRes.value) {
      res.pozos_rurh = wellsRes.value.rows || [];
      res.pozos_rurh_resumen = wellsRes.value.resumen || null;
    }
    if (res && window.STIRurhQA && window.STIRurhQA.applyRurhQAAndEpm) {
      const _ab = (window.STISupabase && window.STISupabase.getActiveBasin) ? window.STISupabase.getActiveBasin() : payload;
      window.STIRurhQA.applyRurhQAAndEpm(res, _ab);
    }
    extData = res || null;
    selectedStationId = null;
    updateExtUI();
    return extData;
  }

  async function fetchStationPrecip(idEstacion) {
    const key = String(idEstacion || '').trim();
    if (!key) return null;
    if (precipCache[key]) return precipCache[key];
    const data = await callRPC('obs_estacion_precipitacion', { p_id_estacion: key });
    precipCache[key] = data;
    return data;
  }

  // ================= GEOMETRÍA AUXILIAR =================
  function traceGeoJSON(ctx, geom, toX, toY) {
    if (!geom) return;
    const drawRing = coords => {
      for (let i = 0; i < coords.length; i++) {
        const x = toX(coords[i][0]), y = toY(coords[i][1]);
        if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      }
      ctx.closePath();
    };
    if (geom.type === 'Polygon') geom.coordinates.forEach(drawRing);
    else if (geom.type === 'MultiPolygon') geom.coordinates.forEach(poly => poly.forEach(drawRing));
    else if (geom.type === 'GeometryCollection' && Array.isArray(geom.geometries)) {
      geom.geometries.forEach(g => traceGeoJSON(ctx, g, toX, toY));
    }
  }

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

  function drawHaloText(ctx, text, x, y, fill, font) {
    ctx.font = font;
    ctx.lineWidth = 2.6;
    ctx.strokeStyle = 'rgba(5, 10, 20, 0.90)';
    ctx.strokeText(text, x, y);
    ctx.fillStyle = fill;
    ctx.fillText(text, x, y);
  }

  // ================= RENDERIZADO DE CAPAS EXTENDIDAS =================
  function renderPolygonsUnder(ctx, ox, oy, mapW, mapH) {
    if (window._stiActiveView === 'conservacion' || window._stiActiveView === 'urbano') return;
    const Supa = window.STISupabase;
    const ab = Supa && Supa.getActiveBasin();
    if (!ab || !ab.viewport || !extData) return;

    const vp = ab.viewport;
    const toX = lon => ox + ((lon - vp.vxMin) / vp.spanX) * mapW;
    const toY = lat => oy + ((vp.vyMax - lat) / vp.spanY) * mapH;

    ctx.save();
    if (Supa.clipToBasin) Supa.clipToBasin(ctx, ox, oy, mapW, mapH);

    // 1. Suelos
    if (extVis.suelos && Array.isArray(extData.suelos)) {
      for (const s of extData.suelos) {
        if (!s.geom) continue;
        const st = sueloStyle(s.clima, s.ucs);
        ctx.beginPath();
        traceGeoJSON(ctx, s.geom, toX, toY);
        ctx.fillStyle = st.fill;
        ctx.fill();
        ctx.strokeStyle = st.stroke;
        ctx.lineWidth = 0.8;
        ctx.stroke();
      }
    }

    // 2. Zonas Hidrogeológicas
    if (extVis.hidrogeo && Array.isArray(extData.zonas_hidrogeologicas)) {
      for (const z of extData.zonas_hidrogeologicas) {
        if (!z.geom) continue;
        const st = hidrogeoStyle(z.potencial);
        ctx.beginPath();
        traceGeoJSON(ctx, z.geom, toX, toY);
        ctx.fillStyle = st.fill;
        ctx.fill();
        ctx.strokeStyle = st.stroke;
        ctx.lineWidth = 0.9;
        ctx.stroke();
      }
    }

    // 3. Predios de Conservación (CuencaVerde)
    if (extVis.predios && Array.isArray(extData.predios)) {
      ctx.beginPath();
      for (const p of extData.predios) {
        if (p.geom) traceGeoJSON(ctx, p.geom, toX, toY);
      }
      ctx.fillStyle = 'rgba(16, 185, 129, 0.38)';
      ctx.fill();
      ctx.strokeStyle = '#34d399';
      ctx.lineWidth = 1.15;
      ctx.stroke();
    }

    ctx.restore();
  }

  function renderPrediosOnly(ctx, ox, oy, mapW, mapH) {
    const Supa = window.STISupabase;
    const ab = Supa && Supa.getActiveBasin && Supa.getActiveBasin();
    if (!ab || !ab.viewport || !extData || !Array.isArray(extData.predios) || !extData.predios.length) return 0;
    const vp = ab.viewport;
    const toX = lon => ox + ((lon - vp.vxMin) / vp.spanX) * mapW;
    const toY = lat => oy + ((vp.vyMax - lat) / vp.spanY) * mapH;
    ctx.save();
    ctx.beginPath();
    ctx.rect(ox, oy, mapW, mapH);
    ctx.clip();
    if (Supa.clipToBasin) Supa.clipToBasin(ctx, ox, oy, mapW, mapH);
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    ctx.beginPath();
    let drawn = 0;
    for (const p of extData.predios) {
      if (p && p.geom) {
        traceGeoJSON(ctx, p.geom, toX, toY);
        drawn++;
      }
    }
    if (drawn > 0) {
      ctx.fillStyle = 'rgba(245, 158, 11, 0.52)';
      ctx.fill('evenodd');
      ctx.strokeStyle = 'rgba(28, 16, 4, 0.86)';
      ctx.lineWidth = 2.1;
      ctx.stroke();
      ctx.strokeStyle = '#fbbf24';
      ctx.lineWidth = 1.25;
      ctx.stroke();
    }
    ctx.restore();
    return drawn;
  }

  function renderPointsOver(ctx, ox, oy, mapW, mapH) {
    if (window._stiActiveView === 'conservacion' || window._stiActiveView === 'urbano') return;
    const Supa = window.STISupabase;
    const ab = Supa && Supa.getActiveBasin();
    if (!ab || !ab.viewport || !extData) return;

    const vp = ab.viewport;
    const toX = lon => ox + ((lon - vp.vxMin) / vp.spanX) * mapW;
    const toY = lat => oy + ((vp.vyMax - lat) / vp.spanY) * mapH;

    ctx.save();

    // 4. Concesiones RURH (Top 600 por caudal)
        if (extVis.rurh && Array.isArray(extData.concesiones_rurh)) {
      for (const c of extData.concesiones_rurh) {
        const x = toX(c.lon), y = toY(c.lat);
        if (x < ox || x > ox + mapW || y < oy || y > oy + mapH) continue;
        const q = Math.max(0, Number(c.q_lps) || 0);
        const rad = Math.min(6.2, Math.max(2.1, 1.8 + Math.log10(q + 1) * 1.35));
        ctx.beginPath();
        ctx.arc(x, y, rad, 0, Math.PI * 2);
        ctx.fillStyle = rurhColor(c.uso);
        ctx.globalAlpha = 0.85;
        ctx.fill();
        ctx.globalAlpha = 1;
        ctx.strokeStyle = '#090d16';
        ctx.lineWidth = 0.8;
        ctx.stroke();
      }
    }

    // 5. Estaciones hidrometeorológicas (triángulo amarillo/cian clicable)
    if (extVis.estaciones && Array.isArray(extData.estaciones)) {
      const showNames = extData.estaciones.length <= 16;
      for (const e of extData.estaciones) {
        const x = toX(e.lon), y = toY(e.lat);
        if (x < ox || x > ox + mapW || y < oy || y > oy + mapH) continue;
        const isSel = selectedStationId && String(e.id) === String(selectedStationId);
        const s = isSel ? 7.0 : 5.2;

        if (isSel) {
          ctx.beginPath();
          ctx.arc(x, y, 10.5, 0, Math.PI * 2);
          ctx.strokeStyle = '#38bdf8';
          ctx.lineWidth = 2;
          ctx.stroke();
        }

        ctx.beginPath();
        ctx.moveTo(x, y - s);
        ctx.lineTo(x + s * 0.92, y + s * 0.72);
        ctx.lineTo(x - s * 0.92, y + s * 0.72);
        ctx.closePath();
        ctx.fillStyle = isSel ? '#38bdf8' : '#fde047';
        ctx.fill();
        ctx.strokeStyle = '#08101e';
        ctx.lineWidth = 1.4;
        ctx.stroke();

        if (showNames || isSel) {
          const shortName = String(e.nombre || e.id).replace(/\s*\[\d+\]\s*$/, '').slice(0, 22);
          drawHaloText(ctx, shortName, x + 7, y + 3, isSel ? '#bae6fd' : '#fef08a', 'bold 8px system-ui');
        }
      }
    }

    ctx.restore();
  }

  // ================= INSPECTOR EXTENDIDO AL CLIC =================
  function inspectExtAt(px, py, ox, oy, mapW, mapH) {
    const Supa = window.STISupabase;
    const ab = Supa && Supa.getActiveBasin();
    if (!ab || !ab.viewport || !extData) return '';

    const vp = ab.viewport;
    const toX = lon => ox + ((lon - vp.vxMin) / vp.spanX) * mapW;
    const toY = lat => oy + ((vp.vyMax - lat) / vp.spanY) * mapH;
    const lon = vp.vxMin + ((px - ox) / mapW) * vp.spanX;
    const lat = vp.vyMax - ((py - oy) / mapH) * vp.spanY;
    const hits = [];

    if (extVis.estaciones && Array.isArray(extData.estaciones)) {
      let best = null, bestD = 12;
      for (const e of extData.estaciones) {
        const d = Math.hypot(toX(e.lon) - px, toY(e.lat) - py);
        if (d < bestD) { bestD = d; best = e; }
      }
      if (best) {
        hits.push(`<br/><span style="color:#fde047;">Estación:</span> <strong>${best.nombre}</strong> (ID ${best.id}${best.altitud ? `, ${Math.round(best.altitud)} m` : ''})`);
      }
    }

    if (Array.isArray(extData.pozos_rurh) && extData.pozos_rurh.length) {
      let bestW = null, bestWD = 9;
      for (const w of extData.pozos_rurh) {
        const d = Math.hypot(toX(w.lon) - px, toY(w.lat) - py);
        if (d < bestWD) { bestWD = d; bestW = w; }
      }
      if (bestW) {
        const qTxt = Number(bestW.q_lps || 0) > 0 ? ` · Q=${Number(bestW.q_lps).toFixed(2)} L/s` : '';
        const expTxt = bestW.expediente ? ` · Exp: ${bestW.expediente}` : '';
        hits.push(`<br/><span style="color:#c084fc;">Pozo RURH (${bestW.autoridad}):</span> <strong>${bestW.usuario || bestW.fuente || 'Captacion subterranea'}</strong> · ${bestW.fuente}${qTxt}${expTxt} · ${bestW.estado}`);
      }
    }

    if (extVis.rurh && Array.isArray(extData.concesiones_rurh)) {
      let best = null, bestD = 9;
      for (const c of extData.concesiones_rurh) {
        const d = Math.hypot(toX(c.lon) - px, toY(c.lat) - py);
        if (d < bestD) { bestD = d; best = c; }
      }
      if (best) {
        hits.push(`<br/><span style="color:#f472b6;">Concesión RURH:</span> <strong>${best.usuario || best.expediente}</strong> · ${best.uso} · Q=${best.q_lps} L/s (${best.autoridad})`);
      }
    }

    if (extVis.predios && Array.isArray(extData.predios)) {
      const hitP = extData.predios.find(p => p.geom && pointInGeom(lon, lat, p.geom));
      if (hitP) {
        const aTxt = hitP.area_ha ? ` · ${Number(hitP.area_ha).toFixed(1)} ha` : '';
        hits.push(`<br/><span style="color:#34d399;">Predio conservación:</span> <strong>${hitP.nombre}</strong> (${hitP.entidad || hitP.municipio}${aTxt})`);
      }
    }

    if (extVis.hidrogeo && Array.isArray(extData.zonas_hidrogeologicas)) {
      const hitZ = extData.zonas_hidrogeologicas.find(z => z.geom && pointInGeom(lon, lat, z.geom));
      if (hitZ) {
        hits.push(`<br/><span style="color:#38bdf8;">Hidrogeología:</span> <strong>${hitZ.unidad}</strong> (${hitZ.sigla}) · Potencial: <strong>${hitZ.potencial}</strong>`);
      }
    }

    if (extVis.suelos && Array.isArray(extData.suelos)) {
      const hitS = extData.suelos.find(s => s.geom && pointInGeom(lon, lat, s.geom));
      if (hitS) {
        hits.push(`<br/><span style="color:#86efac;">Suelo (${hitS.ucs_f || hitS.ucs}):</span> ${hitS.paisaje} · ${hitS.clima} · ${hitS.relieve}`);
      }
    }

    return hits.join('');
  }

  // ================= MODAL INTERACTIVO DE PRECIPITACIÓN POR ESTACIÓN =================
  function ensureStationModal() {
    let modal = document.getElementById('stiStationModal');
    if (modal) return modal;

    const st = document.createElement('style');
    st.textContent = `
      #stiStationModal {
        position: fixed; right: 16px; bottom: 16px; width: min(680px, 94vw);
        background: rgba(7, 14, 28, 0.97); border: 1px solid rgba(56, 189, 248, 0.55);
        border-radius: 10px; box-shadow: 0 18px 42px rgba(0,0,0,0.65);
        z-index: 10050; padding: 12px 14px; color: #e2e8f0; display: none;
        font-family: system-ui, sans-serif;
      }
      #stiStationModal.open { display: block; }
      .sti-st-head { display:flex; align-items:center; justify-content:space-between; gap:8px; margin-bottom:8px; }
      .sti-st-kpis { display:grid; grid-template-columns:repeat(4,1fr); gap:6px; margin-bottom:10px; font-size:0.74rem; }
      .sti-st-kpi { background:rgba(15,23,42,0.85); border:1px solid rgba(148,163,184,0.2); border-radius:6px; padding:5px 7px; }
      .sti-st-kpi span { display:block; color:#94a3b8; font-size:0.68rem; }
      .sti-st-kpi strong { color:#7dd3fc; font-size:0.86rem; }
      .sti-st-charts { display:grid; grid-template-columns:1fr 1.25fr; gap:10px; }
      .sti-st-box { background:#050b16; border:1px solid rgba(148,163,184,0.22); border-radius:6px; padding:6px; }
      .sti-st-box h5 { margin:0 0 4px 0; font-size:0.72rem; color:#bae6fd; font-weight:600; }
      .sti-st-box canvas { width:100%; height:145px; display:block; }
      @media (max-width: 640px) { .sti-st-charts { grid-template-columns: 1fr; } .sti-st-kpis { grid-template-columns:repeat(2,1fr); } }
    `;
    document.head.appendChild(st);

    modal = document.createElement('div');
    modal.id = 'stiStationModal';
    modal.innerHTML = `
      <div class="sti-st-head">
        <div>
          <div id="stiStTitle" style="font-weight:700; font-size:0.9rem; color:#fef08a;">Estación</div>
          <div id="stiStSub" style="font-size:0.73rem; color:#94a3b8;">Consultando serie histórica de precipitación...</div>
        </div>
        <div style="display:flex; gap:6px;">
          <button class="btn sm" id="btnStCsv" disabled>Serie CSV</button>
          <button class="btn sm" id="btnStClose" style="background:#7f1d1d; color:#fecaca;">Cerrar</button>
        </div>
      </div>
      <div class="sti-st-kpis" id="stiStKpis"></div>
      <div class="sti-st-charts">
        <div class="sti-st-box">
          <h5>Régimen Mensual Multianual (media y rango min–max, mm)</h5>
          <canvas id="cvStMonthly" width="280" height="145"></canvas>
        </div>
        <div class="sti-st-box">
          <h5>Serie Histórica Anual (mm/año · años con ≥10 meses)</h5>
          <canvas id="cvStAnnual" width="350" height="145"></canvas>
        </div>
      </div>
    `;
    document.body.appendChild(modal);

    document.getElementById('btnStClose')?.addEventListener('click', () => {
      modal.classList.remove('open');
      selectedStationId = null;
      if (window.App && window.App.render) window.App.render();
    });

    return modal;
  }

  function drawMonthlyChart(canvas, mensual) {
    const ctx = canvas.getContext('2d');
    const w = canvas.width, h = canvas.height;
    ctx.clearRect(0, 0, w, h);
    if (!Array.isArray(mensual) || !mensual.length) {
      ctx.fillStyle = '#94a3b8'; ctx.font = '11px system-ui';
      ctx.fillText('Sin registros mensuales válidos.', 12, h * 0.5);
      return;
    }

    const byMes = new Array(12).fill(null);
    let maxV = 10;
    mensual.forEach(m => {
      if (m.mes >= 1 && m.mes <= 12) {
        byMes[m.mes - 1] = m;
        maxV = Math.max(maxV, Number(m.max_mm) || 0, Number(m.media_mm) || 0);
      }
    });

    const pL = 30, pR = 6, pT = 10, pB = 18;
    const pw = w - pL - pR, ph = h - pT - pB;
    const step = pw / 12;

    ctx.strokeStyle = 'rgba(148,163,184,0.18)';
    ctx.beginPath();
    ctx.moveTo(pL, pT); ctx.lineTo(pL + pw, pT);
    ctx.moveTo(pL, pT + ph * 0.5); ctx.lineTo(pL + pw, pT + ph * 0.5);
    ctx.moveTo(pL, pT + ph); ctx.lineTo(pL + pw, pT + ph);
    ctx.stroke();

    ctx.fillStyle = '#94a3b8'; ctx.font = '8px monospace'; ctx.textAlign = 'right';
    ctx.fillText(Math.round(maxV), pL - 3, pT + 6);
    ctx.fillText(Math.round(maxV * 0.5), pL - 3, pT + ph * 0.5 + 3);
    ctx.fillText('0', pL - 3, pT + ph);

    const yOf = v => pT + ph - (Math.max(0, v) / maxV) * ph;

    for (let i = 0; i < 12; i++) {
      const m = byMes[i];
      const cx = pL + (i + 0.5) * step;
      if (m) {
        // Barra media
        const bw = Math.max(6, step * 0.58);
        const ym = yOf(m.media_mm);
        ctx.fillStyle = '#38bdf8';
        ctx.fillRect(cx - bw * 0.5, ym, bw, pT + ph - ym);

        // Bigote min-max
        ctx.strokeStyle = 'rgba(250, 204, 21, 0.85)';
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.moveTo(cx, yOf(m.max_mm));
        ctx.lineTo(cx, yOf(m.min_mm));
        ctx.stroke();
      }
      ctx.fillStyle = '#cbd5e1'; ctx.font = '7.5px system-ui'; ctx.textAlign = 'center';
      ctx.fillText(MESES[i][0], cx, h - 5);
    }
  }

  function drawAnnualChart(canvas, anual, ppamRef) {
    const ctx = canvas.getContext('2d');
    const w = canvas.width, h = canvas.height;
    ctx.clearRect(0, 0, w, h);
    if (!Array.isArray(anual) || !anual.length) {
      ctx.fillStyle = '#94a3b8'; ctx.font = '11px system-ui';
      ctx.fillText('Sin años completos (≥10 meses) registrados.', 12, h * 0.5);
      return;
    }

    const vals = anual.map(a => Number(a.total_mm) || 0);
    const meanV = vals.reduce((a, b) => a + b, 0) / vals.length;
    const maxV = Math.max(meanV * 1.2, ...vals, Number(ppamRef) || 0, 100);

    const pL = 34, pR = 8, pT = 10, pB = 18;
    const pw = w - pL - pR, ph = h - pT - pB;
    const step = pw / Math.max(1, anual.length);
    const yOf = v => pT + ph - (Math.max(0, v) / maxV) * ph;

    ctx.strokeStyle = 'rgba(148,163,184,0.18)';
    ctx.beginPath();
    ctx.moveTo(pL, pT); ctx.lineTo(pL + pw, pT);
    ctx.moveTo(pL, pT + ph); ctx.lineTo(pL + pw, pT + ph);
    ctx.stroke();

    ctx.fillStyle = '#94a3b8'; ctx.font = '8px monospace'; ctx.textAlign = 'right';
    ctx.fillText(Math.round(maxV), pL - 3, pT + 6);
    ctx.fillText(Math.round(meanV), pL - 3, yOf(meanV) + 3);
    ctx.fillText('0', pL - 3, pT + ph);

    anual.forEach((a, i) => {
      const bx = pL + i * step + 0.6;
      const bw = Math.max(1.8, step - 1.2);
      const y = yOf(a.total_mm);
      const ratio = a.total_mm / Math.max(1, meanV);
      ctx.fillStyle = ratio < 0.85 ? '#f97316' : (ratio > 1.15 ? '#22d3ee' : '#3b82f6');
      ctx.fillRect(bx, y, bw, pT + ph - y);
    });

    // Línea de media multianual
    ctx.strokeStyle = '#fde047';
    ctx.lineWidth = 1.2;
    ctx.setLineDash([4, 3]);
    ctx.beginPath();
    ctx.moveTo(pL, yOf(meanV));
    ctx.lineTo(pL + pw, yOf(meanV));
    ctx.stroke();
    ctx.setLineDash([]);

    // Etiquetas año inicial, medio y final
    ctx.fillStyle = '#cbd5e1'; ctx.font = '8px monospace';
    ctx.textAlign = 'left';
    ctx.fillText(anual[0].anio, pL, h - 5);
    ctx.textAlign = 'center';
    ctx.fillText(anual[Math.floor(anual.length / 2)].anio, pL + pw * 0.5, h - 5);
    ctx.textAlign = 'right';
    ctx.fillText(anual[anual.length - 1].anio, pL + pw, h - 5);
  }

  function exportStationCSV(stObj, data) {
    const lines = ['tipo,periodo,valor_mm,min_mm,max_mm,n_datos'];
    (data.mensual || []).forEach(m => {
      lines.push(`mensual,${MESES[(m.mes || 1) - 1] || m.mes},${m.media_mm},${m.min_mm},${m.max_mm},${m.n_datos}`);
    });
    (data.anual || []).forEach(a => {
      lines.push(`anual,${a.anio},${a.total_mm},,,${a.meses}`);
    });
    const blob = new Blob(['\uFEFF' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `precipitacion_estacion_${stObj.id}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  async function openStationPanel(stObj) {
    if (!stObj) return;
    selectedStationId = stObj.id;
    if (window.App && window.App.render) window.App.render();

    const modal = ensureStationModal();
    const titleEl = document.getElementById('stiStTitle');
    const subEl   = document.getElementById('stiStSub');
    const kpiEl   = document.getElementById('stiStKpis');
    const csvBtn  = document.getElementById('btnStCsv');

    titleEl.textContent = `Estación ${stObj.nombre} [${stObj.id}]`;
    subEl.textContent = `${stObj.municipio || 'Antioquia'}${stObj.altitud ? ` · ${Math.round(stObj.altitud)} m s.n.m.` : ''}${stObj.corriente ? ` · ${stObj.corriente}` : ''} · Cargando serie histórica...`;
    kpiEl.innerHTML = '';
    if (csvBtn) csvBtn.disabled = true;
    modal.classList.add('open');

    try {
      const data = await fetchStationPrecip(stObj.id);
      if (!data || !data.n_registros) {
        subEl.textContent = `Sin registros de precipitación asociados al ID ${stObj.id} en la tabla precipitacion.`;
        drawMonthlyChart(document.getElementById('cvStMonthly'), []);
        drawAnnualChart(document.getElementById('cvStAnnual'), [], 0);
        return;
      }
      subEl.textContent = `${stObj.municipio || ''}${stObj.altitud ? ` · ${Math.round(stObj.altitud)} m` : ''} · Período: ${data.fecha_min || '—'} a ${data.fecha_max || '—'}`;
      kpiEl.innerHTML = `
        <div class="sti-st-kpi"><span>PPAM estimada</span><strong>${Number(data.ppam_est_mm).toLocaleString('es-CO')} mm/a</strong></div>
        <div class="sti-st-kpi"><span>Meses registrados</span><strong>${Number(data.n_registros).toLocaleString('es-CO')}</strong></div>
        <div class="sti-st-kpi"><span>Años completos</span><strong>${(data.anual || []).length}</strong></div>
        <div class="sti-st-kpi"><span>Coordenadas</span><strong>${stObj.lat}, ${stObj.lon}</strong></div>
      `;
      drawMonthlyChart(document.getElementById('cvStMonthly'), data.mensual);
      drawAnnualChart(document.getElementById('cvStAnnual'), data.anual, data.ppam_est_mm);

      if (csvBtn) {
        csvBtn.disabled = false;
        csvBtn.onclick = () => exportStationCSV(stObj, data);
      }
    } catch (err) {
      subEl.textContent = `Error consultando precipitación: ${err.message}`;
    }
  }

  // ================= UI DE CAPAS EXTENDIDAS Y LEYENDA CONTEXTUAL =================
  function updateExtLegend() {
    let box = document.getElementById('stiExtLegend');
    if (!box) {
      const anchor = document.getElementById('stiCtxLegend') || document.getElementById('stiProfileBar') || document.getElementById('stiOverlayBar');
      if (!anchor) return;
      box = document.createElement('div');
      box.id = 'stiExtLegend';
      box.style.cssText = 'display:none; flex-wrap:wrap; align-items:center; gap:5px 10px; margin-top:4px; padding:5px 8px; background:rgba(8,15,28,0.86); border:1px solid rgba(52,211,153,0.32); border-radius:6px; font-size:0.71rem; color:#cbd5e1;';
      anchor.parentNode.insertBefore(box, anchor.nextSibling);
    }

    if (!extData) { box.style.display = 'none'; return; }
    const chips = [];
    const sw = (bg, bd = 'rgba(255,255,255,0.28)') => `<span style="width:10px;height:10px;border-radius:2px;background:${bg};border:1px solid ${bd};display:inline-block;vertical-align:middle;margin-right:3px;"></span>`;

    if (extVis.hidrogeo && extData.meta && extData.meta.n_hidrogeo) {
      chips.push(`<strong style="color:#7dd3fc;">Hidrogeo:</strong> ${sw('#0284c7')}Muy alto ${sw('#06b6d4')}Alto ${sw('#eab308')}Medio ${sw('#f97316')}Bajo`);
    }
    if (extVis.suelos && extData.meta && extData.meta.n_suelos) {
      chips.push(`<strong style="color:#86efac;">Suelos (clima):</strong> ${sw('#8b5cf6')}Páramo/Muy frío ${sw('#3b82f6')}Frío ${sw('#22c55e')}Templado ${sw('#f59e0b')}Cálido`);
    }
    if (extVis.predios && extData.meta && extData.meta.n_predios) {
      chips.push(`<span>${sw('rgba(16,185,129,0.55)', '#34d399')}Predios conservación (${extData.meta.n_predios})</span>`);
    }
    if (extVis.estaciones && extData.meta && extData.meta.n_estaciones) {
      chips.push(`<span><span style="color:#fde047;margin-right:3px;">▲</span>Estaciones (${extData.meta.n_estaciones} · clic para lluvia)</span>`);
    }
    if (extVis.rurh && extData.meta && extData.meta.n_rurh) {
      chips.push(`<strong style="color:#f472b6;">RURH:</strong> ${sw('#38bdf8')}Dom. ${sw('#f59e0b')}Pec. ${sw('#84cc16')}Agr. ${sw('#f43f5e')}Ind.`);
    }

    if (!chips.length) {
      box.style.display = 'none';
      box.innerHTML = '';
    } else {
      box.innerHTML = chips.join(' <span style="color:#475569;">|</span> ');
      box.style.display = 'flex';
    }
  }

  function updateExtUI() {
    const m = (extData && extData.meta) || {};
    const rSum = (extData && extData.rurh_resumen) || {};
    const setC = (id, val) => {
      const el = document.getElementById(id);
      if (el) el.textContent = (extData && val != null) ? `(${val})` : '';
    };
    setC('cntHidrogeo', m.n_hidrogeo);
    setC('cntSuelos', m.n_suelos);
    setC('cntPredios', m.n_predios);
    setC('cntEstaciones', m.n_estaciones);
    setC('cntRurh', m.n_rurh);

    const rBox = document.getElementById('stiRurhSummary');
    if (rBox) {
      if (extData && rSum.total_registros > 0) {
        if (window.STIRurhQA && window.STIRurhQA.applyRurhQAAndEpm) {
          const _ab2 = (window.STISupabase && window.STISupabase.getActiveBasin) ? window.STISupabase.getActiveBasin() : null;
          window.STIRurhQA.applyRurhQAAndEpm(extData, _ab2);
        }
        rBox.style.display = 'block';
        if (window.STIRurhQA && window.STIRurhQA.renderSummaryBoxHTML) {
          rBox.innerHTML = window.STIRurhQA.renderSummaryBoxHTML(rSum);
          window.STIRurhQA.bindSummaryControls();
        } else {
          rBox.innerHTML = `Presión RURH en cuenca: <strong style="color:#f9a8d4;">${Number(rSum.q_total_m3s).toFixed(3)} m³/s</strong> (${Number(rSum.q_total_lps).toLocaleString('es-CO')} L/s · ${Number(rSum.total_registros).toLocaleString('es-CO')} conc.)`;
        }
      } else {
        rBox.style.display = 'none';
      }
    }

    const stSel = document.getElementById('stiEstacionQuickSel');
    if (stSel) {
      const list = (extData && Array.isArray(extData.estaciones)) ? extData.estaciones : [];
      if (!list.length) {
        stSel.style.display = 'none';
        stSel.innerHTML = '';
      } else {
        stSel.style.display = 'block';
        stSel.innerHTML = `<option value="">— Ver lluvia histórica de una estación (${list.length}) —</option>` +
          list.map(e => `<option value="${e.id}">${e.nombre} (${e.municipio || e.id})</option>`).join('');
      }
    }

    updateExtLegend();
  }

  function injectCabinControls() {
    if (document.getElementById('stiExtLayersBox')) return;
    const gnwBtn = document.getElementById('btnOpenGNW');
    if (!gnwBtn || !gnwBtn.parentNode) return;

    const wrap = document.createElement('div');
    wrap.id = 'stiExtLayersBox';
    wrap.style.cssText = 'margin-top:6px; padding-top:6px; border-top:1px solid rgba(52,211,153,0.22); font-size:0.72rem;';
    wrap.innerHTML = `
      <div style="font-size:0.70rem; color:#6ee7b7; font-weight:700; margin-bottom:4px;">Capas Temáticas Extendidas (v7.1)</div>
      <div style="display:grid; grid-template-columns:1fr 1fr; gap:4px;">
        <label class="slider-inline"><input type="checkbox" id="stiLyrPredios" checked /><span>Predios <strong id="cntPredios"></strong></span></label>
        <label class="slider-inline"><input type="checkbox" id="stiLyrEstaciones" checked /><span>Estaciones <strong id="cntEstaciones"></strong></span></label>
        <label class="slider-inline"><input type="checkbox" id="stiLyrHidrogeo" /><span>Z. Hidrogeo <strong id="cntHidrogeo"></strong></span></label>
        <label class="slider-inline"><input type="checkbox" id="stiLyrSuelos" /><span>Suelos <strong id="cntSuelos"></strong></span></label>
        <label class="slider-inline" style="grid-column:span 2;"><input type="checkbox" id="stiLyrRurh" /><span>Concesiones RURH (top 600) <strong id="cntRurh"></strong></span></label>
      </div>
      <div id="stiRurhSummary" style="display:none; margin-top:5px; padding:4px 6px; background:rgba(131,24,67,0.25); border:1px solid rgba(244,114,182,0.35); border-radius:5px; font-size:0.70rem; color:#fbcfe8;"></div>
      <select id="stiEstacionQuickSel" style="display:none; width:100%; margin-top:5px; font-size:0.72rem;"></select>
    `;
    gnwBtn.parentNode.insertBefore(wrap, gnwBtn);

    const bind = (id, key) => {
      document.getElementById(id)?.addEventListener('change', e => {
        extVis[key] = !!e.target.checked;
        updateExtLegend();
        if (window.App && window.App.render) window.App.render();
      });
    };
    bind('stiLyrPredios', 'predios');
    bind('stiLyrEstaciones', 'estaciones');
    bind('stiLyrHidrogeo', 'hidrogeo');
    bind('stiLyrSuelos', 'suelos');
    bind('stiLyrRurh', 'rurh');

    document.getElementById('stiEstacionQuickSel')?.addEventListener('change', e => {
      const id = e.target.value;
      if (!id || !extData || !Array.isArray(extData.estaciones)) return;
      const st = extData.estaciones.find(x => String(x.id) === String(id));
      if (st) openStationPanel(st);
    });
  }

  // ================= ENLACE NO INVASIVO CON STISupabase Y CANVAS =================
  function bindCanvasStationClick(cv) {
    if (!cv || cv.dataset.extStationBound) return;
    cv.dataset.extStationBound = '1';

    cv.addEventListener('click', e => {
      if (!extVis.estaciones || !extData || !Array.isArray(extData.estaciones) || !lastBox) return;
      if (window.STIProfiles && window.STIProfiles.isDrawing && window.STIProfiles.isDrawing()) return;
      const Supa = window.STISupabase;
      const ab = Supa && Supa.getActiveBasin();
      if (!ab || !ab.viewport) return;

      const rect = cv.getBoundingClientRect();
      const px = ((e.clientX - rect.left) / Math.max(1, rect.width)) * lastBox.lw;
      const py = ((e.clientY - rect.top) / Math.max(1, rect.height)) * lastBox.lh;

      const vp = ab.viewport;
      const { ox, oy, mapW, mapH } = lastBox;
      const toX = lon => ox + ((lon - vp.vxMin) / vp.spanX) * mapW;
      const toY = lat => oy + ((vp.vyMax - lat) / vp.spanY) * mapH;

      let best = null, bestD = 12;
      for (const st of extData.estaciones) {
        const d = Math.hypot(toX(st.lon) - px, toY(st.lat) - py);
        if (d < bestD) { bestD = d; best = st; }
      }
      if (best) {
        openStationPanel(best);
      }
    });
  }

  function hookSupabase() {
    const Supa = window.STISupabase;
    if (!Supa || Supa._extHooked) return;
    Supa._extHooked = true;

    const origFetch = Supa.fetchBasinLayers;
    const origRender = Supa.renderOverlayLayers;
    const origInspect = Supa.inspectRealLayerAt;
    const origClear = Supa.clearActiveBasin;

    Supa.fetchBasinLayers = async function(payload) {
      const [baseRes, extRes] = await Promise.allSettled([
        origFetch ? origFetch.call(Supa, payload) : Promise.resolve(null),
        fetchExtLayers(payload)
      ]);
      if (extRes.status === 'rejected') {
        console.warn('[v5.7] Error cargando capas extendidas:', extRes.reason);
      }
      if (window.App && window.App.render) window.App.render();
      if (baseRes.status === 'fulfilled') return baseRes.value;
      throw baseRes.reason;
    };

    Supa.renderOverlayLayers = function(ctx, ox, oy, mapW, mapH) {
      const tf = ctx.getTransform ? ctx.getTransform() : { a: 1, d: 1 };
      lastBox = {
        ox, oy, mapW, mapH,
        lw: ctx.canvas.width / (tf.a || 1),
        lh: ctx.canvas.height / (tf.d || 1)
      };
      bindCanvasStationClick(ctx.canvas);
      renderPolygonsUnder(ctx, ox, oy, mapW, mapH);
      if (origRender) origRender.call(Supa, ctx, ox, oy, mapW, mapH);
      renderPointsOver(ctx, ox, oy, mapW, mapH);
    };

    Supa.inspectRealLayerAt = function(px, py, ox, oy, mapW, mapH) {
      const baseHtml = origInspect ? origInspect.call(Supa, px, py, ox, oy, mapW, mapH) : '';
      const extHtml = inspectExtAt(px, py, ox, oy, mapW, mapH);
      return baseHtml + extHtml;
    };

    Supa.clearActiveBasin = function() {
      extData = null;
      selectedStationId = null;
      const modal = document.getElementById('stiStationModal');
      if (modal) modal.classList.remove('open');
      updateExtUI();
      if (origClear) return origClear.call(Supa);
    };
  }

  function init() {
    hookSupabase();
    injectCabinControls();
    window.STICapasExt = {
    renderPrediosOnly,
    getExtData: () => extData,
    refreshUI: updateExtUI,
      getData: () => extData,
      renderRealWells,
      getRealWellsSummary: () => (extData && extData.pozos_rurh_resumen) ? extData.pozos_rurh_resumen : null,
      getVisibility: () => ({ ...extVis }),
      openStation: openStationPanel,
      refresh: () => {
        const ab = window.STISupabase && window.STISupabase.getActiveBasin();
        if (ab) return fetchExtLayers(ab);
        return Promise.resolve(null);
      }
    };
  }

  // Enganchar el wrapper de inmediato (antes de cualquier clic) y montar UI cuando el DOM esté listo
  hookSupabase();
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => setTimeout(init, 140));
  } else {
    setTimeout(init, 140);
  }
})();