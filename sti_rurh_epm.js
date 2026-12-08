/* ============================================================================
   OBSERVATORIO DE INTELIGENCIA HIDROTERRITORIAL v6.7
   Módulo: sti_rurh_epm.js
   Auditoría QA/QC RURH (Consuntivo vs No Consuntivo vs Cuarentena/Archivado)
   + Catálogo de Aprovechamientos y Trasvases Estratégicos EPM
   ============================================================================ */
(() => {
  const EPM_SYSTEMS = [
    {
      id: 'rg2_manantiales',
      nombre: 'Riogrande II → PTAP Manantiales (Acueducto Valle de Aburrá)',
      operador: 'EPM',
      tipo: 'acueducto',
      q_m3s: 5.0,
      q_diseno_m3s: 6.0,
      donante_cod: ['2701-02'],
      donante_nom: ['grande', 'chico'],
      receptor_cod: ['2701-01'],
      receptor_nom: ['aburra', 'medellin'],
      nota: 'Exportación consuntiva desde embalse Riogrande II (137 Mm³) para potabilización del norte del Valle de Aburrá.'
    },
    {
      id: 'rg2_tasajera',
      nombre: 'Riogrande II → Central Tasajera / Niquía (Generación intercuenca)',
      operador: 'EPM',
      tipo: 'energia_trasvase',
      q_m3s: 24.0,
      q_diseno_m3s: 32.0,
      donante_cod: ['2701-02'],
      donante_nom: ['grande', 'chico'],
      receptor_cod: ['2701-01'],
      receptor_nom: ['aburra', 'medellin'],
      nota: 'Trasvase hidroeléctrico (306 MW Tasajera + 21 MW Niquía). Sale de Río Grande y descarga al Río Medellín/Porce en Barbosa.'
    },
    {
      id: 'lafe_ayura',
      nombre: 'Embalse La Fe → PTAP La Ayurá (Acueducto Sur/Centro Aburrá)',
      operador: 'EPM',
      tipo: 'acueducto',
      q_m3s: 6.0,
      q_diseno_m3s: 7.8,
      donante_cod: ['2308-01-02', '2308-01-01', '2308-01-03', '2308-01'],
      donante_nom: ['la fe', 'pantano', 'buey', 'piedras', 'negro'],
      receptor_cod: ['2701-01'],
      receptor_nom: ['aburra', 'medellin'],
      nota: 'Exportación consuntiva desde sistema La Fe / Pantanillo / Buey / Piedras hacia el Valle de Aburrá.'
    },
    {
      id: 'pb_villahermosa',
      nombre: 'Embalse Piedras Blancas → PTAP Villa Hermosa',
      operador: 'EPM',
      tipo: 'acueducto',
      q_m3s: 0.80,
      q_diseno_m3s: 1.0,
      donante_cod: ['2701-01-154'],
      donante_nom: ['piedras blancas'],
      receptor_cod: ['2701-01'],
      receptor_nom: ['aburra', 'medellin'],
      nota: 'Captación real EPM (798 L/s en RURH pero mal georreferenciada en Q. La Horconda, cuenca Cauca).'
    }
  ];

  let includeEpmAcueducto = true;
  let includeEpmEnergia = false;
  let modalEl = null;
  let modalTab = 'consuntivo';
  let modalSearch = '';

  function norm(s) {
    return String(s || '')
      .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
      .toLowerCase().trim();
  }

  function matchBasin(ab, codPrefixes, nameTokens) {
    if (!ab) return false;
    const cod = String(ab.codigo || '').trim();
    const nom = norm(ab.nombre || '');
    // Evitar que microcuencas específicas como Q. La Honda (2308-01-04-24) hereden el trasvase macro de La Fe
    if (cod && cod.startsWith('2308-01-04') && codPrefixes.includes('2308-01')) return false;
    if (cod && codPrefixes.some(p => cod === p || cod.startsWith(p))) return true;
    if (nom && nameTokens.some(t => nom.includes(t))) return true;
    return false;
  }

  function getBasinEpmContext(ab) {
    if (!ab) return { exports: [], imports: [], qExpAcu: 0, qExpEne: 0, qImpAcu: 0, qImpEne: 0 };
    const exports = [], imports = [];
    let qExpAcu = 0, qExpEne = 0, qImpAcu = 0, qImpEne = 0;

    for (const sys of EPM_SYSTEMS) {
      const isDonor = matchBasin(ab, sys.donante_cod, sys.donante_nom);
      const isRecip = matchBasin(ab, sys.receptor_cod, sys.receptor_nom);
      if (isDonor && !(isRecip && String(ab.codigo || '') === '2701-01')) {
        exports.push(sys);
        if (sys.tipo === 'acueducto') qExpAcu += sys.q_m3s;
        else qExpEne += sys.q_m3s;
      } else if (isRecip) {
        imports.push(sys);
        if (sys.tipo === 'acueducto') qImpAcu += sys.q_m3s;
        else qImpEne += sys.q_m3s;
      }
    }
    return { exports, imports, qExpAcu, qExpEne, qImpAcu, qImpEne };
  }

  function classifyRowClient(c) {
    if (c.qa_clase) return c;
    const est = norm(c.estado);
    const uso = norm(c.uso);
    const usr = norm(c.usuario);
    const pre = norm(c.predio || '');
    const q = Number(c.q_lps) || 0;

    const isEnt = /(empresa|e\.?s\.?p|acueducto|asociaci|municipio|alcald|junta|corporaci|epm|aguas|p.blicas|consorcio|comit|vereda|cooperativa|fundaci|hospital|universidad|hidroel|generad|energ|cementos|fideicom|patrimonio|autonom)/.test(usr);
    const isTermo = (/(termoel)/.test(pre) || /(termoel)/.test(usr)) && uso.includes('industr');
    const isNoReg = !uso || /^(no registrado|no especificado|sin informaci|null)$/.test(uso);
    const isAnon  = !usr || /^(no registrado|null)$/.test(usr);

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
      qa_clase = 'cuarentena'; qa_motivo = 'Industrial atípico >1.500 L/s (posible m³/h→L/s)'; f_cons = 0.0;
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

    if (rSum.qa_version !== 'v6.7' && !rSum._clientQaDone) {
      const qBruto = Number(rSum.q_total_lps) || 0;
      let qCons = 0, qNoCons = 0, qNoConsNeto = 0, qArch = 0, qCuar = 0;
      let nCons = 0, nNoCons = 0, nArch = 0, nCuar = 0;
      for (const r of rows) {
        const q = Number(r.q_lps) || 0;
        if (r.qa_clase === 'archivado') { qArch += q; nArch++; }
        else if (r.qa_clase === 'cuarentena') { qCuar += q; nCuar++; }
        else if (r.qa_clase === 'no_consuntivo') { qNoCons += q; qNoConsNeto += q * (r.f_cons || 0); nNoCons++; }
        else { qCons += q; nCons++; }
      }
      const topSum = qCons + qNoCons + qArch + qCuar;
      const tailLps = Math.max(0, qBruto - topSum);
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
    } else if (rSum.qa_version === 'v6.7') {
      rSum.qa_source = 'postgis_rpc';
    }

    const epm = getBasinEpmContext(ab);
    const epmAddM3s = (includeEpmAcueducto ? epm.qExpAcu : 0) + (includeEpmEnergia ? epm.qExpEne : 0);
    const baseDepM3s = Number(rSum.q_depurado_m3s ?? rSum.q_total_m3s ?? 0);
    const finalM3s = Number((baseDepM3s + epmAddM3s).toFixed(4));

    rSum.epm = epm;
    rSum.q_epm_add_m3s = Number(epmAddM3s.toFixed(4));
    rSum.q_total_m3s = finalM3s;
    rSum.q_total_lps = Number((finalM3s * 1000).toFixed(2));
    return extData;
  }

  function renderSummaryBoxHTML(rSum) {
    const dep = Number(rSum.q_depurado_m3s ?? rSum.q_total_m3s ?? 0);
    const tot = Number(rSum.q_total_m3s ?? 0);
    const bru = Number(rSum.q_bruto_m3s ?? tot);
    const noC = Number(rSum.q_no_consuntivo_m3s ?? 0);
    const arc = Number(rSum.q_archivado_m3s ?? 0);
    const cua = Number(rSum.q_cuarentena_m3s ?? 0);
    const nArch = Number(rSum.n_archivados ?? 0);
    const nCuar = Number(rSum.n_cuarentena ?? 0);
    const epm = rSum.epm || { exports: [], imports: [], qExpAcu: 0, qExpEne: 0, qImpAcu: 0, qImpEne: 0 };

    const epmBlock = (epm.exports.length || epm.imports.length) ? `
      <div style="margin-top:5px;padding-top:5px;border-top:1px dashed rgba(56,189,248,0.35);">
        <div style="color:#7dd3fc;font-weight:700;font-size:10.3px;">⚡ Trasvases Estratégicos EPM en cuenca:</div>
        ${epm.qExpAcu > 0 ? `<label style="display:flex;align-items:center;gap:5px;margin-top:2px;cursor:pointer;font-size:10.2px;color:#e2e8f0;">
          <input type="checkbox" id="chkEpmAcu" ${includeEpmAcueducto ? 'checked' : ''} />
          <span>Export. Acueducto EPM: <strong style="color:#38bdf8;">+${epm.qExpAcu.toFixed(2)} m³/s</strong></span>
        </label>` : ''}
        ${epm.qExpEne > 0 ? `<label style="display:flex;align-items:center;gap:5px;margin-top:2px;cursor:pointer;font-size:10.2px;color:#cbd5e1;">
          <input type="checkbox" id="chkEpmEne" ${includeEpmEnergia ? 'checked' : ''} />
          <span>Trasvase Energía (Tasajera): <strong style="color:#fbbf24;">+${epm.qExpEne.toFixed(1)} m³/s</strong></span>
        </label>` : ''}
        ${(epm.qImpAcu > 0 || epm.qImpEne > 0) ? `<div style="margin-top:2px;font-size:10px;color:#6ee7b7;">
          Aporte importado EPM: <strong>+${epm.qImpAcu.toFixed(2)} m³/s</strong> potab.${epm.qImpEne > 0 ? ` · <strong>+${epm.qImpEne.toFixed(1)} m³/s</strong> descarga Tasajera` : ''}
        </div>` : ''}
      </div>` : '';

    return `
      <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;">
        <span>RURH Consuntivo (IUA): <strong style="color:#34d399;">${tot.toFixed(3)} m³/s</strong></span>
        <button type="button" id="btnAuditRurh" class="btn sm" style="padding:1px 7px;font-size:10px;border-color:#f472b6;color:#f9a8d4;">🔍 Auditar RURH</button>
      </div>
      <div style="font-size:10px;color:#cbd5e1;margin-top:3px;line-height:1.4;">
        Base RURH depurada: <strong>${dep.toFixed(3)} m³/s</strong> (${Number(rSum.total_registros || 0).toLocaleString('es-CO')} conc.)
        · No consunt.: <strong style="color:#7dd3fc;">${noC.toFixed(2)} m³/s</strong><br/>
        <span style="color:#94a3b8;">Bruto CAR: ${bru.toFixed(2)} m³/s · Excluidos: ${nArch} archiv. (${arc.toFixed(2)}) · ${nCuar} cuar. (${cua.toFixed(2)} m³/s)</span>
      </div>
      ${epmBlock}`;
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

  function exportAuditPdf(rows, rSum, basinName) {
    const trs = rows.slice(0, 250).map(r => `<tr>
      <td><strong>${r.usuario || 'No Registrado'}</strong><br/><span style="color:#64748b;font-size:9.5px;">${r.expediente || ''}</span></td>
      <td>${r.uso || '—'}</td>
      <td style="text-align:right;font-weight:700;">${Number(r.q_lps || 0).toLocaleString('es-CO', { maximumFractionDigits: 2 })}</td>
      <td>${r.estado || '—'}</td>
      <td>${r.municipio || '—'}</td>
      <td>${r.fuente || '—'}</td>
      <td>${r.qa_clase} · ${r.qa_motivo || ''}</td>
    </tr>`).join('');
    const html = `<!DOCTYPE html><html lang="es"><head><meta charset="UTF-8"/><title>Auditoría RURH — ${basinName}</title>
      <style>
        body{font-family:'Segoe UI',system-ui,sans-serif;margin:16px;color:#0f172a;background:#f1f5f9;}
        .sheet{max-width:1100px;margin:0 auto;background:#fff;padding:18px 22px;border-radius:10px;}
        h1{margin:0 0 4px;font-size:17px;color:#0c4a6e;}
        .sub{font-size:11.5px;color:#475569;margin-bottom:10px;}
        table{width:100%;border-collapse:collapse;font-size:10.5px;}
        th,td{padding:5px 6px;border-bottom:1px solid #cbd5e1;vertical-align:top;}
        th{background:#e2e8f0;text-align:left;font-size:9.8px;text-transform:uppercase;}
        .bar{display:flex;justify-content:flex-end;margin-bottom:10px;}
        button{border:none;border-radius:6px;padding:7px 14px;background:#0284c7;color:#fff;font-weight:600;cursor:pointer;}
        @media print{@page{size:letter landscape;margin:10mm;}body{background:#fff;margin:0;}.bar{display:none;}.sheet{padding:0;}}
      </style></head><body>
      <div class="bar"><button onclick="window.print()">🖨️ Imprimir / Guardar PDF</button></div>
      <div class="sheet">
        <h1>Auditoría QA/QC de Concesiones RURH — ${basinName}</h1>
        <div class="sub">Consuntivo depurado: <strong>${Number(rSum.q_depurado_m3s || 0).toFixed(3)} m³/s</strong> · Trasvase EPM acoplado: <strong>+${Number(rSum.q_epm_add_m3s || 0).toFixed(2)} m³/s</strong> · No consuntivo: ${Number(rSum.q_no_consuntivo_m3s || 0).toFixed(2)} m³/s · Archivado: ${Number(rSum.q_archivado_m3s || 0).toFixed(2)} m³/s · Cuarentena: ${Number(rSum.q_cuarentena_m3s || 0).toFixed(2)} m³/s</div>
        <table>
          <thead><tr><th>Usuario / Expediente</th><th>Uso</th><th style="text-align:right;">Q (L/s)</th><th>Estado</th><th>Municipio</th><th>Fuente</th><th>Dictamen QA/QC</th></tr></thead>
          <tbody>${trs}</tbody>
        </table>
      </div></body></html>`;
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
    const basinName = ab ? `${ab.nombre} (${ab.codigo})` : 'Cuenca activa';

    if (!modalEl) {
      modalEl = document.createElement('div');
      modalEl.id = 'stiRurhAuditModal';
      modalEl.style.cssText = 'position:fixed;inset:0;z-index:99999;display:none;background:rgba(2,6,23,0.88);align-items:center;justify-content:center;padding:14px;';
      modalEl.addEventListener('click', e => { if (e.target === modalEl) modalEl.style.display = 'none'; });
      document.body.appendChild(modalEl);
    }

    const byClass = cls => rows.filter(r => r.qa_clase === cls);
    const q = norm(modalSearch);
    let bodyHtml = '';
    let currentRows = [];

    if (modalTab === 'epm') {
      const epmRows = EPM_SYSTEMS.map(s => `<tr>
        <td><strong>${s.nombre}</strong><div style="font-size:10px;color:#94a3b8;">${s.nota}</div></td>
        <td><span style="padding:2px 6px;border-radius:999px;font-size:10px;background:${s.tipo === 'acueducto' ? 'rgba(56,189,248,0.2)' : 'rgba(251,191,36,0.2)'};color:${s.tipo === 'acueducto' ? '#7dd3fc' : '#fde68a'};">${s.tipo === 'acueducto' ? 'Acueducto (Consuntivo)' : 'Energía Intercuenca'}</span></td>
        <td style="text-align:right;font-weight:700;color:#34d399;">${s.q_m3s.toFixed(2)} m³/s</td>
        <td style="text-align:right;color:#cbd5e1;">${s.q_diseno_m3s.toFixed(1)} m³/s</td>
        <td style="font-size:10.5px;">${s.donante_cod.join(', ')}</td>
        <td style="font-size:10.5px;">${s.receptor_cod.join(', ')}</td>
      </tr>`).join('');
      bodyHtml = `
        <div style="margin-top:10px;font-size:11.5px;color:#cbd5e1;">
          Catálogo de aprovechamientos estratégicos de EPM que no figuran en el RURH departamental (o poseen coordenadas desplazadas). En cuencas donantes como <strong>R. Grande - Chico (2701-02)</strong> permiten incorporar la extracción real al cálculo del IUA.
        </div>
        <div style="overflow-x:auto;margin-top:8px;">
          <table style="width:100%;border-collapse:collapse;font-size:11px;">
            <thead><tr style="background:#0f172a;color:#7dd3fc;font-size:10px;text-transform:uppercase;">
              <th style="padding:6px;text-align:left;">Sistema / Trasvase EPM</th>
              <th style="padding:6px;text-align:left;">Tipo</th>
              <th style="padding:6px;text-align:right;">Q medio op.</th>
              <th style="padding:6px;text-align:right;">Q diseño</th>
              <th style="padding:6px;text-align:left;">Cuenca Donante</th>
              <th style="padding:6px;text-align:left;">Cuenca Receptora</th>
            </tr></thead>
            <tbody>${epmRows}</tbody>
          </table>
        </div>`;
    } else {
      currentRows = modalTab === 'all' ? rows : byClass(modalTab);
      if (q) currentRows = currentRows.filter(r => norm(`${r.usuario} ${r.expediente} ${r.uso} ${r.municipio} ${r.fuente} ${r.qa_motivo}`).includes(q));
      const trs = currentRows.slice(0, 120).map(r => `<tr>
        <td><strong>${r.usuario || 'No Registrado'}</strong><div style="font-size:10px;color:#94a3b8;">${r.expediente || ''}</div></td>
        <td>${r.uso || '—'}</td>
        <td style="text-align:right;font-weight:700;color:${r.qa_clase === 'cuarentena' ? '#f87171' : (r.qa_clase === 'archivado' ? '#94a3b8' : '#34d399')};">${Number(r.q_lps || 0).toLocaleString('es-CO', { maximumFractionDigits: 2 })}</td>
        <td>${r.estado || '—'}</td>
        <td>${r.municipio || '—'}</td>
        <td style="font-size:10.5px;">${r.fuente || '—'}</td>
        <td style="font-size:10px;color:#cbd5e1;">${r.qa_motivo || r.qa_clase}</td>
      </tr>`).join('') || `<tr><td colspan="7" style="text-align:center;padding:14px;color:#94a3b8;">Sin concesiones en esta categoría dentro del Top 600 cargado.</td></tr>`;

      bodyHtml = `
        <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;margin-top:10px;">
          <span style="font-size:11px;color:#cbd5e1;">Mostrando ${Math.min(120, currentRows.length)} de <strong>${currentRows.length}</strong> registros (Top 600 por caudal en cuenca)</span>
          <div style="display:flex;gap:6px;align-items:center;">
            <input type="text" id="rurhSearchInp" value="${modalSearch.replace(/"/g, '&quot;')}" placeholder="Buscar usuario, municipio, fuente..." style="background:#0f172a;color:#e2e8f0;border:1px solid rgba(244,114,182,0.45);border-radius:6px;padding:4px 8px;font-size:11.5px;width:230px;" />
            <button type="button" id="btnRurhPdf" class="btn sm" style="border-color:#38bdf8;color:#7dd3fc;">🖨️ Auditoría PDF</button>
          </div>
        </div>
        <div style="overflow-x:auto;margin-top:8px;">
          <table style="width:100%;border-collapse:collapse;font-size:11px;">
            <thead><tr style="background:#0f172a;color:#f9a8d4;font-size:10px;text-transform:uppercase;">
              <th style="padding:6px;text-align:left;">Usuario / Expediente</th>
              <th style="padding:6px;text-align:left;">Uso</th>
              <th style="padding:6px;text-align:right;">Q (L/s)</th>
              <th style="padding:6px;text-align:left;">Estado</th>
              <th style="padding:6px;text-align:left;">Municipio</th>
              <th style="padding:6px;text-align:left;">Fuente</th>
              <th style="padding:6px;text-align:left;">Dictamen QA/QC</th>
            </tr></thead>
            <tbody>${trs}</tbody>
          </table>
        </div>`;
    }

    modalEl.innerHTML = `
      <div style="width:min(1160px,96vw);max-height:90vh;overflow-y:auto;background:#0b1426;border:1px solid #f472b6;border-radius:10px;padding:16px 18px;color:#e2e8f0;box-shadow:0 18px 46px rgba(0,0,0,0.82);">
        <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;border-bottom:1px solid rgba(244,114,182,0.3);padding-bottom:8px;">
          <div>
            <strong style="font-size:14.5px;color:#f9a8d4;">🔍 Auditoría QA/QC de Concesiones RURH y Trasvases EPM (v6.7)</strong>
            <div style="font-size:11px;color:#94a3b8;">Cuenca: <strong style="color:#e2e8f0;">${basinName}</strong> · Motor QA: ${rSum.qa_source === 'postgis_rpc' ? 'PostGIS (100% registros)' : 'Cliente (Top 600)'}</div>
          </div>
          <button type="button" id="btnRurhClose" class="btn sm">Cerrar ✕</button>
        </div>
        <div style="display:grid;grid-template-columns:repeat(5,1fr);gap:8px;margin-top:10px;">
          <div style="background:#0f172a;border:1px solid #10b981;border-radius:7px;padding:8px 10px;">
            <div style="font-size:9.5px;color:#94a3b8;text-transform:uppercase;">IUA Consuntivo Final</div>
            <div style="font-size:16px;font-weight:700;color:#34d399;">${Number(rSum.q_total_m3s || 0).toFixed(3)} m³/s</div>
            <div style="font-size:9.5px;color:#cbd5e1;">RURH ${Number(rSum.q_depurado_m3s || 0).toFixed(3)} + EPM ${Number(rSum.q_epm_add_m3s || 0).toFixed(2)}</div>
          </div>
          <div style="background:#0f172a;border:1px solid #38bdf8;border-radius:7px;padding:8px 10px;">
            <div style="font-size:9.5px;color:#94a3b8;text-transform:uppercase;">No Consuntivo</div>
            <div style="font-size:16px;font-weight:700;color:#7dd3fc;">${Number(rSum.q_no_consuntivo_m3s || 0).toFixed(3)} m³/s</div>
            <div style="font-size:9.5px;color:#cbd5e1;">${rSum.n_no_consuntivos || 0} reg. (Energía/Acuíc.)</div>
          </div>
          <div style="background:#0f172a;border:1px solid #ef4444;border-radius:7px;padding:8px 10px;">
            <div style="font-size:9.5px;color:#94a3b8;text-transform:uppercase;">Cuarentena QA/QC</div>
            <div style="font-size:16px;font-weight:700;color:#fca5a5;">${Number(rSum.q_cuarentena_m3s || 0).toFixed(3)} m³/s</div>
            <div style="font-size:9.5px;color:#cbd5e1;">${rSum.n_cuarentena || 0} reg. atípicos</div>
          </div>
          <div style="background:#0f172a;border:1px solid #64748b;border-radius:7px;padding:8px 10px;">
            <div style="font-size:9.5px;color:#94a3b8;text-transform:uppercase;">Archivados</div>
            <div style="font-size:16px;font-weight:700;color:#cbd5e1;">${Number(rSum.q_archivado_m3s || 0).toFixed(3)} m³/s</div>
            <div style="font-size:9.5px;color:#94a3b8;">${rSum.n_archivados || 0} reg. no vigentes</div>
          </div>
          <div style="background:#0f172a;border:1px solid #475569;border-radius:7px;padding:8px 10px;">
            <div style="font-size:9.5px;color:#94a3b8;text-transform:uppercase;">Bruto Original CAR</div>
            <div style="font-size:16px;font-weight:700;color:#e2e8f0;">${Number(rSum.q_bruto_m3s || 0).toFixed(3)} m³/s</div>
            <div style="font-size:9.5px;color:#94a3b8;">${Number(rSum.total_registros || 0).toLocaleString('es-CO')} conc. totales</div>
          </div>
        </div>
        <div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:10px;">
          <button type="button" class="btn sm rq-tab" data-t="consuntivo" style="${modalTab === 'consuntivo' ? 'border-color:#34d399;color:#6ee7b7;background:rgba(16,185,129,0.16);' : ''}">✅ Consuntivos (${byClass('consuntivo').length})</button>
          <button type="button" class="btn sm rq-tab" data-t="no_consuntivo" style="${modalTab === 'no_consuntivo' ? 'border-color:#38bdf8;color:#7dd3fc;background:rgba(56,189,248,0.16);' : ''}">💧 No Consuntivos (${byClass('no_consuntivo').length})</button>
          <button type="button" class="btn sm rq-tab" data-t="cuarentena" style="${modalTab === 'cuarentena' ? 'border-color:#ef4444;color:#fca5a5;background:rgba(239,68,68,0.16);' : ''}">⚠️ Cuarentena QA (${byClass('cuarentena').length})</button>
          <button type="button" class="btn sm rq-tab" data-t="archivado" style="${modalTab === 'archivado' ? 'border-color:#94a3b8;color:#e2e8f0;background:rgba(148,163,184,0.16);' : ''}">🗄️ Archivados (${byClass('archivado').length})</button>
          <button type="button" class="btn sm rq-tab" data-t="epm" style="${modalTab === 'epm' ? 'border-color:#f59e0b;color:#fde68a;background:rgba(245,158,11,0.16);' : ''}">⚡ Trasvases Estratégicos EPM (${EPM_SYSTEMS.length})</button>
        </div>
        ${bodyHtml}
      </div>`;

    modalEl.style.display = 'flex';
    document.getElementById('btnRurhClose')?.addEventListener('click', () => { modalEl.style.display = 'none'; });
    modalEl.querySelectorAll('.rq-tab').forEach(b => b.addEventListener('click', () => openAuditModal(b.dataset.t)));
    document.getElementById('btnRurhPdf')?.addEventListener('click', () => exportAuditPdf(currentRows, rSum, basinName));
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