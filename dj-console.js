/**
 * dj-console.js — Professional Dual-Deck DJ Console Engine
 * Provides: Auto-BPM & Beatgrid Analysis, Parallel Scrolling Waveforms,
 * Overview Waveforms, Interactive Vinyl Jog Wheels, Hot Cues, Auto/Manual Loops,
 * Beat Sync, Key Lock, Bipolar Color Filters, EQ Kill Switches, Crossfader Curves,
 * Auto-Mix, PFL Cue, and Live Set Recording.
 */
window.DJConsole = (function () {
  'use strict';

  const $ = (id) => document.getElementById(id);

  const HOT_CUE_COLORS = ['#ef4444', '#f59e0b', '#10b981', '#3b82f6'];
  const analysisCache = new Map();

  let api = null; // Injected bridge from player.js
  let animId = null;
  let autoMixAnimId = null;

  // Live Set Recorder state
  let mediaDest = null;
  let mediaRecorder = null;
  let recordedChunks = [];
  let recTimerId = null;
  let recStartTime = 0;

  function createDeckState(id) {
    return {
      id,
      track: null,
      bpm: 0,
      effectiveBpm: 0,
      firstBeat: 0,
      pitchPct: 0,       // -pitchRange .. +pitchRange
      pitchRange: 8,     // 8 | 16 | 50
      keyLock: true,
      cuePoint: 0,
      cuePreviewing: false,
      hotCues: [null, null, null, null],
      loopIn: null,
      loopOut: null,
      loopActive: false,
      loopBeats: 0,
      nudgeOffset: 0,
      tapTimes: [],
      overviewPeaks: null,
      detailPeaks: null,
      detailPeaksPerSec: 60
    };
  }

  const decks = {
    A: createDeckState('A'),
    B: createDeckState('B')
  };

  function formatMMSS(sec) {
    if (!isFinite(sec) || sec < 0) return '00:00';
    const m = Math.floor(sec / 60);
    const s = Math.floor(sec % 60);
    return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  }

  function formatRemain(cur, dur) {
    if (!isFinite(dur) || dur <= 0) return '-00:00';
    const rem = Math.max(0, dur - cur);
    return '-' + formatMMSS(rem);
  }

  function getAudioEl(deckId) {
    return api ? api.getAudioEl(deckId) : null;
  }

  // --- Audio Analysis: Waveform Peaks + Auto-BPM Detection ---
  function extractPeaks(channelData, sampleRate, overviewCount, detailPerSec) {
    const len = channelData.length;
    const duration = len / sampleRate;

    // Overview peaks (min/max pairs)
    const ovStep = Math.max(1, Math.floor(len / overviewCount));
    const overviewPeaks = new Float32Array(overviewCount * 2);
    for (let i = 0; i < overviewCount; i++) {
      const start = i * ovStep;
      const end = Math.min(len, start + ovStep);
      let min = 1, max = -1;
      for (let j = start; j < end; j += 4) {
        const v = channelData[j];
        if (v < min) min = v;
        if (v > max) max = v;
      }
      overviewPeaks[i * 2] = min;
      overviewPeaks[i * 2 + 1] = max;
    }

    // Detail peaks for scrolling waveform
    const detailCount = Math.max(1, Math.ceil(duration * detailPerSec));
    const detStep = Math.max(1, Math.floor(sampleRate / detailPerSec));
    const detailPeaks = new Float32Array(detailCount);
    for (let i = 0; i < detailCount; i++) {
      const start = i * detStep;
      const end = Math.min(len, start + detStep);
      let peak = 0;
      for (let j = start; j < end; j += 2) {
        const a = Math.abs(channelData[j]);
        if (a > peak) peak = a;
      }
      detailPeaks[i] = peak;
    }

    return { overviewPeaks, detailPeaks };
  }

  function detectBPM(channelData, sampleRate) {
    // Downsample energy envelope at ~200 Hz for fast autocorrelation
    const envRate = 200;
    const hop = Math.max(1, Math.floor(sampleRate / envRate));
    // Analyze up to 90 seconds from 10% into the track for speed & accuracy
    const maxSamples = Math.min(channelData.length, sampleRate * 90);
    const offsetSamples = channelData.length > sampleRate * 100 ? Math.floor(channelData.length * 0.1) : 0;
    const frames = Math.floor(maxSamples / hop);
    if (frames < envRate * 4) return { bpm: 120, firstBeat: 0 };

    const env = new Float32Array(frames);
    for (let i = 0; i < frames; i++) {
      let sum = 0;
      const base = offsetSamples + i * hop;
      for (let j = 0; j < hop; j += 4) {
        const s = channelData[base + j] || 0;
        sum += s * s;
      }
      env[i] = Math.sqrt(sum / (hop / 4));
    }

    // Onset difference (half-wave rectified)
    const onset = new Float32Array(frames);
    for (let i = 1; i < frames; i++) {
      const d = env[i] - env[i - 1];
      onset[i] = d > 0 ? d : 0;
    }

    // Autocorrelation across 70..175 BPM
    const minLag = Math.floor((60 / 175) * envRate);
    const maxLag = Math.ceil((60 / 70) * envRate);
    let bestLag = Math.round((60 / 120) * envRate);
    let bestScore = -1;

    for (let lag = minLag; lag <= maxLag; lag++) {
      let corr = 0;
      const limit = frames - lag;
      for (let i = 0; i < limit; i++) {
        corr += onset[i] * onset[i + lag];
      }
      // Slight perceptual weight favoring 95-145 BPM
      const bpmCand = (60 * envRate) / lag;
      const weight = (bpmCand >= 92 && bpmCand <= 148) ? 1.12 : 1.0;
      const score = corr * weight;
      if (score > bestScore) {
        bestScore = score;
        bestLag = lag;
      }
    }

    let bpm = (60 * envRate) / bestLag;
    while (bpm < 72) bpm *= 2;
    while (bpm > 172) bpm /= 2;
    bpm = Math.round(bpm * 10) / 10;

    // Estimate first strong beat offset
    let maxOnsetIdx = 0;
    let maxOnsetVal = 0;
    const beatFrames = Math.round((60 / bpm) * envRate);
    for (let i = 0; i < Math.min(frames, beatFrames * 2); i++) {
      if (onset[i] > maxOnsetVal) {
        maxOnsetVal = onset[i];
        maxOnsetIdx = i;
      }
    }
    const firstBeat = ((offsetSamples / sampleRate) + (maxOnsetIdx / envRate)) % (60 / bpm);

    return { bpm, firstBeat };
  }

  async function analyzeTrack(deckId, track) {
    const deck = decks[deckId];
    if (!track || !track.url) return;

    if (analysisCache.has(track.id)) {
      const cached = analysisCache.get(track.id);
      applyAnalysisToDeck(deckId, track.id, cached);
      return;
    }

    const bpmEl = $(`djBpm${deckId}`);
    if (bpmEl) bpmEl.textContent = '...';

    try {
      const ctx = api.ensurePipeline();
      let arrayBuf;
      if (track.file && track.file.arrayBuffer) {
        arrayBuf = await track.file.arrayBuffer();
      } else {
        const resp = await fetch(track.url);
        arrayBuf = await resp.arrayBuffer();
      }
      const audioBuf = await ctx.decodeAudioData(arrayBuf);
      const ch0 = audioBuf.getChannelData(0);
      const { overviewPeaks, detailPeaks } = extractPeaks(ch0, audioBuf.sampleRate, 380, deck.detailPeaksPerSec);
      const { bpm, firstBeat } = detectBPM(ch0, audioBuf.sampleRate);

      const result = { bpm, firstBeat, overviewPeaks, detailPeaks, duration: audioBuf.duration };
      analysisCache.set(track.id, result);
      if (deck.track && deck.track.id === track.id) {
        applyAnalysisToDeck(deckId, track.id, result);
      }
    } catch (err) {
      console.warn('DJ track analysis skipped:', err);
      if (bpmEl) bpmEl.textContent = '120.0';
      deck.bpm = 120;
      updateDeckBpmUI(deckId);
    }
  }

  function applyAnalysisToDeck(deckId, trackId, res) {
    const deck = decks[deckId];
    if (!deck.track || deck.track.id !== trackId) return;
    deck.bpm = res.bpm;
    deck.firstBeat = res.firstBeat;
    deck.overviewPeaks = res.overviewPeaks;
    deck.detailPeaks = res.detailPeaks;
    updateDeckBpmUI(deckId);
    drawOverviewWaveform(deckId);
  }

  // --- Deck State & Playback Rate ---
  function updatePlaybackRate(deckId) {
    const deck = decks[deckId];
    const el = getAudioEl(deckId);
    if (!el) return;
    const rate = Math.max(0.25, Math.min(2.5, 1 + (deck.pitchPct + deck.nudgeOffset) / 100));
    el.playbackRate = rate;
    if ('preservesPitch' in el) el.preservesPitch = deck.keyLock;
    else if ('mozPreservesPitch' in el) el.mozPreservesPitch = deck.keyLock;
    else if ('webkitPreservesPitch' in el) el.webkitPreservesPitch = deck.keyLock;
    updateDeckBpmUI(deckId);
  }

  function updateDeckBpmUI(deckId) {
    const deck = decks[deckId];
    const rate = 1 + deck.pitchPct / 100;
    deck.effectiveBpm = deck.bpm > 0 ? Math.round(deck.bpm * rate * 10) / 10 : 0;

    const bpmEl = $(`djBpm${deckId}`);
    const pitchEl = $(`djPitchVal${deckId}`);
    if (bpmEl) bpmEl.textContent = deck.effectiveBpm > 0 ? deck.effectiveBpm.toFixed(1) : '---';
    if (pitchEl) {
      const sign = deck.pitchPct > 0 ? '+' : '';
      pitchEl.textContent = `${sign}${deck.pitchPct.toFixed(1)}%`;
    }
  }

  function onTrackLoaded(deckId, track) {
    const deck = decks[deckId];
    deck.track = track;
    deck.cuePoint = 0;
    deck.hotCues = [null, null, null, null];
    deck.loopIn = null;
    deck.loopOut = null;
    deck.loopActive = false;
    deck.loopBeats = 0;
    deck.overviewPeaks = null;
    deck.detailPeaks = null;
    deck.bpm = 0;
    deck.effectiveBpm = 0;

    const titleEl = $(`djDeckTitle${deckId}`);
    const badgeEl = $(`djDeckBadge${deckId}`);
    if (titleEl) titleEl.textContent = track ? track.title : `Nenhuma faixa no Deck ${deckId}`;
    if (badgeEl) badgeEl.textContent = track && track.ext ? track.ext.toUpperCase() : `DECK ${deckId}`;

    // Enable deck controls
    [`djPlay${deckId}`, `djCue${deckId}`, `djSync${deckId}`, `djSeek${deckId}`, `djLoopIn${deckId}`, `djLoopOut${deckId}`,
     `djLoopExit${deckId}`, `djTap${deckId}`, `djHalfBpm${deckId}`, `djDoubleBpm${deckId}`,
     `djBendDown${deckId}`, `djBendUp${deckId}`].forEach(id => {
      if ($(id)) $(id).disabled = !track;
    });
    $(`djBeatJump${deckId}`)?.querySelectorAll('button').forEach(btn => {
      btn.disabled = !track;
    });

    renderHotCues(deckId);
    renderLoopUI(deckId);
    updatePlaybackRate(deckId);
    drawOverviewWaveform(deckId);

    if (track) {
      analyzeTrack(deckId, track);
    }
  }

  // --- Hot Cues ---
  function renderHotCues(deckId) {
    const deck = decks[deckId];
    const container = $(`djHotCues${deckId}`);
    if (!container) return;
    container.innerHTML = deck.hotCues.map((t, i) => {
      const isSet = t !== null;
      const color = HOT_CUE_COLORS[i];
      return `<button type="button" class="dj-hotcue-btn ${isSet ? 'set' : ''}" data-hc="${i}" style="--hc-color:${color}" title="${isSet ? `Hot Cue ${i + 1}: ${formatMMSS(t)} (Shift+Click para limpar)` : `Definir Hot Cue ${i + 1}`}">
        <span class="hc-num">${i + 1}</span>
        <span class="hc-time">${isSet ? formatMMSS(t) : '---'}</span>
        ${isSet ? `<span class="hc-clear" data-hc-clear="${i}" title="Limpar Hot Cue ${i + 1}">×</span>` : ''}
      </button>`;
    }).join('');
  }

  function triggerHotCue(deckId, idx, clearOnly = false) {
    const deck = decks[deckId];
    const el = getAudioEl(deckId);
    if (!deck.track || !el) return;
    if (clearOnly) {
      deck.hotCues[idx] = null;
      renderHotCues(deckId);
      drawOverviewWaveform(deckId);
      return;
    }
    if (deck.hotCues[idx] === null) {
      deck.hotCues[idx] = el.currentTime || 0;
      renderHotCues(deckId);
      drawOverviewWaveform(deckId);
      api.notify(`Deck ${deckId}: Hot Cue ${idx + 1} definido em ${formatMMSS(deck.hotCues[idx])}`);
    } else {
      el.currentTime = deck.hotCues[idx];
      if (el.paused) {
        el.play().catch(() => {});
      }
    }
  }

  // --- Auto-Loop & Manual Loop ---
  function renderLoopUI(deckId) {
    const deck = decks[deckId];
    const exitBtn = $(`djLoopExit${deckId}`);
    if (exitBtn) {
      exitBtn.classList.toggle('active', deck.loopActive);
      exitBtn.textContent = deck.loopActive ? 'EXIT' : 'RELOOP';
    }
    const quickBtn = $(`djLoopQuick${deckId}`);
    if (quickBtn) {
      quickBtn.classList.toggle('active', deck.loopActive);
      quickBtn.textContent = deck.loopActive ? 'LOOP ON' : 'LOOP';
    }
    const bar = $(`djAutoLoopBar${deckId}`);
    if (bar) {
      bar.querySelectorAll('[data-beats]').forEach(btn => {
        const b = parseFloat(btn.getAttribute('data-beats'));
        btn.classList.toggle('active', deck.loopActive && deck.loopBeats === b);
      });
    }
  }

  function setAutoLoop(deckId, beats) {
    const deck = decks[deckId];
    const el = getAudioEl(deckId);
    if (!deck.track || !el || !isFinite(el.duration)) return;

    if (deck.loopActive && deck.loopBeats === beats) {
      deck.loopActive = false;
      deck.loopBeats = 0;
      renderLoopUI(deckId);
      drawOverviewWaveform(deckId);
      return;
    }

    const bpm = deck.bpm > 0 ? deck.bpm : 120;
    const beatSec = 60 / bpm;
    const loopLen = beatSec * beats;
    const cur = el.currentTime || 0;
    deck.loopIn = cur;
    deck.loopOut = Math.min(el.duration, cur + loopLen);
    deck.loopBeats = beats;
    deck.loopActive = deck.loopOut > deck.loopIn + 0.05;
    renderLoopUI(deckId);
    drawOverviewWaveform(deckId);
  }

  function resizeLoop(deckId, factor) {
    const deck = decks[deckId];
    if (deck.loopIn === null || deck.loopOut === null) return;
    const len = (deck.loopOut - deck.loopIn) * factor;
    if (len < 0.04 || len > 120) return;
    deck.loopOut = deck.loopIn + len;
    if (deck.loopBeats > 0) deck.loopBeats = deck.loopBeats * factor;
    renderLoopUI(deckId);
    drawOverviewWaveform(deckId);
  }

  // --- Beat Sync ---
  function syncDeck(deckId) {
    const otherId = deckId === 'A' ? 'B' : 'A';
    const deck = decks[deckId];
    const other = decks[otherId];
    if (!deck.track || !other.track || deck.bpm <= 0 || other.effectiveBpm <= 0) {
      api.notify('Carregue faixas com BPM detectado nos dois decks para sincronizar.');
      return;
    }
    const targetRate = other.effectiveBpm / deck.bpm;
    const newPitch = Math.max(-deck.pitchRange, Math.min(deck.pitchRange, (targetRate - 1) * 100));
    deck.pitchPct = Math.round(newPitch * 10) / 10;
    const slider = $(`djPitch${deckId}`);
    if (slider) slider.value = String(deck.pitchPct);
    updatePlaybackRate(deckId);

    // Phase-align beat if both are playing
    const el = getAudioEl(deckId);
    const otherEl = getAudioEl(otherId);
    if (el && otherEl && !otherEl.paused && deck.bpm > 0 && other.bpm > 0) {
      const beatSecOther = 60 / other.effectiveBpm;
      const otherPhase = ((otherEl.currentTime - other.firstBeat) % beatSecOther + beatSecOther) % beatSecOther;
      const beatSecSelf = 60 / deck.effectiveBpm;
      const selfPhase = ((el.currentTime - deck.firstBeat) % beatSecSelf + beatSecSelf) % beatSecSelf;
      let diff = otherPhase - selfPhase;
      if (diff > beatSecSelf / 2) diff -= beatSecSelf;
      if (diff < -beatSecSelf / 2) diff += beatSecSelf;
      if (isFinite(el.duration)) {
        el.currentTime = Math.max(0, Math.min(el.duration, el.currentTime + diff));
      }
    }

    api.notify(`Deck ${deckId} sincronizado em ${other.effectiveBpm.toFixed(1)} BPM`);
  }

  // --- Auto-Mix ---
  function toggleAutoMix() {
    if (autoMixAnimId) {
      cancelAnimationFrame(autoMixAnimId);
      autoMixAnimId = null;
      $('djAutoMixBtn')?.classList.remove('active');
      api.notify('Auto-Mix cancelado.');
      return;
    }
    const elA = getAudioEl('A');
    const elB = getAudioEl('B');
    if (!decks.A.track || !decks.B.track) {
      api.notify('Carregue faixas nos Decks A e B para usar o Auto-Mix.');
      return;
    }
    const curCross = api.getCrossfader();
    const targetCross = curCross <= 0 ? 1 : -1;
    const targetDeck = targetCross > 0 ? 'B' : 'A';
    const targetEl = targetDeck === 'B' ? elB : elA;
    if (targetEl && targetEl.paused) {
      targetEl.play().catch(() => {});
    }

    $('djAutoMixBtn')?.classList.add('active');
    const startTime = performance.now();
    const durationMs = 6000;
    const step = (now) => {
      const t = Math.min(1, (now - startTime) / durationMs);
      // Smooth ease-in-out
      const ease = t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
      const val = curCross + (targetCross - curCross) * ease;
      api.setCrossfader(val);
      if (t < 1) {
        autoMixAnimId = requestAnimationFrame(step);
      } else {
        autoMixAnimId = null;
        $('djAutoMixBtn')?.classList.remove('active');
        api.notify(`Auto-Mix concluído no Deck ${targetDeck}!`);
      }
    };
    autoMixAnimId = requestAnimationFrame(step);
    api.notify(`Auto-Mix iniciando transição para Deck ${targetDeck}...`);
  }

  // --- Live Mix Recording ---
  function toggleRecording() {
    const btn = $('djRecBtn');
    const timerEl = $('djRecTimer');
    if (mediaRecorder && mediaRecorder.state === 'recording') {
      mediaRecorder.stop();
      clearInterval(recTimerId);
      btn?.classList.remove('recording');
      if (timerEl) timerEl.textContent = '00:00';
      return;
    }

    const ctx = api.ensurePipeline();
    const masterTap = api.getMasterTapNode();
    if (!masterTap) return;

    if (!mediaDest) {
      mediaDest = ctx.createMediaStreamDestination();
      masterTap.connect(mediaDest);
    }

    recordedChunks = [];
    const mimeType = MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
      ? 'audio/webm;codecs=opus'
      : (MediaRecorder.isTypeSupported('audio/webm') ? 'audio/webm' : '');

    try {
      mediaRecorder = mimeType
        ? new MediaRecorder(mediaDest.stream, { mimeType })
        : new MediaRecorder(mediaDest.stream);
    } catch (err) {
      api.notify('Gravação ao vivo não suportada neste navegador.');
      return;
    }

    mediaRecorder.ondataavailable = (e) => {
      if (e.data && e.data.size > 0) recordedChunks.push(e.data);
    };
    mediaRecorder.onstop = () => {
      if (!recordedChunks.length) return;
      const blob = new Blob(recordedChunks, { type: mediaRecorder.mimeType || 'audio/webm' });
      const url = URL.createObjectURL(blob);
      const fname = `SonicForge_DJ_Set_${new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')}.webm`;
      const a = document.createElement('a');
      a.href = url;
      a.download = fname;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 5000);
      api.notify(`Set gravado salvo: ${fname}`);
    };

    mediaRecorder.start(500);
    recStartTime = Date.now();
    btn?.classList.add('recording');
    recTimerId = setInterval(() => {
      if (timerEl) timerEl.textContent = formatMMSS((Date.now() - recStartTime) / 1000);
    }, 500);
    api.notify('Gravação do Set DJ iniciada (REC)');
  }

  // --- Waveform & Jog Wheel Rendering ---
  function drawOverviewWaveform(deckId) {
    const canvas = $(`djOverview${deckId}`);
    if (!canvas) return;
    const dpr = window.devicePixelRatio || 1;
    const rect = canvas.getBoundingClientRect();
    const w = Math.max(200, Math.round(rect.width * dpr));
    const h = Math.max(36, Math.round(rect.height * dpr));
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
    const ctx = canvas.getContext('2d');
    ctx.clearRect(0, 0, w, h);

    const deck = decks[deckId];
    const color = deckId === 'A' ? '#00e5ff' : '#a855f7';
    const el = getAudioEl(deckId);
    const dur = el && isFinite(el.duration) ? el.duration : 0;
    const cur = el ? el.currentTime : 0;
    const midY = h / 2;

    if (deck.overviewPeaks && deck.overviewPeaks.length) {
      const bins = deck.overviewPeaks.length / 2;
      const barW = w / bins;
      const progressX = dur > 0 ? (cur / dur) * w : 0;
      for (let i = 0; i < bins; i++) {
        const min = deck.overviewPeaks[i * 2];
        const max = deck.overviewPeaks[i * 2 + 1];
        const x = i * barW;
        const top = midY - max * midY * 0.92;
        const bot = midY - min * midY * 0.92;
        ctx.fillStyle = x <= progressX ? color : 'rgba(148, 163, 184, 0.35)';
        ctx.fillRect(x, top, Math.max(1, barW - 0.5), Math.max(1.5, bot - top));
      }
    } else {
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.2)';
      ctx.beginPath();
      ctx.moveTo(0, midY);
      ctx.lineTo(w, midY);
      ctx.stroke();
    }

    // Loop region highlight
    if (dur > 0 && deck.loopActive && deck.loopIn !== null && deck.loopOut !== null) {
      const lx1 = (deck.loopIn / dur) * w;
      const lx2 = (deck.loopOut / dur) * w;
      ctx.fillStyle = 'rgba(16, 185, 129, 0.28)';
      ctx.fillRect(lx1, 0, Math.max(2, lx2 - lx1), h);
    }

    // Hot cue markers
    if (dur > 0) {
      deck.hotCues.forEach((t, i) => {
        if (t === null) return;
        const cx = (t / dur) * w;
        ctx.fillStyle = HOT_CUE_COLORS[i];
        ctx.fillRect(cx - 1, 0, 2.5 * dpr, h);
      });
    }

    // Playhead
    if (dur > 0) {
      const px = (cur / dur) * w;
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(px - 1, 0, 2 * dpr, h);
    }
  }

  function drawParallelWaveforms() {
    const canvas = $('djParallelWave');
    if (!canvas) return;
    const dpr = window.devicePixelRatio || 1;
    const rect = canvas.getBoundingClientRect();
    if (rect.width < 10 || rect.height < 10) return;
    const w = Math.round(rect.width * dpr);
    const h = Math.round(rect.height * dpr);
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
    const ctx = canvas.getContext('2d');
    ctx.clearRect(0, 0, w, h);

    // Subtle dark grid background
    ctx.fillStyle = '#070b12';
    ctx.fillRect(0, 0, w, h);

    const halfH = h / 2;
    const centerX = w / 2;
    const visibleSec = 8; // 4s past, 4s future
    const pxPerSec = w / visibleSec;

    ['A', 'B'].forEach((deckId, idx) => {
      const deck = decks[deckId];
      const el = getAudioEl(deckId);
      const yBase = idx === 0 ? halfH * 0.5 : halfH * 1.5;
      const maxAmp = halfH * 0.42;
      const color = deckId === 'A' ? '#00e5ff' : '#a855f7';
      const cur = el ? el.currentTime : 0;

      // Lane divider
      if (idx === 1) {
        ctx.strokeStyle = 'rgba(255,255,255,0.08)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(0, halfH);
        ctx.lineTo(w, halfH);
        ctx.stroke();
      }

      if (!deck.track) {
        ctx.fillStyle = 'rgba(148,163,184,0.35)';
        ctx.font = `${11 * dpr}px sans-serif`;
        ctx.fillText(`DECK ${deckId} — Arraste uma faixa ou clique em "${deckId}" na playlist`, 12 * dpr, yBase + 4 * dpr);
        return;
      }

      // Draw detail waveform
      if (deck.detailPeaks && deck.detailPeaks.length) {
        const pps = deck.detailPeaksPerSec;
        const startSec = cur - visibleSec / 2;
        const endSec = cur + visibleSec / 2;
        const startBin = Math.floor(startSec * pps);
        const endBin = Math.ceil(endSec * pps);
        const barW = Math.max(1.5, pxPerSec / pps);

        for (let b = startBin; b <= endBin; b++) {
          if (b < 0 || b >= deck.detailPeaks.length) continue;
          const t = b / pps;
          const x = centerX + (t - cur) * pxPerSec;
          const amp = deck.detailPeaks[b] * maxAmp;
          ctx.fillStyle = t < cur ? 'rgba(148, 163, 184, 0.45)' : color;
          ctx.fillRect(x, yBase - amp, barW, Math.max(2, amp * 2));
        }
      }

      // Beatgrid lines
      if (deck.bpm > 0) {
        const beatSec = 60 / deck.bpm;
        const startBeat = Math.floor((cur - visibleSec / 2 - deck.firstBeat) / beatSec);
        const endBeat = Math.ceil((cur + visibleSec / 2 - deck.firstBeat) / beatSec);
        const yTop = idx === 0 ? 0 : halfH;
        for (let beat = startBeat; beat <= endBeat; beat++) {
          const bt = deck.firstBeat + beat * beatSec;
          if (bt < 0) continue;
          const bx = centerX + (bt - cur) * pxPerSec;
          const isBar = ((beat % 4) + 4) % 4 === 0;
          ctx.strokeStyle = isBar ? 'rgba(255, 255, 255, 0.35)' : 'rgba(255, 255, 255, 0.1)';
          ctx.lineWidth = isBar ? 1.5 * dpr : 1;
          ctx.beginPath();
          ctx.moveTo(bx, yTop);
          ctx.lineTo(bx, yTop + halfH);
          ctx.stroke();
        }
      }

      // Loop region
      if (deck.loopActive && deck.loopIn !== null && deck.loopOut !== null) {
        const lx1 = centerX + (deck.loopIn - cur) * pxPerSec;
        const lx2 = centerX + (deck.loopOut - cur) * pxPerSec;
        const yTop = idx === 0 ? 0 : halfH;
        ctx.fillStyle = 'rgba(16, 185, 129, 0.22)';
        ctx.fillRect(lx1, yTop, lx2 - lx1, halfH);
      }

      // Hot Cues flags
      const yTop = idx === 0 ? 0 : halfH;
      deck.hotCues.forEach((t, i) => {
        if (t === null) return;
        const cx = centerX + (t - cur) * pxPerSec;
        if (cx < -10 || cx > w + 10) return;
        ctx.fillStyle = HOT_CUE_COLORS[i];
        ctx.fillRect(cx - 1, yTop, 2 * dpr, halfH);
        ctx.fillRect(cx - 1, yTop + 2 * dpr, 12 * dpr, 11 * dpr);
        ctx.fillStyle = '#070b12';
        ctx.font = `bold ${9 * dpr}px sans-serif`;
        ctx.fillText(String(i + 1), cx + 2 * dpr, yTop + 11 * dpr);
      });
    });

    // Center Playhead line
    ctx.strokeStyle = '#ff3b5c';
    ctx.lineWidth = 2 * dpr;
    ctx.beginPath();
    ctx.moveTo(centerX, 0);
    ctx.lineTo(centerX, h);
    ctx.stroke();
  }

  function updateDeckRuntimeUI(deckId) {
    const deck = decks[deckId];
    const el = getAudioEl(deckId);
    if (!el) return;

    // Loop enforcement
    if (deck.loopActive && deck.loopIn !== null && deck.loopOut !== null) {
      if (el.currentTime >= deck.loopOut) {
        el.currentTime = deck.loopIn;
      }
    }

    // Time displays
    const cur = el.currentTime || 0;
    const dur = isFinite(el.duration) ? el.duration : 0;
    const curEl = $(`djCurTime${deckId}`);
    const remEl = $(`djRemTime${deckId}`);
    if (curEl) curEl.textContent = formatMMSS(cur);
    if (remEl) remEl.textContent = formatRemain(cur, dur);

    // Seek bar sync
    const seekEl = $(`djSeek${deckId}`);
    if (seekEl && dur > 0) {
      seekEl.value = String((cur / dur) * 100);
    }

    // Play button state
    const playBtn = $(`djPlay${deckId}`);
    if (playBtn) {
      const playing = !el.paused;
      playBtn.classList.toggle('playing', playing);
      playBtn.textContent = playing ? '⏸' : '▶';
    }

    drawOverviewWaveform(deckId);
  }

  function startLoop() {
    if (animId) return;
    const tick = () => {
      if (api && api.isProMode()) {
        updateDeckRuntimeUI('A');
        updateDeckRuntimeUI('B');
        drawParallelWaveforms();
      }
      animId = requestAnimationFrame(tick);
    };
    animId = requestAnimationFrame(tick);
  }

  function bindDeckControls(deckId) {
    const deck = decks[deckId];

    // Deck Seek bar
    $(`djSeek${deckId}`)?.addEventListener('input', (e) => {
      const el = getAudioEl(deckId);
      if (!deck.track || !el || !isFinite(el.duration)) return;
      el.currentTime = (parseFloat(e.target.value) / 100) * el.duration;
    });

    // Beat Jump (-4b, -1b, +1b, +4b)
    $(`djBeatJump${deckId}`)?.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-jump]');
      if (!btn) return;
      const el = getAudioEl(deckId);
      if (!deck.track || !el || !isFinite(el.duration)) return;
      const beats = parseFloat(btn.getAttribute('data-jump')) || 0;
      const bpm = deck.bpm > 0 ? deck.bpm : 120;
      const deltaSec = (60 / bpm) * beats;
      el.currentTime = Math.max(0, Math.min(el.duration, (el.currentTime || 0) + deltaSec));
    });

    // Overview waveform click-to-seek
    $(`djOverview${deckId}`)?.addEventListener('click', (e) => {
      const el = getAudioEl(deckId);
      if (!deck.track || !el || !isFinite(el.duration)) return;
      const rect = e.currentTarget.getBoundingClientRect();
      const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
      el.currentTime = ratio * el.duration;
    });

    // Play / Pause
    $(`djPlay${deckId}`)?.addEventListener('click', () => api.toggleDeckPlay(deckId));

    // Pro DJ CUE button
    const cueBtn = $(`djCue${deckId}`);
    if (cueBtn) {
      cueBtn.addEventListener('pointerdown', () => {
        const el = getAudioEl(deckId);
        if (!deck.track || !el) return;
        if (!el.paused) {
          el.pause();
          el.currentTime = deck.cuePoint;
        } else if (Math.abs(el.currentTime - deck.cuePoint) > 0.12) {
          deck.cuePoint = el.currentTime;
          api.notify(`Deck ${deckId}: Cue definido em ${formatMMSS(deck.cuePoint)}`);
        } else {
          deck.cuePreviewing = true;
          el.play().catch(() => {});
        }
      });
      const stopCuePreview = () => {
        if (!deck.cuePreviewing) return;
        deck.cuePreviewing = false;
        const el = getAudioEl(deckId);
        if (el) {
          el.pause();
          el.currentTime = deck.cuePoint;
        }
      };
      cueBtn.addEventListener('pointerup', stopCuePreview);
      cueBtn.addEventListener('pointercancel', stopCuePreview);
      cueBtn.addEventListener('pointerleave', stopCuePreview);
    }

    // Sync
    $(`djSync${deckId}`)?.addEventListener('click', () => syncDeck(deckId));

    // Key Lock toggle
    $(`djKeyLock${deckId}`)?.addEventListener('click', (e) => {
      deck.keyLock = !deck.keyLock;
      e.currentTarget.classList.toggle('active', deck.keyLock);
      updatePlaybackRate(deckId);
    });

    // Pitch reset button
    $(`djPitchReset${deckId}`)?.addEventListener('click', () => {
      deck.pitchPct = 0;
      const slider = $(`djPitch${deckId}`);
      if (slider) slider.value = '0';
      updatePlaybackRate(deckId);
    });

    // Pitch fader + range + double click reset
    const pitchSlider = $(`djPitch${deckId}`);
    if (pitchSlider) {
      pitchSlider.addEventListener('input', () => {
        deck.pitchPct = parseFloat(pitchSlider.value) || 0;
        updatePlaybackRate(deckId);
      });
      pitchSlider.addEventListener('dblclick', () => {
        deck.pitchPct = 0;
        pitchSlider.value = '0';
        updatePlaybackRate(deckId);
      });
    }
    $(`djPitchRange${deckId}`)?.addEventListener('change', (e) => {
      deck.pitchRange = parseInt(e.target.value, 10) || 8;
      if (pitchSlider) {
        pitchSlider.min = String(-deck.pitchRange);
        pitchSlider.max = String(deck.pitchRange);
        deck.pitchPct = Math.max(-deck.pitchRange, Math.min(deck.pitchRange, deck.pitchPct));
        pitchSlider.value = String(deck.pitchPct);
      }
      updatePlaybackRate(deckId);
    });

    // Pitch bend - / +
    const bindBend = (btnId, offset) => {
      const btn = $(btnId);
      if (!btn) return;
      btn.addEventListener('pointerdown', () => {
        deck.nudgeOffset = offset;
        updatePlaybackRate(deckId);
      });
      const release = () => {
        deck.nudgeOffset = 0;
        updatePlaybackRate(deckId);
      };
      btn.addEventListener('pointerup', release);
      btn.addEventListener('pointercancel', release);
      btn.addEventListener('pointerleave', release);
    };
    bindBend(`djBendDown${deckId}`, -4);
    bindBend(`djBendUp${deckId}`, 4);

    // Tap Tempo & BPM x0.5 / x2
    $(`djTap${deckId}`)?.addEventListener('click', () => {
      const now = performance.now();
      deck.tapTimes = deck.tapTimes.filter(t => now - t < 2500);
      deck.tapTimes.push(now);
      if (deck.tapTimes.length >= 2) {
        let sum = 0;
        for (let i = 1; i < deck.tapTimes.length; i++) {
          sum += deck.tapTimes[i] - deck.tapTimes[i - 1];
        }
        const avgMs = sum / (deck.tapTimes.length - 1);
        const tapped = Math.round((60000 / avgMs) * 10) / 10;
        if (tapped >= 50 && tapped <= 220) {
          deck.bpm = tapped / (1 + deck.pitchPct / 100);
          updateDeckBpmUI(deckId);
        }
      }
    });
    $(`djHalfBpm${deckId}`)?.addEventListener('click', () => {
      if (deck.bpm > 40) { deck.bpm = Math.round(deck.bpm * 5) / 10; updateDeckBpmUI(deckId); }
    });
    $(`djDoubleBpm${deckId}`)?.addEventListener('click', () => {
      if (deck.bpm > 0 && deck.bpm < 120) { deck.bpm = Math.round(deck.bpm * 20) / 10; updateDeckBpmUI(deckId); }
    });

    // Hot Cues
    $(`djHotCues${deckId}`)?.addEventListener('click', (e) => {
      const clearEl = e.target.closest('[data-hc-clear]');
      if (clearEl) {
        e.stopPropagation();
        triggerHotCue(deckId, parseInt(clearEl.getAttribute('data-hc-clear'), 10), true);
        return;
      }
      const btn = e.target.closest('[data-hc]');
      if (btn) {
        triggerHotCue(deckId, parseInt(btn.getAttribute('data-hc'), 10), e.shiftKey);
      }
    });

    // Auto-Loop & Manual Loop
    $(`djLoopQuick${deckId}`)?.addEventListener('click', () => {
      const sel = $(`djAutoLoopSel${deckId}`);
      const beats = sel ? parseFloat(sel.value) : 4;
      setAutoLoop(deckId, beats);
    });
    $(`djAutoLoopSel${deckId}`)?.addEventListener('change', (e) => {
      if (deck.loopActive) {
        deck.loopActive = false;
        setAutoLoop(deckId, parseFloat(e.target.value));
      }
    });
    $(`djAutoLoopBar${deckId}`)?.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-beats]');
      if (btn) setAutoLoop(deckId, parseFloat(btn.getAttribute('data-beats')));
    });
    $(`djLoopIn${deckId}`)?.addEventListener('click', () => {
      const el = getAudioEl(deckId);
      if (!el) return;
      deck.loopIn = el.currentTime || 0;
      api.notify(`Deck ${deckId}: Loop IN em ${formatMMSS(deck.loopIn)}`);
    });
    $(`djLoopOut${deckId}`)?.addEventListener('click', () => {
      const el = getAudioEl(deckId);
      if (!el) return;
      const out = el.currentTime || 0;
      if (deck.loopIn === null || out <= deck.loopIn + 0.05) return;
      deck.loopOut = out;
      deck.loopBeats = 0;
      deck.loopActive = true;
      renderLoopUI(deckId);
      drawOverviewWaveform(deckId);
    });
    $(`djLoopExit${deckId}`)?.addEventListener('click', () => {
      if (deck.loopIn === null || deck.loopOut === null) return;
      deck.loopActive = !deck.loopActive;
      renderLoopUI(deckId);
      drawOverviewWaveform(deckId);
    });
    $(`djLoopHalf${deckId}`)?.addEventListener('click', () => resizeLoop(deckId, 0.5));
    $(`djLoopDouble${deckId}`)?.addEventListener('click', () => resizeLoop(deckId, 2));

    // Load Selected / Open File / Drag-and-drop onto Deck
    $(`djLoadSel${deckId}`)?.addEventListener('click', () => api.loadSelectedToDeck(deckId));
    $(`djFile${deckId}`)?.addEventListener('change', (e) => {
      const file = e.target.files[0];
      if (file) api.loadFileToDeck(deckId, file);
      e.target.value = '';
    });

    const deckEl = $(`djDeck${deckId}`);
    if (deckEl) {
      deckEl.addEventListener('dragover', (e) => {
        e.preventDefault();
        deckEl.classList.add('drag-over');
      });
      deckEl.addEventListener('dragleave', () => deckEl.classList.remove('drag-over'));
      deckEl.addEventListener('drop', (e) => {
        e.preventDefault();
        deckEl.classList.remove('drag-over');
        const trackId = e.dataTransfer?.getData('text/dj-track-id');
        if (trackId) {
          api.loadTrackIdToDeck(deckId, trackId);
        } else if (e.dataTransfer?.files?.length) {
          api.loadFileToDeck(deckId, e.dataTransfer.files[0]);
        }
      });
    }
  }

  // --- 3 Viable DJ Layouts Switcher ---
  let currentLayout = 'classic'; // 'classic' | 'split' | 'performance'
  let playlistHidden = false;

  function setDjLayout(layout) {
    currentLayout = ['classic', 'split', 'performance'].includes(layout) ? layout : 'classic';
    const playerLayout = $('playerLayout');
    const mixerPanel = $('plProMixerPanel');
    if (playerLayout) playerLayout.setAttribute('data-dj-layout', currentLayout);
    if (mixerPanel) mixerPanel.setAttribute('data-dj-layout', currentLayout);

    $('djLayoutSwitcher')?.querySelectorAll('[data-layout]').forEach(btn => {
      const active = btn.getAttribute('data-layout') === currentLayout;
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-pressed', String(active));
    });
    try { localStorage.setItem('sonicforge_dj_layout_v1', currentLayout); } catch (_) {}
  }

  function init(bridge) {
    api = bridge;
    bindDeckControls('A');
    bindDeckControls('B');

    $('djAutoMixBtn')?.addEventListener('click', toggleAutoMix);
    $('djRecBtn')?.addEventListener('click', toggleRecording);

    $('djLayoutSwitcher')?.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-layout]');
      if (btn) setDjLayout(btn.getAttribute('data-layout'));
    });

    $('djTogglePlaylistBtn')?.addEventListener('click', (e) => {
      playlistHidden = !playlistHidden;
      $('playerLayout')?.classList.toggle('dj-hide-playlist', playlistHidden);
      e.currentTarget.classList.toggle('active', !playlistHidden);
      e.currentTarget.textContent = playlistHidden ? 'Mostrar Playlist' : 'Ocultar Playlist';
    });

    try {
      const saved = localStorage.getItem('sonicforge_dj_layout_v1');
      if (saved) setDjLayout(saved);
      else setDjLayout('classic');
    } catch (_) {
      setDjLayout('classic');
    }

    initBlockResizers();
    renderHotCues('A');
    renderHotCues('B');
    startLoop();
  }

  // --- Customizable Block Resizing (Drag Splitters + +/- Buttons + Maximize) ---
  const SIZES_KEY = 'sonicforge_dj_sizes_v1';
  const DEFAULT_SIZES = {
    waveH: 68,
    colA: 1,
    colMix: 310,
    colB: 1,
    consoleH: 0,
    playlistH: 260,
    splitPct: 64,
    maximized: null
  };
  let blockSizes = { ...DEFAULT_SIZES };

  function saveBlockSizes() {
    try { localStorage.setItem(SIZES_KEY, JSON.stringify(blockSizes)); } catch (_) {}
  }

  function applyBlockSizes() {
    const layout = $('playerLayout');
    const mixer = $('plProMixerPanel');
    if (!layout || !mixer) return;

    const s = blockSizes;
    mixer.style.setProperty('--dj-wave-h', `${Math.round(s.waveH)}px`);
    mixer.style.setProperty('--dj-col-a', `${s.colA.toFixed(2)}fr`);
    mixer.style.setProperty('--dj-col-mix', `${Math.round(s.colMix)}px`);
    mixer.style.setProperty('--dj-col-b', `${s.colB.toFixed(2)}fr`);
    mixer.style.setProperty('--dj-console-h', s.consoleH > 0 ? `${Math.round(s.consoleH)}px` : 'auto');

    layout.style.setProperty('--dj-split-pct', `${Math.round(s.splitPct)}%`);
    layout.style.setProperty('--dj-playlist-h', `${Math.round(s.playlistH)}px`);

    if (s.maximized) {
      layout.setAttribute('data-dj-max', s.maximized);
    } else {
      layout.removeAttribute('data-dj-max');
    }

    document.querySelectorAll('[data-max]').forEach(btn => {
      const isMax = s.maximized && btn.getAttribute('data-max') === s.maximized;
      btn.classList.toggle('active', Boolean(isMax));
    });
  }

  function initBlockResizers() {
    try {
      const saved = JSON.parse(localStorage.getItem(SIZES_KEY) || 'null');
      if (saved) blockSizes = { ...DEFAULT_SIZES, ...saved };
    } catch (_) {}
    applyBlockSizes();

    const clamp = (v, min, max) => Math.max(min, Math.min(max, v));

    // +/- Quick Resize Buttons
    $('playerLayout')?.addEventListener('click', (e) => {
      const szBtn = e.target.closest('[data-resize]');
      if (szBtn) {
        const target = szBtn.getAttribute('data-resize');
        const dir = parseInt(szBtn.getAttribute('data-dir'), 10) || 1;
        if (target === 'wave') {
          blockSizes.waveH = clamp(blockSizes.waveH + dir * 24, 42, 260);
        } else if (target === 'colA') {
          blockSizes.colA = clamp(blockSizes.colA + dir * 0.2, 0.45, 2.4);
        } else if (target === 'colMix') {
          blockSizes.colMix = clamp(blockSizes.colMix + dir * 32, 220, 520);
        } else if (target === 'colB') {
          blockSizes.colB = clamp(blockSizes.colB + dir * 0.2, 0.45, 2.4);
        } else if (target === 'playlist') {
          if (currentLayout === 'split') {
            blockSizes.splitPct = clamp(blockSizes.splitPct - dir * 5, 35, 82);
          } else {
            blockSizes.playlistH = clamp(blockSizes.playlistH + dir * 50, 140, 700);
          }
        }
        applyBlockSizes();
        saveBlockSizes();
        return;
      }

      const maxBtn = e.target.closest('[data-max]');
      if (maxBtn) {
        const key = maxBtn.getAttribute('data-max');
        blockSizes.maximized = blockSizes.maximized === key ? null : key;
        applyBlockSizes();
        saveBlockSizes();
      }
    });

    $('djResetSizesBtn')?.addEventListener('click', () => {
      blockSizes = { ...DEFAULT_SIZES };
      applyBlockSizes();
      saveBlockSizes();
      if (api?.notify) api.notify('Tamanhos dos blocos restaurados.');
    });

    // Helper for pointer-based drag splitters (Mouse + Touch)
    const bindSplitter = (elId, onDrag) => {
      const el = $(elId);
      if (!el) return;
      let startX = 0, startY = 0, snapshot = null;

      const onDown = (e) => {
        e.preventDefault();
        startX = e.clientX;
        startY = e.clientY;
        snapshot = { ...blockSizes };
        el.classList.add('dragging');
        el.setPointerCapture?.(e.pointerId);
      };
      const onMove = (e) => {
        if (!snapshot) return;
        onDrag(e.clientX - startX, e.clientY - startY, snapshot);
        applyBlockSizes();
      };
      const onUp = () => {
        if (!snapshot) return;
        snapshot = null;
        el.classList.remove('dragging');
        saveBlockSizes();
      };
      el.addEventListener('pointerdown', onDown);
      el.addEventListener('pointermove', onMove);
      el.addEventListener('pointerup', onUp);
      el.addEventListener('pointercancel', onUp);
    };

    bindSplitter('djSplitWave', (_dx, dy, snap) => {
      blockSizes.waveH = clamp(snap.waveH + dy, 42, 260);
    });

    bindSplitter('djSplitColA', (dx, _dy, snap) => {
      const gridW = $('plProMixerPanel')?.querySelector('.dj-hardware-grid')?.clientWidth || 1000;
      const deltaFr = (dx / gridW) * 2.5;
      blockSizes.colA = clamp(snap.colA + deltaFr, 0.45, 2.4);
      blockSizes.colMix = clamp(snap.colMix - dx * 0.4, 220, 520);
    });

    bindSplitter('djSplitColB', (dx, _dy, snap) => {
      const gridW = $('plProMixerPanel')?.querySelector('.dj-hardware-grid')?.clientWidth || 1000;
      const deltaFr = (dx / gridW) * 2.5;
      blockSizes.colMix = clamp(snap.colMix + dx * 0.4, 220, 520);
      blockSizes.colB = clamp(snap.colB - deltaFr, 0.45, 2.4);
    });

    bindSplitter('djSplitMain', (dx, dy, snap) => {
      if (currentLayout === 'split') {
        const totalW = $('playerLayout')?.clientWidth || 1200;
        blockSizes.splitPct = clamp(snap.splitPct + (dx / totalW) * 100, 35, 82);
      } else {
        const baseH = snap.consoleH > 0 ? snap.consoleH : ($('plProMixerPanel')?.clientHeight || 420);
        blockSizes.consoleH = clamp(baseH + dy, 200, 900);
        blockSizes.playlistH = clamp(snap.playlistH - dy * 0.5, 140, 700);
      }
    });
  }

  return {
    init,
    onTrackLoaded,
    triggerHotCue,
    setAutoLoop,
    syncDeck,
    toggleAutoMix,
    getDeckState: (id) => decks[id],
    cancelAutoMix: () => {
      if (autoMixAnimId) {
        cancelAnimationFrame(autoMixAnimId);
        autoMixAnimId = null;
        $('djAutoMixBtn')?.classList.remove('active');
      }
    }
  };
})();
