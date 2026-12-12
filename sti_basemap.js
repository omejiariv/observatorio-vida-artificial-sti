/* ============================================================================
   OBSERVATORIO DE VIDA ARTIFICIAL Y SEGURIDAD TERRITORIAL v7.2.8
   Módulo: sti_basemap.js
   - Capa de fondo cartográfica opcional (OSM Calles / Satélite Esri / Híbrido)
   - Proyecta teselas XYZ Web Mercator (EPSG:3857) sobre el viewport EPSG:4326
     de cuencas IDEAM y GeoJSON locales, con caché LRU y recorte opcional.
   ============================================================================ */
(() => {
  const PROVIDERS = {
    osm: {
      cacheKey: 'osm',
      url: (z, x, y) => `https://tile.openstreetmap.org/${z}/${x}/${y}.png`,
      maxZ: 18,
      veil: 'rgba(5, 10, 20, 0.16)',
      attr: '© OpenStreetMap contributors'
    },
    esri_sat: {
      cacheKey: 'esri_sat',
      url: (z, x, y) => `https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/${z}/${y}/${x}`,
      maxZ: 18,
      veil: 'rgba(5, 10, 20, 0.08)',
      attr: 'Imagery © Esri, Maxar, Earthstar Geographics'
    },
    esri_hyb: {
      cacheKey: 'esri_sat',
      url: (z, x, y) => `https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/${z}/${y}/${x}`,
      refUrl: (z, x, y) => `https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/${z}/${y}/${x}`,
      maxZ: 18,
      veil: 'rgba(5, 10, 20, 0.08)',
      attr: 'Imagery & Labels © Esri'
    }
  };

  const MAX_CACHE = 260;
  const MAX_TILES = 36;
  const RETRY_MS = 30000;

  let mode = 'none';
  let overlayAlpha = 0.70;
  let clipOnly = false;
  let renderCb = null;
  let repaintTimer = null;
  let lastValidGeo = false;
  let lastAttr = '';
  let lastHint = '';
  let uiBound = false;

  const tileCache = new Map();

  function setRenderCallback(fn) {
    if (typeof fn === 'function') renderCb = fn;
  }

  function scheduleRepaint() {
    if (repaintTimer) return;
    repaintTimer = setTimeout(() => {
      repaintTimer = null;
      if (renderCb) {
        try { renderCb(); } catch (e) { console.warn('[STIBasemap] render:', e); }
      }
    }, 65);
  }

  function updateHint(txt) {
    if (txt === lastHint) return;
    lastHint = txt;
    const el = document.getElementById('stiBasemapHint');
    if (el) el.textContent = txt;
  }

  function isValidViewport(ab) {
    const vp = ab && ab.viewport;
    if (!vp) return false;
    if (![vp.vxMin, vp.vxMax, vp.vyMin, vp.vyMax, vp.spanX, vp.spanY].every(Number.isFinite)) return false;
    if (vp.spanX <= 0 || vp.spanY <= 0) return false;
    if (vp.vxMin < -180 || vp.vxMax > 180 || vp.vyMin < -85.1 || vp.vyMax > 85.1) return false;
    if (vp.vxMin >= 0 && vp.vxMax <= 10.5 && vp.vyMin >= 0 && vp.vyMax <= 5.5) return false;
    return true;
  }

  function lonToTileX(lon, z) {
    const n = Math.pow(2, z);
    return Math.max(0, Math.min(n - 1, Math.floor(((lon + 180) / 360) * n)));
  }

  function latToTileY(lat, z) {
    const clamped = Math.max(-85.05112878, Math.min(85.05112878, lat));
    const rad = (clamped * Math.PI) / 180;
    const n = Math.pow(2, z);
    return Math.max(0, Math.min(n - 1, Math.floor(((1 - Math.log(Math.tan(rad) + 1 / Math.cos(rad)) / Math.PI) / 2) * n)));
  }

  function tileToLon(tx, z) {
    return (tx / Math.pow(2, z)) * 360 - 180;
  }

  function tileToLat(ty, z) {
    const n = Math.PI - (2 * Math.PI * ty) / Math.pow(2, z);
    return (180 / Math.PI) * Math.atan(0.5 * (Math.exp(n) - Math.exp(-n)));
  }

  function pickTileGrid(vp, mapW, maxZ) {
    const degPerPx = vp.spanX / Math.max(1, mapW);
    let z = Math.max(5, Math.min(maxZ || 18, Math.ceil(Math.log2(360 / (256 * degPerPx)))));
    while (z > 5) {
      const tx0 = lonToTileX(vp.vxMin, z);
      const tx1 = lonToTileX(vp.vxMax, z);
      const ty0 = latToTileY(vp.vyMax, z);
      const ty1 = latToTileY(vp.vyMin, z);
      if ((tx1 - tx0 + 1) * (ty1 - ty0 + 1) <= MAX_TILES) {
        return { z, tx0, tx1, ty0, ty1 };
      }
      z--;
    }
    return {
      z: 5,
      tx0: lonToTileX(vp.vxMin, 5),
      tx1: lonToTileX(vp.vxMax, 5),
      ty0: latToTileY(vp.vyMax, 5),
      ty1: latToTileY(vp.vyMin, 5)
    };
  }

  function getTileEntry(key, url) {
    const now = Date.now();
    const existing = tileCache.get(key);
    if (existing) {
      if (existing.status === 'err' && (now - existing.ts) < RETRY_MS) return existing;
      if (existing.status === 'ok' || existing.status === 'loading') {
        tileCache.delete(key);
        tileCache.set(key, existing);
        return existing;
      }
    }
    if (tileCache.size >= MAX_CACHE) {
      const oldest = tileCache.keys().next().value;
      if (oldest !== undefined) tileCache.delete(oldest);
    }
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.referrerPolicy = 'strict-origin-when-cross-origin';
    const entry = { status: 'loading', img, ts: now };
    tileCache.set(key, entry);
    img.onload = () => {
      entry.status = 'ok';
      scheduleRepaint();
    };
    img.onerror = () => {
      entry.status = 'err';
      entry.ts = Date.now();
      scheduleRepaint();
    };
    img.src = url;
    return entry;
  }

  function applyTerritoryClip(ctx, ab, ox, oy, mapW, mapH, Supa) {
    if (Supa && Supa.getActiveBasin && Supa.getActiveBasin() && Supa.clipToBasin) {
      if (Supa.clipToBasin(ctx, ox, oy, mapW, mapH)) return true;
    }
    if (ab && Array.isArray(ab.polys) && ab.polys.length && ab.viewport) {
      const vp = ab.viewport;
      const toX = lon => ox + ((lon - vp.vxMin) / vp.spanX) * mapW;
      const toY = lat => oy + ((vp.vyMax - lat) / vp.spanY) * mapH;
      ctx.beginPath();
      let traced = 0;
      for (const rings of ab.polys) {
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

  function drawTileLayer(ctx, layerKey, urlFn, maxZ, ab, ox, oy, mapW, mapH, alpha, Supa) {
    const vp = ab.viewport;
    const g = pickTileGrid(vp, mapW, maxZ);
    const toX = lon => ox + ((lon - vp.vxMin) / vp.spanX) * mapW;
    const toY = lat => oy + ((vp.vyMax - lat) / vp.spanY) * mapH;
    let loading = 0, failed = 0, total = 0;

    ctx.save();
    ctx.beginPath();
    ctx.rect(ox, oy, mapW, mapH);
    ctx.clip();
    if (clipOnly) applyTerritoryClip(ctx, ab, ox, oy, mapW, mapH, Supa);
    ctx.imageSmoothingEnabled = true;
    if (alpha < 1) ctx.globalAlpha = alpha;

    for (let ty = g.ty0; ty <= g.ty1; ty++) {
      const y0 = toY(tileToLat(ty, g.z));
      const y1 = toY(tileToLat(ty + 1, g.z));
      const dh = Math.max(1, (y1 - y0) + 0.6);
      for (let tx = g.tx0; tx <= g.tx1; tx++) {
        total++;
        const key = `${layerKey}/${g.z}/${tx}/${ty}`;
        const entry = getTileEntry(key, urlFn(g.z, tx, ty));
        if (entry.status === 'ok') {
          const x0 = toX(tileToLon(tx, g.z));
          const x1 = toX(tileToLon(tx + 1, g.z));
          const dw = Math.max(1, (x1 - x0) + 0.6);
          try { ctx.drawImage(entry.img, x0, y0, dw, dh); } catch (_) {}
        } else if (entry.status === 'loading') {
          loading++;
        } else {
          failed++;
        }
      }
    }
    ctx.restore();
    return { loading, failed, total, z: g.z };
  }

  function isActive() {
    return mode !== 'none' && !!PROVIDERS[mode];
  }

  function getOverlayAlpha() {
    return overlayAlpha;
  }

  function getMode() {
    return mode;
  }

  function draw(ctx, activeBasin, ox, oy, mapW, mapH, opts) {
    lastValidGeo = false;
    lastAttr = '';
    const prov = PROVIDERS[mode];
    if (!prov || !ctx || !(mapW > 0) || !(mapH > 0)) {
      updateHint('');
      return false;
    }
    if (!isValidViewport(activeBasin)) {
      updateHint('(disponible en territorios WGS84)');
      return false;
    }
    const Supa = (opts && opts.Supa) || window.STISupabase || null;
    const st = drawTileLayer(ctx, prov.cacheKey || mode, prov.url, prov.maxZ, activeBasin, ox, oy, mapW, mapH, 1, Supa);

    if (prov.veil) {
      ctx.save();
      ctx.beginPath();
      ctx.rect(ox, oy, mapW, mapH);
      ctx.clip();
      if (clipOnly) applyTerritoryClip(ctx, activeBasin, ox, oy, mapW, mapH, Supa);
      ctx.fillStyle = prov.veil;
      ctx.fillRect(ox, oy, mapW, mapH);
      ctx.restore();
    }

    lastValidGeo = true;
    lastAttr = prov.attr;
    if (st.loading > 0) updateHint(`Cargando teselas z${st.z} (${st.total - st.loading}/${st.total})...`);
    else if (st.failed === st.total && st.total > 0) updateHint('Sin conexión a teselas');
    else updateHint(`z${st.z}`);
    return true;
  }

  function drawTopOverlay(ctx, activeBasin, ox, oy, mapW, mapH, opts) {
    if (!lastValidGeo || !ctx) return;
    const prov = PROVIDERS[mode];
    if (!prov) return;
    const Supa = (opts && opts.Supa) || window.STISupabase || null;
    if (prov.refUrl && isValidViewport(activeBasin)) {
      drawTileLayer(ctx, 'esri_ref', prov.refUrl, prov.maxZ, activeBasin, ox, oy, mapW, mapH, 0.85, Supa);
    }
    if (!lastAttr) return;
    ctx.save();
    ctx.font = '500 8.5px system-ui, -apple-system, sans-serif';
    const padX = 5;
    const tw = Math.ceil(ctx.measureText(lastAttr).width) + padX * 2;
    const bx = ox + mapW - tw - 6;
    const by = oy + 6;
    ctx.fillStyle = 'rgba(5, 10, 20, 0.72)';
    ctx.fillRect(bx, by, tw, 14);
    ctx.fillStyle = 'rgba(226, 232, 240, 0.88)';
    ctx.fillText(lastAttr, bx + padX, by + 10);
    ctx.restore();
  }

  function bindUI() {
    if (uiBound) return;
    const sel = document.getElementById('stiBasemapSel');
    const rng = document.getElementById('stiBasemapAlpha');
    const val = document.getElementById('stiBasemapAlphaVal');
    const chk = document.getElementById('stiBasemapClip');
    if (!sel) return;
    uiBound = true;

    const syncDisabled = () => {
      const off = sel.value === 'none';
      if (rng) rng.disabled = off;
      if (chk) chk.disabled = off;
      if (off) updateHint('');
    };

    sel.addEventListener('change', () => {
      mode = PROVIDERS[sel.value] ? sel.value : 'none';
      syncDisabled();
      if (renderCb) renderCb();
    });
    if (rng) {
      rng.addEventListener('input', () => {
        const pct = Math.max(0, Math.min(100, Number(rng.value) || 0));
        overlayAlpha = pct / 100;
        if (val) val.textContent = `${pct}%`;
        if (renderCb) renderCb();
      });
    }
    if (chk) {
      chk.addEventListener('change', () => {
        clipOnly = !!chk.checked;
        if (renderCb) renderCb();
      });
    }
    syncDisabled();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', bindUI);
  } else {
    bindUI();
  }

  window.STIBasemap = {
    setRenderCallback,
    isActive,
    getMode,
    getOverlayAlpha,
    draw,
    drawTopOverlay,
    clearCache: () => tileCache.clear()
  };
})();
