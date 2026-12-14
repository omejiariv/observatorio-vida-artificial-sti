/* ============================================================================
   OBSERVATORIO DE VIDA ARTIFICIAL Y SEGURIDAD TERRITORIAL v6.1
   Módulo: sti_helpers.js — Ayudas Contextuales (ⓘ) y Glosario Técnico Vivo
   ============================================================================ */
(() => {
  const GLOSSARY = [
    {
      key: 'ISTI',
      title: 'ISTI — Índice de Seguridad Territorial Integral (0–100)',
      match: /\bISTI\b/i,
      summary: 'Mide la sostenibilidad global del socio-ecosistema integrando agua (cantidad y calidad), bosque, alimentos, energía, infraestructura, salud y gobernabilidad.',
      detail: 'Escala: ≥70 Resiliente · 50–69 Alerta · 30–49 Estrés crónico · <30 Riesgo de colapso. Se penaliza fuertemente cuando alguna duela del Barril de Liebig cae cerca de 0%.'
    },
    {
      key: 'ISSE',
      title: 'ISSE — Índice de Servicios Socio-Ecosistémicos (0–100)',
      match: /\bISSE\b|SERVICIOS SOCIO-ECOSIST/i,
      summary: 'Promedio de los 5 servicios esenciales que sostienen la vida en la cuenca: Regulación hídrica, Purificación (OD), Carbono, Provisión y Hábitat ripario.',
      detail: 'Compara el estado en el Año t frente a la línea base del Año 0 (Δ pts), cuantificando degradación o restauración acumulada.'
    },
    {
      key: 'PMAX',
      title: 'Pmax — Techo o Capacidad de Carga Demográfica Logística',
      match: /Pmax|techo log[ií]stico/i,
      summary: 'Asíntota superior (K) de la curva logística calibrada con la Matriz Maestra Demográfica (DANE 1985–2042) para la cuenca.',
      detail: 'Indica la población hacia la cual tiende la cuenca sin colapso ecológico. Si "Freno Liebig" está activo y una duela crítica rompe su umbral, la población real puede contraerse muy por debajo de Pmax.'
    },
    {
      key: 'IUA',
      title: 'IUA Real — Índice de Uso del Agua (IDEAM)',
      match: /IUA\s*(Real|estimado)?/i,
      summary: 'Relación porcentual entre la demanda hídrica total (concesiones RURH + doméstica + pecuaria) y la oferta disponible (Qmedio − Qecológico).',
      detail: 'Categorías IDEAM: <1% Muy Bajo · 1–10% Bajo · 10–20% Moderado · 20–50% Alto · ≥50% Crítico (>100% indica sobreconcesión o dependencia de trasvases entre cuencas).'
    },
    {
      key: 'RURH',
      title: 'RURH — Registro Único de Recurso Hídrico',
      match: /\bRURH\b/i,
      summary: 'Sumatoria oficial de caudales concesionados (m³/s o L/s) registrados ante la autoridad ambiental en la cuenca.',
      detail: 'En cuencas metropolitanas como el Río Aburrá incluye usos industriales, energéticos y de acueducto que superan el caudal propio (dependiendo de trasvases como Riogrande II y La Fe).'
    },
    {
      key: 'LIEBIG',
      title: 'Barril de Liebig y Freno Liebig',
      match: /LIEBIG|FACTOR LIMITANTE/i,
      summary: 'Principio del factor limitante: la estabilidad del territorio no depende del promedio de sus recursos, sino de su duela más corta.',
      detail: 'Con "Freno Liebig" activo, una duela en ruptura (<15%) frena el crecimiento y puede detonar emigración/contracción demográfica en simulaciones multidecadales.'
    },
    {
      key: 'DHS',
      title: 'DHS — Densidad Habitacional Sostenible',
      match: /\bDHS\b|Densidad Habitacional/i,
      summary: 'Densidad poblacional efectiva (hab/ha) contrastada contra la altura promedio (pisos) y la capacidad de soporte urbano-ambiental.',
      detail: 'Evalúa si el crecimiento se absorbe en altura con espacio público o mediante expansión horizontal que sella suelos permeables.',
      noteTitle: 'Desdoblamiento de hogares, suelo efectivo (IO/APH) y altura en pisos',
      noteHtml: "<div class=\"sti-dhs-note\"><p>La mancha urbana y la necesidad de altura no las dicta la población (<b>P</b>) directamente, sino el <b>número de viviendas/hogares</b> (<b>V = P / O</b>), donde <b>O</b> es la ocupación promedio (<code>hab/viv</code>). Por eso el stock construido puede expandirse incluso con población estancada o en leve descenso (<i>desdoblamiento de hogares</i>).</p><p><b>Precisión histórica de escala:</b> las casas de 15 a 20 personas existieron en familias extensas tradicionales, aunque en las series oficiales censales de Colombia el promedio nacional partió más abajo y sigue cayendo con fuerza:</p><ul><li><b>Colombia (1993–2005, DANE):</b> el tamaño promedio del hogar bajó de <b>5.0</b> a <b>3.9</b> personas.</li><li><b>Colombia (2019–2023, ECV DANE):</b> pasó de <b>3.10</b> a <b>2.90</b> personas por hogar (<b>2.87</b> en cabeceras urbanas y <b>3.03</b> en centros poblados y rural disperso). Solo entre 1993 y 2023 eso implica <b>1.72×</b> más hogares para exactamente la misma población.</li><li><b>Medellín (ECV 2025):</b> los menores promedios de personas por vivienda aparecen en territorios envejecidos o de baja ocupación: <b>Palmitas (1.68)</b>, <b>El Poblado (2.36)</b>, <b>Laureles–Estadio (2.61)</b> y <b>Castilla (2.63)</b>.</li><li><b>Ritmo reciente en Medellín (2018–2026):</b> los hogares crecieron tres veces más rápido que la población (<b>+12%</b> frente a <b>+4%</b>; Medellín Cómo Vamos).</li></ul><div class=\"sti-eq\">P = V × O = (A<sub>urb</sub> · F · d<sub>v</sub>) · O &nbsp;&rArr;&nbsp; <b>F = P / (O · d<sub>v</sub> · A<sub>urb</sub>)</b></div><p>Donde <b>A<sub>urb</sub></b> es la huella urbana efectiva (ha), <b>d<sub>v</sub></b> es la densidad de viviendas por hectárea y por piso (<code>66.7 viv/(ha·piso)</code>, fórmula DENSURBAM <code>1.5·V / (100·A)</code>) y <b>F</b> es la altura promedio en pisos. Cuando <b>V = P / O</b> sube, el territorio solo tiene tres válvulas físicas:</p><ol><li><b>Expansión horizontal (&Delta;A<sub>urb</sub>):</b> mientras quede suelo urbanizable libre.</li><li><b>Subdivisión u ocupación en planta (&Delta;d<sub>v</sub>):</b> particionar viviendas grandes en apartamentos/apartaestudios o reducir patios y áreas libres.</li><li><b>Crecimiento en altura (&Delta;F):</b> densificación vertical una vez saturado el perímetro y el límite de subdivisión.</li></ol><p><b>Descomposición real del suelo (DENSURBAM 2017, 874 unidades base AMVA; &plusmn;0.1 pp por redondeo):</b></p><table><thead><tr><th>Ámbito (n)</th><th>IO const.</th><th>Vías</th><th>Equip.</th><th>EPE</th><th>Resto</th><th>APH</th></tr></thead><tbody><tr><td>Medellín Urbano (267)</td><td>29.9%</td><td>24.4%</td><td>4.5%</td><td>7.9%</td><td>33.3%</td><td>42.7%</td></tr><tr><td>AMVA Urbano (621)</td><td>29.0%</td><td>22.0%</td><td>4.1%</td><td>5.7%</td><td>39.1%</td><td>36.8%</td></tr><tr><td>AMVA Expansión (42)</td><td>4.4%</td><td>3.5%</td><td>0.5%</td><td>0.1%</td><td>91.5%</td><td>31.9%</td></tr><tr><td>AMVA Rural (211)</td><td>0.8%</td><td>1.5%</td><td>0.0%</td><td>0.2%</td><td>97.5%</td><td>25.1%</td></tr><tr><td>Los Conquistadores (1)</td><td>33.0%</td><td>47.6%</td><td>1.5%</td><td>8.3%</td><td>9.6%</td><td>32.1%</td></tr></tbody></table><p style=\"font-size:10.3px;color:#94a3b8;\"><i>Nota:</i> La altura efectiva se estima sobre la huella construida <b>IO</b> (30% urbano / 22% mixto / 15% rural) y la sostenible sobre <b>APH</b> (42% / 32% / 25%), descontando vías, equipamientos, EPE y retiros. En sectores con alta cubierta comercial o industrial (p. ej. La Candelaria o Guayabal), IO incluye techos no residenciales y la altura residencial representa una cota inferior.</p><details class=\"sti-sub-det\"><summary>Ejemplo de referencia: Los Conquistadores (Laureles–Estadio, 68 ha)</summary><p>En este barrio consolidado (47.6% del suelo en vías y 0.0 ha nuevas por urbanizar según DENSURBAM 2017), <b>9.501 hab</b> a <b>2.61 hab/viv</b> (ECV 2025) equivalen a <b>~3.640 viviendas</b> (53.5 viv/ha brutas). Aunque la población solo crezca <b>+4.8%</b> (de 9.501 a 9.956 hab; 146.4 hab/ha brutas), si por envejecimiento la ocupación baja de <b>2.61</b> a <b>2.10 hab/viv</b>, la demanda sube a <b>~4.741 viviendas</b> (<b>+30.2%</b>, más de seis veces el cambio poblacional). Con huella fija, esa presión exige subdivisión o mayor altura promedio, no 1 piso.</p></details></div>"
    },
    {
      key: 'OD_DBO',
      title: 'OD (Oxígeno Disuelto) y Carga Pecuaria (DBO₅)',
      match: /\bOD\b|DBO/i,
      summary: 'OD (mg/L) mide la salud del río para sostener vida acuática; DBO₅ (kg/d) mide la carga orgánica vertida por población sin PTAR y ganadería/porcicultura.',
      detail: 'Umbrales OD: ≥6,0 mg/L Saludable · 4,5–5,9 Deterioro moderado · 2,5–4,4 Hipoxia crítica · <2,5 Anoxia severa (condición séptica).'
    },
    {
      key: 'PTAP_PTAR',
      title: 'PTAP / PTAR y Acuífero',
      match: /\bPTAP\b|\bPTAR\b/i,
      summary: 'PTAP: cobertura/eficiencia de potabilización de agua. PTAR: cobertura de tratamiento de aguas residuales urbanas antes del vertimiento.',
      detail: 'La pérdida de bosque incrementa turbidez y sedimentos, castigando directamente la capacidad útil de la PTAP.'
    },
    {
      key: 'HIDRO',
      title: 'Balance Hidrológico (Qmed, Qeco, P, ETR, Esc, Recarga)',
      match: /Q\s*medio|Infilt\s*\/\s*Recarga/i,
      summary: 'Qmed: caudal medio anual · Qeco: caudal ecológico mínimo (~25% Qmed) · Qdisp = Qmed − Qeco.',
      detail: 'P: precipitación anual (mm) · ETR: evapotranspiración real · Esc: escorrentía superficial · Infilt/Recarga: agua que alimenta suelos y acuíferos.'
    },
    {
      key: 'PROT_VS_PREDIOS',
      title: 'Áreas Protegidas (Legal) vs. Predios de Conservación (Voluntarios)',
      match: /Predios\s+conservaci[oó]n|Escudo\s+de\s+conservaci[oó]n|[ÁA]reas\s+Protegidas/i,
      summary: 'Las Áreas Protegidas (RUNAP/PNN/DMI/Reservas) son restricción jurídica rígida (100% blindadas); los predios de conservación son acuerdos voluntarios/PSA más frágiles.',
      detail: 'Los predios voluntarios dependen de la permanencia y circunstancias del propietario, por lo que ofrecen resistencia parcial frente a la presión inmobiliaria urbana.'
    }
  ];

  let popEl = null;
  let modalEl = null;

  function ensureStyles() {
    if (document.getElementById('stiHelperStyles')) return;
    const st = document.createElement('style');
    st.id = 'stiHelperStyles';
    st.textContent = `
      .sti-help-ico {
        display: inline-flex; align-items: center; justify-content: center;
        width: 14px; height: 14px; margin-left: 4px; border-radius: 50%;
        background: rgba(56, 189, 248, 0.18); border: 1px solid rgba(56, 189, 248, 0.55);
        color: #7dd3fc; font-size: 9.5px; font-weight: 800; line-height: 1;
        cursor: help; vertical-align: middle; user-select: none;
        transition: background 0.15s, transform 0.15s;
      }
      .sti-help-ico:hover { background: rgba(56, 189, 248, 0.42); color: #fff; transform: scale(1.1); }
      #stiHelpPopover {
        position: fixed; z-index: 99999; max-width: 310px; display: none;
        background: #0b1426; color: #e2e8f0; border: 1px solid #38bdf8;
        border-radius: 8px; padding: 9px 11px; box-shadow: 0 10px 28px rgba(0,0,0,0.55);
        font-size: 11.5px; line-height: 1.42; pointer-events: none;
      }
      #stiHelpPopover strong { display: block; color: #7dd3fc; font-size: 12px; margin-bottom: 3px; }
      #stiHelpPopover .sub { display: block; color: #94a3b8; font-size: 10.8px; margin-top: 4px; border-top: 1px solid rgba(148,163,184,0.2); padding-top: 4px; }
      #stiGlossaryModal {
        position: fixed; inset: 0; z-index: 99998; display: none;
        background: rgba(2, 6, 23, 0.78); align-items: center; justify-content: center; padding: 16px;
      }
      #stiGlossaryBox {
        width: min(760px, 95vw); max-height: 84vh; overflow-y: auto;
        background: #0b1426; border: 1px solid #38bdf8; border-radius: 10px;
        padding: 16px 18px; color: #e2e8f0; box-shadow: 0 16px 40px rgba(0,0,0,0.65);
      }
      .sti-help-ico[data-note="1"] { cursor: pointer; }
      .sti-dhs-det { margin-top: 6px; border: 1px solid rgba(56,189,248,0.32); border-radius: 7px; padding: 6px 9px; background: rgba(15,23,42,0.72); }
      .sti-dhs-det > summary, .sti-sub-det > summary { cursor: pointer; color: #7dd3fc; font-weight: 700; font-size: 11.4px; list-style: none; }
      .sti-dhs-det > summary::-webkit-details-marker, .sti-sub-det > summary::-webkit-details-marker { display: none; }
      .sti-dhs-det > summary::before, .sti-sub-det > summary::before { content: '▸  '; color: #34d399; }
      .sti-dhs-det[open] > summary::before, .sti-sub-det[open] > summary::before { content: '▾  '; }
      .sti-dhs-note { font-size: 11.2px; line-height: 1.46; color: #cbd5e1; margin-top: 6px; }
      .sti-dhs-note p { margin: 5px 0; }
      .sti-dhs-note ul, .sti-dhs-note ol { margin: 4px 0 6px 18px; padding: 0; }
      .sti-dhs-note li { margin: 2px 0; }
      .sti-dhs-note code { background: rgba(56,189,248,0.12); color: #bae6fd; padding: 0 3px; border-radius: 3px; font-size: 10.6px; }
      .sti-dhs-note .sti-eq { text-align: center; padding: 6px 8px; margin: 7px 0; border-radius: 6px; background: rgba(2,132,199,0.16); border: 1px solid rgba(56,189,248,0.4); color: #e0f2fe; font-family: Georgia, serif; font-size: 12.2px; }
      .sti-dhs-note table { width: 100%; border-collapse: collapse; margin: 5px 0; font-size: 10.4px; }
      .sti-dhs-note th, .sti-dhs-note td { border: 1px solid rgba(148,163,184,0.25); padding: 2px 5px; text-align: right; }
      .sti-dhs-note th:first-child, .sti-dhs-note td:first-child { text-align: left; }
      .sti-dhs-note th { background: rgba(30,41,59,0.9); color: #7dd3fc; }
      .sti-sub-det { margin-top: 6px; padding-top: 5px; border-top: 1px dashed rgba(148,163,184,0.3); }
      .sti-live-dhs { display: grid; grid-template-columns: repeat(auto-fit, minmax(120px, 1fr)); gap: 6px; margin: 8px 0; padding: 7px; border-radius: 7px; background: rgba(16,185,129,0.09); border: 1px solid rgba(52,211,153,0.35); font-size: 10.6px; }
      .sti-live-dhs span { display: block; color: #94a3b8; font-size: 9.8px; }
      .sti-live-dhs strong { color: #6ee7b7; font-size: 11.8px; }
      #stiNoteModal { position: fixed; inset: 0; z-index: 100000; display: none; background: rgba(2,6,23,0.80); align-items: center; justify-content: center; padding: 14px; }
      #stiNoteBox { width: min(740px, 95vw); max-height: 86vh; overflow-y: auto; background: #0b1426; border: 1px solid #38bdf8; border-radius: 10px; padding: 14px 17px; color: #e2e8f0; box-shadow: 0 18px 44px rgba(0,0,0,0.7); }
      .sti-gloss-item {
        background: rgba(15, 23, 42, 0.85); border: 1px solid rgba(148,163,184,0.2);
        border-left: 3px solid #38bdf8; border-radius: 6px; padding: 8px 10px; margin-bottom: 8px;
      }
    `;
    document.head.appendChild(st);
  }

  function ensurePopover() {
    if (popEl) return popEl;
    popEl = document.createElement('div');
    popEl.id = 'stiHelpPopover';
    document.body.appendChild(popEl);
    return popEl;
  }

  function showTip(item, anchor) {
    const p = ensurePopover();
    const hint = item.noteHtml ? '<span style="display:block;color:#34d399;font-size:10.3px;margin-top:4px;font-weight:700;">Clic en (i) para desplegar nota metodológica completa →</span>' : '';
    p.innerHTML = `<strong>${item.title}</strong>${item.summary}<span class="sub">${item.detail}</span>${hint}`;
    p.style.display = 'block';
    const r = anchor.getBoundingClientRect();
    const pw = p.offsetWidth || 300;
    const ph = p.offsetHeight || 110;
    let left = r.left + r.width / 2 - pw / 2;
    left = Math.max(10, Math.min(window.innerWidth - pw - 10, left));
    let top = r.bottom + 8;
    if (top + ph > window.innerHeight - 10) top = Math.max(10, r.top - ph - 8);
    p.style.left = `${left}px`;
    p.style.top = `${top}px`;
  }

  function hideTip() {
    if (popEl) popEl.style.display = 'none';
  }

  let noteEl = null;
  function openNoteModal(item) {
    hideTip();
    if (!noteEl) {
      noteEl = document.createElement('div'); noteEl.id = 'stiNoteModal';
      noteEl.addEventListener('click', e => { if (e.target === noteEl) noteEl.style.display = 'none'; });
      document.addEventListener('keydown', e => { if (e.key === 'Escape' && noteEl.style.display === 'flex') noteEl.style.display = 'none'; });
      document.body.appendChild(noteEl);
    }
    const m = (item.key === 'DHS' && window._stiLastDensMeta) ? window._stiLastDensMeta : null;
    const f1 = v => (Number(v) || 0).toFixed(1);
    const live = m ? `<div class="sti-live-dhs"><div><span>Densidad bruta / DHS</span><strong>${f1(m.curDens)} / ${f1(m.dhsHabHa)} hab/ha</strong></div><div><span>Densidad s/APH (${Math.round((Number(m.aphFrac) || 0) * 100)}%)</span><strong>${f1(m.densNetaAph)} hab/ha</strong></div><div><span>Ocupación O(t) · Año ${Number(m.simYear) || 0}</span><strong>${f1(m.dhvNow)} hab/viv</strong><span>${m.dhvSource || ''}</span></div><div><span>Viviendas (V = P / O)</span><strong>${Math.round(Number(m.viviendas) || 0).toLocaleString('es-CO')} viv.</strong></div><div><span>Altura efectiva / sost.</span><strong>${f1(m.pisos)} / ${f1(m.pisosSost)} pisos</strong><span>${(Number(m.urbanFrac) < 0.05) ? `Rural s/APH ${Math.round((Number(m.aphFrac) || 0) * 100)}% (${f1(m.aphHa)} ha)` : `IO ${Math.round((Number(m.ioFrac) || 0) * 100)}% (${f1(m.ioHa)} ha)`}</span></div></div>` : '';
    noteEl.innerHTML = `<div id="stiNoteBox"><div style="display:flex;justify-content:space-between;align-items:center;border-bottom:1px solid rgba(56,189,248,0.3);padding-bottom:7px;margin-bottom:8px;"><strong style="font-size:13.5px;color:#7dd3fc;">${item.title}</strong><button type="button" id="btnCloseNote" class="btn sm" style="font-size:11px;">Cerrar ✕</button></div><div style="font-size:11.6px;color:#e2e8f0;">${item.summary}</div><div style="font-size:10.9px;color:#94a3b8;margin-top:2px;">${item.detail}</div>${live}<details class="sti-dhs-det" open><summary>${item.noteTitle || 'Nota metodológica'}</summary>${item.noteHtml}</details></div>`;
    document.getElementById('btnCloseNote')?.addEventListener('click', () => { noteEl.style.display = 'none'; });
    noteEl.style.display = 'flex';
  }

  function openGlossary() {
    if (!modalEl) {
      modalEl = document.createElement('div');
      modalEl.id = 'stiGlossaryModal';
      modalEl.innerHTML = `
        <div id="stiGlossaryBox">
          <div style="display:flex; justify-content:space-between; align-items:center; border-bottom:1px solid rgba(56,189,248,0.3); padding-bottom:8px; margin-bottom:10px;">
            <strong style="font-size:14px; color:#7dd3fc;">📖 Guía de Indicadores y Variables del Modelo (v7.4.0)</strong>
            <button type="button" id="btnCloseGloss" class="btn sm" style="font-size:11px;">Cerrar ✕</button>
          </div>
          ${GLOSSARY.map(g => `
            <div class="sti-gloss-item">
              <strong style="color:#6ee7b7; font-size:12px; display:block; margin-bottom:2px;">${g.title}</strong>
              <div style="font-size:11.8px; color:#e2e8f0;">${g.summary}</div>
              <div style="font-size:11px; color:#94a3b8; margin-top:3px;">${g.detail}</div>
              ${g.noteHtml ? `<details class="sti-dhs-det"><summary>${g.noteTitle || 'Ver nota metodológica'}</summary>${g.noteHtml}</details>` : ''}
            </div>`).join('')}
        </div>`;
      modalEl.addEventListener('click', e => { if (e.target === modalEl) modalEl.style.display = 'none'; });
      document.body.appendChild(modalEl);
      document.getElementById('btnCloseGloss')?.addEventListener('click', () => { modalEl.style.display = 'none'; });
    }
    modalEl.style.display = 'flex';
  }

  function attachHeaderButton() {
    if (document.getElementById('btnOpenStiGlossary')) return;
    const jsonBtn = Array.from(document.querySelectorAll('button')).find(b => /^JSON$/i.test((b.textContent || '').trim()));
    const btn = document.createElement('button');
    btn.id = 'btnOpenStiGlossary';
    btn.type = 'button';
    btn.className = 'btn sm';
    btn.textContent = 'ⓘ Glosario';
    btn.title = 'Abrir guía explicativa de indicadores del modelo';
    btn.style.cssText = 'font-size:0.72rem; margin-left:4px; border-color:#38bdf8; color:#7dd3fc;';
    btn.addEventListener('click', openGlossary);
    if (jsonBtn && jsonBtn.parentElement) jsonBtn.parentElement.appendChild(btn);
  }

  function decorateLabels() {
    const targets = document.querySelectorAll('span, div, label, summary, strong, h3, h4');
    targets.forEach(el => {
      if (el.dataset.stiHelperDone || el.closest('#stiGlossaryModal, #stiHelpPopover, #stiNoteModal, #stiMapHoverTip, #stiChartHoverTip, #stiTallerDrawer')) return;
      if (el.children.length > 1) return;
      const txt = (el.textContent || '').trim();
      if (!txt || txt.length > 62) return;

      const found = GLOSSARY.find(g => g.match.test(txt));
      if (!found) return;
      if (el.parentElement && el.parentElement.querySelector(`.sti-help-ico[data-key="${found.key}"]`)) {
        el.dataset.stiHelperDone = '1';
        return;
      }

      el.dataset.stiHelperDone = '1';
      const ico = document.createElement('span');
      ico.className = 'sti-help-ico';
      ico.dataset.key = found.key;
      if (found.noteHtml) ico.dataset.note = '1';
      ico.textContent = 'i';
      ico.addEventListener('mouseenter', () => showTip(found, ico));
      ico.addEventListener('mouseleave', hideTip);
      ico.addEventListener('click', e => { e.stopPropagation(); e.preventDefault(); if (found.noteHtml) openNoteModal(found); else showTip(found, ico); });
      el.appendChild(ico);
    });
  }

  function init() {
    ensureStyles();
    attachHeaderButton();
    decorateLabels();
    setInterval(() => { attachHeaderButton(); decorateLabels(); }, 1800);
    window.STIHelpers = { openGlossary, decorateLabels, glossary: GLOSSARY };
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => setTimeout(init, 450));
  } else {
    setTimeout(init, 450);
  }
})();