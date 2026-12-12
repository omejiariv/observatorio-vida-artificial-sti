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
              nombre: String(a.NOMBRE || a.nombre || '').replace(/\bde\s+de\b/gi, 'de').replace(/\s+/g, ' ').trim(),
              categoria: a.CATEGORIA || a.categoria || '',
              anio: a.ANIO || a.anio || '',
              nivel_gestion: a.NIVEL_GESTION || a.nivel_gestion || '',
              acto_administrativo: a.ACTO_ADMINISTRATIVO || a.acto_administrativo || ''
            }, a, a.NOMBRE ? { NOMBRE: String(a.NOMBRE).replace(/\bde\s+de\b/gi, 'de').replace(/\s+/g, ' ').trim() } : {}),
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
    const _vp0 = ab.viewport;
    if (_vp0 && Number.isFinite(Number(_vp0.vxMin)) && Number.isFinite(Number(_vp0.spanX)) &&
        Number.isFinite(Number(_vp0.vyMax)) && Number.isFinite(Number(_vp0.spanY)) &&
        Number(_vp0.spanX) > 0 && Number(_vp0.spanY) > 0) {
      const _x0 = Number(_vp0.vxMin), _y1 = Number(_vp0.vyMax);
      return [_x0, _y1 - Number(_vp0.spanY), _x0 + Number(_vp0.spanX), _y1];
    }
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
    const ab = activeBasin || (window.STISupabase && window.STISupabase.getActiveBasin && (window.STISupabase.getActiveBasin() || window._stiCustomGeoContext));
    const cN = Math.max(1, Number(cols) || 200);
    const rN = Math.max(1, Number(rows) || 100);
    const bounds = extractBounds(ab);
    if (!ab || !bounds || !rawCollection || !Array.isArray(rawCollection.features)) {
      return new Uint8Array(cN * rN);
    }

    const key = `${ab.nivel || ''}_${ab.codigo || ''}_${cN}x${rN}_${bounds.map(v => v.toFixed(4)).join(',')}_${ab.insideMask ? 'm1' : 'm0'}`;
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
    const ab = window.STISupabase && window.STISupabase.getActiveBasin && (window.STISupabase.getActiveBasin() || window._stiCustomGeoContext);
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

  // ================= [v7.0.2] RENDERIZADO VECTORIAL SIDAP SOBRE CANVAS =================
  const _hatchCache = new Map();
  let _labelCacheKey = '';
  const _labelCache = new Map();

  function _getCategoryStyle(props, cleanMode) {
    const cat = String((props && (props.categoria || props.CATEGORIA || props.tipo)) || '').toLowerCase();
    if (/p[aá]ramo/.test(cat)) {
      return cleanMode
        ? { stroke: 'rgba(125,211,252,0.80)', fill: 'rgba(56,189,248,0.34)', hatch: null, label: '#bae6fd' }
        : { stroke: '#38bdf8', fill: 'rgba(56,189,248,0.18)', hatch: 'rgba(186,230,253,0.45)', label: '#bae6fd' };
    }
    if (/reserva\s+forestal/.test(cat)) {
      return cleanMode
        ? { stroke: 'rgba(134,239,172,0.70)', fill: 'rgba(34,197,94,0.28)', hatch: null, label: '#bbf7d0' }
        : { stroke: '#4ade80', fill: 'rgba(34,197,94,0.16)', hatch: 'rgba(187,247,208,0.42)', label: '#bbf7d0' };
    }
    if (/parque\s+natural|recreaci[oó]n|ecol[oó]gico/.test(cat)) {
      return cleanMode
        ? { stroke: 'rgba(94,234,212,0.75)', fill: 'rgba(20,184,166,0.32)', hatch: null, label: '#99f6e4' }
        : { stroke: '#2dd4bf', fill: 'rgba(20,184,166,0.20)', hatch: 'rgba(153,246,228,0.45)', label: '#99f6e4' };
    }
    if (/iniciativa|amortiguamiento/.test(cat)) {
      return cleanMode
        ? { stroke: 'rgba(190,242,100,0.65)', fill: 'rgba(132,204,22,0.22)', hatch: null, label: '#d9f99d' }
        : { stroke: '#a3e635', fill: 'rgba(132,204,22,0.14)', hatch: 'rgba(217,249,157,0.40)', label: '#d9f99d' };
    }
    return cleanMode
      ? { stroke: 'rgba(52,211,153,0.68)', fill: 'rgba(16,185,129,0.27)', hatch: null, label: '#a7f3d0' }
      : { stroke: '#10f5a8', fill: 'rgba(16,185,129,0.16)', hatch: 'rgba(110,231,183,0.42)', label: '#a7f3d0' };
  }

  function _getHatchPattern(ctx, color) {
    if (_hatchCache.has(color)) return _hatchCache.get(color);
    const tile = document.createElement('canvas');
    tile.width = 15;
    tile.height = 15;
    const tctx = tile.getContext('2d');
    if (!tctx) return null;
    tctx.strokeStyle = 'rgba(2, 24, 20, 0.42)';
    tctx.lineWidth = 1.4;
    tctx.beginPath();
    tctx.moveTo(-3, 15); tctx.lineTo(15, -3);
    tctx.moveTo(3, 21);  tctx.lineTo(21, 3);
    tctx.stroke();
    tctx.strokeStyle = color;
    tctx.lineWidth = 0.85;
    tctx.beginPath();
    tctx.moveTo(-3, 15); tctx.lineTo(15, -3);
    tctx.moveTo(3, 21);  tctx.lineTo(21, 3);
    tctx.stroke();
    const pat = ctx.createPattern(tile, 'repeat');
    if (pat) _hatchCache.set(color, pat);
    return pat;
  }

  function _traceGeomPath(ctx, geom, toX, toY) {
    if (!geom) return 0;
    if (geom.type === 'Feature') return _traceGeomPath(ctx, geom.geometry, toX, toY);
    if (geom.type === 'FeatureCollection' && Array.isArray(geom.features)) {
      let n = 0;
      for (const ft of geom.features) n += _traceGeomPath(ctx, ft, toX, toY);
      return n;
    }
    const polys = geom.type === 'Polygon' ? [geom.coordinates]
      : (geom.type === 'MultiPolygon' ? geom.coordinates : []);
    let ringsDrawn = 0;
    for (const poly of polys) {
      if (!Array.isArray(poly)) continue;
      for (const ring of poly) {
        if (!Array.isArray(ring) || ring.length < 3) continue;
        ctx.moveTo(toX(ring[0][0]), toY(ring[0][1]));
        for (let i = 1; i < ring.length; i++) {
          ctx.lineTo(toX(ring[i][0]), toY(ring[i][1]));
        }
        ctx.closePath();
        ringsDrawn++;
      }
    }
    return ringsDrawn;
  }

  function _clipToBasin(ctx, ab, toX, toY, ox, oy, mapW, mapH) {
    ctx.beginPath();
    ctx.rect(ox, oy, mapW, mapH);
    ctx.clip();
    if (!ab) return;
    if (window.STISupabase && window.STISupabase.clipToBasin && window.STISupabase.clipToBasin(ctx, ox, oy, mapW, mapH)) {
      return;
    }
    if (Array.isArray(ab.polys) && ab.polys.length) {
      ctx.beginPath();
      let n = 0;
      for (const rings of ab.polys) {
        if (!Array.isArray(rings)) continue;
        for (const ring of rings) {
          if (!ring || ring.length < 3) continue;
          ctx.moveTo(toX(ring[0][0]), toY(ring[0][1]));
          for (let i = 1; i < ring.length; i++) ctx.lineTo(toX(ring[i][0]), toY(ring[i][1]));
          ctx.closePath();
          n++;
        }
      }
      if (n > 0) { ctx.clip('evenodd'); return; }
    }
    const rawG = ab.geometry || ab.geom || ab.boundary || ab.contour ||
      (ab.feature && ab.feature.geometry) || ab.geojson || null;
    if (!rawG) return;
    ctx.beginPath();
    if (_traceGeomPath(ctx, rawG, toX, toY) > 0) ctx.clip('evenodd');
  }

  function _findLabelPoint(f, fid, visMinX, visMinY, visMaxX, visMaxY) {
    if (_labelCacheKey !== lastMaskKey) {
      _labelCacheKey = lastMaskKey;
      _labelCache.clear();
    }
    if (_labelCache.has(fid)) return _labelCache.get(fid);
    const midX = (visMinX + visMaxX) * 0.5;
    const midY = (visMinY + visMaxY) * 0.5;
    let best = null;
    if (pointInGeometry(midX, midY, f.geometry)) {
      best = [midX, midY];
    } else {
      let bestDist = Infinity;
      const nx = 7, ny = 5;
      for (let iy = 1; iy <= ny; iy++) {
        const y = visMinY + (iy / (ny + 1)) * (visMaxY - visMinY);
        for (let ix = 1; ix <= nx; ix++) {
          const x = visMinX + (ix / (nx + 1)) * (visMaxX - visMinX);
          if (!pointInGeometry(x, y, f.geometry)) continue;
          const d = (x - midX) * (x - midX) + (y - midY) * (y - midY);
          if (d < bestDist) { bestDist = d; best = [x, y]; }
        }
      }
    }
    _labelCache.set(fid, best);
    return best;
  }

  function getBasinMaskArray(ab, total) {
    if (!ab) return null;
    const cand = ab.mask || ab.basinMask || ab.insideMask || ab.cellMask;
    if (cand && cand.length === total) return cand;
    return null;
  }

  function _sortedFeaturesForDraw(list) {
    return list.slice().sort((a, b) => {
      const pa = (a && a.properties) || {}, pb = (b && b.properties) || {};
      const aa = Number(pa.SHAPE_Area ?? pa.shape_area ?? pa.area_ha ?? 0);
      const ab = Number(pb.SHAPE_Area ?? pb.shape_area ?? pb.area_ha ?? 0);
      return ab - aa;
    });
  }

  function _findInteriorBasinLabelPoint(f, fid, ab, bounds, cN, rN, visMinX, visMinY, visMaxX, visMaxY) {
    const cacheKey = lastMaskKey + '_in_' + fid;
    if (_labelCacheKey !== lastMaskKey) {
      _labelCacheKey = lastMaskKey;
      _labelCache.clear();
    }
    if (_labelCache.has(cacheKey)) return _labelCache.get(cacheKey);
    const bMask = getBasinMaskArray(ab, cN * rN);
    const [bMinX, bMinY, bMaxX, bMaxY] = bounds;
    const spanX = bMaxX - bMinX, spanY = bMaxY - bMinY;
    if (bMask && spanX > 0 && spanY > 0) {
      const bb = f._bbox || (f._bbox = featureBBox(f.geometry));
      const c0 = Math.max(0, Math.floor(((bb[0] - bMinX) / spanX) * cN));
      const c1 = Math.min(cN - 1, Math.ceil(((bb[2] - bMinX) / spanX) * cN));
      const r0 = Math.max(0, Math.floor(((bMaxY - bb[3]) / spanY) * rN));
      const r1 = Math.min(rN - 1, Math.ceil(((bMaxY - bb[1]) / spanY) * rN));
      const step = Math.max(1, Math.floor(Math.max(c1 - c0, r1 - r0) / 18));
      let sumX = 0, sumY = 0, cnt = 0;
      const pts = [];
      for (let r = r0; r <= r1; r += step) {
        const lat = bMaxY - ((r + 0.5) / rN) * spanY;
        for (let c = c0; c <= c1; c += step) {
          if (!bMask[r * cN + c]) continue;
          const lon = bMinX + ((c + 0.5) / cN) * spanX;
          if (!pointInGeometry(lon, lat, f.geometry)) continue;
          sumX += lon; sumY += lat; cnt++;
          pts.push([lon, lat]);
        }
      }
      if (cnt > 0) {
        const cx = sumX / cnt, cy = sumY / cnt;
        let best = pts[0], bestD = Infinity;
        for (const p of pts) {
          const d = (p[0] - cx) * (p[0] - cx) + (p[1] - cy) * (p[1] - cy);
          if (d < bestD) { bestD = d; best = p; }
        }
        _labelCache.set(cacheKey, best);
        return best;
      }
    }
    const fb = _findLabelPoint(f, fid, visMinX, visMinY, visMaxX, visMaxY);
    _labelCache.set(cacheKey, fb);
    return fb;
  }

  function renderLabels(ctx, ox, oy, mapW, mapH, activeBasin, opts) {
    const o = (typeof opts === 'object' && opts) ? opts : { forceShow: Boolean(opts) };
    if ((!showLayer && !o.forceShow) || !ctx || !(mapW > 0) || !(mapH > 0)) return;
    const ab = activeBasin || (window.STISupabase && window.STISupabase.getActiveBasin && (window.STISupabase.getActiveBasin() || window._stiCustomGeoContext));
    if (!ab || !basinFeatures.length) return;
    const bounds = extractBounds(ab);
    if (!bounds) return;
    const [bMinX, bMinY, bMaxX, bMaxY] = bounds;
    const spanX = bMaxX - bMinX, spanY = bMaxY - bMinY;
    if (!(spanX > 0) || !(spanY > 0)) return;
    const cN = Number(ab.cols) || 200;
    const rN = Number(ab.rows) || 100;
    const stats = getFeatureBasinStats(ab);
    const toX = lon => ox + ((lon - bMinX) / spanX) * mapW;
    const toY = lat => oy + ((bMaxY - lat) / spanY) * mapH;
    const legChk = document.getElementById('stiLegalShieldToggle');
    const enforced = o.clean ? true : (!legChk || legChk.checked);
    const ordered = _sortedFeaturesForDraw(basinFeatures).reverse();

    ctx.save();
    ctx.beginPath();
    ctx.rect(ox, oy, mapW, mapH);
    ctx.clip();
    ctx.setLineDash([]);
    ctx.font = o.clean ? '600 8.8px system-ui, -apple-system, sans-serif' : '700 8.8px system-ui, -apple-system, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const drawnBoxes = [];

    for (let i = 0; i < ordered.length; i++) {
      const f = ordered[i];
      const uid = _featureUid(f, i);
      const fst = stats && stats.byUid ? stats.byUid[uid] : null;
      if (fst && !fst.inBasin) continue;
      const bb = f._bbox || (f._bbox = featureBBox(f.geometry));
      const vx0 = Math.max(bMinX, bb[0]), vy0 = Math.max(bMinY, bb[1]);
      const vx1 = Math.min(bMaxX, bb[2]), vy1 = Math.min(bMaxY, bb[3]);
      const pw = Math.abs(toX(vx1) - toX(vx0));
      const ph = Math.abs(toY(vy0) - toY(vy1));
      if (pw < 26 || ph < 14) continue;
      const pt = _findInteriorBasinLabelPoint(f, uid, ab, bounds, cN, rN, vx0, vy0, vx1, vy1);
      if (!pt) continue;
      const rawName = String((f.properties && (f.properties.nombre || f.properties.NOMBRE || f.properties.categoria)) || '').replace(/\bde\s+de\b/gi, 'de').trim();
      if (!rawName) continue;
      const label = rawName.length > 32 ? rawName.slice(0, 31).trim() + '…' : rawName;
      const tw = ctx.measureText(label).width + 8;
      const th = 14;
      const lx = Math.max(ox + tw * 0.5 + 8, Math.min(ox + mapW - tw * 0.5 - 8, toX(pt[0])));
      let ly = Math.max(oy + 22, Math.min(oy + mapH - 34, toY(pt[1])));
      for (const b of drawnBoxes) {
        if (Math.abs(b[0] - lx) < (b[2] + tw) * 0.48 && Math.abs(b[1] - ly) < (b[3] + th) * 0.78) {
          ly = (ly >= b[1]) ? (b[1] + th + 3) : (b[1] - th - 3);
        }
      }
      if (ly < oy + 18 || ly > oy + mapH - 32) continue;
      drawnBoxes.push([lx, ly, tw, th]);
      const st = _getCategoryStyle(f.properties, Boolean(o.clean));
      ctx.lineWidth = 3.2;
      ctx.strokeStyle = 'rgba(4, 10, 20, 0.94)';
      ctx.strokeText(label, lx, ly);
      ctx.fillStyle = enforced ? (st.label || '#a7f3d0') : '#fecdd3';
      ctx.fillText(label, lx, ly);
    }
    ctx.restore();
  }

  function renderOverlay(ctx, ox, oy, mapW, mapH, activeBasin, forceOrOpts) {
    const opts = (typeof forceOrOpts === 'object' && forceOrOpts)
      ? forceOrOpts
      : { forceShow: Boolean(forceOrOpts), clean: false, drawLabels: true };
    const forceShow = Boolean(opts.forceShow);
    const cleanMode = Boolean(opts.clean);
    const drawLabels = (opts.drawLabels !== false);
    if ((!showLayer && !forceShow) || !ctx || !(mapW > 0) || !(mapH > 0)) return 0;
    const ab = activeBasin || (window.STISupabase && window.STISupabase.getActiveBasin && (window.STISupabase.getActiveBasin() || window._stiCustomGeoContext));
    if (!ab || !rawCollection || !Array.isArray(rawCollection.features)) return 0;
    const cN = Number(ab.cols) || 200;
    const rN = Number(ab.rows) || 100;
    buildLegalMask(cN, rN, ab);
    if (!basinFeatures.length) return 0;

    const bounds = extractBounds(ab);
    if (!bounds) return 0;
    const [bMinX, bMinY, bMaxX, bMaxY] = bounds;
    const spanX = bMaxX - bMinX, spanY = bMaxY - bMinY;
    if (!(spanX > 0) || !(spanY > 0)) return 0;

    const toX = lon => ox + ((lon - bMinX) / spanX) * mapW;
    const toY = lat => oy + ((bMaxY - lat) / spanY) * mapH;
    const legChk = document.getElementById('stiLegalShieldToggle');
    const enforced = cleanMode ? true : (!legChk || legChk.checked);
    const ordered = _sortedFeaturesForDraw(basinFeatures);

    ctx.save();
    _clipToBasin(ctx, ab, toX, toY, ox, oy, mapW, mapH);
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    if (!enforced) ctx.globalAlpha = 0.55;

    for (const f of ordered) {
      if (!f || !f.geometry) continue;
      const st = _getCategoryStyle(f.properties, cleanMode);
      ctx.beginPath();
      if (_traceGeomPath(ctx, f.geometry, toX, toY) === 0) continue;
      if (enforced) {
        ctx.fillStyle = st.fill;
        ctx.fill('evenodd');
        if (!cleanMode && st.hatch) {
          const pat = _getHatchPattern(ctx, st.hatch);
          if (pat) {
            ctx.fillStyle = pat;
            ctx.fill('evenodd');
          }
        }
      }
      if (cleanMode) {
        ctx.setLineDash([]);
        ctx.strokeStyle = st.stroke;
        ctx.lineWidth = 0.7;
        ctx.stroke();
      } else {
        ctx.setLineDash([]);
        ctx.strokeStyle = 'rgba(2, 20, 18, 0.78)';
        ctx.lineWidth = enforced ? 1.8 : 1.4;
        ctx.stroke();

        ctx.setLineDash(enforced ? [5, 3] : [3, 3]);
        ctx.strokeStyle = enforced ? st.stroke : '#fb7185';
        ctx.lineWidth = enforced ? 1.05 : 0.9;
        ctx.stroke();
      }
    }
    ctx.restore();

    if (drawLabels) {
      renderLabels(ctx, ox, oy, mapW, mapH, ab, { forceShow, clean: cleanMode });
    }
    return basinFeatures.length;
  }

    let _featStatsKey = '';
  let _featStatsCache = null;

  function _featureUid(f, fallbackIdx) {
    const p = (f && f.properties) || {};
    if (p.OBJECTID != null) return 'oid_' + p.OBJECTID;
    if (p.objectid != null) return 'oid_' + p.objectid;
    const nm = String(p.nombre || p.NOMBRE || '').trim().toLowerCase();
    return nm ? ('nm_' + nm) : ('idx_' + fallbackIdx);
  }

  function getFeatureBasinStats(activeBasin) {
    const ab = activeBasin || (window.STISupabase && window.STISupabase.getActiveBasin && (window.STISupabase.getActiveBasin() || window._stiCustomGeoContext));
    const all = (rawCollection && Array.isArray(rawCollection.features)) ? rawCollection.features : [];
    if (!ab || !all.length) return { key: '', totalInsideCells: 0, cellHa: 0, byUid: {}, insideCount: 0 };
    const cN = Math.max(1, Number(ab.cols) || 200);
    const rN = Math.max(1, Number(ab.rows) || 100);
    buildLegalMask(cN, rN, ab);
    if (_featStatsCache && _featStatsKey === lastMaskKey) return _featStatsCache;

    const bounds = extractBounds(ab);
    const bMask = getBasinMaskArray(ab, cN * rN);
    let totalInside = 0;
    if (bMask) {
      for (let i = 0; i < bMask.length; i++) if (bMask[i]) totalInside++;
    } else {
      totalInside = cN * rN;
    }
    const basinAreaHa = Math.max(0, (Number(ab.area_km2) || 0) * 100);
    const cellHa = (totalInside > 0 && basinAreaHa > 0) ? (basinAreaHa / totalInside) : 0;
    const byUid = {};
    let insideCount = 0;

    if (bounds && basinFeatures.length) {
      const [bMinX, bMinY, bMaxX, bMaxY] = bounds;
      const spanX = bMaxX - bMinX, spanY = bMaxY - bMinY;
      for (let fi = 0; fi < basinFeatures.length; fi++) {
        const f = basinFeatures[fi];
        if (!f || !f.geometry) continue;
        const bb = f._bbox || (f._bbox = featureBBox(f.geometry));
        const c0 = Math.max(0, Math.floor(((bb[0] - bMinX) / spanX) * cN));
        const c1 = Math.min(cN - 1, Math.ceil(((bb[2] - bMinX) / spanX) * cN));
        const r0 = Math.max(0, Math.floor(((bMaxY - bb[3]) / spanY) * rN));
        const r1 = Math.min(rN - 1, Math.ceil(((bMaxY - bb[1]) / spanY) * rN));
        let cells = 0;
        for (let r = r0; r <= r1; r++) {
          const lat = bMaxY - ((r + 0.5) / rN) * spanY;
          for (let c = c0; c <= c1; c++) {
            if (bMask && !bMask[r * cN + c]) continue;
            const lon = bMinX + ((c + 0.5) / cN) * spanX;
            if (pointInGeometry(lon, lat, f.geometry)) cells++;
          }
        }
        let tinyHit = false;
        if (cells === 0 && bMask) {
          const mx = (bb[0] + bb[2]) * 0.5, my = (bb[1] + bb[3]) * 0.5;
          const mc = Math.floor(((mx - bMinX) / spanX) * cN);
          const mr = Math.floor(((bMaxY - my) / spanY) * rN);
          if (mc >= 0 && mc < cN && mr >= 0 && mr < rN && bMask[mr * cN + mc]) tinyHit = true;
        }
        const pr = f.properties || {};
        const shapeArea = Number(pr.SHAPE_Area ?? pr.shape_area ?? pr.AREA_M2 ?? 0);
        const officialHa = shapeArea > 0 ? shapeArea / 10000 : (Number(pr.area_ha ?? pr.AREA_HA ?? 0) || 0);
        const areaInBasinHa = cells > 0 ? Math.min(officialHa > 0 ? officialHa * 1.12 : Infinity, cells * cellHa) : (tinyHit ? officialHa : 0);
        const pctBasin = basinAreaHa > 0 ? (areaInBasinHa / basinAreaHa) * 100 : 0;
        const inBasin = cells > 0 || tinyHit;
        if (inBasin) insideCount++;
        byUid[_featureUid(f, fi)] = { cells, inBasin, tinyHit, areaInBasinHa, pctBasin, officialHa };
      }
    }
    _featStatsKey = lastMaskKey;
    _featStatsCache = { key: lastMaskKey, totalInsideCells: totalInside, cellHa, byUid, insideCount };
    return _featStatsCache;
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
        <span>🛡️ Áreas Protegidas (SIDAP · v7.2)</span>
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
    const _abUi = window.STISupabase && window.STISupabase.getActiveBasin && (window.STISupabase.getActiveBasin() || window._stiCustomGeoContext);
    const _bMask = legalMask ? getBasinMaskArray(_abUi, legalMask.length) : null;
    let protectedCells = 0, _basinTotal = 0;
    if (legalMask) {
      for (let i = 0; i < legalMask.length; i++) {
        if (!_bMask || _bMask[i]) {
          _basinTotal++;
          if (legalMask[i]) protectedCells++;
        }
      }
    }
    const _fStats = (_abUi && _bMask) ? getFeatureBasinStats(_abUi) : null;
    const _visFeats = (_fStats && _fStats.byUid)
      ? basinFeatures.filter((f, idx) => { const s0 = _fStats.byUid[_featureUid(f, idx)]; return !s0 || s0.inBasin; })
      : basinFeatures;
    const names = _visFeats
      .map(f => (f.properties && (f.properties.nombre || f.properties.NOMBRE || f.properties.Nombre || f.properties.ap_nombre || f.properties.categoria)) || '')
      .filter(Boolean);
    const uniq = [...new Set(names)].slice(0, 3);
    st.innerHTML = _visFeats.length
      ? `<strong>${_visFeats.length} polígonos legales</strong> (${protectedCells} celdas${_bMask && _basinTotal > 0 ? ' · ' + ((protectedCells / _basinTotal) * 100).toFixed(1) + '%' : ''} blindadas 100%)${uniq.length ? `<br><span style="color:#cbd5e1;">${uniq.join(' · ')}</span>` : ''}`
      : 'Sin polígonos de Áreas Protegidas interceptando esta cuenca.';
  }

  async function init() {
    injectUI();

    const _rebuildAndDraw = () => {
      buildMaskForActiveBasin();
      if (window.App && window.App.render) window.App.render();
    };

    window.STIAreasProtegidas = {
      isVisible: () => showLayer,
      setVisible: v => {
        showLayer = !!v;
        const chk = document.getElementById('stiShowAPChk');
        if (chk) chk.checked = showLayer;
        if (window.App && window.App.render) window.App.render();
      },
      getBasinFeatures: () => basinFeatures,
      getAllFeatures: () => (rawCollection && Array.isArray(rawCollection.features)) ? rawCollection.features : [],
      getFeatureUid: _featureUid,
      getFeatureBasinStats,
      ensureLoaded,
      openDirectory: tab => window.STIDirectorioConservacion && window.STIDirectorioConservacion.open(tab || 'sidap_basin'),
      getMask: () => ({ mask: legalMask, cols: maskCols, rows: maskRows }),
      buildLegalMask,
      renderOverlay,
      renderLabels,
      isLegalProtectedCell: (c, r) => Boolean(legalMask && c >= 0 && c < maskCols && r >= 0 && r < maskRows && legalMask[r * maskCols + c] === 1),
      getVoluntaryResistancePct: () => voluntaryResistancePct,
      evaluateUrbanRule,
      refresh: () => ensureLoaded().then(_rebuildAndDraw)
    };

    window.addEventListener('sti:demo-calibrated', () => {
      ensureLoaded().then(_rebuildAndDraw).catch(() => {});
    });

    try {
      await ensureLoaded();
      _rebuildAndDraw();
    } catch (err) {
      console.warn('[v7.0.2 SIDAP]', err);
      const st = document.getElementById('stiAPStatus');
      if (st) st.textContent = `No se pudo cargar AreasProtegidasSIDAP.json: ${err.message}`;
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => setTimeout(init, 350));
  } else {
    setTimeout(init, 350);
  }
})();