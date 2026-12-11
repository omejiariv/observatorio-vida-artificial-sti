/* ============================================================================
   OBSERVATORIO DE INTELIGENCIA HIDROTERRITORIAL v6.8
   Módulo: sti_enso_iwmi.js
   Integración interactiva de IWMI ENSO Outlook (Dashboard IRI Plumes + Map)
   y acoplamiento rápido con la pestaña Clima del simulador.
   ============================================================================ */
(() => {
  const URL_DASH = 'https://enso.iwmi.org/dashboard';
  const URL_MAP  = 'https://enso.iwmi.org/map';

  let modalEl = null;
  let activeTab = 'dash';
  let loadedTabs = { dash: false, map: false };

  function applyEnsoPreset(mode) {
    const sel = document.getElementById('stiEnso') ||
                document.getElementById('ensoMode') ||
                document.querySelector('select[id*="enso" i], select[id*="clim" i]');
    let applied = false;
    if (sel) {
      const opts = Array.from(sel.options || []);
      const target = opts.find(o => {
        const t = (o.value + ' ' + o.textContent).toLowerCase();
        if (mode === 'nino_fuerte') return t.includes('niño') || t.includes('nino') || t.includes('seco') || t.includes('extremo');
        if (mode === 'nina') return t.includes('niña') || t.includes('nina') || t.includes('humed');
        return t.includes('neutr');
      });
      if (target) {
        sel.value = target.value;
        sel.dispatchEvent(new Event('change', { bubbles: true }));
        applied = true;
      }
    }
    const status = document.getElementById('stiEnsoApplyMsg');
    if (status) {
      const lbl = mode === 'nino_fuerte' ? 'El Niño Fuerte (+2.2 °C)' : (mode === 'nina' ? 'La Niña' : 'Neutro');
      status.textContent = applied
        ? ('Escenario ' + lbl + ' aplicado a la cabina climática.')
        : ('Abre la pestaña Clima en la cabina territorial para ajustar manualmente a ' + lbl + '.');
      status.style.color = applied ? '#34d399' : '#fbbf24';
      setTimeout(() => { if (status) status.textContent = ''; }, 4500);
    }
  }

  function buildModal() {
    if (modalEl) return modalEl;
    modalEl = document.createElement('div');
    modalEl.id = 'stiEnsoIwmiModal';
    modalEl.style.cssText = 'position:fixed;inset:0;z-index:99999;display:none;background:rgba(2,6,23,0.90);align-items:center;justify-content:center;padding:10px;';
    modalEl.addEventListener('click', e => { if (e.target === modalEl) closeModal(); });

    modalEl.innerHTML =
      '<div style="width:min(1360px,97vw);height:93vh;display:flex;flex-direction:column;background:#0b1426;border:1px solid #f97316;border-radius:10px;overflow:hidden;box-shadow:0 20px 54px rgba(0,0,0,0.85);color:#e2e8f0;">' +
        '<div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;padding:10px 14px;background:#0f172a;border-bottom:1px solid rgba(249,115,22,0.35);">' +
          '<div>' +
            '<strong style="font-size:14px;color:#fdba74;">🌡️ Monitor ENSO en Vivo — IWMI / IRI Outlook (v7.1)</strong>' +
            '<div style="font-size:10.5px;color:#94a3b8;">Plumas multimodelo IRI · Últimas 22 temporadas · Gauge Niño 3.4 · Mapa pronóstico Colombia / Antioquia (GFS / GEFS / WeatherNext2)</div>' +
          '</div>' +
          '<div style="display:flex;gap:6px;align-items:center;flex-wrap:wrap;">' +
            '<button type="button" id="btnEnsoTabDash" class="btn sm" style="border-color:#f97316;color:#fdba74;background:rgba(249,115,22,0.18);">📊 Plumas IRI & Gauge</button>' +
            '<button type="button" id="btnEnsoTabMap" class="btn sm">🗺️ Mapa Pronóstico</button>' +
            '<a id="lnkEnsoExt" href="' + URL_DASH + '" target="_blank" rel="noopener noreferrer" class="btn sm" style="text-decoration:none;border-color:#38bdf8;color:#7dd3fc;">↗ Abrir pestaña</a>' +
            '<button type="button" id="btnEnsoReload" class="btn sm" title="Recargar vista IWMI">↻</button>' +
            '<button type="button" id="btnEnsoClose" class="btn sm danger">Cerrar ✕</button>' +
          '</div>' +
        '</div>' +
        '<div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;padding:6px 14px;background:rgba(15,23,42,0.82);border-bottom:1px solid rgba(56,189,248,0.2);font-size:11px;">' +
          '<div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">' +
            '<span style="color:#94a3b8;">⚡ Acoplar al simulador:</span>' +
            '<button type="button" id="btnApplyNino" class="btn sm" style="padding:2px 8px;font-size:10.5px;border-color:#ef4444;color:#fca5a5;">🔥 Simular El Niño</button>' +
            '<button type="button" id="btnApplyNeutro" class="btn sm" style="padding:2px 8px;font-size:10.5px;border-color:#94a3b8;color:#e2e8f0;">⚖️ Neutro</button>' +
            '<button type="button" id="btnApplyNina" class="btn sm" style="padding:2px 8px;font-size:10.5px;border-color:#38bdf8;color:#7dd3fc;">🌧️ La Niña</button>' +
            '<span id="stiEnsoApplyMsg" style="font-size:10.5px;font-weight:600;margin-left:4px;"></span>' +
          '</div>' +
          '<div style="font-size:10.5px;color:#94a3b8;">Fuente en vivo: <strong style="color:#cbd5e1;">IWMI ENSO Outlook / IRI Columbia</strong> · Desliza dentro del visor para ver Pluma, Last 22 Seasons y Gauge Niño 3.4</div>' +
        '</div>' +
        '<div style="position:relative;flex:1;background:#ffffff;min-height:420px;">' +
          '<iframe id="stiEnsoFrameDash" title="IWMI ENSO Dashboard" style="position:absolute;inset:0;width:100%;height:100%;border:0;display:block;background:#fff;" referrerpolicy="no-referrer-when-downgrade" allowfullscreen></iframe>' +
          '<iframe id="stiEnsoFrameMap"  title="IWMI ENSO Map"       style="position:absolute;inset:0;width:100%;height:100%;border:0;display:none;background:#fff;"  referrerpolicy="no-referrer-when-downgrade" allowfullscreen></iframe>' +
        '</div>' +
      '</div>';

    document.body.appendChild(modalEl);

    document.getElementById('btnEnsoClose')?.addEventListener('click', closeModal);
    document.getElementById('btnEnsoTabDash')?.addEventListener('click', () => switchTab('dash'));
    document.getElementById('btnEnsoTabMap')?.addEventListener('click', () => switchTab('map'));
    document.getElementById('btnEnsoReload')?.addEventListener('click', () => {
      const fr = document.getElementById(activeTab === 'dash' ? 'stiEnsoFrameDash' : 'stiEnsoFrameMap');
      if (fr) fr.src = (activeTab === 'dash' ? URL_DASH : URL_MAP);
    });
    document.getElementById('btnApplyNino')?.addEventListener('click', () => applyEnsoPreset('nino_fuerte'));
    document.getElementById('btnApplyNeutro')?.addEventListener('click', () => applyEnsoPreset('neutro'));
    document.getElementById('btnApplyNina')?.addEventListener('click', () => applyEnsoPreset('nina'));

    window.addEventListener('keydown', e => {
      if (e.key === 'Escape' && modalEl && modalEl.style.display === 'flex') closeModal();
    });
    return modalEl;
  }

  function switchTab(tab) {
    activeTab = tab === 'map' ? 'map' : 'dash';
    const fDash = document.getElementById('stiEnsoFrameDash');
    const fMap  = document.getElementById('stiEnsoFrameMap');
    const bDash = document.getElementById('btnEnsoTabDash');
    const bMap  = document.getElementById('btnEnsoTabMap');
    const lnk   = document.getElementById('lnkEnsoExt');

    if (activeTab === 'dash') {
      if (fDash && !loadedTabs.dash) { fDash.src = URL_DASH; loadedTabs.dash = true; }
      if (fDash) fDash.style.display = 'block';
      if (fMap)  fMap.style.display  = 'none';
      if (bDash) bDash.style.cssText = 'border-color:#f97316;color:#fdba74;background:rgba(249,115,22,0.18);';
      if (bMap)  bMap.style.cssText  = '';
      if (lnk)   lnk.href = URL_DASH;
    } else {
      if (fMap && !loadedTabs.map) { fMap.src = URL_MAP; loadedTabs.map = true; }
      if (fDash) fDash.style.display = 'none';
      if (fMap)  fMap.style.display  = 'block';
      if (bMap)  bMap.style.cssText  = 'border-color:#38bdf8;color:#7dd3fc;background:rgba(56,189,248,0.18);';
      if (bDash) bDash.style.cssText = '';
      if (lnk)   lnk.href = URL_MAP;
    }
  }

  function openModal(tab) {
    buildModal();
    modalEl.style.display = 'flex';
    switchTab(tab || activeTab);
  }

  function closeModal() {
    if (modalEl) modalEl.style.display = 'none';
  }

  function mountTopButton() {
    if (document.getElementById('btnEnsoIwmi')) return;
    const anchor = document.getElementById('btnManualUsuario') ||
                   document.getElementById('btnEmbalses') ||
                   document.querySelector('.top-actions button:last-child, header .btn:last-child');
    if (!anchor || !anchor.parentElement) return;
    const btn = document.createElement('button');
    btn.id = 'btnEnsoIwmi';
    btn.type = 'button';
    btn.className = anchor.className || 'btn sm';
    btn.innerHTML = '🌡️ ENSO · IWMI';
    btn.title = 'Abrir monitor en vivo IWMI ENSO Outlook (Plumas IRI, Last 22 Seasons, Gauge Niño 3.4 y Mapa Pronóstico)';
    btn.style.cssText = 'border-color:rgba(249,115,22,0.75);color:#fdba74;background:rgba(249,115,22,0.14);';
    btn.addEventListener('click', () => openModal('dash'));
    anchor.parentElement.appendChild(btn);
  }

  function init() {
    mountTopButton();
    setTimeout(mountTopButton, 1200);
    setTimeout(mountTopButton, 2800);
    window.STIEnsoIWMI = { openModal, closeModal, switchTab };
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => setTimeout(init, 500));
  } else {
    setTimeout(init, 500);
  }
})();