/* ============================================================================
   OBSERVATORIO DE VIDA ARTIFICIAL Y SEGURIDAD TERRITORIAL v4.5
   Módulo geoespacial: sti_geo.js
   - Malla adaptativa por área · Escenario Cero · 4 Plantillas + Aleatorio
   - Rasterizador GeoJSON (polígonos, líneas, puntos) sin dependencias
   - Hidráulica de pozos / aljibes (Thiem + interferencia por superposición)
   ============================================================================ */
(() => {
  const GEO_MAP = {
    'colectivo': 0, 'terr_colect': 0, 'territorio_colectivo': 0,
    'parcela': 1, 'parcelas': 1, 'pasto': 1, 'descanso': 1,
    'maiz': 2, 'cultivo_maiz': 2,
    'frijol': 3, 'cultivo_frijol': 3, 'cultivo': 3, 'agricola': 3,
    'bosque': 4, 'ripario': 4, 'galeria': 4, 'vegetacion': 4,
    'recarga': 5, 'z_recarga': 5, 'zona_recarga': 5, 'paramo': 5,
    'rio': 6, 'cauce': 6, 'red_hidrica': 6, 'quebrada': 6, 'agua': 6,
    'urbano': 7, 'urbanismo': 7, 'ciudad': 7, 'casco': 7,
    'equipamiento': 8, 'equipamientos': 8, 'escuela': 8,
    'parque': 9, 'plaza': 9,
    'camino': 10, 'caminos': 10, 'via': 10, 'vias': 10, 'carretera': 10,
    'servidumbre': 11, 'servidumbres': 11,
    'carbon': 12, 'mineria': 12,
    'relleno': 13, 'relleno_sanitario': 13, 'residuos': 13,
    'mov_masa': 14, 'deslizamiento': 14, 'amenaza': 14, 'erosion': 14,
    'embalse': 17, 'represa': 17, 'presa': 17
  };

  function normText(str) {
    return String(str || '')
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9]+/g, '_')
      .replace(/^_|_$/g, '');
  }

  function makeGrid(rows, cols, fill) {
    return Array.from({ length: rows }, () => new Array(cols).fill(fill));
  }

  // Resolución recomendada según extensión del territorio o selección manual
  function getGridDims(areaKm2, resMode) {
    if (resMode && resMode !== 'auto') {
      const [c, r] = resMode.split('x').map(Number);
      if (c >= 40 && r >= 20) return { cols: c, rows: r };
    }
    if (areaKm2 <= 60) return { cols: 100, rows: 50 };
    if (areaKm2 <= 250) return { cols: 110, rows: 55 };
    if (areaKm2 <= 2000) return { cols: 120, rows: 60 };
    return { cols: 140, rows: 70 };
  }

  // ================= GENERADORES DE PLANTILLAS TERRITORIALES =================
  function generateTemplate(type, cols, rows, opts = {}) {
    const grid = makeGrid(rows, cols, type === 'empty' ? -1 : 1);
    const aqMask = makeGrid(rows, cols, 0);
    const riverRows = new Array(cols);
    const profileElev = new Array(cols);

    const scX = c => Math.min(cols - 1, Math.max(0, Math.round((c / 100) * cols)));
    const scY = r => Math.min(rows - 1, Math.max(0, Math.round((r / 50) * rows)));

    // 0. ESCENARIO CERO (Lienzo en blanco listo para diseñar libremente)
    if (type === 'empty') {
      for (let c = 0; c < cols; c++) {
        const t = c / Math.max(1, cols - 1);
        profileElev[c] = Math.round(2000 - t * 1000);
        riverRows[c] = Math.floor(rows * 0.5);
      }
      return {
        grid, aqMask, riverRows, profileElev,
        bocatoma: { c: Math.floor(cols * 0.2), r: Math.floor(rows * 0.5), active: false },
        bridge: { c: Math.floor(cols * 0.45), r: Math.floor(rows * 0.5), active: false },
        embalse: { c: Math.floor(cols * 0.32), r: Math.floor(rows * 0.5), active: false },
        school: { c: Math.floor(cols * 0.62), r: Math.floor(rows * 0.44) },
        wells: []
      };
    }

    // Semilla aleatoria reproducible por llamada
    let seed = opts.seed || Math.floor(Math.random() * 100000);
    const rnd = () => {
      seed = (seed * 1664525 + 1013904223) % 4294967296;
      return seed / 4294967296;
    };

    const deforest = !!opts.deforest;
    const isRand = type === 'aleatorio';
    const isValley = type === 'valle_aluvial';
    const isCanyon = type === 'canon_andino';
    const isPlateau = type === 'altiplano_humedal';

    // 1. Perfil longitudinal y trazado del río principal
    const startElev = isCanyon ? 2400 : (isPlateau ? 2250 : (isValley ? 1650 : 2000));
    const endElev = isPlateau ? 2050 : 1000;
    const phase1 = isRand ? rnd() * 6.28 : 0;
    const amp = isValley ? rows * 0.14 : (isRand ? rows * (0.06 + rnd() * 0.12) : rows * 0.025);
    const startR = isRand ? Math.floor(rows * (0.1 + rnd() * 0.25)) : (isValley ? Math.floor(rows * 0.35) : 1);
    const endR = isRand ? Math.floor(rows * (0.65 + rnd() * 0.25)) : (isValley ? Math.floor(rows * 0.68) : rows - 2);

    for (let c = 0; c < cols; c++) {
      const t = c / Math.max(1, cols - 1);
      let z;
      if (isCanyon) z = startElev - Math.pow(t, 0.72) * (startElev - endElev);
      else if (isPlateau) z = startElev - t * (startElev - endElev);
      else if (t < 0.5) z = startElev - (t / 0.5) * (startElev - endElev) * 0.74;
      else if (t < 0.78) z = startElev - (startElev - endElev) * (0.74 + ((t - 0.5) / 0.28) * 0.21);
      else z = endElev + (1 - (t - 0.78) / 0.22) * (startElev - endElev) * 0.05;
      profileElev[c] = Math.round(z);

      const baseR = startR + t * (endR - startR) + Math.sin(t * (isValley ? 9.5 : 6.2) + phase1) * amp;
      riverRows[c] = Math.min(rows - 2, Math.max(1, Math.round(baseR)));
    }

    // 2. Zonificación base: Territorio Colectivo (0) y Parcelas (1)
    const highCut = Math.floor(cols * (isCanyon ? 0.42 : (isValley ? 0.18 : 0.29)));
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        if (c < highCut || r < Math.ceil(rows * 0.07) || r > Math.floor(rows * 0.91) || c > Math.floor(cols * 0.94)) {
          grid[r][c] = 0;
        } else {
          grid[r][c] = 1;
        }
      }
    }

    // 3. Zonas de recarga (5)
    const recCMax = Math.floor(cols * (isCanyon ? 0.46 : (isPlateau ? 0.55 : 0.34)));
    for (let r = 2; r < Math.floor(rows * 0.56); r++) {
      for (let c = 2; c < recCMax; c++) {
        const d = Math.abs(r - riverRows[c]);
        if (d >= 3 && d <= Math.ceil(rows * 0.19) && (!isRand || rnd() < 0.78)) grid[r][c] = 5;
      }
    }

    // 4. Movimientos en masa (14) en zonas empinadas
    const slideClusters = isCanyon ? 18 : (isPlateau ? 3 : (isValley ? 4 : (isRand ? 7 + Math.floor(rnd() * 8) : 10)));
    for (let k = 0; k < slideClusters; k++) {
      const sr = isRand || isCanyon ? Math.floor(rows * (0.12 + rnd() * 0.72)) : scY(7 + (k * 3) % 28);
      const sc = isRand || isCanyon ? Math.floor(cols * (0.04 + rnd() * 0.28)) : scX(3 + (k * 2) % 20);
      for (let dr = 0; dr < 2; dr++)
        for (let dc = 0; dc < 3; dc++)
          if (sr + dr < rows && sc + dc < cols) grid[sr + dr][sc + dc] = 14;
    }

    // 5. Acuífero libre aluvial + Bosque de galería (4) + Río principal (6) y tributario opcional
    const aqStartC = Math.floor(cols * (isPlateau ? 0.18 : (isValley ? 0.25 : 0.42)));
    for (let c = 0; c < cols; c++) {
      const rr = riverRows[c];
      const fw = deforest ? 1 : (isCanyon ? 3 : (c > cols * 0.48 ? 3 : 2));
      for (let w = -fw; w <= fw; w++) {
        const nr = rr + w;
        if (nr >= 0 && nr < rows) grid[nr][c] = 4;
      }
      if (c >= aqStartC) {
        const aw = isPlateau ? Math.ceil(rows * 0.22) : (isValley ? Math.ceil(rows * 0.16) : (c > cols * 0.65 ? 5 : 4));
        for (let w = -aw; w <= aw; w++) {
          const nr = rr + w;
          if (nr >= 0 && nr < rows) aqMask[nr][c] = 1;
        }
      }
      grid[rr][c] = 6;
      if ((isValley || c % 2 === 0) && rr + 1 < rows) grid[rr + 1][c] = 6;
    }

    // Tributario para aleatorio, valle o altiplano
    if (isRand || isValley || isPlateau) {
      const joinC = Math.floor(cols * (0.35 + (isRand ? rnd() * 0.25 : 0.15)));
      const fromTop = !isRand || rnd() > 0.5;
      const startTr = fromTop ? 1 : rows - 2;
      const targetTr = riverRows[joinC];
      const len = Math.max(10, Math.floor(cols * 0.24));
      for (let i = 0; i <= len; i++) {
        const t = i / len;
        const tc = Math.max(1, Math.min(cols - 2, joinC - len + i));
        const tr = Math.max(1, Math.min(rows - 2, Math.round(startTr + t * (targetTr - startTr))));
        if (tr - 1 >= 0 && grid[tr - 1][tc] !== 6) grid[tr - 1][tc] = 4;
        if (tr + 1 < rows && grid[tr + 1][tc] !== 6) grid[tr + 1][tc] = 4;
        grid[tr][tc] = 6;
      }
    }

    // 6. Red de Caminos (10) y Servidumbres (11)
    [scY(10), scY(34), scY(44)].forEach(row => {
      for (let c = 2; c < cols - 2; c++) if (grid[row][c] !== 6) grid[row][c] = 10;
    });
    [scX(18), scX(38), scX(54), scX(72), scX(88)].forEach(col => {
      for (let r = 2; r < rows - 2; r++) if (grid[r][col] !== 6) grid[r][col] = 10;
    });
    for (let c = scX(20); c <= scX(62); c++) {
      const sr = Math.max(2, Math.min(rows - 3, Math.round(scY(11) + (c - scX(20)) * 0.24)));
      if (grid[sr][c] !== 6 && grid[sr][c] !== 10) grid[sr][c] = 11;
    }

    // 7. Centralidad: Urbano (7), Parque (9) y Equipamientos (8)
    const schC = isRand ? Math.floor(cols * (0.55 + rnd() * 0.22)) : scX(63);
    const schR = isRand
      ? (riverRows[schC] > rows * 0.5 ? Math.floor(rows * 0.28) : Math.floor(rows * 0.72))
      : scY(22);

    for (let dr = -3; dr <= 3; dr++)
      for (let dc = -3; dc <= 3; dc++) {
        const nr = schR + dr, nc = schC + dc;
        if (nr >= 1 && nr < rows - 1 && nc >= 1 && nc < cols - 1 && grid[nr][nc] !== 6) grid[nr][nc] = 7;
      }
    for (let dr = -1; dr <= 1; dr++)
      for (let dc = -1; dc <= 1; dc++) {
        const nr = schR + dr, nc = schC + dc;
        if (nr >= 1 && nr < rows - 1 && nc >= 1 && nc < cols - 1) grid[nr][nc] = 9;
      }
    for (let dc = -1; dc <= 1; dc++) {
      if (schR - 2 >= 1) grid[schR - 2][schC + dc] = 8;
      if (schR + 2 < rows - 1) grid[schR + 2][schC + dc] = 8;
    }

    // 8. Afloramiento de Carbón (12) y Relleno Sanitario (13)
    const coalC = isRand ? Math.floor(cols * (0.35 + rnd() * 0.3)) : scX(47);
    const coalR = isRand ? Math.floor(rows * (0.1 + rnd() * 0.18)) : scY(6);
    for (let dr = 0; dr < 4; dr++)
      for (let dc = 0; dc < 5; dc++)
        if (coalR + dr < rows && coalC + dc < cols && grid[coalR + dr][coalC + dc] !== 6) grid[coalR + dr][coalC + dc] = 12;

    for (let r = 1; r <= 3; r++)
      for (let c = cols - 6; c <= cols - 3; c++)
        if (grid[r][c] !== 6) grid[r][c] = 13;

    // 9. Cultivos diferenciados: Maíz (2) y Fríjol (3)
    const maizeTarget = Math.round(cols * rows * (isValley ? 0.08 : 0.045));
    const beanTarget = Math.round(cols * rows * (isValley ? 0.09 : 0.065));
    let mc = 0, bc = 0;
    for (let r = Math.ceil(rows * 0.1); r < Math.floor(rows * 0.88); r++) {
      for (let c = Math.floor(cols * 0.24); c < Math.floor(cols * 0.92); c++) {
        if (grid[r][c] === 1) {
          const v = isRand ? rnd() : ((r * 11 + c * 17) % 10) / 10;
          if (v < 0.22 && mc < maizeTarget) { grid[r][c] = 2; mc++; }
          else if (v >= 0.22 && v < 0.52 && bc < beanTarget) { grid[r][c] = 3; bc++; }
        }
      }
    }

    const bocC = Math.min(cols - 4, Math.max(4, scX(opts.bocatomaC || 20)));
    const brgC = Math.min(cols - 4, Math.max(4, scX(opts.bridgeC || 42)));
    const embC = Math.min(cols - 6, Math.max(8, scX(opts.embalseC || 32)));

    // Pozo inicial sugerido en Altiplano o Valle
    const wells = [];
    if (isPlateau || isValley) {
      const wc = Math.floor(cols * 0.62);
      const wr = Math.min(rows - 3, riverRows[wc] + 3);
      wells.push({ r: wr, c: wc, qM3d: 180 });
    }

    return {
      grid, aqMask, riverRows, profileElev,
      bocatoma: { c: bocC, r: riverRows[bocC], active: true },
      bridge: { c: brgC, r: riverRows[brgC], active: true },
      embalse: { c: embC, r: riverRows[embC], active: !!opts.embalse },
      school: { c: schC, r: schR },
      wells
    };
  }

  // ================= RASTERIZADOR GEOJSON (POLÍGONOS, LÍNEAS Y PUNTOS) =================
  function pointInRing(x, y, ring) {
    let inside = false;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const xi = ring[i][0], yi = ring[i][1];
      const xj = ring[j][0], yj = ring[j][1];
      const intersect = ((yi > y) !== (yj > y)) &&
        (x < ((xj - xi) * (y - yi)) / ((yj - yi) || 1e-12) + xi);
      if (intersect) inside = !inside;
    }
    return inside;
  }

  function pointInPolygon(x, y, rings) {
    if (!rings || !rings.length || !pointInRing(x, y, rings[0])) return false;
    for (let h = 1; h < rings.length; h++) {
      if (pointInRing(x, y, rings[h])) return false; // Hueco interior
    }
    return true;
  }

  function distToSegment(px, py, x1, y1, x2, y2) {
    const dx = x2 - x1, dy = y2 - y1;
    const lenSq = dx * dx + dy * dy;
    let t = lenSq ? ((px - x1) * dx + (py - y1) * dy) / lenSq : 0;
    t = Math.max(0, Math.min(1, t));
    return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
  }

  function collectCoords(geom, out) {
    if (!geom) return;
    const walk = arr => {
      if (typeof arr[0] === 'number') out.push(arr);
      else for (const sub of arr) walk(sub);
    };
    if (geom.coordinates) walk(geom.coordinates);
  }

  function rasterizeGeoJSON(geojson, cols, rows) {
    const features = geojson.type === 'FeatureCollection'
      ? geojson.features
      : (geojson.type === 'Feature' ? [geojson] : []);
    if (!features.length) throw new Error('El archivo GeoJSON no contiene entidades válidas.');

    const allPts = [];
    features.forEach(f => collectCoords(f.geometry, allPts));
    if (!allPts.length) throw new Error('No se encontraron coordenadas geométricas.');

    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    for (const [x, y] of allPts) {
      if (x < minX) minX = x; if (x > maxX) maxX = x;
      if (y < minY) minY = y; if (y > maxY) maxY = y;
    }
    const rawBounds = [minX, minY, maxX, maxY];
    const isWGS84 = (minX >= -90 && maxX <= -60 && minY >= -10 && maxY <= 20);
    if (isWGS84) {
      const midLat = (minY + maxY) * 0.5;
      const cosLat = Math.max(0.2, Math.cos((midLat * Math.PI) / 180));
      const padX = Math.max(1e-5, (maxX - minX) * 0.06);
      const padY = Math.max(1e-5, (maxY - minY) * 0.06);
      let dx = (maxX - minX) + 2 * padX;
      let dy = (maxY - minY) + 2 * padY;
      const midX = (minX + maxX) * 0.5;
      const midY = (minY + maxY) * 0.5;
      const targetRatio = 780 / 420;
      const curRatio = (dx * cosLat) / dy;
      if (curRatio < targetRatio) dx = (dy * targetRatio) / cosLat;
      else dy = (dx * cosLat) / targetRatio;
      minX = midX - dx * 0.5;
      maxX = midX + dx * 0.5;
      minY = midY - dy * 0.5;
      maxY = midY + dy * 0.5;
    }
    const spanX = Math.max(1e-6, maxX - minX);
    const spanY = Math.max(1e-6, maxY - minY);
    const tol = Math.max(spanX / cols, spanY / rows) * 0.72;

    const grid = makeGrid(rows, cols, 1);
    const aqMask = makeGrid(rows, cols, 0);
    const riverRows = new Array(cols).fill(Math.floor(rows * 0.5));
    const profileElev = new Array(cols);
    for (let c = 0; c < cols; c++) profileElev[c] = Math.round(2000 - (c / Math.max(1, cols - 1)) * 1000);

    let bocatoma = { c: Math.floor(cols * 0.2), r: Math.floor(rows * 0.5), active: true };
    let bridge = { c: Math.floor(cols * 0.45), r: Math.floor(rows * 0.5), active: true };
    let embalse = { c: Math.floor(cols * 0.32), r: Math.floor(rows * 0.5), active: false };
    let school = { c: Math.floor(cols * 0.62), r: Math.floor(rows * 0.44) };
    const wells = [];

    // Prioridad de rasterización: primero polígonos base, luego líneas, luego puntos
    const polyFeats = features.filter(f => f.geometry && /Polygon/i.test(f.geometry.type));
    const lineFeats = features.filter(f => f.geometry && /LineString/i.test(f.geometry.type));
    const ptFeats   = features.filter(f => f.geometry && /Point/i.test(f.geometry.type));

    const getTag = props => normText(
      (props && (props.uso || props.cobertura || props.tipo || props.clase || props.layer || props.name)) || ''
    );

    // [v7.2.7] Mascara -2 fuera del territorio cuando el GeoJSON contiene poligonos
    if (polyFeats.length > 0) {
      for (let r = 0; r < rows; r++) grid[r].fill(-2);
      polyFeats.sort((a, b) => {
        const ta = getTag(a.properties), tb = getTag(b.properties);
        const ba = (ta === 'territorio_colectivo' || ta === 'terr_colect' || ta === 'colectivo') ? 0 : 1;
        const bb = (tb === 'territorio_colectivo' || tb === 'terr_colect' || tb === 'colectivo') ? 0 : 1;
        return ba - bb;
      });
    }

    // 1. Polígonos
    for (const f of polyFeats) {
      const tag = getTag(f.properties);
      const isAq = tag.includes('acuifer');
      const code = GEO_MAP[tag] !== undefined ? GEO_MAP[tag] : 1;
      const polys = f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates;

      for (let r = 0; r < rows; r++) {
        const cy = maxY - ((r + 0.5) / rows) * spanY;
        for (let c = 0; c < cols; c++) {
          const cx = minX + ((c + 0.5) / cols) * spanX;
          for (const poly of polys) {
            if (pointInPolygon(cx, cy, poly)) {
              if (isAq) aqMask[r][c] = 1;
              else if (code === 17) { grid[r][c] = 6; embalse = { c, r, active: true }; }
              else grid[r][c] = code;
              break;
            }
          }
        }
      }
    }

    // 2. Líneas (red hídrica, caminos, servidumbres)
    for (const f of lineFeats) {
      const tag = getTag(f.properties);
      const code = GEO_MAP[tag] !== undefined ? GEO_MAP[tag] : 6;
      const lines = f.geometry.type === 'LineString' ? [f.geometry.coordinates] : f.geometry.coordinates;

      for (let r = 0; r < rows; r++) {
        const cy = maxY - ((r + 0.5) / rows) * spanY;
        for (let c = 0; c < cols; c++) {
          const cx = minX + ((c + 0.5) / cols) * spanX;
          let hit = false;
          for (const line of lines) {
            for (let i = 0; i < line.length - 1; i++) {
              if (distToSegment(cx, cy, line[i][0], line[i][1], line[i + 1][0], line[i + 1][1]) <= tol) {
                hit = true; break;
              }
            }
            if (hit) break;
          }
          if (hit) grid[r][c] = code;
        }
      }
    }

    // Deducir trazo del río por columna para el perfil longitudinal
    for (let c = 0; c < cols; c++) {
      let sumR = 0, cnt = 0;
      for (let r = 0; r < rows; r++) if (grid[r][c] === 6) { sumR += r; cnt++; }
      if (cnt > 0) riverRows[c] = Math.round(sumR / cnt);
      else if (c > 0) riverRows[c] = riverRows[c - 1];
    }

    // 3. Puntos (bocatoma, puente, escuela, pozos, embalse)
    for (const f of ptFeats) {
      const tag = getTag(f.properties);
      const pts = f.geometry.type === 'Point' ? [f.geometry.coordinates] : f.geometry.coordinates;
      for (const [x, y] of pts) {
        const c = Math.max(0, Math.min(cols - 1, Math.floor(((x - minX) / spanX) * cols)));
        const r = Math.max(0, Math.min(rows - 1, Math.floor(((maxY - y) / spanY) * rows)));
        if (tag.includes('bocatoma')) bocatoma = { c, r, active: true };
        else if (tag.includes('puente')) bridge = { c, r, active: true };
        else if (tag.includes('escuela') || tag.includes('central')) school = { c, r };
        else if (tag.includes('embalse')) embalse = { c, r, active: true };
        else if (tag.includes('pozo') || tag.includes('aljibe')) {
          const q = (f.properties && Number(f.properties.caudal_m3d)) || 180;
          wells.push({ r, c, qM3d: q });
        }
      }
    }

    // Extraer metadatos demograficos y area real si el GeoJSON los contiene (ej. barrios Medellin)
    let sumPop = 0, sumAreaM2 = 0, sumAge0_14 = 0, sumAge15_29 = 0, sumAge30_59 = 0, sumAge60p = 0, hasAges = false;
    let titleName = String(geojson.name || '');
    for (const f of features) {
      const p = f && f.properties ? f.properties : {};
      const u = normText(p.uso || '');
      if (u === 'territorio_colectivo' && (p.nombre || p.NOMBRE)) titleName = String(p.nombre || p.NOMBRE);
      const pop = Number(p.pob_total != null ? p.pob_total : (p.Pob_Total != null ? p.Pob_Total : 0));
      if (pop > 0) sumPop += pop;
      const aM2 = Number(p.Shape_Area != null ? p.Shape_Area : (p.shape_area != null ? p.shape_area : 0));
      if (aM2 > 0) sumAreaM2 += aM2;
      const a0 = (Number(p.Edad_00_04) || 0) + (Number(p.Edad_05_09) || 0) + (Number(p.Edad_10_14) || 0);
      const a1 = (Number(p.Edad_15_19) || 0) + (Number(p.Edad_20_24) || 0) + (Number(p.Edad_25_29) || 0);
      const a2 = (Number(p.Edad_30_34) || 0) + (Number(p.Edad_35_39) || 0) + (Number(p.Edad_40_44) || 0) +
                 (Number(p.Edad_45_49) || 0) + (Number(p.Edad_50_54) || 0) + (Number(p.Edad_55_59) || 0);
      const a3 = (Number(p.Edad_60_64) || 0) + (Number(p.Edad_65_69) || 0) + (Number(p.Edad_70_74) || 0) +
                 (Number(p.Edad_75_79) || 0) + (Number(p.Edad_80ym) || 0);
      if ((a0 + a1 + a2 + a3) > 0) {
        hasAges = true;
        sumAge0_14 += a0; sumAge15_29 += a1; sumAge30_59 += a2; sumAge60p += a3;
      }
    }
    let activeCellCount = 0, uR = 0, uC = 0, uN = 0, aR = 0, aC = 0;
    const insideMask = new Uint8Array(cols * rows);
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        if (grid[r][c] !== -2) {
          insideMask[r * cols + c] = 1;
          activeCellCount++;
          aR += r; aC += c;
          if (grid[r][c] === 7) { uR += r; uC += c; uN++; }
        }
      }
    }
    if (activeCellCount === 0) {
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          grid[r][c] = 1;
          insideMask[r * cols + c] = 1;
          activeCellCount++;
          aR += r; aC += c;
        }
      }
    }
    const hasExplicitSchool = ptFeats.some(f => {
      const t = getTag(f.properties);
      return t.includes('escuela') || t.includes('central');
    });
    if (!hasExplicitSchool) {
      school = uN > 0
        ? { r: Math.round(uR / uN), c: Math.round(uC / uN) }
        : { r: Math.round(aR / activeCellCount), c: Math.round(aC / activeCellCount) };
    }

    const envFeats = polyFeats.filter(f => {
      const t = getTag(f.properties);
      return t === 'territorio_colectivo' || t === 'terr_colect' || t === 'colectivo';
    });
    const maskSrcFeats = envFeats.length ? envFeats : polyFeats.filter(f => !getTag(f.properties).includes('acuifer'));
    const contourPolys = [];
    for (const f of maskSrcFeats) {
      if (f.geometry.type === 'Polygon') contourPolys.push(f.geometry.coordinates);
      else if (f.geometry.type === 'MultiPolygon') {
        for (const p of f.geometry.coordinates) contourPolys.push(p);
      }
    }

    function ringAreaKm2(ring) {
      if (!ring || ring.length < 3) return 0;
      let latSum = 0;
      for (let i = 0; i < ring.length; i++) latSum += ring[i][1];
      const cosL = Math.max(0.2, Math.cos(((latSum / ring.length) * Math.PI) / 180));
      const kx = 111.32 * cosL, ky = 110.574;
      let acc = 0;
      for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
        acc += (ring[j][0] * kx) * (ring[i][1] * ky) - (ring[i][0] * kx) * (ring[j][1] * ky);
      }
      return Math.abs(acc) * 0.5;
    }
    let geoAreaKm2 = 0;
    if (sumAreaM2 <= 0 && isWGS84 && contourPolys.length) {
      for (const poly of contourPolys) {
        if (!poly || !poly.length) continue;
        let pa = ringAreaKm2(poly[0]);
        for (let h = 1; h < poly.length; h++) pa -= ringAreaKm2(poly[h]);
        if (pa > 0) geoAreaKm2 += pa;
      }
    }

    const meta = {
      name: titleName,
      bounds: [minX, minY, maxX, maxY],
      rawBounds,
      viewport: { vxMin: minX, vyMin: minY, vxMax: maxX, vyMax: maxY, spanX, spanY },
      isWGS84,
      totalPop: Math.round(sumPop),
      areaKm2: sumAreaM2 > 0 ? +(sumAreaM2 / 1e6).toFixed(1) : (geoAreaKm2 > 0 ? +geoAreaKm2.toFixed(1) : 0),
      ageGroups: hasAges ? [Math.round(sumAge0_14), Math.round(sumAge15_29), Math.round(sumAge30_59), Math.round(sumAge60p)] : null
    };

    return { grid, aqMask, riverRows, profileElev, bocatoma, bridge, embalse, school, wells, count: features.length, activeCellCount, insideMask, contourPolys, meta };
  }

  // Plantilla GeoJSON lista para descargar y abrir/editar en QGIS o SIHCLI-POTER
  function buildSampleGeoJSON() {
    return {
      type: 'FeatureCollection',
      name: 'plantilla_cuenca_observatorio_v45',
      features: [
        { type: 'Feature', properties: { uso: 'territorio_colectivo' }, geometry: { type: 'Polygon', coordinates: [[[0,0],[10,0],[10,5],[0,5],[0,0]]] } },
        { type: 'Feature', properties: { uso: 'zona_recarga' }, geometry: { type: 'Polygon', coordinates: [[[0.4,3.1],[3.2,3.1],[3.2,4.7],[0.4,4.7],[0.4,3.1]]] } },
        { type: 'Feature', properties: { uso: 'bosque' }, geometry: { type: 'Polygon', coordinates: [[[0.2,3.8],[4.5,2.1],[9.8,0.4],[9.8,1.5],[4.8,3.0],[0.5,4.6],[0.2,3.8]]] } },
        { type: 'Feature', properties: { uso: 'acuifero' }, geometry: { type: 'Polygon', coordinates: [[[4.2,0.5],[9.6,0.2],[9.6,2.6],[4.2,2.8],[4.2,0.5]]] } },
        { type: 'Feature', properties: { uso: 'maiz' }, geometry: { type: 'Polygon', coordinates: [[[3.5,3.2],[5.8,3.2],[5.8,4.5],[3.5,4.5],[3.5,3.2]]] } },
        { type: 'Feature', properties: { uso: 'frijol' }, geometry: { type: 'Polygon', coordinates: [[[6.0,2.8],[8.5,2.8],[8.5,4.4],[6.0,4.4],[6.0,2.8]]] } },
        { type: 'Feature', properties: { uso: 'urbano' }, geometry: { type: 'Polygon', coordinates: [[[6.2,1.6],[7.4,1.6],[7.4,2.5],[6.2,2.5],[6.2,1.6]]] } },
        { type: 'Feature', properties: { uso: 'carbon' }, geometry: { type: 'Polygon', coordinates: [[[4.5,4.1],[5.3,4.1],[5.3,4.8],[4.5,4.8],[4.5,4.1]]] } },
        { type: 'Feature', properties: { uso: 'relleno' }, geometry: { type: 'Polygon', coordinates: [[[9.1,4.3],[9.7,4.3],[9.7,4.8],[9.1,4.8],[9.1,4.3]]] } },
        { type: 'Feature', properties: { uso: 'rio' }, geometry: { type: 'LineString', coordinates: [[0.1,4.5],[3.0,3.2],[6.2,1.8],[9.9,0.5]] } },
        { type: 'Feature', properties: { uso: 'camino' }, geometry: { type: 'LineString', coordinates: [[0.5,1.2],[5.0,1.2],[6.8,2.0],[9.5,2.0]] } },
        { type: 'Feature', properties: { uso: 'bocatoma' }, geometry: { type: 'Point', coordinates: [[2.2,3.6]] } },
        { type: 'Feature', properties: { uso: 'puente' }, geometry: { type: 'Point', coordinates: [[4.8,2.4]] } },
        { type: 'Feature', properties: { uso: 'pozo', caudal_m3d: 220 }, geometry: { type: 'Point', coordinates: [[6.6,1.2]] } }
      ]
    };
  }

  // ================= HIDRÁULICA DE POZOS Y CONO DE ABATIMIENTO (THIEM) =================
  function computeWellDrawdown(cols, rows, aqMask, wells, aqParams, aqPct, cellKm) {
    const dd = makeGrid(rows, cols, 0);
    if (!wells || !wells.length) {
      return { drawdown: dd, maxDrawdown: 0, totalReqM3d: 0, actualExtractM3d: 0, dryWells: 0, interferencePct: 0 };
    }

    const K = Math.max(0.05, aqParams.permeability);   // m/día
    const b = Math.max(0.5, aqParams.thickness);       // m espesor saturado base
    const satB = Math.max(0.15, b * (aqPct / 100));    // espesor saturado actual
    const T = K * satB;                                // Transmisividad m²/día
    const cellM = Math.max(20, cellKm * 1000);         // metros por celda
    // Radio de influencia en metros (acotado por K, T y escala de celda)
    const R0Base = Math.min(cellM * 18, Math.max(cellM * 5.5, 320 * Math.sqrt(K * Math.max(4, b))));
    const rWell = Math.max(6, cellM * 0.14); // radio efectivo a escala de celda hidrogeologica (m)

    let totalReqM3d = 0;
    let actualExtractM3d = 0;
    let dryWells = 0;
    let maxDrawdown = 0;

    // 1. Calcular superposición de conos de abatimiento en cada celda del acuífero
    const perWellOwn = [];
    for (let i = 0; i < wells.length; i++) {
      const w = wells[i];
      const onAq = aqMask[w.r] && aqMask[w.r][w.c] === 1;
      const qReq = w.qM3d || 150;
      totalReqM3d += qReq;
      if (!onAq) { dryWells++; perWellOwn.push(0); continue; }

      // Caudal máximo admisible antes de abatir el 85% del espesor saturado
      const R0 = Math.min(cellM * 22, R0Base * Math.max(0.85, Math.min(2.2, Math.sqrt(qReq / 220))));
      const sMax = satB * 0.88;
      const qSafe = (2 * Math.PI * Math.max(T, 8) * Math.max(sMax, 2.5)) / Math.max(1.2, Math.log(R0 / rWell));
      const qEff = Math.min(qReq, qSafe);
      actualExtractM3d += qEff;
      if (qEff < qReq * 0.65) dryWells++;

      const Tvis = Math.max(T, 4.0);
      const ownDD = Math.min(satB * 1.1, (qEff / (2 * Math.PI * Tvis)) * Math.log(R0 / rWell));
      perWellOwn.push(ownDD);

      const radCells = Math.ceil(R0 / cellM);
      for (let dr = -radCells; dr <= radCells; dr++) {
        for (let dc = -radCells; dc <= radCells; dc++) {
          const nr = w.r + dr, nc = w.c + dc;
          if (nr < 0 || nr >= rows || nc < 0 || nc >= cols || aqMask[nr][nc] !== 1) continue;
          const distM = Math.max(rWell, Math.hypot(dr, dc) * cellM);
          if (distM < R0) {
            const s = (qEff / (2 * Math.PI * Tvis)) * Math.log(R0 / distM);
            dd[nr][nc] = Math.min(satB * 1.15, dd[nr][nc] + s);
            if (dd[nr][nc] > maxDrawdown) maxDrawdown = dd[nr][nc];
          }
        }
      }
    }

    // 2. Medir interferencia entre pozos (abatimiento extra causado por vecinos)
    let sumOwn = 0, sumTotalAtWells = 0;
    wells.forEach((w, idx) => {
      if (aqMask[w.r] && aqMask[w.r][w.c] === 1) {
        sumOwn += perWellOwn[idx];
        sumTotalAtWells += dd[w.r][w.c];
      }
    });
    const interferencePct = sumOwn > 0.01 ? Math.max(0, ((sumTotalAtWells - sumOwn) / sumOwn) * 100) : 0;

    return { drawdown: dd, maxDrawdown, totalReqM3d, actualExtractM3d, dryWells, interferencePct };
  }

  window.STIGeo = {
    getGridDims,
    generateTemplate,
    rasterizeGeoJSON,
    buildSampleGeoJSON,
    computeWellDrawdown
  };
})();