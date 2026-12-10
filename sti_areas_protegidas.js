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
    if (_parsed && Array.isArray(_parsed.features) && _parsed.features.length && !_parsed.features[0].properties && _parsed.features[0].attributes) {
      _parsed.features = _parsed.features.map(f => ({
        type: 'Feature',
        properties: f.attributes || {},
        geometry: (f.geometry && Array.isArray(f.geometry.rings))
          ? { type: 'MultiPolygon', coordinates: f.geometry.rings.map(r => [r]) }
          : f.geometry
      }));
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