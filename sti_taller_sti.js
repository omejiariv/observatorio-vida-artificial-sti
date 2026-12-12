/* ============================================================================
   OBSERVATORIO DE VIDA ARTIFICIAL Y SEGURIDAD TERRITORIAL v7.2
   Modulo: sti_taller_sti.js - Taller Integral de Seguridad Territorial (Pestana 3)
   Recorrido guiado con verificacion automatica en vivo y Modo Tutor opcional.
   ============================================================================ */
(() => {
  const DRAWER_ID = 'stiTallerDrawer';
  const BTN_ID = 'btnOpenTallerSTI';
  let currentStep = 0;
  let tutorMode = false;
  let baselineSnapshot = null;
  let completedSteps = new Set();

  function esc(v) {
    return String(v == null ? '' : v)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function clickStiview(viewKey) {
    const b = document.querySelector('[data-stiview="' + viewKey + '"]');
    if (b) b.click();
  }

  function clickSubtab(subKey) {
    const b = document.querySelector('[data-subtab="' + subKey + '"]');
    if (b) b.click();
  }

  function ensureSTIMode() {
    if (window.App && window.App.activeMode !== 'sti') {
      const tab = document.querySelector('.tab-btn[data-mode="sti"]');
      if (tab) tab.click();
    }
  }

  function getActiveBasin() {
    return (window.STISupabase && window.STISupabase.getActiveBasin) ? window.STISupabase.getActiveBasin() : null;
  }

  function getLiveLimitingFromHUD() {
    const cards = document.querySelectorAll('.kpi-card');
    if (cards && cards[4]) {
      const valEl = cards[4].querySelector('.value');
      const raw = (valEl ? valEl.textContent : cards[4].textContent) || '';
      const clean = raw.replace(/[\u24d8\u2139\ufe0f]/g, '').replace(/([)%])\s*i\b/g, '$1').replace(/\s+/g, ' ').trim();
      if (clean && !/Sin superar/i.test(clean)) return clean;
    }
    if (window._stiLiveLimit && window._stiLiveLimit.label) {
      return `${window._stiLiveLimit.label} (${window._stiLiveLimit.val}%)`;
    }
    return '';
  }

  function getServices() {
    const s = (window.STIServicios && window.STIServicios.getState) ? window.STIServicios.getState() : null;
    const hudLim = getLiveLimitingFromHUD();
    if (s && hudLim) return Object.assign({}, s, { limLabel: hudLim });
    return s;
  }

  function getSimYear() {
    const s = getServices();
    if (s && Number.isFinite(s.simYear)) return s.simYear;
    const c0 = document.querySelector('.kpi-card .value');
    const m = c0 ? (c0.textContent || '').match(/A[\u00f1n]o\s*(\d+)/i) : null;
    return m ? Number(m[1]) : 0;
  }

  function loadRecommendedBasin() {
    ensureSTIMode();
    clickSubtab('escenarios');
    const ab = getActiveBasin();
    if (ab) return { ok: true, msg: `Cuenca ya cargada: ${ab.nombre}` };

    const sel = document.getElementById('stiRealBasinSelect');
    const btnLoad = document.getElementById('btnLoadRealBasin');
    if (sel && sel.options && sel.options.length > 0 && btnLoad) {
      let pickIdx = -1;
      for (let i = 0; i < sel.options.length; i++) {
        const txt = (sel.options[i].textContent || '').toLowerCase();
        if (txt.includes('grande') && txt.includes('chico')) { pickIdx = i; break; }
        if (pickIdx < 0 && txt.includes('aburr')) pickIdx = i;
      }
      if (pickIdx < 0) pickIdx = 0;
      sel.selectedIndex = pickIdx;
      sel.dispatchEvent(new Event('change', { bubbles: true }));
      btnLoad.click();
      return { ok: true, msg: 'Cargando cuenca real seleccionada desde Supabase/PostGIS...' };
    }
    return {
      ok: false,
      msg: 'Conecta Supabase con tu llave en Cabina Territorial -> Cuencas Reales IDEAM (o carga un .geojson / plantilla) y pulsa "Cargar cuenca real".'
    };
  }

  const STEPS = [
    {
      id: 'basin',
      badge: 'Paso 1 de 7 · Territorio Base',
      title: 'Selección y carga de cuenca hidrográfica real',
      goal: 'Carga una cuenca real IDEAM (ej. R. Grande - Chico - NSS o Río Aburrá) para inicializar coberturas, DEM, lluvia PPAM, concesiones RURH, embalses e inventario pecuario.',
      actionHint: 'En Cabina Territorial -> pestaña Territ., elige la cuenca en "Cuenca disponible" y pulsa "Cargar cuenca real".',
      tutorExplain: 'Al cargar una cuenca real, el motor calibra la malla espacial (hasta 200x100 celdas), cruza 18 coberturas reales, DEM, PPAM, pozos subterráneos, embalses DHIME, concesiones RURH y censos DANE/ICA.',
      tutorActionLabel: 'Cargar cuenca de estudio (Tutor)',
      runTutorAction: () => loadRecommendedBasin(),
      check: () => {
        const ab = getActiveBasin();
        if (ab) {
          baselineSnapshot = null;
          return { done: true, detail: `Cuenca activa: ${ab.nombre} (${Number(ab.area_km2 || 0).toFixed(1)} km²)` };
        }
        return { done: false, detail: 'Aún no hay una cuenca real cargada (estás en plantilla sintética).' };
      }
    },
    {
      id: 'carto',
      badge: 'Paso 2 de 7 · Cartografía Temática',
      title: 'Exploración de las vistas temáticas y perfil altitudinal',
      goal: 'Recorre las capas debajo del mapa: Coberturas (GEE), Conservación + Hídrica, Áreas Urbanas, Acuífero + Pozos y Relieve (DEM).',
      actionHint: 'Haz clic en las pestañas debajo del lienzo espacial para contrastar coberturas, áreas protegidas SIDAP, predios y cabeceras.',
      tutorExplain: 'La vista "Conservación + Hídrica" aísla los polígonos legales del SIDAP (DMI/Páramos), los predios de intervención en ámbar y la red de drenaje; "Áreas Urbanas" muestra cabeceras, centros poblados y la futura huella coral.',
      tutorActionLabel: 'Activar vista Conservación + Hídrica',
      runTutorAction: () => {
        clickStiview('conservacion');
        return { ok: true, msg: 'Vista "Conservación + Hídrica" activada en el lienzo.' };
      },
      check: () => {
        const v = window._stiActiveView || 'base';
        if (v !== 'base') {
          return { done: true, detail: `Vista temática explorada: "${v}".` };
        }
        return { done: false, detail: 'Cambia desde "Mapa Base" hacia "Conservación + Hídrica", "Áreas Urbanas" o "Coberturas (GEE)".' };
      }
    },
    {
      id: 'dir_rurh',
      badge: 'Paso 3 de 7 · Gobernanza y Oferta Hídrica',
      title: 'Auditoría de Áreas Protegidas (SIDAP), Predios y RURH',
      goal: 'Abre el Directorio SIDAP + Predios o revisa el Índice de Uso del Agua (IUA) y el acoplamiento de embalses.',
      actionHint: 'En el panel derecho pulsa "Directorio" (junto a Áreas Protegidas SIDAP) para auditar hectáreas, estrategias y exportar CSV/PDF.',
      tutorExplain: 'El IUA compara la demanda consuntiva depurada (RURH + crecimiento doméstico + pecuario) contra la oferta disponible (Qmedio - Qecológico). El Directorio muestra qué porcentaje de la cuenca está blindado jurídicamente.',
      tutorActionLabel: 'Abrir Directorio SIDAP + Predios',
      runTutorAction: () => {
        if (window.STIDirectorioConservacion && window.STIDirectorioConservacion.open) {
          window.STIDirectorioConservacion.open('sidap_basin');
          return { ok: true, msg: 'Directorio SIDAP + Predios abierto.' };
        }
        return { ok: false, msg: 'Carga primero una cuenca real en el Paso 1.' };
      },
      check: () => {
        const modalOpen = Boolean(document.getElementById('stiDirConsModal'));
        const ab = getActiveBasin();
        if (modalOpen) return { done: true, detail: 'Directorio SIDAP + Predios auditado.' };
        if (ab && completedSteps.has('dir_rurh')) return { done: true, detail: 'Auditoría SIDAP/Predios verificada.' };
        return { done: false, detail: 'Abre el botón "Directorio" en Áreas Protegidas SIDAP (o pulsa el botón del Tutor).' };
      }
    },
    {
      id: 'baseline',
      badge: 'Paso 4 de 7 · Línea Base Tendencial',
      title: 'Simulación tendencial y diagnóstico del Barril de Liebig',
      goal: 'Avanza la simulación al menos 25 años (ej. hasta 2050+) sin intervenciones y guarda el Escenario Base (E1).',
      actionHint: 'Pulsa "Iniciar" (o "Paso +1") hasta superar el Año 25, observa qué duela cede en el Barril de Liebig y pulsa "Guardar Esc.".',
      tutorExplain: 'Según la Ley del Mínimo de Liebig, la sostenibilidad territorial (ISTI) está limitada por el subsistema más débil (PTAP, PTAR, Relleno Sanitario, Movilidad o Bosque), no por el promedio.',
      tutorActionLabel: 'Simular 28 años y guardar Línea Base (E1)',
      runTutorAction: () => {
        ensureSTIMode();
        if (window.App && window.App.sti && window.App.sti.step) {
          const target = Math.max(28, getSimYear() + 28);
          while (getSimYear() < target) window.App.sti.step();
          window.App.render();
        }
        const btnSave = document.getElementById('btnSaveScenario');
        if (btnSave) btnSave.click();
        const s = getServices();
        if (s) baselineSnapshot = { isti: s.isti, isse: s.isse, odMgL: s.odMgL, iuaPct: s.iuaPct, year: s.simYear };
        return { ok: true, msg: `Simulación llevada al Año ${getSimYear()} y guardada en Escenarios.` };
      },
      check: () => {
        const yr = getSimYear();
        const s = getServices();
        if (yr >= 25) {
          if (!baselineSnapshot && s) baselineSnapshot = { isti: s.isti, isse: s.isse, odMgL: s.odMgL, iuaPct: s.iuaPct, year: yr };
          return { done: true, detail: `Año ${yr} alcanzado · Limitante: ${s ? s.limLabel : 'ver KPI'} · OD: ${s ? s.odMgL.toFixed(1) : '—'} mg/L.` };
        }
        return { done: false, detail: `Año actual: ${yr}. Avanza hasta el Año 25 o superior.` };
      }
    },
    {
      id: 'counterfactual',
      badge: 'Paso 5 de 7 · Experimento Contrafactual',
      title: 'Evaluación del escudo legal (SIDAP) y predios PSA',
      goal: 'Desactiva temporalmente "Barrera Predios de Conservación" o "Barrera Legal (SIDAP)" para medir cuántas celdas invadiría la huella urbana coral.',
      actionHint: 'En el panel derecho desmarca "Barrera Predios de Conservación", avanza unos años y revisa la vista "Áreas Urbanas" y la Crónica Viva.',
      tutorExplain: 'El modo contrafactual cuantifica el servicio de contención territorial de los predios PSA y las áreas protegidas SIDAP mostrando las celdas invadidas ("PSA inv." / "SIDAP inv.") cuando se retira la protección.',
      tutorActionLabel: 'Activar contrafactual PSA y avanzar 6 años',
      runTutorAction: () => {
        const cb = document.getElementById('stiPrediosShieldToggle');
        if (cb && cb.checked) cb.click();
        if (window.App && window.App.sti && window.App.sti.step) {
          for (let k = 0; k < 6; k++) window.App.sti.step();
          window.App.render();
        }
        clickStiview('urbano');
        return { ok: true, msg: 'Barrera de predios desactivada (+6 años simulados) y vista Áreas Urbanas abierta.' };
      },
      check: () => {
        const cbP = document.getElementById('stiPrediosShieldToggle');
        const cbL = document.getElementById('stiLegalShieldToggle');
        const off = (cbP && !cbP.checked) || (cbL && !cbL.checked);
        if (off || completedSteps.has('counterfactual')) {
          return { done: true, detail: 'Contrafactual evaluado (recuerda reactivar las barreras antes del paso de gestión).' };
        }
        return { done: false, detail: 'Desmarca "Barrera Predios de Conservación" o "Barrera Legal (SIDAP)" en el panel derecho.' };
      }
    },
    {
      id: 'poter',
      badge: 'Paso 6 de 7 · Planificación Prospectiva',
      title: 'Intervención integral con la Matriz POTER',
      goal: 'Reactiva las barreras de conservación, abre "Matriz POTER", aplica un portafolio de seguridad hídrica/resiliencia y mejora el estado del socio-ecosistema.',
      actionHint: 'Pulsa "Matriz POTER" en la barra superior, elige "Pacto Hídrico / Resiliente", pulsa "Cargar Portafolio" y simula el efecto.',
      tutorExplain: 'La Matriz POTER programa inversiones escalonadas (restauración riparia, ampliación PTAP/PTAR, biodigestores pecuarios y relleno sanitario) levantando las duelas críticas del Barril de Liebig.',
      tutorActionLabel: 'Aplicar Portafolio Resiliente + Reactivar Barreras',
      runTutorAction: () => {
        const cbP = document.getElementById('stiPrediosShieldToggle');
        if (cbP && !cbP.checked) cbP.click();
        const cbL = document.getElementById('stiLegalShieldToggle');
        if (cbL && !cbL.checked) cbL.click();
        if (window.STIMatrizPoter && window.STIMatrizPoter.openModal) {
          window.STIMatrizPoter.openModal();
          setTimeout(() => {
            const sel = document.getElementById('potPresetSel');
            const btn = document.getElementById('potBtnApplyPreset');
            if (sel && btn) {
              for (const opt of sel.options) {
                if (/resiliente|pacto/i.test(opt.value) || /resiliente|pacto/i.test(opt.textContent || '')) {
                  sel.value = opt.value;
                  break;
                }
              }
              btn.click();
            }
            if (window.App && window.App.sti && window.App.sti.step) {
              for (let k = 0; k < 10; k++) window.App.sti.step();
              window.App.render();
            }
          }, 120);
          return { ok: true, msg: 'Barreras reactivadas y Portafolio POTER aplicado con +10 años de respuesta.' };
        }
        return { ok: false, msg: 'Abre el botón "Matriz POTER" en la barra superior.' };
      },
      check: () => {
        const pot = (window.STIMatrizPoter && window.STIMatrizPoter.getState) ? window.STIMatrizPoter.getState() : null;
        const nItems = (pot && Array.isArray(pot.items)) ? pot.items.length : 0;
        if (nItems > 0) {
          const s = getServices();
          return { done: true, detail: `Portafolio activo (${nItems} intervenciones) · ISTI: ${s ? s.isti : '—'}/100 · OD: ${s ? s.odMgL.toFixed(1) : '—'} mg/L.` };
        }
        return { done: false, detail: 'Abre "Matriz POTER" y carga o agrega al menos una intervención territorial.' };
      }
    },
    {
      id: 'compare_pdf',
      badge: 'Paso 7 de 7 · Síntesis y Decisión',
      title: 'Comparación multi-escenario y Ficha de Diagnóstico',
      goal: 'Guarda el escenario intervenido (E2), abre "Escenarios" para comparar deltas (Δ ISTI, Δ ISSE, Δ OD) y genera la "Ficha HTML" o "Imprimir / PDF".',
      actionHint: 'Pulsa "Guardar Esc." -> "Escenarios" para ver los deltas frente a la línea base, y luego "Ficha HTML" al pie de la Crónica Viva.',
      tutorExplain: 'El Comparador calcula automáticamente los deltas entre tu línea base y las alternativas POTER, mientras la Ficha HTML/PDF consolida el perfil radar ISSE, el balance pecuario y la cartografía en un documento listo para decisión.',
      tutorActionLabel: 'Guardar E2 y abrir Comparador Multi-Escenario',
      runTutorAction: () => {
        const btnSave = document.getElementById('btnSaveScenario');
        if (btnSave) btnSave.click();
        const btnList = document.getElementById('btnOpenScenarios');
        if (btnList) btnList.click();
        return { ok: true, msg: 'Escenario guardado y Comparador Multi-Escenario abierto.' };
      },
      check: () => {
        const escOpen = Boolean(document.getElementById('stiScenariosModal'));
        const btnList = document.getElementById('btnOpenScenarios');
        const m = btnList ? (btnList.textContent || '').match(/\((\d+)\)/) : null;
        const cnt = m ? Number(m[1]) : 0;
        if (escOpen || cnt >= 2 || completedSteps.has('compare_pdf')) {
          return { done: true, detail: `Escenarios guardados: ${cnt}. ¡Taller integral completado!` };
        }
        return { done: false, detail: 'Guarda al menos 2 escenarios (Línea Base + Intervenido) y abre "Escenarios".' };
      }
    }
  ];

  let statusBanner = '';

  function evaluateAll() {
    let doneCount = 0;
    const states = STEPS.map((st, i) => {
      const res = st.check();
      if (res.done) {
        completedSteps.add(st.id);
        doneCount++;
      }
      return { step: st, index: i, done: res.done, detail: res.detail };
    });
    return { doneCount, states };
  }

  let lastRenderSig = '';
  function renderDrawer(force) {
    const box = document.getElementById(DRAWER_ID);
    if (!box) return;
    const { doneCount, states } = evaluateAll();
    const cur = states[currentStep] || states[0];
    const pct = Math.round((doneCount / STEPS.length) * 100);
    const sig = `${currentStep}|${tutorMode}|${doneCount}|${cur.done}|${cur.detail}|${statusBanner}`;
    if (!force && sig === lastRenderSig) return;
    lastRenderSig = sig;

    box.innerHTML = `
      <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;padding:10px 12px;background:linear-gradient(90deg,#0f172a,#0c4a6e);border-bottom:1px solid #334155;">
        <div>
          <div style="font-size:12.5px;font-weight:700;color:#7dd3fc;">🎓 Taller Integral · Seguridad Territorial (${doneCount}/${STEPS.length})</div>
          <div style="font-size:10.5px;color:#cbd5e1;">Guía práctica de cuenca real + Modo Tutor opcional</div>
        </div>
        <div style="display:flex;align-items:center;gap:6px;">
          <label title="Activa pistas conceptuales y ejecución guiada de soluciones" style="display:inline-flex;align-items:center;gap:4px;background:${tutorMode ? 'rgba(16,185,129,0.28)' : 'rgba(15,23,42,0.75)'};border:1px solid ${tutorMode ? '#34d399' : '#475569'};color:${tutorMode ? '#a7f3d0' : '#cbd5e1'};padding:3px 8px;border-radius:999px;font-size:10.5px;font-weight:700;cursor:pointer;">
            <input type="checkbox" id="stiTutorToggle" ${tutorMode ? 'checked' : ''} style="margin:0;cursor:pointer;"/> Modo Tutor
          </label>
          <button type="button" id="stiTallerClose" style="background:#1e293b;border:1px solid #475569;color:#f1f5f9;border-radius:6px;padding:3px 8px;font-size:11px;font-weight:700;cursor:pointer;">✕</button>
        </div>
      </div>

      <div style="padding:8px 12px 4px;">
        <div style="height:5px;background:#1e293b;border-radius:4px;overflow:hidden;margin-bottom:8px;">
          <div style="width:${pct}%;height:100%;background:linear-gradient(90deg,#38bdf8,#10b981);transition:width .25s;"></div>
        </div>
        <div style="display:flex;gap:4px;flex-wrap:wrap;margin-bottom:8px;">
          ${states.map(st => {
            const active = st.index === currentStep;
            const bg = st.done ? 'rgba(6,95,70,0.72)' : (active ? 'rgba(2,132,199,0.55)' : '#0f172a');
            const bd = st.done ? '#10b981' : (active ? '#38bdf8' : '#334155');
            const fg = st.done ? '#a7f3d0' : (active ? '#ffffff' : '#94a3b8');
            return `<button type="button" data-ts-step="${st.index}" style="flex:1;min-width:36px;padding:4px 0;border-radius:6px;background:${bg};border:1px solid ${bd};color:${fg};font-size:11px;font-weight:700;cursor:pointer;">${st.done ? '✓ ' : ''}${st.index + 1}</button>`;
          }).join('')}
        </div>
      </div>

      <div style="padding:0 12px 10px;overflow-y:auto;max-height:54vh;">
        <div style="background:rgba(15,23,42,0.85);border:1px solid ${cur.done ? '#10b981' : '#334155'};border-radius:9px;padding:10px 11px;">
          <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;margin-bottom:4px;">
            <span style="font-size:10px;text-transform:uppercase;letter-spacing:0.04em;color:#38bdf8;font-weight:700;">${esc(cur.step.badge)}</span>
            <span style="font-size:10px;padding:1px 7px;border-radius:999px;font-weight:700;${cur.done ? 'background:rgba(16,185,129,0.22);color:#6ee7b7;border:1px solid #10b981;' : 'background:rgba(245,158,11,0.18);color:#fde68a;border:1px solid #f59e0b;'}">${cur.done ? 'Completado' : 'Pendiente'}</span>
          </div>
          <div style="font-size:13px;font-weight:700;color:#f8fafc;margin-bottom:5px;">${esc(cur.step.title)}</div>
          <p style="margin:0 0 6px;font-size:11.5px;color:#e2e8f0;line-height:1.42;"><strong>Objetivo:</strong> ${esc(cur.step.goal)}</p>
          <p style="margin:0 0 6px;font-size:11px;color:#94a3b8;line-height:1.38;"><strong>Qué hacer:</strong> ${esc(cur.step.actionHint)}</p>
          <div style="font-size:11px;padding:6px 8px;border-radius:6px;background:rgba(2,6,23,0.65);border-left:3px solid ${cur.done ? '#10b981' : '#38bdf8'};color:${cur.done ? '#a7f3d0' : '#bae6fd'};">
            ${esc(cur.detail)}
          </div>
          ${tutorMode ? `
            <div style="margin-top:8px;padding:8px 9px;border-radius:7px;background:rgba(6,78,59,0.28);border:1px dashed rgba(52,211,153,0.55);">
              <div style="font-size:10.5px;font-weight:700;color:#6ee7b7;margin-bottom:3px;">🧭 Ruta de solución (Tutor)</div>
              <div style="font-size:11px;color:#d1fae5;line-height:1.38;margin-bottom:7px;">${esc(cur.step.tutorExplain)}</div>
              <button type="button" id="stiTutorRunBtn" style="width:100%;background:#059669;border:1px solid #34d399;color:#ffffff;border-radius:6px;padding:6px 10px;font-size:11.5px;font-weight:700;cursor:pointer;">▶ ${esc(cur.step.tutorActionLabel)}</button>
            </div>
          ` : ''}
        </div>
        ${statusBanner ? `<div style="margin-top:7px;padding:6px 8px;border-radius:6px;background:rgba(14,116,144,0.25);border:1px solid rgba(56,189,248,0.45);color:#e0f2fe;font-size:11px;">${esc(statusBanner)}</div>` : ''}
      </div>

      <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;padding:8px 12px;border-top:1px solid #1e293b;background:#070e1d;">
        <button type="button" id="stiTallerPrev" ${currentStep === 0 ? 'disabled' : ''} style="background:#1e293b;border:1px solid #334155;color:#cbd5e1;border-radius:6px;padding:5px 10px;font-size:11px;font-weight:600;cursor:pointer;opacity:${currentStep === 0 ? '0.45' : '1'};">◀ Anterior</button>
        <button type="button" id="stiTallerVerify" style="background:rgba(14,116,144,0.45);border:1px solid #22d3ee;color:#cffafe;border-radius:6px;padding:5px 10px;font-size:11px;font-weight:700;cursor:pointer;">Verificar paso</button>
        <button type="button" id="stiTallerNext" style="background:#0284c7;border:1px solid #38bdf8;color:#fff;border-radius:6px;padding:5px 10px;font-size:11px;font-weight:700;cursor:pointer;">${currentStep < STEPS.length - 1 ? 'Siguiente ▶' : 'Finalizar ✓'}</button>
      </div>
    `;

    // Eventos delegados persistentes en el contenedor (inmunes al auto-refresh)
    if (!box.dataset.delegated) {
      box.dataset.delegated = '1';
      box.addEventListener('click', e => {
        const t = e.target && e.target.closest('button');
        if (!t) return;
        if (t.id === 'stiTallerClose') { close(); return; }
        if (t.hasAttribute('data-ts-step')) {
          currentStep = Number(t.getAttribute('data-ts-step')) || 0;
          statusBanner = '';
          renderDrawer(true);
          return;
        }
        if (t.id === 'stiTallerPrev') {
          if (currentStep > 0) { currentStep--; statusBanner = ''; renderDrawer(true); }
          return;
        }
        if (t.id === 'stiTallerVerify') {
          statusBanner = '';
          renderDrawer(true);
          return;
        }
        if (t.id === 'stiTallerNext') {
          if (currentStep < STEPS.length - 1) {
            currentStep++;
            statusBanner = '';
            renderDrawer(true);
          } else {
            statusBanner = '¡Has recorrido todo el flujo del Taller Integral de Seguridad Territorial!';
            renderDrawer(true);
          }
          return;
        }
        if (t.id === 'stiTutorRunBtn') {
          const stObj = STEPS[currentStep] || STEPS[0];
          const res = stObj.runTutorAction ? stObj.runTutorAction() : null;
          statusBanner = (res && res.msg) ? res.msg : 'Acción ejecutada.';
          setTimeout(() => renderDrawer(true), 250);
        }
      });
      box.addEventListener('change', e => {
        if (e.target && e.target.id === 'stiTutorToggle') {
          tutorMode = !!e.target.checked;
          statusBanner = tutorMode ? 'Modo Tutor activado: puedes ver la explicación y ejecutar la ruta sugerida en cada paso.' : '';
          renderDrawer(true);
        }
      });
    }
  }

  function open() {
    ensureSTIMode();
    let box = document.getElementById(DRAWER_ID);
    if (!box) {
      box = document.createElement('div');
      box.id = DRAWER_ID;
      box.style.cssText = 'position:fixed;right:18px;bottom:18px;width:min(410px,94vw);z-index:9990;background:#0b1426;border:1px solid #38bdf8;border-radius:12px;box-shadow:0 18px 48px rgba(0,0,0,0.68);overflow:hidden;font-family:system-ui,-apple-system,sans-serif;';
      document.body.appendChild(box);
    }
    renderDrawer(true);
  }

  function close() {
    const box = document.getElementById(DRAWER_ID);
    if (box) box.remove();
  }

  function toggle() {
    if (document.getElementById(DRAWER_ID)) close();
    else open();
  }

  function injectHeaderButton() {
    if (document.getElementById(BTN_ID)) return;
    const manualBtn = document.getElementById('btnOpenManual') ||
      Array.from(document.querySelectorAll('.header-actions button, .header-actions a')).find(el => /Manual/i.test(el.textContent || ''));
    const container = manualBtn ? manualBtn.parentElement : document.querySelector('.header-actions');
    if (!container) return;

    const btn = document.createElement('button');
    btn.type = 'button';
    btn.id = BTN_ID;
    btn.className = 'btn sm';
    btn.textContent = '🎓 Taller Guiado';
    btn.title = 'Abrir Taller Integral paso a paso en Seguridad Territorial (con Modo Tutor opcional)';
    btn.style.cssText = 'border-color:#38bdf8;color:#bae6fd;background:rgba(2,132,199,0.24);font-weight:700;';
    btn.addEventListener('click', toggle);
    if (manualBtn) container.insertBefore(btn, manualBtn);
    else container.appendChild(btn);
  }

  window.STITallerIntegral = { open, close, toggle, refresh: renderDrawer };

  function boot() {
    injectHeaderButton();
    setInterval(() => {
      if (document.getElementById(DRAWER_ID)) renderDrawer();
    }, 1800);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => setTimeout(boot, 500));
  } else {
    setTimeout(boot, 500);
  }
})();
