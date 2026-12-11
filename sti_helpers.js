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
      title: 'DHS / DENSURBAM — Densidad Habitacional Sostenible',
      match: /\bDHS\b|DENSURBAM/i,
      summary: 'Densidad poblacional efectiva (hab/ha) contrastada contra la altura promedio (pisos) y la capacidad de soporte urbano-ambiental.',
      detail: 'Evalúa si el crecimiento se absorbe en altura con espacio público o mediante expansión horizontal que sella suelos permeables.'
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
    p.innerHTML = `<strong>${item.title}</strong>${item.summary}<span class="sub">${item.detail}</span>`;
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

  function openGlossary() {
    if (!modalEl) {
      modalEl = document.createElement('div');
      modalEl.id = 'stiGlossaryModal';
      modalEl.innerHTML = `
        <div id="stiGlossaryBox">
          <div style="display:flex; justify-content:space-between; align-items:center; border-bottom:1px solid rgba(56,189,248,0.3); padding-bottom:8px; margin-bottom:10px;">
            <strong style="font-size:14px; color:#7dd3fc;">📖 Guía de Indicadores y Variables del Modelo (v7.1)</strong>
            <button type="button" id="btnCloseGloss" class="btn sm" style="font-size:11px;">Cerrar ✕</button>
          </div>
          ${GLOSSARY.map(g => `
            <div class="sti-gloss-item">
              <strong style="color:#6ee7b7; font-size:12px; display:block; margin-bottom:2px;">${g.title}</strong>
              <div style="font-size:11.8px; color:#e2e8f0;">${g.summary}</div>
              <div style="font-size:11px; color:#94a3b8; margin-top:3px;">${g.detail}</div>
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
      if (el.dataset.stiHelperDone || el.closest('#stiGlossaryModal, #stiHelpPopover')) return;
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
      ico.textContent = 'i';
      ico.addEventListener('mouseenter', () => showTip(found, ico));
      ico.addEventListener('mouseleave', hideTip);
      ico.addEventListener('click', e => { e.stopPropagation(); e.preventDefault(); showTip(found, ico); });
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