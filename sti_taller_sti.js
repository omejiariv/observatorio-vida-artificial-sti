/* ============================================================================
   OBSERVATORIO DE VIDA ARTIFICIAL Y SEGURIDAD TERRITORIAL v7.4.0
   Modulo: sti_taller_sti.js - Taller Integral multiescala (8 pasos + Tutor)
   ============================================================================ */
(() => {
  const DRAWER_ID = 'stiTallerDrawer', BTN_ID = 'btnOpenTallerSTI', STYLE_ID = 'stiTallerStyles';
  let currentStep = 0, tutorMode = false, baselineSnapshot = null, lastUnitKey = '';
  let demoDhsInspected = false, statusBanner = '', lastRenderSig = '';
  const completedSteps = new Set();
  const LEVEL_LABELS = {
    ah: 'Área Hidrográfica (AH)', zh: 'Zona Hidrográfica (ZH)', szh: 'Subzona Hidrográfica (SZH)',
    nss1: 'Cuenca NSS1 (IDEAM)', nss2: 'Subcuenca NSS2 (IDEAM)', nss3: 'Microcuenca NSS3 (IDEAM)',
    depto: 'Departamento', region: 'Región', car: 'Autoridad CAR', subregion: 'Subregión',
    territorial: 'Territorial CAR', mpio: 'Municipio', comuna_med: 'Comuna (Medellín)',
    correg_med: 'Corregimiento (Medellín)', barrio_med: 'Barrio (Medellín)', vereda_med: 'Vereda (Medellín)'
  };
  const HYDRO_LEVELS = new Set(['ah', 'zh', 'szh', 'nss1', 'nss2', 'nss3']);
  const VIEW_LABELS = {
    base: 'Mapa Base', gee: 'Coberturas (GEE)', aquifer: 'Acuífero + Pozos', dem: 'Relieve (DEM)',
    ppam: 'Lluvia (PPAM)', rain: 'Lluvia (PPAM)', isochrone: 'Isocronas Puente', holdridge: 'Zonas Holdridge',
    escuelas: 'Escuelas Rurales', vias: 'Red Vial', conservacion: 'Conservación + Hídrica',
    urbano: 'Áreas Urbanas', zonas_verdes: 'Zonas Verdes AMVA'
  };
  function ensureStyles() {
    if (document.getElementById(STYLE_ID)) return;
    const s = document.createElement('style'); s.id = STYLE_ID;
    s.textContent = '#stiTallerDrawer{position:fixed;right:18px;bottom:18px;width:min(430px,94vw);max-height:84vh;overflow-y:auto;z-index:9990;background:#0b1426;border:1px solid #38bdf8;border-radius:12px;box-shadow:0 18px 46px rgba(0,0,0,.72);color:#e2e8f0;font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif}'
      + '#stiTallerDrawer .st-hd{display:flex;justify-content:space-between;align-items:center;gap:8px;padding:10px 12px;background:linear-gradient(90deg,#0c2444,#0b3b5b);border-bottom:1px solid rgba(56,189,248,.35);border-radius:11px 11px 0 0}'
      + '#stiTallerDrawer .st-bd{padding:9px 12px 4px}#stiTallerDrawer .st-bar{height:5px;background:#1e293b;border-radius:4px;overflow:hidden;margin-bottom:8px}'
      + '#stiTallerDrawer .st-bar>i{display:block;height:100%;background:linear-gradient(90deg,#0284c7,#10b981);transition:width .25s}'
      + '#stiTallerDrawer .st-pills{display:flex;gap:4px;margin-bottom:9px}#stiTallerDrawer .st-pill{flex:1;min-width:34px;padding:4px 0;border-radius:6px;background:#1e293b;border:1px solid #334155;color:#94a3b8;font-size:10.5px;font-weight:700;cursor:pointer}'
      + '#stiTallerDrawer .st-pill.done{background:rgba(5,150,105,.35);border-color:#34d399;color:#a7f3d0}#stiTallerDrawer .st-pill.act{background:#0284c7;border-color:#38bdf8;color:#fff}'
      + '#stiTallerDrawer .st-scales{display:grid;grid-template-columns:repeat(3,1fr);gap:5px;margin:7px 0 2px;font-size:9.8px}#stiTallerDrawer .st-scales>div{border-radius:6px;padding:4px 6px;border:1px solid rgba(56,189,248,.3);background:rgba(2,132,199,.14)}'
      + '#stiTallerDrawer .st-hint{margin-top:7px;padding:6px 8px;border-radius:6px;background:rgba(15,23,42,.82);border-left:3px solid #38bdf8;font-size:10.7px;line-height:1.4;color:#cbd5e1}'
      + '#stiTallerDrawer .st-st{margin-top:7px;padding:6px 8px;border-radius:6px;font-size:10.7px;border:1px solid rgba(251,191,36,.35);background:rgba(217,119,6,.14);color:#fcd34d}'
      + '#stiTallerDrawer .st-st.ok{border-color:rgba(52,211,153,.4);background:rgba(5,150,105,.16);color:#6ee7b7}'
      + '#stiTallerDrawer .st-tut{margin-top:8px;padding:8px 9px;border-radius:8px;background:rgba(16,185,129,.1);border:1px solid rgba(52,211,153,.38)}'
      + '#stiTallerDrawer .st-msg{margin-top:7px;padding:5px 8px;border-radius:6px;background:rgba(56,189,248,.14);border:1px solid rgba(56,189,248,.4);font-size:10.6px;color:#e0f2fe}'
      + '#stiTallerDrawer .st-ft{display:flex;align-items:center;justify-content:space-between;gap:6px;padding:9px 12px 10px;border-top:1px solid rgba(148,163,184,.18);margin-top:6px}'
      + '#stiTallerDrawer .st-btn{background:#1e293b;border:1px solid #334155;color:#cbd5e1;border-radius:6px;padding:5px 9px;font-size:11px;cursor:pointer}'
      + '#stiTallerDrawer .st-btn:disabled{opacity:.45;cursor:not-allowed}#stiTallerDrawer .st-btn.pri{background:#0284c7;border-color:#38bdf8;color:#fff;font-weight:700}'
      + '#stiTallerDrawer .st-btn.ver{background:rgba(14,116,144,.45);border-color:#22d3ee;color:#cffafe}#stiTallerDrawer .st-btn.run{width:100%;background:#059669;border-color:#34d399;color:#fff;padding:6px 10px;font-weight:700}';
    document.head.appendChild(s);
  }
  const esc = v => String(v == null ? '' : v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const clickStiview = k => { document.querySelector('[data-stiview="' + k + '"]')?.click(); };
  const clickSubtab = ks => { for (const k of ks) { const b = document.querySelector('[data-subtab="' + k + '"]'); if (b) { b.click(); return true; } } return false; };
  const ensureSTIMode = () => { if (window.App && window.App.activeMode !== 'sti') document.querySelector('.tab-btn[data-mode="sti"]')?.click(); };
  const getActiveUnit = () => (window.STISupabase && window.STISupabase.getActiveBasin) ? window.STISupabase.getActiveBasin() : null;
  const getUnitKey = u => u ? `${u.nivel || ''}|${u.codigo || ''}|${u.nombre || ''}` : '';
  const isHydroUnit = u => u ? (typeof u.es_cuenca === 'boolean' ? u.es_cuenca : HYDRO_LEVELS.has(String(u.nivel || '').toLowerCase())) : false;
  function getLiveLimitingFromHUD() {
    const cards = document.querySelectorAll('.kpi-card, .kpi');
    if (cards && cards[4]) {
      const raw = (cards[4].querySelector('.value')?.textContent || cards[4].textContent || '');
      const clean = raw.replace(/[\u24d8\u2139\ufe0f]/g, '').replace(/([)%])\s*i\b/g, '$1').replace(/\s+/g, ' ').trim();
      if (clean && !/Sin superar/i.test(clean)) return clean;
    }
    return (window._stiLiveLimit && window._stiLiveLimit.label) ? `${window._stiLiveLimit.label} (${window._stiLiveLimit.val}%)` : '';
  }
  function getServices() {
    const s = (window.STIServicios && window.STIServicios.getState) ? window.STIServicios.getState() : null;
    const lim = getLiveLimitingFromHUD();
    return (s && lim) ? Object.assign({}, s, { limLabel: lim }) : s;
  }
  function getSimYear() {
    const s = getServices();
    if (s && Number.isFinite(s.simYear)) return s.simYear;
    const c0 = document.querySelector('.kpi-card .value, .kpi .value');
    const m = c0 ? (c0.textContent || '').match(/A[\u00f1n]o\s*(\d+)/i) : null;
    return m ? Number(m[1]) : 0;
  }
  function advanceYears(nYears, minTarget) {
    if (!(window.App && window.App.sti && window.App.sti.step)) return;
    const target = Math.max(minTarget || 0, getSimYear() + nYears);
    let guard = 0;
    while (getSimYear() < target && guard++ < Math.max(180, nYears * 24)) window.App.sti.step();
    window.App.render?.();
  }
  function loadRecommendedUnit() {
    ensureSTIMode(); clickSubtab(['territ', 'territorio', 'escenarios']);
    const u = getActiveUnit();
    if (u) return { ok: true, msg: `Unidad de análisis ya cargada: ${u.nombre} (${LEVEL_LABELS[String(u.nivel || '').toLowerCase()] || u.nivel || 'Unidad'}).` };
    const sel = document.getElementById('stiSupaBasin') || document.getElementById('stiRealBasinSelect');
    const btn = document.getElementById('btnSupaLoad') || document.getElementById('btnLoadRealBasin');
    const opts = (sel && sel.options) ? Array.from(sel.options).filter(o => String(o.value || '').trim() !== '') : [];
    if (opts.length > 0 && btn) {
      let pick = '';
      for (const o of opts) {
        const t = (o.textContent || '').toLowerCase();
        if (t.includes('grande') && t.includes('chico')) { pick = o.value; break; }
        if (!pick && (t.includes('aburr') || t.includes('guarne') || t.includes('aranjuez') || t.includes('conquistadores'))) pick = o.value;
      }
      sel.value = pick || opts[0].value;
      sel.dispatchEvent(new Event('change', { bubbles: true }));
      const lbl = (sel.options[sel.selectedIndex]?.textContent || sel.value).trim();
      btn.click();
      return { ok: true, msg: `Cargando unidad de análisis: ${lbl}...` };
    }
    const keyInp = document.getElementById('stiSupaKey');
    if (keyInp) { const d = keyInp.closest('details'); if (d) d.open = true; keyInp.focus(); }
    return { ok: false, msg: 'Conecta tu llave en Cabina Territorial → Unidades de Análisis (Supabase PostGIS), elige escala y unidad disponible (o sube un .geojson) y pulsa cargar.' };
  }
  function openDhsInspection() {
    ensureSTIMode(); demoDhsInspected = true;
    const ico = document.querySelector('.sti-help-ico[data-key="DHS"]');
    if (ico) { ico.click(); return { ok: true, msg: 'Nota metodológica DHS abierta con telemetría en vivo.' }; }
    clickSubtab(['demo', 'demografia']);
    return { ok: true, msg: 'Pestaña Demo abierta en la Cabina Territorial.' };
  }
  const STEPS = [
    {
      id: 'basin', badge: 'Paso 1 de 8 · Unidad de Análisis',
      title: 'Selección y carga de una unidad de análisis real',
      goal: 'Conecta Supabase PostGIS y carga cualquiera de las 2.682 unidades de análisis en 16 niveles: Cuencas IDEAM (2.188), Territorio Maestro de Antioquia (159) o Medellín Urbano/Rural (335).',
      actionHint: 'En Cabina Territorial → Territ., elige "Escala territorial" (NSS1, Municipios, Comunas, Barrios o Veredas), selecciona una "Unidad disponible" y pulsa cargar. Sugerencias: R. Grande-Chico (NSS1), Guarne (mpio), Aranjuez/El Poblado (comuna), Los Conquistadores (barrio) o Palmitas Sector Central (vereda).',
      tutorExplain: '"Unidad de análisis" agrupa tanto cuencas hidrográficas IDEAM (sistemas cerrados: AH, ZH, SZH, NSS1, NSS2 y NSS3) como límites político-administrativos o ambientales (departamento, regiones, CAR, subregiones, territoriales, municipios, comunas, corregimientos, barrios y veredas). En límites abiertos el agua entra y sale por fronteras administrativas; tenlo presente al leer balance hídrico e IUA.',
      tutorActionLabel: 'Cargar unidad de análisis disponible (Tutor)',
      runTutorAction: loadRecommendedUnit,
      check: () => {
        const u = getActiveUnit(), key = getUnitKey(u);
        if (key !== lastUnitKey) { lastUnitKey = key; baselineSnapshot = null; }
        if (!u) return { done: false, detail: 'Aún no hay una unidad real cargada (estás en plantilla sintética).' };
        const lv = LEVEL_LABELS[String(u.nivel || '').toLowerCase()] || u.nivel || 'Unidad';
        return { done: true, detail: `${u.nombre} · ${lv} (${Number(u.area_km2 || 0).toFixed(2)} km² · ${isHydroUnit(u) ? 'Cuenca cerrada' : 'Unidad territorial abierta'})` };
      }
    },
    {
      id: 'carto', badge: 'Paso 2 de 8 · Cartografía y Modo Estudio',
      title: 'Vistas temáticas, hover en mapa y pantalla completa',
      goal: 'Recorre las vistas bajo el mapa, pasa el cursor sobre el lienzo para leer telemetría en tiempo real (lat/lon, uso, cota, pendiente, PPAM y capas visibles) y prueba Pantalla 100%.',
      actionHint: 'Alterna entre Coberturas (GEE), Relieve (DEM), Acuífero + Pozos, Lluvia (PPAM), Zonas Holdridge, Red Vial, Conservación + Hídrica o Zonas Verdes AMVA. En "Pantalla 100%" (o ⤢) usa H (ocultar paneles), rueda (zoom), arrastre directo o flechas (mover) y P (Perfil fijo).',
      tutorExplain: 'El globo flotante se adapta a la vista activa (pendiente local en DEM, multiplicador ENSO en PPAM, zona de vida en Holdridge) y suma nodos del modelo y vectores visibles. En modo expandido el motor dibuja en HiDPI (2×/3×) y ancla el perfil longitudinal al hacer zoom.',
      tutorActionLabel: 'Activar vista Conservación + Hídrica',
      runTutorAction: () => { ensureSTIMode(); clickStiview('conservacion'); return { ok: true, msg: 'Vista "Conservación + Hídrica" activada. Mueve el cursor sobre el mapa.' }; },
      check: () => {
        const v = window._stiActiveView || 'base';
        return v !== 'base' ? { done: true, detail: `Vista explorada: ${VIEW_LABELS[v] || v}.` } : { done: false, detail: 'Cambia desde "Mapa Base" hacia otra vista (ej. Conservación + Hídrica, DEM o GEE).' };
      }
    },
    {
      id: 'demo_dhs', badge: 'Paso 3 de 8 · Demografía y Morfología',
      title: 'Pirámide viva 21g, ocupación O(t) y altura (DHS)',
      goal: 'Inspecciona la estructura etaria (hover sobre la Pirámide Etaria Viva) y haz clic en (i) de POBLACIÓN · DHS para revisar viviendas, ocupación O(t) y pisos promedio.',
      actionHint: 'Pasa el cursor por las franjas de la pirámide (verde DANE 21g en Medellín urbano/correg.; ámbar Heredada 21g en veredas; 10 grupos en otras unidades) y pulsa (i) junto a "POBLACIÓN · DHS".',
      tutorExplain: 'La huella urbana y la altura responden al número de viviendas V = P / O, no solo a la población P. Al bajar O(t) por desdoblamiento de hogares (base DANE ECV 2.9/3.0/3.1 hab/viv; ECV 2025 en Palmitas 1.68, El Poblado 2.36, Laureles-Estadio 2.61 y Castilla 2.63), el territorio se expande, subdivide o crece en altura F = P / (O · dv · A_urb) sobre IO/APH de DENSURBAM 2017. Barrios/comunas de Medellín se fijan en Urbano y veredas con urbanFrac = 0 en Muy Rural.',
      tutorActionLabel: 'Abrir nota metodológica DHS en vivo',
      runTutorAction: openDhsInspection,
      check: () => {
        const note = document.getElementById('stiNoteModal');
        if (note && note.style.display === 'flex') demoDhsInspected = true;
        const dm = window._stiLastDensMeta, pyr = window.STIDemografia?.getOfficialPyramid?.();
        const tag = pyr ? (pyr.inherited ? 'Heredada 21g' : 'DANE 21g') : '10 grupos';
        const meta = dm ? `${Number(dm.pisos || 1).toFixed(1)} pisos · ${Number(dm.dhvNow || 3).toFixed(1)} h/v · ${Math.round(Number(dm.viviendas || 0)).toLocaleString('es-CO')} viv. · ${tag}` : tag;
        return (demoDhsInspected || completedSteps.has('demo_dhs')) ? { done: true, detail: `Revisado: ${meta}.` } : { done: false, detail: `Pulsa (i) en "POBLACIÓN · DHS" o abre Demo (${meta}).` };
      }
    },
    {
      id: 'dir_rurh', badge: 'Paso 4 de 8 · Gobernanza y Oferta Hídrica',
      title: 'Auditoría de Áreas Protegidas (SIDAP), Predios y RURH',
      goal: 'Abre el Directorio SIDAP + Predios o revisa el Índice de Uso del Agua (IUA) y el acoplamiento de embalses dentro de la unidad de análisis.',
      actionHint: 'En la cabina derecha pulsa "Directorio" (junto a Áreas Protegidas SIDAP) para auditar hectáreas, estrategias y exportar CSV, o consulta "Embalses" en la barra superior.',
      tutorExplain: 'El IUA compara la demanda consuntiva depurada (RURH + doméstica + pecuaria) frente a la oferta hídrica interna de la unidad de análisis. En barrios urbanos servidos por acueducto metropolitano externo, el RURH interno puede ser 0 m³/s.',
      tutorActionLabel: 'Abrir Directorio SIDAP + Predios',
      runTutorAction: () => {
        ensureSTIMode();
        if (window.STIDirectorioConservacion?.open) { window.STIDirectorioConservacion.open('sidap_basin'); return { ok: true, msg: 'Directorio SIDAP + Predios abierto.' }; }
        return { ok: false, msg: 'Carga primero una unidad de análisis real en el Paso 1.' };
      },
      check: () => {
        if (document.getElementById('stiDirConsModal')) return { done: true, detail: 'Directorio SIDAP + Predios auditado.' };
        if (getActiveUnit() && completedSteps.has('dir_rurh')) return { done: true, detail: 'Auditoría SIDAP/Predios verificada.' };
        return { done: false, detail: 'Pulsa "Directorio" en Áreas Protegidas SIDAP (o usa el botón del Tutor).' };
      }
    },
    {
      id: 'baseline', badge: 'Paso 5 de 8 · Línea Base Tendencial',
      title: 'Simulación tendencial y Barril de Liebig',
      goal: 'Avanza al menos 25 años (horizonte 2050+) sin intervenciones, usa hover sobre las 16 duelas del Barril de Liebig y guarda la Línea Base (E1).',
      actionHint: 'Pulsa "Iniciar" (o "Paso +1") hasta superar el Año 25. Pasa el cursor sobre cada duela (nombre completo, familia, umbral) y sobre la pirámide (delta vs. Año 0). Luego pulsa "Guardar Esc.".',
      tutorExplain: 'Según la Ley del Mínimo de Liebig, el ISTI queda condicionado por la duela más corta entre sus capacidades Naturales, de Infraestructura y Tecnología. Al avanzar los años observa cómo desciende O(t) y cómo aumenta la altura promedio en pisos.',
      tutorActionLabel: 'Simular 28 años y guardar Línea Base (E1)',
      runTutorAction: () => {
        ensureSTIMode(); advanceYears(28, 28);
        document.getElementById('btnSaveScenario')?.click();
        const s = getServices();
        if (s) baselineSnapshot = { isti: s.isti, isse: s.isse, odMgL: s.odMgL, iuaPct: s.iuaPct, year: s.simYear };
        return { ok: true, msg: `Simulación llevada al Año ${getSimYear()} y guardada en Escenarios.` };
      },
      check: () => {
        const yr = getSimYear(), s = getServices();
        if (yr < 25) return { done: false, detail: `Año actual: ${yr}. Avanza hasta el Año 25 o superior.` };
        if (!baselineSnapshot && s) baselineSnapshot = { isti: s.isti, isse: s.isse, odMgL: s.odMgL, iuaPct: s.iuaPct, year: yr };
        return { done: true, detail: `Año ${yr} · Limitante: ${s?.limLabel || 'ver KPI'} · OD: ${s && Number.isFinite(s.odMgL) ? s.odMgL.toFixed(1) + ' mg/L' : '—'}` };
      }
    },
    {
      id: 'counterfactual', badge: 'Paso 6 de 8 · Experimento Contrafactual',
      title: 'Escudo legal (SIDAP), predios PSA y demanda de vivienda',
      goal: 'Desactiva temporalmente la barrera de predios de conservación o la barrera legal (SIDAP) para medir la expansión urbana impulsada por nuevas viviendas (ΔV).',
      actionHint: 'En la cabina derecha desmarca "Barrera Predios de Conservación" o "Barrera Legal (SIDAP)", avanza unos años y revisa la vista "Áreas Urbanas" (celdas coral).',
      tutorExplain: 'La expansión horizontal se calcula a partir del incremento neto de viviendas (ΔV = V(t) − V(t−1)), no solo de población. El contrafactual compara la contención de acuerdos voluntarios PSA frente al blindaje jurídico del SIDAP.',
      tutorActionLabel: 'Activar contrafactual PSA y avanzar 6 años',
      runTutorAction: () => {
        ensureSTIMode();
        const cb = document.getElementById('stiPrediosShieldToggle'); if (cb && cb.checked) cb.click();
        advanceYears(6, 0); clickStiview('urbano');
        return { ok: true, msg: 'Barrera de predios desactivada (+6 años) y vista Áreas Urbanas abierta.' };
      },
      check: () => {
        const p = document.getElementById('stiPrediosShieldToggle'), l = document.getElementById('stiLegalShieldToggle');
        return ((p && !p.checked) || (l && !l.checked) || completedSteps.has('counterfactual'))
          ? { done: true, detail: 'Contrafactual evaluado (recuerda reactivar las barreras en el siguiente paso).' }
          : { done: false, detail: 'Desmarca "Barrera Predios de Conservación" o "Barrera Legal (SIDAP)".' };
      }
    },
    {
      id: 'poter', badge: 'Paso 7 de 8 · Planificación Prospectiva',
      title: 'Intervención integral con la Matriz POTER',
      goal: 'Reactiva las barreras de conservación, abre "Matriz POTER", aplica un portafolio sobre la unidad de análisis y evalúa la respuesta del sistema.',
      actionHint: 'Pulsa "Matriz POTER" en la barra superior, elige "Pacto Hídrico / Resiliente", pulsa "Cargar Portafolio" y simula la recuperación.',
      tutorExplain: 'La Matriz POTER programa acciones escalonadas: restauración riparia y SbN, ampliación/eficiencia PTAP y PTAR, biodigestores pecuarios, movilidad sostenible y gobernanza territorial.',
      tutorActionLabel: 'Aplicar Portafolio Resiliente + Reactivar Barreras',
      runTutorAction: () => {
        ensureSTIMode();
        const p = document.getElementById('stiPrediosShieldToggle'), l = document.getElementById('stiLegalShieldToggle');
        if (p && !p.checked) p.click(); if (l && !l.checked) l.click();
        if (!window.STIMatrizPoter?.openModal) return { ok: false, msg: 'Abre "Matriz POTER" en la barra superior.' };
        window.STIMatrizPoter.openModal();
        setTimeout(() => {
          const sel = document.getElementById('potPresetSel'), btn = document.getElementById('potBtnApplyPreset');
          if (sel && btn) {
            for (const o of sel.options) if (/resiliente|pacto/i.test(o.value + ' ' + (o.textContent || ''))) { sel.value = o.value; break; }
            btn.click();
          }
          advanceYears(10, 0); renderDrawer(true);
        }, 120);
        return { ok: true, msg: 'Barreras reactivadas y Portafolio POTER aplicado (+10 años).' };
      },
      check: () => {
        const n = window.STIMatrizPoter?.getState?.()?.items?.length || 0;
        if (!n) return { done: false, detail: 'Abre "Matriz POTER" y carga o agrega al menos una intervención.' };
        const s = getServices();
        return { done: true, detail: `Portafolio activo (${n} acciones) · ISTI: ${s ? s.isti : '—'}/100 · OD: ${s && Number.isFinite(s.odMgL) ? s.odMgL.toFixed(1) + ' mg/L' : '—'}` };
      }
    },
    {
      id: 'compare_pdf', badge: 'Paso 8 de 8 · Síntesis y Decisión',
      title: 'Comparación multi-escenario y Ficha de Diagnóstico',
      goal: 'Guarda el escenario intervenido (E2), abre "Escenarios" para comparar deltas (Δ ISTI, Δ ISSE, Δ OD) y genera la Ficha HTML/PDF de tu unidad de análisis.',
      actionHint: 'Pulsa "Guardar Esc." → "Escenarios" (o "Congelar A") y exporta Perfil CSV, corrida JSON o la Ficha HTML al pie de la Crónica Viva.',
      tutorExplain: 'El Comparador mide los deltas entre línea base y alternativas POTER. Como reto multiescala, repite los pasos 1 a 3 comparando una cuenca cerrada (NSS1), un municipio mixto (Guarne), una comuna/barrio urbano (DANE 21g) y una vereda rural (Heredada 21g).',
      tutorActionLabel: 'Guardar E2 y abrir Comparador Multi-Escenario',
      runTutorAction: () => { document.getElementById('btnSaveScenario')?.click(); document.getElementById('btnOpenScenarios')?.click(); return { ok: true, msg: 'Escenario guardado y Comparador abierto.' }; },
      check: () => {
        const m = (document.getElementById('btnOpenScenarios')?.textContent || '').match(/\((\d+)\)/), cnt = m ? Number(m[1]) : 0;
        return (document.getElementById('stiScenariosModal') || cnt >= 2 || completedSteps.has('compare_pdf'))
          ? { done: true, detail: `Escenarios guardados: ${cnt}. ¡Taller integral completado!` }
          : { done: false, detail: 'Guarda al menos 2 escenarios (Base + Intervenido) y abre "Escenarios".' };
      }
    }
  ];
  function evaluateAll() {
    let doneCount = 0;
    const states = STEPS.map((step, index) => { const r = step.check(); if (r.done) { completedSteps.add(step.id); doneCount++; } return { step, index, done: r.done, detail: r.detail }; });
    return { doneCount, states };
  }
  function renderDrawer(force) {
    const box = document.getElementById(DRAWER_ID); if (!box) return;
    const { doneCount, states } = evaluateAll(), cur = states[currentStep] || states[0];
    const sig = `${currentStep}|${tutorMode}|${doneCount}|${cur.done}|${cur.detail}|${statusBanner}`;
    if (!force && sig === lastRenderSig) return;
    lastRenderSig = sig;
    const pct = Math.round((doneCount / STEPS.length) * 100);
    const pills = states.map(st => `<button type="button" class="st-pill${st.index === currentStep ? ' act' : (st.done ? ' done' : '')}" data-ts-step="${st.index}" title="${esc(st.step.title)}">${st.index + 1}${st.done ? ' ✓' : ''}</button>`).join('');
    const scales = cur.step.id === 'basin' ? '<div class="st-scales"><div><strong style="color:#7dd3fc;display:block;">Cuencas IDEAM</strong>6 niveles · 2.188</div><div style="background:rgba(13,148,136,.14);border-color:rgba(45,212,191,.3);"><strong style="color:#5eead4;display:block;">Antioquia Maestro</strong>6 niveles · 159</div><div style="background:rgba(124,58,237,.16);border-color:rgba(167,139,250,.35);"><strong style="color:#c4b5fd;display:block;">Medellín U/R</strong>4 niveles · 335</div></div>' : '';
    const tut = tutorMode ? `<div class="st-tut"><div style="font-size:10px;font-weight:700;text-transform:uppercase;color:#6ee7b7;margin-bottom:3px;">Nota del Tutor</div><div style="font-size:11px;line-height:1.42;color:#d1fae5;margin-bottom:7px;">${esc(cur.step.tutorExplain)}</div><button type="button" id="stiTutorRunBtn" class="st-btn run">▶ ${esc(cur.step.tutorActionLabel)}</button></div>` : '';
    const msg = statusBanner ? `<div class="st-msg">${esc(statusBanner)}</div>` : '';
    box.innerHTML = `<div class="st-hd"><div><div style="font-size:12.4px;font-weight:700;color:#7dd3fc;">🎓 Taller Integral · v7.4 (${doneCount}/${STEPS.length})</div><div style="font-size:10.2px;color:#cbd5e1;">Guía multiescala por unidad de análisis + Modo Tutor</div></div><div style="display:flex;align-items:center;gap:6px;"><label style="display:inline-flex;align-items:center;gap:4px;font-size:10.5px;color:#e0f2fe;cursor:pointer;"><input type="checkbox" id="stiTutorToggle" ${tutorMode ? 'checked' : ''} style="margin:0;cursor:pointer;"/> Tutor</label><button type="button" id="stiTallerClose" class="st-btn" style="padding:2px 7px;">✕</button></div></div>`
      + `<div class="st-bd"><div class="st-bar"><i style="width:${pct}%"></i></div><div class="st-pills">${pills}</div><div style="font-size:10px;font-weight:700;text-transform:uppercase;color:#38bdf8;">${esc(cur.step.badge)}</div><div style="font-size:13.4px;font-weight:700;color:#f8fafc;margin:2px 0 5px;">${esc(cur.step.title)}</div><div style="font-size:11.3px;line-height:1.43;">${esc(cur.step.goal)}</div>${scales}<div class="st-hint"><strong style="color:#bae6fd;">Cómo hacerlo:</strong> ${esc(cur.step.actionHint)}</div><div class="st-st${cur.done ? ' ok' : ''}"><strong>${cur.done ? '✓ Listo:' : '○ Pendiente:'}</strong> ${esc(cur.detail)}</div>${tut}${msg}</div>`
      + `<div class="st-ft"><button type="button" id="stiTallerPrev" class="st-btn" ${currentStep === 0 ? 'disabled' : ''}>← Anterior</button><a href="manual_usuario.html?v=7.4.0" target="_blank" rel="noopener" style="font-size:10.3px;color:#7dd3fc;text-decoration:none;">📘 Manual</a><div style="display:flex;gap:5px;"><button type="button" id="stiTallerVerify" class="st-btn ver">Verificar</button><button type="button" id="stiTallerNext" class="st-btn pri">${currentStep < STEPS.length - 1 ? 'Siguiente →' : 'Finalizar'}</button></div></div>`;
    if (!box.dataset.delegated) {
      box.dataset.delegated = '1';
      box.addEventListener('click', e => {
        const t = e.target?.closest('button'); if (!t) return;
        if (t.id === 'stiTallerClose') { close(); return; }
        if (t.hasAttribute('data-ts-step')) { currentStep = Number(t.getAttribute('data-ts-step')) || 0; statusBanner = ''; renderDrawer(true); return; }
        if (t.id === 'stiTallerPrev' && currentStep > 0) { currentStep--; statusBanner = ''; renderDrawer(true); return; }
        if (t.id === 'stiTallerVerify') { statusBanner = ''; renderDrawer(true); return; }
        if (t.id === 'stiTallerNext') { if (currentStep < STEPS.length - 1) { currentStep++; statusBanner = ''; } else statusBanner = '¡Recorrido completado! Contrasta ahora otra escala territorial.'; renderDrawer(true); return; }
        if (t.id === 'stiTutorRunBtn') { const r = STEPS[currentStep]?.runTutorAction?.(); statusBanner = r?.msg || 'Acción ejecutada.'; setTimeout(() => renderDrawer(true), 250); }
      });
      box.addEventListener('change', e => {
        if (e.target?.id === 'stiTutorToggle') { tutorMode = !!e.target.checked; statusBanner = tutorMode ? 'Modo Tutor activado.' : ''; renderDrawer(true); }
      });
    }
  }
  function open() { ensureSTIMode(); ensureStyles(); if (!document.getElementById(DRAWER_ID)) { const b = document.createElement('div'); b.id = DRAWER_ID; document.body.appendChild(b); } renderDrawer(true); }
  const close = () => { document.getElementById(DRAWER_ID)?.remove(); };
  const toggle = () => { if (document.getElementById(DRAWER_ID)) close(); else open(); };
  function injectHeaderButton() {
    if (document.getElementById(BTN_ID)) return;
    const m = document.getElementById('btnManualUsuario') || document.getElementById('btnOpenManual') || Array.from(document.querySelectorAll('.header-actions button, .header-actions a')).find(el => /Manual/i.test(el.textContent || ''));
    const c = m ? m.parentElement : document.querySelector('.header-actions'); if (!c) return;
    const b = document.createElement('button'); b.type = 'button'; b.id = BTN_ID; b.className = 'btn sm';
    b.textContent = '🎓 Taller Guiado'; b.title = 'Abrir Taller Integral multiescala (8 pasos por unidad de análisis + Modo Tutor)';
    b.style.cssText = 'border-color:#38bdf8;color:#bae6fd;background:rgba(2,132,199,0.24);font-weight:700;';
    b.addEventListener('click', toggle);
    if (m) c.insertBefore(b, m); else c.appendChild(b);
  }
  document.addEventListener('click', e => {
    if (e.target?.closest?.('.sti-help-ico[data-key="DHS"], [data-subtab="demo"], [data-subtab="demografia"]')) {
      demoDhsInspected = true; if (document.getElementById(DRAWER_ID)) setTimeout(() => renderDrawer(true), 120);
    }
  }, true);
  window.STITallerIntegral = { open, close, toggle, refresh: renderDrawer };
  const boot = () => { injectHeaderButton(); setInterval(() => { if (document.getElementById(DRAWER_ID)) renderDrawer(); }, 1800); };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => setTimeout(boot, 500)); else setTimeout(boot, 500);
})();
