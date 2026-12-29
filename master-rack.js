/* =========================================================================
   SonicForge PRO 3.0 — Master Rack (4-Band Harmonic EQ & Analog Console)
   Inspired by PureMix 4-Band EQ, Hardware Tactile Kit & Astral Neon UI
   ========================================================================= */
const MasterRack = (() => {
  'use strict';

  const BANDS = [
    { id: 'low', label: 'LOW', colorA: '#fb923c', colorB: '#fdba74', freq: 110, q: 0.9, type: 'lowshelf', modes: ['thick', 'punch'] },
    { id: 'lmid', label: 'LOW-MID', colorA: '#ec4899', colorB: '#f472b6', freq: 520, q: 1.1, type: 'peaking', modes: ['gentle', 'warm'] },
    { id: 'hmid', label: 'HIGH-MID', colorA: '#8b5cf6', colorB: '#c084fc', freq: 2400, q: 1.2, type: 'peaking', modes: ['flipped', 'direct'] },
    { id: 'high', label: 'AIR / HI', colorA: '#38bdf8', colorB: '#7dd3fc', freq: 9200, q: 0.85, type: 'highshelf', modes: ['excite', 'smooth'] }
  ];

  const PRESETS = {
    flat:   { gains: [0, 0, 0, 0],     hp: 20,  lp: 20000, sat: 0,  master: 100, treble: 0, echo: 0,  modes: ['thick', 'gentle', 'direct', 'smooth'] },
    vocals: { gains: [-2, 3.5, 4, 2.5],hp: 95,  lp: 17000, sat: 18, master: 105, treble: 3, echo: 14, modes: ['punch', 'warm', 'direct', 'excite'] },
    bass:   { gains: [7, 1.5, -1, 1],  hp: 25,  lp: 19500, sat: 28, master: 108, treble: 1, echo: 0,  modes: ['thick', 'warm', 'flipped', 'smooth'] },
    smooth: { gains: [2.5, 0.5, -1.5, 2], hp: 35, lp: 15500, sat: 22, master: 100, treble: -1, echo: 10, modes: ['thick', 'gentle', 'flipped', 'smooth'] },
    lowend: { gains: [9, 3, -2, -1],   hp: 22,  lp: 12000, sat: 35, master: 110, treble: -2, echo: 8, modes: ['punch', 'warm', 'flipped', 'smooth'] }
  };

  const state = {
    power: true,
    fxOnly: false,
    gainMngt: true,
    satMode: 'tube', // tape | tube | transfo
    stereoMode: 'stereo', // mid | side | stereo | ms
    gains: [0, 0, 0, 0], // dB -12..+12
    modes: ['punch', 'warm', 'direct', 'excite'],
    solo: [false, false, false, false],
    mute: [false, false, false, false],
    hp: 20,       // Hz 19..400
    lp: 20000,    // Hz 2000..20000
    sat: 0,       // % 0..100 (clean bypass by default — zero unwanted distortion)
    masterDrive: 50, // % 0..100 (central big knob)
    faderVol: 100,   // % 0..120
    faderTreble: 0,  // dB -12..+12
    faderEcho: 0     // % 0..100
  };

  let wired = false;
  let lastSatKey = '';
  let audioNodes = null;
  let rafId = null;
  let freqData = null;
  let timeDataL = null;
  let timeDataR = null;

  const $ = (id) => document.getElementById(id);

  function makeSaturationCurve(amount, mode) {
    const k = Math.max(0.01, amount * (mode === 'transfo' ? 1.5 : mode === 'tape' ? 0.9 : 1.15));
    const n = 2048;
    const curve = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const x = (i * 2) / n - 1;
      if (mode === 'tape') {
        curve[i] = Math.tanh(x * (1 + k * 0.04));
      } else if (mode === 'transfo') {
        const s = x + 0.15 * x * x;
        curve[i] = Math.tanh(s * (1 + k * 0.06));
      } else {
        // Warm tube asymmetry
        curve[i] = ((3 + k * 0.25) * x * 20 * (Math.PI / 180)) / (Math.PI + (k * 0.25) * Math.abs(x));
      }
    }
    return curve;
  }

  function wireAudioGraph() {
    if (wired) return true;
    if (!window.MusicPlayer || typeof window.MusicPlayer.getAudioNodes !== 'function') return false;
    let mp = window.MusicPlayer.getAudioNodes();
    if ((!mp || !mp.ctx) && typeof window.MusicPlayer.ensureAudioPipeline === 'function') {
      try { window.MusicPlayer.ensureAudioPipeline(); } catch (_) {}
      mp = window.MusicPlayer.getAudioNodes();
    }
    if (!mp || !mp.ctx || !mp.masterLimiter || !mp.analyser) return false;

    const ctx = mp.ctx;
    const hpFilter = ctx.createBiquadFilter();
    hpFilter.type = 'highpass';
    hpFilter.frequency.value = state.hp;
    hpFilter.Q.value = 0.707;

    const lpFilter = ctx.createBiquadFilter();
    lpFilter.type = 'lowpass';
    lpFilter.frequency.value = state.lp;
    lpFilter.Q.value = 0.707;

    const bandFilters = BANDS.map((b) => {
      const f = ctx.createBiquadFilter();
      f.type = b.type;
      f.frequency.value = b.freq;
      f.Q.value = b.q;
      f.gain.value = 0;
      return f;
    });

    const shaper = ctx.createWaveShaper();
    shaper.oversample = 'none'; // Avoids mobile CPU underruns / robotic crackling
    shaper.curve = makeSaturationCurve(Math.max(1, state.sat), state.satMode);
    lastSatKey = `${state.sat}_${state.satMode}`;

    const satDry = ctx.createGain();
    const satWet = ctx.createGain();
    const satMerge = ctx.createGain();

    const trebleShelf = ctx.createBiquadFilter();
    trebleShelf.type = 'highshelf';
    trebleShelf.frequency.value = 7200;
    trebleShelf.gain.value = 0;

    const echoDelay = ctx.createDelay(1.0);
    echoDelay.delayTime.value = 0.28;
    const echoFeedback = ctx.createGain();
    echoFeedback.gain.value = 0.34;
    const echoWet = ctx.createGain();
    echoWet.gain.value = 0;

    const outTrim = ctx.createGain();
    outTrim.gain.value = 1;

    // Real Mid/Side (M/S) stereo matrix for MID / SIDE / STEREO / M+S buttons
    const msSplit = ctx.createChannelSplitter(2);
    const msMerge = ctx.createChannelMerger(2);
    const lToMid = ctx.createGain(); lToMid.gain.value = 0.5;
    const rToMid = ctx.createGain(); rToMid.gain.value = 0.5;
    const lToSide = ctx.createGain(); lToSide.gain.value = 0.5;
    const rToSide = ctx.createGain(); rToSide.gain.value = -0.5;
    const midSum = ctx.createGain();
    const sideSum = ctx.createGain();
    const midGain = ctx.createGain(); midGain.gain.value = 1;
    const sideGain = ctx.createGain(); sideGain.gain.value = 1;
    const sideInvert = ctx.createGain(); sideInvert.gain.value = -1;

    try {
      mp.masterLimiter.disconnect(mp.analyser);
    } catch (_) {
      return false;
    }

    try {
      mp.masterLimiter.connect(hpFilter);
      hpFilter.connect(lpFilter);
      lpFilter.connect(bandFilters[0]);
      bandFilters[0].connect(bandFilters[1]);
      bandFilters[1].connect(bandFilters[2]);
      bandFilters[2].connect(bandFilters[3]);

      // Saturation parallel blend
      bandFilters[3].connect(satDry);
      bandFilters[3].connect(shaper);
      shaper.connect(satWet);
      satDry.connect(satMerge);
      satWet.connect(satMerge);

      satMerge.connect(trebleShelf);

      // Echo parallel
      trebleShelf.connect(outTrim);
      trebleShelf.connect(echoDelay);
      echoDelay.connect(echoFeedback);
      echoFeedback.connect(echoDelay);
      echoDelay.connect(echoWet);
      echoWet.connect(outTrim);

      // Route outTrim through Mid/Side matrix -> analyser
      outTrim.connect(msSplit);
      msSplit.connect(lToMid, 0);
      msSplit.connect(rToMid, 1);
      msSplit.connect(lToSide, 0);
      msSplit.connect(rToSide, 1);
      lToMid.connect(midSum);
      rToMid.connect(midSum);
      lToSide.connect(sideSum);
      rToSide.connect(sideSum);
      midSum.connect(midGain);
      sideSum.connect(sideGain);
      sideGain.connect(sideInvert);

      // L = Mid + Side, R = Mid - Side
      midGain.connect(msMerge, 0, 0);
      sideGain.connect(msMerge, 0, 0);
      midGain.connect(msMerge, 0, 1);
      sideInvert.connect(msMerge, 0, 1);
      msMerge.connect(mp.analyser);
    } catch (err) {
      // Never leave master output disconnected if WebView throws during graph wiring
      try { mp.masterLimiter.connect(mp.analyser); } catch (_) {}
      console.error('MasterRack wireAudioGraph fallback:', err);
      return false;
    }

    audioNodes = { ctx, mp, hpFilter, lpFilter, bandFilters, shaper, satDry, satWet, trebleShelf, echoWet, outTrim, midGain, sideGain };
    wired = true;
    applyAudioParams();
    return true;
  }

  function applyAudioParams() {
    if (!audioNodes) return;
    const { ctx, hpFilter, lpFilter, bandFilters, shaper, satDry, satWet, trebleShelf, echoWet, outTrim, midGain, sideGain } = audioNodes;
    const now = ctx.currentTime;

    if (!state.power) {
      hpFilter.frequency.setTargetAtTime(20, now, 0.03);
      lpFilter.frequency.setTargetAtTime(20000, now, 0.03);
      bandFilters.forEach((f) => f.gain.setTargetAtTime(0, now, 0.03));
      satDry.gain.setTargetAtTime(1, now, 0.03);
      satWet.gain.setTargetAtTime(0, now, 0.03);
      trebleShelf.gain.setTargetAtTime(0, now, 0.03);
      echoWet.gain.setTargetAtTime(0, now, 0.03);
      outTrim.gain.setTargetAtTime(1, now, 0.03);
      if (midGain && sideGain) {
        midGain.gain.setTargetAtTime(1, now, 0.03);
        sideGain.gain.setTargetAtTime(1, now, 0.03);
      }
      return;
    }

    const driveScale = 0.35 + (state.masterDrive / 100) * 1.15;
    const anySolo = state.solo.some(Boolean);

    hpFilter.frequency.setTargetAtTime(state.hp, now, 0.03);
    lpFilter.frequency.setTargetAtTime(state.lp, now, 0.03);

    bandFilters.forEach((f, idx) => {
      const b = BANDS[idx];
      const muted = state.mute[idx] || (anySolo && !state.solo[idx]);
      const modeBonus = (state.modes[idx] === b.modes[1]) ? 1.2 : 0;
      const targetGain = muted ? -18 : (state.gains[idx] * driveScale) + (modeBonus * (state.gains[idx] >= 0 ? 1 : -0.3));
      const clamped = Math.max(-20, Math.min(18, targetGain));
      f.gain.setTargetAtTime(clamped, now, 0.03);
      f.Q.setTargetAtTime(state.modes[idx] === b.modes[0] ? b.q * 0.72 : b.q * 1.28, now, 0.03);
    });

    const satMix = state.sat <= 0 ? 0 : Math.min(0.85, (state.sat / 100) * (state.fxOnly ? 1 : 0.72));
    const satKey = `${state.sat}_${state.satMode}`;
    if (satMix > 0 && satKey !== lastSatKey) {
      shaper.curve = makeSaturationCurve(state.sat, state.satMode);
      lastSatKey = satKey;
    }
    satDry.gain.setTargetAtTime(satMix <= 0 ? 1 : (state.fxOnly ? 0.15 : 1 - satMix * 0.45), now, 0.03);
    satWet.gain.setTargetAtTime(satMix, now, 0.03);

    trebleShelf.gain.setTargetAtTime(state.faderTreble, now, 0.03);
    echoWet.gain.setTargetAtTime((state.faderEcho / 100) * 0.55, now, 0.03);

    let gainTrim = state.faderVol / 100;
    if (state.gainMngt) {
      const avgBoost = state.gains.reduce((s, v) => s + Math.max(0, v), 0) / 4;
      gainTrim *= Math.pow(10, -(avgBoost * 0.35) / 20);
    }
    outTrim.gain.setTargetAtTime(Math.max(0, Math.min(1.5, gainTrim)), now, 0.03);

    // Apply real Mid/Side stereo mode
    if (midGain && sideGain) {
      let mVal = 1.0, sVal = 1.0;
      if (state.stereoMode === 'mid') { mVal = 1.0; sVal = 0.0; }
      else if (state.stereoMode === 'side') { mVal = 0.0; sVal = 1.0; }
      else if (state.stereoMode === 'ms') { mVal = 0.95; sVal = 1.45; }
      midGain.gain.setTargetAtTime(mVal, now, 0.03);
      sideGain.gain.setTargetAtTime(sVal, now, 0.03);
    }
  }

  function updateKnobVisual(knobEl, value, min, max, labelText) {
    if (!knobEl) return;
    const norm = Math.max(0, Math.min(1, (value - min) / (max - min)));
    const deg = -135 + norm * 270;
    const pointer = knobEl.querySelector('.mr-knob-dial');
    if (pointer) pointer.style.transform = `rotate(${deg}deg)`;
    const arc = knobEl.querySelector('.mr-knob-arc');
    if (arc) {
      const total = 207; // 270deg arc length for r=44
      arc.style.strokeDashoffset = String(total * (1 - norm));
    }
    const readout = knobEl.querySelector('.mr-knob-val');
    if (readout && labelText !== undefined) readout.textContent = labelText;
  }

  function syncUI() {
    // Power LED & ON/OFF text
    const pwr = $('mrPowerBtn');
    if (pwr) {
      pwr.classList.toggle('active', state.power);
      pwr.setAttribute('aria-pressed', String(state.power));
    }
    const pwrLbl = $('mrPowerLabel');
    if (pwrLbl) pwrLbl.textContent = state.power ? 'ON' : 'OFF';
    const led = $('mrPowerLed');
    if (led) led.classList.toggle('on', state.power);

    // Band sliders, values, mode toggles, S/M
    BANDS.forEach((b, i) => {
      const slider = $(`mrBandSlider${i}`);
      const val = $(`mrBandVal${i}`);
      if (slider) slider.value = String(state.gains[i]);
      if (val) val.textContent = `${state.gains[i] >= 0 ? '+' : ''}${state.gains[i].toFixed(1)} dB`;

      const modeBtn = $(`mrBandMode${i}`);
      if (modeBtn) {
        const isSecond = state.modes[i] === b.modes[1];
        modeBtn.classList.toggle('alt', isSecond);
        modeBtn.querySelectorAll('span').forEach((sp, si) => {
          sp.classList.toggle('active', (si === 1) === isSecond);
        });
      }

      const sBtn = $(`mrBandSolo${i}`);
      const mBtn = $(`mrBandMute${i}`);
      if (sBtn) sBtn.classList.toggle('active', state.solo[i]);
      if (mBtn) mBtn.classList.toggle('active', state.mute[i]);
    });

    // Knobs
    updateKnobVisual($('mrKnobMaster'), state.masterDrive, 0, 100, `${Math.round(state.masterDrive)}%`);
    updateKnobVisual($('mrKnobHp'), state.hp, 19, 400, `${Math.round(state.hp)} Hz`);
    updateKnobVisual($('mrKnobLp'), state.lp, 2000, 20000, state.lp >= 1000 ? `${(state.lp / 1000).toFixed(1)}k` : `${Math.round(state.lp)}`);
    updateKnobVisual($('mrKnobSat'), state.sat, 0, 100, `${Math.round(state.sat)}%`);

    // Satellite buttons
    $('mrFxOnlyBtn')?.classList.toggle('active', state.fxOnly);
    $('mrGainMngtBtn')?.classList.toggle('active', state.gainMngt);

    document.querySelectorAll('[data-sat-mode]').forEach((btn) => {
      btn.classList.toggle('active', btn.getAttribute('data-sat-mode') === state.satMode);
    });
    document.querySelectorAll('[data-stereo-mode]').forEach((btn) => {
      btn.classList.toggle('active', btn.getAttribute('data-stereo-mode') === state.stereoMode);
    });

    // Astral Vertical Faders
    if ($('mrFaderVol')) $('mrFaderVol').value = String(state.faderVol);
    if ($('mrFaderVolVal')) $('mrFaderVolVal').textContent = `${Math.round(state.faderVol)}%`;
    if ($('mrFaderTreble')) $('mrFaderTreble').value = String(state.faderTreble);
    if ($('mrFaderTrebleVal')) $('mrFaderTrebleVal').textContent = `${state.faderTreble >= 0 ? '+' : ''}${state.faderTreble.toFixed(0)} dB`;
    if ($('mrFaderEcho')) $('mrFaderEcho').value = String(state.faderEcho);
    if ($('mrFaderEchoVal')) $('mrFaderEchoVal').textContent = `${Math.round(state.faderEcho)}%`;
  }

  function applyPreset(name) {
    const p = PRESETS[name];
    if (!p) return;
    state.gains = [...p.gains];
    state.hp = p.hp;
    state.lp = p.lp;
    state.sat = p.sat;
    state.faderVol = p.master;
    state.faderTreble = p.treble;
    state.faderEcho = p.echo;
    state.modes = [...p.modes];
    document.querySelectorAll('[data-mr-preset]').forEach((b) => {
      b.classList.toggle('active', b.getAttribute('data-mr-preset') === name);
    });
    syncUI();
    applyAudioParams();
  }

  function bindRotaryKnob(el, getVal, setVal, min, max, step, defaultVal) {
    if (!el) return;
    let dragging = false;
    let startY = 0;
    let startVal = 0;

    const onMove = (clientY) => {
      const dy = startY - clientY;
      const range = max - min;
      const next = Math.max(min, Math.min(max, startVal + (dy / 140) * range));
      setVal(Math.round(next / step) * step);
      syncUI();
      applyAudioParams();
    };

    el.addEventListener('pointerdown', (e) => {
      dragging = true;
      startY = e.clientY;
      startVal = getVal();
      el.setPointerCapture(e.pointerId);
      wireAudioGraph();
    });
    el.addEventListener('pointermove', (e) => {
      if (!dragging) return;
      onMove(e.clientY);
    });
    const endDrag = () => { dragging = false; };
    el.addEventListener('pointerup', endDrag);
    el.addEventListener('pointercancel', endDrag);

    el.addEventListener('wheel', (e) => {
      e.preventDefault();
      wireAudioGraph();
      const dir = e.deltaY < 0 ? 1 : -1;
      const delta = (max - min) * 0.03 * dir;
      const next = Math.max(min, Math.min(max, getVal() + delta));
      setVal(Math.round(next / step) * step);
      syncUI();
      applyAudioParams();
    }, { passive: false });

    el.addEventListener('dblclick', () => {
      setVal(defaultVal);
      syncUI();
      applyAudioParams();
    });
  }

  function drawSpectrumAndMeters() {
    const panel = $('plMasterRackPanel');
    if (!panel || panel.classList.contains('hidden')) {
      rafId = null;
      return;
    }
    const isMob = /Android|iPhone|iPad|iPod|Mobi/i.test(navigator.userAgent || '');
    drawSpectrumAndMeters._f = (drawSpectrumAndMeters._f || 0) + 1;
    if (!isMob || (drawSpectrumAndMeters._f % 2 === 0)) {
      const mp = window.MusicPlayer && window.MusicPlayer.getAudioNodes ? window.MusicPlayer.getAudioNodes() : null;
      const canvas = $('mrSpectrumCanvas');
      if (canvas) {
        const ctx = canvas.getContext('2d');
        const rect = canvas.getBoundingClientRect();
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        const w = Math.max(240, Math.round(rect.width * dpr));
        const h = Math.max(120, Math.round(rect.height * dpr));
        if (canvas.width !== w || canvas.height !== h) {
          canvas.width = w;
          canvas.height = h;
        }
        ctx.clearRect(0, 0, w, h);

        // Background grid lines
        ctx.strokeStyle = 'rgba(255,255,255,0.05)';
        ctx.lineWidth = 1;
        for (let g = 1; g < 4; g++) {
          const gy = (h / 4) * g;
          ctx.beginPath();
          ctx.moveTo(0, gy);
          ctx.lineTo(w, gy);
          ctx.stroke();
        }

        const totalBars = 48;
        const barsPerBand = totalBars / 4;
        const gap = Math.max(2, w * 0.004);
        const bandGap = Math.max(8, w * 0.018);
        const barW = (w - bandGap * 3 - gap * (totalBars - 4)) / totalBars;

        let active = false;
        if (mp && mp.analyser) {
          if (!freqData || freqData.length !== mp.analyser.frequencyBinCount) {
            freqData = new Uint8Array(mp.analyser.frequencyBinCount);
          }
          mp.analyser.getByteFrequencyData(freqData);
          active = freqData.some((v) => v > 2);
        }

        const t = performance.now() * 0.0025;
        let peakVal = 0;

        for (let b = 0; b < 4; b++) {
          const band = BANDS[b];
          const gainOffset = state.gains[b] / 24;
          const xStart = b * (barsPerBand * (barW + gap) - gap + bandGap);
          const muted = state.mute[b] || (state.solo.some(Boolean) && !state.solo[b]);

          for (let i = 0; i < barsPerBand; i++) {
            const x = xStart + i * (barW + gap);
            let mag;
            if (active && freqData) {
              const binStart = Math.floor(((b * barsPerBand + i) / totalBars) * (freqData.length * 0.72));
              mag = (freqData[binStart] || 0) / 255;
            } else {
              // Subtle idle studio curve reflecting EQ shape
              mag = 0.22 + 0.12 * Math.sin(t + i * 0.45 + b * 1.4) + 0.05 * Math.cos(t * 1.7 + i);
            }
            if (muted) mag *= 0.14;
            else mag = Math.max(0.06, Math.min(0.98, mag + gainOffset * 0.45));
            if (mag > peakVal) peakVal = mag;

            const barH = mag * (h - 24 * dpr);
            const y = h - barH;

            const grad = ctx.createLinearGradient(0, y, 0, h);
            grad.addColorStop(0, band.colorB);
            grad.addColorStop(0.55, band.colorA);
            grad.addColorStop(1, 'rgba(15, 16, 22, 0.35)');
            ctx.fillStyle = grad;
            ctx.fillRect(x, y, barW, barH);

            // Peak cap
            ctx.fillStyle = muted ? 'rgba(255,255,255,0.2)' : band.colorB;
            ctx.fillRect(x, Math.max(0, y - 3 * dpr), barW, 2.5 * dpr);
          }

          // Horizontal EQ target line per band (PureMix signature!)
          const lineY = h * 0.5 - (state.gains[b] / 12) * (h * 0.34);
          const bxEnd = xStart + barsPerBand * (barW + gap) - gap;
          ctx.strokeStyle = 'rgba(255,255,255,0.85)';
          ctx.lineWidth = 1.6 * dpr;
          ctx.beginPath();
          ctx.moveTo(xStart, lineY);
          ctx.lineTo(bxEnd, lineY);
          ctx.stroke();

          // Band gain chip
          const chipLabel = `${state.gains[b] >= 0 ? '+' : ''}${state.gains[b].toFixed(0)}`;
          const cx = (xStart + bxEnd) / 2;
          ctx.fillStyle = 'rgba(20, 20, 26, 0.88)';
          ctx.fillRect(cx - 16 * dpr, lineY - 10 * dpr, 32 * dpr, 20 * dpr);
          ctx.strokeStyle = band.colorA;
          ctx.lineWidth = 1 * dpr;
          ctx.strokeRect(cx - 16 * dpr, lineY - 10 * dpr, 32 * dpr, 20 * dpr);
          ctx.fillStyle = '#ffffff';
          ctx.font = `700 ${11 * dpr}px Consolas, monospace`;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(chipLabel, cx, lineY);
        }

        // Update stereo IN / OUT VU meters
        let rmsL = active ? peakVal * 0.88 : 0.08 + 0.03 * Math.sin(t * 1.3);
        let rmsR = active ? peakVal * 0.82 : 0.07 + 0.03 * Math.cos(t * 1.5);
        if (mp && mp.masterAnalyserL && mp.masterAnalyserR) {
          if (!timeDataL) timeDataL = new Uint8Array(mp.masterAnalyserL.fftSize);
          if (!timeDataR) timeDataR = new Uint8Array(mp.masterAnalyserR.fftSize);
          mp.masterAnalyserL.getByteTimeDomainData(timeDataL);
          mp.masterAnalyserR.getByteTimeDomainData(timeDataR);
          let sumL = 0, sumR = 0;
          for (let k = 0; k < timeDataL.length; k += 4) {
            const vl = (timeDataL[k] - 128) / 128;
            const vr = (timeDataR[k] - 128) / 128;
            sumL += vl * vl;
            sumR += vr * vr;
          }
          const liveL = Math.min(1, Math.sqrt(sumL / (timeDataL.length / 4)) * 2.6);
          const liveR = Math.min(1, Math.sqrt(sumR / (timeDataR.length / 4)) * 2.6);
          if (liveL > 0.01 || liveR > 0.01) {
            rmsL = liveL;
            rmsR = liveR;
          }
        }

        const inFill = $('mrVuIn');
        const outFill = $('mrVuOut');
        const inDb = $('mrVuInDb');
        const outDb = $('mrVuOutDb');
        const volScale = state.power ? (state.faderVol / 100) : 1;
        const outVal = Math.min(1, ((rmsL + rmsR) / 2) * volScale * (1 + state.masterDrive * 0.002));
        if (inFill) inFill.style.height = `${Math.round(rmsL * 100)}%`;
        if (outFill) outFill.style.height = `${Math.round(outVal * 100)}%`;
        const dbIn = rmsL > 0.002 ? (20 * Math.log10(rmsL)).toFixed(1) : '-∞';
        const dbOut = outVal > 0.002 ? (20 * Math.log10(outVal)).toFixed(1) : '-∞';
        if (inDb) inDb.textContent = `${dbIn} dB`;
        if (outDb) outDb.textContent = `${dbOut} dB`;
      }
    }

    rafId = requestAnimationFrame(drawSpectrumAndMeters);
  }

  function bindControls() {
    $('mrPowerBtn')?.addEventListener('click', () => {
      wireAudioGraph();
      state.power = !state.power;
      syncUI();
      applyAudioParams();
    });

    $('mrFxOnlyBtn')?.addEventListener('click', () => {
      wireAudioGraph();
      state.fxOnly = !state.fxOnly;
      syncUI();
      applyAudioParams();
    });

    $('mrGainMngtBtn')?.addEventListener('click', () => {
      wireAudioGraph();
      state.gainMngt = !state.gainMngt;
      syncUI();
      applyAudioParams();
    });

    $('mrResetAllBtn')?.addEventListener('click', () => {
      state.solo = [false, false, false, false];
      state.mute = [false, false, false, false];
      state.masterDrive = 50;
      applyPreset('flat');
    });

    document.querySelectorAll('[data-mr-preset]').forEach((btn) => {
      btn.addEventListener('click', () => {
        wireAudioGraph();
        applyPreset(btn.getAttribute('data-mr-preset'));
      });
    });

    document.querySelectorAll('[data-sat-mode]').forEach((btn) => {
      btn.addEventListener('click', () => {
        wireAudioGraph();
        state.satMode = btn.getAttribute('data-sat-mode');
        syncUI();
        applyAudioParams();
      });
    });

    document.querySelectorAll('[data-stereo-mode]').forEach((btn) => {
      btn.addEventListener('click', () => {
        wireAudioGraph();
        state.stereoMode = btn.getAttribute('data-stereo-mode');
        syncUI();
        applyAudioParams();
      });
    });

    BANDS.forEach((b, i) => {
      $(`mrBandSlider${i}`)?.addEventListener('input', (e) => {
        wireAudioGraph();
        state.gains[i] = parseFloat(e.target.value) || 0;
        syncUI();
        applyAudioParams();
      });
      $(`mrBandMode${i}`)?.addEventListener('click', () => {
        wireAudioGraph();
        state.modes[i] = state.modes[i] === b.modes[0] ? b.modes[1] : b.modes[0];
        syncUI();
        applyAudioParams();
      });
      $(`mrBandSolo${i}`)?.addEventListener('click', () => {
        wireAudioGraph();
        state.solo[i] = !state.solo[i];
        syncUI();
        applyAudioParams();
      });
      $(`mrBandMute${i}`)?.addEventListener('click', () => {
        wireAudioGraph();
        state.mute[i] = !state.mute[i];
        syncUI();
        applyAudioParams();
      });
    });

    // Rotary Knobs
    bindRotaryKnob($('mrKnobMaster'), () => state.masterDrive, (v) => { state.masterDrive = v; }, 0, 100, 1, 50);
    bindRotaryKnob($('mrKnobHp'), () => state.hp, (v) => { state.hp = v; }, 19, 400, 1, 24);
    bindRotaryKnob($('mrKnobLp'), () => state.lp, (v) => { state.lp = v; }, 2000, 20000, 100, 18500);
    bindRotaryKnob($('mrKnobSat'), () => state.sat, (v) => { state.sat = v; }, 0, 100, 1, 20);

    // Astral Vertical Faders
    $('mrFaderVol')?.addEventListener('input', (e) => {
      wireAudioGraph();
      state.faderVol = parseFloat(e.target.value) || 0;
      syncUI();
      applyAudioParams();
    });
    $('mrFaderTreble')?.addEventListener('input', (e) => {
      wireAudioGraph();
      state.faderTreble = parseFloat(e.target.value) || 0;
      syncUI();
      applyAudioParams();
    });
    $('mrFaderEcho')?.addEventListener('input', (e) => {
      wireAudioGraph();
      state.faderEcho = parseFloat(e.target.value) || 0;
      syncUI();
      applyAudioParams();
    });
  }

  function onShow() {
    wireAudioGraph();
    syncUI();
    if (!rafId) rafId = requestAnimationFrame(drawSpectrumAndMeters);
  }

  function init() {
    bindControls();
    syncUI();
    const panel = $('plMasterRackPanel');
    if (panel && !panel.classList.contains('hidden') && !rafId) {
      rafId = requestAnimationFrame(drawSpectrumAndMeters);
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }

  return { init, onShow, applyPreset, wireAudioGraph };
})();

window.MasterRack = MasterRack;
