/* ============================================================================
   OBSERVATORIO DE VIDA ARTIFICIAL Y SEGURIDAD TERRITORIAL v6.1
   Módulo: sti_areas_protegidas.js — Áreas Protegidas (Escudo Jurídico Real)
   ============================================================================ */
(() => {
  const GEOJSON_URL = 'https://ldunpssoxvifemoyeuac.supabase.co/storage/v1/object/public/geojson/AreasProtegidasSIDAP.json';

  let rawCollection = null;
  let basinFeatures = [];
  let showLayer = true;
  let voluntaryResistancePct = 50; // Resistencia por defecto de predios voluntarios (PSA)
  let legalMask = null;
  let maskCols = 0, maskRows = 0;

  async function ensureLoaded() {
    if (rawCollection) return rawCollection;
    const res = await fetch(GEOJSON_URL, { cache: 'force-cache' });
    if (!res.ok) throw new Error(`HTTP ${res.status} al leer AreasProtegidasSIDAP.json`);
    const _parsed = await res.json();
    // [v7.0.1] Reproyeccion geodesica exacta EPSG:3116 (MAGNA-SIRGAS / Colombia Bogota, GRS80) -> WGS84 (EPSG:4326)
    const _wkid = Number((_parsed && _parsed.spatialReference && (_parsed.spatialReference.latestWkid || _parsed.spatialReference.wkid)) || 0);
    const _A = 6378137.0, _F = 1.0 / 298.257222101;
    const _E2 = 2 * _F - _F * _F, _E4 = _E2 * _E2, _E6 = _E4 * _E2, _EP2 = _E2 / (1 - _E2);
    const _LAT0 = (4 + 35 / 60 + 46.3215 / 3600) * Math.PI / 180;
    const _LON0 = -(74 + 4 / 60 + 39.0285 / 3600) * Math.PI / 180;
    const _C0 = 1 - _E2 / 4 - 3 * _E4 / 64 - 5 * _E6 / 256;
    const _C2 = 3 * _E2 / 8 + 3 * _E4 / 32 + 45 * _E6 / 1024;
    const _C4 = 15 * _E4 / 256 + 45 * _E6 / 1024;
    const _C6 = 35 * _E6 / 3072;
    const _M0 = _A * (_C0 * _LAT0 - _C2 * Math.sin(2 * _LAT0) + _C4 * Math.sin(4 * _LAT0) - _C6 * Math.sin(6 * _LAT0));
    const _E1 = (1 - Math.sqrt(1 - _E2)) / (1 + Math.sqrt(1 - _E2));
    const _E1_2 = _E1 * _E1, _E1_3 = _E1_2 * _E1, _E1_4 = _E1_2 * _E1_2;
    const _R2D = 180 / Math.PI;
    const _epsg3116To4326 = (E, N) => {
      const mu = (_M0 + (N - 1000000.0)) / (_A * _C0);
      const phi1 = mu
        + (1.5 * _E1 - 27 * _E1_3 / 32) * Math.sin(2 * mu)
        + (21 * _E1_2 / 16 - 55 * _E1_4 / 32) * Math.sin(4 * mu)
        + (151 * _E1_3 / 96) * Math.sin(6 * mu)
        + (1097 * _E1_4 / 512) * Math.sin(8 * mu);
      const s1 = Math.sin(phi1), co1 = Math.cos(phi1), t1 = Math.tan(phi1);
      const den = 1 - _E2 * s1 * s1;
      const sqDen = Math.sqrt(den);
      const N1 = _A / sqDen;
      const T1 = t1 * t1, C1 = _EP2 * co1 * co1;
      const R1 = _A * (1 - _E2) / (den * sqDen);
      const D = (E - 1000000.0) / N1;
      const D2 = D * D, D3 = D2 * D, D4 = D2 * D2, D5 = D4 * D, D6 = D3 * D3;
      const lat = phi1 - (N1 * t1 / R1) * (
        D2 / 2
        - (5 + 3 * T1 + 10 * C1 - 4 * C1 * C1 - 9 * _EP2) * D4 / 24
        + (61 + 90 * T1 + 298 * C1 + 45 * T1 * T1 - 252 * _EP2 - 3 * C1 * C1) * D6 / 720
      );
      const lon = _LON0 + (
        D
        - (1 + 2 * T1 + C1) * D3 / 6
        + (5 - 2 * C1 + 28 * T1 - 3 * C1 * C1 + 8 * _EP2 + 24 * T1 * T1) * D5 / 120
      ) / co1;
      return [lon * _R2D, lat * _R2D];
    };
    const _ringAbsArea = r => {
      let s = 0;
      for (let i = 0, n = r.length - 1; i < n; i++) s += r[i][0] * r[i + 1][1] - r[i + 1][0] * r[i][1];
      return Math.abs(s) * 0.5;
    };
    const _is3116Ring = r => _wkid === 3116 || (r && r.length && r[0][0] > 400000 && r[0][0] < 1800000 && r[0][1] > 400000 && r[0][1] < 2000000);
    const _convRing = rawRing => {
      if (!Array.isArray(rawRing) || rawRing.length < 4) return null;
      const proj = _is3116Ring(rawRing);
      const minStepSq = proj ? 144.0 : 0.0;
      const out = [];
      let lx = NaN, ly = NaN;
      let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
      const lastIdx = rawRing.length - 1;
      for (let i = 0; i <= lastIdx; i++) {
        const pt = rawRing[i];
        const x = Number(pt[0]), y = Number(pt[1]);
        if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
        if (minStepSq > 0 && i > 0 && i < lastIdx) {
          const dx = x - lx, dy = y - ly;
          if (dx * dx + dy * dy < minStepSq) continue;
        }
        lx = x; ly = y;
        const c = proj ? _epsg3116To4326(x, y) : [x, y];
        if (c[0] < minX) minX = c[0]; if (c[0] > maxX) maxX = c[0];
        if (c[1] < minY) minY = c[1]; if (c[1] > maxY) maxY = c[1];
        out.push(c);
      }
      if (out.length < 4) return null;
      const f0 = out[0], fL = out[out.length - 1];
      if (f0[0] !== fL[0] || f0[1] !== fL[1]) out.push([f0[0], f0[1]]);
      out._bb = [minX, minY, maxX, maxY];
      return { ring: out, area: _ringAbsArea(rawRing), bb: out._bb };
    };
    const _ringsToMultiPolygon = rings => {
      const items = [];
      for (const r of rings) {
        const it = _convRing(r);
        if (it) items.push(it);
      }
      if (!items.length) return null;
      items.sort((a, b) => b.area - a.area);
      const nodes = [], polys = [];
      for (const it of items) {
        const px = it.ring[0][0], py = it.ring[0][1];
        let parent = null;
        for (let i = nodes.length - 1; i >= 0; i--) {
          const nd = nodes[i], bb = nd.bb;
          if (px < bb[0] || px > bb[2] || py < bb[1] || py > bb[3]) continue;
          if (pointInRing(px, py, nd.ring)) { parent = nd; break; }
        }
        const depth = parent ? parent.depth + 1 : 0;
        if (depth % 2 === 0) {
          const poly = [it.ring];
          polys.push(poly);
          nodes.push({ ring: it.ring, bb: it.bb, depth, poly });
        } else {
          parent.poly.push(it.ring);
          nodes.push({ ring: it.ring, bb: it.bb, depth, poly: parent.poly });
        }
      }
      return { type: 'MultiPolygon', coordinates: polys };
    };
    if (_parsed && Array.isArray(_parsed.features) && _parsed.features.length && !_parsed.features[0].properties && _parsed.features[0].attributes) {
      let _vTotal = 0;
      _parsed.features = _parsed.features
        .map(f => {
          const a = f.attributes || {};
          const geom = (f.geometry && Array.isArray(f.geometry.rings)) ? _ringsToMultiPolygon(f.geometry.rings) : f.geometry;
          if (geom && geom.coordinates) {
            for (const p of geom.coordinates) for (const rg of p) _vTotal += rg.length;
          }
          return {
            type: 'Feature',
            properties: Object.assign({
              nombre: a.NOMBRE || a.nombre || '',
              categoria: a.CATEGORIA || a.categoria || '',
              anio: a.ANIO || a.anio || '',
              nivel_gestion: a.NIVEL_GESTION || a.nivel_gestion || '',
              acto_administrativo: a.ACTO_ADMINISTRATIVO || a.acto_administrativo || ''
            }, a),
            geometry: geom
          };
        })
        .filter(f => f.geometry && f.geometry.coordinates && f.geometry.coordinates.length);
      console.info('[v7.0.1 SIDAP] Reproyectadas', _parsed.features.length, 'areas desde EPSG:' + (_wkid || 3116), 'a WGS84 · vertices optimizados:', _vTotal);
    }
    rawCollection = _parsed;
    console.info('[v6.1 Áreas Protegidas] Cargadas:', (rawCollection.features || []).length,
      'propiedades ejemplo:', rawCollection.features && rawCollection.features[0] ? Object.keys(rawCollection.features[0].properties || {}) : []);
    return rawCollection;
  }

  function featureBBox(geom) {
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    const scan = coords => {
      if (!Array.isArray(coords)) return;
      if (typeof coords[0] === 'number' && typeof coords[1] === 'number') {
        if (coords[0] < minX) minX = coords[0];
        if (coords[0] > maxX) maxX = coords[0];
        if (coords[1] < minY) minY = coords[1];
        if (coords[1] > maxY) maxY = coords[1];
      } else {
        for (const c of coords) scan(c);
      }
    };
    scan(geom && geom.coordinates);
    return [minX, minY, maxX, maxY];
  }

  function pointInRing(x, y, ring) {
    if (ring._bb) {
      const bb = ring._bb;
      if (x < bb[0] || x > bb[2] || y < bb[1] || y > bb[3]) return false;
    }
    let inside = false;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const xi = ring[i][0], yi = ring[i][1];
      const xj = ring[j][0], yj = ring[j][1];
      const intersect = ((yi > y) !== (yj > y)) && (x < (xj - xi) * (y - yi) / ((yj - yi) || 1e-12) + xi);
      if (intersect) inside = !inside;
    }
    return inside;
  }

  function pointInGeometry(lon, lat, geom) {
    if (!geom || !geom.coordinates) return false;
    if (geom.type === 'Polygon') {
      if (!pointInRing(lon, lat, geom.coordinates[0])) return false;
      for (let h = 1; h < geom.coordinates.length; h++) {
        if (pointInRing(lon, lat, geom.coordinates[h])) return false;
      }
      return true;
    }
    if (geom.type === 'MultiPolygon') {
      for (const poly of geom.coordinates) {
        if (pointInRing(lon, lat, poly[0])) {
          let inHole = false;
          for (let h = 1; h < poly.length; h++) {
            if (pointInRing(lon, lat, poly[h])) { inHole = true; break; }
          }
          if (!inHole) return true;
        }
      }
    }
    return false;
  }

  function extractBounds(ab) {
    if (!ab) return null;
    if (Array.isArray(ab.bbox) && ab.bbox.length === 4) {
      return ab.bbox.map(Number);
    }
    const vp = ab.viewport;
    if (vp) {
      if (Array.isArray(vp) && vp.length === 4) return vp.map(Number);
      if (Number.isFinite(Number(vp.vxMin)) && Number.isFinite(Number(vp.spanX)) &&
          Number.isFinite(Number(vp.vyMax)) && Number.isFinite(Number(vp.spanY))) {
        const minX = Number(vp.vxMin);
        const maxX = minX + Number(vp.spanX);
        const maxY = Number(vp.vyMax);
        const minY = maxY - Number(vp.spanY);
        return [minX, minY, maxX, maxY];
      }
      const minX = vp.minLon ?? vp.lonMin ?? vp.minX ?? vp.xMin ?? vp.west ?? vp.lngMin;
      const minY = vp.minLat ?? vp.latMin ?? vp.minY ?? vp.yMin ?? vp.south;
      const maxX = vp.maxLon ?? vp.lonMax ?? vp.maxX ?? vp.xMax ?? vp.east ?? vp.lngMax;
      const maxY = vp.maxLat ?? vp.latMax ?? vp.maxY ?? vp.yMax ?? vp.north;
      if ([minX, minY, maxX, maxY].every(v => Number.isFinite(Number(v)))) {
        return [Number(minX), Number(minY), Number(maxX), Number(maxY)];
      }
    }
    return null;
  }

  let lastMaskKey = '';

  function buildLegalMask(cols, rows, activeBasin) {
    const ab = activeBasin || (window.STISupabase && window.STISupabase.getActiveBasin && window.STISupabase.getActiveBasin());
    const cN = Math.max(1, Number(cols) || 200);
    const rN = Math.max(1, Number(rows) || 100);
    const bounds = extractBounds(ab);
    if (!ab || !bounds || !rawCollection || !Array.isArray(rawCollection.features)) {
      return new Uint8Array(cN * rN);
    }

    const key = `${ab.nivel || ''}_${ab.codigo || ''}_${cN}x${rN}_${bounds.map(v => v.toFixed(4)).join(',')}`;
    if (legalMask && key === lastMaskKey) return legalMask;

    const [bMinX, bMinY, bMaxX, bMaxY] = bounds;
    const spanX = bMaxX - bMinX;
    const spanY = bMaxY - bMinY;
    basinFeatures = rawCollection.features.filter(f => {
      if (!f || !f.geometry) return false;
      const bb = f._bbox || (f._bbox = featureBBox(f.geometry));
      return !(bb[2] < bMinX || bb[0] > bMaxX || bb[3] < bMinY || bb[1] > bMaxY);
    });

    maskCols = cN;
    maskRows = rN;
    legalMask = new Uint8Array(cN * rN);
    lastMaskKey = key;

    if (basinFeatures.length && spanX > 0 && spanY > 0) {
      for (const f of basinFeatures) {
        const bb = f._bbox;
        const c0 = Math.max(0, Math.floor(((bb[0] - bMinX) / spanX) * cN));
        const c1 = Math.min(cN - 1, Math.ceil(((bb[2] - bMinX) / spanX) * cN));
        const r0 = Math.max(0, Math.floor(((bMaxY - bb[3]) / spanY) * rN));
        const r1 = Math.min(rN - 1, Math.ceil(((bMaxY - bb[1]) / spanY) * rN));
        for (let r = r0; r <= r1; r++) {
          const lat = bMaxY - ((r + 0.5) / rN) * spanY;
          for (let c = c0; c <= c1; c++) {
            const idx = r * cN + c;
            if (legalMask[idx]) continue;
            const lon = bMinX + ((c + 0.5) / cN) * spanX;
            if (pointInGeometry(lon, lat, f.geometry)) {
              legalMask[idx] = 1;
            }
          }
        }
      }
    }
    updateUI();
    return legalMask;
  }

  function buildMaskForActiveBasin() {
    const ab = window.STISupabase && window.STISupabase.getActiveBasin && window.STISupabase.getActiveBasin();
    return buildLegalMask(Number(ab && ab.cols) || 200, Number(ab && ab.rows) || 100, ab);
  }

  // Regla exportada para sti_demografia.js: 'block_legal' | 'block_voluntary' | 'allow'
  function evaluateUrbanRule(col, row, isVoluntaryPredioCell) {
    if (legalMask && col >= 0 && col < maskCols && row >= 0 && row < maskRows) {
      if (legalMask[row * maskCols + col] === 1) return 'block_legal';
    }
    if (isVoluntaryPredioCell) {
      const probBlock = Math.max(0, Math.min(1, voluntaryResistancePct / 100));
      return (Math.random() < probBlock) ? 'block_voluntary' : 'allow';
    }
    return 'allow';
  }

  function injectUI() {
    if (document.getElementById('stiAreasProtBox')) return;
    const anchor = document.getElementById('stiHidroPecBox') || document.getElementById('btnOpenGNW');
    if (!anchor || !anchor.parentNode) return;

    const box = document.createElement('div');
    box.id = 'stiAreasProtBox';
    box.style.cssText = 'margin-top:7px; padding:6px 7px; border:1px solid rgba(16,185,129,0.42); border-radius:6px; background:rgba(6,78,59,0.22); font-size:0.70rem;';
    box.innerHTML = `
      <div style="display:flex; justify-content:space-between; align-items:center; color:#34d399; font-weight:700;">
        <span>🛡️ Áreas Protegidas (Escudo Legal · v6.1)</span>
        <label style="font-weight:400; color:#cbd5e1; cursor:pointer;">
          <input type="checkbox" id="stiShowAPChk" checked /> Ver
        </label>
      </div>
      <div id="stiAPStatus" style="color:#a7f3d0; font-size:0.66rem; margin-top:3px;">Cargando AreasProtegidasSIDAP.json...</div>
      <div style="margin-top:5px; padding-top:4px; border-top:1px dashed rgba(52,211,153,0.28);">
        <div style="display:flex; justify-content:space-between; font-size:0.66rem; color:#fde68a;">
          <span>Resistencia de predios voluntarios (fragilidad PSA)</span>
          <strong id="stiVolResVal">50%</strong>
        </div>
        <input type="range" id="stiVolResRange" min="0" max="100" step="10" value="50" style="width:100%; margin:2px 0;" />
        <div style="font-size:0.62rem; color:#94a3b8;">Áreas Protegidas legales bloquean 100% la expansión urbana; predios voluntarios resisten según este umbral.</div>
      </div>
    `;
    anchor.parentNode.insertBefore(box, anchor);

    document.getElementById('stiShowAPChk')?.addEventListener('change', e => {
      showLayer = !!e.target.checked;
      if (window.App && window.App.render) window.App.render();
    });
    document.getElementById('stiVolResRange')?.addEventListener('input', e => {
      voluntaryResistancePct = Number(e.target.value) || 0;
      const v = document.getElementById('stiVolResVal');
      if (v) v.textContent = `${voluntaryResistancePct}%`;
    });
  }

  function updateUI() {
    injectUI();
    const st = document.getElementById('stiAPStatus');
    if (!st) return;
    if (!rawCollection) {
      st.textContent = 'Sin cargar AreasProtegidasSIDAP.json';
      return;
    }
    const protectedCells = legalMask ? legalMask.reduce((a, b) => a + b, 0) : 0;
    const names = basinFeatures
      .map(f => (f.properties && (f.properties.nombre || f.properties.NOMBRE || f.properties.Nombre || f.properties.ap_nombre || f.properties.categoria)) || '')
      .filter(Boolean);
    const uniq = [...new Set(names)].slice(0, 3);
    st.innerHTML = basinFeatures.length
      ? `<strong>${basinFeatures.length} polígonos legales</strong> (${protectedCells} celdas blindadas 100%)${uniq.length ? `<br><span style="color:#cbd5e1;">${uniq.join(' · ')}</span>` : ''}`
      : 'Sin polígonos de Áreas Protegidas interceptando esta cuenca.';
  }

  async function init() {
    injectUI();
    try {
      await ensureLoaded();
      buildMaskForActiveBasin();
    } catch (err) {
      console.warn('[v6.1 Áreas Protegidas]', err);
      const st = document.getElementById('stiAPStatus');
      if (st) st.textContent = `No se pudo cargar GeoJSON: ${err.message}`;
    }

    window.addEventListener('sti:demo-calibrated', () => {
      ensureLoaded().then(buildMaskForActiveBasin).catch(() => {});
    });

    window.STIAreasProtegidas = {
      isVisible: () => showLayer,
      getBasinFeatures: () => basinFeatures,
      getMask: () => ({ mask: legalMask, cols: maskCols, rows: maskRows }),
      buildLegalMask,
      isLegalProtectedCell: (c, r) => Boolean(legalMask && c >= 0 && c < maskCols && r >= 0 && r < maskRows && legalMask[r * maskCols + c] === 1),
      getVoluntaryResistancePct: () => voluntaryResistancePct,
      evaluateUrbanRule,
      refresh: () => ensureLoaded().then(buildMaskForActiveBasin)
    };
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => setTimeout(init, 350));
  } else {
    setTimeout(init, 350);
  }
})();