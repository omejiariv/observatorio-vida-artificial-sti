/* ============================================================================
   OBSERVATORIO DE VIDA ARTIFICIAL Y SEGURIDAD TERRITORIAL v6.1
   Módulo: sti_infra_saneamiento.js — Infraestructura Real (RS, PTAP, PTAR)
   Consume el RPC public.obs_cuenca_infraestructura(p_nivel, p_codigo) en
   Supabase PostGIS y despliega resumen operativo + detalle por planta.
   ============================================================================ */
(() => {
  let activeItems = [];
  let lastBasinKey = '';

  async function fetchBasinInfra(nivel, codigo) {
    const sb = window.STISupabase;
    if (!sb) return [];
    const baseUrl = (typeof sb.getUrl === 'function' && sb.getUrl())
      || localStorage.getItem('sti_sb_url')
      || 'https://ldunpssoxvifemoyeuac.supabase.co';
    const apiKey = (typeof sb.getKey === 'function' && sb.getKey())
      || localStorage.getItem('sti_sb_key')
      || (Array.from(document.querySelectorAll('input')).find(el => /llave|anon|publishable/i.test(el.placeholder || '')) || {}).value
      || '';
    if (!apiKey) return [];

    const res = await fetch(`${baseUrl.replace(/\/+$/, '')}/rest/v1/rpc/obs_cuenca_infraestructura`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'apikey': apiKey,
        'Authorization': `Bearer ${apiKey}`
      },
      body: JSON.stringify({ p_nivel: String(nivel || 'nss1').toLowerCase(), p_codigo: String(codigo || '') })
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    return Array.isArray(data) ? data : [];
  }

  function injectUI() {
    if (document.getElementById('stiInfraSanBox')) return;
    const anchor = document.getElementById('stiAreasProtBox') || document.getElementById('stiHidroPecBox');
    if (!anchor || !anchor.parentNode) return;

    const box = document.createElement('div');
    box.id = 'stiInfraSanBox';
    box.style.cssText = 'margin-top:7px; padding:6px 7px; border:1px solid rgba(56,189,248,0.38); border-radius:6px; background:rgba(12,74,110,0.22); font-size:0.70rem;';
    box.innerHTML = `
      <div style="display:flex; justify-content:space-between; align-items:center; color:#7dd3fc; font-weight:700;">
        <span>🏭 Infraestructura Real (RS · PTAP · PTAR)</span>
        <span id="stiInfraSanCount" style="font-size:0.65rem; color:#bae6fd;">0 reg.</span>
      </div>
      <div id="stiInfraSanBody" style="color:#cbd5e1; font-size:0.66rem; margin-top:4px;">
        Carga una cuenca real para consultar plantas y rellenos registrados.
      </div>
    `;
    anchor.parentNode.insertBefore(box, anchor.nextSibling);
  }

  function fmtNum(v, dec = 1) {
    return Number.isFinite(Number(v)) ? Number(v).toLocaleString('es-CO', { maximumFractionDigits: dec }) : '—';
  }

  function renderItems(items) {
    injectUI();
    const cnt = document.getElementById('stiInfraSanCount');
    const body = document.getElementById('stiInfraSanBody');
    if (!body) return;
    if (cnt) cnt.textContent = `${items.length} reg.`;

    if (!items.length) {
      body.innerHTML = '<span style="color:#94a3b8;">Sin plantas RS/PTAP/PTAR inventariadas aún en esta cuenca.</span>';
      return;
    }

    const ptaps = items.filter(i => i.tipo === 'PTAP');
    const ptars = items.filter(i => i.tipo === 'PTAR');
    const rss = items.filter(i => i.tipo === 'RS');

    const sumCap = (arr, unit) => arr
      .filter(i => !unit || String(i.capacidad_unidad || '').toLowerCase() === unit)
      .reduce((a, b) => a + (Number(b.capacidad_valor) || 0), 0);

    const ptapQ = sumCap(ptaps, 'm3/s');
    const ptarQ = sumCap(ptars, 'm3/s');
    const rsTon = sumCap(rss, 'ton/dia');

    const summary = `
      <div style="display:grid; grid-template-columns:repeat(3,1fr); gap:4px; margin-bottom:5px;">
        <div style="background:rgba(15,23,42,0.7); padding:3px 5px; border-radius:4px; border-left:2px solid #38bdf8;">
          <div style="font-size:0.60rem; color:#94a3b8;">PTAP (${ptaps.length})</div>
          <strong style="color:#e0f2fe;">${ptapQ > 0 ? `${fmtNum(ptapQ, 2)} m³/s` : `${ptaps.length} u.`}</strong>
        </div>
        <div style="background:rgba(15,23,42,0.7); padding:3px 5px; border-radius:4px; border-left:2px solid #a855f7;">
          <div style="font-size:0.60rem; color:#94a3b8;">PTAR (${ptars.length})</div>
          <strong style="color:#f3e8ff;">${ptarQ > 0 ? `${fmtNum(ptarQ, 2)} m³/s` : `${ptars.length} u.`}</strong>
        </div>
        <div style="background:rgba(15,23,42,0.7); padding:3px 5px; border-radius:4px; border-left:2px solid #f59e0b;">
          <div style="font-size:0.60rem; color:#94a3b8;">RS (${rss.length})</div>
          <strong style="color:#fef3c7;">${rsTon > 0 ? `${fmtNum(rsTon, 0)} t/d` : `${rss.length} u.`}</strong>
        </div>
      </div>
    `;

    const badgeCol = t => t === 'PTAP' ? '#38bdf8' : (t === 'PTAR' ? '#c084fc' : '#fbbf24');
    const rows = items.map(it => {
      const cap = it.capacidad_valor != null ? `${fmtNum(it.capacidad_valor, 2)} ${it.capacidad_unidad || ''}` : 's/d';
      const extra = it.vida_util_anio ? ` · Vida útil ${it.vida_util_anio}` : (it.eficiencia_pct != null ? ` · Efic. ${it.eficiencia_pct}%` : '');
      return `
        <div style="padding:3px 4px; border-bottom:1px solid rgba(148,163,184,0.16); line-height:1.3;">
          <span style="color:${badgeCol(it.tipo)}; font-weight:700;">[${it.tipo}]</span>
          <strong style="color:#f1f5f9;">${it.nombre}</strong>
          <span style="color:#94a3b8;">(${it.municipio})</span><br>
          <span style="color:#cbd5e1; font-size:0.63rem;">${cap}${extra} · ${it.operador || 'Operador s/d'} · ${it.estado_operativo || ''}</span>
        </div>`;
    }).join('');

    body.innerHTML = `${summary}<details style="margin-top:2px;"><summary style="cursor:pointer; color:#7dd3fc; font-size:0.65rem;">Ver inventario detallado (${items.length})</summary><div style="max-height:160px; overflow-y:auto; margin-top:3px;">${rows}</div></details>`;
  }

  async function refreshForActiveBasin() {
    const ab = window.STISupabase && window.STISupabase.getActiveBasin && window.STISupabase.getActiveBasin();
    if (!ab || !ab.codigo) return;
    const key = `${ab.nivel || 'nss1'}_${ab.codigo}`;
    if (key === lastBasinKey && activeItems.length) return;
    lastBasinKey = key;
    injectUI();
    const body = document.getElementById('stiInfraSanBody');
    if (body) body.textContent = 'Consultando infraestructura en Supabase...';
    try {
      activeItems = await fetchBasinInfra(ab.nivel || 'nss1', ab.codigo);
      renderItems(activeItems);
      window.dispatchEvent(new CustomEvent('sti:infra-loaded', { detail: { basin: ab, items: activeItems } }));
    } catch (err) {
      console.warn('[v6.1 Infraestructura]', err);
      if (body) body.textContent = `Sin respuesta del RPC (${err.message}).`;
    }
  }

  function init() {
    injectUI();
    window.addEventListener('sti:demo-calibrated', () => setTimeout(refreshForActiveBasin, 250));
    setTimeout(refreshForActiveBasin, 900);
    window.STIInfraSaneamiento = {
      getItems: () => activeItems,
      refresh: refreshForActiveBasin
    };
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => setTimeout(init, 400));
  } else {
    setTimeout(init, 400);
  }
})();