/* ============================================================================
   OBSERVATORIO DE VIDA ARTIFICIAL Y SEGURIDAD TERRITORIAL v5.6
   Módulo: sti_ux.js
   - Leyendas contextuales dinámicas (Isocronas Puente en km/min, Holdridge,
     Acuífero + Pozos, Relieve DEM y Lluvia PPAM)
   - Zoom interactivo (1x a 6x con rueda del mouse y botones) + Paneo seguro
     (compatible con Trazar Perfil e inspector por getBoundingClientRect)
   - Modo Pantalla Completa real (100vw x 100vh) para el mapa y su perfil
   ============================================================================ */
(() => {
  const ISO_BANDS = [
    { hex: '#16a34a', label: 'Muy cercana', frac0: 0.00, frac1: 0.20 },
    { hex: '#84cc16', label: 'Cercana',     frac0: 0.20, frac1: 0.40 },
    { hex: '#eab308', label: 'Intermedia',  frac0: 0.40, frac1: 0.60 },
    { hex: '#f97316', label: 'Periférica',  frac0: 0.60, frac1: 0.80 },
    { hex: '#dc2626', label: 'Alejada',     frac0: 0.80, frac1: 1.00 }
  ];

  const HOLDRIDGE_ITEMS = [
    { hex: '#eab308', code: 'bs-T',   desc: 'Bosque seco Tropical' },
    { hex: '#65a30d', code: 'bh-T',   desc: 'Bosque húmedo Tropical' },
    { hex: '#4d7c0f', code: 'bh-PM',  desc: 'Bosque húmedo Premontano' },
    { hex: '#15803d', code: 'bmh-PM', desc: 'Bosque muy húmedo Premontano' },
    { hex: '#3f6212', code: 'bh-MB',  desc: 'Bosque húmedo Montano Bajo' },
    { hex: '#0d9488', code: 'bmh-MB', desc: 'Bosque muy húmedo Montano Bajo' },
    { hex: '#0369a1', code: 'bp-MB',  desc: 'Bosque pluvial Montano Bajo' },
    { hex: '#2563eb', code: 'bh-M',   desc: 'Bosque húmedo Montano' },
    { hex: '#4f46e5', code: 'bmh-M',  desc: 'Bosque muy húmedo Montano' },
    { hex: '#9333ea', code: 'Páramo', desc: 'Páramo / Subpáramo (>3.200 m)' }
  ];

  const AQUIFER_ITEMS = [
    { hex: '#0284c7', label: 'Acuífero libre / zona saturada' },
    { hex: '#22d3ee', label: 'Nivel freático y recarga aluvial' },
    { hex: '#f97316', label: 'Cono de abatimiento por bombeo' },
    { hex: '#ef4444', label: 'Zona crítica de sobreexplotación' },
    { hex: '#f8fafc', label: 'Pozos profundos activos' }
  ];

  let scale = 1;
  let panX = 0;
  let panY = 0;
  let panMode = false;
  let dragging = false;
  let dragStartX = 0;
  let dragStartY = 0;
  let startPanX = 0;
  let startPanY = 0;
  let isFullScreen = false;
  let activeViewKey = 'base';

  function injectStyles() {
    if (document.getElementById('stiUxStyles')) return;
    const st = document.createElement('style');
    st.id = 'stiUxStyles';
    st.textContent = `
      .sti-zoom-stage {
        position: relative;
        overflow: hidden;
        border-radius: 6px;
        background: #050a14;
      }
      .sti-zoom-stage canvas {
        display: block;
        transform-origin: 0 0;
        will-change: transform;
      }
      .sti-zoom-stage.pan-ready { cursor: grab; }
      .sti-zoom-stage.pan-dragging { cursor: grabbing !important; }

      .sti-ctx-legend {
        display: none;
        flex-wrap: wrap;
        align-items: center;
        gap: 6px 10px;
        margin-top: 5px;
        padding: 6px 8px;
        background: rgba(8, 15, 28, 0.88);
        border: 1px solid rgba(56, 189, 248, 0.35);
        border-radius: 6px;
        font-size: 0.72rem;
        color: #cbd5e1;
      }
      .sti-ctx-legend.visible { display: flex; }
      .sti-ctx-title {
        font-weight: 700;
        color: #7dd3fc;
        margin-right: 4px;
      }
      .sti-ctx-chip {
        display: inline-flex;
        align-items: center;
        gap: 4px;
        white-space: nowrap;
      }
      .sti-ctx-sw {
        width: 11px;
        height: 11px;
        border-radius: 2px;
        border: 1px solid rgba(255,255,255,0.28);
        display: inline-block;
        flex-shrink: 0;
      }

      .sti-card-fullscreen {
        position: fixed !important;
        inset: 0 !important;
        z-index: 9999 !important;
        width: 100vw !important;
        height: 100vh !important;
        max-width: none !important;
        max-height: none !important;
        margin: 0 !important;
        padding: 10px 14px !important;
        border-radius: 0 !important;
        background: #060d1b !important;
        display: flex !important;
        flex-direction: column !important;
        overflow-y: auto !important;
      }
      .sti-card-fullscreen .sti-zoom-stage {
        flex: 1 1 auto !important;
        min-height: 62vh !important;
        display: flex !important;
        align-items: center !important;
        justify-content: center !important;
      }
      .sti-card-fullscreen .sti-zoom-stage canvas {
        width: 100% !important;
        height: auto !important;
        max-height: calc(100vh - 185px) !important;
        object-fit: contain !important;
      }
    `;
    document.head.appendChild(st);
  }

  function getActiveAreaKm2() {
    const ab = window.STISupabase && window.STISupabase.getActiveBasin && window.STISupabase.getActiveBasin();
    if (ab && Number(ab.area_km2) > 0) return Number(ab.area_km2);
    const hint = document.getElementById('canvasHint');
    if (hint) {
      const m = hint.textContent.match(/(\d+(?:[.,]\d+)?)\s*ha\/celda/i);
      const mCells = hint.textContent.match(/\((\d+)\s*celdas\)/i);
      if (m && mCells) {
        const haCell = parseFloat(m[1].replace(',', '.'));
        const nCells = parseInt(mCells[1], 10);
        if (haCell > 0 && nCells > 0) return (haCell * nCells) / 100;
      }
    }
    return 50;
  }

  function detectViewKeyFromBtn(btn) {
    if (!btn) return 'base';
    const ds = ((btn.dataset && (btn.dataset.stiview || btn.dataset.view)) || '').toLowerCase();
    const t = (btn.textContent || '').toLowerCase();
    if (t.includes('isocron') || ds.includes('iso') || ds.includes('bridge') || ds.includes('puente')) return 'iso';
    if (t.includes('holdridge') || ds.includes('holdridge')) return 'holdridge';
    if (t.includes('acuíf') || t.includes('acuif') || ds.includes('aquif')) return 'aquifer';
    if (t.includes('dem') || t.includes('relieve') || ds.includes('dem')) return 'dem';
    if (t.includes('ppam') || t.includes('lluvia') || ds.includes('ppam') || ds.includes('rain')) return 'ppam';
    if (t.includes('cobertur') || t.includes('gee') || ds.includes('gee') || ds.includes('cob')) return 'gee';
    return ds || 'base';
  }

  function renderContextLegend(box) {
    if (!box) return;
    const areaKm2 = getActiveAreaKm2();

    if (activeViewKey === 'iso' || activeViewKey === 'isocronas') {
      // Distancia característica máxima al puente/centralidad según el tamaño de la cuenca
      const maxDistKm = Math.max(2.0, Math.sqrt(areaKm2) * 1.15);
      // Velocidad efectiva rural/montaña (vías veredales + senderos)
      const speedKmH = areaKm2 > 500 ? 32 : (areaKm2 > 80 ? 22 : 12);
      const fmtKm = v => v < 10 ? v.toFixed(1) : Math.round(v).toString();
      const fmtMin = km => {
        const mins = Math.round((km / speedKmH) * 60);
        return mins >= 90 ? `${(mins / 60).toFixed(1)} h` : `${mins} min`;
      };

      const itemsHtml = ISO_BANDS.map((b, idx) => {
        const d0 = b.frac0 * maxDistKm;
        const d1 = b.frac1 * maxDistKm;
        const rangeTxt = idx === ISO_BANDS.length - 1
          ? `> ${fmtKm(d0)} km (> ${fmtMin(d0)})`
          : `${fmtKm(d0)}–${fmtKm(d1)} km (${fmtMin(d0)}–${fmtMin(d1)})`;
        return `<span class="sti-ctx-chip" title="${b.label}: ${rangeTxt}"><span class="sti-ctx-sw" style="background:${b.hex};"></span><strong>${b.label}:</strong> ${rangeTxt}</span>`;
      }).join('');

      box.innerHTML = `<span class="sti-ctx-title">Isocronas al Puente / Centralidad (accesibilidad estimada · ${areaKm2.toLocaleString('es-CO', { maximumFractionDigits: 1 })} km²):</span>${itemsHtml}`;
      box.classList.add('visible');
      return;
    }

    if (activeViewKey === 'holdridge') {
      const itemsHtml = HOLDRIDGE_ITEMS.map(it =>
        `<span class="sti-ctx-chip" title="${it.desc}"><span class="sti-ctx-sw" style="background:${it.hex};"></span><strong>${it.code}</strong></span>`
      ).join('');
      box.innerHTML = `<span class="sti-ctx-title">Zonas de Vida Holdridge (cruce altitud DEM × lluvia PPAM):</span>${itemsHtml}`;
      box.classList.add('visible');
      return;
    }

    if (activeViewKey === 'aquifer') {
      const itemsHtml = AQUIFER_ITEMS.map(it =>
        `<span class="sti-ctx-chip"><span class="sti-ctx-sw" style="background:${it.hex};"></span>${it.label}</span>`
      ).join('');
      box.innerHTML = `<span class="sti-ctx-title">Hidrogeología y Pozos:</span>${itemsHtml}`;
      box.classList.add('visible');
      return;
    }

    box.classList.remove('visible');
    box.innerHTML = '';
  }

  function init() {
    const overlayBar = document.getElementById('stiOverlayBar');
    if (!overlayBar) return;
    const card = overlayBar.closest('.card') || overlayBar.parentElement;
    const cv = card ? card.querySelector('canvas') : null;
    if (!card || !cv) return;

    injectStyles();

    // 1. Envolver el canvas en un escenario con overflow:hidden para Zoom/Paneo limpio
    let stage = cv.parentElement;
    if (!stage || !stage.classList.contains('sti-zoom-stage')) {
      stage = document.createElement('div');
      stage.className = 'sti-zoom-stage';
      cv.parentNode.insertBefore(stage, cv);
      stage.appendChild(cv);
    }

    // 2. Caja de leyenda contextual justo debajo de #stiOverlayBar (o #stiProfileBar)
    const anchorBar = document.getElementById('stiProfileBar') || overlayBar;
    let ctxLegend = document.getElementById('stiCtxLegend');
    if (!ctxLegend) {
      ctxLegend = document.createElement('div');
      ctxLegend.id = 'stiCtxLegend';
      ctxLegend.className = 'sti-ctx-legend';
      anchorBar.parentNode.insertBefore(ctxLegend, anchorBar.nextSibling);
    }

    // 3. Controles de Zoom + Paneo + Pantalla Completa en la barra de perfiles
    const ctrlWrap = document.createElement('div');
    ctrlWrap.style.cssText = 'display:inline-flex; align-items:center; gap:4px; margin-left:4px;';
    ctrlWrap.innerHTML = `
      <span style="color:#475569;">|</span>
      <button class="btn sm" id="btnMapZoomOut" title="Alejar mapa (−)">−</button>
      <span id="lblMapZoom" style="min-width:34px; text-align:center; font-family:monospace; color:#7dd3fc;">100%</span>
      <button class="btn sm" id="btnMapZoomIn" title="Acercar mapa (+)">+</button>
      <button class="btn sm" id="btnMapPan" title="Activar arrastre (también puedes arrastrar con clic derecho o central)">Mover</button>
      <button class="btn sm" id="btnMapZoomReset" title="Restablecer zoom a 100%">1:1</button>
      <button class="btn sm" id="btnMapFullscreen" style="border-color:rgba(56,189,248,0.65); color:#bae6fd;" title="Expandir mapa a escala completa de la pantalla (Esc para salir)">Pantalla 100%</button>
    `;
    const btnCsv = document.getElementById('btnProfCsv');
    if (btnCsv && btnCsv.parentNode === anchorBar) {
      anchorBar.insertBefore(ctrlWrap, btnCsv);
    } else {
      anchorBar.appendChild(ctrlWrap);
    }

    const lblZoom = document.getElementById('lblMapZoom');
    const btnPan  = document.getElementById('btnMapPan');
    const btnFS   = document.getElementById('btnMapFullscreen');

    function clampPan() {
      const sw = stage.clientWidth || cv.offsetWidth || 780;
      const sh = stage.clientHeight || cv.offsetHeight || 520;
      const cw = (cv.offsetWidth || sw) * scale;
      const ch = (cv.offsetHeight || sh) * scale;
      const minX = Math.min(0, sw - cw);
      const minY = Math.min(0, sh - ch);
      panX = Math.max(minX, Math.min(0, panX));
      panY = Math.max(minY, Math.min(0, panY));
    }

    function applyTransform() {
      if (scale <= 1.001) {
        scale = 1;
        panX = 0;
        panY = 0;
        cv.style.transform = '';
      } else {
        clampPan();
        cv.style.transform = `translate(${panX.toFixed(1)}px, ${panY.toFixed(1)}px) scale(${scale.toFixed(3)})`;
      }
      if (lblZoom) lblZoom.textContent = `${Math.round(scale * 100)}%`;
      stage.classList.toggle('pan-ready', panMode && scale > 1);
    }

    function zoomAt(newScale, clientX, clientY) {
      const clamped = Math.max(1, Math.min(6, newScale));
      if (clamped === scale) return;
      const sRect = stage.getBoundingClientRect();
      const cx = (clientX !== undefined) ? (clientX - sRect.left) : (sRect.width * 0.5);
      const cy = (clientY !== undefined) ? (clientY - sRect.top) : (sRect.height * 0.5);
      const ratio = clamped / scale;
      panX = cx - (cx - panX) * ratio;
      panY = cy - (cy - panY) * ratio;
      scale = clamped;
      applyTransform();
    }

    // Rueda del mouse para hacer zoom centrado en el puntero
    stage.addEventListener('wheel', e => {
      // Evita secuestrar el scroll normal de la página si scale===1 y no se pulsa Ctrl ni está en pantalla completa
      if (!isFullScreen && scale === 1 && !e.ctrlKey && !panMode) return;
      e.preventDefault();
      const factor = e.deltaY < 0 ? 1.18 : 1 / 1.18;
      zoomAt(scale * factor, e.clientX, e.clientY);
    }, { passive: false });

    // Paneo con botón Mover (clic izquierdo) o clic derecho/central en cualquier momento si scale > 1
    stage.addEventListener('mousedown', e => {
      if (scale <= 1) return;
      const isRightOrMid = (e.button === 1 || e.button === 2);
      const isPanLeft = (e.button === 0 && panMode && !(window.STIProfiles && window.STIProfiles.isDrawing()));
      if (!isRightOrMid && !isPanLeft) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      dragging = true;
      dragStartX = e.clientX;
      dragStartY = e.clientY;
      startPanX = panX;
      startPanY = panY;
      stage.classList.add('pan-dragging');
    }, true);

    window.addEventListener('mousemove', e => {
      if (!dragging) return;
      panX = startPanX + (e.clientX - dragStartX);
      panY = startPanY + (e.clientY - dragStartY);
      applyTransform();
    });

    window.addEventListener('mouseup', () => {
      if (!dragging) return;
      dragging = false;
      stage.classList.remove('pan-dragging');
    });

    stage.addEventListener('contextmenu', e => {
      if (scale > 1) e.preventDefault();
    });

    // Botones de control de zoom y pantalla completa
    document.getElementById('btnMapZoomIn')?.addEventListener('click', () => zoomAt(scale * 1.35));
    document.getElementById('btnMapZoomOut')?.addEventListener('click', () => zoomAt(scale / 1.35));
    document.getElementById('btnMapZoomReset')?.addEventListener('click', () => {
      scale = 1; panX = 0; panY = 0; panMode = false;
      if (btnPan) { btnPan.style.background = ''; btnPan.style.color = ''; }
      applyTransform();
    });
    btnPan?.addEventListener('click', () => {
      panMode = !panMode;
      if (panMode && scale === 1) zoomAt(1.6);
      btnPan.style.background = panMode ? '#0284c7' : '';
      btnPan.style.color = panMode ? '#fff' : '';
      applyTransform();
    });

    function setFullscreenState(on) {
      isFullScreen = !!on;
      card.classList.toggle('sti-card-fullscreen', isFullScreen);
      if (btnFS) {
        btnFS.textContent = isFullScreen ? 'Salir 100%' : 'Pantalla 100%';
        btnFS.style.background = isFullScreen ? '#0284c7' : '';
        btnFS.style.color = isFullScreen ? '#fff' : '#bae6fd';
      }
      scale = 1; panX = 0; panY = 0;
      applyTransform();
      setTimeout(() => {
        window.dispatchEvent(new Event('resize'));
        if (window.App && typeof window.App.render === 'function') window.App.render();
      }, 60);
    }

    btnFS?.addEventListener('click', () => {
      if (!isFullScreen) {
        setFullscreenState(true);
        if (card.requestFullscreen) card.requestFullscreen().catch(() => {});
      } else {
        if (document.fullscreenElement && document.exitFullscreen) {
          document.exitFullscreen().catch(() => {});
        }
        setFullscreenState(false);
      }
    });

    document.addEventListener('fullscreenchange', () => {
      if (!document.fullscreenElement && isFullScreen) setFullscreenState(false);
    });

    window.addEventListener('keydown', e => {
      if (e.key === 'Escape' && isFullScreen && !(window.STIProfiles && window.STIProfiles.isDrawing())) {
        setFullscreenState(false);
      }
    });

    // 4. Sincronización automática de la leyenda contextual al cambiar vista o cargar cuenca
    const syncActiveView = () => {
      const activeBtn = overlayBar.querySelector('.active, .btn.primary, [aria-pressed="true"]');
      if (activeBtn) activeViewKey = detectViewKeyFromBtn(activeBtn);
      renderContextLegend(ctxLegend);
    };

    overlayBar.addEventListener('click', e => {
      const btn = e.target.closest('button');
      if (!btn) return;
      activeViewKey = detectViewKeyFromBtn(btn);
      setTimeout(() => renderContextLegend(ctxLegend), 20);
    });

    const hintEl = document.getElementById('canvasHint');
    if (hintEl && typeof MutationObserver !== 'undefined') {
      new MutationObserver(() => renderContextLegend(ctxLegend))
        .observe(hintEl, { childList: true, characterData: true, subtree: true });
    }

    syncActiveView();
    window.STIUX = {
      refreshLegend: () => renderContextLegend(ctxLegend),
      resetZoom: () => { scale = 1; panX = 0; panY = 0; applyTransform(); },
      setFullscreen: setFullscreenState
    };
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => setTimeout(init, 120));
  } else {
    setTimeout(init, 120);
  }
})();