/* ============================================================================
   OBSERVATORIO DE VIDA ARTIFICIAL Y SEGURIDAD TERRITORIAL v4.0
   Archivo 2 de 3: core_engines.js (Núcleo, Conway B/S, CuencaLab y Taller)
   ============================================================================ */
(() => {
  const COLS = 72;
  const ROWS = 48;
  const CELL = 11; // 792 x 528 px

  const canvas = document.getElementById('simCanvas');
  const ctx = canvas.getContext('2d');
  const chartCanvas = document.getElementById('chartCanvas');
  const chartCtx = chartCanvas.getContext('2d');

  // Estado maestro compartido
  const App = {
    COLS, ROWS, CELL,
    canvas, ctx, chartCanvas, chartCtx,
    activeMode: 'conway', // 'conway' | 'cuenca' | 'taller' | 'sti'
    simEngine: 'conway',  // 'conway' | 'cuenca' | 'sti'
    running: true,
    speed: 10,
    wrapEdges: true,
    generation: 0,
    lastTick: 0,
    history: [],
    MAX_HISTORY: 180,
    sti: null, // Módulo STI registrado por sti_engine.js

    registerSTI(moduleObj) {
      this.sti = moduleObj;
      if (this.sti && typeof this.sti.bindUI === 'function') {
        this.sti.bindUI();
      }
    },

    createMatrix(rows, cols, fill = 0) {
      return Array.from({ length: rows }, () => new Array(cols).fill(fill));
    },

    cloneMatrix(m) {
      return m.map(row => row.slice());
    },

    triggerDownload(content, filename, mime) {
      const blob = new Blob([content], { type: mime });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    },

    updatePlayButton() {
      const btn = document.getElementById('btnPlay');
      btn.textContent = this.running ? 'Pausar' : 'Iniciar';
      btn.classList.toggle('primary', !this.running);
      btn.classList.toggle('warn', this.running);
    },

    setSpeed(newSpeed) {
      this.speed = newSpeed;
      document.getElementById('speedSlider').value = newSpeed;
      document.getElementById('speedVal').textContent = `${newSpeed}/s`;
    }
  };

  window.ObsApp = App;

  // ================= ESTADO CONWAY =================
  let grid = App.createMatrix(ROWS, COLS, 0);
  let age = App.createMatrix(ROWS, COLS, 0);
  let trail = App.createMatrix(ROWS, COLS, 0);
  let birthSet = new Set([3]);
  let surviveSet = new Set([2, 3]);
  let lastBirths = 0;
  let lastDeaths = 0;
  let currentPattern = 'gosper';

  const mooreState = [
    [0, 1, 0],
    [0, 0, 1],
    [1, 0, 0]
  ];

  // ================= ESTADO CUENCALAB (MDE + D8 + CALIDAD) =================
  // 0: degradado, 1: pionero, 2: bosque/ripario, 3: agua, 4: urbano dinámico, 5: foco contaminante
  let ecoGrid = App.createMatrix(ROWS, COLS, 0);
  let elev = App.createMatrix(ROWS, COLS, 0);
  let slope = App.createMatrix(ROWS, COLS, 0);
  let flowDir = App.createMatrix(ROWS, COLS, null);
  let moisture = App.createMatrix(ROWS, COLS, 0);
  let pollutant = App.createMatrix(ROWS, COLS, 0);

  let cuencaView = 'eco';
  let currentBrush = 2;
  let currentScenario = 'fragmentada';
  let rainParam = 0.58;
  let urbanGrowthParam = 0.14;
  let dispParam = 0.42;
  let disturbParam = 0.18;
  let lastFiltrationPct = 0;

  // ================= ESTADO TALLER (5 RETOS) =================
  const completed = [false, false, false, false, false];
  let activeChallenge = 0;
  let stableStreak = 0;
  let stateHashes = [];
  let initialCenter = null;
  let cuencaGoalStreak = 0;
  let butterflyPhase = 'idle';
  let butterflySeed = null;
  let butterflyBaseAt25 = null;

  // ================= BIBLIOTECA CONWAY =================
  const PATTERNS = {
    gosper: {
      note: '<strong>Cañón de Gosper:</strong> Primera estructura finita capaz de producir crecimiento poblacional ilimitado, emitiendo un planeador cada 30 generaciones.',
      cells: [
        [4,0],[4,1],[5,0],[5,1],
        [2,12],[2,13],[3,11],[3,15],[4,10],[4,16],[5,10],[5,14],[5,16],[5,17],[6,10],[6,16],[7,11],[7,15],[8,12],[8,13],
        [0,24],[1,22],[1,24],[2,20],[2,21],[3,20],[3,21],[4,20],[4,21],[5,22],[5,24],[6,24],
        [2,34],[2,35],[3,34],[3,35]
      ],
      offset: [5, 4]
    },
    rpentomino: {
      note: '<strong>R-pentomino (Matusalén):</strong> 5 células desencadenan 1.103 generaciones de caos creativo antes de estabilizarse.',
      cells: [[0,1],[0,2],[1,0],[1,1],[2,1]],
      offset: [22, 34]
    },
    pulsar: {
      note: '<strong>Pulsar:</strong> Oscilador simétrico de período 3 que conserva su energía en equilibrio.',
      cells: (() => {
        const pts = [];
        const lines = [0, 5, 7, 12];
        const segs = [2, 3, 4, 8, 9, 10];
        for (const r of lines) for (const c of segs) pts.push([r, c]);
        for (const c of lines) for (const r of segs) pts.push([r, c]);
        return pts;
      })(),
      offset: [17, 29]
    },
    lwss: {
      note: '<strong>Nave espacial ligera (LWSS):</strong> Estructura autopropulsada de 9 células que viaja horizontalmente a velocidad c/2.',
      cells: [[0,0],[0,3],[1,4],[2,0],[2,4],[3,1],[3,2],[3,3],[3,4]],
      offset: [22, 10]
    },
    glider: {
      note: '<strong>Planeador (Glider):</strong> 5 células que se replican desplazadas en diagonal cada 4 generaciones.',
      cells: [[0,1],[1,2],[2,0],[2,1],[2,2]],
      offset: [10, 10]
    },
    diehard: {
      note: '<strong>Diehard:</strong> Patrón de 7 células que sobrevive 129 ciclos y se extingue exactamente en la generación 130.',
      cells: [[0,6],[1,0],[1,1],[2,1],[2,5],[2,6],[2,7]],
      offset: [22, 32]
    },
    random: {
      note: '<strong>Sopa primordial (25%):</strong> Condición inicial estocástica ideal para observar autoorganización espontánea.',
      cells: null
    }
  };

  const CHALLENGES = [
    {
      title: '1. Equilibrio dinámico',
      concept: 'Atractores fijos',
      desc: 'Construye una colonia de al menos 4 células vivas que permanezca completamente estable (0 nacimientos y 0 muertes) durante 10 generaciones.',
      hint: 'Un bloque de 2×2 (4 células) o una colmena tienen exactamente 2 o 3 vecinos por célula y nunca cambian.',
      engine: 'conway'
    },
    {
      title: '2. El pulso del tiempo',
      concept: 'Ciclos límite',
      desc: 'Crea un oscilador (período ≥ 2) que complete al menos 3 ciclos sin congelarse ni extinguirse.',
      hint: 'Dibuja 3 células en línea recta (Blinker) para crear un oscilador de período 2.',
      engine: 'conway'
    },
    {
      title: '3. Emergencia y locomoción',
      concept: 'Transporte local',
      desc: 'Diseña una nave pequeña (máximo 15 células) cuyo centro de masa viaje al menos 8 celdas.',
      hint: 'Planeador (5 células): fila 1 [· X ·], fila 2 [· · X], fila 3 [X X X].',
      engine: 'conway'
    },
    {
      title: '4. Efecto mariposa',
      concept: 'Sensibilidad inicial',
      desc: 'Corre 25 generaciones de la semilla base (Fase A). Luego altera 1 sola célula y corre otras 25 generaciones (Fase B) para medir la divergencia.',
      hint: 'Espera a que la Fase A se pause en la generación 25, haz 1 clic junto a la semilla central y presiona Iniciar.',
      engine: 'conway'
    },
    {
      title: '5. Biofiltro ripario en microcuenca',
      concept: 'Depuración natural',
      desc: 'En CuencaLab, intercepta las plumas contaminantes pintando franjas de Bosque / Ripario hasta sostener Calidad del Agua ≥ 78 y Regulación ≥ 65 durante 12 ciclos.',
      hint: 'Coloca una barrera continua de 2 a 3 celdas de Bosque entre los focos magenta/urbanos y el cauce azul.',
      engine: 'cuenca'
    }
  ];

  // ================= UTILIDADES CONWAY =================
  function countLive(m) {
    let n = 0;
    for (let r = 0; r < ROWS; r++)
      for (let c = 0; c < COLS; c++)
        if (m[r][c]) n++;
    return n;
  }

  function computeSpatialEntropy(m) {
    const counts = new Array(16).fill(0);
    let total = 0;
    for (let r = 0; r < ROWS - 1; r += 2) {
      for (let c = 0; c < COLS - 1; c += 2) {
        const idx = (m[r][c] ? 8 : 0) | (m[r][c+1] ? 4 : 0) | (m[r+1][c] ? 2 : 0) | (m[r+1][c+1] ? 1 : 0);
        counts[idx]++;
        total++;
      }
    }
    let H = 0;
    for (let i = 0; i < 16; i++) {
      if (counts[i] > 0) {
        const p = counts[i] / total;
        H -= p * Math.log2(p);
      }
    }
    return H / 4;
  }

  function gridHash(m) {
    let s = '';
    for (let r = 0; r < ROWS; r++)
      for (let c = 0; c < COLS; c++) s += m[r][c] ? '1' : '0';
    return s;
  }

  function centerOfMass(m) {
    let sr = 0, sc = 0, n = 0;
    for (let r = 0; r < ROWS; r++)
      for (let c = 0; c < COLS; c++)
        if (m[r][c]) { sr += r; sc += c; n++; }
    return n ? { r: sr / n, c: sc / n, n } : null;
  }

  // ================= HELPER VECINDAD DE MOORE =================
  function renderMooreHelper() {
    const container = document.getElementById('mooreGrid');
    const readout = document.getElementById('mooreReadout');
    container.innerHTML = '';

    let neighbors = 0;
    for (let r = 0; r < 3; r++) {
      for (let c = 0; c < 3; c++) {
        if (!(r === 1 && c === 1) && mooreState[r][c]) neighbors++;
        const cell = document.createElement('div');
        const isCenter = (r === 1 && c === 1);
        const isDiag = (r !== 1 && c !== 1);
        cell.className = 'moore-cell' +
          (isCenter ? ' center' : '') +
          (isDiag ? ' diag' : '') +
          (mooreState[r][c] ? ' alive' : '');
        cell.textContent = isCenter ? (mooreState[1][1] ? 'V' : 'M') : (mooreState[r][c] ? '1' : '0');
        cell.addEventListener('click', () => {
          mooreState[r][c] = mooreState[r][c] ? 0 : 1;
          renderMooreHelper();
        });
        container.appendChild(cell);
      }
    }

    const centerAlive = mooreState[1][1] === 1;
    let verdictText = '', verdictBg = '';
    if (centerAlive) {
      const ok = surviveSet.has(neighbors);
      verdictText = ok ? `SOBREVIVE (S incluye ${neighbors})` : (neighbors < 2 ? `MUERE por soledad (${neighbors})` : `MUERE por competencia (${neighbors})`);
      verdictBg = ok ? 'background:#065f46;color:#a7f3d0;' : 'background:#7f1d1d;color:#fecaca;';
    } else {
      const ok = birthSet.has(neighbors);
      verdictText = ok ? `NACE nueva célula (B incluye ${neighbors})` : `PERMANECE VACÍA (${neighbors} vecinas)`;
      verdictBg = ok ? 'background:#075985;color:#bae6fd;' : 'background:#1e293b;color:#94a3b8;';
    }

    readout.innerHTML = `
      <div>Central: <strong>${centerAlive ? 'Viva (V)' : 'Muerta (M)'}</strong></div>
      <div>Vecinas Moore: <strong style="color:#38bdf8;font-family:var(--mono);">${neighbors} / 8</strong></div>
      <span class="moore-verdict" style="${verdictBg}">${verdictText}</span>
    `;
  }

  // ================= MOTOR CONWAY =================
  function loadPattern(name) {
    currentPattern = name;
    grid = App.createMatrix(ROWS, COLS, 0);
    age = App.createMatrix(ROWS, COLS, 0);
    trail = App.createMatrix(ROWS, COLS, 0);
    App.generation = 0;
    lastBirths = 0;
    lastDeaths = 0;
    App.history = [];

    const p = PATTERNS[name];
    if (name === 'random') {
      for (let r = 0; r < ROWS; r++)
        for (let c = 0; c < COLS; c++)
          if (Math.random() < 0.25) { grid[r][c] = 1; age[r][c] = 1; }
    } else if (p && p.cells) {
      const [or, oc] = p.offset;
      for (const [dr, dc] of p.cells) {
        const r = (or + dr + ROWS) % ROWS;
        const c = (oc + dc + COLS) % COLS;
        grid[r][c] = 1;
        age[r][c] = 1;
      }
    }
    if (p) document.getElementById('conwayNote').innerHTML = p.note;
    recordConwayMetrics();
    App.render();
  }

  function stepConway() {
    const next = App.createMatrix(ROWS, COLS, 0);
    const nextAge = App.createMatrix(ROWS, COLS, 0);
    let births = 0, deaths = 0;

    for (let r = 0; r < ROWS; r++) {
      for (let c = 0; c < COLS; c++) {
        let neighbors = 0;
        for (let dr = -1; dr <= 1; dr++) {
          for (let dc = -1; dc <= 1; dc++) {
            if (dr === 0 && dc === 0) continue;
            let nr = r + dr, nc = c + dc;
            if (App.wrapEdges) {
              nr = (nr + ROWS) % ROWS;
              nc = (nc + COLS) % COLS;
            } else if (nr < 0 || nr >= ROWS || nc < 0 || nc >= COLS) {
              continue;
            }
            neighbors += grid[nr][nc];
          }
        }

        if (grid[r][c] === 1) {
          if (surviveSet.has(neighbors)) {
            next[r][c] = 1;
            nextAge[r][c] = Math.min(age[r][c] + 1, 200);
            trail[r][c] = 0;
          } else {
            trail[r][c] = 1.0;
            deaths++;
          }
        } else {
          if (birthSet.has(neighbors)) {
            next[r][c] = 1;
            nextAge[r][c] = 1;
            trail[r][c] = 0;
            births++;
          } else if (trail[r][c] > 0) {
            trail[r][c] = Math.max(0, trail[r][c] - 0.14);
          }
        }
      }
    }

    grid = next;
    age = nextAge;
    App.generation++;
    lastBirths = births;
    lastDeaths = deaths;
    recordConwayMetrics();
    if (App.activeMode === 'taller') evaluateChallenges();
  }

  function recordConwayMetrics() {
    const pop = countLive(grid);
    const density = (pop / (ROWS * COLS)) * 100;
    const entropy = computeSpatialEntropy(grid);
    App.history.push({ gen: App.generation, v1: pop, v2: density, v3: entropy, delta: lastBirths - lastDeaths });
    if (App.history.length > App.MAX_HISTORY) App.history.shift();
  }

  function renderConway() {
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.06)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let c = 0; c <= COLS; c++) { ctx.moveTo(c * CELL, 0); ctx.lineTo(c * CELL, ROWS * CELL); }
    for (let r = 0; r <= ROWS; r++) { ctx.moveTo(0, r * CELL); ctx.lineTo(COLS * CELL, r * CELL); }
    ctx.stroke();

    for (let r = 0; r < ROWS; r++) {
      for (let c = 0; c < COLS; c++) {
        const x = c * CELL + 1, y = r * CELL + 1, sz = CELL - 2;
        if (grid[r][c] === 1) {
          const a = age[r][c];
          if (a <= 2) ctx.fillStyle = '#34d399';
          else if (a <= 10) ctx.fillStyle = '#38bdf8';
          else if (a <= 30) ctx.fillStyle = '#818cf8';
          else ctx.fillStyle = '#fbbf24';
          ctx.fillRect(x, y, sz, sz);
        } else if (trail[r][c] > 0.04) {
          ctx.fillStyle = `rgba(56, 189, 248, ${(trail[r][c] * 0.28).toFixed(3)})`;
          ctx.fillRect(x, y, sz, sz);
        }
      }
    }
  }

  // ================= MOTOR CUENCALAB (MDE + D8 + CALIDAD) =================
  function riverCenterAt(c) {
    return ROWS * 0.5 + Math.sin(c * 0.13) * 6.5 + Math.cos(c * 0.05) * 2.5;
  }

  function buildDEM(scenario) {
    const steepFactor = scenario === 'cabecera' ? 1.45 : (scenario === 'urbana' ? 0.85 : 1.15);
    let minE = Infinity, maxE = -Infinity;

    for (let r = 0; r < ROWS; r++) {
      for (let c = 0; c < COLS; c++) {
        const rc = riverCenterAt(c);
        const distRiver = Math.abs(r - rc) / (ROWS * 0.5);
        const valley = Math.pow(distRiver, 1.35) * 0.72 * steepFactor;
        const longitudinal = (1 - c / COLS) * 0.28;
        const microRelief = Math.sin(r * 0.35 + c * 0.18) * 0.03 + Math.cos(r * 0.22 - c * 0.27) * 0.025;
        const tribDist = (c >= 10 && c <= 38) ? Math.abs(r - (5 + (c - 10) * 0.65)) : 99;
        const tribCarve = tribDist < 5 ? -0.14 * (1 - tribDist / 5) : 0;

        const z = valley + longitudinal + microRelief + tribCarve;
        elev[r][c] = z;
        if (z < minE) minE = z;
        if (z > maxE) maxE = z;
      }
    }

    const span = Math.max(0.001, maxE - minE);
    for (let r = 0; r < ROWS; r++)
      for (let c = 0; c < COLS; c++)
        elev[r][c] = (elev[r][c] - minE) / span;

    let maxS = 0.001;
    for (let r = 0; r < ROWS; r++) {
      for (let c = 0; c < COLS; c++) {
        let bestDrop = 0, bestDir = null;
        for (let dr = -1; dr <= 1; dr++) {
          for (let dc = -1; dc <= 1; dc++) {
            if (dr === 0 && dc === 0) continue;
            const nr = r + dr, nc = c + dc;
            if (nr < 0 || nr >= ROWS || nc < 0 || nc >= COLS) continue;
            const dist = (dr !== 0 && dc !== 0) ? 1.414 : 1.0;
            const drop = (elev[r][c] - elev[nr][nc]) / dist;
            if (drop > bestDrop) { bestDrop = drop; bestDir = { dr, dc }; }
          }
        }
        if (!bestDir && c < COLS - 1) bestDir = { dr: 0, dc: 1 };
        slope[r][c] = bestDrop;
        flowDir[r][c] = bestDir;
        if (bestDrop > maxS) maxS = bestDrop;
      }
    }

    for (let r = 0; r < ROWS; r++)
      for (let c = 0; c < COLS; c++)
        slope[r][c] = Math.min(1, slope[r][c] / maxS);
  }

  function computeMoistureField() {
    let m = App.createMatrix(ROWS, COLS, rainParam * 0.22);
    for (let r = 0; r < ROWS; r++)
      for (let c = 0; c < COLS; c++)
        if (ecoGrid[r][c] === 3) m[r][c] = 1.0;
        else if (ecoGrid[r][c] === 4) m[r][c] = 0.05;

    for (let iter = 0; iter < 5; iter++) {
      const nextM = App.cloneMatrix(m);
      for (let r = 0; r < ROWS; r++) {
        for (let c = 0; c < COLS; c++) {
          if (ecoGrid[r][c] === 3) { nextM[r][c] = 1.0; continue; }
          if (ecoGrid[r][c] === 4) { nextM[r][c] = 0.05; continue; }
          let sum = m[r][c] * 2, count = 2;
          for (const [dr, dc] of [[-1,0],[1,0],[0,-1],[0,1]]) {
            const nr = r + dr, nc = c + dc;
            if (nr >= 0 && nr < ROWS && nc >= 0 && nc < COLS) { sum += m[nr][nc]; count++; }
          }
          const slopeDrain = slope[r][c] * 0.14;
          const canopyBonus = ecoGrid[r][c] === 2 ? 0.08 : (ecoGrid[r][c] === 1 ? 0.02 : 0);
          nextM[r][c] = Math.max(0.05, Math.min(1, (sum / count) * (0.84 + rainParam * 0.14) + canopyBonus - slopeDrain));
        }
      }
      m = nextM;
    }
    moisture = m;
  }

  function loadCuencaScenario(name) {
    currentScenario = name;
    ecoGrid = App.createMatrix(ROWS, COLS, 0);
    pollutant = App.createMatrix(ROWS, COLS, 0);
    App.generation = 0;
    App.history = [];
    cuencaGoalStreak = 0;
    buildDEM(name);

    for (let c = 0; c < COLS; c++) {
      const rc = Math.round(riverCenterAt(c));
      for (let w = -1; w <= 1; w++) {
        const r = rc + w;
        if (r >= 1 && r < ROWS - 1 && (w === 0 || (c % 2 === 0 && w === 1))) ecoGrid[r][c] = 3;
      }
      if (c >= 10 && c <= 38) {
        const tribR = Math.round(5 + (c - 10) * 0.65);
        if (tribR >= 1 && tribR < ROWS - 1) ecoGrid[tribR][c] = 3;
      }
    }

    if (name === 'fragmentada') {
      for (let r = 0; r < ROWS; r++) {
        for (let c = 0; c < COLS; c++) {
          if (ecoGrid[r][c] === 3) continue;
          const d1 = Math.hypot(r - 9, c - 14), d2 = Math.hypot(r - 39, c - 54), d3 = Math.hypot(r - 10, c - 56);
          if (d1 < 6 || d2 < 6 || d3 < 5) ecoGrid[r][c] = Math.random() < 0.8 ? 2 : 1;
          else if (Math.random() < 0.15) ecoGrid[r][c] = 1;
          else ecoGrid[r][c] = 0;
        }
      }
      [[9, 28], [10, 29], [38, 22], [39, 23], [37, 41]].forEach(([r, c]) => { ecoGrid[r][c] = 5; });
      for (let r = 34; r <= 37; r++)
        for (let c = 47; c <= 51; c++)
          if (ecoGrid[r][c] !== 3) ecoGrid[r][c] = 4;
    } else if (name === 'urbana') {
      for (let r = 0; r < ROWS; r++) {
        for (let c = 0; c < COLS; c++) {
          if (ecoGrid[r][c] === 3) continue;
          if (r >= 29 && r <= 41 && c >= 22 && c <= 44 && slope[r][c] < 0.55) ecoGrid[r][c] = 4;
          else if (r < 14 && Math.random() < 0.52) ecoGrid[r][c] = 2;
          else if (Math.random() < 0.22) ecoGrid[r][c] = 1;
          else ecoGrid[r][c] = 0;
        }
      }
      [[31, 30], [32, 38], [12, 46]].forEach(([r, c]) => { if (ecoGrid[r][c] !== 3) ecoGrid[r][c] = 5; });
    } else if (name === 'cabecera') {
      for (let r = 0; r < ROWS; r++) {
        for (let c = 0; c < COLS; c++) {
          if (ecoGrid[r][c] === 3) continue;
          if (Math.random() < 0.34) ecoGrid[r][c] = 1;
          else if (Math.random() < 0.16) ecoGrid[r][c] = 2;
          else ecoGrid[r][c] = 0;
        }
      }
      [[8, 20], [40, 28], [11, 48]].forEach(([r, c]) => { ecoGrid[r][c] = 5; });
      for (let r = 20; r <= 22; r++)
        for (let c = 56; c <= 59; c++)
          if (ecoGrid[r][c] !== 3) ecoGrid[r][c] = 4;
    }

    computeMoistureField();
    for (let i = 0; i < 6; i++) stepPollutantTransport();
    recordCuencaMetrics();
    App.render();
  }

  function stepPollutantTransport() {
    const nextP = App.createMatrix(ROWS, COLS, 0);
    let totalGenerated = 0, totalFiltered = 0;

    for (let r = 0; r < ROWS; r++) {
      for (let c = 0; c < COLS; c++) {
        const s = ecoGrid[r][c];
        let load = pollutant[r][c];
        let emitted = 0;
        if (s === 5) emitted = 0.95;
        else if (s === 4) emitted = 0.22 * (0.5 + rainParam * 0.7);
        else if (s === 0 && slope[r][c] > 0.32) emitted = 0.08 * slope[r][c] * rainParam;

        load = Math.min(1.0, load + emitted);
        totalGenerated += emitted;
        if (load < 0.005) continue;

        let retainRate = 0.03;
        if (s === 2) retainRate = 0.62;
        else if (s === 1) retainRate = 0.26;
        else if (s === 3) retainRate = 0.06;
        else if (s === 4) retainRate = 0.01;

        const filtered = load * retainRate;
        if (s === 1 || s === 2) totalFiltered += filtered;
        const remaining = load - filtered;

        const dir = flowDir[r][c];
        if (dir) {
          const nr = r + dir.dr, nc = c + dir.dc;
          if (nr >= 0 && nr < ROWS && nc >= 0 && nc < COLS) {
            const moveFrac = s === 3 ? 0.85 : (0.55 + slope[r][c] * 0.35);
            nextP[nr][nc] = Math.min(1.0, nextP[nr][nc] + remaining * moveFrac);
            nextP[r][c] = Math.min(1.0, nextP[r][c] + remaining * (1 - moveFrac) * 0.75);
          }
        } else {
          nextP[r][c] = Math.min(1.0, nextP[r][c] + remaining * 0.2);
        }
      }
    }

    pollutant = nextP;
    lastFiltrationPct = totalGenerated > 0.01
      ? Math.min(100, (totalFiltered / (totalGenerated + totalFiltered * 0.35)) * 100)
      : 100;
  }

  function stepCuenca() {
    const next = App.cloneMatrix(ecoGrid);
    for (let r = 0; r < ROWS; r++) {
      for (let c = 0; c < COLS; c++) {
        const s = ecoGrid[r][c];
        if (s === 3 || s === 5) continue;

        let nForest = 0, nPioneer = 0, nWater = 0, nUrban = 0, nDegraded = 0;
        for (let dr = -1; dr <= 1; dr++) {
          for (let dc = -1; dc <= 1; dc++) {
            if (dr === 0 && dc === 0) continue;
            const nr = r + dr, nc = c + dc;
            if (nr < 0 || nr >= ROWS || nc < 0 || nc >= COLS) continue;
            const ns = ecoGrid[nr][nc];
            if (ns === 2) nForest++;
            else if (ns === 1) nPioneer++;
            else if (ns === 3) nWater++;
            else if (ns === 4) nUrban++;
            else if (ns === 0) nDegraded++;
          }
        }

        const hum = moisture[r][c];
        const slp = slope[r][c];

        if (s !== 4 && nUrban > 0 && urbanGrowthParam > 0) {
          const slopeSuitability = Math.max(0.05, 1 - slp * 1.45);
          const resist = s === 2 ? 0.32 : (s === 1 ? 0.65 : 1.0);
          if (Math.random() < urbanGrowthParam * 0.11 * (nUrban / 4) * slopeSuitability * resist) {
            next[r][c] = 4;
            continue;
          }
        }
        if (s === 4) continue;

        const urbanStress = nUrban * 0.055;
        const slopeStress = slp * 0.09;

        if (s === 0) {
          const seedPressure = (nForest * 0.09 + nPioneer * 0.06) * dispParam;
          if (Math.random() < Math.max(0, seedPressure * (0.28 + hum * 1.05) - urbanStress - slopeStress * 0.5)) next[r][c] = 1;
        } else if (s === 1) {
          const pMature = (0.025 + nForest * 0.065 + nWater * 0.05) * dispParam * (0.35 + hum) * (1 - slp * 0.35);
          const pRegress = disturbParam * 0.20 + urbanStress + slopeStress * 0.45 + (hum < 0.22 ? 0.04 : 0);
          const roll = Math.random();
          if (roll < pRegress) next[r][c] = 0;
          else if (roll < pRegress + pMature) next[r][c] = 2;
        } else if (s === 2) {
          const edgeExposure = (nDegraded + nUrban * 1.8) / 8;
          const pDegrade = disturbParam * 0.17 * (0.2 + edgeExposure) + urbanStress * 0.5;
          if (Math.random() < pDegrade * (nForest <= 2 ? 1.2 : 0.45)) next[r][c] = 1;
        }
      }
    }

    ecoGrid = next;
    App.generation++;
    computeMoistureField();
    stepPollutantTransport();
    recordCuencaMetrics();
    if (App.activeMode === 'taller') evaluateChallenges();
  }

  function computeCuencaKPIs() {
    let land = 0, forest = 0, pioneer = 0, urban = 0;
    let riparianCells = 0, riparianForest = 0, waterCells = 0, waterPollSum = 0;

    for (let r = 0; r < ROWS; r++) {
      for (let c = 0; c < COLS; c++) {
        const s = ecoGrid[r][c];
        if (s === 3) { waterCells++; waterPollSum += pollutant[r][c]; continue; }
        land++;
        if (s === 2) forest++;
        else if (s === 1) pioneer++;
        else if (s === 4) urban++;

        let nearWater = false;
        for (let dr = -2; dr <= 2 && !nearWater; dr++)
          for (let dc = -2; dc <= 2 && !nearWater; dc++) {
            const nr = r + dr, nc = c + dc;
            if (nr >= 0 && nr < ROWS && nc >= 0 && nc < COLS && ecoGrid[nr][nc] === 3) nearWater = true;
          }
        if (nearWater) {
          riparianCells++;
          if (s === 2) riparianForest++;
          else if (s === 1) riparianForest += 0.4;
        }
      }
    }

    const forestPct = land ? (forest / land) * 100 : 0;
    const pioneerPct = land ? (pioneer / land) * 100 : 0;
    const urbanPct = land ? (urban / land) * 100 : 0;
    const riparianScore = riparianCells ? (riparianForest / riparianCells) * 100 : 0;
    const avgWaterPoll = waterCells ? (waterPollSum / waterCells) : 0;
    const waterQuality = Math.max(0, Math.min(100, (1 - Math.min(1, avgWaterPoll * 3.2)) * 100));
    const hydroIndex = Math.max(0, Math.min(100, riparianScore * 0.46 + forestPct * 0.38 + pioneerPct * 0.14 - urbanPct * 0.48));
    return { forestPct, urbanPct, riparianScore, waterQuality, filtrationPct: lastFiltrationPct, hydroIndex };
  }

  function recordCuencaMetrics() {
    const k = computeCuencaKPIs();
    App.history.push({ gen: App.generation, v1: k.waterQuality, v2: k.hydroIndex, v3: k.forestPct, urban: k.urbanPct, filtration: k.filtrationPct });
    if (App.history.length > App.MAX_HISTORY) App.history.shift();
  }

  function renderCuenca() {
    for (let r = 0; r < ROWS; r++) {
      for (let c = 0; c < COLS; c++) {
        const s = ecoGrid[r][c], x = c * CELL, y = r * CELL;
        const z = elev[r][c], slp = slope[r][c], p = pollutant[r][c];

        if (cuencaView === 'dem') {
          if (s === 3) ctx.fillStyle = '#0284c7';
          else if (s === 5) ctx.fillStyle = '#e879f9';
          else {
            const R = Math.round(35 + z * 165 + slp * 25);
            const G = Math.round(95 + (1 - Math.abs(z - 0.45)) * 80 - slp * 30);
            const B = Math.round(55 + (1 - z) * 45);
            ctx.fillStyle = `rgb(${Math.min(240, R)}, ${Math.max(30, G)}, ${B})`;
          }
          ctx.fillRect(x, y, CELL - 0.4, CELL - 0.4);
          if (s !== 3 && Math.abs((z * 7) % 1) < 0.07) {
            ctx.fillStyle = 'rgba(15, 23, 42, 0.28)';
            ctx.fillRect(x, y, CELL - 0.4, CELL - 0.4);
          }
          if (p > 0.05) {
            ctx.fillStyle = `rgba(232, 121, 249, ${Math.min(0.75, p * 0.9).toFixed(3)})`;
            ctx.fillRect(x + 2, y + 2, CELL - 4, CELL - 4);
          }
        } else {
          const shade = Math.round((0.5 - z) * 24);
          if (s === 0) ctx.fillStyle = `rgb(${124 + shade}, ${66 + Math.round(shade * 0.5)}, 34)`;
          else if (s === 1) ctx.fillStyle = `rgb(${126 + shade}, ${188 + shade}, 28)`;
          else if (s === 2) ctx.fillStyle = `rgb(20, ${118 + Math.round(shade * 0.8)}, 58)`;
          else if (s === 3) {
            if (p > 0.12) {
              const t = Math.min(1, p * 1.4);
              ctx.fillStyle = `rgb(${Math.round(2 + t * 185)},${Math.round(132 - t * 65)},${Math.round(199 - t * 35)})`;
            } else {
              ctx.fillStyle = ((r + c + App.generation) % 4 === 0) ? '#38bdf8' : '#0284c7';
            }
          } else if (s === 4) ctx.fillStyle = '#94a3b8';
          else if (s === 5) ctx.fillStyle = '#e879f9';

          ctx.fillRect(x, y, CELL - 0.5, CELL - 0.5);

          if (s !== 3 && s !== 4 && s !== 5 && moisture[r][c] > 0.56) {
            ctx.fillStyle = `rgba(56, 189, 248, ${((moisture[r][c] - 0.56) * 0.28).toFixed(3)})`;
            ctx.fillRect(x, y, CELL - 0.5, CELL - 0.5);
          }
          if (s !== 3 && s !== 5 && p > 0.06) {
            ctx.fillStyle = `rgba(232, 121, 249, ${Math.min(0.72, p * 0.85).toFixed(3)})`;
            ctx.fillRect(x + 1.5, y + 1.5, CELL - 3, CELL - 3);
          }
        }
      }
    }
  }

  // ================= EVALUACIÓN TALLER =================
  function loadChallenge(idx) {
    activeChallenge = idx;
    const ch = CHALLENGES[idx];
    App.simEngine = ch.engine;
    stableStreak = 0; stateHashes = []; initialCenter = null; cuencaGoalStreak = 0; butterflyPhase = 'idle';

    if (idx <= 2) {
      setRulesFromString('B3/S23');
      grid = App.createMatrix(ROWS, COLS, 0); age = App.createMatrix(ROWS, COLS, 0); trail = App.createMatrix(ROWS, COLS, 0);
      App.generation = 0; App.history = []; App.running = false; App.updatePlayButton();
      setStatusBanner(`Reto ${idx + 1} listo: dibuja tu estructura en el lienzo y presiona <strong>Iniciar</strong>.`);
    } else if (idx === 3) {
      setRulesFromString('B3/S23');
      grid = App.createMatrix(ROWS, COLS, 0); age = App.createMatrix(ROWS, COLS, 0); trail = App.createMatrix(ROWS, COLS, 0);
      [[22,34],[22,35],[23,33],[23,34],[24,34],[20,39],[20,40],[21,39],[21,40]].forEach(([r, c]) => { grid[r][c] = 1; age[r][c] = 1; });
      butterflySeed = App.cloneMatrix(grid); butterflyPhase = 'A'; App.generation = 0; App.history = []; App.running = true; App.updatePlayButton();
      setStatusBanner('<strong>Fase A en curso:</strong> registrando la evolución original hasta la generación 25...');
    } else if (idx === 4) {
      rainParam = 0.60; urbanGrowthParam = 0.12; dispParam = 0.42; disturbParam = 0.16;
      currentBrush = 2; cuencaView = 'eco';
      loadCuencaScenario('fragmentada'); App.running = true; App.updatePlayButton();
      setStatusBanner('Pinta <strong>Bosque / Ripario</strong> para interceptar plumas: meta Calidad ≥ 78 y Regulación ≥ 65 (12 ciclos).');
    }
    App.updateModeUI();
    try { renderChallengeList(); } catch (err) { console.error('[Taller Conway]', err); }
    App.render();
  }

  function evaluateChallenges() {
    if (activeChallenge === 0 && App.simEngine === 'conway') {
      const pop = countLive(grid);
      if (pop >= 4 && lastBirths === 0 && lastDeaths === 0) {
        stableStreak++;
        setStatusBanner(`Estabilidad sostenida: <strong>${stableStreak} / 10</strong> gen (población: ${pop}).`);
        if (stableStreak >= 10) completeChallenge(0, '¡Reto 1 superado! Creaste un atractor fijo en equilibrio.');
      } else stableStreak = 0;
    } else if (activeChallenge === 1 && App.simEngine === 'conway') {
      const pop = countLive(grid);
      if (pop > 0 && (lastBirths > 0 || lastDeaths > 0)) {
        const h = gridHash(grid);
        const prevIdx = stateHashes.lastIndexOf(h);
        stateHashes.push(h);
        if (stateHashes.length > 30) stateHashes.shift();
        if (prevIdx !== -1) {
          const period = stateHashes.length - 1 - prevIdx;
          if (period >= 2 && App.generation >= period * 3) completeChallenge(1, `¡Reto 2 superado! Oscilador de período ${period}.`);
        }
      }
    } else if (activeChallenge === 2 && App.simEngine === 'conway') {
      const cm = centerOfMass(grid);
      if (!cm || cm.n > 18) return;
      if (!initialCenter) initialCenter = cm;
      const dist = Math.hypot(cm.r - initialCenter.r, cm.c - initialCenter.c);
      setStatusBanner(`Desplazamiento del centro de masa: <strong>${dist.toFixed(1)} / 8.0</strong> celdas.`);
      if (dist >= 8) completeChallenge(2, `¡Reto 3 superado! Tu nave viajó ${dist.toFixed(1)} celdas.`);
    } else if (activeChallenge === 3 && App.simEngine === 'conway') {
      if (butterflyPhase === 'A' && App.generation >= 25) {
        butterflyBaseAt25 = App.cloneMatrix(grid); butterflyPhase = 'waitPerturb'; App.running = false; App.updatePlayButton();
        grid = App.cloneMatrix(butterflySeed); age = grid.map(row => row.map(v => v ? 1 : 0)); trail = App.createMatrix(ROWS, COLS, 0); App.generation = 0;
        setStatusBanner('<strong>Fase A capturada.</strong> Haz clic en <strong>1 célula cercana a la semilla</strong> y presiona <strong>Iniciar</strong>.');
      } else if (butterflyPhase === 'B' && App.generation >= 25) {
        let diff = 0;
        for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) if (grid[r][c] !== butterflyBaseAt25[r][c]) diff++;
        App.running = false; App.updatePlayButton();
        if (diff >= 15) {
          butterflyPhase = 'done';
          completeChallenge(3, `¡Reto 4 superado! Alterar 1 célula generó <strong>${diff} celdas de divergencia</strong>.`);
        } else {
          butterflyPhase = 'waitPerturb'; grid = App.cloneMatrix(butterflySeed); age = grid.map(row => row.map(v => v ? 1 : 0)); App.generation = 0;
          setStatusBanner(`Divergencia baja (${diff} celdas). Altera una celda junto a la semilla central e intenta de nuevo.`);
        }
      }
    } else if (activeChallenge === 4 && App.simEngine === 'cuenca') {
      const k = computeCuencaKPIs();
      if (k.waterQuality >= 78 && k.hydroIndex >= 65) {
        cuencaGoalStreak++;
        setStatusBanner(`Calidad: <strong>${k.waterQuality.toFixed(0)}</strong> · Regulación: <strong>${k.hydroIndex.toFixed(0)}</strong> · Estabilidad: <strong>${cuencaGoalStreak}/12</strong>`);
        if (cuencaGoalStreak >= 12) completeChallenge(4, '¡Reto 5 superado! Tu corredor ripario depuró el cauce.');
      } else {
        cuencaGoalStreak = 0;
        setStatusBanner(`Meta: Calidad ≥ 78 (hoy ${k.waterQuality.toFixed(0)}) y Regulación ≥ 65 (hoy ${k.hydroIndex.toFixed(0)}).`);
      }
    }
  }

  function completeChallenge(idx, msg) { completed[idx] = true; setStatusBanner(msg); renderChallengeList(); }
  function setStatusBanner(html) { document.getElementById('tallerLiveStatus').innerHTML = html; }

  function renderChallengeList() {
    const list = document.getElementById('challengeList');
    const doneCount = completed.filter(Boolean).length;
    document.getElementById('tallerScore').textContent = `${doneCount} / ${CHALLENGES.length}`;
    document.getElementById('progressFill').style.width = `${(doneCount / CHALLENGES.length) * 100}%`;
    list.innerHTML = '';
    CHALLENGES.forEach((ch, idx) => {
      const div = document.createElement('div');
      div.className = 'challenge-item' + (idx === activeChallenge ? ' active' : '') + (completed[idx] ? ' done' : '');
      div.innerHTML = `
        <div class="challenge-head">
          <span>${ch.title}</span>
          <span class="badge ${completed[idx] ? 'ok' : ''}">${completed[idx] ? 'LOGRADO' : ch.concept}</span>
        </div>
        <div class="challenge-desc">${ch.desc}</div>
        <div style="display:flex; gap:6px; margin-top:7px;">
          <button class="btn sm primary" data-load="${idx}">Cargar reto</button>
          <button class="btn sm" data-hint="${idx}">Ver pista</button>
        </div>
        <div class="hint-box" id="hint-${idx}">${ch.hint}</div>
      `;
      div.querySelector(`[data-load="${idx}"]`).addEventListener('click', e => { e.stopPropagation(); loadChallenge(idx); });
      div.querySelector(`[data-hint="${idx}"]`).addEventListener('click', e => {
        e.stopPropagation();
        document.getElementById(`hint-${idx}`).classList.toggle('open');
      });
      list.appendChild(div);
    });
  }

  // ================= UI REGLAS B/S =================
  function buildRuleButtons() {
    const birthRow = document.getElementById('birthRow');
    const surviveRow = document.getElementById('surviveRow');
    for (let i = 0; i <= 8; i++) {
      const bBtn = document.createElement('button');
      bBtn.className = 'rule-pill' + (birthSet.has(i) ? ' on' : '');
      bBtn.textContent = i; bBtn.dataset.num = i;
      bBtn.addEventListener('click', () => { if (birthSet.has(i)) birthSet.delete(i); else birthSet.add(i); syncRuleUI(); });
      birthRow.appendChild(bBtn);

      const sBtn = document.createElement('button');
      sBtn.className = 'rule-pill' + (surviveSet.has(i) ? ' s-on' : '');
      sBtn.textContent = i; sBtn.dataset.num = i;
      sBtn.addEventListener('click', () => { if (surviveSet.has(i)) surviveSet.delete(i); else surviveSet.add(i); syncRuleUI(); });
      surviveRow.appendChild(sBtn);
    }
  }

  function setRulesFromString(str) {
    const [bPart, sPart] = str.split('/');
    birthSet = new Set(bPart.replace('B', '').split('').filter(Boolean).map(Number));
    surviveSet = new Set(sPart.replace('S', '').split('').filter(Boolean).map(Number));
    syncRuleUI();
  }

  function syncRuleUI() {
    const bStr = [...birthSet].sort((a,b) => a - b).join('');
    const sStr = [...surviveSet].sort((a,b) => a - b).join('');
    document.getElementById('ruleNotation').textContent = `B${bStr}/S${sStr}`;
    document.querySelectorAll('#birthRow .rule-pill').forEach(btn => btn.classList.toggle('on', birthSet.has(Number(btn.dataset.num))));
    document.querySelectorAll('#surviveRow .rule-pill').forEach(btn => btn.classList.toggle('s-on', surviveSet.has(Number(btn.dataset.num))));
    renderMooreHelper();
  }

  // ================= RENDER MAESTRO, KPIs Y GRÁFICA ESTÁNDAR =================
  App.render = function () {
    ctx.fillStyle = '#050a12';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    if (App.simEngine === 'conway') {
      renderConway();
      renderCoreKPIs();
      renderCoreChart();
    } else if (App.simEngine === 'cuenca') {
      renderCuenca();
      renderCoreKPIs();
      renderCoreChart();
    } else if (App.simEngine === 'sti' && App.sti) {
      App.sti.render();
      App.sti.renderKPIs();
    }
  };

  function renderCoreKPIs() {
    const kpiBar = document.getElementById('kpiBar');
    if (App.simEngine === 'conway') {
      const pop = countLive(grid);
      const dens = ((pop / (ROWS * COLS)) * 100).toFixed(1);
      const ent = computeSpatialEntropy(grid).toFixed(2);
      const delta = lastBirths - lastDeaths;
      kpiBar.innerHTML = `
        <div class="kpi"><div class="label">Generación</div><div class="value">${App.generation}</div></div>
        <div class="kpi"><div class="label">Población viva</div><div class="value" style="color:#38bdf8">${pop}</div></div>
        <div class="kpi"><div class="label">Densidad</div><div class="value">${dens}%</div></div>
        <div class="kpi"><div class="label">Balance (Δ)</div><div class="value" style="color:${delta >= 0 ? '#34d399' : '#f87171'}">${delta > 0 ? '+' + delta : delta}</div></div>
        <div class="kpi"><div class="label">Entropía (H)</div><div class="value" style="color:#fbbf24">${ent}</div></div>
      `;
    } else {
      const k = computeCuencaKPIs();
      const qColor = k.waterQuality >= 75 ? '#34d399' : (k.waterQuality >= 50 ? '#fbbf24' : '#f87171');
      kpiBar.innerHTML = `
        <div class="kpi"><div class="label">Ciclo</div><div class="value">${App.generation}</div></div>
        <div class="kpi"><div class="label">Calidad Agua</div><div class="value" style="color:${qColor}">${k.waterQuality.toFixed(0)} / 100</div></div>
        <div class="kpi"><div class="label">Depuración Riparia</div><div class="value" style="color:#e879f9">${k.filtrationPct.toFixed(0)}%</div></div>
        <div class="kpi"><div class="label">Regulación Hídrica</div><div class="value" style="color:#38bdf8">${k.hydroIndex.toFixed(0)} / 100</div></div>
        <div class="kpi"><div class="label">Bosque / Urbano</div><div class="value" style="font-size:0.9rem;"><span style="color:#34d399">${k.forestPct.toFixed(0)}%</span> / <span style="color:#94a3b8">${k.urbanPct.toFixed(0)}%</span></div></div>
      `;
    }
  }

  function renderCoreChart() {
    const w = chartCanvas.width, h = chartCanvas.height;
    chartCtx.clearRect(0, 0, w, h);
    chartCtx.strokeStyle = 'rgba(148, 163, 184, 0.12)';
    chartCtx.lineWidth = 1;
    for (let i = 1; i <= 3; i++) {
      const y = (h / 4) * i;
      chartCtx.beginPath(); chartCtx.moveTo(0, y); chartCtx.lineTo(w, y); chartCtx.stroke();
    }
    if (App.history.length < 2) return;

    if (App.simEngine === 'conway') {
      const maxPop = Math.max(20, ...App.history.map(d => d.v1));
      drawLine(chartCtx, w, h, App.history.map(d => d.v1 / maxPop), '#38bdf8', true);
      drawLine(chartCtx, w, h, App.history.map(d => d.v3), '#fbbf24', false);
    } else {
      drawLine(chartCtx, w, h, App.history.map(d => d.v1 / 100), '#38bdf8', true);
      drawLine(chartCtx, w, h, App.history.map(d => d.v3 / 100), '#34d399', false);
      drawLine(chartCtx, w, h, App.history.map(d => (d.urban || 0) / 100), '#94a3b8', false);
    }
  }

  function drawLine(targetCtx, w, h, normValues, color, fillArea, dashed = false) {
    if (normValues.length < 2) return;
    const stepX = w / Math.max(1, normValues.length - 1);
    targetCtx.save();
    if (dashed) targetCtx.setLineDash([4, 3]);
    targetCtx.beginPath();
    normValues.forEach((v, i) => {
      const x = i * stepX;
      const y = h - 7 - Math.max(0, Math.min(1, v)) * (h - 14);
      if (i === 0) targetCtx.moveTo(x, y); else targetCtx.lineTo(x, y);
    });
    targetCtx.strokeStyle = color;
    targetCtx.lineWidth = dashed ? 1.4 : 2;
    targetCtx.stroke();
    if (fillArea && !dashed) {
      targetCtx.lineTo(w, h); targetCtx.lineTo(0, h); targetCtx.closePath();
      targetCtx.fillStyle = color + '22';
      targetCtx.fill();
    }
    targetCtx.restore();
  }
  App.drawLine = drawLine;

  // ================= INTERACCIÓN SOBRE EL LIENZO =================
  let isDrawing = false;
  let drawValue = 1;

  function getCanvasCoords(e) {
    const rect = canvas.getBoundingClientRect();
    const clientX = e.touches ? e.touches[0].clientX : e.clientX;
    const clientY = e.touches ? e.touches[0].clientY : e.clientY;
    const px = ((clientX - rect.left) / rect.width) * canvas.width;
    const py = ((clientY - rect.top) / rect.height) * canvas.height;
    return { px, py };
  }

  function handleCanvasInput(e, isFirstClick) {
    const { px, py } = getCanvasCoords(e);
    if (App.simEngine === 'sti' && App.sti) {
      App.sti.handlePointer(px, py, isFirstClick);
      return;
    }
    const c = Math.floor((px / canvas.width) * COLS);
    const r = Math.floor((py / canvas.height) * ROWS);
    if (r < 0 || r >= ROWS || c < 0 || c >= COLS) return;

    if (App.simEngine === 'conway') {
      if (App.activeMode === 'taller' && activeChallenge === 3) {
        if (butterflyPhase !== 'waitPerturb' || !isFirstClick) return;
        grid[r][c] = grid[r][c] ? 0 : 1;
        age[r][c] = grid[r][c] ? 1 : 0;
        butterflyPhase = 'B';
        setStatusBanner('Perturbación aplicada (+1 célula). Presiona <strong>Iniciar</strong> para correr la Fase B (25 gen).');
        App.render();
        return;
      }
      if (isFirstClick) drawValue = grid[r][c] ? 0 : 1;
      grid[r][c] = drawValue;
      age[r][c] = drawValue ? 1 : 0;
      trail[r][c] = 0;
      if (App.activeMode === 'taller' && activeChallenge === 2 && App.generation === 0) initialCenter = centerOfMass(grid);
    } else if (App.simEngine === 'cuenca') {
      const radius = currentBrush === 5 ? 0 : 1;
      for (let dr = -radius; dr <= radius; dr++) {
        for (let dc = -radius; dc <= radius; dc++) {
          const nr = r + dr, nc = c + dc;
          if (nr >= 0 && nr < ROWS && nc >= 0 && nc < COLS) {
            if (radius === 1 && Math.abs(dr) + Math.abs(dc) > 1 && currentBrush !== 2) continue;
            if (ecoGrid[nr][nc] === 3 && currentBrush !== 3) continue;
            ecoGrid[nr][nc] = currentBrush;
          }
        }
      }
      computeMoistureField();
    }
    App.render();
  }

  canvas.addEventListener('pointerdown', e => { isDrawing = true; handleCanvasInput(e, true); });
  canvas.addEventListener('pointermove', e => { if (isDrawing) handleCanvasInput(e, false); });
  window.addEventListener('pointerup', () => { isDrawing = false; });

  // ================= CAMBIO DE MODO Y UI =================
  App.updateModeUI = function () {
    const isSTI = App.activeMode === 'sti';
    document.getElementById('workspace').classList.toggle('cockpit', isSTI);
    document.getElementById('colAnalytics').classList.toggle('hidden', !isSTI);
    document.getElementById('stdChartCard').classList.toggle('hidden', isSTI);
    document.getElementById('stiOverlayBar').classList.toggle('hidden', !isSTI);
    document.getElementById('btnFreezeGhost').classList.toggle('hidden', !isSTI);
    document.getElementById('scienceTipCard').classList.toggle('hidden', isSTI);

    const isConwayGroup = (App.activeMode === 'conway' || App.activeMode === 'taller');
    const pConway = document.getElementById('panelConway');
    const simBodyEl = document.getElementById('conwaySimBody');
    const pTaller = document.getElementById('panelTaller');
    if (pConway) { pConway.classList.toggle('hidden', !isConwayGroup); pConway.style.display = isConwayGroup ? '' : 'none'; }
    if (simBodyEl) { simBodyEl.classList.toggle('hidden', App.activeMode !== 'conway'); simBodyEl.style.display = (App.activeMode === 'conway') ? '' : 'none'; }
    document.getElementById('panelCuenca').classList.toggle('hidden', App.activeMode !== 'cuenca');
    if (pTaller) { pTaller.classList.toggle('hidden', App.activeMode !== 'taller'); pTaller.style.display = (App.activeMode === 'taller') ? 'block' : 'none'; }
    document.querySelectorAll('[data-conway-sub]').forEach(sb => {
      sb.classList.toggle('active', sb.dataset.conwaySub === (App.activeMode === 'taller' ? 'taller' : 'sim'));
    });
    document.getElementById('panelSTI').classList.toggle('hidden', !isSTI);
    document.getElementById('wrapControl').classList.toggle('hidden', App.simEngine !== 'conway');

    const legendBox = document.getElementById('legendBox');
    const chartTitle = document.getElementById('chartTitle');
    const chartSub = document.getElementById('chartSub');
    const scienceTip = document.getElementById('scienceTip');

    if (App.simEngine === 'conway') {
      legendBox.innerHTML = `
        <span class="legend-item"><span class="swatch" style="background:#34d399;"></span>Recién nacida</span>
        <span class="legend-item"><span class="swatch" style="background:#38bdf8;"></span>Joven</span>
        <span class="legend-item"><span class="swatch" style="background:#818cf8;"></span>Madura</span>
        <span class="legend-item"><span class="swatch" style="background:#fbbf24;"></span>Longeva</span>`;
      chartTitle.textContent = 'Población viva (azul) y Entropía espacial (ámbar)';
      chartSub.textContent = 'Últimas 180 generaciones';
      document.getElementById('canvasHint').textContent = 'Haz clic o arrastra sobre el lienzo para sembrar o borrar células.';
      scienceTip.innerHTML = 'La <strong>emergencia</strong> surge cuando reglas locales (vecindad de Moore) generan orden y transporte sin coordinador central.';
    } else if (App.simEngine === 'cuenca') {
      legendBox.innerHTML = `
        <span class="legend-item"><span class="swatch" style="background:#15803d;"></span>Bosque/Ripario</span>
        <span class="legend-item"><span class="swatch" style="background:#84cc16;"></span>Pionero</span>
        <span class="legend-item"><span class="swatch" style="background:#92400e;"></span>Degradado</span>
        <span class="legend-item"><span class="swatch" style="background:#94a3b8;"></span>Urbano</span>
        <span class="legend-item"><span class="swatch" style="background:#e879f9;"></span>Contaminación</span>
        <span class="legend-item"><span class="swatch" style="background:#0284c7;"></span>Cauce</span>`;
      chartTitle.textContent = 'Calidad del Agua (azul), Bosque % (verde) y Expansión Urbana % (gris)';
      chartSub.textContent = 'Últimos 180 ciclos';
      document.getElementById('canvasHint').textContent = 'Dibuja coberturas, núcleos urbanos o focos contaminantes; alterna Relieve (MDE) para ver pendientes.';
      scienceTip.innerHTML = 'Las <strong>franjas riparias</strong> operan como biofiltros en ladera: retienen sedimentos y depuran plumas D8 antes de que entren al cauce.';
    } else if (App.simEngine === 'sti' && App.sti) {
      App.sti.updateLegend();
    }
  };

  App.setConwaySub = function (sub) {
    document.querySelectorAll('.tab-btn').forEach(b => b.classList.toggle('active', b.dataset.mode === 'conway'));
    if (sub === 'taller') {
      App.activeMode = 'taller';
      loadChallenge(activeChallenge);
    } else {
      App.activeMode = 'conway';
      App.simEngine = 'conway';
      App.updateModeUI();
      App.render();
    }
  };

  document.addEventListener('click', e => {
    const sb = e.target && e.target.closest && e.target.closest('[data-conway-sub]');
    if (!sb) return;
    e.preventDefault();
    e.stopPropagation();
    App.setConwaySub(sb.dataset.conwaySub);
  }, true);

  document.querySelectorAll('.tab-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.tab-btn').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      App.activeMode = btn.dataset.mode;

      if (App.activeMode === 'conway') {
        App.simEngine = 'conway';
        App.updateModeUI();
        App.render();
      } else if (App.activeMode === 'cuenca') {
        App.simEngine = 'cuenca';
        if (ecoGrid.every(row => row.every(v => v === 0))) loadCuencaScenario(currentScenario);
        App.updateModeUI();
        App.render();
      } else if (App.activeMode === 'taller') {
        App.simEngine = 'conway';
        loadChallenge(activeChallenge);
        App.updateModeUI();
        App.render();
      } else if (App.activeMode === 'sti') {
        App.simEngine = 'sti';
        App.running = false;
        App.updatePlayButton();
        App.setSpeed(6);
        if (App.sti) App.sti.onActivate();
        App.updateModeUI();
        App.render();
      }
    });
  });

  // ================= EVENTOS GLOBALES DE REPRODUCCIÓN Y EXPORTACIÓN =================
  document.getElementById('btnPlay').addEventListener('click', () => {
    App.running = !App.running;
    App.updatePlayButton();
  });

  document.getElementById('btnStep').addEventListener('click', () => {
    App.running = false;
    App.updatePlayButton();
    if (App.simEngine === 'conway') stepConway();
    else if (App.simEngine === 'cuenca') stepCuenca();
    else if (App.simEngine === 'sti' && App.sti) App.sti.step();
    App.render();
  });

  document.getElementById('btnReset').addEventListener('click', () => {
    if (App.activeMode === 'taller') loadChallenge(activeChallenge);
    else if (App.simEngine === 'conway') loadPattern(currentPattern);
    else if (App.simEngine === 'cuenca') loadCuencaScenario(currentScenario);
    else if (App.simEngine === 'sti' && App.sti) App.sti.reset();
  });

  document.getElementById('btnClear').addEventListener('click', () => {
    App.running = false;
    App.updatePlayButton();
    App.generation = 0;
    App.history = [];
    if (App.simEngine === 'conway') {
      grid = App.createMatrix(ROWS, COLS, 0);
      age = App.createMatrix(ROWS, COLS, 0);
      trail = App.createMatrix(ROWS, COLS, 0);
      lastBirths = 0; lastDeaths = 0;
    } else if (App.simEngine === 'cuenca') {
      ecoGrid = App.createMatrix(ROWS, COLS, 0);
      pollutant = App.createMatrix(ROWS, COLS, 0);
      computeMoistureField();
    } else if (App.simEngine === 'sti' && App.sti) {
      App.sti.reset();
      return;
    }
    App.render();
  });

  document.getElementById('speedSlider').addEventListener('input', e => App.setSpeed(Number(e.target.value)));
  document.getElementById('wrapToggle').addEventListener('change', e => { App.wrapEdges = e.target.checked; });
  document.getElementById('patternSelect').addEventListener('change', e => loadPattern(e.target.value));
  document.getElementById('universeSelect').addEventListener('change', e => setRulesFromString(e.target.value));
  document.getElementById('cuencaScenario').addEventListener('change', e => loadCuencaScenario(e.target.value));

  document.getElementById('viewEcoBtn').addEventListener('click', () => {
    cuencaView = 'eco';
    document.getElementById('viewEcoBtn').classList.add('active');
    document.getElementById('viewDemBtn').classList.remove('active');
    App.render();
  });
  document.getElementById('viewDemBtn').addEventListener('click', () => {
    cuencaView = 'dem';
    document.getElementById('viewDemBtn').classList.add('active');
    document.getElementById('viewEcoBtn').classList.remove('active');
    App.render();
  });

  document.querySelectorAll('#brushGrid .brush-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('#brushGrid .brush-btn').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      currentBrush = Number(btn.dataset.brush);
    });
  });

  document.getElementById('rainSlider').addEventListener('input', e => {
    rainParam = Number(e.target.value) / 100;
    document.getElementById('rainVal').textContent = `${e.target.value}%`;
    computeMoistureField(); App.render();
  });
  document.getElementById('urbanSlider').addEventListener('input', e => {
    urbanGrowthParam = Number(e.target.value) / 100;
    document.getElementById('urbanVal').textContent = `${e.target.value}%`;
  });
  document.getElementById('dispSlider').addEventListener('input', e => {
    dispParam = Number(e.target.value) / 100;
    document.getElementById('dispVal').textContent = `${e.target.value}%`;
  });
  document.getElementById('disturbSlider').addEventListener('input', e => {
    disturbParam = Number(e.target.value) / 100;
    document.getElementById('disturbVal').textContent = `${e.target.value}%`;
  });

  document.getElementById('btnFreezeGhost').addEventListener('click', () => {
    if (App.sti) App.sti.freezeGhost();
  });

  document.getElementById('btnExportCSV').addEventListener('click', () => {
    let csv = '';
    if (App.simEngine === 'conway') {
      csv = 'generacion,poblacion_viva,densidad_pct,entropia_shannon,balance_neto\n';
      csv += App.history.map(d => `${d.gen},${d.v1},${d.v2.toFixed(2)},${d.v3.toFixed(4)},${d.delta}`).join('\n');
    } else if (App.simEngine === 'cuenca') {
      csv = 'ciclo,calidad_agua_0_100,regulacion_hidrica_0_100,cobertura_bosque_pct,expansion_urbana_pct,depuracion_riparia_pct\n';
      csv += App.history.map(d => `${d.gen},${d.v1.toFixed(2)},${d.v2.toFixed(2)},${d.v3.toFixed(2)},${(d.urban || 0).toFixed(2)},${(d.filtration || 0).toFixed(2)}`).join('\n');
    } else if (App.simEngine === 'sti' && App.sti) {
      csv = App.sti.getCSV();
    }
    App.triggerDownload(csv, `telemetria_${App.simEngine}_v4.csv`, 'text/csv;charset=utf-8');
  });

  document.getElementById('btnExportJSON').addEventListener('click', () => {
    const payload = (App.simEngine === 'sti' && App.sti)
      ? App.sti.getJSON()
      : { app: 'Observatorio_v4', engine: App.simEngine, generation: App.generation, history: App.history };
    App.triggerDownload(JSON.stringify(payload, null, 2), `escenario_${App.simEngine}_sihcli.json`, 'application/json;charset=utf-8');
  });

  // ================= BUCLE DE ANIMACIÓN =================
  function loop(timestamp) {
    const interval = 1000 / App.speed;
    if (App.running && timestamp - App.lastTick >= interval) {
      App.lastTick = timestamp;
      if (App.simEngine === 'conway') stepConway();
      else if (App.simEngine === 'cuenca') stepCuenca();
      else if (App.simEngine === 'sti' && App.sti) App.sti.step();
      App.render();
    }
    requestAnimationFrame(loop);
  }

  // ================= ARRANQUE INICIAL =================
  buildRuleButtons();
  renderMooreHelper();
  renderChallengeList();
  loadPattern('gosper');
  App.updateModeUI();
  App.updatePlayButton();
  requestAnimationFrame(loop);
})();