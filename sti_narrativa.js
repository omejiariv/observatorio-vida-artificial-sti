/* ============================================================================
   OBSERVATORIO DE VIDA ARTIFICIAL Y SEGURIDAD TERRITORIAL v6.3 (Final)
   Módulo: sti_narrativa.js — Crónica Viva del Socio-Ecosistema + Ficha PDF/HTML
   - Caja desplegable de análisis evolutivo en tiempo real anclada debajo de
     Servicios Socio-Ecosistémicos (ISSE) en la columna central.
   - Exportación a texto plano, Ficha HTML autocontenida (cero CDN, SVG embebido,
     @media print Carta) e impresión directa a PDF.
   ============================================================================ */
(() => {

  function buildIsseChartsAndAnalysis(s) {
    const rawList = Array.isArray(s.services) ? s.services
      : (Array.isArray(s.items) ? s.items
      : (Array.isArray(s.pillars) ? s.pillars
      : (Array.isArray(s.sse) ? s.sse : [])));

    const bioFallbacks = [
      `${Math.round(s.sedRetainedT || 0).toLocaleString('es-CO')} t sed./año retenidos · Acuíf. ${Math.round(s.aqPct || 100)}%`,
      `OD ${(Number(s.odMgL) || 0).toFixed(1)} mg/L · Carga pec. ${Math.round(s.pecDboKgD || 0).toLocaleString('es-CO')} kg DBO₅/d`,
      `${(Number(s.co2Mt) || ((Number(s.protectedCarbonT) || 0) * 3.67 / 1e6)).toFixed(2)} Mt CO₂e · ${s.prediosCount || 0} predios`,
      `IUA ${(Number(s.iuaPct) || 0).toFixed(1)}% · PTAP ${Math.round(s.ptapCov || 0)}% · Alim. ${Math.round(s.foodScore || 0)}%`,
      `Bosque ${Math.round(s.forestHa || 0).toLocaleString('es-CO')} ha (${Math.round(s.forestPct || 0)}%) · +${s.newUrbanCells || 0} urb.`
    ];

    const svcs = rawList.length >= 5 ? rawList.slice(0, 5).map((it, idx) => ({
      name: it.name || it.label || it.title || 'Servicio',
      val: Math.max(0, Math.min(100, Math.round(Number(it.val ?? it.score ?? it.pct ?? 0)))),
      delta: Number(it.delta ?? it.diff ?? 0),
      detail: it.metric || it.bio || it.indicator || it.detail || it.sub || it.note || it.kpi || it.text || it.desc || it.unit || bioFallbacks[idx]
    })) : [
      { name: 'Regulación hídrica y sedimentos', val: Math.round(s.aqPct || 80), delta: 0, detail: bioFallbacks[0] },
      { name: 'Purificación y asimilación (OD)', val: Math.max(0, Math.min(100, Math.round((((s.odMgL || 5) - 1.5) / 6.5) * 100))), delta: 0, detail: bioFallbacks[1] },
      { name: 'Captura y reserva de carbono', val: Math.min(100, Math.round(s.forestPct || 80)), delta: 0, detail: bioFallbacks[2] },
      { name: 'Provisión hídrica y alimentaria', val: Math.min(100, Math.round(s.ptapCov || 70)), delta: 0, detail: bioFallbacks[3] },
      { name: 'Hábitat y conectividad riparia', val: Math.min(100, Math.round((s.forestPct || 60) * 0.8)), delta: 0, detail: bioFallbacks[4] }
    ];

    const shortLabels = ['Regulación\nhídrica', 'Purificación\n(OD)', 'Reserva de\ncarbono', 'Provisión\nhídrica/alim.', 'Hábitat y\nriparia'];
    const colors = ['#0284c7', '#7c3aed', '#059669', '#0d9488', '#d97706'];
    const cx = 200, cy = 154, R = 76;

    const ptAt = (idx, pct) => {
      const ang = -Math.PI / 2 + (idx * 2 * Math.PI) / 5;
      const r = (Math.max(0, Math.min(100, pct)) / 100) * R;
      return [cx + r * Math.cos(ang), cy + r * Math.sin(ang)];
    };

    const rings = [25, 50, 75, 100].map(lvl => {
      const pts = [0, 1, 2, 3, 4].map(i => ptAt(i, lvl).map(n => n.toFixed(1)).join(',')).join(' ');
      return `<polygon points="${pts}" fill="none" stroke="${lvl === 75 ? '#10b981' : '#cbd5e1'}" stroke-width="${lvl === 75 ? '1.3' : '0.9'}" ${lvl === 75 ? 'stroke-dasharray="4 3"' : ''}/>`;
    }).join('');

    const lblShifts = [
      { dx: 0,   dy: -24, anchor: 'middle' },
      { dx: 18,  dy: -4,  anchor: 'start'  },
      { dx: 10,  dy: 20,  anchor: 'start'  },
      { dx: -10, dy: 20,  anchor: 'end'    },
      { dx: -18, dy: -4,  anchor: 'end'    }
    ];

    const axes = [0, 1, 2, 3, 4].map(i => {
      const [x2, y2] = ptAt(i, 100);
      const sh = lblShifts[i];
      const lx = x2 + sh.dx, ly = y2 + sh.dy;
      const lines = shortLabels[i].split('\n');
      return `<line x1="${cx}" y1="${cy}" x2="${x2.toFixed(1)}" y2="${y2.toFixed(1)}" stroke="#cbd5e1" stroke-width="0.9"/>
        <text x="${lx.toFixed(1)}" y="${ly.toFixed(1)}" text-anchor="${sh.anchor}" font-size="10" font-weight="700" fill="#0f172a">${lines[0]}</text>
        <text x="${lx.toFixed(1)}" y="${(ly + 12).toFixed(1)}" text-anchor="${sh.anchor}" font-size="9.5" fill="#334155">${lines[1] || ''} (${svcs[i].val}%)</text>`;
    }).join('');

    const basePts = svcs.map((sv, i) => ptAt(i, Math.max(0, Math.min(100, sv.val - sv.delta))).map(n => n.toFixed(1)).join(',')).join(' ');
    const nowPts  = svcs.map((sv, i) => ptAt(i, sv.val).map(n => n.toFixed(1)).join(',')).join(' ');
    const dots = svcs.map((sv, i) => {
      const [x, y] = ptAt(i, sv.val);
      return `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="4.2" fill="${colors[i]}" stroke="#fff" stroke-width="1.6"/>`;
    }).join('');

    const radarSvg = `
      <svg viewBox="0 0 400 304" xmlns="http://www.w3.org/2000/svg" style="width:100%;height:auto;display:block;">
        ${rings}
        ${axes}
        <polygon points="${basePts}" fill="rgba(148,163,184,0.16)" stroke="#64748b" stroke-width="1.4" stroke-dasharray="4 3"/>
        <polygon points="${nowPts}" fill="rgba(2,132,199,0.22)" stroke="#0284c7" stroke-width="2.2"/>
        ${dots}
        <text x="200" y="294" text-anchor="middle" font-size="9.2" fill="#475569">Azul: Año ${s.simYear} (${s.calYear}) · Gris punteado: Año 0 · Verde: Meta 75%</text>
      </svg>`;

    const barRows = svcs.map((sv, i) => {
      const baseV = Math.max(0, Math.min(100, sv.val - sv.delta));
      const y = 28 + i * 44;
      const bw = 248;
      const wNow = (sv.val / 100) * bw;
      const wBase = (baseV / 100) * bw;
      const col = sv.val >= 75 ? '#059669' : (sv.val >= 50 ? '#d97706' : '#dc2626');
      const dTxt = sv.delta > 0 ? `+${sv.delta}` : (sv.delta < 0 ? `${sv.delta}` : '=');
      return `
        <text x="10" y="${y + 8}" font-size="10.4" font-weight="700" fill="#0f172a">${escHtml(sv.name)}</text>
        <rect x="10" y="${y + 14}" width="${bw}" height="12" rx="4" fill="#e2e8f0"/>
        <rect x="10" y="${y + 14}" width="${wNow.toFixed(1)}" height="12" rx="4" fill="${col}"/>
        <line x1="${(10 + wBase).toFixed(1)}" y1="${y + 12}" x2="${(10 + wBase).toFixed(1)}" y2="${y + 28}" stroke="#0f172a" stroke-width="2"/>
        <line x1="${(10 + bw * 0.75).toFixed(1)}" y1="${y + 12}" x2="${(10 + bw * 0.75).toFixed(1)}" y2="${y + 28}" stroke="#059669" stroke-width="1.2" stroke-dasharray="2 2"/>
        <text x="${10 + bw + 10}" y="${y + 24}" font-size="10.8" font-weight="700" fill="${col}">${sv.val}%</text>
        <text x="${10 + bw + 52}" y="${y + 24}" font-size="10" font-weight="600" fill="${sv.delta >= 0 ? '#059669' : '#dc2626'}">(${dTxt})</text>`;
    }).join('');

    const barsSvg = `
      <svg viewBox="0 0 400 274" xmlns="http://www.w3.org/2000/svg" style="width:100%;height:auto;display:block;">
        <text x="10" y="15" font-size="9.8" font-weight="700" fill="#0369a1">DESEMPEÑO POR SERVICIO VS. AÑO 0 (MARCA NEGRA)</text>
        ${barRows}
        <text x="10" y="264" font-size="9.2" fill="#475569">Línea verde punteada: meta de sostenibilidad (75/100) · Variación frente al Año 0</text>
      </svg>`;

    const statusBadge = v => v >= 75
      ? '<span style="background:#dcfce7;color:#166534;padding:1px 6px;border-radius:999px;font-size:10px;font-weight:700;">Óptimo</span>'
      : (v >= 50
        ? '<span style="background:#fef3c7;color:#92400e;padding:1px 6px;border-radius:999px;font-size:10px;font-weight:700;">Alerta</span>'
        : '<span style="background:#fee2e2;color:#991b1b;padding:1px 6px;border-radius:999px;font-size:10px;font-weight:700;">Crítico</span>');

    const recs = [
      svcs[0].val >= 75
        ? 'Sostener cobertura boscosa en cabeceras, rondas hídricas y monitoreo de recarga para blindar la regulación en eventos El Niño.'
        : 'Priorizar Soluciones basadas en la Naturaleza (SbN) de infiltración, restauración en zonas de recarga y control de erosión.',
      svcs[1].val >= 75
        ? 'Mantener eficiencia de remoción PTAR y biodigestores pecuarios para asegurar oxígeno disuelto saludable incluso en estiaje.'
        : 'Escalar cobertura y remoción PTAR junto con manejo de excretas pecuarias (>70%) para abatir la DBO₅ vertida al cauce.',
      svcs[2].val >= 75
        ? 'Consolidar blindaje financiero de predios PSA y mecanismos de mercados voluntarios/compensación de carbono territorial.'
        : 'Ampliar adquisición y acuerdos de conservación PSA sobre áreas de bosque remanente y restauración activa.',
      svcs[3].val >= 75
        ? 'Mantener reducción de pérdidas (ANC), uso eficiente del agua y respaldo operativo de embalses y sistemas de potabilización.'
        : 'Ampliar capacidad PTAP, reducir pérdidas en redes (ANC) y tecnificar sistemas agropecuarios para cerrar brecha de provisión.',
      svcs[4].val >= 75
        ? 'Fortalecer corredores riparios continuos y conectividad estructural entre los predios de conservación existentes.'
        : 'Implementar galerías de bosque ripario (+ha en Matriz POTER) y contener expansión urbana sobre rondas y suelos protectores.'
    ];

    const cardsHtml = svcs.map((sv, i) => `
      <div class="avoid-break" style="padding:8px 10px;border:1px solid #cbd5e1;border-left:4px solid ${colors[i]};border-radius:6px;background:#f8fafc;margin-bottom:7px;font-size:11.8px;">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:3px;">
          <strong style="color:#0c4a6e;">${i + 1}. ${escHtml(sv.name)}</strong>
          <span>${statusBadge(sv.val)} <strong style="color:#0f172a;">${sv.val}/100</strong> <small style="color:#475569;">(Δ ${sv.delta >= 0 ? '+' : ''}${sv.delta} pts)</small></span>
        </div>
        <div style="color:#334155;margin-bottom:3px;"><strong>Indicador biofísico:</strong> ${escHtml(sv.detail)}.</div>
        <div style="color:#1e293b;"><strong>Lectura y acción sugerida:</strong> ${recs[i]}</div>
      </div>`).join('');

    return `
      <div class="avoid-break" style="display:grid;grid-template-columns:1fr 1fr;gap:12px;margin:12px 0 10px;align-items:center;">
        <div style="background:#f8fafc;border:1px solid #cbd5e1;border-radius:8px;padding:8px;">${radarSvg}</div>
        <div style="background:#f8fafc;border:1px solid #cbd5e1;border-radius:8px;padding:8px;">${barsSvg}</div>
      </div>
      <div style="margin-top:8px;">
        <div style="font-size:11px;font-weight:700;text-transform:uppercase;color:#0369a1;margin-bottom:6px;">Análisis Detallado por Servicio Socio-Ecosistémico</div>
        ${cardsHtml}
      </div>`;
  }
  function cleanInfoSuffix(s) {
    return String(s || '').replace(/\s*[ⓘℹ️]\s*/g, '').replace(/([)%.])\s*i\b/g, '$1').trim();
  }
  let lastReportText = '';

  function ensureV6Dock() {
    let dock = document.getElementById('stiV6Dock');
    if (dock) return dock;
    const main = document.querySelector('#tab-sti, main') || document.body;
    dock = document.createElement('div');
    dock.id = 'stiV6Dock';
    dock.style.cssText = 'display:flex; flex-direction:column; gap:8px; margin-top:8px; width:100%;';
    main.appendChild(dock);
    return dock;
  }

  function fmtQ(q) {
    if (!Number.isFinite(q) || q <= 0) return '0,0 L/s';
    if (q >= 10) return `${q.toFixed(1)} m³/s`;
    if (q >= 1)  return `${q.toFixed(2)} m³/s`;
    return `${(q * 1000).toFixed(1)} L/s`;
  }

  function classifyRegime(isti, isse, odMgL, iuaPct, firstLimit, minStaveVal) {
    if (isti < 30 || isse < 35 || odMgL < 2.2 || minStaveVal < 10) {
      return { label: 'RIESGO DE COLAPSO SOCIO-ECOSISTÉMICO', color: '#f43f5e', bg: 'rgba(244,63,94,0.16)' };
    }
    if (isti < 48 || isse < 52 || odMgL < 4.2 || iuaPct >= 40 || (firstLimit && minStaveVal < 30)) {
      return { label: 'ESTRÉS CRÓNICO / DEGRADACIÓN ACTIVA', color: '#f97316', bg: 'rgba(249,115,22,0.16)' };
    }
    if (isti < 68 || isse < 70 || odMgL < 5.8 || iuaPct >= 20 || firstLimit) {
      return { label: 'ALERTA TEMPRANA TERRITORIAL', color: '#facc15', bg: 'rgba(250,204,21,0.14)' };
    }
    return { label: 'EQUILIBRIO DINÁMICO RESILIENTE', color: '#34d399', bg: 'rgba(52,211,153,0.14)' };
  }

  function buildNarrative(services) {
    const s = services || (window.STIServicios && window.STIServicios.getState && window.STIServicios.getState());
    if (!s) return null;

    const dm = window.STIDemografia && window.STIDemografia.getSummary ? window.STIDemografia.getSummary() : null;
    const hpBal = window.STIHidroPecuaria && window.STIHidroPecuaria.computeBalance
      ? window.STIHidroPecuaria.computeBalance(s.simYear) : null;

    const popNow = s.popNow || (dm ? dm.p2026 : 2400);
    const _pmaxInpEl = document.getElementById('stiPmaxInput');
    const _livePmax = (_pmaxInpEl && Number(_pmaxInpEl.value) > 0) ? Number(_pmaxInpEl.value) : Number(window._stiLivePmax || 0);
    const popMax = (_livePmax > 0 && Number.isFinite(_livePmax)) ? Math.round(_livePmax) : (dm ? dm.pMax : Math.round(popNow * 1.2));
    const isti = s.isti;
    const aqPct = s.aqPct;
    const ptapCov = s.ptapCov;
    const pm25 = s.pm25;
    const _lc = window._stiLiveClimate || null;
    let _ll = window._stiLiveLimit || null;
    if (!_ll && typeof document !== 'undefined') {
      const _cards = document.querySelectorAll('div');
      for (const el of _cards) {
        if (el.children.length >= 2 && el.children.length <= 4 && /FACTOR LIMITANTE/i.test((el.firstElementChild && el.firstElementChild.textContent) || '')) {
          const _vt = ((el.querySelector('.value') || el.children[1]).textContent) || '';
          const _m = _vt.match(/^\s*(.+?)\s*\((\d+(?:[.,]\d+)?)%\)/);
          if (_m) { _ll = { label: _m[1].trim(), val: Math.round(Number(_m[2].replace(',', '.'))) }; window._stiLiveLimit = _ll; break; }
        }
      }
    }
    const limLabel = (_ll && _ll.label) ? cleanInfoSuffix(_ll.label) : cleanInfoSuffix(s.limLabel);
    const limVal = (_ll && Number.isFinite(_ll.val)) ? _ll.val : s.limVal;
    const firstLimit = s.firstLimit;
    const enso = (_lc && _lc.ensoLabel) ? _lc.ensoLabel : (s.ensoLabel || 'Neutro');
    const rainMult = (_lc && Number.isFinite(_lc.rainMult) && _lc.rainMult > 0) ? _lc.rainMult : (s.rainMult || 1.0);
    const tempAdd = (_lc && Number.isFinite(_lc.tempAdd)) ? _lc.tempAdd : (s.tempAdd || 0.0);

    const regime = classifyRegime(isti, s.isse, s.odMgL, s.iuaPct, firstLimit, limVal);

    // 1. AGUA EN CANTIDAD (Presión vs. Clima)
    const iuaTxt = s.iuaPct >= 50 ? 'crítica (sobreexplotación frente a la oferta disponible)'
      : (s.iuaPct >= 20 ? 'alta (tensión competitiva entre usuarios)'
      : (s.iuaPct >= 10 ? 'moderada' : 'baja respecto al caudal disponible'));

    const climStress = rainMult < 0.82
      ? `El pulso climático adverso (${enso}, lluvia al ${Math.round(rainMult * 100)}% y +${tempAdd.toFixed(1)} °C) contrae temporalmente la oferta superficial y eleva la evapotranspiración.`
      : (rainMult > 1.18
        ? `La fase húmeda (${enso}, lluvia al ${Math.round(rainMult * 100)}%) incrementa la escorrentía superficial, elevando el riesgo de arrastre de sedimentos y crecientes.`
        : `Bajo régimen climático ${enso} (${Math.round(rainMult * 100)}% de la lluvia media), el balance hídrico refleja principalmente la presión estructural de la cuenca.`);

    const driverCantidad = (s.iuaPct >= 20 && rainMult < 0.85)
      ? 'Escasez compuesta: convergen alta presión de captación y déficit climático.'
      : (s.iuaPct >= 20
        ? 'Predomina la presión antrópica y productiva sobre la variabilidad climática.'
        : (rainMult < 0.85
          ? 'Predomina el choque climático (sequía/estiaje) sobre la demanda estructural.'
          : 'Oferta natural holgada, aunque la cobertura efectiva de agua potable depende de la capacidad de potabilización (PTAP).'));

    const secCantidad = `En ${s.basinName} (Año ${s.simYear} · ${s.calYear}), el Índice de Uso del Agua alcanza ${s.iuaPct.toFixed(1)}%, presión ${iuaTxt}, con una oferta disponible de ${fmtQ(s.qDisp)} frente a concesiones RURH (${fmtQ(s.qRurh)}) y demanda pecuaria (${fmtQ(s.qPec)}). ${climStress} El acuífero conserva ${aqPct}% de reserva y la PTAP cubre ${ptapCov}% de la demanda potable. Diagnóstico causal: ${driverCantidad}`;

    // 2. AGUA EN CALIDAD Y SANEAMIENTO
    const odState = s.odMgL < 2.5 ? 'anoxia severa (quiebre de la vida acuática y condición séptica)'
      : (s.odMgL < 4.5 ? 'hipoxia crítica (por debajo del umbral ecológico de 4,5 mg/L)'
      : (s.odMgL < 6.0 ? 'deterioro moderado con pérdida de capacidad de autodepuración'
      : 'oxigenación saludable'));

    const _domNetKg = Number.isFinite(window._stiLastNetDboKgDay) ? window._stiLastNetDboKgDay : (s.dboDomKgDay || 0);
    const _domExtra = _domNetKg > 0 ? ` Adicionalmente, la carga dom\u00e9stica y de lixiviados neta al cauce suma ~${_domNetKg.toLocaleString('es-CO')} kg DBO\u2085/d.` : '';
    const pecInfo = (hpBal && hpBal.pec && s.dboPecKgDay > 0)
      ? `La actividad pecuaria aporta ${s.dboPecKgDay.toLocaleString('es-CO')} kg DBO₅/d netos al río (+${hpBal.pec.dboConcMedMgL.toFixed(1)} mg/L en caudal medio y +${hpBal.pec.dboConcMinMgL.toFixed(1)} mg/L en estiaje, con manejo de excretas al ${hpBal.pec.treatPct}%).${_domExtra}`
      : `La carga orgánica doméstica no tratada (~${(Number.isFinite(window._stiLastNetDboKgDay) ? window._stiLastNetDboKgDay : s.dboDomKgDay).toLocaleString('es-CO')} kg DBO₅/d) presiona directamente la capacidad de dilución del cauce.`;

    const bosqueTurbidez = s.forestPct < 75
      ? `La reducción del bosque al ${s.forestPct}% incrementa la turbidez y los sólidos suspendidos, castigando directamente la capacidad útil de la PTAP.`
      : `La cobertura boscosa actual (${s.forestPct}%) aún amortigua el arrastre de sedimentos hacia las bocatomas.`;

    const secCalidad = `El oxígeno disuelto del río se ubica en ${s.odMgL.toFixed(1)} mg/L, indicando ${odState}. ${pecInfo} ${bosqueTurbidez} Elevar simultáneamente la cobertura PTAR urbana y los biodigestores pecuarios (>70%) es la palanca más directa para recuperar el OD en estiaje.`;

    // 3. HUELLA TERRITORIAL Y ESCUDOS DE CONSERVACIÓN
    const urbTxt = s.newUrbanCells > 0
      ? `La expansión urbana desde cabeceras y centros poblados ha transformado +${s.newUrbanCells} celdas nuevas (resaltadas en coral), sellando suelo permeable y fragmentando coberturas agropecuarias.`
      : `Aún no se registra expansión urbana adicional sobre la huella base del Año 0.`;
    const _uMeta = (window.STIDemografia && window.STIDemografia.getUrbanExpansionMeta) ? window.STIDemografia.getUrbanExpansionMeta() : null;
    const _edgeTxt = (_uMeta && _uMeta.edgeEncroached > 0) ? ` Se detecta presión directa con invasión de borde en ${_uMeta.edgeEncroached} celdas de predios.` : '';
    const _leapTxt = (_uMeta && _uMeta.leapfrogged > 0) ? ` La presión demográfica generó salto de barrera en ${_uMeta.leapfrogged} celdas hacia zonas externas/más altas sin protección.` : '';
    const escudoTxt = (_uMeta && !_uMeta.prediosShieldEnabled && s.prediosCount > 0)
      ? `ESCENARIO CONTRAFACTUAL SIN BARRERA DE PREDIOS: al desactivar la protección de los ${s.prediosCount} predios (${s.prediosHa.toLocaleString('es-CO')} ha), la huella urbana avanzó sobre ${_uMeta.prediosLostNoShield} celdas anteriormente protegidas.${_leapTxt}`
      : (s.prediosCount > 0
        ? `Los ${s.prediosCount} predios de conservación (${s.prediosHa.toLocaleString('es-CO')} ha) operan como barrera viva protegiendo ${s.protectedCarbonT.toLocaleString('es-CO')} tC.${_edgeTxt}${_leapTxt}`
        : `La ausencia de predios de conservación registrados deja el frente de expansión contenido únicamente por la pendiente topográfica.${_leapTxt}`);
    const _gmElN = document.getElementById('stiGrowthModel');
    const _isConstGm = (_gmElN && _gmElN.value === 'constant') || (popNow > popMax * 1.02);
    const _popRefTxt = _isConstGm ? `crecimiento tendencial constante; ref. Pmax ${popMax.toLocaleString('es-CO')}` : `techo log\u00edstico ${popMax.toLocaleString('es-CO')}`;
    const _psaExtraTxt = (_uMeta && !_uMeta.prediosShieldEnabled && (_uMeta.blockedVoluntaryBreached || 0) > (_uMeta.prediosLostNoShield || 0))
      ? ` (m\u00e1s ${(_uMeta.blockedVoluntaryBreached - _uMeta.prediosLostNoShield)} previas por fragilidad PSA = ${_uMeta.blockedVoluntaryBreached} totales).` : '';
    const _sidapCfTxt = (_uMeta && _uMeta.legalLostNoShield > 0)
      ? ` ESCENARIO CONTRAFACTUAL SIN BARRERA LEGAL (SIDAP): al desactivar el escudo jur\u00eddico, la expansi\u00f3n coral invadi\u00f3 ${_uMeta.legalLostNoShield} celdas dentro de \u00e1reas protegidas.` : '';
    const secTerritorio = `Con ${popNow.toLocaleString('es-CO')} habitantes (${_popRefTxt}), el territorio sostiene ${s.forestHa.toLocaleString('es-CO')} ha de bosque${s.lostForestHa > 0 ? ` (pérdida acumulada de ${s.lostForestHa.toLocaleString('es-CO')} ha · ${s.lostCo2T.toLocaleString('es-CO')} tCO₂e)` : ''}. ${urbTxt} ${escudoTxt}${_psaExtraTxt}${_sidapCfTxt}`;

    // 4. RIESGOS SISTÉMICOS Y RUTA HACIA COLAPSO SOCIO-ECOSISTÉMICO
    const cleanHitName = firstLimit
      ? String(firstLimit.name || '').replace(/[\u24d8\u2139]/g, '').replace(/\)\s*i\b/g, ')').trim()
      : '';
    const hitTxt = firstLimit
      ? `El primer umbral territorial cedió en el Año ${firstLimit.year} (${firstLimit.month}) por ${cleanInfoSuffix(cleanHitName)} (Cap. ${firstLimit.family}).`
      : `Ninguna duela del Barril de Liebig ha cruzado aún su umbral irreversible de ruptura.`;
    const colapsoTxt = regime.label.includes('COLAPSO')
      ? `El sistema exhibe efecto dominó activo: la degradación del capital natural (ISSE ${s.isse}/100) y la caída de servicios de purificación/regulación arrastran infraestructura, salud (PM2.5 ${pm25.toFixed(1)} µg/m³) y estabilidad demográfica hacia un colapso socio-ecosistémico si no se aplican medidas estructurales.`
      : (regime.label.includes('ESTRÉS')
        ? `La trayectoria muestra erosión progresiva del capital natural (ISSE ${s.isse}/100, ISTI ${isti}/100). De mantenerse sin saneamiento ni restauración riparia, el acoplamiento entre estiajes El Niño y carga orgánica conducirá a racionamiento y pérdida de resiliencia.`
        : `El socio-ecosistema mantiene margen de maniobra (ISTI ${isti}/100 · ISSE ${s.isse}/100), pero requiere atender el cuello de botella vigente (${limLabel} al ${limVal}%) antes de que la presión demográfica o un evento El Niño severo disparen una cascada de límites.`);
    const secColapso = `${hitTxt} El factor limitante activo es ${limLabel} (${limVal}%). ${colapsoTxt}`;

    lastReportText = [
      `CRÓNICA VIVA DEL SOCIO-ECOSISTEMA — ${s.basinName} | Año ${s.simYear} (${s.calYear})`,
      `Estado del sistema: ${regime.label} (ISTI ${isti}/100 · ISSE ${s.isse}/100)`,
      '',
      `1. AGUA EN CANTIDAD (PRESIÓN VS. CLIMA): ${secCantidad}`,
      `2. CALIDAD DEL AGUA Y SANEAMIENTO: ${secCalidad}`,
      `3. HUELLA TERRITORIAL Y ESCUDOS DE CONSERVACIÓN: ${secTerritorio}`,
      `4. RIESGOS SISTÉMICOS Y RUTA DE COLAPSO: ${secColapso}`
    ].join('\n');

    return { regime, isti, isse: s.isse, simYear: s.simYear, calYear: s.calYear, secCantidad, secCalidad, secTerritorio, secColapso };
  }

  // ================= EXPORTACIÓN FICHA HTML IMPRIMIBLE / PDF (v6.3) =================
  function escHtml(str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;')
      .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  function safeCanvasPng(selectorOrPredicate) {
    try {
      let cv = null;
      if (typeof selectorOrPredicate === 'string') {
        cv = document.querySelector(selectorOrPredicate);
      } else if (typeof selectorOrPredicate === 'function') {
        cv = Array.from(document.querySelectorAll('canvas')).find(selectorOrPredicate);
      }
      if (!cv || !cv.width || !cv.height) return '';
      return cv.toDataURL('image/png');
    } catch (_) {
      return '';
    }
  }

  function buildPrintableHtml() {
    const s = window.STIServicios && window.STIServicios.getState && window.STIServicios.getState();
    const n = buildNarrative(s);
    if (!s || !n) return '';

    const dm = window.STIDemografia && window.STIDemografia.getSummary ? window.STIDemografia.getSummary() : null;
    const hpBal = window.STIHidroPecuaria && window.STIHidroPecuaria.computeBalance
      ? window.STIHidroPecuaria.computeBalance(s.simYear) : null;

    const mapImg = safeCanvasPng(c => {
      const r = c.getBoundingClientRect();
      return r.width >= 300 && r.height >= 200 && c.id !== 'cvDemoCurve' && c.id !== 'cvHidroRegime';
    });
    const demoImg = safeCanvasPng('#cvDemoCurve');
    const hidroImg = safeCanvasPng('#cvHidroRegime');

    const nowStr = new Date().toLocaleString('es-CO', { dateStyle: 'long', timeStyle: 'short' });
    const scoreColor = v => v >= 72 ? '#059669' : (v >= 50 ? '#b45309' : (v >= 32 ? '#c2410c' : '#be123c'));

    const sseRows = (s.items || []).map(it => {
      const col = scoreColor(it.score);
      const dTxt = it.delta === 0 ? '—' : `${it.delta > 0 ? '+' : ''}${it.delta} pts`;
      return `
        <tr>
          <td style="font-weight:600;">${escHtml(it.name)}</td>
          <td style="width:140px;">
            <div class="bar-bg"><div class="bar-fg" style="width:${Math.max(0, Math.min(100, it.score))}%; background:${col};"></div></div>
          </td>
          <td style="text-align:right; font-weight:700; color:${col};">${it.score}%</td>
          <td style="text-align:right; color:${it.delta < 0 ? '#be123c' : '#059669'};">${dTxt}</td>
          <td style="font-size:11px; color:#334155;">${escHtml(it.metric)}</td>
        </tr>`;
    }).join('');

    let hidroBlock = '';
    if (hpBal) {
      const spOrder = ['Bovinos', 'Porcinos', 'Aves'];
      const spRows = spOrder
        .filter(k => hpBal.pec && hpBal.pec.bySpecies && hpBal.pec.bySpecies[k])
        .map(k => {
          const sp = hpBal.pec.bySpecies[k];
          return `<tr>
            <td><strong>${escHtml(k)}</strong></td>
            <td style="text-align:right;">${Math.round(sp.count).toLocaleString('es-CO')}</td>
            <td style="text-align:right;">${sp.waterLps.toFixed(1)} L/s</td>
            <td style="text-align:right;">${Math.round(sp.dboNetKgDay).toLocaleString('es-CO')} kg/d</td>
            <td style="text-align:right;">${escHtml(sp.modelo)}</td>
          </tr>`;
        }).join('');

      hidroBlock = `
      <section class="card avoid-break">
        <h2>Balance Hidrológico y Carga Pecuaria Real (v7.1)</h2>
        <div class="kpi-grid-4">
          <div class="kpi"><span>Q medio / Q eco</span><strong>${fmtQ(hpBal.qMed)} / ${fmtQ(hpBal.qEco)}</strong></div>
          <div class="kpi"><span>Q mín / Q máx</span><strong>${fmtQ(hpBal.qMin)} / ${fmtQ(hpBal.qMax)}</strong></div>
          <div class="kpi"><span>P / ETR / Escorr.</span><strong>${Math.round(hpBal.lluviaMm)} / ${Math.round(hpBal.etrMm)} / ${Math.round(hpBal.escorrMm)} mm</strong></div>
          <div class="kpi"><span>Infiltración / Recarga</span><strong>${Math.round(hpBal.infiltMm)} / ${Math.round(hpBal.recargaMm)} mm</strong></div>
        </div>
        ${spRows ? `
        <table class="tbl" style="margin-top:8px;">
          <thead><tr><th>Especie</th><th style="text-align:right;">Inventario (${s.calYear})</th><th style="text-align:right;">Consumo agua</th><th style="text-align:right;">DBO₅ neta al río</th><th style="text-align:right;">Modelo</th></tr></thead>
          <tbody>${spRows}</tbody>
          <tfoot>
            <tr>
              <td colspan="2"><strong>Total pecuario (manejo excretas: ${hpBal.pec.treatPct}%)</strong></td>
              <td style="text-align:right;"><strong>${hpBal.pec.totalWaterLps.toFixed(1)} L/s</strong></td>
              <td style="text-align:right;"><strong>${Math.round(hpBal.pec.totalDboNetKgDay).toLocaleString('es-CO')} kg/d</strong></td>
              <td style="text-align:right;">+${hpBal.pec.dboConcMedMgL.toFixed(1)} mg/L @Qmed</td>
            </tr>
          </tfoot>
        </table>` : ''}
      </section>`;
    }

    const visualsBlock = (mapImg || demoImg || hidroImg) ? `
      <section class="card avoid-break">
        <h2>Evidencia Cartográfica y Curvas Maestras</h2>
        <div class="visuals">
          ${mapImg ? `<figure class="map-fig"><img src="${mapImg}" alt="Mapa territorial" /><figcaption>Estado espacial del socio-ecosistema — ${escHtml(s.basinName)} (Año ${s.simYear} · ${s.calYear})</figcaption></figure>` : ''}
          <div class="mini-stack">
            ${demoImg ? `<figure><img src="${demoImg}" alt="Curva demográfica" /><figcaption>Trayectoria demográfica 1985–2060 (Matriz Maestra)</figcaption></figure>` : ''}
            ${hidroImg ? `<figure><img src="${hidroImg}" alt="Régimen mensual" /><figcaption>Régimen mensual real de precipitación (Ene–Dic)</figcaption></figure>` : ''}
          </div>
        </div>
      </section>` : '';

    return `<!DOCTYPE html>
<html lang="es">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
<title>Ficha Territorial — ${escHtml(s.basinName)} (Año ${s.simYear})</title>
<style>
  :root { --ink:#0f172a; --muted:#475569; --line:#cbd5e1; --bg:#f8fafc; --accent:#0369a1; }
  * { box-sizing:border-box; }
  body { margin:0; padding:18px; font-family:'Segoe UI',system-ui,-apple-system,sans-serif; color:var(--ink); background:#e2e8f0; line-height:1.45; }
  .sheet { max-width:960px; margin:0 auto; background:#fff; padding:24px 28px; border-radius:10px; box-shadow:0 8px 28px rgba(15,23,42,0.14); }
  .toolbar { max-width:960px; margin:0 auto 12px; display:flex; justify-content:flex-end; gap:8px; }
  .toolbar button { border:none; border-radius:6px; padding:8px 14px; font-weight:600; font-size:13px; cursor:pointer; }
  .btn-print { background:#0369a1; color:#fff; }
  .btn-close { background:#334155; color:#fff; }
  header.hdr { display:flex; justify-content:space-between; align-items:flex-start; gap:14px; border-bottom:2px solid var(--accent); padding-bottom:12px; margin-bottom:14px; }
  .hdr-left { display:flex; gap:12px; align-items:center; }
  .hdr h1 { margin:0; font-size:18px; color:#0c4a6e; }
  .hdr .sub { font-size:12px; color:var(--muted); margin-top:2px; }
  .badge { display:inline-block; padding:5px 10px; border-radius:999px; font-size:11px; font-weight:700; border:1.5px solid ${n.regime.color}; color:${n.regime.color}; background:${n.regime.bg}; text-align:right; }
  .kpi-grid-6 { display:grid; grid-template-columns:repeat(6, 1fr); gap:8px; margin-bottom:14px; }
  .kpi-grid-4 { display:grid; grid-template-columns:repeat(4, 1fr); gap:8px; }
  .kpi { background:var(--bg); border:1px solid var(--line); border-radius:6px; padding:7px 9px; }
  .kpi span { display:block; font-size:10px; text-transform:uppercase; color:var(--muted); letter-spacing:0.03em; }
  .kpi strong { display:block; font-size:14px; color:var(--ink); margin-top:2px; }
  .kpi small { display:block; font-size:10px; color:var(--muted); }
  section.card { border:1px solid var(--line); border-radius:8px; padding:12px 14px; margin-bottom:12px; background:#fff; }
  section.card h2 { margin:0 0 8px; font-size:13px; text-transform:uppercase; letter-spacing:0.04em; color:#0369a1; border-bottom:1px solid #e2e8f0; padding-bottom:4px; }
  table.tbl { width:100%; border-collapse:collapse; font-size:12px; }
  table.tbl th, table.tbl td { padding:6px 7px; border-bottom:1px solid #e2e8f0; vertical-align:middle; }
  table.tbl th { text-align:left; font-size:10.5px; text-transform:uppercase; color:var(--muted); background:#f1f5f9; }
  table.tbl tfoot td { background:#f8fafc; border-top:1.5px solid #94a3b8; }
  .bar-bg { width:100%; height:7px; background:#e2e8f0; border-radius:4px; overflow:hidden; }
  .bar-fg { height:100%; border-radius:4px; }
  .nar-item { padding:8px 10px; border-radius:6px; background:#f8fafc; border-left:4px solid #0ea5e9; margin-bottom:8px; font-size:12.5px; color:#1e293b; }
  .nar-item strong { display:block; font-size:11px; text-transform:uppercase; letter-spacing:0.03em; margin-bottom:3px; color:#0c4a6e; }
  .visuals { display:grid; grid-template-columns:1.5fr 1fr; gap:10px; align-items:start; }
  .visuals figure { margin:0; background:#0b1426; border-radius:6px; padding:6px; border:1px solid #cbd5e1; }
  .visuals img { width:100%; height:auto; display:block; border-radius:4px; }
  .visuals figcaption { font-size:10px; color:#cbd5e1; margin-top:4px; text-align:center; }
  .mini-stack { display:flex; flex-direction:column; gap:8px; }
  footer.ft { margin-top:12px; padding-top:8px; border-top:1px solid var(--line); display:flex; justify-content:space-between; font-size:10.5px; color:var(--muted); }
  .avoid-break { page-break-inside:avoid; break-inside:avoid; }
  @media print {
    @page { size:letter portrait; margin:10mm; }
    body { background:#fff; padding:0; -webkit-print-color-adjust:exact; print-color-adjust:exact; }
    .toolbar { display:none !important; }
    .sheet { box-shadow:none; padding:0; max-width:none; border-radius:0; }
  }
</style>
</head>
<body>
  <div class="toolbar">
    <button class="btn-print" onclick="window.print()">🖨️ Imprimir / Guardar como PDF</button>
    <button class="btn-close" onclick="window.close()">Cerrar</button>
  </div>
  <div class="sheet">
    <header class="hdr">
      <div class="hdr-left">
        <svg width="38" height="38" viewBox="0 0 40 40" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
          <circle cx="20" cy="20" r="19" fill="#0c4a6e" stroke="#38bdf8" stroke-width="1.5"/>
          <path d="M20 7 C14 16 11 20 11 25 a9 9 0 0 0 18 0 c0-5-3-9-9-18z" fill="#38bdf8"/>
          <path d="M16 25 c1.5 2.5 5 3.5 8 1" fill="none" stroke="#ecfeff" stroke-width="2" stroke-linecap="round"/>
        </svg>
        <div>
          <h1>Ficha de Diagnóstico Socio-Ecosistémico · ${escHtml(s.basinName)}</h1>
          <div class="sub">Observatorio de Vida Artificial y Seguridad Territorial v7.1 · Año simulado ${s.simYear} (${s.calYear}) · Generado: ${escHtml(nowStr)}</div>
        </div>
      </div>
      <div class="badge">${escHtml(n.regime.label)}</div>
    </header>

    <div class="kpi-grid-6">
      <div class="kpi"><span>ISTI / ISSE</span><strong>${n.isti} / ${s.isse}</strong><small>sobre 100 pts</small></div>
      <div class="kpi"><span>Población (${s.calYear})</span><strong>${s.popNow.toLocaleString('es-CO')}</strong><small>Pmax: ${((document.getElementById('stiPmaxInput') && Number(document.getElementById('stiPmaxInput').value) > 0) ? Math.round(Number(document.getElementById('stiPmaxInput').value)) : (dm ? dm.pMax : s.popNow)).toLocaleString('es-CO')}</small></div>
      <div class="kpi"><span>IUA Real</span><strong>${s.iuaPct.toFixed(1)}%</strong><small>RURH: ${fmtQ(s.qRurh)}</small></div>
      <div class="kpi"><span>Calidad Río (OD)</span><strong>${s.odMgL.toFixed(1)} mg/L</strong><small>PTAP: ${s.ptapCov}%</small></div>
      <div class="kpi"><span>Bosque Activo</span><strong>${s.forestHa.toLocaleString('es-CO')} ha</strong><small>${s.forestPct}% del Año 0</small></div>
      <div class="kpi"><span>Conservación</span><strong>${s.prediosCount} predios</strong><small>${s.prediosHa.toLocaleString('es-CO')} ha · ${s.protectedCarbonT.toLocaleString('es-CO')} tC bosque</small></div>
    </div>

    <section class="card">
      <h2>Servicios Socio-Ecosistémicos (ISSE: ${s.isse}/100) — Perfil Gráfico y Análisis</h2>
      <table class="tbl">
        <thead><tr><th>Servicio</th><th>Nivel</th><th style="text-align:right;">Índice</th><th style="text-align:right;">Δ Año 0</th><th>Indicador biofísico</th></tr></thead>
        <tbody>${sseRows}</tbody>
      </table>
      ${buildIsseChartsAndAnalysis(s)}
    </section>

    <section class="card">
      <h2>Crónica Viva del Socio-Ecosistema — Análisis Evolutivo</h2>
      <div class="nar-item" style="border-left-color:#0284c7;"><strong>1. Agua en cantidad — Presión antrópica vs. Pulso climático</strong>${escHtml(n.secCantidad)}</div>
      <div class="nar-item" style="border-left-color:#9333ea;"><strong>2. Calidad del agua, saneamiento y carga pecuaria</strong>${escHtml(n.secCalidad)}</div>
      <div class="nar-item" style="border-left-color:#059669;"><strong>3. Huella territorial, carbono y escudos de conservación</strong>${escHtml(n.secTerritorio)}</div>
      <div class="nar-item" style="border-left-color:${n.regime.color};"><strong>4. Riesgos sistémicos y ruta hacia el colapso socio-ecosistémico</strong>${escHtml(n.secColapso)}</div>
    </section>

    ${hidroBlock}
    ${visualsBlock}

    <footer class="ft">
      <span>Observatorio de Vida Artificial, Ecohidrología y Seguridad Territorial (v7.1 · Compatible SIHCLI-POTER)</span>
      <span>Factor limitante vigente: ${escHtml((window._stiLiveLimit && window._stiLiveLimit.label) ? cleanInfoSuffix(window._stiLiveLimit.label) : cleanInfoSuffix(s.limLabel))} (${(window._stiLiveLimit && Number.isFinite(window._stiLiveLimit.val)) ? window._stiLiveLimit.val : s.limVal}%) · Clima: ${escHtml(s.ensoLabel)}</span>
    </footer>
  </div>
</body>
</html>`;
  }

  function exportFichaHtml() {
    const html = buildPrintableHtml();
    const s = window.STIServicios && window.STIServicios.getState && window.STIServicios.getState();
    if (!html || !s) return;
    const slug = String(s.basinName || 'cuenca').toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '');
    const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `Ficha_${slug}_Anio${s.simYear}_${s.calYear}.html`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
    const msg = document.getElementById('stiNarCopyMsg');
    if (msg) { msg.textContent = 'Ficha HTML descargada'; setTimeout(() => { msg.textContent = ''; }, 2600); }
  }

  function printFichaPdf() {
    const html = buildPrintableHtml();
    if (!html) return;
    const w = window.open('', '_blank', 'width=1020,height=840');
    if (!w) {
      exportFichaHtml();
      return;
    }
    w.document.open();
    w.document.write(html);
    w.document.close();
    setTimeout(() => { try { w.focus(); w.print(); } catch (_) {} }, 450);
  }

  function injectUI() {
    if (document.getElementById('stiNarrativaCard')) return;
    const dock = ensureV6Dock();

    const st = document.createElement('style');
    st.textContent = `
      #stiNarrativaCard {
        background: rgba(11, 20, 38, 0.94);
        border: 1px solid rgba(56, 189, 248, 0.34);
        border-radius: 8px;
        padding: 7px 10px;
        color: #e2e8f0;
        font-size: 0.74rem;
      }
      #stiNarrativaCard summary {
        cursor: pointer;
        list-style: none;
        display: flex;
        justify-content: space-between;
        align-items: center;
        gap: 8px;
        font-weight: 700;
        color: #7dd3fc;
        user-select: none;
      }
      #stiNarrativaCard summary::-webkit-details-marker { display: none; }
      .sti-nar-sec {
        margin-top: 7px;
        padding: 6px 8px;
        border-radius: 6px;
        background: rgba(15, 23, 42, 0.78);
        border-left: 3px solid #38bdf8;
        line-height: 1.42;
        font-size: 0.72rem;
        color: #cbd5e1;
      }
      .sti-nar-sec strong.ttl {
        display: block;
        font-size: 0.69rem;
        text-transform: uppercase;
        letter-spacing: 0.03em;
        margin-bottom: 2px;
      }
    `;
    document.head.appendChild(st);

    const card = document.createElement('details');
    card.id = 'stiNarrativaCard';
    card.open = false;
    card.innerHTML = `
      <summary>
        <span>📖 CRÓNICA VIVA DEL SOCIO-ECOSISTEMA (ANÁLISIS EVOLUTIVO · CLIC PARA DESPLEGAR)</span>
        <span id="stiRegimePill" style="font-size:0.68rem; padding:1px 7px; border-radius:10px; border:1px solid #38bdf8;">Cargando...</span>
      </summary>
      <div id="stiNarBody" style="margin-top:6px;"></div>
      <div style="display:flex; justify-content:flex-end; align-items:center; flex-wrap:wrap; gap:6px; margin-top:7px;">
        <span id="stiNarCopyMsg" style="font-size:0.67rem; color:#6ee7b7; margin-right:auto;"></span>
        <button type="button" id="btnCopyNarrativa" class="btn sm" style="font-size:0.69rem;">📋 Copiar texto</button>
        <button type="button" id="btnExportFichaHtml" class="btn sm" style="font-size:0.69rem;">📄 Ficha HTML</button>
        <button type="button" id="btnPrintFichaPdf" class="btn sm" style="font-size:0.69rem; background:#0369a1; border-color:#38bdf8;">🖨️ Imprimir / PDF</button>
      </div>
    `;
    dock.appendChild(card);

    document.getElementById('btnCopyNarrativa')?.addEventListener('click', async () => {
      if (!lastReportText) return;
      const msg = document.getElementById('stiNarCopyMsg');
      try {
        await navigator.clipboard.writeText(lastReportText);
        if (msg) { msg.textContent = 'Diagnóstico copiado al portapapeles'; setTimeout(() => { msg.textContent = ''; }, 2400); }
      } catch (_) {
        if (msg) msg.textContent = 'No se pudo acceder al portapapeles';
      }
    });

    document.getElementById('btnExportFichaHtml')?.addEventListener('click', exportFichaHtml);
    document.getElementById('btnPrintFichaPdf')?.addEventListener('click', printFichaPdf);
  }

  function renderNarrative(services) {
    injectUI();
    const n = buildNarrative(services);
    if (!n) return;

    const pill = document.getElementById('stiRegimePill');
    const body = document.getElementById('stiNarBody');
    if (pill) {
      pill.textContent = `${n.regime.label} · Año ${n.simYear}`;
      pill.style.color = n.regime.color;
      pill.style.borderColor = n.regime.color;
      pill.style.background = n.regime.bg;
    }
    if (body) {
      body.innerHTML = `
        <div class="sti-nar-sec" style="border-left-color:#0ea5e9;">
          <strong class="ttl" style="color:#38bdf8;">1. Agua en cantidad — Presión antrópica vs. Pulso climático</strong>
          ${n.secCantidad}
        </div>
        <div class="sti-nar-sec" style="border-left-color:#a855f7;">
          <strong class="ttl" style="color:#c084fc;">2. Calidad del agua, saneamiento y carga pecuaria</strong>
          ${n.secCalidad}
        </div>
        <div class="sti-nar-sec" style="border-left-color:#10b981;">
          <strong class="ttl" style="color:#34d399;">3. Huella territorial, carbono y escudos de conservación</strong>
          ${n.secTerritorio}
        </div>
        <div class="sti-nar-sec" style="border-left-color:${n.regime.color};">
          <strong class="ttl" style="color:${n.regime.color};">4. Riesgos sistémicos y ruta hacia el colapso socio-ecosistémico</strong>
          ${n.secColapso}
        </div>
      `;
    }
  }

  function init() {
    injectUI();
    window.addEventListener('sti:services-updated', e => {
      const d = e && e.detail ? e.detail : {};
      renderNarrative(d.services);
    });
    setTimeout(() => renderNarrative(null), 700);
    window.STINarrativa = {
      getReportText: () => lastReportText,
      exportFichaHtml,
      printFichaPdf,
      refresh: () => renderNarrative(null)
    };
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => setTimeout(init, 320));
  } else {
    setTimeout(init, 320);
  }
})();