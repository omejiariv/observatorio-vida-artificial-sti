/* ============================================================================
   OBSERVATORIO DE VIDA ARTIFICIAL Y SEGURIDAD TERRITORIAL v5.0
   Módulo: sti_infratech.js
   - Arquetipos territoriales: Muy Rural · Mixto · Muy Urbano
   - Separación formal: Infraestructura (Hardware) vs. Tecnología (Software)
   - PTAP (sensible a turbiedad/bosque) + PTAR (remoción DBO + biosólidos)
   - Operación de Embalse por uso (Consumo, Riego, Energía, Multipropósito)
   - Movilidad urbana (m²/hab) + Calidad del aire (PM2.5) + DHS / Pisos
   - Capa vectorial de infraestructura gris/verde + Diagnóstico narrativo
   ============================================================================ */
(() => {
  // Módulos espaciales de movilidad (m²/hab) calibrados de movilidad urbana
  const MODE_SPACE_M2 = {
    walk:  2.3,
    bike:  5.0,
    metro: 1.0,
    rail:  3.0, // tren / tranvía
    bus:  10.0,
    auto: 60.0,
    air:   4.5  // huella aeroportuaria amortizada
  };

  const ARCHETYPES = {
    rural: {
      id: 'rural',
      label: 'Muy Rural',
      localFoodWeight: 1.0,
      landfillDensity: 0.80, // ton/m³
      dhv: 3.1, // DANE ECV rural
      ioFrac: 0.15, // huella construida nucleo rural
      aphFrac: 0.25, // DENSURBAM 2017: 25.1%
      defaults: {
        ptapCapPct: 65, ptapEffPct: 68,
        ptarCovPct: 15, ptarEffPct: 50, biosolidsMode: 'relleno',
        embalseUse: 'consumo',
        hasCiclorrutas: false, hasAutopistas: false, hasFerrocarril: false, hasMetro: false, hasAeropuerto: false,
        mobTechEffPct: 35
      }
    },
    mixto: {
      id: 'mixto',
      label: 'Mixto (Rururbano)',
      localFoodWeight: 0.55,
      landfillDensity: 0.95,
      dhv: 3.0, // transicion urbano-rural
      ioFrac: 0.22,
      aphFrac: 0.32, // DENSURBAM 2017 exp.: 31.9%
      defaults: {
        ptapCapPct: 90, ptapEffPct: 78,
        ptarCovPct: 55, ptarEffPct: 70, biosolidsMode: 'relleno',
        embalseUse: 'multiproposito',
        hasCiclorrutas: true, hasAutopistas: true, hasFerrocarril: false, hasMetro: false, hasAeropuerto: false,
        mobTechEffPct: 52
      }
    },
    urbano: {
      id: 'urbano',
      label: 'Muy Urbano (Metropolitano)',
      localFoodWeight: 0.12, // Importa mayoría de alimentos -> evalúa Huella Externa
      landfillDensity: 1.08, // Compactación urbana
      dhv: 2.9, // DANE ECV cabeceras
      ioFrac: 0.30, // DENSURBAM 2017: 29.9% Med / 29.0% AMVA
      aphFrac: 0.42, // DENSURBAM 2017: 42.7% Med
      defaults: {
        ptapCapPct: 105, ptapEffPct: 86,
        ptarCovPct: 84, ptarEffPct: 85, biosolidsMode: 'agricultura',
        embalseUse: 'multiproposito',
        hasCiclorrutas: true, hasAutopistas: true, hasFerrocarril: true, hasMetro: true, hasAeropuerto: true,
        mobTechEffPct: 62
      }
    }
  };

  function getDefaultState(archKey = 'rural') {
    const a = ARCHETYPES[archKey] || ARCHETYPES.rural;
    return { archetype: a.id, ...a.defaults };
  }

  // ================= 1. OPERACIÓN DEL EMBALSE POR USO =================
  function operateReservoir(cfg, embState, ctx) {
    // ctx: { monthInflowM3, monthDemandM3, deficitM3, surplusM3, forestShare, tempMid, month, coalNeedMonthTon, applyFlux }
    if (!embState.active) {
      return {
        potableReleaseM3: 0,
        irrigBoost: 1.0,
        hydroEnergyShare: 0.0,
        embalsePct: 0,
        sedimentPct: 0
      };
    }

    const use = cfg.embalseUse || 'consumo';
    let cap = Math.max(1, embState.capM3 * (1 - embState.sediment));

    if (ctx.applyFlux) {
      const evapRate = 0.014 + Math.max(0, ctx.tempMid - 18) * 0.0042;
      embState.volM3 = Math.max(0, embState.volM3 * (1 - evapRate));
      // Sedimentación acelerada si cae la cobertura boscosa aguas arriba
      if (ctx.forestShare < 0.85) {
        embState.sediment = Math.min(0.68, embState.sediment + (0.85 - ctx.forestShare) * 0.0014);
      }
      cap = Math.max(1, embState.capM3 * (1 - embState.sediment));
      if (ctx.surplusM3 > 0) {
        const fillFrac = use === 'consumo' ? 0.58 : (use === 'energia' ? 0.52 : 0.48);
        embState.volM3 = Math.min(cap, embState.volM3 + ctx.surplusM3 * fillFrac);
      }
    }

    const fillRatio = Math.max(0, Math.min(1, embState.volM3 / cap));
    let potableReleaseM3 = 0;
    let irrigBoost = 1.0;
    let hydroEnergyShare = 0.0;

    // Meses críticos de floración/estiaje agrícola (Ene, Feb, Jul, Ago)
    const dryCropMonth = [0, 1, 6, 7].includes(ctx.month);

    if (use === 'consumo') {
      if (ctx.deficitM3 > 0 && embState.volM3 > 0) {
        potableReleaseM3 = Math.min(ctx.deficitM3, embState.volM3 * 0.65);
        if (ctx.applyFlux) embState.volM3 = Math.max(0, embState.volM3 - potableReleaseM3);
      }
    } else if (use === 'riego') {
      // Prioriza riego en estiaje y solo cede excedente menor a consumo humano
      if (embState.volM3 > cap * 0.15) {
        const irrigVol = Math.min(embState.volM3 * 0.22, cap * (dryCropMonth ? 0.14 : 0.06));
        irrigBoost = 1.0 + Math.min(0.45, (irrigVol / Math.max(1, cap * 0.12)) * 0.38);
        if (ctx.applyFlux) embState.volM3 = Math.max(0, embState.volM3 - irrigVol);
      }
      if (ctx.deficitM3 > 0 && embState.volM3 > cap * 0.45) {
        potableReleaseM3 = Math.min(ctx.deficitM3 * 0.35, embState.volM3 * 0.25);
        if (ctx.applyFlux) embState.volM3 = Math.max(0, embState.volM3 - potableReleaseM3);
      }
    } else if (use === 'energia') {
      // Generación hidroeléctrica: requiere cota/volumen alto; sustituye carbón y frena tala de leña
      if (fillRatio > 0.22) {
        const turbVol = Math.min(embState.volM3 * 0.18, ctx.monthInflowM3 * 0.65 + cap * 0.08);
        const headFactor = 0.45 + fillRatio * 0.55;
        hydroEnergyShare = Math.min(0.75, headFactor * (0.35 + (turbVol / Math.max(1, cap * 0.15)) * 0.35));
        if (ctx.applyFlux) embState.volM3 = Math.max(0, embState.volM3 - turbVol * 0.45);
      }
      if (ctx.deficitM3 > 0 && embState.volM3 > cap * 0.35) {
        potableReleaseM3 = Math.min(ctx.deficitM3 * 0.45, embState.volM3 * 0.25);
        if (ctx.applyFlux) embState.volM3 = Math.max(0, embState.volM3 - potableReleaseM3);
      }
    } else {
      // Multipropósito: reparto equilibrado; muestra conflicto real en sequía
      if (ctx.deficitM3 > 0 && embState.volM3 > 0) {
        potableReleaseM3 = Math.min(ctx.deficitM3, embState.volM3 * 0.42);
        if (ctx.applyFlux) embState.volM3 = Math.max(0, embState.volM3 - potableReleaseM3);
      }
      if (embState.volM3 > cap * 0.20) {
        const irrigVol = cap * (dryCropMonth ? 0.06 : 0.025);
        irrigBoost = 1.0 + Math.min(0.24, fillRatio * 0.22);
        hydroEnergyShare = Math.min(0.38, fillRatio * 0.36);
        if (ctx.applyFlux) embState.volM3 = Math.max(0, embState.volM3 - irrigVol * 0.5);
      }
    }

    return {
      potableReleaseM3,
      irrigBoost,
      hydroEnergyShare,
      embalsePct: Math.max(0, Math.min(100, (embState.volM3 / cap) * 100)),
      sedimentPct: embState.sediment * 100
    };
  }

  // ================= 2. PTAP + PTAR (ACOPLADAS AL BOSQUE Y BIOSÓLIDOS) =================
  function evaluateWaterTech(cfg, ctx) {
    // ctx: { rawWaterAvailM3Day, waterDemandM3Day, forestPct, totalPop, landfillFreePct, qOutM3Day, tempAdd, forestHa, areaRatio }
    // A. PTAP: Infraestructura (capacidad nominal) vs Tecnología (eficiencia y manejo de turbiedad)
    // Si el bosque cae, la turbiedad sube y castiga la capacidad efectiva de potabilización
    const turbidityStress = Math.max(0, (65 - ctx.forestPct) / 65); // 0 si bosque >=65%, hasta 1 si bosque=0%
    const turbidityPenalty = turbidityStress * (0.42 - (cfg.ptapEffPct / 100) * 0.20); // mejor tecnología resiste mejor

    const ptapCapM3Day = ctx.waterDemandM3Day * (cfg.ptapCapPct / 100) * (1 - turbidityPenalty);
    // Pérdidas en red: eficiencia 50% -> 34% pérdidas; eficiencia 95% -> 8% pérdidas
    const networkLossFrac = Math.max(0.06, 0.56 - (cfg.ptapEffPct / 100) * 0.50);
    const potableDeliveredM3Day = Math.min(ctx.rawWaterAvailM3Day, ptapCapM3Day) * (1 - networkLossFrac);
    const potableCoveragePct = Math.min(100, (potableDeliveredM3Day / Math.max(1, ctx.waterDemandM3Day)) * 100);

    const ptapInfraScore = Math.min(100, Math.max(0, (ptapCapM3Day / Math.max(1, ctx.waterDemandM3Day)) * 100));
    const ptapTechScore  = Math.min(100, Math.max(0, cfg.ptapEffPct * (1 - turbidityStress * 0.25)));

    // B. PTAR: Cobertura (Infraestructura) x Eficiencia remoción DBO (Tecnología) + Biosólidos
    const rawDboKgDay = ctx.totalPop * 0.054;
    const ptarRemovalFrac = (cfg.ptarCovPct / 100) * (cfg.ptarEffPct / 100);
    const dboRemovedByPtar = rawDboKgDay * ptarRemovalFrac;
    const dboAfterPtar = rawDboKgDay - dboRemovedByPtar;

    // Biosólidos generados (ton/mes): ~0.42 kg masa seca / kg DBO removida -> con 25% sólidos
    const biosolidsTonMonth = (dboRemovedByPtar * 0.42 * 30) / 1000;
    const biosolidsToLandfillTon = cfg.biosolidsMode === 'relleno' ? biosolidsTonMonth * 2.2 : 0;
    const biosolidsAgriBoost = (cfg.biosolidsMode === 'agricultura' && biosolidsTonMonth > 0.2)
      ? Math.min(0.18, (ptarRemovalFrac * 0.22)) : 0;

    // Combinación con biofiltro ripario + lixiviados del relleno
    const _isSmallSub = (cfg.archetype === 'urbano' && Number(ctx.areaKm2 || 0) > 0 && Number(ctx.areaKm2) < 120 && !ctx.isMainAburra);
    const leachateRate = _isSmallSub ? 0.0012 : (cfg.archetype === 'urbano' ? 0.0035 : 0.015);
    const leachate = ctx.landfillFreePct < 5 ? ctx.totalPop * leachateRate : 0;
    const ripCap = cfg.archetype === 'urbano' ? 0.22 : (cfg.archetype === 'mixto' ? 0.45 : 0.68);
    const ripAtten = Math.min(ripCap, (ctx.forestHa / Math.max(50, 320 * ctx.areaRatio)) * 0.54);
    const isSmallUrbanSub = (cfg.archetype === 'urbano' && Number(ctx.areaKm2 || 0) > 0 && Number(ctx.areaKm2) < 120 && !ctx.isMainAburra);
    const interceptorExport = isSmallUrbanSub ? Math.min(0.80, (cfg.ptarCovPct / 100) * 0.82) : 0.0;
    const localDboAfterPtar = dboAfterPtar * (1 - interceptorExport);
    const netDboKgDay = (localDboAfterPtar + leachate) * (1 - ripAtten);
    const dboMgL = (netDboKgDay * 1000) / Math.max(1, ctx.qOutM3Day);
    const odSat = Math.max(6.8, 8.25 - Math.max(0, ctx.tempAdd) * 0.16);
    const odDeficit = (odSat - 0.8) * (1 - Math.exp(-Math.max(0, dboMgL) / 32.0));
    const odMgL = Math.max(0.8, Math.min(8.6, odSat - odDeficit));
    const riverOdScore = Math.max(0, Math.min(100, ((odMgL - 1.5) / 6.5) * 100));

    const ptarInfraScore = cfg.ptarCovPct;
    const ptarTechScore  = Math.min(100, cfg.ptarEffPct * (cfg.biosolidsMode === 'agricultura' ? 1.08 : 0.95));

    return {
      turbidityStress,
      networkLossFrac,
      potableDeliveredM3Day,
      potableCoveragePct,
      ptapInfraScore,
      ptapTechScore,
      ptarRemovalFrac,
      ptarInfraScore,
      ptarTechScore,
      biosolidsTonMonth,
      biosolidsToLandfillTon,
      biosolidsAgriBoost,
      netDboKgDay,
      dboMgL,
      odMgL,
      riverOdScore
    };
  }

  // ================= 3. MOVILIDAD (INFRAESTRUCTURA + TECNOLOGÍA) + CALIDAD DEL AIRE =================
  function evaluateMobilityAndUrban(cfg, ctx) {
    // ctx: { totalPop, areaKm2, forestHa, urbanCells, parkCells, totalCells, waterCons, compostPct, bridgeTravelMin }
    const arch = ARCHETYPES[cfg.archetype] || ARCHETYPES.rural;

    // Reparto modal dinámico según arquetipo + infraestructura desplegada
    let wWalk  = cfg.archetype === 'rural' ? 48 : (cfg.archetype === 'mixto' ? 24 : 16);
    let wBike  = (cfg.hasCiclorrutas ? 18 : 5) + (cfg.archetype === 'rural' ? 4 : 0);
    let wMetro = cfg.hasMetro ? (cfg.archetype === 'urbano' ? 32 : 20) : 0;
    let wRail  = cfg.hasFerrocarril ? (cfg.archetype === 'rural' ? 10 : 16) : 0;
    let wBus   = cfg.archetype === 'rural' ? 12 : (cfg.archetype === 'mixto' ? 24 : 20);
    let wAuto  = (cfg.hasAutopistas ? 34 : 14) + (cfg.archetype === 'urbano' ? 12 : (cfg.archetype === 'mixto' ? 8 : -6));
    if (cfg.hasMetro) wAuto *= 0.68;
    if (cfg.hasCiclorrutas) wAuto *= 0.85;
    wAuto = Math.max(4, wAuto);

    const sumW = wWalk + wBike + wMetro + wRail + wBus + wAuto;
    const share = {
      walk:  wWalk / sumW,
      bike:  wBike / sumW,
      metro: wMetro / sumW,
      rail:  wRail / sumW,
      bus:   wBus / sumW,
      auto:  wAuto / sumW
    };

    // Huella espacial de movilidad (m²/hab) según arquetipo urbano
    const mobSpaceM2Hab =
      share.walk  * MODE_SPACE_M2.walk +
      share.bike  * MODE_SPACE_M2.bike +
      share.metro * MODE_SPACE_M2.metro +
      share.rail  * MODE_SPACE_M2.rail +
      share.bus   * MODE_SPACE_M2.bus +
      share.auto  * MODE_SPACE_M2.auto +
      (cfg.hasAeropuerto ? MODE_SPACE_M2.air * (cfg.archetype === 'urbano' ? 0.5 : 0.25) : 0);

    // Sellamiento adicional del suelo sobre recarga (autopistas y aeropuerto impermeabilizan)
    const sealingPenalty = (cfg.hasAutopistas ? 0.14 : 0) + (cfg.hasAeropuerto ? 0.10 : 0) + (cfg.hasFerrocarril ? 0.03 : 0);

    // Score de Infraestructura de Movilidad (cobertura adecuada al tamaño/densidad)
    const densityHabHa = ctx.totalPop / Math.max(1, ctx.areaKm2 * 100);
    const spaceBudgetM2 = cfg.archetype === 'urbano' ? 14 : (cfg.archetype === 'mixto' ? 22 : 34);
    const spaceEfficiency = Math.min(100, (spaceBudgetM2 / Math.max(4, mobSpaceM2Hab)) * 100);
    const infraCount = (cfg.hasCiclorrutas ? 1 : 0) + (cfg.hasAutopistas ? 1 : 0) +
                       (cfg.hasFerrocarril ? 1 : 0) + (cfg.hasMetro ? 1 : 0) + (cfg.hasAeropuerto ? 1 : 0);
    const targetInfra = cfg.archetype === 'urbano' ? 4 : (cfg.archetype === 'mixto' ? 2 : 1);
    const coverageFit = Math.min(100, 45 + (infraCount / targetInfra) * 55);
    const mobInfraScore = Math.max(15, Math.min(100, spaceEfficiency * 0.58 + coverageFit * 0.42));

    // Score de Tecnología de Movilidad (electrificación, eficiencia modal y ocupación)
    const cleanShare = share.walk + share.bike + share.metro + share.rail * 0.85;
    const mobTechScore = Math.max(15, Math.min(100, cfg.mobTechEffPct * 0.68 + cleanShare * 100 * 0.32));

    // Calidad del aire (PM2.5 µg/m³): presión motorizada + densidad + aeropuerto vs tecnología + árboles/bosque
    const motorIntensity = (share.auto * 1.4 + share.bus * 0.65 + (cfg.hasAeropuerto ? 0.22 : 0)) * (1 - (cfg.mobTechEffPct / 100) * 0.68);
    const densFactor = Math.log10(Math.max(5, densityHabHa * 2.5));
    const treeCapture = Math.min(0.42, (ctx.forestHa / Math.max(50, ctx.areaKm2 * 100 * 0.15)) * 0.28);
    const pm25UgM3 = Math.max(6, Math.min(68, (8 + motorIntensity * 28 * densFactor) * (1 - treeCapture)));
    // OMS guía anual: <=10 excelente, 25 límite moderado, >=50 crítico
    const airQualityScore = Math.max(0, Math.min(100, ((55 - pm25UgM3) / 45) * 100));

    // Espacio público efectivo (10 m²/hab estándar) y Árboles urbanos (0.33 arb/hab)
    const parkM2 = Math.max(1, (ctx.parkCells + ctx.forestHa * 0.12) * 10000);
    const pubSpaceM2Hab = Math.min(30, parkM2 / Math.max(1, ctx.totalPop));
    const pubSpaceScore = Math.min(100, (pubSpaceM2Hab / 10) * 100);

    // Índice de esfuerzo CAPEX / OPEX (Gris vs Verde)
    const grayEffort = (cfg.ptapCapPct * 0.22) + (cfg.ptarCovPct * 0.24) +
                       (cfg.hasMetro ? 24 : 0) + (cfg.hasAeropuerto ? 18 : 0) +
                       (cfg.hasAutopistas ? 14 : 0) + (cfg.hasFerrocarril ? 14 : 0) + (cfg.hasCiclorrutas ? 4 : 0);

    return {
      arch,
      share,
      mobSpaceM2Hab,
      sealingPenalty,
      mobInfraScore,
      mobTechScore,
      pm25UgM3,
      airQualityScore,
      pubSpaceM2Hab,
      pubSpaceScore,
      densityHabHa,
      grayEffort: Math.min(100, Math.round(grayEffort * 0.72))
    };
  }

  // ================= 4. DHS Y PISOS SOSTENIBLES (MÓDULO URBANO) =================
  function getDynamicDhv(archKey, simYear, dhvOverride) {
    const arch = ARCHETYPES[archKey] || ARCHETYPES.rural;
    const base = (Number(dhvOverride) > 0.8) ? Number(dhvOverride) : arch.dhv;
    const floor = Math.min(1.6, Number((base * 0.90).toFixed(2)));
    return floor + (base - floor) * Math.exp(-0.022 * Math.max(0, Number(simYear) || 0));
  }

  function computeDensUrbamMetrics(archKey, totalPop, areaKm2, limitingVal, opts) {
    const o = opts || {}, arch = ARCHETYPES[archKey] || ARCHETYPES.rural;
    const areaHa = Math.max(0.5, areaKm2 * 100), curDens = totalPop / areaHa;
    const sustFactor = Math.max(0.25, Math.min(1.6, limitingVal / 80));
    const pSost = totalPop * sustFactor, dhsHabHa = pSost / areaHa;
    const dhvBase = (Number(o.dhvOverride) > 0.8) ? Number(o.dhvOverride) : arch.dhv;
    const dhvNow = getDynamicDhv(archKey, o.simYear, o.dhvOverride);
    const dhvSource = o.dhvSource || ('Base DANE ECV (' + arch.id + ')');
    const viviendas = totalPop / Math.max(1, dhvNow);
    const ioFrac = arch.ioFrac || 0.25, aphFrac = arch.aphFrac || 0.32;
    const uFrac = (o.urbanFrac != null && Number.isFinite(Number(o.urbanFrac))) ? Math.max(0, Math.min(1, Number(o.urbanFrac))) : (arch.id === 'urbano' ? 0.95 : (arch.id === 'mixto' ? 0.50 : 0.15));
    const rawU = Math.max(0, Number(o.urbanHa) || 0);
    const aUrbHa = rawU > 0.05 ? Math.min(areaHa, Math.max(rawU, areaHa * 0.02)) : areaHa * Math.max(0.08, uFrac);
    const dv = 100 / 1.5;
    let ioHa, aphHa, pRaw, pSostRaw, densNetaAph;
    if (uFrac >= 0.05) {
      ioHa = Math.max(0.25, aUrbHa * ioFrac); aphHa = Math.max(0.5, aUrbHa * aphFrac);
      pRaw = (viviendas * uFrac) / (dv * ioHa);
      pSostRaw = ((pSost * uFrac) / Math.max(1, dhvNow)) / (dv * aphHa);
      densNetaAph = (totalPop * uFrac) / aphHa;
    } else {
      aphHa = Math.max(0.5, areaHa * aphFrac); ioHa = Math.max(0.25, areaHa * 0.02);
      pRaw = viviendas / (dv * aphHa);
      pSostRaw = (pSost / Math.max(1, dhvNow)) / (dv * aphHa);
      densNetaAph = totalPop / aphHa;
    }
    const pisos = Math.round(Math.max(1, Math.min(35, pRaw)) * 10) / 10;
    const pisosSost = Math.round(Math.max(1, Math.min(35, pSostRaw)) * 10) / 10;
    return { curDens, dhsHabHa, densNetaAph, pSost, pisos, pisosSost, dhvBase, dhvNow, dhvSource, viviendas, ioFrac, aphFrac, ioHa, aphHa, aUrbHa, urbanFrac: uFrac, simYear: Math.max(0, Number(o.simYear) || 0) };
  }

  // ================= 5. CAPA VECTORIAL DE INFRAESTRUCTURA SOBRE EL MAPA =================
  function renderVectorOverlay(ctx, cfg, geom) {
    // geom: { ox, oy, mapW, mapH, cols, rows, riverRows, bocatoma, school, embalse }
    const { ox, oy, mapW, mapH, cols, rows, riverRows, bocatoma, school } = geom;
    const cx = c => ox + ((c + 0.5) / cols) * mapW;
    const cy = r => oy + ((r + 0.5) / rows) * mapH;
    const sx = cx(school.c), sy = cy(school.r);

    ctx.save();

    // 1. Autopista (corredor este-oeste conectado a la centralidad)
    if (cfg.hasAutopistas) {
      ctx.strokeStyle = '#334155'; ctx.lineWidth = 5;
      ctx.beginPath(); ctx.moveTo(ox + 10, sy + 18); ctx.quadraticCurveTo(sx, sy + 8, ox + mapW - 10, sy + 16); ctx.stroke();
      ctx.strokeStyle = '#fbbf24'; ctx.lineWidth = 1.2; ctx.setLineDash([6, 5]);
      ctx.beginPath(); ctx.moveTo(ox + 10, sy + 18); ctx.quadraticCurveTo(sx, sy + 8, ox + mapW - 10, sy + 16); ctx.stroke();
      ctx.setLineDash([]);
    }

    // 2. Ferrocarril (corredor paralelo al valle)
    if (cfg.hasFerrocarril) {
      ctx.strokeStyle = '#cbd5e1'; ctx.lineWidth = 2.6;
      ctx.beginPath();
      for (let c = 4; c < cols - 4; c += 4) {
        const px = cx(c), py = cy(Math.max(3, riverRows[c] - 5));
        if (c === 4) ctx.moveTo(px, py); else ctx.lineTo(px, py);
      }
      ctx.stroke();
      ctx.strokeStyle = '#0f172a'; ctx.lineWidth = 1.8; ctx.setLineDash([3, 4]); ctx.stroke();
      ctx.setLineDash([]);
    }

    // 3. Sistema Metro (eje metropolitano cian/esmeralda con estaciones)
    if (cfg.hasMetro) {
      const pts = [
        [ox + mapW * 0.24, oy + mapH * 0.24],
        [sx - 42, sy - 6],
        [sx, sy],
        [sx + 58, sy + 24],
        [ox + mapW * 0.88, oy + mapH * 0.72]
      ];
      ctx.strokeStyle = '#10b981'; ctx.lineWidth = 3.2;
      ctx.beginPath();
      pts.forEach(([x, y], i) => { if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y); });
      ctx.stroke();
      pts.forEach(([x, y]) => {
        ctx.fillStyle = '#ffffff'; ctx.beginPath(); ctx.arc(x, y, 3.2, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = '#059669'; ctx.lineWidth = 1.4; ctx.stroke();
      });
    }

    // 4. Red de Ciclorrutas (anillo verde lima alrededor de centralidad y ribera)
    if (cfg.hasCiclorrutas) {
      ctx.strokeStyle = '#a3e635'; ctx.lineWidth = 1.8; ctx.setLineDash([2, 3]);
      ctx.beginPath(); ctx.ellipse(sx, sy, 68, 38, 0.2, 0, Math.PI * 2); ctx.stroke();
      ctx.setLineDash([]);
    }

    // 5. Aeropuerto (pista en zona plana oriental)
    if (cfg.hasAeropuerto) {
      const ax = ox + mapW * 0.80, ay = oy + mapH * 0.24;
      ctx.fillStyle = '#1e293b'; ctx.strokeStyle = '#94a3b8'; ctx.lineWidth = 1.3;
      ctx.fillRect(ax - 22, ay - 7, 44, 14); ctx.strokeRect(ax - 22, ay - 7, 44, 14);
      ctx.strokeStyle = '#f8fafc'; ctx.setLineDash([4, 3]);
      ctx.beginPath(); ctx.moveTo(ax - 17, ay); ctx.lineTo(ax + 17, ay); ctx.stroke();
      ctx.setLineDash([]);
      ctx.font = 'bold 8.5px system-ui'; ctx.fillStyle = '#e2e8f0';
      ctx.fillText('Aeropuerto', ax - 22, ay - 10);
    }

    // 6. Nodos de PTAP (entre bocatoma y centralidad) y PTAR (aguas abajo antes de salida)
    const drawPlant = (x, y, fill, border, tag) => {
      ctx.fillStyle = fill; ctx.strokeStyle = border; ctx.lineWidth = 1.6;
      ctx.fillRect(x - 6, y - 6, 12, 12); ctx.strokeRect(x - 6, y - 6, 12, 12);
      ctx.font = 'bold 8.5px monospace'; ctx.fillStyle = '#f8fafc';
      ctx.fillText(tag, Math.min(ox + mapW - 44, x + 9), y + 3);
    };

    if (bocatoma.active && cfg.ptapCapPct > 0) {
      const px = cx(Math.min(cols - 6, bocatoma.c + 7));
      const py = cy(Math.max(4, bocatoma.r - 4));
      drawPlant(px, py, '#0284c7', '#bae6fd', `PTAP ${cfg.ptapEffPct}%`);
    }
    if (cfg.ptarCovPct > 5) {
      const ptarC = Math.min(cols - 8, Math.max(school.c + 12, Math.floor(cols * 0.78)));
      const ptarR = Math.min(rows - 4, riverRows[ptarC] + 3);
      drawPlant(cx(ptarC), cy(ptarR), '#7c3aed', '#e9d5ff', `PTAR ${cfg.ptarCovPct}%`);
    }

    ctx.restore();
  }

  // ================= 6. RELATO DIAGNÓSTICO AUTOMÁTICO =================
  function buildNarrative(yr, cfg, wt, mob, embRes, lim) {
    const msgs = [];
    if (wt.turbidityStress > 0.35) {
      msgs.push(`La pérdida de bosque eleva la turbiedad y reduce la capacidad útil de la PTAP (${wt.ptapInfraScore.toFixed(0)}%).`);
    }
    if (cfg.ptarCovPct >= 60 && wt.odMgL >= 4.5) {
      const bioTxt = cfg.biosolidsMode === 'agricultura' ? ' y valoriza biosólidos en suelos' : '';
      msgs.push(`PTAR (${cfg.ptarCovPct}%) mantiene el río oxigenado (OD ${wt.odMgL.toFixed(1)} mg/L)${bioTxt}.`);
    } else if (cfg.ptarCovPct >= 60 && wt.odMgL < 4.5) {
      msgs.push(`PTAR (${cfg.ptarCovPct}%) mitiga cargas, pero el río sigue hipóxico (OD ${wt.odMgL.toFixed(1)} mg/L): requiere mayor remoción o dilución.`);
    } else if (cfg.ptarCovPct < 35 && wt.odMgL < 5.0) {
      msgs.push(`Baja cobertura PTAR (${cfg.ptarCovPct}%) presiona el OD del río (${wt.odMgL.toFixed(1)} mg/L).`);
    }
    if (embRes.hydroEnergyShare > 0.15) {
      msgs.push(`Embalse (${cfg.embalseUse}) aporta ${(embRes.hydroEnergyShare * 100).toFixed(0)}% energía limpia y frena tala por leña.`);
    }
    if (mob.sealingPenalty >= 0.14) {
      msgs.push(`Autopistas/aeropuerto sellan ${(mob.sealingPenalty * 100).toFixed(0)}% de recarga; huella vial ${mob.mobSpaceM2Hab.toFixed(1)} m²/hab.`);
    }
    if (!msgs.length) {
      msgs.push(`Arquetipo ${mob.arch.label}: factor limitante actual ${lim.label} (${lim.val.toFixed(0)}%, Cap. ${lim.family}).`);
    }
    return `<strong>Año ${yr}:</strong> ` + msgs.slice(0, 2).join(' ');
  }

  window.STIInfraTech = {
    ARCHETYPES,
    MODE_SPACE_M2,
    getDefaultState,
    operateReservoir,
    evaluateWaterTech,
    evaluateMobilityAndUrban,
    getDynamicDhv,
    computeDensUrbamMetrics,
    renderVectorOverlay,
    buildNarrative
  };
})();