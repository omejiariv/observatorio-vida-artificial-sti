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
  let hudHidden = false;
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
        padding: 6px 10px !important;
        border-radius: 0 !important;
        background: #050a14 !important;
        display: flex !important;
        flex-direction: column !important;
        overflow: hidden !important;
        box-sizing: border-box !important;
      }
      .sti-card-fullscreen:fullscreen { width: 100% !important; height: 100% !important; }
      .sti-card-expanded {
        display: flex !important;
        flex-direction: column !important;
        overflow: hidden !important;
        box-sizing: border-box !important;
      }
      .sti-card-expanded.panel-zoomed {
        width: min(90vw, 1440px) !important;
        height: 90vh !important;
        max-height: 90vh !important;
        padding: 8px 12px !important;
      }
      .sti-card-expanded.panel-fullscreen {
        width: 99vw !important;
        height: 97vh !important;
        max-height: 97vh !important;
        padding: 6px 10px !important;
      }
      .sti-card-expanded .sti-fs-frame {
        flex: 1 1 0% !important;
        min-height: 0 !important;
        display: flex !important;
        flex-direction: column !important;
        overflow-y: auto !important;
        overflow-x: hidden !important;
      }
      .sti-card-expanded .sti-zoom-stage {
        flex: 1 1 0% !important;
        min-height: 240px !important;
        width: 100% !important;
        display: flex !important;
        align-items: center !important;
        justify-content: center !important;
        background: #050a14 !important;
      }
      .sti-card-expanded .sti-zoom-stage canvas#simCanvas {
        max-width: none !important;
        max-height: none !important;
        margin: 0 !important;
        flex: 0 0 auto !important;
        object-fit: fill !important;
        aspect-ratio: 3 / 2 !important;
      }
      .sti-card-expanded #stiOverlayBar { margin-top: 3px !important; gap: 3px !important; }
      .sti-card-expanded #stiProfileBar { margin-top: 3px !important; padding: 3px 6px !important; }
      .sti-card-expanded #stiBasemapBar { margin-top: 3px !important; padding: 3px 6px !important; }
      .sti-card-expanded .sti-ctx-legend { margin-top: 3px !important; padding: 3px 6px !important; }
      .sti-card-expanded.sti-hud-hidden { padding: 0 !important; gap: 0 !important; }
      .sti-card-expanded.sti-hud-hidden .sti-fs-frame { border: none !important; border-radius: 0 !important; overflow: hidden !important; }
      .sti-card-expanded.sti-hud-hidden > :not(.sti-fs-frame):not(.sti-zoom-stage) { display: none !important; }
      .sti-card-expanded.sti-hud-hidden .sti-fs-frame > :not(.sti-zoom-stage) { display: none !important; }
      #stiFsFloatingHud {
        position: absolute; top: 8px; right: 10px; z-index: 40;
        display: none; align-items: center; gap: 4px;
        padding: 4px 7px; border-radius: 999px;
        background: rgba(6, 13, 27, 0.86); border: 1px solid rgba(56, 189, 248, 0.55);
        box-shadow: 0 8px 22px rgba(0,0,0,0.55); backdrop-filter: blur(6px);
      }
      #stiFsFloatingHud .btn { padding: 2px 7px; font-size: 0.7rem; }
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
    const fsFrame = stage.parentElement;
    if (fsFrame && fsFrame !== card) fsFrame.classList.add('sti-fs-frame');
    let floatHud = document.getElementById('stiFsFloatingHud');
    if (!floatHud) {
      floatHud = document.createElement('div');
      floatHud.id = 'stiFsFloatingHud';
      floatHud.innerHTML = `
        <button class="btn sm" id="btnHudZoomOut" title="Alejar (−)">−</button>
        <span id="lblHudZoom" style="min-width:34px;text-align:center;font-family:monospace;font-size:0.7rem;color:#7dd3fc;">100%</span>
        <button class="btn sm" id="btnHudZoomIn" title="Acercar (+)">+</button>
        <button class="btn sm" id="btnHudZoomReset" title="Restablecer 1:1 (0)">1:1</button>
        <button class="btn sm" id="btnHudShow" style="border-color:#34d399;color:#a7f3d0;" title="Mostrar barras y leyenda (H)">Mostrar paneles (H)</button>
        <button class="btn sm" id="btnHudExitFs" style="background:#0284c7;color:#fff;" title="Salir de pantalla completa (Esc)">Salir 100%</button>
      `;
      stage.appendChild(floatHud);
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
      <button class="btn sm" id="btnMapToggleHud" style="display:none; border-color:rgba(52,211,153,0.65); color:#a7f3d0;" title="Ocultar barras y leyenda para maximizar mapa y perfil (atajo H)">Ocultar paneles (H)</button>
      <button class="btn sm" id="btnMapFullscreen" style="border-color:rgba(56,189,248,0.65); color:#bae6fd;" title="Expandir mapa a escala completa de la pantalla (Esc para salir)">Pantalla 100%</button>
    `;
    const btnCsv = document.getElementById('btnProfCsv');
    if (btnCsv && btnCsv.parentNode === anchorBar) {
      anchorBar.insertBefore(ctrlWrap, btnCsv);
    } else {
      anchorBar.appendChild(ctrlWrap);
    }

    const lblZoom    = document.getElementById('lblMapZoom');
    const lblHudZoom = document.getElementById('lblHudZoom');
    const btnPan     = document.getElementById('btnMapPan');
    const btnHud     = document.getElementById('btnMapToggleHud');
    const btnFS      = document.getElementById('btnMapFullscreen');
    const btnHudExit = document.getElementById('btnHudExitFs');
    let isFitting = false, wasExpanded = false;

    function isExpanded() {
      return isFullScreen || card.classList.contains('sti-card-fullscreen') || card.classList.contains('panel-fullscreen') || card.classList.contains('panel-zoomed');
    }

    function getBaseGeom() {
      const sw = stage.clientWidth || cv.offsetWidth || 792;
      const sh = stage.clientHeight || cv.offsetHeight || 528;
      const bw = cv.offsetWidth || sw;
      const bh = cv.offsetHeight || sh;
      return { sw, sh, bw, bh, ox0: cv.offsetLeft || 0, oy0: cv.offsetTop || 0 };
    }

    function clampPan() {
      const { sw, sh, bw, bh, ox0, oy0 } = getBaseGeom();
      const cw = bw * scale, ch = bh * scale;
      panX = (cw <= sw) ? ((sw - cw) * 0.5 - ox0) : Math.max(sw - cw - ox0, Math.min(-ox0, panX));
      panY = (ch <= sh) ? ((sh - ch) * 0.5 - oy0) : Math.max(sh - ch - oy0, Math.min(-oy0, panY));
    }

    function applyTransform() {
      if (scale <= 1.001) {
        scale = 1; panX = 0; panY = 0;
        cv.style.transform = '';
      } else {
        clampPan();
        cv.style.transform = `translate(${panX.toFixed(1)}px, ${panY.toFixed(1)}px) scale(${scale.toFixed(3)})`;
      }
      const zTxt = `${Math.round(scale * 100)}%`;
      if (lblZoom) lblZoom.textContent = zTxt;
      if (lblHudZoom) lblHudZoom.textContent = zTxt;
      stage.classList.toggle('pan-ready', panMode && scale > 1);
    }

    function fitCanvasToStage() {
      if (isFitting) return;
      isFitting = true;
      try {
        const exp = isExpanded();
        card.classList.toggle('sti-card-expanded', exp);
        if (!exp) {
          hudHidden = false;
          card.classList.remove('sti-hud-hidden');
          cv.style.removeProperty('width');
          cv.style.removeProperty('height');
          if (btnHud) btnHud.style.display = 'none';
          if (floatHud) floatHud.style.display = 'none';
          if (wasExpanded) { scale = 1; panX = 0; panY = 0; }
          wasExpanded = false;
          applyTransform();
          return;
        }
        if (!wasExpanded) { scale = 1; panX = 0; panY = 0; wasExpanded = true; }
        if (btnHud) btnHud.style.display = '';
        if (floatHud) floatHud.style.display = hudHidden ? 'inline-flex' : 'none';
        if (btnHudExit) btnHudExit.style.display = isFullScreen ? '' : 'none';
        cv.style.setProperty('width', '1px', 'important');
        cv.style.setProperty('height', '1px', 'important');
        const sw = Math.max(240, stage.clientWidth);
        const sh = Math.max(160, stage.clientHeight);
        const ratio = 792 / 528;
        let tw = sw, th = tw / ratio;
        if (th > sh) { th = sh; tw = th * ratio; }
        cv.style.setProperty('width', `${Math.floor(tw)}px`, 'important');
        cv.style.setProperty('height', `${Math.floor(th)}px`, 'important');
        applyTransform();
      } finally {
        isFitting = false;
      }
    }

    function setHudHidden(hide) {
      hudHidden = !!hide && isExpanded();
      card.classList.toggle('sti-hud-hidden', hudHidden);
      if (btnHud) btnHud.textContent = hudHidden ? 'Mostrar paneles (H)' : 'Ocultar paneles (H)';
      requestAnimationFrame(fitCanvasToStage);
    }

    function zoomAt(newScale, clientX, clientY) {
      const clamped = Math.max(1, Math.min(6, newScale));
      if (clamped === scale) return;
      const sRect = stage.getBoundingClientRect();
      const { ox0, oy0 } = getBaseGeom();
      const mx = (clientX !== undefined) ? (clientX - sRect.left) : (sRect.width * 0.5);
      const my = (clientY !== undefined) ? (clientY - sRect.top) : (sRect.height * 0.5);
      const ratio = clamped / scale;
      panX = (mx - ox0) - ((mx - ox0) - panX) * ratio;
      panY = (my - oy0) - ((my - oy0) - panY) * ratio;
      scale = clamped;
      applyTransform();
    }

    // Rueda del mouse para hacer zoom centrado en el puntero
    stage.addEventListener('wheel', e => {
      // Evita secuestrar el scroll normal de la página si scale===1 y no se pulsa Ctrl ni está en pantalla completa
      if (!isExpanded() && scale === 1 && !e.ctrlKey && !panMode) return;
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
      if (!isFullScreen) { hudHidden = false; card.classList.remove('sti-hud-hidden'); }
      scale = 1; panX = 0; panY = 0;
      fitCanvasToStage();
      requestAnimationFrame(fitCanvasToStage);
      setTimeout(() => {
        fitCanvasToStage();
        window.dispatchEvent(new Event('resize'));
        if (window.App && typeof window.App.render === 'function') window.App.render();
      }, 80);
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

    btnHud?.addEventListener('click', () => setHudHidden(!hudHidden));
    document.getElementById('btnHudShow')?.addEventListener('click', () => setHudHidden(false));
    document.getElementById('btnHudZoomIn')?.addEventListener('click', () => zoomAt(scale * 1.25));
    document.getElementById('btnHudZoomOut')?.addEventListener('click', () => zoomAt(scale / 1.25));
    document.getElementById('btnHudZoomReset')?.addEventListener('click', () => { scale = 1; panX = 0; panY = 0; applyTransform(); });
    btnHudExit?.addEventListener('click', () => {
      if (document.fullscreenElement && document.exitFullscreen) document.exitFullscreen().catch(() => {});
      setFullscreenState(false);
    });
    if (typeof ResizeObserver !== 'undefined') {
      const ro = new ResizeObserver(() => { if (isExpanded() && !isFitting) requestAnimationFrame(fitCanvasToStage); });
      ro.observe(stage);
    }
    if (typeof MutationObserver !== 'undefined') {
      const mo = new MutationObserver(() => { if (!isFitting) requestAnimationFrame(fitCanvasToStage); });
      mo.observe(card, { attributes: true, attributeFilter: ['class'] });
    }
    window.addEventListener('resize', () => { if (isExpanded()) requestAnimationFrame(fitCanvasToStage); });
    document.addEventListener('fullscreenchange', () => {
      if (!document.fullscreenElement && isFullScreen) setFullscreenState(false);
      else if (isExpanded()) setTimeout(fitCanvasToStage, 40);
    });

    window.addEventListener('keydown', e => {
      const tag = (e.target && e.target.tagName) ? e.target.tagName.toUpperCase() : '';
      const typing = (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || (e.target && e.target.isContentEditable));
      if (e.key === 'Escape' && isFullScreen && !(window.STIProfiles && window.STIProfiles.isDrawing())) {
        setFullscreenState(false);
      } else if (!typing && isExpanded() && !e.ctrlKey && !e.metaKey && !e.altKey) {
        const k = e.key.toLowerCase();
        if (k === 'h') { e.preventDefault(); setHudHidden(!hudHidden); }
        else if (k === '+' || k === '=') { e.preventDefault(); zoomAt(scale * 1.25); }
        else if (k === '-') { e.preventDefault(); zoomAt(scale / 1.25); }
        else if (k === '0') { e.preventDefault(); scale = 1; panX = 0; panY = 0; applyTransform(); }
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