/* ============================================================================
   OBSERVATORIO DE INTELIGENCIA HIDROTERRITORIAL v6.9
   Módulo: sti_rurh_epm.js
   Auditoría QA/QC RURH (Concesiones + Vertimientos SIRH/CAR)
   + Catálogo de Aprovechamientos y Trasvases Estratégicos EPM (sin doble conteo)
   ============================================================================ */
(() => {
  const EPM_SYSTEMS = [
    {
      id: 'rg2_manantiales',
      nombre: 'Riogrande II -> PTAP Manantiales (Acueducto Valle de Aburrá)',
      operador: 'EPM',
      tipo: 'acueducto',
      q_m3s: 5.0,
      q_diseno_m3s: 6.0,
      exp_oficial: 'I-1729',
      donante_cod: ['2701-02'],
      donante_nom: ['grande', 'chico'],
      receptor_cod: ['2701-01'],
      receptor_nom: ['aburra', 'medellin'],
      nota: 'Exportación consuntiva desde embalse Riogrande II (137 Mm3). En la matriz oficial Corantioquia figura el expediente I-1729 (19,5 m3/s).'
    },
    {
      id: 'rg2_tasajera',
      nombre: 'Riogrande II -> Central Tasajera / Niquía (Generación intercuenca)',
      operador: 'EPM',
      tipo: 'energia_trasvase',
      q_m3s: 24.0,
      q_diseno_m3s: 32.0,
      exp_oficial: '',
      donante_cod: ['2701-02'],
      donante_nom: ['grande', 'chico'],
      receptor_cod: ['2701-01'],
      receptor_nom: ['aburra', 'medellin'],
      nota: 'Trasvase hidroeléctrico (306 MW Tasajera + 21 MW Niquía). Sale de Río Grande y descarga al Río Medellín/Porce en Barbosa.'
    },
    {
      id: 'lafe_ayura',
      nombre: 'Embalse La Fe -> PTAP La Ayurá (Acueducto Sur/Centro Aburrá)',
      operador: 'EPM',
      tipo: 'acueducto',
      q_m3s: 6.0,
      q_diseno_m3s: 7.8,
      exp_oficial: '',
      donante_cod: ['2308-01-02', '2308-01-01', '2308-01-03', '2308-01'],
      donante_nom: ['la fe', 'pantano', 'buey', 'piedras', 'negro'],
      receptor_cod: ['2701-01'],
      receptor_nom: ['aburra', 'medellin'],
      nota: 'Exportación consuntiva desde sistema La Fe / Pantanillo / Buey / Piedras hacia el Valle de Aburrá.'
    },
    {
      id: 'pb_villahermosa',
      nombre: 'Embalse Piedras Blancas -> PTAP Villa Hermosa',
      operador: 'EPM',
      tipo: 'acueducto',
      q_m3s: 0.80,
      q_diseno_m3s: 1.0,
      exp_oficial: 'I-253',
      donante_cod: ['2701-01-154'],
      donante_nom: ['piedras blancas'],
      receptor_cod: ['2701-01'],
      receptor_nom: ['aburra', 'medellin'],
      nota: 'Captación EPM (798 L/s). En la matriz oficial Corantioquia figura bien georreferenciada bajo el expediente I-253.'
    }
  ];

  let includeEpmAcueducto = true;
  let includeEpmEnergia = false;
  let modalEl = null;
  let modalTab = 'consuntivo';
  let modalSearch = '';

  const nz = (v, d = 0) => (v == null || v === '' || Number.isNaN(Number(v))) ? d : Number(v);
  const fNum = (v, dec = 2) => nz(v, 0).toFixed(dec);
  const fInt = v => Math.round(nz(v, 0)).toLocaleString('es-CO');
  const fLps = v => nz(v, 0).toLocaleString('es-CO', { maximumFractionDigits: 2 });
  const txt = (v, fb = '—') => (v != null && String(v).trim() !== '') ? String(v).trim() : fb;

  function norm(s) {
    return String(s == null ? '' : s)
      .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
      .toLowerCase().trim();
  }

  function matchBasin(ab, codPrefixes, nameTokens) {
    if (!ab) return false;
    const cod = String(ab.codigo || '').trim();
    const nom = norm(ab.nombre || '');
    if (cod && cod.startsWith('2308-01-04') && codPrefixes.includes('2308-01')) return false;
    if (cod && codPrefixes.some(p => cod === p || cod.startsWith(p))) return true;
    if (nom && nameTokens.some(t => nom.includes(t))) return true;
    return false;
  }

  function getBasinEpmContext(ab, rows) {
    if (!ab) return { exports: [], imports: [], qExpAcu: 0, qExpEne: 0, qImpAcu: 0, qImpEne: 0, alreadyInRurh: [] };
    const expSet = new Set((rows || []).map(r => String(r.expediente || '').trim().toUpperCase()));
    const exports = [], imports = [], alreadyInRurh = [];
    let qExpAcu = 0, qExpEne = 0, qImpAcu = 0, qImpEne = 0;

    for (const sys of EPM_SYSTEMS) {
      const isDonor = matchBasin(ab, sys.donante_cod, sys.donante_nom);
      const isRecip = matchBasin(ab, sys.receptor_cod, sys.receptor_nom);
      const present = sys.exp_oficial && expSet.has(sys.exp_oficial.toUpperCase());
      if (isDonor && !(isRecip && String(ab.codigo || '') === '2701-01')) {
        exports.push(Object.assign({}, sys, { presentInRurh: !!present }));
        if (present) {
          alreadyInRurh.push(sys.exp_oficial);
        } else {
          if (sys.tipo === 'acueducto') qExpAcu += sys.q_m3s;
          else qExpEne += sys.q_m3s;
        }
      } else if (isRecip) {
        imports.push(sys);
        if (sys.tipo === 'acueducto') qImpAcu += sys.q_m3s;
        else qImpEne += sys.q_m3s;
      }
    }
    return { exports, imports, qExpAcu, qExpEne, qImpAcu, qImpEne, alreadyInRurh };
  }

  function classifyRowClient(c) {
    if (c.qa_clase) return c;
    const est = norm(c.estado);
    const uso = norm(c.uso);
    const usr = norm(c.usuario);
    const pre = norm(c.predio);
    const q = nz(c.q_lps, 0);

    const isEnt = /(empresa|e\.?s\.?p|acueducto|asociaci|municipio|alcald|junta|corporaci|epm|aguas|p.blicas|consorcio|comit|vereda|cooperativa|fundaci|hospital|universidad|hidroel|generad|energ|cementos|fideicom|patrimonio|autonom)/.test(usr);
    const isTermo = (/(termoel)/.test(pre) || /(termoel)/.test(usr)) && uso.includes('industr');
    const isNoReg = !uso || ['no registrado', 'no especificado', 'sin informacion', 'null'].includes(uso);
    const isAnon  = !usr || ['no registrado', 'null'].includes(usr);

    let qa_clase = 'consuntivo', qa_motivo = 'Vigente consuntivo', f_cons = 1.0;
    if (est.startsWith('archiv')) {
      qa_clase = 'archivado'; qa_motivo = 'Expediente archivado / no vigente'; f_cons = 0.0;
    } else if (isNoReg && isAnon && q > 1500) {
      qa_clase = 'cuarentena'; qa_motivo = 'Registro anónimo sin uso >1.500 L/s'; f_cons = 0.0;
    } else if (!isEnt && q > 250 && /(domest|pecuar|agric|ariete)/.test(uso)) {
      qa_clase = 'cuarentena'; qa_motivo = 'Particular >250 L/s (posible error L/d o 1000x)'; f_cons = 0.0;
    } else if (!isEnt && q > 1000 && /(acuic|piscic)/.test(uso)) {
      qa_clase = 'cuarentena'; qa_motivo = 'Acuícola particular >1.000 L/s (posible error escala)'; f_cons = 0.0;
    } else if (uso.includes('industr') && !isTermo && !isEnt && q > 1500) {
      qa_clase = 'cuarentena'; qa_motivo = 'Industrial atípico >1.500 L/s (posible m3/h->L/s)'; f_cons = 0.0;
    } else if (/(generaci|energ|hidroel)/.test(uso)) {
      qa_clase = 'no_consuntivo'; qa_motivo = 'Generación energía intra-cuenca (retorno ~100%)'; f_cons = 0.0;
    } else if (isTermo) {
      qa_clase = 'no_consuntivo'; qa_motivo = 'Enfriamiento termoeléctrico (5% consuntivo)'; f_cons = 0.05;
    } else if (/(acuic|piscic)/.test(uso)) {
      qa_clase = 'no_consuntivo'; qa_motivo = 'Acuícola flujo continuo (5% consuntivo neto)'; f_cons = 0.05;
    } else if (uso.includes('ariete')) {
      qa_clase = 'no_consuntivo'; qa_motivo = 'Ariete hidráulico (10% consuntivo)'; f_cons = 0.10;
    } else if (uso.includes('recreat')) {
      qa_clase = 'no_consuntivo'; qa_motivo = 'Uso recreativo (10% consuntivo)'; f_cons = 0.10;
    }
    return Object.assign({}, c, { qa_clase, qa_motivo, f_cons });
  }

  function applyRurhQAAndEpm(extData, ab) {
    if (!extData || !extData.rurh_resumen) return extData;
    const rSum = extData.rurh_resumen;
    const rows = Array.isArray(extData.concesiones_rurh) ? extData.concesiones_rurh.map(classifyRowClient) : [];
    extData.concesiones_rurh = rows;

    const isServerQA = (rSum.qa_version === 'v6.7' || rSum.qa_version === 'v6.9_maestra');
    if (!isServerQA && !rSum._clientQaDone) {
      const qBruto = nz(rSum.q_total_lps, 0);
      let qCons = 0, qNoCons = 0, qNoConsNeto = 0, qArch = 0, qCuar = 0;
      let nCons = 0, nNoCons = 0, nArch = 0, nCuar = 0;
      for (const r of rows) {
        const q = nz(r.q_lps, 0);
        if (r.qa_clase === 'archivado' || r.qa_clase === 'vencido') { qArch += q; nArch++; }
        else if (r.qa_clase === 'cuarentena') { qCuar += q; nCuar++; }
        else if (r.qa_clase === 'no_consuntivo') { qNoCons += q; qNoConsNeto += q * nz(r.f_cons, 0); nNoCons++; }
        else { qCons += q; nCons++; }
      }
      const tailLps = Math.max(0, qBruto - (qCons + qNoCons + qArch + qCuar));
      const qDepLps = qCons + qNoConsNeto + tailLps;

      rSum.q_bruto_lps = Number(qBruto.toFixed(2));
      rSum.q_bruto_m3s = Number((qBruto / 1000).toFixed(4));
      rSum.q_depurado_lps = Number(qDepLps.toFixed(2));
      rSum.q_depurado_m3s = Number((qDepLps / 1000).toFixed(4));
      rSum.q_consuntivo_m3s = Number(((qCons + tailLps) / 1000).toFixed(4));
      rSum.q_no_consuntivo_m3s = Number((qNoCons / 1000).toFixed(4));
      rSum.q_archivado_m3s = Number((qArch / 1000).toFixed(4));
      rSum.q_cuarentena_m3s = Number((qCuar / 1000).toFixed(4));
      rSum.n_consuntivos = nCons;
      rSum.n_no_consuntivos = nNoCons;
      rSum.n_archivados = nArch;
      rSum.n_cuarentena = nCuar;
      rSum.qa_source = 'client_fallback';
      rSum._clientQaDone = true;
    } else if (isServerQA) {
      rSum.qa_source = rSum.qa_version === 'v6.9_maestra' ? 'maestra_sirh_car' : 'postgis_rpc';
    }

    const epm = getBasinEpmContext(ab, rows);
    const epmAddM3s = (includeEpmAcueducto ? epm.qExpAcu : 0) + (includeEpmEnergia ? epm.qExpEne : 0);
    const baseDepM3s = nz(rSum.q_depurado_m3s, nz(rSum.q_total_m3s, 0));
    const finalM3s = Number((baseDepM3s + epmAddM3s).toFixed(4));

    rSum.epm = epm;
    rSum.q_epm_add_m3s = Number(epmAddM3s.toFixed(4));
    rSum.q_total_m3s = finalM3s;
    rSum.q_total_lps = Number((finalM3s * 1000).toFixed(2));
    return extData;
  }

  function renderSummaryBoxHTML(rSum) {
    const ext = window.STICapasExt && window.STICapasExt.getData && window.STICapasExt.getData();
    const vSum = (ext && ext.vertimientos_resumen) || null;
    const syncM = (ext && ext.sync_meta) || null;

    const dep = nz(rSum.q_depurado_m3s, nz(rSum.q_total_m3s, 0));
    const tot = nz(rSum.q_total_m3s, 0);
    const bru = nz(rSum.q_bruto_m3s, tot);
    const noC = nz(rSum.q_no_consuntivo_m3s, 0);
    const arc = nz(rSum.q_archivado_m3s, 0);
    const cua = nz(rSum.q_cuarentena_m3s, 0);
    const nArch = nz(rSum.n_archivados, 0);
    const nCuar = nz(rSum.n_cuarentena, 0);
    const epm = rSum.epm || { exports: [], imports: [], qExpAcu: 0, qExpEne: 0, qImpAcu: 0, qImpEne: 0, alreadyInRurh: [] };
    const hasImp = (epm.qImpAcu > 0) || (epm.qImpEne > 0);
    const impEneTxt = epm.qImpEne > 0 ? (' · <strong>+' + fNum(epm.qImpEne, 1) + ' m³/s</strong> descarga Tasajera') : '';

    let epmBlock = '';
    if (epm.exports.length || epm.imports.length) {
      epmBlock += '<div style="margin-top:5px;padding-top:5px;border-top:1px dashed rgba(56,189,248,0.35);">';
      epmBlock += '<div style="color:#7dd3fc;font-weight:700;font-size:10.3px;">⚡ Trasvases Estratégicos EPM en cuenca:</div>';
      if (epm.alreadyInRurh && epm.alreadyInRurh.length) {
        epmBlock += '<div style="margin-top:2px;font-size:10px;color:#34d399;">✓ Acueducto EPM (' + epm.alreadyInRurh.join(', ') + ') ya incluido en RURH oficial (sin doble conteo)</div>';
      }
      if (epm.qExpAcu > 0) {
        epmBlock += '<label style="display:flex;align-items:center;gap:5px;margin-top:2px;cursor:pointer;font-size:10.2px;color:#e2e8f0;">' +
          '<input type="checkbox" id="chkEpmAcu" ' + (includeEpmAcueducto ? 'checked' : '') + ' />' +
          '<span>Export. Acueducto EPM: <strong style="color:#38bdf8;">+' + fNum(epm.qExpAcu, 2) + ' m³/s</strong></span></label>';
      }
      if (epm.qExpEne > 0) {
        epmBlock += '<label style="display:flex;align-items:center;gap:5px;margin-top:2px;cursor:pointer;font-size:10.2px;color:#cbd5e1;">' +
          '<input type="checkbox" id="chkEpmEne" ' + (includeEpmEnergia ? 'checked' : '') + ' />' +
          '<span>Trasvase Energía (Tasajera): <strong style="color:#fbbf24;">+' + fNum(epm.qExpEne, 1) + ' m³/s</strong></span></label>';
      }
      if (hasImp) {
        epmBlock += '<div style="margin-top:2px;font-size:10px;color:#6ee7b7;">Aporte importado EPM: <strong>+' +
          fNum(epm.qImpAcu, 2) + ' m³/s</strong> potab.' + impEneTxt + '</div>';
      }
      epmBlock += '</div>';
    }

    let vertBlock = '';
    if (vSum && nz(vSum.total_registros, 0) > 0) {
      vertBlock = '<div style="margin-top:4px;padding-top:4px;border-top:1px dashed rgba(168,85,247,0.35);font-size:10px;color:#d8b4fe;">' +
        '🚱 Vertimientos SIRH: <strong>' + fNum(vSum.q_vigente_m3s, 3) + ' m³/s</strong> vig. (' +
        nz(vSum.n_vigentes, 0) + ' vig. · ' + nz(vSum.n_vencidos, 0) + ' venc. · Total ' + fNum(vSum.q_total_m3s, 3) + ' m³/s)</div>';
    }

    const syncTag = (syncM && syncM.lote_sync)
      ? ('<div style="margin-top:3px;font-size:9.3px;color:#64748b;">Sync semestral SIRH/CAR: ' + txt(syncM.lote_sync, '') + '</div>')
      : '';

    return '<div style="display:flex;justify-content:space-between;align-items:center;gap:6px;">' +
      '<span>RURH Consuntivo (IUA): <strong style="color:#34d399;">' + fNum(tot, 3) + ' m³/s</strong></span>' +
      '<button type="button" id="btnAuditRurh" class="btn sm" style="padding:1px 7px;font-size:10px;border-color:#f472b6;color:#f9a8d4;">🔍 Auditar RURH</button>' +
      '</div>' +
      '<div style="font-size:10px;color:#cbd5e1;margin-top:3px;line-height:1.4;">' +
      'Base RURH depurada: <strong>' + fNum(dep, 3) + ' m³/s</strong> (' + fInt(rSum.total_registros) + ' conc.)' +
      ' · No consunt.: <strong style="color:#7dd3fc;">' + fNum(noC, 2) + ' m³/s</strong><br/>' +
      '<span style="color:#94a3b8;">Bruto: ' + fNum(bru, 2) + ' m³/s · Excluidos: ' +
      nArch + ' venc./arch. (' + fNum(arc, 2) + ') · ' + nCuar + ' cuar. (' + fNum(cua, 2) + ' m³/s)</span>' +
      '</div>' + vertBlock + epmBlock + syncTag;
  }

  function bindSummaryControls() {
    document.getElementById('btnAuditRurh')?.addEventListener('click', () => openAuditModal());
    const reApply = () => {
      const ext = window.STICapasExt && window.STICapasExt.getData && window.STICapasExt.getData();
      const ab = window.STISupabase && window.STISupabase.getActiveBasin && window.STISupabase.getActiveBasin();
      if (ext) {
        applyRurhQAAndEpm(ext, ab);
        if (window.STICapasExt && window.STICapasExt.refreshUI) window.STICapasExt.refreshUI();
        if (window.STIHidroPecuaria && window.STIHidroPecuaria.refreshUI) window.STIHidroPecuaria.refreshUI();
        if (window.STIServicios && window.STIServicios.refresh) window.STIServicios.refresh();
        if (typeof App !== 'undefined' && App && App.render) App.render();
      }
    };
    document.getElementById('chkEpmAcu')?.addEventListener('change', e => { includeEpmAcueducto = e.target.checked; reApply(); });
    document.getElementById('chkEpmEne')?.addEventListener('change', e => { includeEpmEnergia = e.target.checked; reApply(); });
  }

  function exportAuditPdf(rows, rSum, basinName, isVert) {
    const trs = rows.slice(0, 250).map(r => (
      '<tr><td><strong>' + txt(isVert ? r.autoridad : r.usuario, 'No Registrado') + '</strong><br/><span style="color:#64748b;font-size:9.5px;">' + txt(r.expediente, '') + '</span></td>' +
      '<td>' + txt(isVert ? r.tipo : r.uso) + '</td>' +
      '<td style="text-align:right;font-weight:700;padding-right:12px;">' + fLps(isVert ? r.q_vert_lps : r.q_lps) + '</td>' +
      '<td>' + txt(r.estado) + '</td>' +
      '<td>' + txt(r.municipio) + '</td>' +
      '<td>' + txt(isVert ? r.fuente_receptora : r.fuente) + '</td>' +
      '<td>' + txt(r.qa_clase, '') + ' · ' + txt(r.qa_motivo, '') + '</td></tr>'
    )).join('');

    const sub = isVert
      ? ('Vertimientos SIRH — Total registros exportados: <strong>' + rows.length + '</strong>')
      : ('Consuntivo depurado: <strong>' + fNum(rSum.q_depurado_m3s, 3) + ' m³/s</strong>' +
         ' · Trasvase EPM: <strong>+' + fNum(rSum.q_epm_add_m3s, 2) + ' m³/s</strong>' +
         ' · No consuntivo: ' + fNum(rSum.q_no_consuntivo_m3s, 2) + ' m³/s' +
         ' · Venc./Archiv.: ' + fNum(rSum.q_archivado_m3s, 2) + ' m³/s' +
         ' · Cuarentena: ' + fNum(rSum.q_cuarentena_m3s, 2) + ' m³/s');

    const html = '<!DOCTYPE html><html lang="es"><head><meta charset="UTF-8"/><title>Auditoría RURH — ' + basinName + '</title>' +
      '<style>body{font-family:Segoe UI,system-ui,sans-serif;margin:16px;color:#0f172a;background:#f1f5f9;}' +
      '.sheet{max-width:1100px;margin:0 auto;background:#fff;padding:18px 22px;border-radius:10px;}' +
      'h1{margin:0 0 4px;font-size:17px;color:#0c4a6e;}.sub{font-size:11.5px;color:#475569;margin-bottom:10px;}' +
      'table{width:100%;border-collapse:collapse;font-size:10.5px;}th,td{padding:5px 6px;border-bottom:1px solid #cbd5e1;vertical-align:top;}' +
      'th{background:#e2e8f0;text-align:left;font-size:9.8px;text-transform:uppercase;}.bar{display:flex;justify-content:flex-end;margin-bottom:10px;}' +
      'button{border:none;border-radius:6px;padding:7px 14px;background:#0284c7;color:#fff;font-weight:600;cursor:pointer;}' +
      '@media print{@page{size:letter landscape;margin:10mm;}body{background:#fff;margin:0;}.bar{display:none;}.sheet{padding:0;}}</style></head><body>' +
      '<div class="bar"><button onclick="window.print()">🖨️ Imprimir / Guardar PDF</button></div>' +
      '<div class="sheet"><h1>Auditoría QA/QC RURH (' + (isVert ? 'Vertimientos' : 'Concesiones') + ') — ' + basinName + '</h1>' +
      '<div class="sub">' + sub + '</div>' +
      '<table><thead><tr><th>' + (isVert ? 'Autoridad / Expediente' : 'Usuario / Expediente') + '</th><th>' + (isVert ? 'Tipo Vert.' : 'Uso') + '</th><th style="text-align:right;padding-right:12px;">Q (L/s)</th><th>Estado</th><th>Municipio</th><th>' + (isVert ? 'Fuente Receptora' : 'Fuente') + '</th><th>Dictamen QA/QC</th></tr></thead>' +
      '<tbody>' + trs + '</tbody></table></div></body></html>';

    const w = window.open('', '_blank');
    if (w) { w.document.write(html); w.document.close(); }
  }

  function openAuditModal(tab) {
    if (tab) modalTab = tab;
    const ext = window.STICapasExt && window.STICapasExt.getData && window.STICapasExt.getData();
    const ab = window.STISupabase && window.STISupabase.getActiveBasin && window.STISupabase.getActiveBasin();
    if (!ext || !ext.rurh_resumen) return;

    const rSum = ext.rurh_resumen;
    const rows = Array.isArray(ext.concesiones_rurh) ? ext.concesiones_rurh : [];
    const vertRows = Array.isArray(ext.vertimientos_rurh) ? ext.vertimientos_rurh : [];
    const vSum = ext.vertimientos_resumen || { total_registros: 0, n_vigentes: 0, n_vencidos: 0, q_vigente_m3s: 0, q_total_m3s: 0 };
    const basinName = ab ? (ab.nombre + ' (' + ab.codigo + ')') : 'Cuenca activa';

    if (!modalEl) {
      modalEl = document.createElement('div');
      modalEl.id = 'stiRurhAuditModal';
      modalEl.style.cssText = 'position:fixed;inset:0;z-index:99999;display:none;background:rgba(2,6,23,0.88);align-items:center;justify-content:center;padding:14px;';
      modalEl.addEventListener('click', e => { if (e.target === modalEl) modalEl.style.display = 'none'; });
      document.body.appendChild(modalEl);
    }

    const byClass = cls => cls === 'archivado'
      ? rows.filter(r => r.qa_clase === 'archivado' || r.qa_clase === 'vencido')
      : rows.filter(r => r.qa_clase === cls);
    const q = norm(modalSearch);
    let bodyHtml = '';
    let currentRows = [];

    if (modalTab === 'epm') {
      const epmRows = EPM_SYSTEMS.map(s => {
        const isAcu = s.tipo === 'acueducto';
        const pillBg = isAcu ? 'rgba(56,189,248,0.2)' : 'rgba(251,191,36,0.2)';
        const pillFg = isAcu ? '#7dd3fc' : '#fde68a';
        const pillLbl = isAcu ? 'Acueducto (Consuntivo)' : 'Energía Intercuenca';
        return '<tr style="border-bottom:1px solid rgba(148,163,184,0.16);"><td style="padding:6px;"><strong>' + s.nombre + '</strong><div style="font-size:10px;color:#94a3b8;">' + s.nota + '</div></td>' +
          '<td style="padding:6px;"><span style="padding:2px 6px;border-radius:999px;font-size:10px;background:' + pillBg + ';color:' + pillFg + ';">' + pillLbl + '</span></td>' +
          '<td style="padding:6px 14px 6px 6px;text-align:right;font-weight:700;color:#34d399;white-space:nowrap;">' + fNum(s.q_m3s, 2) + ' m³/s</td>' +
          '<td style="padding:6px 14px 6px 6px;text-align:right;color:#cbd5e1;white-space:nowrap;">' + fNum(s.q_diseno_m3s, 1) + ' m³/s</td>' +
          '<td style="padding:6px;font-size:10.5px;">' + s.donante_cod.join(', ') + '</td>' +
          '<td style="padding:6px;font-size:10.5px;">' + s.receptor_cod.join(', ') + '</td></tr>';
      }).join('');
      bodyHtml = '<div style="margin-top:10px;font-size:11.5px;color:#cbd5e1;">Catálogo de aprovechamientos estratégicos de EPM. Si el expediente oficial (p. ej. I-1729 o I-253) ya está cargado en la matriz maestra de la cuenca, el motor evita automáticamente el doble conteo.</div>' +
        '<div style="overflow-x:auto;margin-top:8px;"><table style="width:100%;border-collapse:collapse;font-size:11px;">' +
        '<thead><tr style="background:#0f172a;color:#7dd3fc;font-size:10px;text-transform:uppercase;">' +
        '<th style="padding:6px;text-align:left;">Sistema / Trasvase EPM</th><th style="padding:6px;text-align:left;">Tipo</th>' +
        '<th style="padding:6px 14px 6px 6px;text-align:right;">Q medio op.</th><th style="padding:6px 14px 6px 6px;text-align:right;">Q diseño</th>' +
        '<th style="padding:6px;text-align:left;">Donante</th><th style="padding:6px;text-align:left;">Receptora</th></tr></thead>' +
        '<tbody>' + epmRows + '</tbody></table></div>';
    } else if (modalTab === 'vertimientos') {
      currentRows = vertRows;
      if (q) {
        currentRows = currentRows.filter(r => norm([r.autoridad, r.expediente, r.tipo, r.municipio, r.fuente_receptora, r.estado].join(' ')).includes(q));
      }
      const trs = currentRows.slice(0, 120).map(r => {
        const qCol = r.qa_clase === 'vencido' ? '#fbbf24' : '#d8b4fe';
        return '<tr style="border-bottom:1px solid rgba(148,163,184,0.16);"><td style="padding:6px;"><strong>' + txt(r.autoridad) + '</strong><div style="font-size:10px;color:#94a3b8;">' + txt(r.expediente, '') + '</div></td>' +
          '<td style="padding:6px;">' + txt(r.tipo) + '</td>' +
          '<td style="padding:6px 16px 6px 6px;text-align:right;font-weight:700;white-space:nowrap;color:' + qCol + ';">' + fLps(r.q_vert_lps) + '</td>' +
          '<td style="padding:6px 8px;">' + txt(r.estado) + (r.vigencia_fin ? ('<div style="font-size:9.5px;color:#94a3b8;">' + r.vigencia_fin + '</div>') : '') + '</td>' +
          '<td style="padding:6px;">' + txt(r.municipio) + '</td>' +
          '<td style="padding:6px;font-size:10.5px;">' + txt(r.fuente_receptora) + '</td>' +
          '<td style="padding:6px;font-size:10px;color:#cbd5e1;">' + txt(r.qa_motivo, r.qa_clase) + '</td></tr>';
      }).join('') || '<tr><td colspan="7" style="text-align:center;padding:14px;color:#94a3b8;">Sin puntos de vertimiento SIRH registrados en esta cuenca.</td></tr>';

      bodyHtml = '<div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;margin-top:10px;">' +
        '<span style="font-size:11px;color:#d8b4fe;">Vertimientos SIRH: <strong>' + nz(vSum.total_registros, 0) + '</strong> puntos (' + nz(vSum.n_vigentes, 0) + ' vigentes: <strong>' + fNum(vSum.q_vigente_m3s, 3) + ' m³/s</strong> · ' + nz(vSum.n_vencidos, 0) + ' vencidos)</span>' +
        '<div style="display:flex;gap:6px;align-items:center;">' +
        '<input type="text" id="rurhSearchInp" value="' + modalSearch.replace(/"/g, '&quot;') + '" placeholder="Buscar expediente, fuente, municipio..." style="background:#0f172a;color:#e2e8f0;border:1px solid rgba(168,85,247,0.5);border-radius:6px;padding:4px 8px;font-size:11.5px;width:230px;" />' +
        '<button type="button" id="btnRurhPdf" class="btn sm" style="border-color:#38bdf8;color:#7dd3fc;">🖨️ Auditoría PDF</button></div></div>' +
        '<div style="overflow-x:auto;margin-top:8px;"><table style="width:100%;border-collapse:collapse;font-size:11px;">' +
        '<thead><tr style="background:#0f172a;color:#d8b4fe;font-size:10px;text-transform:uppercase;">' +
        '<th style="padding:6px;text-align:left;">Autoridad / Expediente</th><th style="padding:6px;text-align:left;">Tipo Vertimiento</th>' +
        '<th style="padding:6px 16px 6px 6px;text-align:right;">Q (L/s)</th><th style="padding:6px 8px;text-align:left;">Estado</th>' +
        '<th style="padding:6px;text-align:left;">Municipio</th><th style="padding:6px;text-align:left;">Fuente Receptora</th>' +
        '<th style="padding:6px;text-align:left;">Dictamen QA/QC</th></tr></thead>' +
        '<tbody>' + trs + '</tbody></table></div>';
    } else {
      currentRows = modalTab === 'all' ? rows : byClass(modalTab);
      if (q) {
        currentRows = currentRows.filter(r => norm([r.usuario, r.autoridad, r.expediente, r.uso, r.municipio, r.fuente, r.qa_motivo].join(' ')).includes(q));
      }
      const trs = currentRows.slice(0, 120).map(r => {
        const qCol = r.qa_clase === 'cuarentena' ? '#f87171' : ((r.qa_clase === 'archivado' || r.qa_clase === 'vencido') ? '#94a3b8' : '#34d399');
        return '<tr style="border-bottom:1px solid rgba(148,163,184,0.16);"><td style="padding:6px;"><strong>' + txt(r.usuario, txt(r.autoridad, 'No Registrado')) + '</strong><div style="font-size:10px;color:#94a3b8;">' + txt(r.expediente, '') + (r.autoridad ? (' · ' + r.autoridad) : '') + '</div></td>' +
          '<td style="padding:6px;">' + txt(r.uso) + '</td>' +
          '<td style="padding:6px 16px 6px 6px;text-align:right;font-weight:700;white-space:nowrap;color:' + qCol + ';">' + fLps(r.q_lps) + '</td>' +
          '<td style="padding:6px 8px;">' + txt(r.estado) + (r.vigencia_fin ? ('<div style="font-size:9.5px;color:#94a3b8;">' + r.vigencia_fin + '</div>') : '') + '</td>' +
          '<td style="padding:6px;">' + txt(r.municipio) + '</td>' +
          '<td style="padding:6px;font-size:10.5px;">' + txt(r.fuente) + '</td>' +
          '<td style="padding:6px;font-size:10px;color:#cbd5e1;">' + txt(r.qa_motivo, r.qa_clase) + '</td></tr>';
      }).join('') || '<tr><td colspan="7" style="text-align:center;padding:14px;color:#94a3b8;">Sin concesiones en esta categoría dentro del Top 600 cargado.</td></tr>';

      bodyHtml = '<div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;margin-top:10px;">' +
        '<span style="font-size:11px;color:#cbd5e1;">Mostrando ' + Math.min(120, currentRows.length) + ' de <strong>' + currentRows.length + '</strong> registros (Top 600 por caudal en cuenca)</span>' +
        '<div style="display:flex;gap:6px;align-items:center;">' +
        '<input type="text" id="rurhSearchInp" value="' + modalSearch.replace(/"/g, '&quot;') + '" placeholder="Buscar usuario, municipio, fuente..." style="background:#0f172a;color:#e2e8f0;border:1px solid rgba(244,114,182,0.45);border-radius:6px;padding:4px 8px;font-size:11.5px;width:230px;" />' +
        '<button type="button" id="btnRurhPdf" class="btn sm" style="border-color:#38bdf8;color:#7dd3fc;">🖨️ Auditoría PDF</button></div></div>' +
        '<div style="overflow-x:auto;margin-top:8px;"><table style="width:100%;border-collapse:collapse;font-size:11px;">' +
        '<thead><tr style="background:#0f172a;color:#f9a8d4;font-size:10px;text-transform:uppercase;">' +
        '<th style="padding:6px;text-align:left;">Usuario / Expediente</th><th style="padding:6px;text-align:left;">Uso</th>' +
        '<th style="padding:6px 16px 6px 6px;text-align:right;">Q (L/s)</th><th style="padding:6px 8px;text-align:left;">Estado / Vig.</th>' +
        '<th style="padding:6px;text-align:left;">Municipio</th><th style="padding:6px;text-align:left;">Fuente</th>' +
        '<th style="padding:6px;text-align:left;">Dictamen QA/QC</th></tr></thead>' +
        '<tbody>' + trs + '</tbody></table></div>';
    }

    const tabBtn = (id, lbl, col, bg) => {
      const st = modalTab === id ? ('border-color:' + col + ';color:' + col + ';background:' + bg + ';') : '';
      return '<button type="button" class="btn sm rq-tab" data-t="' + id + '" style="' + st + '">' + lbl + '</button>';
    };

    const motorLbl = rSum.qa_source === 'maestra_sirh_car'
      ? 'Matriz Maestra SIRH/CAR Depurada (Sync Semestral)'
      : (rSum.qa_source === 'postgis_rpc' ? 'PostGIS (100% registros)' : 'Cliente (Top 600)');

    modalEl.innerHTML = '<div style="width:min(1180px,96vw);max-height:90vh;overflow-y:auto;background:#0b1426;border:1px solid #f472b6;border-radius:10px;padding:16px 18px;color:#e2e8f0;box-shadow:0 18px 46px rgba(0,0,0,0.82);">' +
      '<div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;border-bottom:1px solid rgba(244,114,182,0.3);padding-bottom:8px;">' +
      '<div><strong style="font-size:14.5px;color:#f9a8d4;">🔍 Auditoría QA/QC RURH (Concesiones + Vertimientos SIRH/CAR) · v6.9</strong>' +
      '<div style="font-size:11px;color:#94a3b8;">Cuenca: <strong style="color:#e2e8f0;">' + basinName + '</strong> · Motor: ' + motorLbl + '</div></div>' +
      '<button type="button" id="btnRurhClose" class="btn sm">Cerrar ✕</button></div>' +
      '<div style="display:grid;grid-template-columns:repeat(5,1fr);gap:8px;margin-top:10px;">' +
      '<div style="background:#0f172a;border:1px solid #10b981;border-radius:7px;padding:8px 10px;"><div style="font-size:9.5px;color:#94a3b8;text-transform:uppercase;">IUA Consuntivo Final</div><div style="font-size:16px;font-weight:700;color:#34d399;">' + fNum(rSum.q_total_m3s, 3) + ' m³/s</div><div style="font-size:9.5px;color:#cbd5e1;">RURH ' + fNum(rSum.q_depurado_m3s, 3) + ' + EPM ' + fNum(rSum.q_epm_add_m3s, 2) + '</div></div>' +
      '<div style="background:#0f172a;border:1px solid #38bdf8;border-radius:7px;padding:8px 10px;"><div style="font-size:9.5px;color:#94a3b8;text-transform:uppercase;">No Consuntivo</div><div style="font-size:16px;font-weight:700;color:#7dd3fc;">' + fNum(rSum.q_no_consuntivo_m3s, 3) + ' m³/s</div><div style="font-size:9.5px;color:#cbd5e1;">' + nz(rSum.n_no_consuntivos, 0) + ' reg. (Energía/Acuíc.)</div></div>' +
      '<div style="background:#0f172a;border:1px solid #a855f7;border-radius:7px;padding:8px 10px;"><div style="font-size:9.5px;color:#94a3b8;text-transform:uppercase;">Vertimientos SIRH</div><div style="font-size:16px;font-weight:700;color:#d8b4fe;">' + fNum(vSum.q_vigente_m3s, 3) + ' m³/s</div><div style="font-size:9.5px;color:#cbd5e1;">' + nz(vSum.n_vigentes, 0) + ' vig. · ' + nz(vSum.n_vencidos, 0) + ' venc.</div></div>' +
      '<div style="background:#0f172a;border:1px solid #64748b;border-radius:7px;padding:8px 10px;"><div style="font-size:9.5px;color:#94a3b8;text-transform:uppercase;">Vencidos / Archiv.</div><div style="font-size:16px;font-weight:700;color:#cbd5e1;">' + fNum(rSum.q_archivado_m3s, 3) + ' m³/s</div><div style="font-size:9.5px;color:#94a3b8;">' + nz(rSum.n_archivados, 0) + ' reg. no vigentes</div></div>' +
      '<div style="background:#0f172a;border:1px solid #475569;border-radius:7px;padding:8px 10px;"><div style="font-size:9.5px;color:#94a3b8;text-transform:uppercase;">Bruto Maestra</div><div style="font-size:16px;font-weight:700;color:#e2e8f0;">' + fNum(rSum.q_bruto_m3s, 3) + ' m³/s</div><div style="font-size:9.5px;color:#94a3b8;">' + fInt(rSum.total_registros) + ' conc. totales</div></div>' +
      '</div>' +
      '<div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:10px;">' +
      tabBtn('consuntivo', '✅ Consuntivos (' + byClass('consuntivo').length + ')', '#34d399', 'rgba(16,185,129,0.16)') +
      tabBtn('no_consuntivo', '💧 No Consuntivos (' + byClass('no_consuntivo').length + ')', '#38bdf8', 'rgba(56,189,248,0.16)') +
      tabBtn('vertimientos', '🚱 Vertimientos SIRH (' + vertRows.length + ')', '#d8b4fe', 'rgba(168,85,247,0.18)') +
      tabBtn('archivado', '🗄️ Vencidos / Archiv. (' + byClass('archivado').length + ')', '#94a3b8', 'rgba(148,163,184,0.16)') +
      tabBtn('cuarentena', '⚠️ Cuarentena QA (' + byClass('cuarentena').length + ')', '#ef4444', 'rgba(239,68,68,0.16)') +
      tabBtn('epm', '⚡ Trasvases EPM (' + EPM_SYSTEMS.length + ')', '#f59e0b', 'rgba(245,158,11,0.16)') +
      '</div>' + bodyHtml + '</div>';

    modalEl.style.display = 'flex';
    document.getElementById('btnRurhClose')?.addEventListener('click', () => { modalEl.style.display = 'none'; });
    modalEl.querySelectorAll('.rq-tab').forEach(b => b.addEventListener('click', () => openAuditModal(b.dataset.t)));
    document.getElementById('btnRurhPdf')?.addEventListener('click', () => exportAuditPdf(currentRows, rSum, basinName, modalTab === 'vertimientos'));
    const inp = document.getElementById('rurhSearchInp');
    inp?.addEventListener('input', () => {
      modalSearch = inp.value;
      openAuditModal();
      const again = document.getElementById('rurhSearchInp');
      if (again) { again.focus(); again.setSelectionRange(again.value.length, again.value.length); }
    });
  }

  window.STIRurhQA = {
    applyRurhQAAndEpm,
    renderSummaryBoxHTML,
    bindSummaryControls,
    openAuditModal,
    getBasinEpmContext,
    EPM_SYSTEMS
  };
})();