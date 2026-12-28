(() => {
  "use strict";

  const canvas = document.getElementById("gameCanvas");
  const ctx = canvas.getContext("2d");

  const pressureValEl = document.getElementById("pressureVal");
  const rpmValEl = document.getElementById("rpmVal");
  const hearth1ValEl = document.getElementById("hearth1Val");
  const hearth2ValEl = document.getElementById("hearth2Val");
  const hearth1BarEl = document.getElementById("hearth1Bar");
  const hearth2BarEl = document.getElementById("hearth2Bar");
  const airflowValEl = document.getElementById("airflowVal");
  const airflowBarEl = document.getElementById("airflowBar");
  const livesValEl = document.getElementById("livesVal");
  const holdValEl = document.getElementById("holdVal");
  const holdBarEl = document.getElementById("holdBar");
  const levelLabelEl = document.getElementById("levelLabel");
  const lvl1Btn = document.getElementById("lvl1Btn");
  const lvl2Btn = document.getElementById("lvl2Btn");
  const restartBtn = document.getElementById("restartBtn");
  const roomToggleBtn = document.getElementById("roomToggle");
  const audioToggleBtn = document.getElementById("audioToggle");
  const statusOverlayEl = document.getElementById("statusOverlay");
  const statusTitleEl = document.getElementById("statusTitle");
  const statusMsgEl = document.getElementById("statusMsg");
  const nextLevelBtn = document.getElementById("nextLevelBtn");
  const overlayRestartBtn = document.getElementById("overlayRestartBtn");

  // Level definitions (Level 1: Tutorial without moving obstacles, Level 2: Cuckoo Weights)
  const LEVELS = {
    1: {
      name: "Level 1 · Tutorial",
      targetMin: 480,
      targetMax: 720,
      holdRequired: 3.0,
      hasWeights: false,
      heatMult: 1.0,
      coolMult: 0.85,
      weightSpeedMult: 0.0,
    },
    2: {
      name: "Level 2 · Master Forge",
      targetMin: 500,
      targetMax: 740,
      holdRequired: 5.0,
      hasWeights: true,
      heatMult: 1.18,
      coolMult: 1.15,
      weightSpeedMult: 1.25,
    },
  };

  // Virtual coordinate system (16:9) scaled cleanly to fill the viewport
  const VIEW_W = 1280;
  const VIEW_H = 720;

  // --- Game State ---
  const state = {
    time: 0,
    isPumping: false,
    isVenting: false,
    bellows: 0,           // 0 = open/expanded, 1 = compressed
    bellowsVel: 0,
    pressure: 0,          // 0..100
    reliefOpen: 0,        // 0..1
    turbineAngle: 0,
    turbineVel: 0,        // rad/s
    pendulumAngle: 0,
    grandPendulumAngle: 0,
    wallClockAngle: 0,
    lampSwing: 0,
    tickAccum: 0,
    dust: [],
    puffs: [],
    sparks: [],
    clouds: [
      { x: 520, y: 170, w: 120, h: 26, speed: 6 },
      { x: 650, y: 205, w: 90, h: 18, speed: 9 },
      { x: 580, y: 232, w: 75, h: 14, speed: 4.5 },
    ],
    pointer: { x: VIEW_W / 2, y: VIEW_H / 2, inside: false },
    keys: { left: false, right: false, jump: false, interact: false },
    player: {
      x: 260,
      y: 626,
      vx: 0,
      vy: 0,
      groundY: 626,
      facing: 1,       // 1 = right, -1 = left
      onGround: true,
      walkCycle: 0,
      nearBellows: false,
      squash: 0,       // subtle landing squash/stretch
      inHighFriction: false,
      inZeroFriction: false,
      frictionLabel: "",
    },
    frictionZones: [
      { x1: 110, x2: 295, label: "Soot & Ash", kind: "high", color: "rgba(38, 30, 26, 0.72)", grain: "rgba(18, 13, 11, 0.6)", speedMult: 0.52 },
      { x1: 555, x2: 735, label: "Oil Slick", kind: "zero", color: "rgba(26, 36, 42, 0.72)", grain: "rgba(128, 198, 212, 0.42)", speedMult: 1.15 },
      { x1: 985, x2: 1165, label: "Sawdust Pile", kind: "high", color: "rgba(148, 108, 62, 0.45)", grain: "rgba(186, 142, 84, 0.5)", speedMult: 0.56 },
    ],
    cuckooWeights: [
      { x: 315, y: 260, minY: 190, maxY: 590, speed: 1.15, phase: 0.0, hitCooldown: 0 },
      { x: 640, y: 310, minY: 175, maxY: 595, speed: 1.62, phase: 2.1, hitCooldown: 0 },
      { x: 925, y: 240, minY: 200, maxY: 585, speed: 0.94, phase: 4.3, hitCooldown: 0 },
    ],
    hearths: [
      { id: "I",  x: 190,  y: 486, temp: 120, minTemp: 110, maxTemp: 950, warnTemp: 760, overheatTemp: 860, overheated: false, heatRate: 2.35, coolRate: 0.95 },
      { id: "II", x: 1090, y: 486, temp: 110, minTemp: 100, maxTemp: 950, warnTemp: 760, overheatTemp: 860, overheated: false, heatRate: 1.95, coolRate: 0.75 },
    ],
    bladders: [
      { id: "A", x: 562, y: 422, baseRx: 26, baseRy: 18, fill: 0, vel: 0, elasticity: 0.92, label: "I" },
      { id: "B", x: 718, y: 422, baseRx: 26, baseRy: 18, fill: 0, vel: 0, elasticity: 1.08, label: "II" },
    ],
    compressor: {
      active: false,
      depth: 0,       // 0 = raised, 1 = fully compressed
      airflow: 0,     // 0..1 surge emitted into ducts
    },
    diverter: "both", // "both" | "left" | "right"
    roomState: "high", // "high" | "zero"
    flowOffset: 0,
    level: 1,
    status: "playing", // "playing" | "won" | "lost"
    lives: 3,
    invulnTimer: 0,
    holdTimer: 0,
    overheatTimer: 0,
    shakeTime: 0,
    shakeMag: 0,
  };

  // Seed floating dust motes
  for (let i = 0; i < 65; i++) {
    state.dust.push({
      x: Math.random() * VIEW_W,
      y: Math.random() * VIEW_H,
      r: 0.9 + Math.random() * 2.1,
      vx: -4 + Math.random() * 8,
      vy: -2 + Math.random() * 7,
      alpha: 0.15 + Math.random() * 0.45,
      phase: Math.random() * Math.PI * 2,
    });
  }

  // --- Subtle Web Audio Synthesizer ---
  const audio = {
    enabled: false,
    ctx: null,
    noiseBuffer: null,
    init() {
      if (this.ctx) return;
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return;
      this.ctx = new AudioCtx();
      const length = this.ctx.sampleRate * 1.2;
      const buffer = this.ctx.createBuffer(1, length, this.ctx.sampleRate);
      const data = buffer.getChannelData(0);
      for (let i = 0; i < length; i++) {
        data[i] = Math.random() * 2 - 1;
      }
      this.noiseBuffer = buffer;
    },
    toggle() {
      this.init();
      if (!this.ctx) return;
      if (this.ctx.state === "suspended") this.ctx.resume();
      this.enabled = !this.enabled;
      audioToggleBtn.textContent = this.enabled ? "Sound: On" : "Sound: Off";
    },
    playWhoosh(intensity = 0.6) {
      if (!this.enabled || !this.ctx || !this.noiseBuffer) return;
      const now = this.ctx.currentTime;
      const src = this.ctx.createBufferSource();
      src.buffer = this.noiseBuffer;

      const filter = this.ctx.createBiquadFilter();
      filter.type = "bandpass";
      filter.frequency.setValueAtTime(260, now);
      filter.frequency.exponentialRampToValueAtTime(760, now + 0.14);
      filter.frequency.exponentialRampToValueAtTime(180, now + 0.34);
      filter.Q.value = 2.2;

      const gain = this.ctx.createGain();
      gain.gain.setValueAtTime(0.001, now);
      gain.gain.linearRampToValueAtTime(0.09 * intensity, now + 0.06);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.35);

      src.connect(filter).connect(gain).connect(this.ctx.destination);
      src.start(now);
      src.stop(now + 0.38);
    },
    playTick(soft = false) {
      if (!this.enabled || !this.ctx) return;
      const now = this.ctx.currentTime;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = "triangle";
      osc.frequency.setValueAtTime(soft ? 880 : 1040, now);
      osc.frequency.exponentialRampToValueAtTime(240, now + 0.028);
      gain.gain.setValueAtTime(soft ? 0.018 : 0.026, now);
      gain.gain.exponentialRampToValueAtTime(0.0008, now + 0.032);
      osc.connect(gain).connect(this.ctx.destination);
      osc.start(now);
      osc.stop(now + 0.035);
    },
    playHiss() {
      if (!this.enabled || !this.ctx || !this.noiseBuffer) return;
      const now = this.ctx.currentTime;
      const src = this.ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      const filter = this.ctx.createBiquadFilter();
      filter.type = "highpass";
      filter.frequency.value = 1800;
      const gain = this.ctx.createGain();
      gain.gain.setValueAtTime(0.001, now);
      gain.gain.linearRampToValueAtTime(0.04, now + 0.03);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.16);
      src.connect(filter).connect(gain).connect(this.ctx.destination);
      src.start(now);
      src.stop(now + 0.18);
    },
    playClank() {
      if (!this.enabled || !this.ctx) return;
      const now = this.ctx.currentTime;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = "square";
      osc.frequency.setValueAtTime(220, now);
      osc.frequency.exponentialRampToValueAtTime(88, now + 0.14);
      gain.gain.setValueAtTime(0.08, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.16);
      osc.connect(gain).connect(this.ctx.destination);
      osc.start(now);
      osc.stop(now + 0.18);
    },
    playWin() {
      if (!this.enabled || !this.ctx) return;
      const notes = [523.25, 659.25, 783.99, 1046.5];
      notes.forEach((freq, i) => {
        const now = this.ctx.currentTime + i * 0.11;
        const osc = this.ctx.createOscillator();
        const gain = this.ctx.createGain();
        osc.type = "triangle";
        osc.frequency.setValueAtTime(freq, now);
        gain.gain.setValueAtTime(0.06, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.28);
        osc.connect(gain).connect(this.ctx.destination);
        osc.start(now);
        osc.stop(now + 0.3);
      });
    },
    playLose() {
      if (!this.enabled || !this.ctx) return;
      const now = this.ctx.currentTime;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = "sawtooth";
      osc.frequency.setValueAtTime(160, now);
      osc.frequency.exponentialRampToValueAtTime(62, now + 0.42);
      gain.gain.setValueAtTime(0.07, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.45);
      osc.connect(gain).connect(this.ctx.destination);
      osc.start(now);
      osc.stop(now + 0.48);
    },
  };

  // --- Resize / HiDPI ---
  function resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.floor(window.innerWidth * dpr);
    canvas.height = Math.floor(window.innerHeight * dpr);
  }
  window.addEventListener("resize", resize);
  resize();

  function getViewportTransform() {
    const scale = Math.max(canvas.width / VIEW_W, canvas.height / VIEW_H);
    const offsetX = (canvas.width - VIEW_W * scale) / 2;
    const offsetY = (canvas.height - VIEW_H * scale) / 2;
    return { scale, offsetX, offsetY };
  }

  function screenToWorld(clientX, clientY) {
    const rect = canvas.getBoundingClientRect();
    const dpr = canvas.width / rect.width;
    const cx = (clientX - rect.left) * dpr;
    const cy = (clientY - rect.top) * dpr;
    const { scale, offsetX, offsetY } = getViewportTransform();
    return {
      x: (cx - offsetX) / scale,
      y: (cy - offsetY) / scale,
    };
  }

  // --- Input Handling ---
  const VALVE_POS = { x: 645, y: 446, r: 24 };
  const DIVERTER_POS = { x: 640, y: 535, r: 22 };
  const COMP_BOUNDS = { x1: 530, y1: 356, x2: 750, y2: 452 };
  let hoveredControl = null;

  function getHoveredControl(p) {
    if (Math.hypot(p.x - VALVE_POS.x, p.y - VALVE_POS.y) <= VALVE_POS.r + 10) return "vent";
    if (Math.hypot(p.x - DIVERTER_POS.x, p.y - DIVERTER_POS.y) <= DIVERTER_POS.r + 8) return "diverter";
    if (p.x >= COMP_BOUNDS.x1 && p.x <= COMP_BOUNDS.x2 && p.y >= COMP_BOUNDS.y1 && p.y <= COMP_BOUNDS.y2) return "compress";
    if (p.x >= 260 && p.x <= 540 && p.y >= 340 && p.y <= 515) return "pump";
    return null;
  }

  function startPump() {
    if (!state.isPumping) {
      state.isPumping = true;
      audio.playWhoosh(0.75);
    }
  }
  function stopPump() {
    state.isPumping = false;
  }

  canvas.addEventListener("pointerdown", (e) => {
    if (state.status !== "playing") return;
    const p = screenToWorld(e.clientX, e.clientY);
    state.pointer = { ...p, inside: true };
    const hit = getHoveredControl(p);
    if (hit === "vent") {
      state.isVenting = true;
      audio.playHiss();
    } else if (hit === "diverter") {
      const order = ["both", "left", "right"];
      state.diverter = order[(order.indexOf(state.diverter) + 1) % order.length];
      audio.playTick(false);
    } else if (hit === "compress") {
      if (!state.compressor.active) audio.playWhoosh(0.95);
      state.compressor.active = true;
    } else {
      startPump();
    }
  });
  window.addEventListener("pointerup", () => {
    stopPump();
    state.isVenting = false;
    state.compressor.active = false;
  });
  canvas.addEventListener("pointermove", (e) => {
    const p = screenToWorld(e.clientX, e.clientY);
    state.pointer = { ...p, inside: true };
    hoveredControl = getHoveredControl(p);
    canvas.style.cursor = hoveredControl ? "pointer" : "default";
  });

  window.addEventListener("keydown", (e) => {
    if (e.code === "Space") {
      e.preventDefault();
      if (state.status === "playing") startPump();
    } else if (e.key === "a" || e.key === "A" || e.code === "ArrowLeft") {
      state.keys.left = true;
    } else if (e.key === "d" || e.key === "D" || e.code === "ArrowRight") {
      state.keys.right = true;
    } else if (e.key === "w" || e.key === "W" || e.code === "ArrowUp") {
      state.keys.jump = true;
    } else if (e.key === "e" || e.key === "E") {
      state.keys.interact = true;
      if (state.status === "playing" && state.player.nearBellows) startPump();
    } else if (e.key === "c" || e.key === "C") {
      if (state.status !== "playing") return;
      if (!state.compressor.active) audio.playWhoosh(0.95);
      state.compressor.active = true;
    } else if ((e.key === "q" || e.key === "Q") && !e.repeat) {
      if (state.status !== "playing") return;
      const order = ["both", "left", "right"];
      state.diverter = order[(order.indexOf(state.diverter) + 1) % order.length];
      audio.playTick(false);
    } else if ((e.key === "f" || e.key === "F") && !e.repeat) {
      toggleRoomState();
    } else if ((e.key === "r" || e.key === "R") && !e.repeat) {
      loadLevel(state.level);
    } else if (e.key === "v" || e.key === "V") {
      if (state.status !== "playing") return;
      if (!state.isVenting) audio.playHiss();
      state.isVenting = true;
    } else if ((e.key === "m" || e.key === "M") && !e.repeat) {
      audio.toggle();
    }
  });
  window.addEventListener("keyup", (e) => {
    if (e.code === "Space") {
      stopPump();
    } else if (e.key === "a" || e.key === "A" || e.code === "ArrowLeft") {
      state.keys.left = false;
    } else if (e.key === "d" || e.key === "D" || e.code === "ArrowRight") {
      state.keys.right = false;
    } else if (e.key === "w" || e.key === "W" || e.code === "ArrowUp") {
      state.keys.jump = false;
    } else if (e.key === "e" || e.key === "E") {
      state.keys.interact = false;
      stopPump();
    } else if (e.key === "c" || e.key === "C") {
      state.compressor.active = false;
    } else if (e.key === "v" || e.key === "V") {
      state.isVenting = false;
    }
  });

  function triggerShake(mag = 6, duration = 0.22) {
    state.shakeMag = Math.max(state.shakeMag, mag);
    state.shakeTime = Math.max(state.shakeTime, duration);
  }

  function showStatus(kind, title, msg) {
    state.status = kind;
    statusTitleEl.textContent = title;
    statusMsgEl.textContent = msg;
    nextLevelBtn.style.display = kind === "won" && state.level === 1 ? "inline-block" : "none";
    statusOverlayEl.classList.remove("hidden");
    if (kind === "won") audio.playWin();
    else if (kind === "lost") audio.playLose();
  }

  function loadLevel(lvl) {
    state.level = lvl;
    const cfg = LEVELS[lvl];
    state.status = "playing";
    state.lives = 3;
    state.invulnTimer = 0;
    state.holdTimer = 0;
    state.overheatTimer = 0;
    state.shakeTime = 0;
    state.shakeMag = 0;
    state.pressure = 0;
    state.bellows = 0;
    state.isPumping = false;
    state.isVenting = false;
    state.compressor.active = false;
    state.compressor.depth = 0;
    state.compressor.airflow = 0;
    state.diverter = "both";
    state.puffs = [];
    state.sparks = [];
    state.player.x = 260;
    state.player.y = state.player.groundY;
    state.player.vx = 0;
    state.player.vy = 0;
    state.player.facing = 1;
    state.player.onGround = true;
    state.hearths[0].temp = 120;
    state.hearths[0].overheated = false;
    state.hearths[1].temp = 110;
    state.hearths[1].overheated = false;
    for (const cw of state.cuckooWeights) {
      cw.hitCooldown = 0;
    }
    levelLabelEl.textContent = cfg.name;
    lvl1Btn.classList.toggle("active", lvl === 1);
    lvl2Btn.classList.toggle("active", lvl === 2);
    statusOverlayEl.classList.add("hidden");
  }

  lvl1Btn.addEventListener("click", (e) => { e.currentTarget.blur(); loadLevel(1); });
  lvl2Btn.addEventListener("click", (e) => { e.currentTarget.blur(); loadLevel(2); });
  restartBtn.addEventListener("click", (e) => { e.currentTarget.blur(); loadLevel(state.level); });
  overlayRestartBtn.addEventListener("click", (e) => { e.currentTarget.blur(); loadLevel(state.level); });
  nextLevelBtn.addEventListener("click", (e) => { e.currentTarget.blur(); loadLevel(2); });

  function toggleRoomState() {
    state.roomState = state.roomState === "high" ? "zero" : "high";
    roomToggleBtn.textContent = state.roomState === "high" ? "Room: High Friction" : "Room: Zero Friction";
    audio.playTick(false);
  }
  roomToggleBtn.addEventListener("click", (e) => { e.currentTarget.blur(); toggleRoomState(); });
  audioToggleBtn.addEventListener("click", (e) => { e.currentTarget.blur(); audio.toggle(); });

  // --- Particle Spawners ---
  function spawnAirPuff(x, y, vx, vy, size = 10, color = "rgba(245, 232, 204, 0.55)") {
    state.puffs.push({
      x,
      y,
      vx: vx + (Math.random() - 0.5) * 40,
      vy: vy + (Math.random() - 0.5) * 30,
      r: size,
      life: 0,
      maxLife: 0.45 + Math.random() * 0.4,
      color,
    });
  }

  function spawnSpark(x, y, speed = 120) {
    const ang = -Math.PI * 0.18 + (Math.random() - 0.5) * 0.7;
    const spd = speed * (0.6 + Math.random() * 0.8);
    state.sparks.push({
      x,
      y,
      vx: Math.cos(ang) * spd,
      vy: Math.sin(ang) * spd - 35,
      r: 1.8 + Math.random() * 2.2,
      life: 0,
      maxLife: 0.5 + Math.random() * 0.5,
    });
  }

  // --- Simulation Update ---
  function update(dt) {
    state.time += dt;
    state.shakeTime = Math.max(0, state.shakeTime - dt);
    state.invulnTimer = Math.max(0, state.invulnTimer - dt);

    if (state.status !== "playing") {
      return;
    }
    const cfg = LEVELS[state.level];

    // Bellows spring kinematics
    const targetBellows = state.isPumping ? 1 : 0;
    const prevBellows = state.bellows;
    const stiffness = state.isPumping ? 14 : 6.5;
    state.bellows += (targetBellows - state.bellows) * Math.min(1, stiffness * dt);
    const compressionRate = (state.bellows - prevBellows) / Math.max(dt, 0.001);

    // Build pressure when compressing bellows
    if (compressionRate > 0.05) {
      state.pressure = Math.min(100, state.pressure + compressionRate * 42 * dt);
      // Emit faint dust puff near bellows seam
      if (Math.random() < 0.4) {
        spawnAirPuff(512, 476 - state.bellows * 18, 90, -18, 7, "rgba(236, 222, 192, 0.32)");
      }
    }

    // Manual vent valve or automatic relief over 88%
    let venting = false;
    if (state.isVenting && state.pressure > 1) {
      state.pressure = Math.max(0, state.pressure - 46 * dt);
      venting = true;
    }
    if (state.pressure > 88) {
      state.reliefOpen = Math.min(1, state.reliefOpen + dt * 5);
      state.pressure = Math.max(0, state.pressure - 18 * dt);
      venting = true;
      if (Math.random() < 0.14) audio.playHiss();
    } else {
      state.reliefOpen = Math.max(0, state.reliefOpen - dt * 3);
    }

    if (venting && Math.random() < 0.55) {
      spawnAirPuff(VALVE_POS.x, VALVE_POS.y - 26, (Math.random() - 0.5) * 28, -95, 9, "rgba(255, 248, 232, 0.55)");
    }

    // Natural leak & turbine consumption
    const decay = 4.2 + (state.pressure / 100) * 6.8;
    state.pressure = Math.max(0, state.pressure - decay * dt);

    // Turbine driven by pressure
    const targetVel = (state.pressure / 100) * 14.5;
    state.turbineVel += (targetVel - state.turbineVel) * Math.min(1, 2.4 * dt);
    state.turbineAngle += state.turbineVel * dt;

    // Air jet & ember sparks coming out of the nozzle into the turbine/brazier
    if (state.pressure > 12) {
      if (Math.random() < (state.pressure / 100) * 0.65) {
        spawnAirPuff(
          742,
          472,
          110 + state.pressure * 1.4,
          (Math.random() - 0.5) * 24,
          6 + (state.pressure / 100) * 6,
          "rgba(246, 235, 212, 0.25)"
        );
      }
      if (Math.random() < (state.pressure / 100) * 0.5) {
        spawnSpark(785, 476, 80 + state.pressure * 1.6);
      }
    }

    // Ambient clockwork motion
    const tickRate = 1 + (state.pressure / 100) * 0.55;
    state.pendulumAngle = Math.sin(state.time * Math.PI * tickRate) * 0.24;
    const grandAmp = 0.28 + (state.pressure / 100) * 0.14;
    state.grandPendulumAngle = Math.sin(state.time * Math.PI * 0.72 * tickRate) * grandAmp;
    state.wallClockAngle += dt * 0.22 * tickRate;
    state.lampSwing = Math.sin(state.time * 0.85) * 0.028 + (state.pressure / 100) * Math.sin(state.time * 3.2) * 0.015;

    state.tickAccum += dt * tickRate;
    if (state.tickAccum >= 0.5) {
      state.tickAccum -= 0.5;
      audio.playTick(state.tickAccum > 0.25);
    }

    // Clouds drifting outside window
    for (const c of state.clouds) {
      c.x += c.speed * dt;
      if (c.x - c.w > 780) c.x = 460 - c.w;
    }

    // Dust motes
    for (const m of state.dust) {
      const gust = (state.pressure / 100) * 16;
      m.x += (m.vx + gust) * dt;
      m.y += (m.vy + Math.sin(state.time + m.phase) * 3) * dt;
      if (m.x > VIEW_W + 10) m.x = -10;
      if (m.x < -10) m.x = VIEW_W + 10;
      if (m.y > VIEW_H + 10) m.y = -10;
      if (m.y < -10) m.y = VIEW_H + 10;
    }

    // Puffs
    for (let i = state.puffs.length - 1; i >= 0; i--) {
      const p = state.puffs[i];
      p.life += dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vx *= 0.96;
      p.vy *= 0.96;
      p.r += 22 * dt;
      if (p.life >= p.maxLife) state.puffs.splice(i, 1);
    }

    // Sparks
    for (let i = state.sparks.length - 1; i >= 0; i--) {
      const s = state.sparks[i];
      s.life += dt;
      s.x += s.vx * dt;
      s.y += s.vy * dt;
      s.vy += 180 * dt;
      if (s.life >= s.maxLife) state.sparks.splice(i, 1);
    }

    // Update player movement & physics driven by active room state
    const pl = state.player;
    const isZero = state.roomState === "zero";
    pl.inHighFriction = !isZero && pl.onGround;
    pl.inZeroFriction = isZero && pl.onGround;
    pl.frictionLabel = isZero ? "Oiled Floor" : "Soot Floor";

    const moveDir = (state.keys.right ? 1 : 0) - (state.keys.left ? 1 : 0);
    if (isZero && pl.onGround) {
      // Zero friction: preserve momentum indefinitely while sliding
      pl.vx += moveDir * 145 * dt;
      pl.vx = Math.max(-350, Math.min(350, pl.vx));
      if (Math.abs(pl.vx) > 25 && Math.random() < 0.25) {
        spawnAirPuff(pl.x - Math.sign(pl.vx) * 8, pl.groundY - 1, 0, -14, 4, "rgba(128, 198, 212, 0.42)");
      }
    } else {
      const maxSpeed = isZero ? 270 : 270 * 0.58;
      const targetVx = moveDir * maxSpeed;
      const accel = pl.onGround ? 26 : 10;
      pl.vx += (targetVx - pl.vx) * Math.min(1, accel * dt);
      if (Math.abs(pl.vx) < 4 && moveDir === 0) pl.vx = 0;

      if (pl.inHighFriction && Math.abs(pl.vx) > 25 && Math.random() < 0.35) {
        spawnAirPuff(pl.x - pl.facing * 6, pl.groundY - 2, -pl.vx * 0.15, -24, 5.5, "rgba(92, 68, 48, 0.45)");
      }
    }

    if (moveDir !== 0) pl.facing = moveDir;

    // Jump
    if (state.keys.jump && pl.onGround) {
      pl.vy = -440;
      pl.onGround = false;
      pl.squash = -0.14;
      spawnAirPuff(pl.x, pl.groundY, 0, -20, 8, "rgba(236, 222, 192, 0.3)");
    }

    // Gravity
    pl.vy += 1200 * dt;
    pl.x += pl.vx * dt;
    pl.y += pl.vy * dt;

    // Clamp to attic floor walls
    pl.x = Math.max(95, Math.min(VIEW_W - 95, pl.x));

    // Landing
    if (pl.y >= pl.groundY) {
      if (!pl.onGround) {
        pl.squash = 0.16;
        spawnAirPuff(pl.x, pl.groundY, -40, -15, 7, "rgba(236, 222, 192, 0.28)");
        spawnAirPuff(pl.x, pl.groundY, 40, -15, 7, "rgba(236, 222, 192, 0.28)");
      }
      pl.y = pl.groundY;
      pl.vy = 0;
      pl.onGround = true;
    }

    pl.squash += (0 - pl.squash) * Math.min(1, 14 * dt);

    // Walk cycle phase
    if (pl.onGround && Math.abs(pl.vx) > 15) {
      pl.walkCycle += dt * (Math.abs(pl.vx) / 28);
    } else {
      pl.walkCycle = 0;
    }

    // Check proximity to the bellows handle
    pl.nearBellows = Math.abs(pl.x - 360) < 125;

    // Update unsynchronized cuckoo weights & collision detection (Level 2)
    if (cfg.hasWeights) {
      for (const cw of state.cuckooWeights) {
        const wave = (Math.sin(state.time * cw.speed * cfg.weightSpeedMult + cw.phase) + 1) * 0.5;
        cw.y = cw.minY + wave * (cw.maxY - cw.minY);
        cw.hitCooldown = Math.max(0, cw.hitCooldown - dt);

        const dx = Math.abs(pl.x - cw.x);
        const dy = Math.abs((pl.y - 48) - cw.y);
        if (dx < 26 && dy < 46 && cw.hitCooldown <= 0 && state.invulnTimer <= 0) {
          const pushDir = pl.x < cw.x ? -1 : 1;
          pl.vx = pushDir * 250;
          pl.vy = -180;
          pl.onGround = false;
          cw.hitCooldown = 0.65;
          state.invulnTimer = 0.9;
          state.lives = Math.max(0, state.lives - 1);
          triggerShake(7, 0.25);
          audio.playClank();
          spawnAirPuff(cw.x, cw.y + 16, pushDir * 40, -25, 9, "rgba(255, 220, 180, 0.55)");

          if (state.lives <= 0) {
            showStatus("lost", "Knocked Out!", "The cuckoo weights struck the apprentice. Press R to restart.");
          }
        }
      }
    }

    // Track win hold timer & overheat loss timer
    if (bothInTarget) {
      state.holdTimer = Math.min(cfg.holdRequired, state.holdTimer + dt);
      if (state.holdTimer >= cfg.holdRequired) {
        const msg = state.level === 1
          ? "Tutorial complete! Ready for the moving cuckoo weights in Level 2?"
          : "Master Clockmaker! Both hearths held steady through the cuckoo weights.";
        showStatus("won", "Forge Balanced!", msg);
      }
    } else {
      state.holdTimer = Math.max(0, state.holdTimer - dt * 0.5);
    }

    if (anyOverheated) {
      state.overheatTimer += dt;
      if (state.overheatTimer >= 6.0) {
        showStatus("lost", "Forge Overheated!", "A hearth stayed above 860°C too long. Vent with [V] or divert with [Q].");
      }
    } else {
      state.overheatTimer = Math.max(0, state.overheatTimer - dt * 1.4);
    }

    // Update compression mechanism driving airflow from the bladders
    const comp = state.compressor;
    const prevDepth = comp.depth;
    const compTarget = comp.active ? 1 : 0;
    comp.depth += (compTarget - comp.depth) * Math.min(1, (comp.active ? 11 : 7) * dt);
    const squeezeVel = Math.max(0, (comp.depth - prevDepth) / Math.max(dt, 0.001));

    // Compressing stored bladder air generates a strong airflow surge
    const activeSurge = comp.active ? 0.55 * (state.pressure / 100) : 0;
    comp.airflow = Math.max(0, Math.min(1, comp.airflow * Math.pow(0.25, dt) + squeezeVel * 0.65 + activeSurge * dt * 4));
    state.flowOffset += dt * (45 + (state.pressure / 100) * 140 + comp.airflow * 240);

    // Extra airflow boosts both hearths and turbine briefly
    if (comp.airflow > 0.05) {
      state.turbineVel += comp.airflow * 5.5 * dt;
      for (const h of state.hearths) {
        h.temp = Math.min(h.maxTemp, h.temp + comp.airflow * 140 * dt);
      }
      if (Math.random() < comp.airflow * 0.55) {
        spawnAirPuff(742, 475, 160, (Math.random() - 0.5) * 18, 9, "rgba(255, 244, 218, 0.36)");
      }
    }

    // Update air bladder objects with elastic spring response
    for (const b of state.bladders) {
      const pulse = Math.sin(state.time * 5.2 + b.x) * 0.025 * (state.pressure / 100);
      const compFlatten = comp.depth * 0.42;
      const target = Math.max(0, Math.min(1, (state.pressure / 100) * b.elasticity + pulse - compFlatten));
      const stiffness = 16;
      const damping = 0.82;
      b.vel += (target - b.fill) * stiffness * dt;
      b.vel *= Math.pow(damping, dt * 60);
      b.fill = Math.max(0, Math.min(1.12, b.fill + b.vel));
    }

    // Update connected hearths temperature from bellows pressure & diverter routing
    const leftShare = state.diverter === "left" ? 0.85 : state.diverter === "right" ? 0.15 : 0.5;
    const rightShare = 1 - leftShare;
    const shares = [leftShare * 2, rightShare * 2];
    let anyOverheated = false;
    let bothInTarget = true;
    for (let i = 0; i < state.hearths.length; i++) {
      const h = state.hearths[i];
      const routed = shares[i];
      const heatInput = (state.pressure / 100) * 185 * h.heatRate * routed * cfg.heatMult;
      const cooling = ((h.temp - h.minTemp) / 140) * 28 * h.coolRate * cfg.coolMult;
      h.temp = Math.max(h.minTemp, Math.min(h.maxTemp, h.temp + (heatInput - cooling) * dt));

      if (h.temp < cfg.targetMin || h.temp > cfg.targetMax) bothInTarget = false;

      // Overheating condition with hysteresis (clears once cooled below 720°C)
      if (!h.overheated && h.temp >= h.overheatTemp) {
        h.overheated = true;
        audio.playHiss();
        triggerShake(5, 0.25);
      } else if (h.overheated && h.temp <= 720) {
        h.overheated = false;
      }

      if (h.overheated) {
        anyOverheated = true;
        // Emergency pressure bleed & heavy smoke
        state.pressure = Math.max(0, state.pressure - 12 * dt);
        if (Math.random() < 0.42) {
          spawnAirPuff(h.x + (Math.random() - 0.5) * 32, h.y - 165, (Math.random() - 0.5) * 30, -85, 11, "rgba(70, 50, 44, 0.55)");
        }
      }

      // Occasional hearth embers rising into chimney hood
      const heatNorm = (h.temp - h.minTemp) / (h.maxTemp - h.minTemp);
      if (Math.random() < 0.08 + heatNorm * 0.45) {
        state.sparks.push({
          x: h.x + (Math.random() - 0.5) * 44,
          y: h.y - 12,
          vx: (Math.random() - 0.5) * 26,
          vy: -55 - Math.random() * (95 + heatNorm * 80),
          r: 1.4 + Math.random() * 2,
          life: 0,
          maxLife: 0.45 + Math.random() * 0.45,
        });
      }
    }

    // Update HUD readouts & live level bars
    pressureValEl.textContent = `${Math.round(state.pressure)}%`;
    const rpm = Math.round((state.turbineVel * 60) / (Math.PI * 2));
    rpmValEl.textContent = `${rpm} RPM`;

    const h1 = state.hearths[0];
    const h2 = state.hearths[1];
    const h1Pct = Math.max(0, Math.min(100, ((h1.temp - h1.minTemp) / (h1.maxTemp - h1.minTemp)) * 100));
    const h2Pct = Math.max(0, Math.min(100, ((h2.temp - h2.minTemp) / (h2.maxTemp - h2.minTemp)) * 100));
    hearth1ValEl.textContent = h1.overheated ? `${Math.round(h1.temp)}°C!` : `${Math.round(h1.temp)}°C`;
    hearth2ValEl.textContent = h2.overheated ? `${Math.round(h2.temp)}°C!` : `${Math.round(h2.temp)}°C`;
    hearth1ValEl.style.color = h1.overheated ? "#ff6b57" : h1.temp >= h1.warnTemp ? "#ffbe6b" : "";
    hearth2ValEl.style.color = h2.overheated ? "#ff6b57" : h2.temp >= h2.warnTemp ? "#ffbe6b" : "";
    hearth1BarEl.style.width = `${h1Pct}%`;
    hearth2BarEl.style.width = `${h2Pct}%`;

    const airflowPct = Math.round(Math.max(0, Math.min(100, state.pressure * 0.65 + state.compressor.airflow * 85)));
    airflowValEl.textContent = `${airflowPct}%`;
    airflowBarEl.style.width = `${airflowPct}%`;

    livesValEl.textContent = "♥".repeat(state.lives) || "0";
    livesValEl.style.color = state.lives === 1 ? "#ff6b57" : "#f0dfbe";
    holdValEl.textContent = `${state.holdTimer.toFixed(1)}s`;
    holdBarEl.style.width = `${Math.min(100, (state.holdTimer / cfg.holdRequired) * 100)}%`;
  }

  // --- Drawing Helpers ---
  function drawGear(x, y, radius, teeth, angle, fill, stroke, holeRatio = 0.34) {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(angle);
    const outer = radius + Math.max(5, radius * 0.16);
    const inner = radius * 0.88;
    const step = (Math.PI * 2) / teeth;

    ctx.beginPath();
    for (let i = 0; i < teeth; i++) {
      const a0 = i * step;
      const a1 = a0 + step * 0.22;
      const a2 = a0 + step * 0.5;
      const a3 = a0 + step * 0.72;
      if (i === 0) ctx.moveTo(Math.cos(a0) * inner, Math.sin(a0) * inner);
      else ctx.lineTo(Math.cos(a0) * inner, Math.sin(a0) * inner);
      ctx.lineTo(Math.cos(a1) * outer, Math.sin(a1) * outer);
      ctx.lineTo(Math.cos(a2) * outer, Math.sin(a2) * outer);
      ctx.lineTo(Math.cos(a3) * inner, Math.sin(a3) * inner);
    }
    ctx.closePath();
    ctx.fillStyle = fill;
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = stroke;
    ctx.stroke();

    // Inner hub cutout
    ctx.beginPath();
    ctx.arc(0, 0, radius * holeRatio, 0, Math.PI * 2);
    ctx.fillStyle = "#2b1d14";
    ctx.fill();
    ctx.stroke();

    // Spokes
    ctx.strokeStyle = stroke;
    ctx.lineWidth = Math.max(2, radius * 0.08);
    for (let s = 0; s < 4; s++) {
      const sa = (s * Math.PI) / 2;
      ctx.beginPath();
      ctx.moveTo(Math.cos(sa) * radius * holeRatio, Math.sin(sa) * radius * holeRatio);
      ctx.lineTo(Math.cos(sa) * radius * 0.78, Math.sin(sa) * radius * 0.78);
      ctx.stroke();
    }

    ctx.restore();
  }

  function drawBackgroundAndAttic() {
    // Back plaster & warm timber wall gradient
    const wallGrad = ctx.createLinearGradient(0, 0, 0, VIEW_H);
    wallGrad.addColorStop(0, "#241811");
    wallGrad.addColorStop(0.55, "#3a271b");
    wallGrad.addColorStop(1, "#22160f");
    ctx.fillStyle = wallGrad;
    ctx.fillRect(0, 0, VIEW_W, VIEW_H);

    // Subtle vertical wainscoting planks
    ctx.strokeStyle = "rgba(18, 11, 7, 0.35)";
    ctx.lineWidth = 2;
    for (let x = 0; x < VIEW_W; x += 48) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, 560);
      ctx.stroke();
    }

    // Slanted attic ceiling walls (left & right)
    ctx.fillStyle = "#1b120d";
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(310, 0);
    ctx.lineTo(0, 290);
    ctx.closePath();
    ctx.fill();

    ctx.beginPath();
    ctx.moveTo(VIEW_W, 0);
    ctx.lineTo(VIEW_W - 310, 0);
    ctx.lineTo(VIEW_W, 290);
    ctx.closePath();
    ctx.fill();

    // Heavy wooden rafters
    ctx.strokeStyle = "#2d1d13";
    ctx.lineWidth = 28;
    ctx.beginPath();
    ctx.moveTo(-20, 305);
    ctx.lineTo(335, -15);
    ctx.moveTo(VIEW_W + 20, 305);
    ctx.lineTo(VIEW_W - 335, -15);
    ctx.stroke();

    // Floorboards
    const floorGrad = ctx.createLinearGradient(0, 560, 0, VIEW_H);
    floorGrad.addColorStop(0, "#352216");
    floorGrad.addColorStop(1, "#1e130c");
    ctx.fillStyle = floorGrad;
    ctx.fillRect(0, 560, VIEW_W, VIEW_H - 560);

    ctx.strokeStyle = "rgba(16, 9, 5, 0.55)";
    ctx.lineWidth = 2;
    for (let y = 588; y < VIEW_H; y += 30) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(VIEW_W, y);
      ctx.stroke();
    }

    // Subtle full-floor tint matching active room state
    if (state.roomState === "zero") {
      ctx.fillStyle = "rgba(84, 162, 186, 0.18)";
      ctx.fillRect(0, 560, VIEW_W, VIEW_H - 560);
    } else {
      ctx.fillStyle = "rgba(28, 16, 8, 0.16)";
      ctx.fillRect(0, 560, VIEW_W, VIEW_H - 560);
    }

    // High-friction floor patches (soot/ash & sawdust)
    for (const z of state.frictionZones) {
      const w = z.x2 - z.x1;
      const cx = z.x1 + w * 0.5;
      ctx.fillStyle = z.color;
      ctx.beginPath();
      ctx.ellipse(cx, 628, w * 0.52, 22, 0, 0, Math.PI * 2);
      ctx.fill();

      // Textured specks
      ctx.fillStyle = z.grain;
      for (let i = 0; i < 14; i++) {
        const sx = z.x1 + 14 + ((i * 29) % (w - 28));
        const sy = 618 + ((i * 17) % 20);
        ctx.beginPath();
        ctx.arc(sx, sy, 2 + (i % 2), 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  function drawRoseWindow() {
    const cx = 640;
    const cy = 205;
    const r = 112;

    // Twilight sky clipped inside circle
    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.clip();

    const skyGrad = ctx.createLinearGradient(cx, cy - r, cx, cy + r);
    skyGrad.addColorStop(0, "#232a47");
    skyGrad.addColorStop(0.55, "#6b4754");
    skyGrad.addColorStop(1, "#d98c4a");
    ctx.fillStyle = skyGrad;
    ctx.fillRect(cx - r, cy - r, r * 2, r * 2);

    // Moon
    ctx.fillStyle = "rgba(255, 240, 200, 0.85)";
    ctx.beginPath();
    ctx.arc(cx + 42, cy - 42, 18, 0, Math.PI * 2);
    ctx.fill();

    // Drifting clouds
    ctx.fillStyle = "rgba(255, 205, 160, 0.2)";
    for (const c of state.clouds) {
      ctx.beginPath();
      ctx.ellipse(c.x, c.y, c.w * 0.5, c.h * 0.5, 0, 0, Math.PI * 2);
      ctx.fill();
    }

    // Window mullions
    ctx.strokeStyle = "#2b1c12";
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.moveTo(cx - r, cy);
    ctx.lineTo(cx + r, cy);
    ctx.moveTo(cx, cy - r);
    ctx.lineTo(cx, cy + r);
    ctx.stroke();

    ctx.lineWidth = 3.5;
    ctx.beginPath();
    ctx.arc(cx, cy, r * 0.56, 0, Math.PI * 2);
    ctx.stroke();

    ctx.restore();

    // Outer wooden/brass frame
    ctx.strokeStyle = "#4d3320";
    ctx.lineWidth = 14;
    ctx.beginPath();
    ctx.arc(cx, cy, r + 4, 0, Math.PI * 2);
    ctx.stroke();

    ctx.strokeStyle = "#8a622a";
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.arc(cx, cy, r - 2, 0, Math.PI * 2);
    ctx.stroke();

    // Volumetric light beam falling across the workbench
    ctx.save();
    const beamGrad = ctx.createLinearGradient(cx, cy, cx + 140, 620);
    beamGrad.addColorStop(0, "rgba(255, 206, 132, 0.16)");
    beamGrad.addColorStop(0.65, "rgba(255, 196, 118, 0.06)");
    beamGrad.addColorStop(1, "rgba(255, 196, 118, 0)");
    ctx.fillStyle = beamGrad;
    ctx.beginPath();
    ctx.moveTo(cx - 88, cy + 40);
    ctx.lineTo(cx + 95, cy - 35);
    ctx.lineTo(980, 640);
    ctx.lineTo(410, 640);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  function drawShelvesAndWallClock() {
    // Left wall shelf
    const shelfY1 = 290;
    ctx.fillStyle = "#3f2818";
    ctx.fillRect(92, shelfY1, 210, 14);
    ctx.fillStyle = "#2b1a10";
    ctx.fillRect(110, shelfY1 + 14, 12, 24);
    ctx.fillRect(272, shelfY1 + 14, 12, 24);

    // Bottles & brass jar on left shelf
    ctx.fillStyle = "rgba(180, 210, 200, 0.25)";
    ctx.strokeStyle = "rgba(220, 235, 225, 0.4)";
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.roundRect(126, shelfY1 - 44, 28, 44, 6);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = "#9b6d2d";
    ctx.fillRect(172, shelfY1 - 30, 36, 30);
    ctx.fillStyle = "#c99746";
    ctx.fillRect(169, shelfY1 - 35, 42, 6);

    // Small decorative gear leaning on shelf
    drawGear(254, shelfY1 - 24, 22, 10, state.time * 0.2, "#8f6528", "#4d3312");

    // Right wall pendulum clock
    const clkX = 1045;
    const clkY = 235;
    ctx.fillStyle = "#3b2416";
    ctx.strokeStyle = "#8a622a";
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.roundRect(clkX - 42, clkY - 56, 84, 165, 10);
    ctx.fill();
    ctx.stroke();

    // Clock face
    ctx.fillStyle = "#ecdab5";
    ctx.beginPath();
    ctx.arc(clkX, clkY - 10, 31, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = "#5c3d15";
    ctx.lineWidth = 2.5;
    ctx.stroke();

    // Clock hands
    ctx.save();
    ctx.translate(clkX, clkY - 10);
    ctx.strokeStyle = "#24160e";
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(Math.sin(state.wallClockAngle * 0.25) * 14, -Math.cos(state.wallClockAngle * 0.25) * 14);
    ctx.stroke();
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(Math.sin(state.wallClockAngle * 3) * 21, -Math.cos(state.wallClockAngle * 3) * 21);
    ctx.stroke();
    ctx.restore();

    // Swinging pendulum
    ctx.save();
    ctx.translate(clkX, clkY + 26);
    ctx.rotate(state.pendulumAngle);
    ctx.strokeStyle = "#b8893c";
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(0, 56);
    ctx.stroke();
    ctx.fillStyle = "#e0b660";
    ctx.beginPath();
    ctx.arc(0, 58, 10, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // Decorative background gears behind bench
    drawGear(910, 360, 44, 14, state.turbineAngle * 0.25, "#6b4c1f", "#33220c");
    drawGear(966, 398, 28, 10, -state.turbineAngle * 0.39, "#7d5924", "#33220c");
  }

  function drawGrandPendulum() {
    const px = 420;
    const py = 0;
    const len = 265;
    const ang = state.grandPendulumAngle;

    ctx.save();
    ctx.translate(px, py);

    // Subtle dashed motion arc
    ctx.strokeStyle = "rgba(231, 194, 120, 0.16)";
    ctx.lineWidth = 1.5;
    ctx.setLineDash([4, 6]);
    ctx.beginPath();
    ctx.arc(0, 0, len, Math.PI * 0.5 - 0.36, Math.PI * 0.5 + 0.36);
    ctx.stroke();
    ctx.setLineDash([]);

    // Escapement bracket
    ctx.fillStyle = "#4d3312";
    ctx.strokeStyle = "#c99746";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(0, 12, 11, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Swinging rod & ornate brass bob
    ctx.rotate(ang);
    ctx.strokeStyle = "#9c702d";
    ctx.lineWidth = 3.5;
    ctx.beginPath();
    ctx.moveTo(0, 12);
    ctx.lineTo(0, len);
    ctx.stroke();

    // Glow at peak of swing
    const peak = Math.min(1, Math.abs(ang) / 0.3);
    if (peak > 0.72) {
      const g = ctx.createRadialGradient(0, len, 4, 0, len, 38);
      g.addColorStop(0, `rgba(255, 224, 148, ${(peak - 0.72) * 1.4})`);
      g.addColorStop(1, "rgba(255, 200, 100, 0)");
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(0, len, 38, 0, Math.PI * 2);
      ctx.fill();
    }

    // Brass bob disc
    const bobGrad = ctx.createRadialGradient(-7, len - 7, 3, 0, len, 24);
    bobGrad.addColorStop(0, "#f5d78d");
    bobGrad.addColorStop(0.65, "#c99746");
    bobGrad.addColorStop(1, "#6b4818");
    ctx.fillStyle = bobGrad;
    ctx.strokeStyle = "#3c260c";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(0, len, 22, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Inner engraved ring
    ctx.strokeStyle = "rgba(60, 38, 12, 0.45)";
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(0, len, 13, 0, Math.PI * 2);
    ctx.stroke();

    ctx.restore();
  }

  function drawHangingLamp() {
    ctx.save();
    ctx.translate(640, 0);
    ctx.rotate(state.lampSwing);

    // Cord
    ctx.strokeStyle = "#140e0a";
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(0, 96);
    ctx.stroke();

    // Shade
    ctx.fillStyle = "#3f2b18";
    ctx.strokeStyle = "#b58538";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(-14, 96);
    ctx.lineTo(14, 96);
    ctx.lineTo(36, 122);
    ctx.lineTo(-36, 122);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Bulb glow
    const glow = ctx.createRadialGradient(0, 126, 2, 0, 126, 190);
    glow.addColorStop(0, "rgba(255, 224, 140, 0.85)");
    glow.addColorStop(0.18, "rgba(255, 192, 92, 0.28)");
    glow.addColorStop(1, "rgba(255, 180, 70, 0)");
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(0, 126, 190, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = "#fff1b8";
    ctx.beginPath();
    ctx.arc(0, 124, 7, 0, Math.PI * 2);
    ctx.fill();

    ctx.restore();
  }

  function drawWorkbench() {
    // Legs
    ctx.fillStyle = "#2b1b11";
    ctx.fillRect(190, 520, 34, 150);
    ctx.fillRect(1056, 520, 34, 150);

    // Lower crossbar
    ctx.fillStyle = "#24170e";
    ctx.fillRect(190, 622, 900, 18);

    // Bench front apron
    ctx.fillStyle = "#3f2818";
    ctx.fillRect(160, 520, 960, 42);
    ctx.strokeStyle = "#1c110a";
    ctx.lineWidth = 2;
    ctx.strokeRect(160, 520, 960, 42);

    // Benchtop surface
    const topGrad = ctx.createLinearGradient(0, 488, 0, 522);
    topGrad.addColorStop(0, "#6c482b");
    topGrad.addColorStop(1, "#4a301c");
    ctx.fillStyle = topGrad;
    ctx.beginPath();
    ctx.moveTo(135, 520);
    ctx.lineTo(190, 486);
    ctx.lineTo(1090, 486);
    ctx.lineTo(1145, 520);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = "#24160d";
    ctx.lineWidth = 2;
    ctx.stroke();

    // Oil can prop on left side of bench
    ctx.fillStyle = "#9e6f2c";
    ctx.beginPath();
    ctx.roundRect(218, 468, 28, 28, 5);
    ctx.fill();
    ctx.strokeStyle = "#4d3210";
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(232, 468);
    ctx.lineTo(256, 444);
    ctx.stroke();
  }

  function drawAirBladders() {
    for (const b of state.bladders) {
      const rx = b.baseRx * (0.82 + b.fill * 0.42);
      const ry = b.baseRy * (0.72 + b.fill * 0.56);
      const cx = b.x;
      const cy = b.y - (b.fill * 6);

      // Vertical brass feed stem connecting bladder to copper pipe
      ctx.fillStyle = "#8f5129";
      ctx.fillRect(cx - 5, cy + ry - 4, 10, 48);
      ctx.fillStyle = "#c99746";
      ctx.fillRect(cx - 8, cy + ry - 2, 16, 6);

      // Soft shadow beneath bladder
      ctx.fillStyle = "rgba(18, 10, 6, 0.35)";
      ctx.beginPath();
      ctx.ellipse(cx, cy + ry + 3, rx * 0.85, 5, 0, 0, Math.PI * 2);
      ctx.fill();

      // Main stitched leather air bladder body
      const grad = ctx.createRadialGradient(cx - rx * 0.25, cy - ry * 0.3, 4, cx, cy, Math.max(rx, ry) * 1.15);
      grad.addColorStop(0, b.fill > 0.82 ? "#c46d42" : "#9c5e3a");
      grad.addColorStop(0.65, "#6b3c25");
      grad.addColorStop(1, "#3b1f13");

      ctx.fillStyle = grad;
      ctx.strokeStyle = "#221109";
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      // Brass tension strap across the belly
      ctx.strokeStyle = b.fill > 0.85 ? "#e65b41" : "#c99746";
      ctx.lineWidth = 2.8;
      ctx.beginPath();
      ctx.ellipse(cx, cy, rx * 0.96, ry * 0.28, 0, 0, Math.PI);
      ctx.stroke();

      // Brass top cap rivet
      ctx.fillStyle = "#e0b660";
      ctx.beginPath();
      ctx.arc(cx, cy - ry + 2, 4, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  function drawCompressionMechanism() {
    const comp = state.compressor;
    const yokeY = 368 + comp.depth * 36;

    // Brass overhead gantry frame behind bladders
    ctx.strokeStyle = "#7a5624";
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.moveTo(526, 470);
    ctx.lineTo(526, 356);
    ctx.lineTo(754, 356);
    ctx.lineTo(754, 470);
    ctx.stroke();

    // Moving compression yoke bar
    ctx.fillStyle = comp.active ? "#d9a44a" : "#a87932";
    ctx.strokeStyle = "#3c260e";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(542, yokeY - 6, 196, 12, 4);
    ctx.fill();
    ctx.stroke();

    // Plunger rods & compression pads pressing each bladder
    for (const b of state.bladders) {
      ctx.strokeStyle = "#c99746";
      ctx.lineWidth = 5;
      ctx.beginPath();
      ctx.moveTo(b.x, 356);
      ctx.lineTo(b.x, yokeY + 26);
      ctx.stroke();

      // Coiled spring around rod
      ctx.strokeStyle = "#5c4221";
      ctx.lineWidth = 2;
      ctx.beginPath();
      const coils = 5;
      const top = 358;
      const bot = yokeY - 4;
      for (let i = 0; i <= coils; i++) {
        const y = top + ((bot - top) * i) / coils;
        const x = b.x + (i % 2 === 0 ? -7 : 7);
        if (i === 0) ctx.moveTo(b.x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();

      // Round brass footplate pressing bladder top
      ctx.fillStyle = "#c99746";
      ctx.strokeStyle = "#3c260e";
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.roundRect(b.x - 16, yokeY + 24, 32, 7, 3);
      ctx.fill();
      ctx.stroke();
    }

    // Animated airflow pulses moving through the copper feed ducts
    const flowStrength = Math.max(state.pressure / 100, comp.airflow);
    if (flowStrength > 0.06) {
      ctx.save();
      ctx.fillStyle = `rgba(255, 240, 200, ${0.35 + flowStrength * 0.55})`;
      const spacing = 58;
      const offset = state.flowOffset % spacing;
      // Left duct stream (575 -> 190)
      for (let x = 575 - offset; x >= 195; x -= spacing) {
        ctx.beginPath();
        ctx.arc(x, 535, 3 + flowStrength * 2, 0, Math.PI * 2);
        ctx.fill();
      }
      // Right duct stream (705 -> 1090)
      for (let x = 705 + offset; x <= 1085; x += spacing) {
        ctx.beginPath();
        ctx.arc(x, 535, 3 + flowStrength * 2, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }
  }

  function drawBellowsMachine() {
    const squeeze = state.bellows; // 0 open .. 1 closed
    const baseY = 496;
    const pivotX = 520;
    const topBackY = 358 + squeeze * 88;
    const backX = 320;

    // Wooden stand beneath bellows
    ctx.fillStyle = "#3a2415";
    ctx.fillRect(318, 494, 210, 14);

    // Pleated leather accordion body
    const folds = 5;
    const grad = ctx.createLinearGradient(backX, topBackY, backX, baseY);
    grad.addColorStop(0, "#5c3322");
    grad.addColorStop(0.5, "#78452e");
    grad.addColorStop(1, "#3e2216");
    ctx.fillStyle = grad;
    ctx.strokeStyle = "#24120b";
    ctx.lineWidth = 2.5;

    ctx.beginPath();
    ctx.moveTo(backX, baseY);
    ctx.lineTo(pivotX, baseY);
    ctx.lineTo(pivotX, 468);
    ctx.lineTo(backX, topBackY);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Draw horizontal leather pleats
    ctx.strokeStyle = "rgba(28, 14, 9, 0.72)";
    ctx.lineWidth = 2;
    for (let i = 1; i < folds; i++) {
      const t = i / folds;
      const ly = topBackY + (baseY - topBackY) * t;
      const ry = 468 + (baseY - 468) * t;
      ctx.beginPath();
      ctx.moveTo(backX + (i % 2 === 0 ? 6 : -4), ly);
      ctx.lineTo(pivotX, ry);
      ctx.stroke();
    }

    // Bottom wooden paddle
    ctx.fillStyle = "#6e4424";
    ctx.strokeStyle = "#24140a";
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.roundRect(backX - 18, baseY - 6, pivotX - backX + 24, 15, 4);
    ctx.fill();
    ctx.stroke();

    // Top wooden paddle (rotates down as squeezed)
    ctx.save();
    ctx.translate(pivotX, 472);
    const angle = Math.atan2(topBackY - 472, backX - pivotX);
    ctx.rotate(angle - Math.PI);
    ctx.fillStyle = "#8a562d";
    ctx.strokeStyle = "#24140a";
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.roundRect(-222, -10, 232, 16, 4);
    ctx.fill();
    ctx.stroke();

    // Brass handle on top paddle
    ctx.fillStyle = "#d4a44d";
    ctx.strokeStyle = "#4d3210";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(-258, -14, 42, 22, 10);
    ctx.fill();
    ctx.stroke();

    // Rivets
    ctx.fillStyle = "#e0b765";
    for (let rx = -195; rx <= -25; rx += 42) {
      ctx.beginPath();
      ctx.arc(rx, -2, 3, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();

    // Brass nozzle collar
    ctx.fillStyle = "#c99746";
    ctx.strokeStyle = "#4a3010";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(pivotX - 4, 460, 28, 30, 4);
    ctx.fill();
    ctx.stroke();

    // Copper air pipe running to manifold & turbine
    ctx.strokeStyle = "#8f5129";
    ctx.lineWidth = 18;
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.moveTo(544, 475);
    ctx.lineTo(732, 475);
    ctx.stroke();

    ctx.strokeStyle = "#d08750";
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.moveTo(544, 471);
    ctx.lineTo(732, 471);
    ctx.stroke();

    // Pressure gauge riser & dial
    ctx.fillStyle = "#b5763a";
    ctx.fillRect(600, 412, 10, 62);

    const gx = 605;
    const gy = 392;
    const gr = 34;
    ctx.fillStyle = "#3a250e";
    ctx.beginPath();
    ctx.arc(gx, gy, gr + 5, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = "#c99746";
    ctx.beginPath();
    ctx.arc(gx, gy, gr + 2, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = "#f2e4c4";
    ctx.beginPath();
    ctx.arc(gx, gy, gr - 4, 0, Math.PI * 2);
    ctx.fill();

    // Danger arc on gauge
    ctx.strokeStyle = "#c0392b";
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.arc(gx, gy, gr - 10, -Math.PI * 0.25, Math.PI * 0.18);
    ctx.stroke();

    // Gauge needle
    const needleAng = Math.PI * 0.78 + (state.pressure / 100) * Math.PI * 1.44;
    ctx.save();
    ctx.translate(gx, gy);
    ctx.rotate(needleAng);
    ctx.strokeStyle = "#2b160d";
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.moveTo(-6, 0);
    ctx.lineTo(gr - 10, 0);
    ctx.stroke();
    ctx.fillStyle = "#c99746";
    ctx.beginPath();
    ctx.arc(0, 0, 4.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // Manual vent / relief valve knob
    const vx = VALVE_POS.x;
    const vy = VALVE_POS.y;
    ctx.fillStyle = "#8f5129";
    ctx.fillRect(vx - 6, vy - 18, 12, 30);
    ctx.fillStyle = state.isVenting || state.reliefOpen > 0.2 ? "#e65b41" : "#d9a44a";
    ctx.strokeStyle = "#45290d";
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.arc(vx, vy - 20, 11, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Brass nozzle tip pointing at turbine wheel
    ctx.fillStyle = "#d4a44d";
    ctx.strokeStyle = "#4d3210";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(726, 464);
    ctx.lineTo(752, 470);
    ctx.lineTo(752, 480);
    ctx.lineTo(726, 486);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Turbine wheel & interlocking gear assembly
    ctx.fillStyle = "#2d1d12";
    ctx.fillRect(798, 434, 24, 66);

    drawGear(810, 424, 52, 12, state.turbineAngle, "#c49343", "#4a3010", 0.28);
    drawGear(888, 460, 34, 10, -state.turbineAngle * 1.2 + 0.3, "#9c702d", "#3d260c", 0.3);

    // Subtle ember brazier glow right beside the turbine
    const emberIntensity = 0.28 + (state.pressure / 100) * 0.72;
    const emberGlow = ctx.createRadialGradient(788, 480, 4, 788, 480, 62 + emberIntensity * 45);
    emberGlow.addColorStop(0, `rgba(255, 160, 64, ${0.42 * emberIntensity})`);
    emberGlow.addColorStop(0.5, `rgba(220, 88, 32, ${0.18 * emberIntensity})`);
    emberGlow.addColorStop(1, "rgba(220, 88, 32, 0)");
    ctx.fillStyle = emberGlow;
    ctx.beginPath();
    ctx.arc(788, 480, 62 + emberIntensity * 45, 0, Math.PI * 2);
    ctx.fill();
  }

  function drawPlayer() {
    const pl = state.player;
    const isMoving = pl.onGround && Math.abs(pl.vx) > 15;
    const swing = isMoving ? Math.sin(pl.walkCycle) : 0;
    const bob = isMoving ? Math.abs(Math.sin(pl.walkCycle)) * 4.5 : Math.sin(state.time * 2.4) * 1.4;

    // Ground contact shadow (shrinks slightly when jumping)
    const heightAboveFloor = Math.max(0, pl.groundY - pl.y);
    const shadowScale = Math.max(0.45, 1 - heightAboveFloor / 260);
    ctx.fillStyle = `rgba(12, 7, 4, ${0.42 * shadowScale})`;
    ctx.beginPath();
    ctx.ellipse(pl.x, pl.groundY + 4, 24 * shadowScale, 7 * shadowScale, 0, 0, Math.PI * 2);
    ctx.fill();

    // Diegetic indicator when trudging through high friction or gliding on zero friction
    if (pl.inHighFriction || pl.inZeroFriction) {
      ctx.save();
      ctx.translate(pl.x, pl.y - 124);
      ctx.fillStyle = "rgba(36, 22, 14, 0.88)";
      ctx.strokeStyle = pl.inZeroFriction ? "#7cc8d6" : "#c99746";
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.roundRect(-64, -11, 128, 20, 4);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = pl.inZeroFriction ? "#b5e9f2" : "#f2cf88";
      ctx.font = "bold 10px Georgia, serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      const prefix = pl.inZeroFriction ? "Zero Friction" : "High Friction";
      ctx.fillText(`${prefix} · ${pl.frictionLabel}`, 0, -1);
      ctx.restore();
    }

    // Diegetic prompt when standing near the bellows
    if (pl.nearBellows && !state.isPumping) {
      ctx.save();
      ctx.translate(345, 322 + Math.sin(state.time * 3.5) * 3);
      ctx.fillStyle = "rgba(34, 22, 14, 0.88)";
      ctx.strokeStyle = "#c99746";
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.roundRect(-48, -14, 96, 26, 5);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = "#f0dfbe";
      ctx.font = "bold 12px Georgia, serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText("[E] Pump", 0, -1);
      ctx.restore();
    }

    ctx.save();
    ctx.translate(pl.x, pl.y);
    if (state.invulnTimer > 0 && Math.floor(state.time * 16) % 2 === 0) {
      ctx.globalAlpha = 0.45;
    }
    ctx.scale(pl.facing * (1 + pl.squash), 1 - pl.squash);

    // Back leg
    ctx.save();
    ctx.translate(-5, -34 - bob * 0.4);
    ctx.rotate(-swing * 0.45);
    ctx.fillStyle = "#2b1d15";
    ctx.beginPath();
    ctx.roundRect(-6, 0, 12, 32, 4);
    ctx.fill();
    ctx.fillStyle = "#1c120c";
    ctx.beginPath();
    ctx.roundRect(-6, 26, 17, 10, 4);
    ctx.fill();
    ctx.restore();

    // Front leg
    ctx.save();
    ctx.translate(5, -34 - bob * 0.4);
    ctx.rotate(swing * 0.45);
    ctx.fillStyle = "#3a271c";
    ctx.beginPath();
    ctx.roundRect(-6, 0, 12, 32, 4);
    ctx.fill();
    ctx.fillStyle = "#24160e";
    ctx.beginPath();
    ctx.roundRect(-6, 26, 17, 10, 4);
    ctx.fill();
    ctx.restore();

    // Torso (waistcoat + leather clockmaker apron)
    const torsoY = -74 - bob;
    ctx.fillStyle = "#5c4028";
    ctx.strokeStyle = "#22140c";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(-16, torsoY, 32, 44, 8);
    ctx.fill();
    ctx.stroke();

    // Apron front
    ctx.fillStyle = "#8a5330";
    ctx.beginPath();
    ctx.roundRect(-11, torsoY + 10, 24, 34, 4);
    ctx.fill();
    ctx.stroke();

    // Apron brass pocket & strap
    ctx.fillStyle = "#c99746";
    ctx.fillRect(-10, torsoY + 18, 22, 3);
    ctx.fillRect(2, torsoY + 26, 8, 8);

    // Front arm
    ctx.save();
    ctx.translate(6, torsoY + 10);
    const armAngle = state.isPumping && pl.nearBellows ? -0.65 + state.bellows * 0.9 : -swing * 0.5;
    ctx.rotate(armAngle);
    ctx.fillStyle = "#d9c5a0";
    ctx.strokeStyle = "#22140c";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(-5, 0, 10, 28, 5);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = "#e8be96";
    ctx.beginPath();
    ctx.arc(0, 28, 5.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // Head
    const headY = torsoY - 18;
    ctx.fillStyle = "#e8be96";
    ctx.strokeStyle = "#24150d";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(0, headY, 17, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Eye
    ctx.fillStyle = "#1d130e";
    ctx.beginPath();
    ctx.arc(7, headY - 1, 2.4, 0, Math.PI * 2);
    ctx.fill();

    // Cap
    ctx.fillStyle = "#3c2a1e";
    ctx.beginPath();
    ctx.arc(-1, headY - 5, 17.5, Math.PI, 0);
    ctx.lineTo(22, headY - 4);
    ctx.lineTo(-16, headY - 4);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Brass goggles perched on cap
    ctx.strokeStyle = "#8a622a";
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(-12, headY - 12);
    ctx.lineTo(11, headY - 12);
    ctx.stroke();
    ctx.fillStyle = "#c99746";
    ctx.beginPath();
    ctx.arc(5, headY - 12, 6, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#8cc2c9";
    ctx.beginPath();
    ctx.arc(5, headY - 12, 3.6, 0, Math.PI * 2);
    ctx.fill();

    ctx.restore();
  }

  function drawConnectedHearths() {
    // Copper air-feed duct connecting the bellows manifold to both hearths
    const pipeGlow = state.pressure / 100;
    const leftActive = state.diverter === "both" || state.diverter === "left";
    const rightActive = state.diverter === "both" || state.diverter === "right";
    ctx.save();
    ctx.strokeStyle = "#6e3e1e";
    ctx.lineWidth = 14;
    ctx.lineJoin = "round";
    ctx.lineCap = "round";
    ctx.beginPath();
    // From manifold riser up & across to Left Hearth
    ctx.moveTo(575, 475);
    ctx.lineTo(575, 535);
    ctx.lineTo(190, 535);
    ctx.lineTo(190, 492);
    // From manifold right & across to Right Hearth
    ctx.moveTo(705, 475);
    ctx.lineTo(705, 535);
    ctx.lineTo(1090, 535);
    ctx.lineTo(1090, 492);
    ctx.stroke();

    // Left duct highlight
    ctx.strokeStyle = leftActive && pipeGlow > 0.1
      ? `rgba(248, 178, 102, ${0.5 + pipeGlow * 0.45})`
      : "rgba(180, 120, 74, 0.35)";
    ctx.lineWidth = leftActive ? 5 : 3;
    ctx.beginPath();
    ctx.moveTo(575, 475);
    ctx.lineTo(575, 532);
    ctx.lineTo(190, 532);
    ctx.lineTo(190, 492);
    ctx.stroke();

    // Right duct highlight
    ctx.strokeStyle = rightActive && pipeGlow > 0.1
      ? `rgba(248, 178, 102, ${0.5 + pipeGlow * 0.45})`
      : "rgba(180, 120, 74, 0.35)";
    ctx.lineWidth = rightActive ? 5 : 3;
    ctx.beginPath();
    ctx.moveTo(705, 475);
    ctx.lineTo(705, 532);
    ctx.lineTo(1090, 532);
    ctx.lineTo(1090, 492);
    ctx.stroke();

    // Brass Diverter Damper Valve at center junction
    const dx = 640;
    const dy = 535;
    ctx.fillStyle = "#5c3d16";
    ctx.strokeStyle = "#c99746";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(dx, dy, 14, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    ctx.save();
    ctx.translate(dx, dy);
    const leverAng = state.diverter === "left" ? -Math.PI * 0.45 : state.diverter === "right" ? Math.PI * 0.45 : 0;
    ctx.rotate(leverAng);
    ctx.strokeStyle = "#f2d28a";
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(0, -18);
    ctx.stroke();
    ctx.fillStyle = "#e0b660";
    ctx.beginPath();
    ctx.arc(0, -18, 4.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
    ctx.restore();

    for (const h of state.hearths) {
      const heatNorm = Math.max(0, Math.min(1, (h.temp - h.minTemp) / (h.maxTemp - h.minTemp)));
      const flicker = Math.sin(state.time * 11 + h.x) * 0.08 + Math.sin(state.time * 23) * 0.04;
      const glowStrength = Math.max(0.18, heatNorm + flicker);

      // Warm radial firelight onto the wall behind the hearth
      const fireLight = ctx.createRadialGradient(h.x, h.y - 26, 8, h.x, h.y - 26, 135 + heatNorm * 75);
      fireLight.addColorStop(0, `rgba(255, 165, 65, ${0.42 * glowStrength})`);
      fireLight.addColorStop(0.5, `rgba(220, 82, 28, ${0.18 * glowStrength})`);
      fireLight.addColorStop(1, "rgba(220, 82, 28, 0)");
      ctx.fillStyle = fireLight;
      ctx.beginPath();
      ctx.arc(h.x, h.y - 26, 135 + heatNorm * 75, 0, Math.PI * 2);
      ctx.fill();

      // Stone & brick forge base + chimney hood
      ctx.fillStyle = "#3a2c24";
      ctx.strokeStyle = "#1b120d";
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.roundRect(h.x - 56, h.y - 84, 112, 86, 6);
      ctx.fill();
      ctx.stroke();

      // Tapered chimney flue
      ctx.fillStyle = "#2d211b";
      ctx.beginPath();
      ctx.moveTo(h.x - 46, h.y - 84);
      ctx.lineTo(h.x + 46, h.y - 84);
      ctx.lineTo(h.x + 28, h.y - 165);
      ctx.lineTo(h.x - 28, h.y - 165);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      // Arched firebox opening
      ctx.fillStyle = "#160d09";
      ctx.beginPath();
      ctx.arc(h.x, h.y - 36, 36, Math.PI, 0);
      ctx.lineTo(h.x + 36, h.y - 4);
      ctx.lineTo(h.x - 36, h.y - 4);
      ctx.closePath();
      ctx.fill();

      // Glowing coal bed
      ctx.fillStyle = heatNorm > 0.35 ? "#d95b1e" : "#5e2514";
      ctx.beginPath();
      ctx.ellipse(h.x, h.y - 8, 30, 8, 0, 0, Math.PI * 2);
      ctx.fill();

      // Dynamic flames scaled by temperature
      const flameH = 18 + heatNorm * 42 + Math.sin(state.time * 14 + h.x) * 5;
      const outerFlame = ctx.createLinearGradient(h.x, h.y - 8, h.x, h.y - 8 - flameH);
      outerFlame.addColorStop(0, "rgba(255, 92, 24, 0.95)");
      outerFlame.addColorStop(0.6, "rgba(255, 178, 56, 0.85)");
      outerFlame.addColorStop(1, "rgba(255, 240, 160, 0)");
      ctx.fillStyle = outerFlame;
      ctx.beginPath();
      ctx.moveTo(h.x - 24, h.y - 8);
      ctx.quadraticCurveTo(h.x - 16, h.y - 12 - flameH * 0.65, h.x, h.y - 10 - flameH);
      ctx.quadraticCurveTo(h.x + 16, h.y - 12 - flameH * 0.65, h.x + 24, h.y - 8);
      ctx.closePath();
      ctx.fill();

      // Iron grate bar across bottom
      ctx.strokeStyle = "#5c493c";
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(h.x - 38, h.y - 4);
      ctx.lineTo(h.x + 38, h.y - 4);
      ctx.stroke();

      // Brass nameplate above arch
      ctx.fillStyle = "#5c3d16";
      ctx.strokeStyle = "#c99746";
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.roundRect(h.x - 34, h.y - 106, 68, 18, 3);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = "#f2dfb8";
      ctx.font = "bold 10px Georgia, serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(`HEARTH ${h.id}`, h.x, h.y - 97);

      // Vertical Brass & Glass Forge Temperature Indicator beside each hearth
      const tx = h.id === "I" ? h.x + 70 : h.x - 70;
      const tyTop = h.y - 126;
      const tHeight = 96;

      // Brass housing
      ctx.fillStyle = "#3c2712";
      ctx.strokeStyle = "#c99746";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.roundRect(tx - 9, tyTop, 18, tHeight, 8);
      ctx.fill();
      ctx.stroke();

      // Optimal zone marker band (gold)
      ctx.fillStyle = "rgba(231, 194, 120, 0.28)";
      ctx.fillRect(tx - 6, tyTop + tHeight * 0.24, 12, tHeight * 0.26);

      // Glowing temperature column
      const fillH = Math.max(8, heatNorm * (tHeight - 14));
      const barColor = heatNorm > 0.78 ? "#ff4e32" : heatNorm > 0.42 ? "#ffaa33" : "#d96a2b";
      ctx.fillStyle = barColor;
      ctx.beginPath();
      ctx.roundRect(tx - 4.5, tyTop + tHeight - 7 - fillH, 9, fillH, 4);
      ctx.fill();

      // Numeric readout plaque directly above thermometer
      ctx.fillStyle = "rgba(30, 19, 12, 0.9)";
      ctx.strokeStyle = "#c99746";
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.roundRect(tx - 24, tyTop - 24, 48, 18, 4);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = h.overheated ? "#ff6b57" : heatNorm > 0.78 ? "#ff9e82" : "#f5e3be";
      ctx.font = "bold 10px ui-monospace, monospace";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(`${Math.round(h.temp)}°`, tx, tyTop - 15);

      if (h.overheated) {
        ctx.save();
        ctx.fillStyle = Math.sin(state.time * 12) > 0 ? "#ff523b" : "#ffb09c";
        ctx.font = "bold 11px Georgia, serif";
        ctx.fillText("OVERHEAT!", h.x, h.y - 182);
        ctx.restore();
      }
    }
  }

  function drawParticles() {
    // Floating dust motes
    for (const m of state.dust) {
      ctx.fillStyle = `rgba(255, 232, 184, ${m.alpha})`;
      ctx.beginPath();
      ctx.arc(m.x, m.y, m.r, 0, Math.PI * 2);
      ctx.fill();
    }

    // Air & steam puffs
    for (const p of state.puffs) {
      const a = 1 - p.life / p.maxLife;
      ctx.save();
      ctx.globalAlpha = a * 0.75;
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // Sparks
    for (const s of state.sparks) {
      const a = 1 - s.life / s.maxLife;
      ctx.fillStyle = `rgba(255, 204, 96, ${a})`;
      ctx.beginPath();
      ctx.arc(s.x, s.y, s.r * a + 0.6, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  function drawCuckooWeights() {
    if (!LEVELS[state.level].hasWeights) return;
    for (const cw of state.cuckooWeights) {
      // Brass hanging chain from ceiling
      ctx.save();
      ctx.strokeStyle = "#8f6729";
      ctx.lineWidth = 2.5;
      ctx.setLineDash([4, 3]);
      ctx.beginPath();
      ctx.moveTo(cw.x, 0);
      ctx.lineTo(cw.x, cw.y - 22);
      ctx.stroke();
      ctx.setLineDash([]);

      // Chain ring
      ctx.strokeStyle = "#c99746";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(cw.x, cw.y - 22, 5, 0, Math.PI * 2);
      ctx.stroke();

      // Ornate pinecone iron cuckoo weight
      const grad = ctx.createRadialGradient(cw.x - 5, cw.y - 4, 3, cw.x, cw.y, 24);
      grad.addColorStop(0, "#695c54");
      grad.addColorStop(0.6, "#3a302b");
      grad.addColorStop(1, "#1b1411");
      ctx.fillStyle = grad;
      ctx.strokeStyle = "#140f0c";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.ellipse(cw.x, cw.y, 13, 24, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      // Subtle brass scale ridges
      ctx.strokeStyle = "rgba(201, 151, 70, 0.45)";
      ctx.lineWidth = 1.4;
      for (let ry = -12; ry <= 12; ry += 8) {
        ctx.beginPath();
        ctx.moveTo(cw.x - 9, cw.y + ry);
        ctx.lineTo(cw.x + 9, cw.y + ry);
        ctx.stroke();
      }
      ctx.restore();
    }
  }

  function drawControlHighlight() {
    if (!hoveredControl) return;
    let label = "";
    let x = 0;
    let y = 0;
    if (hoveredControl === "vent") {
      label = "Hold: Vent [V]";
      x = VALVE_POS.x;
      y = VALVE_POS.y - 46;
    } else if (hoveredControl === "diverter") {
      const mode = state.diverter === "both" ? "Both" : state.diverter === "left" ? "Hearth I" : "Hearth II";
      label = `Route: ${mode} [Q]`;
      x = DIVERTER_POS.x;
      y = DIVERTER_POS.y - 34;
    } else if (hoveredControl === "compress") {
      label = "Hold: Compress [C]";
      x = 640;
      y = 338;
    } else if (hoveredControl === "pump") {
      label = "Hold: Pump [Space/E]";
      x = 410;
      y = 338;
    }

    ctx.save();
    ctx.translate(x, y);
    ctx.fillStyle = "rgba(28, 18, 12, 0.9)";
    ctx.strokeStyle = "#e7c278";
    ctx.lineWidth = 1.4;
    ctx.font = "bold 11px Georgia, serif";
    const w = ctx.measureText(label).width + 18;
    ctx.beginPath();
    ctx.roundRect(-w / 2, -13, w, 24, 5);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = "#f4e3c0";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(label, 0, -1);
    ctx.restore();
  }

  function drawVignette() {
    const vig = ctx.createRadialGradient(VIEW_W / 2, VIEW_H / 2, VIEW_H * 0.34, VIEW_W / 2, VIEW_H / 2, VIEW_W * 0.66);
    vig.addColorStop(0, "rgba(0, 0, 0, 0)");
    vig.addColorStop(1, "rgba(10, 6, 4, 0.52)");
    ctx.fillStyle = vig;
    ctx.fillRect(0, 0, VIEW_W, VIEW_H);
  }

  function render() {
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    const { scale, offsetX, offsetY } = getViewportTransform();

    ctx.save();
    ctx.translate(offsetX, offsetY);
    ctx.scale(scale, scale);
    if (state.shakeTime > 0) {
      const s = state.shakeMag * (state.shakeTime / 0.25);
      ctx.translate((Math.random() - 0.5) * s * 2, (Math.random() - 0.5) * s * 2);
    }

    drawBackgroundAndAttic();
    drawRoseWindow();
    drawShelvesAndWallClock();
    drawGrandPendulum();
    drawHangingLamp();
    drawWorkbench();
    drawConnectedHearths();
    drawAirBladders();
    drawCompressionMechanism();
    drawBellowsMachine();
    drawCuckooWeights();
    drawPlayer();
    drawControlHighlight();
    drawParticles();
    drawVignette();

    ctx.restore();
  }

  // --- Main Loop ---
  let lastTime = performance.now();
  function frame(now) {
    const dt = Math.min((now - lastTime) / 1000, 0.05);
    lastTime = now;
    update(dt);
    render();
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
})();
