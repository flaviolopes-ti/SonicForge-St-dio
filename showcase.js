/* =========================================================================
   SonicForge PRO 3.1 — Astral Neon Showcase Engine
   Parallax • 3D Tilt • Hero Particles • 5-Mode Visualizer • Web Audio Demo
   ========================================================================= */
(() => {
  'use strict';

  // Keep lightweight GPU animations active even on corporate PCs / RDP sessions
  // where Windows disables OS visual effects (reporting prefers-reduced-motion: reduce).
  const prefersReduced = false;
  const $ = (id) => document.getElementById(id);

  // -----------------------------------------------------------------------
  // 1) Navbar scroll state, reading progress & mobile menu
  // -----------------------------------------------------------------------
  const header = $('siteHeader');
  const progressBar = $('scrollProgressBar');
  const mobileBtn = $('mobileMenuBtn');
  const mobileNav = $('mobileNav');

  if (mobileBtn && mobileNav) {
    mobileBtn.addEventListener('click', () => {
      const open = mobileNav.classList.toggle('hidden') === false;
      mobileBtn.setAttribute('aria-expanded', String(open));
    });

    mobileNav.querySelectorAll('a').forEach((link) => {
      link.addEventListener('click', () => {
        mobileNav.classList.add('hidden');
        mobileBtn.setAttribute('aria-expanded', 'false');
      });
    });
  }

  function updateScrollUI() {
    const y = window.scrollY || window.pageYOffset || 0;
    if (header) header.classList.toggle('scrolled', y > 24);
    if (progressBar) {
      const docHeight = document.documentElement.scrollHeight - window.innerHeight;
      const pct = docHeight > 0 ? Math.min(100, Math.max(0, (y / docHeight) * 100)) : 0;
      progressBar.style.width = `${pct.toFixed(2)}%`;
    }
  }
  window.addEventListener('scroll', updateScrollUI, { passive: true });
  updateScrollUI();

  // -----------------------------------------------------------------------
  // 2) Smooth Parallax (scroll-linked layers via lerp + rAF)
  // -----------------------------------------------------------------------
  const parallaxEls = Array.from(document.querySelectorAll('[data-parallax-speed]')).map((el) => ({
    el,
    speed: Number(el.getAttribute('data-parallax-speed')) || 0,
    current: 0
  }));

  function runParallaxLoop() {
    if (!prefersReduced && parallaxEls.length) {
      const vh = window.innerHeight || 800;
      for (const item of parallaxEls) {
        const rect = item.el.getBoundingClientRect();
        const isAmbient = item.el.classList.contains('orb') || item.el.classList.contains('grid-overlay');
        let target = 0;
        if (isAmbient) {
          target = -(window.scrollY || 0) * item.speed;
        } else {
          const offsetFromCenter = rect.top + rect.height / 2 - vh / 2;
          target = offsetFromCenter * item.speed;
        }
        item.current += (target - item.current) * 0.1;
        item.el.style.transform = `translate3d(0, ${item.current.toFixed(2)}px, 0)`;
      }
    }
    requestAnimationFrame(runParallaxLoop);
  }
  if (!prefersReduced) requestAnimationFrame(runParallaxLoop);

  // -----------------------------------------------------------------------
  // 3) Hero 3D Console Tilt + Mouse Parallax
  // -----------------------------------------------------------------------
  const heroStage = $('heroStage');
  const heroConsole = $('heroConsole');

  if (heroStage && heroConsole && !prefersReduced) {
    heroStage.addEventListener('pointermove', (e) => {
      const rect = heroStage.getBoundingClientRect();
      const nx = (e.clientX - rect.left) / rect.width - 0.5;
      const ny = (e.clientY - rect.top) / rect.height - 0.5;
      const rotY = nx * 12;
      const rotX = -ny * 10;
      heroConsole.style.transform = `rotateX(${rotX.toFixed(2)}deg) rotateY(${rotY.toFixed(2)}deg)`;
    });

    heroStage.addEventListener('pointerleave', () => {
      heroConsole.style.transform = 'rotateX(0deg) rotateY(0deg)';
    });
  }

  // Hero EQ bars animation
  const heroEqBars = $('heroEqBars') ? Array.from($('heroEqBars').querySelectorAll('span')) : [];
  let eqPhase = 0;
  function animateHeroEq() {
    eqPhase += 0.085;
    for (let i = 0; i < heroEqBars.length; i++) {
      const w1 = Math.sin(eqPhase + i * 0.42);
      const w2 = Math.cos(eqPhase * 0.65 - i * 0.28);
      const pct = 18 + Math.abs(w1 * 0.6 + w2 * 0.4) * 76;
      heroEqBars[i].style.height = `${pct.toFixed(1)}%`;
    }
    if (!prefersReduced) {
      setTimeout(() => requestAnimationFrame(animateHeroEq), 65);
    }
  }
  animateHeroEq();

  // -----------------------------------------------------------------------
  // 4) Bento Cards Spotlight Glow + Subtle 3D Tilt
  // -----------------------------------------------------------------------
  document.querySelectorAll('.tilt-card').forEach((card) => {
    card.addEventListener('pointermove', (e) => {
      const rect = card.getBoundingClientRect();
      const x = e.clientX - rect.left;
      const y = e.clientY - rect.top;
      card.style.setProperty('--mx', `${x.toFixed(0)}px`);
      card.style.setProperty('--my', `${y.toFixed(0)}px`);

      if (!prefersReduced) {
        const nx = x / rect.width - 0.5;
        const ny = y / rect.height - 0.5;
        card.style.transform = `perspective(900px) rotateX(${(-ny * 3.5).toFixed(2)}deg) rotateY(${(nx * 3.5).toFixed(2)}deg) translateY(-3px)`;
      }
    });

    card.addEventListener('pointerleave', () => {
      card.style.transform = '';
    });
  });

  // -----------------------------------------------------------------------
  // 5) Scroll Reveal & Animated Counters
  // -----------------------------------------------------------------------
  const revealEls = document.querySelectorAll('.reveal-up');
  if ('IntersectionObserver' in window) {
    const io = new IntersectionObserver((entries, obs) => {
      for (const entry of entries) {
        if (entry.isIntersecting) {
          entry.target.classList.add('in-view');
          obs.unobserve(entry.target);
        }
      }
    }, { threshold: 0.14 });
    revealEls.forEach((el) => io.observe(el));

    // Counters
    const counterEls = document.querySelectorAll('[data-count]');
    const cio = new IntersectionObserver((entries, obs) => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue;
        const el = entry.target;
        const target = Number(el.getAttribute('data-count')) || 0;
        const suffix = el.getAttribute('data-suffix') || '';
        const start = performance.now();
        const duration = 950;
        const step = (now) => {
          const t = Math.min(1, (now - start) / duration);
          const eased = 1 - Math.pow(1 - t, 3);
          el.textContent = `${Math.round(target * eased)}${suffix}`;
          if (t < 1) requestAnimationFrame(step);
        };
        if (prefersReduced) {
          el.textContent = `${target}${suffix}`;
        } else {
          requestAnimationFrame(step);
        }
        obs.unobserve(el);
      }
    }, { threshold: 0.4 });
    counterEls.forEach((el) => cio.observe(el));
  } else {
    revealEls.forEach((el) => el.classList.add('in-view'));
  }

  // -----------------------------------------------------------------------
  // 6) Hero Canvas: Astral Neon Stars & Fluid Sound Waves
  // -----------------------------------------------------------------------
  const heroCanvas = $('heroCanvas');
  if (heroCanvas) {
    const hCtx = heroCanvas.getContext('2d');
    let hw = 0;
    let hh = 0;
    const pointer = { x: 0.5, y: 0.5 };
    const stars = Array.from({ length: 56 }, () => ({
      x: Math.random(),
      y: Math.random(),
      r: 0.7 + Math.random() * 1.9,
      speed: 0.00018 + Math.random() * 0.00045,
      color: Math.random() > 0.66 ? '#38bdf8' : Math.random() > 0.33 ? '#c084fc' : '#f472b6'
    }));

    function resizeHero() {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      hw = heroCanvas.clientWidth || window.innerWidth;
      hh = heroCanvas.clientHeight || window.innerHeight;
      heroCanvas.width = Math.round(hw * dpr);
      heroCanvas.height = Math.round(hh * dpr);
      hCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }
    resizeHero();
    window.addEventListener('resize', resizeHero);

    window.addEventListener('pointermove', (e) => {
      pointer.x = e.clientX / (window.innerWidth || 1);
      pointer.y = e.clientY / (window.innerHeight || 1);
    }, { passive: true });

    let ht = 0;
    function drawHeroCanvas() {
      ht += 0.012;
      hCtx.clearRect(0, 0, hw, hh);

      // Subtle glowing waves
      const waveConfigs = [
        { amp: 28, freq: 0.0042, y: hh * 0.64, speed: 1.0, color: 'rgba(236, 72, 153, 0.22)' },
        { amp: 36, freq: 0.0031, y: hh * 0.7, speed: -0.7, color: 'rgba(139, 92, 246, 0.19)' },
        { amp: 22, freq: 0.0055, y: hh * 0.75, speed: 1.35, color: 'rgba(56, 189, 248, 0.15)' }
      ];

      for (const w of waveConfigs) {
        hCtx.beginPath();
        const mouseShift = (pointer.y - 0.5) * 42;
        for (let x = 0; x <= hw; x += 12) {
          const y = w.y + mouseShift + Math.sin(x * w.freq + ht * w.speed) * w.amp + Math.cos(x * w.freq * 0.6 - ht * 0.8) * (w.amp * 0.45);
          if (x === 0) hCtx.moveTo(x, y);
          else hCtx.lineTo(x, y);
        }
        hCtx.strokeStyle = w.color;
        hCtx.lineWidth = 1.8;
        hCtx.stroke();
      }

      // Astral particles
      for (const s of stars) {
        s.y -= s.speed;
        if (s.y < -0.02) {
          s.y = 1.02;
          s.x = Math.random();
        }
        const px = s.x * hw + (pointer.x - 0.5) * 24 * s.r;
        const py = s.y * hh + (pointer.y - 0.5) * 18 * s.r;
        hCtx.beginPath();
        hCtx.arc(px, py, s.r, 0, Math.PI * 2);
        hCtx.fillStyle = s.color;
        hCtx.globalAlpha = 0.42;
        hCtx.fill();
      }
      hCtx.globalAlpha = 1;

      if (!prefersReduced) requestAnimationFrame(drawHeroCanvas);
    }
    drawHeroCanvas();
  }

  // -----------------------------------------------------------------------
  // 7) Interactive 5-Mode Visualizer & Optional Web Audio Synth Demo
  // -----------------------------------------------------------------------
  const labCanvas = $('labCanvas');
  const labModeBadge = $('labModeBadge');
  const btnAudio = $('btnToggleDemoAudio');
  const audioLabel = $('demoAudioLabel');
  const playIcon = $('demoPlayIcon');
  const stopIcon = $('demoStopIcon');

  let currentVis = 'bars';
  let currentPreset = 'flat';
  const PRESET_CURVES = {
    flat:   [1.0, 1.0, 1.0, 1.0],
    vocals: [0.72, 1.32, 1.38, 1.18],
    bass:   [1.55, 1.12, 0.82, 1.02],
    smooth: [1.18, 1.02, 0.84, 1.15],
    lowend: [1.72, 1.24, 0.72, 0.68]
  };
  const PRESET_EQ_DB = {
    flat:   [0, 0, 0, 0],
    vocals: [-3, 4, 5, 3],
    bass:   [8, 2, -1, 1],
    smooth: [3, 0, -2, 2],
    lowend: [10, 4, -3, -2]
  };

  function updateLabBadge() {
    if (labModeBadge) {
      labModeBadge.textContent = `MODO: ${currentVis.toUpperCase()} • PRESET: ${currentPreset.toUpperCase()}`;
    }
  }

  // Optional Web Audio Synth (clean, pleasant astral neon chord pulse)
  let audioCtx = null;
  let analyser = null;
  let masterGain = null;
  let eqFilters = [];
  let synthTimer = null;
  let isAudioPlaying = false;
  let freqBins = new Uint8Array(128);
  let waveBins = new Uint8Array(128);

  function ensureAudioGraph() {
    if (audioCtx) return;
    const Ctx = window.AudioContext || window.webkitAudioContext;
    audioCtx = new Ctx();
    analyser = audioCtx.createAnalyser();
    analyser.fftSize = 256;
    analyser.smoothingTimeConstant = 0.82;
    freqBins = new Uint8Array(analyser.frequencyBinCount);
    waveBins = new Uint8Array(analyser.frequencyBinCount);

    masterGain = audioCtx.createGain();
    masterGain.gain.value = 0.16;

    const freqs = [110, 520, 2400, 9200];
    const types = ['lowshelf', 'peaking', 'peaking', 'highshelf'];
    eqFilters = freqs.map((f, idx) => {
      const biq = audioCtx.createBiquadFilter();
      biq.type = types[idx];
      biq.frequency.value = f;
      biq.Q.value = idx === 1 || idx === 2 ? 1.1 : 0.85;
      biq.gain.value = PRESET_EQ_DB[currentPreset][idx] || 0;
      return biq;
    });

    eqFilters[0].connect(eqFilters[1]);
    eqFilters[1].connect(eqFilters[2]);
    eqFilters[2].connect(eqFilters[3]);
    eqFilters[3].connect(masterGain);
    masterGain.connect(analyser);
    analyser.connect(audioCtx.destination);
  }

  function applyPresetToAudio() {
    const gains = PRESET_EQ_DB[currentPreset] || [0, 0, 0, 0];
    if (audioCtx && eqFilters.length) {
      eqFilters.forEach((f, i) => f.gain.setTargetAtTime(gains[i], audioCtx.currentTime, 0.08));
    }
  }

  let stepIdx = 0;
  const bassNotes = [55, 55, 65.41, 73.42, 55, 55, 82.41, 73.42];
  const arpNotes = [220, 261.63, 329.63, 392, 440, 392, 329.63, 293.66];

  function playSynthStep() {
    if (!audioCtx || !isAudioPlaying) return;
    const now = audioCtx.currentTime;

    // Kick
    if (stepIdx % 2 === 0) {
      const kOsc = audioCtx.createOscillator();
      const kGain = audioCtx.createGain();
      kOsc.type = 'sine';
      kOsc.frequency.setValueAtTime(140, now);
      kOsc.frequency.exponentialRampToValueAtTime(42, now + 0.16);
      kGain.gain.setValueAtTime(0.85, now);
      kGain.gain.exponentialRampToValueAtTime(0.001, now + 0.24);
      kOsc.connect(kGain);
      kGain.connect(eqFilters[0]);
      kOsc.start(now);
      kOsc.stop(now + 0.26);
    }

    // Bass pulse
    const bOsc = audioCtx.createOscillator();
    const bFilter = audioCtx.createBiquadFilter();
    const bGain = audioCtx.createGain();
    bOsc.type = 'sawtooth';
    bOsc.frequency.setValueAtTime(bassNotes[stepIdx % bassNotes.length], now);
    bFilter.type = 'lowpass';
    bFilter.frequency.setValueAtTime(460, now);
    bFilter.frequency.exponentialRampToValueAtTime(150, now + 0.22);
    bGain.gain.setValueAtTime(0.32, now);
    bGain.gain.exponentialRampToValueAtTime(0.001, now + 0.23);
    bOsc.connect(bFilter);
    bFilter.connect(bGain);
    bGain.connect(eqFilters[0]);
    bOsc.start(now);
    bOsc.stop(now + 0.25);

    // Astral Arp
    const aOsc = audioCtx.createOscillator();
    const aGain = audioCtx.createGain();
    aOsc.type = 'triangle';
    aOsc.frequency.setValueAtTime(arpNotes[stepIdx % arpNotes.length], now);
    aGain.gain.setValueAtTime(0.24, now);
    aGain.gain.exponentialRampToValueAtTime(0.001, now + 0.28);
    aOsc.connect(aGain);
    aGain.connect(eqFilters[0]);
    aOsc.start(now);
    aOsc.stop(now + 0.3);

    stepIdx += 1;
  }

  function toggleDemoAudio() {
    ensureAudioGraph();
    if (!isAudioPlaying) {
      if (audioCtx.state === 'suspended') audioCtx.resume().catch(() => {});
      isAudioPlaying = true;
      stepIdx = 0;
      playSynthStep();
      synthTimer = setInterval(playSynthStep, 234); // ~128 BPM 8th-note groove
      btnAudio.classList.add('is-playing');
      btnAudio.setAttribute('aria-pressed', 'true');
      audioLabel.textContent = 'Pausar Demo Sonora';
      playIcon.classList.add('hidden');
      stopIcon.classList.remove('hidden');
    } else {
      isAudioPlaying = false;
      clearInterval(synthTimer);
      synthTimer = null;
      btnAudio.classList.remove('is-playing');
      btnAudio.setAttribute('aria-pressed', 'false');
      audioLabel.textContent = 'Ativar Demo Sonora';
      playIcon.classList.remove('hidden');
      stopIcon.classList.add('hidden');
    }
  }

  if (btnAudio) {
    btnAudio.addEventListener('click', toggleDemoAudio);
  }

  document.querySelectorAll('.lab-pill').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.lab-pill').forEach((b) => {
        b.classList.remove('active');
        b.setAttribute('aria-selected', 'false');
      });
      btn.classList.add('active');
      btn.setAttribute('aria-selected', 'true');
      currentVis = btn.getAttribute('data-vis') || 'bars';
      updateLabBadge();
    });
  });

  document.querySelectorAll('.preset-pill').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.preset-pill').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      currentPreset = btn.getAttribute('data-preset') || 'flat';
      applyPresetToAudio();
      updateLabBadge();
    });
  });

  // Render Lab Canvas
  if (labCanvas) {
    const lCtx = labCanvas.getContext('2d');
    let lw = 0;
    let lh = 0;
    let simPhase = 0;

    function resizeLab() {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      lw = labCanvas.clientWidth || 800;
      lh = labCanvas.clientHeight || 300;
      labCanvas.width = Math.round(lw * dpr);
      labCanvas.height = Math.round(lh * dpr);
      lCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }
    resizeLab();
    window.addEventListener('resize', resizeLab);

    function getDisplayData(count) {
      const curve = PRESET_CURVES[currentPreset] || PRESET_CURVES.flat;
      const out = new Float32Array(count);
      if (isAudioPlaying && analyser) {
        analyser.getByteFrequencyData(freqBins);
        analyser.getByteTimeDomainData(waveBins);
        for (let i = 0; i < count; i++) {
          const idx = Math.floor((i / count) * (freqBins.length * 0.72));
          out[i] = Math.min(1, freqBins[idx] / 255);
        }
        return out;
      }

      simPhase += 0.045;
      for (let i = 0; i < count; i++) {
        const u = i / Math.max(1, count - 1);
        const bandIdx = Math.min(3, Math.floor(u * 4));
        const raw =
          0.32 +
          0.26 * Math.sin(simPhase + i * 0.34) +
          0.18 * Math.cos(simPhase * 1.45 - i * 0.21) +
          0.14 * Math.sin(simPhase * 0.6 + u * 8);
        out[i] = Math.max(0.06, Math.min(1, raw * curve[bandIdx]));
      }
      return out;
    }

    function drawLab() {
      lCtx.clearRect(0, 0, lw, lh);

      // Background subtle grid
      lCtx.strokeStyle = 'rgba(255,255,255,0.035)';
      lCtx.lineWidth = 1;
      for (let y = 40; y < lh; y += 46) {
        lCtx.beginPath();
        lCtx.moveTo(0, y);
        lCtx.lineTo(lw, y);
        lCtx.stroke();
      }

      const grad = lCtx.createLinearGradient(0, lh, lw, 0);
      grad.addColorStop(0, '#fb923c');
      grad.addColorStop(0.32, '#ec4899');
      grad.addColorStop(0.68, '#8b5cf6');
      grad.addColorStop(1, '#38bdf8');

      const bars = 64;
      const data = getDisplayData(bars);

      if (currentVis === 'bars') {
        const gap = 4;
        const bw = Math.max(2, (lw - gap * (bars - 1) - 40) / bars);
        const startX = (lw - (bw * bars + gap * (bars - 1))) / 2;
        lCtx.fillStyle = grad;
        for (let i = 0; i < bars; i++) {
          const bh = data[i] * (lh - 56);
          const x = startX + i * (bw + gap);
          const y = lh - 22 - bh;
          lCtx.beginPath();
          lCtx.roundRect(x, y, bw, bh, 4);
          lCtx.fill();
        }
      } else if (currentVis === 'mirror') {
        const gap = 4;
        const bw = Math.max(2, (lw - gap * (bars - 1) - 40) / bars);
        const startX = (lw - (bw * bars + gap * (bars - 1))) / 2;
        const cy = lh / 2;
        lCtx.fillStyle = grad;
        for (let i = 0; i < bars; i++) {
          const bh = data[i] * (lh * 0.41);
          const x = startX + i * (bw + gap);
          lCtx.beginPath();
          lCtx.roundRect(x, cy - bh, bw, bh * 2, 4);
          lCtx.fill();
        }
      } else if (currentVis === 'wave') {
        lCtx.beginPath();
        const cy = lh / 2;
        for (let i = 0; i < bars; i++) {
          const x = (i / (bars - 1)) * (lw - 32) + 16;
          const amp = (isAudioPlaying && analyser)
            ? ((waveBins[Math.floor((i / bars) * waveBins.length)] - 128) / 128) * (lh * 0.42)
            : Math.sin(simPhase * 1.6 + i * 0.32) * data[i] * (lh * 0.36);
          const y = cy + amp;
          if (i === 0) lCtx.moveTo(x, y);
          else lCtx.lineTo(x, y);
        }
        lCtx.strokeStyle = grad;
        lCtx.lineWidth = 3.2;
        lCtx.shadowColor = 'rgba(236, 72, 153, 0.55)';
        lCtx.shadowBlur = 14;
        lCtx.stroke();
        lCtx.shadowBlur = 0;
      } else if (currentVis === 'circular') {
        const cx = lw / 2;
        const cy = lh / 2;
        const baseR = Math.min(lw, lh) * 0.24;
        lCtx.strokeStyle = grad;
        lCtx.lineWidth = 3;
        lCtx.lineCap = 'round';
        for (let i = 0; i < bars; i++) {
          const angle = (i / bars) * Math.PI * 2 - Math.PI / 2;
          const len = data[i] * (Math.min(lw, lh) * 0.21);
          lCtx.beginPath();
          lCtx.moveTo(cx + Math.cos(angle) * baseR, cy + Math.sin(angle) * baseR);
          lCtx.lineTo(cx + Math.cos(angle) * (baseR + len), cy + Math.sin(angle) * (baseR + len));
          lCtx.stroke();
        }
        lCtx.beginPath();
        lCtx.arc(cx, cy, baseR - 6, 0, Math.PI * 2);
        lCtx.strokeStyle = 'rgba(236, 72, 153, 0.32)';
        lCtx.lineWidth = 1.5;
        lCtx.stroke();
      } else if (currentVis === 'led') {
        const cols = 32;
        const gapX = 6;
        const segH = 8;
        const gapY = 4;
        const maxRows = Math.floor((lh - 48) / (segH + gapY));
        const cw = Math.max(4, (lw - 48 - gapX * (cols - 1)) / cols);
        const startX = (lw - (cw * cols + gapX * (cols - 1))) / 2;
        for (let c = 0; c < cols; c++) {
          const val = data[c * 2];
          const activeRows = Math.max(1, Math.round(val * maxRows));
          const x = startX + c * (cw + gapX);
          for (let r = 0; r < maxRows; r++) {
            const y = lh - 22 - (r + 1) * (segH + gapY);
            if (r < activeRows) {
              const ratio = r / maxRows;
              lCtx.fillStyle = ratio > 0.78 ? '#f472b6' : ratio > 0.45 ? '#8b5cf6' : '#38bdf8';
            } else {
              lCtx.fillStyle = 'rgba(255, 255, 255, 0.05)';
            }
            lCtx.fillRect(x, y, cw, segH);
          }
        }
      }

      if (!prefersReduced || isAudioPlaying) {
        requestAnimationFrame(drawLab);
      }
    }

    drawLab();
  }
})();
