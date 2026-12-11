/* ============================================================================
   OBSERVATORIO DE VIDA ARTIFICIAL Y SEGURIDAD TERRITORIAL v7.1
   Modulo: sti_directorio_conservacion.js - Directorio SIDAP + Predios
   ============================================================================ */
(() => {
  const MODAL_ID = 'stiDirConsModal';
  let activeTab = 'sidap_basin';
  let subFilter = 'ALL';
  let searchQuery = '';
  let sortKey = 'area';
  let sortDir = -1;

  function esc(v) {
    return String(v == null ? '' : v)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function norm(v) {
    return String(v == null ? '' : v)
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .trim();
  }

  function fmtHa(v, dec) {
    const n = Number(v);
    if (!Number.isFinite(n)) return '0';
    const d = dec != null ? dec : (n >= 100 ? 1 : 2);
    return n.toLocaleString('es-CO', { minimumFractionDigits: d, maximumFractionDigits: d });
  }

  function cleanName(s) {
    return String(s || '').replace(/\bde\s+de\b/gi, 'de').replace(/\s+/g, ' ').trim();
  }

  function pickProp(obj, keys, fallback) {
    if (!obj || typeof obj !== 'object') return fallback || '';
    const mapLower = {};
    for (const k of Object.keys(obj)) mapLower[k.toLowerCase()] = obj[k];
    for (const k of keys) {
      const val = mapLower[k.toLowerCase()];
      if (val != null && String(val).trim() !== '' && String(val).trim().toLowerCase() !== 'none' && String(val).trim().toLowerCase() !== 'null') {
        return String(val).trim();
      }
    }
    return fallback || '';
  }

  function pickNum(obj, keys) {
    if (!obj || typeof obj !== 'object') return 0;
    const mapLower = {};
    for (const k of Object.keys(obj)) mapLower[k.toLowerCase()] = obj[k];
    for (const k of keys) {
      const val = mapLower[k.toLowerCase()];
      if (val != null && val !== '') {
        const n = Number(String(val).replace(',', '.'));
        if (Number.isFinite(n) && n >= 0) return n;
      }
    }
    return 0;
  }

  function catBadgeColors(cat) {
    const c = norm(cat);
    if (c.includes('paramo')) return { bg: 'rgba(14,165,233,0.20)', bd: '#38bdf8', fg: '#bae6fd' };
    if (c.includes('reserva forestal protectora nacional')) return { bg: 'rgba(22,163,74,0.24)', bd: '#4ade80', fg: '#dcfce7' };
    if (c.includes('reserva forestal')) return { bg: 'rgba(34,197,94,0.18)', bd: '#4ade80', fg: '#bbf7d0' };
    if (c.includes('parque natural') || c.includes('recreacion') || c.includes('ecologico')) return { bg: 'rgba(20,184,166,0.22)', bd: '#2dd4bf', fg: '#ccfbf1' };
    if (c.includes('iniciativa') || c.includes('amortiguamiento')) return { bg: 'rgba(132,204,22,0.18)', bd: '#a3e635', fg: '#ecfccb' };
    return { bg: 'rgba(16,185,129,0.20)', bd: '#10b981', fg: '#a7f3d0' };
  }

  function predTipoColors(tipo) {
    const t = norm(tipo);
    if (t.includes('compra') || t.includes('adquisic')) return { bg: 'rgba(13,148,136,0.22)', bd: '#2dd4bf', fg: '#ccfbf1' };
    if (t.includes('psa') || t.includes('pago') || t.includes('acuerdo')) return { bg: 'rgba(22,163,74,0.22)', bd: '#4ade80', fg: '#dcfce7' };
    if (t.includes('restaurac') || t.includes('aislamiento')) return { bg: 'rgba(56,189,248,0.20)', bd: '#38bdf8', fg: '#bae6fd' };
    return { bg: 'rgba(245,158,11,0.18)', bd: '#f59e0b', fg: '#fde68a' };
  }

  function levelBadgeColors(niv) {
    const u = norm(niv);
    if (u.includes('nacional')) return { bg: 'rgba(245,158,11,0.20)', bd: '#f59e0b', fg: '#fde68a' };
    if (u.includes('regional')) return { bg: 'rgba(16,185,129,0.18)', bd: '#34d399', fg: '#a7f3d0' };
    return { bg: 'rgba(56,189,248,0.18)', bd: '#38bdf8', fg: '#bae6fd' };
  }

  function gatherData() {
    const Supa = window.STISupabase;
    const ab = Supa && Supa.getActiveBasin ? Supa.getActiveBasin() : null;
    const ap = window.STIAreasProtegidas;
    const ce = window.STICapasExt;

    const allFeats = (ap && ap.getAllFeatures) ? ap.getAllFeatures() : [];
    const stats = (ap && ap.getFeatureBasinStats && ab) ? ap.getFeatureBasinStats(ab) : { byUid: {}, insideCount: 0 };

    const sidapAll = allFeats.map((f, i) => {
      const pr = (f && f.properties) || {};
      const uid = (ap && ap.getFeatureUid) ? ap.getFeatureUid(f, i) : ('idx_' + i);
      const st = (stats.byUid && stats.byUid[uid]) || null;
      const shapeArea = Number(pr.SHAPE_Area ?? pr.shape_area ?? 0);
      const officialHa = shapeArea > 0 ? shapeArea / 10000 : pickNum(pr, ['area_ha', 'hectareas', 'ha']);
      const nombre = cleanName(pickProp(pr, ['nombre', 'NOMBRE', 'nom_ap', 'name'], 'Area #' + (i + 1)));
      const categoria = cleanName(pickProp(pr, ['categoria', 'CATEGORIA', 'tipo_ap', 'figura', 'tipo'], 'Sin categoria'));
      const nivel = pickProp(pr, ['nivel_gestion', 'NIVEL_GESTION', 'nivel', 'ambito'], 'REGIONAL').toUpperCase();
      const anio = pickNum(pr, ['anio', 'ANIO', 'ano', 'year']);
      const acto = cleanName(pickProp(pr, ['acto_administrativo', 'ACTO_ADMINISTRATIVO', 'resolucion', 'acuerdo', 'norma'], ''));
      const inBasin = Boolean(st && st.inBasin);
      const areaInBasinHa = inBasin ? Number(st.areaInBasinHa || 0) : 0;
      const pctBasin = inBasin ? Number(st.pctBasin || 0) : 0;
      return {
        uid, nombre, categoria, nivel, anio, acto, officialHa, inBasin, areaInBasinHa, pctBasin,
        _search: norm([nombre, categoria, nivel, anio, acto].join(' '))
      };
    });

    const sidapBasin = sidapAll.filter(x => x.inBasin);

    const extData = (ce && ce.getExtData) ? ce.getExtData() : ((ce && ce.getData) ? ce.getData() : null);
    const rawPreds = (extData && Array.isArray(extData.predios)) ? extData.predios : [];
    const predios = rawPreds.map((raw, i) => {
      const p = (raw && raw.properties && typeof raw.properties === 'object') ? Object.assign({}, raw.properties, raw) : (raw || {});
      const nombre = cleanName(pickProp(p, ['nombre', 'nom_predio', 'nombre_predio', 'predio', 'finca', 'name', 'denominacion'], 'Predio #' + (i + 1)));
      const codigo = pickProp(p, ['codigo', 'cod_predio', 'codigo_predio', 'matricula', 'fmi', 'cedula_catastral', 'pk_predios', 'id_predio', 'gid', 'objectid', 'id'], '');
      const municipio = cleanName(pickProp(p, ['municipio', 'mpio', 'nom_mpio', 'mpio_cnmbr', 'ciudad'], ''));
      const vereda = cleanName(pickProp(p, ['vereda', 'nom_vereda', 'corregimiento', 'sector', 'localidad', 'microcuenca', 'cuenca'], ''));
      const tipo = cleanName(pickProp(p, ['tipo', 'estrategia', 'mecanismo', 'modalidad', 'programa', 'categoria', 'intervencion', 'accion', 'proyecto', 'linea', 'figura'], ''));
      const estado = cleanName(pickProp(p, ['entidad', 'estado', 'vigencia', 'fase', 'situacion', 'convenio', 'acuerdo', 'aliado', 'fuente', 'car'], ''));
      const anio = pickNum(p, ['anio', 'ano', 'year', 'anio_firma', 'anio_ingreso', 'anio_intervencion']);
      let area = pickNum(p, ['area_ha', 'area_predio_ha', 'area_total_ha', 'area_intervenida_ha', 'area_conservacion_ha', 'hectareas', 'ha']);
      if (area <= 0) {
        const aM2 = pickNum(p, ['shape_area', 'area_m2', 'area']);
        area = aM2 > 20000 ? (aM2 / 10000) : aM2;
      }
      const extraBits = [];
      for (const [k, v] of Object.entries(p)) {
        if (/^(geom|geometry|geojson|wkb|wkt|_bbox|bbox|properties|coordinates|rings)$/i.test(k)) continue;
        if (v != null && typeof v !== 'object' && String(v).trim() !== '') extraBits.push(String(v));
      }
      return {
        nombre, codigo, municipio, vereda, tipo, estado, anio, area,
        _search: norm([nombre, codigo, municipio, vereda, tipo, estado, anio, extraBits.join(' ')].join(' '))
      };
    });

    return { ab, sidapBasin, sidapAll, predios };
  }

  function sortRows(rows, key, dir) {
    return rows.slice().sort((a, b) => {
      const va = a[key], vb = b[key];
      if (typeof va === 'number' && typeof vb === 'number') {
        if (va !== vb) return (va - vb) * dir;
      } else {
        const cmp = String(va || '').localeCompare(String(vb || ''), 'es', { sensitivity: 'base', numeric: true });
        if (cmp !== 0) return cmp * dir;
      }
      return String(a.nombre || '').localeCompare(String(b.nombre || ''), 'es');
    });
  }

  function getFiltered(data) {
    const q = norm(searchQuery);
    if (activeTab === 'sidap_basin' || activeTab === 'sidap_all') {
      const base = activeTab === 'sidap_basin' ? data.sidapBasin : data.sidapAll;
      const filt = base.filter(r => {
        if (subFilter !== 'ALL' && norm(r.nivel) !== norm(subFilter)) return false;
        if (q && !r._search.includes(q)) return false;
        return true;
      });
      const sk = (sortKey === 'area') ? (activeTab === 'sidap_basin' ? 'areaInBasinHa' : 'officialHa') : sortKey;
      return { base, rows: sortRows(filt, sk, sortDir) };
    }
    if (activeTab === 'predios_basin') {
      const base = data.predios;
      const hasMun = base.some(r => r.municipio);
      const fld = hasMun ? 'municipio' : 'tipo';
      const filt = base.filter(r => {
        if (subFilter !== 'ALL' && norm(r[fld]) !== norm(subFilter)) return false;
        if (q && !r._search.includes(q)) return false;
        return true;
      });
      return { base, rows: sortRows(filt, sortKey, sortDir), filterField: fld };
    }
    return { base: [], rows: [] };
  }

  function csvCell(v) {
    const s = String(v == null ? '' : v);
    return (/[",;\r\n]/.test(s)) ? ('"' + s.replace(/"/g, '""') + '"') : s;
  }

  function exportCSV() {
    const data = gatherData();
    const bSlug = norm((data.ab && data.ab.nombre) || 'antioquia').replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '');
    let headers = [], lines = [], fname = 'Directorio_Conservacion_' + bSlug + '.csv';
    if (activeTab === 'sidap_basin' || activeTab === 'sidap_all') {
      const { rows } = getFiltered(data);
      headers = ['Nombre', 'Categoria', 'Nivel_Gestion', 'Anio', 'Acto_Administrativo', 'En_Cuenca', 'Area_Est_Cuenca_Ha', 'Pct_Cuenca', 'Area_Oficial_Ha'];
      lines = rows.map(r => [r.nombre, r.categoria, r.nivel, r.anio || '', r.acto, r.inBasin ? 'Si' : 'No', r.areaInBasinHa.toFixed(2), r.pctBasin.toFixed(2), r.officialHa.toFixed(2)]);
      fname = (activeTab === 'sidap_basin' ? 'SIDAP_Cuenca_' : 'SIDAP_Antioquia_') + bSlug + '.csv';
    } else {
      const savedTab = activeTab;
      activeTab = 'predios_basin';
      const { rows } = getFiltered(data);
      activeTab = savedTab;
      headers = ['Nombre', 'Codigo', 'Municipio', 'Vereda_Sector', 'Tipo_Estrategia', 'Entidad_Estado', 'Anio', 'Area_Ha'];
      lines = rows.map(r => [r.nombre, r.codigo, r.municipio, r.vereda, r.tipo, r.estado, r.anio || '', r.area.toFixed(2)]);
      fname = 'Predios_Conservacion_' + bSlug + '.csv';
    }
    const csv = '\uFEFF' + [headers, ...lines].map(row => row.map(csvCell).join(',')).join('\r\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = fname;
    document.body.appendChild(a);
    a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 250);
  }

  function groupSummary(rows, field, areaField) {
    const mp = new Map();
    for (const r of rows) {
      const k = r[field] || 'No especificado';
      const cur = mp.get(k) || { key: k, count: 0, area: 0, offArea: 0 };
      cur.count++;
      cur.area += Number(r[areaField] || 0);
      cur.offArea += Number(r.officialHa || 0);
      mp.set(k, cur);
    }
    return Array.from(mp.values()).sort((a, b) => b.area - a.area || b.count - a.count);
  }

  function exportPDF() {
    const data = gatherData();
    const bName = data.ab ? `${data.ab.nombre} (${data.ab.codigo || ''})` : 'Antioquia (sin cuenca seleccionada)';
    const bAreaHa = data.ab ? Number(data.ab.area_km2 || 0) * 100 : 0;
    const sumSidapIn = data.sidapBasin.reduce((a, r) => a + r.areaInBasinHa, 0);
    const sumPredHa = data.predios.reduce((a, r) => a + r.area, 0);
    const nowStr = new Date().toLocaleString('es-CO');
    const sidapRows = sortRows(data.sidapBasin.length ? data.sidapBasin : data.sidapAll, data.sidapBasin.length ? 'areaInBasinHa' : 'officialHa', -1);
    const predRows = sortRows(data.predios, 'area', -1);
    const catGrp = groupSummary(data.sidapBasin, 'categoria', 'areaInBasinHa');
    const munGrp = groupSummary(data.predios, data.predios.some(p => p.municipio) ? 'municipio' : 'tipo', 'area');

    const html = `<!DOCTYPE html><html lang="es"><head><meta charset="UTF-8"/>
<title>Directorio SIDAP y Predios - ${esc(bName)}</title>
<style>
  body{font-family:'Segoe UI',system-ui,sans-serif;color:#0f172a;background:#e2e8f0;margin:0;padding:16px;font-size:11.5px;line-height:1.38;}
  .sheet{max-width:980px;margin:0 auto;background:#fff;padding:22px 26px;border-radius:10px;box-shadow:0 8px 26px rgba(15,23,42,0.14);}
  .bar{max-width:980px;margin:0 auto 10px;display:flex;justify-content:flex-end;gap:8px;}
  .bar button{border:none;border-radius:6px;padding:7px 14px;font-weight:600;cursor:pointer;color:#fff;}
  h1{margin:0;font-size:17px;color:#065f46;}
  h2{margin:14px 0 6px;font-size:12px;text-transform:uppercase;letter-spacing:0.04em;color:#0369a1;border-bottom:1.5px solid #cbd5e1;padding-bottom:3px;}
  .sub{color:#475569;font-size:11px;margin-top:2px;}
  .kpis{display:grid;grid-template-columns:repeat(4,1fr);gap:8px;margin:12px 0;}
  .kpi{background:#f8fafc;border:1px solid #cbd5e1;border-radius:6px;padding:7px 10px;}
  .kpi span{display:block;font-size:9.5px;text-transform:uppercase;color:#475569;}
  .kpi strong{font-size:15px;color:#0f172a;}
  table{width:100%;border-collapse:collapse;font-size:10.5px;margin-top:4px;}
  th,td{padding:4.5px 6px;border-bottom:1px solid #e2e8f0;text-align:left;vertical-align:top;}
  th{background:#f1f5f9;font-size:9.5px;text-transform:uppercase;color:#334155;}
  td.num,th.num{text-align:right;white-space:nowrap;}
  .muted{color:#64748b;font-size:9.5px;}
  .grid2{display:grid;grid-template-columns:1fr 1fr;gap:12px;}
  .ft{margin-top:14px;padding-top:6px;border-top:1px solid #cbd5e1;display:flex;justify-content:space-between;font-size:9.5px;color:#64748b;}
  @media print{@page{size:letter portrait;margin:10mm;}body{background:#fff;padding:0;-webkit-print-color-adjust:exact;print-color-adjust:exact;}.bar{display:none;}.sheet{box-shadow:none;padding:0;max-width:none;}}
</style></head><body>
<div class="bar">
  <button style="background:#059669;" onclick="window.print()">Imprimir / Guardar PDF</button>
  <button style="background:#334155;" onclick="window.close()">Cerrar</button>
</div>
<div class="sheet">
  <h1>Directorio de Áreas Protegidas (SIDAP) y Predios de Conservación</h1>
  <div class="sub">Cuenca activa: <strong>${esc(bName)}</strong>${bAreaHa > 0 ? ' · Superficie: ' + fmtHa(bAreaHa, 1) + ' ha' : ''} · Observatorio v7.1 · Generado: ${esc(nowStr)}</div>
  <div class="kpis">
    <div class="kpi"><span>SIDAP en cuenca</span><strong>${data.sidapBasin.length} áreas</strong><div class="muted">de ${data.sidapAll.length} en Antioquia</div></div>
    <div class="kpi"><span>~Cobertura SIDAP en cuenca</span><strong>${fmtHa(sumSidapIn, 1)} ha</strong><div class="muted">${bAreaHa > 0 ? ((sumSidapIn / bAreaHa) * 100).toFixed(1) + '% de la cuenca (suma)' : '—'}</div></div>
    <div class="kpi"><span>Predios en cuenca</span><strong>${data.predios.length.toLocaleString('es-CO')}</strong><div class="muted">conservación / intervención</div></div>
    <div class="kpi"><span>Área total predios</span><strong>${fmtHa(sumPredHa, 1)} ha</strong><div class="muted">${bAreaHa > 0 ? ((sumPredHa / bAreaHa) * 100).toFixed(1) + '% de la cuenca' : '—'}</div></div>
  </div>
  ${(catGrp.length || munGrp.length) ? `<div class="grid2">
    <div><h2>SIDAP por Categoría (en cuenca)</h2>${catGrp.length ? `<table><thead><tr><th>Categoría</th><th class="num">#</th><th class="num">~ha cuenca</th></tr></thead><tbody>${catGrp.map(g => `<tr><td>${esc(g.key)}</td><td class="num">${g.count}</td><td class="num">${fmtHa(g.area, 1)}</td></tr>`).join('')}</tbody></table>` : '<p class="muted">Sin registros.</p>'}</div>
    <div><h2>Predios por ${data.predios.some(p => p.municipio) ? 'Municipio' : 'Tipo'} (en cuenca)</h2>${munGrp.length ? `<table><thead><tr><th>Grupo</th><th class="num">#</th><th class="num">Área (ha)</th></tr></thead><tbody>${munGrp.map(g => `<tr><td>${esc(g.key)}</td><td class="num">${g.count}</td><td class="num">${fmtHa(g.area, 1)}</td></tr>`).join('')}</tbody></table>` : '<p class="muted">Sin registros.</p>'}</div>
  </div>` : ''}
  <h2>${data.sidapBasin.length ? 'Áreas Protegidas SIDAP en la Cuenca (' + sidapRows.length + ')' : 'Catálogo SIDAP Antioquia (' + sidapRows.length + ')'}</h2>
  <table><thead><tr><th>Área Protegida / Acto Administrativo</th><th>Categoría</th><th>Nivel</th><th class="num">Año</th>${data.sidapBasin.length ? '<th class="num">~En cuenca (ha)</th>' : ''}<th class="num">Oficial (ha)</th></tr></thead>
  <tbody>${sidapRows.map(r => `<tr><td><strong>${esc(r.nombre)}</strong>${r.acto ? `<div class="muted">${esc(r.acto)}</div>` : ''}</td><td>${esc(r.categoria)}</td><td>${esc(r.nivel)}</td><td class="num">${r.anio || '—'}</td>${data.sidapBasin.length ? `<td class="num">${fmtHa(r.areaInBasinHa, 1)}</td>` : ''}<td class="num">${fmtHa(r.officialHa, 1)}</td></tr>`).join('')}</tbody></table>
  ${predRows.length ? `<h2>Predios de Conservación / Intervención en la Cuenca (${predRows.length})</h2>
  <table><thead><tr><th>Predio / Código</th><th>Municipio</th><th>Vereda / Sector</th><th>Tipo / Estrategia</th><th class="num">Área (ha)</th></tr></thead>
  <tbody>${predRows.map(r => `<tr><td><strong>${esc(r.nombre)}</strong>${r.codigo ? `<div class="muted">ID: ${esc(r.codigo)}</div>` : ''}</td><td>${esc(r.municipio || '—')}</td><td>${esc(r.vereda || '—')}</td><td>${esc(r.tipo || r.estado || '—')}</td><td class="num">${fmtHa(r.area, 2)}</td></tr>`).join('')}</tbody></table>` : ''}
  <div class="ft"><span>Observatorio de Vida Artificial, Ecohidrología y Seguridad Territorial v7.1 · Compatible SIHCLI-POTER</span><span>Nota: ~ha en cuenca estimadas sobre malla activa; puede incluir traslapes entre figuras SIDAP.</span></div>
</div></body></html>`;
    const w = window.open('', '_blank');
    if (w) {
      w.document.open();
      w.document.write(html);
      w.document.close();
    }
  }

  function thSort(label, key, alignRight) {
    const active = (sortKey === key);
    const arrow = active ? (sortDir < 0 ? ' ▼' : ' ▲') : '';
    const style = `position:sticky;top:0;background:#0f1d36;color:${active ? '#6ee7b7' : '#94a3b8'};font-size:10.5px;text-transform:uppercase;letter-spacing:0.04em;padding:9px 10px;border-bottom:1px solid #334155;cursor:pointer;user-select:none;white-space:nowrap;text-align:${alignRight ? 'right' : 'left'};`;
    return `<th data-dc-sort="${key}" style="${style}">${label}${arrow}</th>`;
  }

  function renderModal() {
    const wrap = document.getElementById(MODAL_ID);
    if (!wrap) return;
    const data = gatherData();
    const bTitle = data.ab ? `${data.ab.nombre}${data.ab.codigo ? ' (' + data.ab.codigo + ')' : ''}` : 'Sin cuenca cargada';
    const bAreaHa = data.ab ? Number(data.ab.area_km2 || 0) * 100 : 0;
    const totalPredHa = data.predios.reduce((a, r) => a + r.area, 0);
    const tabBtn = (id, text, accent) => {
      const on = activeTab === id;
      const st = on
        ? `background:${accent.bg};border:1px solid ${accent.bd};color:${accent.fg};font-weight:700;`
        : 'background:rgba(15,23,42,0.75);border:1px solid #334155;color:#cbd5e1;font-weight:600;';
      return `<button type="button" data-dc-tab="${id}" style="${st}padding:6px 12px;border-radius:8px;font-size:12px;cursor:pointer;">${text}</button>`;
    };

    const { base, rows, filterField } = getFiltered(data);
    let filterPillsHtml = '';
    if (activeTab === 'sidap_basin' || activeTab === 'sidap_all') {
      const levels = ['ALL', 'NACIONAL', 'REGIONAL', 'LOCAL'];
      const labels = { ALL: 'Todos', NACIONAL: 'Nacional', REGIONAL: 'Regional', LOCAL: 'Local' };
      filterPillsHtml = '<span style="color:#94a3b8;font-size:11.5px;margin-right:2px;">Nivel:</span>' +
        levels.map(lv => {
          const on = norm(subFilter) === norm(lv);
          return `<button type="button" data-dc-flt="${esc(lv)}" style="padding:3px 9px;border-radius:6px;font-size:11.5px;cursor:pointer;${on ? 'background:#0284c7;border:1px solid #38bdf8;color:#fff;font-weight:700;' : 'background:#0f172a;border:1px solid #334155;color:#cbd5e1;'}">${labels[lv]}</button>`;
        }).join('');
    } else if (activeTab === 'predios_basin') {
      const grp = groupSummary(base, filterField || 'municipio', 'area').filter(g => g.key !== 'No especificado').slice(0, 5);
      if (grp.length > 1) {
        const lblF = filterField === 'tipo' ? 'Tipo:' : 'Mpio:';
        filterPillsHtml = `<span style="color:#94a3b8;font-size:11.5px;margin-right:2px;">${lblF}</span>` +
          [{ key: 'ALL', label: 'Todos' }, ...grp.map(g => ({ key: g.key, label: g.key + ' (' + g.count + ')' }))].map(it => {
            const on = norm(subFilter) === norm(it.key);
            return `<button type="button" data-dc-flt="${esc(it.key)}" style="padding:3px 9px;border-radius:6px;font-size:11px;cursor:pointer;${on ? 'background:#b45309;border:1px solid #fbbf24;color:#fff;font-weight:700;' : 'background:#0f172a;border:1px solid #334155;color:#cbd5e1;'}">${esc(it.label)}</button>`;
          }).join('');
      }
    }

    let bodyHtml = '';
    let counterHtml = '';
    if (activeTab === 'sidap_basin' || activeTab === 'sidap_all') {
      const isBasinTab = activeTab === 'sidap_basin';
      const areaSum = rows.reduce((a, r) => a + (isBasinTab ? r.areaInBasinHa : r.officialHa), 0);
      counterHtml = `Mostrando <strong style="color:#f8fafc;">${rows.length}</strong> de ${base.length} · ${isBasinTab ? '~' : ''}${fmtHa(areaSum, 1)} ha`;
      if (!rows.length) {
        bodyHtml = `<div style="padding:36px;text-align:center;color:#94a3b8;font-size:13px;">${!data.ab && isBasinTab ? 'Carga una cuenca real IDEAM para consultar sus Áreas Protegidas SIDAP.' : 'Sin áreas protegidas que coincidan con el filtro actual.'}</div>`;
      } else {
        bodyHtml = `<table style="width:100%;border-collapse:collapse;font-size:12px;">
          <thead><tr>
            ${thSort('Área Protegida / Acto Administrativo', 'nombre', false)}
            ${thSort('Categoría', 'categoria', false)}
            ${thSort('Nivel', 'nivel', false)}
            ${thSort('Año', 'anio', true)}
            ${isBasinTab ? thSort('~En Cuenca (ha)', 'areaInBasinHa', true) : thSort('Estado Cuenca', 'inBasin', false)}
            ${thSort('Área Oficial (ha)', 'officialHa', true)}
          </tr></thead>
          <tbody>${rows.map(r => {
            const cc = catBadgeColors(r.categoria);
            const lc = levelBadgeColors(r.nivel);
            return `<tr style="border-bottom:1px solid rgba(51,65,85,0.65);">
              <td style="padding:8px 10px;">
                <div style="font-weight:700;color:#f1f5f9;">${esc(r.nombre)}</div>
                ${r.acto ? `<div style="font-size:10.5px;color:#94a3b8;margin-top:2px;">${esc(r.acto)}</div>` : ''}
              </td>
              <td style="padding:8px 10px;"><span style="display:inline-block;padding:2px 8px;border-radius:999px;font-size:10.5px;font-weight:600;background:${cc.bg};border:1px solid ${cc.bd};color:${cc.fg};">${esc(r.categoria)}</span></td>
              <td style="padding:8px 10px;"><span style="display:inline-block;padding:2px 7px;border-radius:999px;font-size:10px;font-weight:700;background:${lc.bg};border:1px solid ${lc.bd};color:${lc.fg};">${esc(r.nivel)}</span></td>
              <td style="padding:8px 10px;text-align:right;color:#cbd5e1;font-variant-numeric:tabular-nums;">${r.anio || '—'}</td>
              ${isBasinTab
                ? `<td style="padding:8px 10px;text-align:right;font-variant-numeric:tabular-nums;"><strong style="color:#6ee7b7;">${fmtHa(r.areaInBasinHa, 1)}</strong><div style="font-size:10px;color:#94a3b8;">${r.pctBasin.toFixed(1)}% cuenca</div></td>`
                : `<td style="padding:8px 10px;">${r.inBasin ? '<span style="background:rgba(16,185,129,0.22);border:1px solid #10b981;color:#6ee7b7;padding:2px 7px;border-radius:999px;font-size:10px;font-weight:700;">En cuenca</span>' : '<span style="color:#64748b;">—</span>'}</td>`}
              <td style="padding:8px 10px;text-align:right;color:#e2e8f0;font-weight:600;font-variant-numeric:tabular-nums;">${fmtHa(r.officialHa, 1)}</td>
            </tr>`;
          }).join('')}</tbody>
          <tfoot><tr style="background:#0f1d36;border-top:1.5px solid #475569;font-weight:700;color:#f8fafc;">
            <td colspan="4" style="padding:8px 10px;">Total listado (${rows.length} áreas)${isBasinTab ? ' <span style="font-weight:400;font-size:10.5px;color:#94a3b8;">(puede incluir traslapes entre figuras)</span>' : ''}</td>
            ${isBasinTab
              ? `<td style="padding:8px 10px;text-align:right;color:#6ee7b7;">${fmtHa(rows.reduce((a, r) => a + r.areaInBasinHa, 0), 1)}</td>`
              : '<td style="padding:8px 10px;"></td>'}
            <td style="padding:8px 10px;text-align:right;">${fmtHa(rows.reduce((a, r) => a + r.officialHa, 0), 1)}</td>
          </tr></tfoot>
        </table>`;
      }
    } else if (activeTab === 'predios_basin') {
      const areaSum = rows.reduce((a, r) => a + r.area, 0);
      counterHtml = `Mostrando <strong style="color:#f8fafc;">${rows.length.toLocaleString('es-CO')}</strong> de ${base.length.toLocaleString('es-CO')} · ${fmtHa(areaSum, 1)} ha`;
      if (!rows.length) {
        bodyHtml = `<div style="padding:36px;text-align:center;color:#94a3b8;font-size:13px;">${!data.ab ? 'Carga una cuenca real IDEAM para consultar los predios de conservación.' : 'Sin predios de conservación que coincidan con el filtro actual.'}</div>`;
      } else {
        const showMun = base.some(r => r.municipio);
        const showVer = base.some(r => r.vereda);
        const showTipo = base.some(r => r.tipo);
        const _estCnt = base.filter(r => r.estado || r.anio).length;
        const showEst = _estCnt > 0 && (_estCnt / Math.max(1, base.length)) >= 0.01;
        const cap = rows.length > 500 ? 500 : rows.length;
        const colSpan = 1 + (showMun ? 1 : 0) + (showVer ? 1 : 0) + (showTipo ? 1 : 0) + (showEst ? 1 : 0);
        bodyHtml = `<table style="width:100%;border-collapse:collapse;font-size:12px;">
          <thead><tr>
            ${thSort('Predio / Código', 'nombre', false)}
            ${showMun ? thSort('Municipio', 'municipio', false) : ''}
            ${showVer ? thSort('Vereda / Sector', 'vereda', false) : ''}
            ${showTipo ? thSort('Tipo / Estrategia', 'tipo', false) : ''}
            ${showEst ? thSort('Entidad / Estado', 'estado', false) : ''}
            ${thSort('Área (ha)', 'area', true)}
          </tr></thead>
          <tbody>${rows.slice(0, cap).map(r => `<tr style="border-bottom:1px solid rgba(51,65,85,0.65);">
            <td style="padding:7.5px 10px;">
              <div style="font-weight:700;color:#fef3c7;">${esc(r.nombre)}</div>
              ${r.codigo ? `<div style="font-size:10.5px;color:#94a3b8;">Cód.: ${esc(r.codigo)}</div>` : ''}
            </td>
            ${showMun ? `<td style="padding:7.5px 10px;color:#e2e8f0;">${esc(r.municipio || '—')}</td>` : ''}
            ${showVer ? `<td style="padding:7.5px 10px;color:#cbd5e1;">${esc(r.vereda || '—')}</td>` : ''}
            ${showTipo ? `<td style="padding:7.5px 10px;">${(() => { if (!r.tipo) return '<span style="color:#64748b;">—</span>'; const pc = predTipoColors(r.tipo); return `<span style="display:inline-block;padding:2px 8px;border-radius:999px;font-size:10.5px;font-weight:600;background:${pc.bg};border:1px solid ${pc.bd};color:${pc.fg};">${esc(r.tipo)}</span>`; })()}</td>` : ''}
            ${showEst ? `<td style="padding:7.5px 10px;color:#cbd5e1;font-size:11px;">${esc([r.estado, r.anio || ''].filter(Boolean).join(' · ') || '—')}</td>` : ''}
            <td style="padding:7.5px 10px;text-align:right;color:#fcd34d;font-weight:700;font-variant-numeric:tabular-nums;">${fmtHa(r.area, 2)}</td>
          </tr>`).join('')}</tbody>
          <tfoot><tr style="background:#0f1d36;border-top:1.5px solid #475569;font-weight:700;color:#f8fafc;">
            <td colspan="${colSpan}" style="padding:8px 10px;">Total filtrado (${rows.length.toLocaleString('es-CO')} predios${cap < rows.length ? ' · mostrando primeros ' + cap + ', exporta CSV para ver todos' : ''})</td>
            <td style="padding:8px 10px;text-align:right;color:#fcd34d;">${fmtHa(areaSum, 1)}</td>
          </tr></tfoot>
        </table>`;
      }
    } else {
      const catBasin = groupSummary(data.sidapBasin, 'categoria', 'areaInBasinHa');
      const catAll = groupSummary(data.sidapAll, 'categoria', 'officialHa');
      const munPred = groupSummary(data.predios, 'municipio', 'area');
      const tipPred = groupSummary(data.predios, 'tipo', 'area');
      const sumBlock = (title, color, arr, areaLabel) => {
        const totA = arr.reduce((a, g) => a + g.area, 0) || 1;
        const totN = arr.reduce((a, g) => a + g.count, 0);
        return `<div style="background:rgba(15,29,54,0.72);border:1px solid #334155;border-radius:10px;padding:12px;">
          <div style="font-size:12px;font-weight:700;color:${color};text-transform:uppercase;letter-spacing:0.04em;margin-bottom:8px;">${title} (${totN})</div>
          ${arr.length ? `<table style="width:100%;border-collapse:collapse;font-size:11.5px;">
            <thead><tr style="color:#94a3b8;font-size:10px;text-transform:uppercase;border-bottom:1px solid #334155;"><th style="text-align:left;padding:4px 0;">Grupo</th><th style="text-align:right;padding:4px 6px;">#</th><th style="text-align:right;padding:4px 0;">${areaLabel}</th><th style="width:82px;padding:4px 0 4px 8px;">Peso</th></tr></thead>
            <tbody>${arr.map(g => {
              const pct = Math.max(0, Math.min(100, (g.area / totA) * 100));
              return `<tr style="border-bottom:1px solid rgba(51,65,85,0.45);">
                <td style="padding:5px 0;color:#e2e8f0;">${esc(g.key)}</td>
                <td style="padding:5px 6px;text-align:right;color:#cbd5e1;">${g.count}</td>
                <td style="padding:5px 0;text-align:right;color:#f8fafc;font-weight:600;">${fmtHa(g.area, 1)}</td>
                <td style="padding:5px 0 5px 8px;"><div style="height:6px;background:#1e293b;border-radius:4px;overflow:hidden;"><div style="width:${pct.toFixed(1)}%;height:100%;background:${color};"></div></div></td>
              </tr>`;
            }).join('')}</tbody>
          </table>` : '<div style="color:#64748b;font-size:12px;">Sin registros para esta cuenca.</div>'}
        </div>`;
      };
      counterHtml = `Síntesis ejecutiva · ${esc(bTitle)}`;
      bodyHtml = `<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(360px,1fr));gap:12px;padding:12px;">
        ${sumBlock('🛡️ SIDAP en Cuenca por Categoría', '#34d399', catBasin, '~ha cuenca')}
        ${sumBlock('🌿 Predios en Cuenca por Municipio', '#fbbf24', munPred, 'Área (ha)')}
        ${tipPred.some(g => g.key !== 'No especificado') ? sumBlock('🌱 Predios por Tipo / Estrategia', '#a3e635', tipPred, 'Área (ha)') : ''}
        ${sumBlock('🗺️ Catálogo SIDAP Antioquia por Categoría', '#38bdf8', catAll, 'Oficial (ha)')}
      </div>`;
    }

    const apCardHtml = wrap.querySelector('#stiDirConsCard');
    apCardHtml.innerHTML = `
      <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:12px;padding:14px 18px 10px;border-bottom:1px solid #1e293b;">
        <div>
          <div style="font-size:15.5px;font-weight:700;color:#6ee7b7;">🛡️ Áreas Protegidas (SIDAP) y 🌿 Predios de Conservación (v7.1)</div>
          <div style="font-size:11.5px;color:#94a3b8;margin-top:3px;">Cuenca activa: <strong style="color:#e2e8f0;">${esc(bTitle)}</strong>${bAreaHa > 0 ? ' (' + fmtHa(bAreaHa, 1) + ' ha)' : ''} · SIDAP cuenca: ${data.sidapBasin.length} · Catálogo SIDAP: ${data.sidapAll.length} · Predios: ${data.predios.length.toLocaleString('es-CO')} (${fmtHa(totalPredHa, 1)} ha)</div>
        </div>
        <button type="button" id="stiDirConsClose" style="background:#1e293b;border:1px solid #475569;color:#f1f5f9;border-radius:7px;padding:6px 12px;font-size:12px;font-weight:700;cursor:pointer;">Cerrar ✕</button>
      </div>
      <div style="display:flex;flex-wrap:wrap;gap:8px;padding:10px 18px 8px;border-bottom:1px solid rgba(51,65,85,0.55);align-items:center;">
        ${tabBtn('sidap_basin', `🛡️ SIDAP en Cuenca (${data.sidapBasin.length})`, { bg: 'rgba(6,95,70,0.65)', bd: '#10b981', fg: '#a7f3d0' })}
        ${tabBtn('sidap_all', `🗺️ Todo SIDAP Antioquia (${data.sidapAll.length})`, { bg: 'rgba(12,74,110,0.65)', bd: '#38bdf8', fg: '#bae6fd' })}
        ${tabBtn('predios_basin', `🌿 Predios en Cuenca (${data.predios.length.toLocaleString('es-CO')})`, { bg: 'rgba(120,53,15,0.65)', bd: '#f59e0b', fg: '#fde68a' })}
        ${tabBtn('resumen', '📊 Resumen', { bg: 'rgba(76,29,149,0.58)', bd: '#a78bfa', fg: '#ede9fe' })}
      </div>
      <div style="display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:8px;padding:8px 18px;background:rgba(15,23,42,0.55);border-bottom:1px solid #1e293b;">
        <div style="display:flex;flex-wrap:wrap;align-items:center;gap:6px;">
          ${filterPillsHtml}
          <span style="color:#94a3b8;font-size:11.5px;margin-left:${filterPillsHtml ? '6px' : '0'};">${counterHtml}</span>
        </div>
        <div style="display:flex;flex-wrap:wrap;align-items:center;gap:7px;">
          ${activeTab !== 'resumen' ? `<input type="text" id="stiDirConsSearch" value="${esc(searchQuery)}" placeholder="Buscar nombre, categoría, mpio..." style="background:#0f172a;border:1px solid #334155;color:#f1f5f9;border-radius:7px;padding:5px 10px;font-size:12px;width:230px;outline:none;"/>` : ''}
          <button type="button" id="stiDirConsMap" style="background:rgba(14,116,144,0.45);border:1px solid #22d3ee;color:#cffafe;border-radius:7px;padding:5px 10px;font-size:11.5px;font-weight:700;cursor:pointer;">🗺️ Ver capa</button>
          <button type="button" id="stiDirConsCsv" style="background:rgba(21,128,61,0.42);border:1px solid #4ade80;color:#dcfce7;border-radius:7px;padding:5px 10px;font-size:11.5px;font-weight:700;cursor:pointer;">⬇️ CSV</button>
          <button type="button" id="stiDirConsPdf" style="background:rgba(13,148,136,0.42);border:1px solid #2dd4bf;color:#ccfbf1;border-radius:7px;padding:5px 10px;font-size:11.5px;font-weight:700;cursor:pointer;">🖨️ Ficha PDF</button>
        </div>
      </div>
      <div style="flex:1;overflow:auto;min-height:220px;">${bodyHtml}</div>
    `;

    apCardHtml.querySelector('#stiDirConsClose')?.addEventListener('click', close);
    apCardHtml.querySelector('#stiDirConsCsv')?.addEventListener('click', exportCSV);
    apCardHtml.querySelector('#stiDirConsPdf')?.addEventListener('click', exportPDF);
    apCardHtml.querySelector('#stiDirConsMap')?.addEventListener('click', () => {
      const btn = document.querySelector('[data-stiview="conservacion"]');
      if (btn) btn.click();
      close();
    });
    apCardHtml.querySelectorAll('[data-dc-tab]').forEach(b => {
      b.addEventListener('click', () => {
        activeTab = b.getAttribute('data-dc-tab');
        subFilter = 'ALL';
        sortKey = 'area';
        sortDir = -1;
        renderModal();
      });
    });
    apCardHtml.querySelectorAll('[data-dc-flt]').forEach(b => {
      b.addEventListener('click', () => {
        subFilter = b.getAttribute('data-dc-flt');
        renderModal();
      });
    });
    apCardHtml.querySelectorAll('[data-dc-sort]').forEach(th => {
      th.addEventListener('click', () => {
        const k = th.getAttribute('data-dc-sort');
        if (sortKey === k) sortDir = -sortDir;
        else { sortKey = k; sortDir = (k === 'nombre' || k === 'categoria' || k === 'nivel' || k === 'municipio' || k === 'vereda' || k === 'tipo') ? 1 : -1; }
        renderModal();
      });
    });
    const inp = apCardHtml.querySelector('#stiDirConsSearch');
    if (inp) {
      inp.addEventListener('input', e => {
        searchQuery = e.target.value;
        const caret = e.target.selectionStart;
        renderModal();
        const inp2 = document.getElementById('stiDirConsSearch');
        if (inp2) { inp2.focus(); try { inp2.setSelectionRange(caret, caret); } catch (_) {} }
      });
    }
  }

  function close() {
    const el = document.getElementById(MODAL_ID);
    if (el) el.remove();
  }

  async function open(tab) {
    if (tab) activeTab = tab;
    subFilter = 'ALL';
    if (window.STIAreasProtegidas && window.STIAreasProtegidas.ensureLoaded) {
      try { await window.STIAreasProtegidas.ensureLoaded(); } catch (_) {}
    }
    let wrap = document.getElementById(MODAL_ID);
    if (!wrap) {
      wrap = document.createElement('div');
      wrap.id = MODAL_ID;
      wrap.style.cssText = 'position:fixed;inset:0;z-index:99999;background:rgba(2,6,23,0.80);backdrop-filter:blur(4px);display:flex;align-items:center;justify-content:center;padding:16px;';
      wrap.innerHTML = '<div id="stiDirConsCard" style="width:min(1160px,96vw);max-height:90vh;background:#0b1426;border:1px solid #334155;border-radius:12px;box-shadow:0 24px 64px rgba(0,0,0,0.65);display:flex;flex-direction:column;overflow:hidden;"></div>';
      wrap.addEventListener('click', e => { if (e.target === wrap) close(); });
      document.body.appendChild(wrap);
    }
    renderModal();
  }

  function attachButtons() {
    const apBox = document.getElementById('stiAreasProtBox');
    if (apBox && !document.getElementById('btnOpenDirSIDAP')) {
      const hdr = apBox.firstElementChild;
      if (hdr) {
        const rightWrap = document.createElement('span');
        rightWrap.style.cssText = 'display:inline-flex;align-items:center;gap:6px;';
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.id = 'btnOpenDirSIDAP';
        btn.textContent = 'Directorio';
        btn.title = 'Abrir Directorio de Areas Protegidas SIDAP y Predios de Conservacion (CSV / Ficha PDF)';
        btn.style.cssText = 'background:rgba(6,95,70,0.62);border:1px solid rgba(52,211,153,0.65);color:#a7f3d0;font-size:0.65rem;font-weight:700;padding:1px 7px;border-radius:5px;cursor:pointer;';
        btn.addEventListener('click', () => open('sidap_basin'));
        const verLbl = hdr.querySelector('label');
        if (verLbl) {
          hdr.replaceChild(rightWrap, verLbl);
          rightWrap.appendChild(btn);
          rightWrap.appendChild(verLbl);
        } else {
          rightWrap.appendChild(btn);
          hdr.appendChild(rightWrap);
        }
      }
    }

    if (!document.getElementById('btnOpenDirPredios')) {
      const labels = document.querySelectorAll('label');
      for (const lb of labels) {
        if (/^\s*Predios\s*\(\d+\)/i.test(lb.textContent || '')) {
          const b = document.createElement('button');
          b.type = 'button';
          b.id = 'btnOpenDirPredios';
          b.textContent = 'Dir.';
          b.title = 'Abrir Directorio de Predios de Conservacion en cuenca';
          b.style.cssText = 'margin-left:5px;background:rgba(120,53,15,0.62);border:1px solid rgba(251,191,36,0.62);color:#fde68a;font-size:0.60rem;font-weight:700;padding:0px 5px;border-radius:4px;cursor:pointer;';
          b.addEventListener('click', e => { e.preventDefault(); e.stopPropagation(); open('predios_basin'); });
          lb.appendChild(b);
          break;
        }
      }
    }
  }

  document.addEventListener('keydown', e => {
    if (e.key === 'Escape' && document.getElementById(MODAL_ID)) close();
  });

  window.STIDirectorioConservacion = { open, close, refresh: renderModal, attachButtons };

  function boot() {
    attachButtons();
    let tries = 0;
    const t = setInterval(() => {
      attachButtons();
      tries++;
      if ((document.getElementById('btnOpenDirSIDAP') && document.getElementById('btnOpenDirPredios')) || tries >= 25) {
        clearInterval(t);
      }
    }, 400);
    window.addEventListener('sti:demo-calibrated', () => setTimeout(attachButtons, 300));
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => setTimeout(boot, 450));
  } else {
    setTimeout(boot, 450);
  }
})();
