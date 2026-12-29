/**
 * player.js — Pro Music Player & Playlist Organizer
 * Uses HTMLAudioElement + Web Audio API (3-Band EQ Presets + FFT Visualizer)
 */
window.MusicPlayer = (function () {
  'use strict';

  const $ = (id) => document.getElementById(id);

  const EQ_PRESETS = {
    flat:       { low: 0, mid: 0, high: 0 },
    bass:       { low: 7, mid: -1, high: 1 },
    vocal:      { low: -3, mid: 5, high: 3 },
    rock:       { low: 5, mid: -2, high: 5 },
    electronic: { low: 6, mid: 1, high: 6 },
    classical:  { low: 3, mid: 0, high: 4 }
  };

  let playlists = [
    { id: 'default', name: 'Lista Principal', tracks: [] }
  ];
  let activeListId = 'default';
  let syncMode = 'sync-track'; // 'sync-track' | 'sync-list' | 'independent'
  let modeListMap = { simple: 'default', master: 'default', mixer: 'default', pro: 'default' };
  let currentTrackId = null;
  let selectedTrackId = null;
  let shuffleOn = false;
  let repeatMode = 'off'; // 'off' | 'all' | 'one'
  let playOrderMode = 'sequence'; // 'sequence' | 'shuffle' | 'single-stop'
  let isMuted = false;
  let lastVolume = 0.85;
  let searchQuery = '';
  let dragTrackId = null;

  // Web Audio nodes for Player (Deck A + Pro Mixer + Deck B + Master)
  let audioEl = null;
  let audioElB = null;
  let playerCtx = null;
  let mediaSrc = null;
  let mediaSrcB = null;
  let eqLow = null;
  let eqMid = null;
  let eqHigh = null;
  let gainNode = null;
  let analyser = null;
  let visAnimId = null;
  let visMode = 'bars'; // 'bars' | 'wave' | 'mirror' | 'circle' | 'led'

  let playerMode = 'simple'; // 'simple' | 'pro'
  let shortcutsEnabled = true;

  // Pro Mixer Web Audio nodes
  let mixerNodes = null;
  const mixerState = {
    gainA: 1, highA: 0, midA: 0, lowA: 0, filterA: 0, panA: 0, faderA: 1,
    muteA: false, soloA: false, pflA: false, killHighA: false, killMidA: false, killLowA: false,
    gainB: 1, highB: 0, midB: 0, lowB: 0, filterB: 0, panB: 0, faderB: 1,
    muteB: false, soloB: false, pflB: false, killHighB: false, killMidB: false, killLowB: false,
    masterFader: 0.9,
    crossfader: -1, // -1 (A) to +1 (B)
    crossCurve: 'power', // 'power' | 'blend' | 'scratch'
    cueMix: 0.5,
    limiterOn: true
  };
  let deckATrack = null;
  let deckBTrack = null;

  // 5 Live Effect Models state & nodes
  const activeEffects = new Set();
  let fxIntensity = 0.5;
  let fxNodes = null;

  // External callbacks set by app.js
  let onOpenInEditor = null;
  let onAddToBatch = null;
  let onNotify = null;
  let onBeforePlay = null;

  function notify(msg) {
    if (onNotify) onNotify(msg);
  }

  function formatMMSS(sec) {
    if (!isFinite(sec) || sec < 0) return '00:00';
    const m = Math.floor(sec / 60);
    const s = Math.floor(sec % 60);
    return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  }

  function getActiveList() {
    return playlists.find(l => l.id === activeListId) || playlists[0];
  }

  function getAndroidFolderPlugin() {
    return (window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.SonicForgeFolder) || null;
  }

  function notifyNativePlayback(playing, title) {
    try {
      const plugin = getAndroidFolderPlugin();
      if (plugin && typeof plugin.setPlaybackState === 'function') {
        plugin.setPlaybackState({ playing: !!playing, title: title || 'Reproduzindo áudio...' }).catch(() => {});
      }
    } catch (_) {}
    try {
      if ('mediaSession' in navigator) {
        navigator.mediaSession.playbackState = playing ? 'playing' : 'paused';
      }
    } catch (_) {}
  }

  function updateMediaSession(track) {
    if (!('mediaSession' in navigator) || !track) return;
    try {
      if (typeof MediaMetadata !== 'undefined') {
        navigator.mediaSession.metadata = new MediaMetadata({
          title: track.title || 'SonicForge PRO',
          artist: 'SonicForge PRO',
          album: (getActiveList() && getActiveList().name) || 'Biblioteca'
        });
      }
      navigator.mediaSession.setActionHandler('play', () => {
        if (audioEl && audioEl.paused) {
          ensureAudioPipeline();
          audioEl.play().catch(() => {});
        }
      });
      navigator.mediaSession.setActionHandler('pause', () => {
        if (audioEl && !audioEl.paused) audioEl.pause();
      });
      navigator.mediaSession.setActionHandler('previoustrack', () => playPrev());
      navigator.mediaSession.setActionHandler('nexttrack', () => playNext(false));
      navigator.mediaSession.setActionHandler('seekto', (details) => {
        if (audioEl && typeof details.seekTime === 'number' && isFinite(audioEl.duration)) {
          audioEl.currentTime = Math.max(0, Math.min(audioEl.duration, details.seekTime));
        }
      });
    } catch (_) {}
  }

  function base64ToArrayBuffer(b64) {
    const binary = atob(b64);
    const len = binary.length;
    const bytes = new Uint8Array(len);
    for (let i = 0; i < len; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    return bytes.buffer;
  }

  function ensureAudioPipeline() {
    if (!audioEl) {
      audioEl = new Audio();
      audioEl.preload = 'metadata';

      audioEl.addEventListener('timeupdate', updateSeekUI);
      audioEl.addEventListener('ended', handleTrackEnded);
      audioEl.addEventListener('play', () => {
        updatePlayPauseIcons(true);
        notifyNativePlayback(true, deckATrack ? deckATrack.title : 'Reproduzindo áudio...');
        if (!document.hidden) startVisualizer();
      });
      audioEl.addEventListener('pause', () => {
        updatePlayPauseIcons(false);
        const stillPlayingB = audioElB && !audioElB.paused;
        if (!stillPlayingB) notifyNativePlayback(false);
      });
    }

    if (!playerCtx) {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      try {
        playerCtx = new Ctx({ latencyHint: 'playback' });
      } catch (_) {
        playerCtx = new Ctx();
      }
      playerCtx.addEventListener('statechange', () => {
        if (!document.hidden && !nativePlaybackActive && (playerCtx.state === 'suspended' || playerCtx.state === 'interrupted')) {
          if ((audioEl && !audioEl.paused) || (audioElB && !audioElB.paused)) {
            playerCtx.resume().catch(() => {});
          }
        }
      });
      mediaSrc = playerCtx.createMediaElementSource(audioEl);

      eqLow = playerCtx.createBiquadFilter();
      eqLow.type = 'lowshelf';
      eqLow.frequency.value = 120;

      eqMid = playerCtx.createBiquadFilter();
      eqMid.type = 'peaking';
      eqMid.frequency.value = 1000;
      eqMid.Q.value = 1.0;

      eqHigh = playerCtx.createBiquadFilter();
      eqHigh.type = 'highshelf';
      eqHigh.frequency.value = 8000;

      gainNode = playerCtx.createGain();
      gainNode.gain.value = isMuted ? 0 : parseFloat($('plVolume').value);

      // Pro Mixer Channel A nodes
      const chAGain = playerCtx.createGain();
      const chALow = playerCtx.createBiquadFilter();
      chALow.type = 'lowshelf'; chALow.frequency.value = 120;
      const chAMid = playerCtx.createBiquadFilter();
      chAMid.type = 'peaking'; chAMid.frequency.value = 1000; chAMid.Q.value = 1.0;
      const chAHigh = playerCtx.createBiquadFilter();
      chAHigh.type = 'highshelf'; chAHigh.frequency.value = 8000;
      const chAFilter = playerCtx.createBiquadFilter();
      chAFilter.type = 'allpass'; chAFilter.Q.value = 2.4;
      const chAPan = playerCtx.createStereoPanner();
      const chAFader = playerCtx.createGain();
      const chAAnalyser = playerCtx.createAnalyser();
      chAAnalyser.fftSize = 256;

      // Pro Mixer Channel B nodes
      if (!audioElB) {
        audioElB = new Audio();
        audioElB.preload = 'metadata';
        audioElB.addEventListener('timeupdate', updateDeckBSeekUI);
        audioElB.addEventListener('ended', () => updateDeckBPlayBtn(false));
        audioElB.addEventListener('play', () => {
          updateDeckBPlayBtn(true);
          startVisualizer();
        });
        audioElB.addEventListener('pause', () => updateDeckBPlayBtn(false));
      }
      mediaSrcB = playerCtx.createMediaElementSource(audioElB);
      const chBGain = playerCtx.createGain();
      const chBLow = playerCtx.createBiquadFilter();
      chBLow.type = 'lowshelf'; chBLow.frequency.value = 120;
      const chBMid = playerCtx.createBiquadFilter();
      chBMid.type = 'peaking'; chBMid.frequency.value = 1000; chBMid.Q.value = 1.0;
      const chBHigh = playerCtx.createBiquadFilter();
      chBHigh.type = 'highshelf'; chBHigh.frequency.value = 8000;
      const chBFilter = playerCtx.createBiquadFilter();
      chBFilter.type = 'allpass'; chBFilter.Q.value = 2.4;
      const chBPan = playerCtx.createStereoPanner();
      const chBFader = playerCtx.createGain();
      const chBAnalyser = playerCtx.createAnalyser();
      chBAnalyser.fftSize = 256;

      // Master Bus & Transparent Limiter & Stereo VU
      const masterGain = playerCtx.createGain();
      const masterLimiter = playerCtx.createDynamicsCompressor();
      masterLimiter.threshold.value = -0.5;
      masterLimiter.knee.value = 6;
      masterLimiter.ratio.value = 6;
      masterLimiter.attack.value = 0.008;
      masterLimiter.release.value = 0.22;

      const isMobileAudio = /Android|iPhone|iPad|iPod|Mobi/i.test(navigator.userAgent || '');

      const masterSplitter = playerCtx.createChannelSplitter(2);
      const masterAnalyserL = playerCtx.createAnalyser();
      masterAnalyserL.fftSize = isMobileAudio ? 128 : 256;
      const masterAnalyserR = playerCtx.createAnalyser();
      masterAnalyserR.fftSize = isMobileAudio ? 128 : 256;

      analyser = playerCtx.createAnalyser();
      analyser.fftSize = isMobileAudio ? 256 : 512;
      analyser.minDecibels = -85;
      analyser.maxDecibels = -15;
      analyser.smoothingTimeConstant = isMobileAudio ? 0.72 : 0.78;

      // Live Effect Nodes — Lazy Send Routing (ZERO CPU cost when OFF!)
      const bassFilter = playerCtx.createBiquadFilter();
      bassFilter.type = 'lowshelf';
      bassFilter.frequency.value = 90;

      const subbassFilter = playerCtx.createBiquadFilter();
      subbassFilter.type = 'peaking';
      subbassFilter.frequency.value = 55;
      subbassFilter.Q.value = 1.3;

      const trebleFilter = playerCtx.createBiquadFilter();
      trebleFilter.type = 'highshelf';
      trebleFilter.frequency.value = 7000;

      const lofiHpf = playerCtx.createBiquadFilter();
      lofiHpf.type = 'highpass';
      lofiHpf.frequency.value = 20;

      const lofiLpf = playerCtx.createBiquadFilter();
      lofiLpf.type = 'lowpass';
      lofiLpf.frequency.value = 20000;

      const tremoloGain = playerCtx.createGain();
      tremoloGain.gain.value = 1.0;
      const tremoloLfo = playerCtx.createOscillator();
      tremoloLfo.frequency.value = 5.0;
      const tremoloDepth = playerCtx.createGain();
      tremoloDepth.gain.value = 0;
      tremoloLfo.connect(tremoloDepth);
      tremoloDepth.connect(tremoloGain.gain);
      tremoloLfo.start(0);

      const autoPanner = playerCtx.createStereoPanner();
      autoPanner.pan.value = 0;
      const autopanLfo = playerCtx.createOscillator();
      autopanLfo.frequency.value = 0.25;
      const autopanDepth = playerCtx.createGain();
      autopanDepth.gain.value = 0;
      autopanLfo.connect(autopanDepth);
      autopanDepth.connect(autoPanner.pan);
      autopanLfo.start(0);

      // Heavy send nodes created cleanly WITHOUT connecting until toggled ON
      const reverbWet = playerCtx.createGain();
      reverbWet.gain.value = 0;
      const convolver = playerCtx.createConvolver();
      // IR buffer is generated lazily only when user enables Reverb!

      const delayNode = playerCtx.createDelay(1.0);
      delayNode.delayTime.value = 0.28;
      const delayFeedback = playerCtx.createGain();
      delayFeedback.gain.value = 0.35;
      const delayWet = playerCtx.createGain();
      delayWet.gain.value = 0;
      delayNode.connect(delayFeedback);
      delayFeedback.connect(delayNode);
      delayNode.connect(delayWet);

      const spatialSplitter = playerCtx.createChannelSplitter(2);
      const spatialMerger = playerCtx.createChannelMerger(2);
      const spatialDelayR = playerCtx.createDelay(0.1);
      spatialDelayR.delayTime.value = 0.015;
      const spatialWet = playerCtx.createGain();
      spatialWet.gain.value = 0;
      spatialSplitter.connect(spatialMerger, 0, 0);
      spatialSplitter.connect(spatialDelayR, 1);
      spatialDelayR.connect(spatialMerger, 0, 1);
      spatialMerger.connect(spatialWet);

      const chorusDelay = playerCtx.createDelay(0.1);
      chorusDelay.delayTime.value = 0.018;
      const chorusLfo = playerCtx.createOscillator();
      chorusLfo.frequency.value = 1.2;
      const chorusDepth = playerCtx.createGain();
      chorusDepth.gain.value = 0.004;
      chorusLfo.connect(chorusDepth);
      chorusDepth.connect(chorusDelay.delayTime);
      chorusLfo.start(0);
      const chorusWet = playerCtx.createGain();
      chorusWet.gain.value = 0;
      chorusDelay.connect(chorusWet);

      const shaper = playerCtx.createWaveShaper();
      if (window.AudioDSP && window.AudioDSP.makeDriveCurve) {
        shaper.curve = window.AudioDSP.makeDriveCurve(45);
      }
      shaper.oversample = 'none'; // Zero mobile CPU resampling glitch
      const driveWet = playerCtx.createGain();
      driveWet.gain.value = 0;
      shaper.connect(driveWet);

      // Direct clean main path (zero unused parallel DSP loops!)
      mediaSrc.connect(eqLow);
      eqLow.connect(eqMid);
      eqMid.connect(eqHigh);
      eqHigh.connect(bassFilter);
      bassFilter.connect(subbassFilter);
      subbassFilter.connect(trebleFilter);
      trebleFilter.connect(lofiHpf);
      lofiHpf.connect(lofiLpf);
      lofiLpf.connect(tremoloGain);
      tremoloGain.connect(autoPanner);
      autoPanner.connect(gainNode);

      // Channel A chain (from Deck A gainNode)
      gainNode.connect(chAGain);
      chAGain.connect(chALow);
      chALow.connect(chAMid);
      chAMid.connect(chAHigh);
      chAHigh.connect(chAFilter);
      chAFilter.connect(chAPan);
      chAPan.connect(chAFader);
      chAFader.connect(chAAnalyser);
      chAFader.connect(masterGain);

      // Channel B chain
      mediaSrcB.connect(chBGain);
      chBGain.connect(chBLow);
      chBLow.connect(chBMid);
      chBMid.connect(chBHigh);
      chBHigh.connect(chBFilter);
      chBFilter.connect(chBPan);
      chBPan.connect(chBFader);
      chBFader.connect(chBAnalyser);
      chBFader.connect(masterGain);

      // Master chain
      masterGain.connect(masterLimiter);
      masterLimiter.connect(analyser);
      analyser.connect(playerCtx.destination);
      analyser.connect(masterSplitter);
      masterSplitter.connect(masterAnalyserL, 0);
      masterSplitter.connect(masterAnalyserR, 1);

      mixerNodes = {
        chAGain, chALow, chAMid, chAHigh, chAFilter, chAPan, chAFader, chAAnalyser,
        chBGain, chBLow, chBMid, chBHigh, chBFilter, chBPan, chBFader, chBAnalyser,
        masterGain, masterLimiter, masterAnalyserL, masterAnalyserR
      };

      fxNodes = {
        autoPanner, gainNode,
        bassFilter, subbassFilter, trebleFilter,
        lofiHpf, lofiLpf,
        tremoloDepth, autopanDepth,
        convolver, reverbWet,
        delayNode, delayWet,
        spatialSplitter, spatialWet,
        chorusDelay, chorusWet,
        shaper, driveWet,
        _connected: { reverb: false, delay: false, spatial: false, chorus: false, drive: false },
        _irReady: false
      };
      applyEqPreset($('plEqPreset').value);
      updateLiveEffects();
      applyMixerState();
    }

    if (playerCtx.state === 'suspended' || playerCtx.state === 'interrupted') {
      playerCtx.resume().catch(() => {});
    }
  }

  function applyEqPreset(presetKey) {
    if (!eqLow) return;
    const p = EQ_PRESETS[presetKey] || EQ_PRESETS.flat;
    const now = playerCtx.currentTime;
    eqLow.gain.setTargetAtTime(p.low, now, 0.02);
    eqMid.gain.setTargetAtTime(p.mid, now, 0.02);
    eqHigh.gain.setTargetAtTime(p.high, now, 0.02);
  }

  function toggleSendBus(key, on, inputNode, wetNode) {
    if (!fxNodes || !fxNodes._connected) return;
    const isConn = fxNodes._connected[key];
    if (on && !isConn) {
      if (key === 'reverb' && !fxNodes._irReady && window.AudioDSP) {
        fxNodes.convolver.buffer = window.AudioDSP.createImpulseResponse(playerCtx, 1.4, 2.5);
        fxNodes.convolver.connect(fxNodes.reverbWet);
        fxNodes._irReady = true;
      }
      try {
        fxNodes.autoPanner.connect(inputNode);
        wetNode.connect(fxNodes.gainNode);
        fxNodes._connected[key] = true;
      } catch (_) {}
    } else if (!on && isConn) {
      try {
        fxNodes.autoPanner.disconnect(inputNode);
        wetNode.disconnect(fxNodes.gainNode);
      } catch (_) {}
      fxNodes._connected[key] = false;
    }
  }

  function updateLiveEffects() {
    if (!fxNodes || !playerCtx) return;
    const now = playerCtx.currentTime;
    const amt = fxIntensity;

    const revOn = activeEffects.has('reverb');
    const delOn = activeEffects.has('delay');
    const spaOn = activeEffects.has('spatial');
    const choOn = activeEffects.has('chorus');
    const drvOn = activeEffects.has('drive');

    toggleSendBus('reverb', revOn, fxNodes.convolver, fxNodes.reverbWet);
    toggleSendBus('delay', delOn, fxNodes.delayNode, fxNodes.delayWet);
    toggleSendBus('spatial', spaOn, fxNodes.spatialSplitter, fxNodes.spatialWet);
    toggleSendBus('chorus', choOn, fxNodes.chorusDelay, fxNodes.chorusWet);
    toggleSendBus('drive', drvOn, fxNodes.shaper, fxNodes.driveWet);

    fxNodes.reverbWet.gain.setTargetAtTime(revOn ? 0.85 * amt : 0, now, 0.02);
    fxNodes.delayWet.gain.setTargetAtTime(delOn ? 0.7 * amt : 0, now, 0.02);
    fxNodes.bassFilter.gain.setTargetAtTime(activeEffects.has('bass') ? 13 * amt : 0, now, 0.02);
    fxNodes.spatialWet.gain.setTargetAtTime(spaOn ? 0.75 * amt : 0, now, 0.02);
    fxNodes.chorusWet.gain.setTargetAtTime(choOn ? 0.75 * amt : 0, now, 0.02);
    fxNodes.tremoloDepth.gain.setTargetAtTime(activeEffects.has('tremolo') ? 0.45 * amt : 0, now, 0.02);
    fxNodes.trebleFilter.gain.setTargetAtTime(activeEffects.has('treble') ? 13 * amt : 0, now, 0.02);
    fxNodes.driveWet.gain.setTargetAtTime(drvOn ? 0.65 * amt : 0, now, 0.02);
    fxNodes.autopanDepth.gain.setTargetAtTime(activeEffects.has('autopan') ? 0.95 * amt : 0, now, 0.02);
    fxNodes.subbassFilter.gain.setTargetAtTime(activeEffects.has('subbass') ? 14 * amt : 0, now, 0.02);

    if (activeEffects.has('lofi')) {
      fxNodes.lofiHpf.frequency.setTargetAtTime(20 + 480 * amt, now, 0.02);
      fxNodes.lofiLpf.frequency.setTargetAtTime(20000 - 16800 * amt, now, 0.02);
    } else {
      fxNodes.lofiHpf.frequency.setTargetAtTime(20, now, 0.02);
      fxNodes.lofiLpf.frequency.setTargetAtTime(20000, now, 0.02);
    }
  }

  function updatePlayPauseIcons(playing) {
    $('plIconPlay').classList.toggle('hidden', playing);
    $('plIconPause').classList.toggle('hidden', !playing);
    $('plBtnPlayPause').classList.toggle('playing', playing);
  }

  function updateSeekUI() {
    if (!audioEl) return;
    const cur = audioEl.currentTime || 0;
    const dur = audioEl.duration || 0;
    $('playerCurTime').textContent = formatMMSS(cur);
    $('playerTotTime').textContent = formatMMSS(dur);
    if (dur > 0) {
      $('playerSeek').max = dur;
      $('playerSeek').value = cur;
    }
  }

  /**
   * 5 Sound-Wave Visualizers: 'bars', 'wave', 'mirror', 'circle', 'led'
   */
  function drawVisualizerFrame(canvas, analyserNode, mode) {
    const dpr = window.devicePixelRatio || 1;
    const rect = canvas.getBoundingClientRect();
    if (canvas.width !== Math.floor(rect.width * dpr) || canvas.height !== Math.floor(rect.height * dpr)) {
      canvas.width = Math.max(1, Math.floor(rect.width * dpr));
      canvas.height = Math.max(1, Math.floor(rect.height * dpr));
    }

    const ctx = canvas.getContext('2d');
    const w = canvas.width;
    const h = canvas.height;
    ctx.clearRect(0, 0, w, h);

    const bins = analyserNode ? analyserNode.frequencyBinCount : 128;
    const freqData = new Uint8Array(bins);
    if (analyserNode) {
      analyserNode.getByteFrequencyData(freqData);
    }

    let maxBin = 0;
    let maxVal = 0;
    for (let i = 0; i < bins; i++) {
      if (freqData[i] > maxVal) {
        maxVal = freqData[i];
        maxBin = i;
      }
    }

    const isNativeVis = nativePlaybackActive && nativeIsPlaying && !analyserNode;
    const isIdle = !isNativeVis && (!analyserNode || maxVal === 0);
    const t = performance.now() * 0.0025;
    const getNorm = (idx, i) => {
      if (isNativeVis) {
        const w1 = Math.sin(t * 2.3 + i * 0.38);
        const w2 = Math.cos(t * 3.4 - i * 0.27);
        const w3 = Math.sin(t * 1.1 + i * 0.14);
        return Math.max(0.1, Math.min(0.95, 0.38 + 0.26 * Math.abs(w1) + 0.18 * Math.abs(w2) + 0.12 * w3));
      }
      if (isIdle) {
        return 0.12 + 0.08 * Math.sin(t + i * 0.45);
      }
      return Math.min(1, Math.pow(freqData[idx] / 255, 0.72));
    };

    if (mode === 'wave') {
      // 2. Oscilloscope Time-Domain Wave
      const timeData = analyserNode ? new Uint8Array(analyserNode.fftSize) : null;
      if (analyserNode && !isIdle) analyserNode.getByteTimeDomainData(timeData);
      ctx.lineWidth = 2.5 * dpr;
      ctx.strokeStyle = '#38bdf8';
      ctx.shadowColor = '#38bdf8';
      ctx.shadowBlur = 10 * dpr;
      ctx.beginPath();
      const len = timeData ? timeData.length : 128;
      const sliceW = w / len;
      for (let i = 0; i < len; i++) {
        const v = (timeData && !isIdle)
          ? (timeData[i] - 128) / 128.0
          : 0.12 * Math.sin(t * 2 + i * 0.18);
        const y = h / 2 + v * (h * 0.44);
        if (i === 0) ctx.moveTo(0, y);
        else ctx.lineTo(i * sliceW, y);
      }
      ctx.stroke();
      ctx.shadowBlur = 0;
    } else if (mode === 'mirror') {
      // 3. Mirrored Symmetrical Bars
      const bars = 52;
      const barW = w / bars;
      const midY = h / 2;
      const grad = ctx.createLinearGradient(0, 0, 0, h);
      grad.addColorStop(0, '#10b981');
      grad.addColorStop(0.5, '#38bdf8');
      grad.addColorStop(1, '#10b981');
      ctx.fillStyle = grad;

      for (let i = 0; i < bars; i++) {
        const idx = Math.floor((i / bars) * (bins * 0.7));
        const amp = getNorm(idx, i) * (h * 0.45);
        ctx.fillRect(i * barW + 1, midY - amp, Math.max(2, barW - 2), Math.max(2, amp * 2));
      }
    } else if (mode === 'circle') {
      // 4. Radial Circular Sound-Wave Ring
      const cx = w / 2;
      const cy = h / 2;
      const baseR = Math.min(w, h) * 0.22;
      const maxPulse = Math.min(w, h) * 0.25;
      const points = 64;

      ctx.strokeStyle = '#38bdf8';
      ctx.lineWidth = 2.4 * dpr;
      ctx.shadowColor = '#38bdf8';
      ctx.shadowBlur = 8 * dpr;
      ctx.beginPath();
      for (let i = 0; i <= points; i++) {
        const angle = (i / points) * Math.PI * 2;
        const idx = Math.floor(((i % points) / points) * (bins * 0.65));
        const r = baseR + getNorm(idx, i) * maxPulse;
        const x = cx + Math.cos(angle) * r;
        const y = cy + Math.sin(angle) * r;
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.closePath();
      ctx.fillStyle = 'rgba(56, 189, 248, 0.16)';
      ctx.fill();
      ctx.stroke();
      ctx.shadowBlur = 0;
    } else if (mode === 'led') {
      // 5. Segmented LED Matrix
      const cols = 32;
      const rows = 12;
      const colW = w / cols;
      const rowH = h / rows;
      for (let c = 0; c < cols; c++) {
        const idx = Math.floor((c / cols) * (bins * 0.7));
        const activeRows = Math.max(1, Math.round(getNorm(idx, c) * rows));
        for (let r = 0; r < activeRows; r++) {
          const ratio = r / rows;
          ctx.fillStyle = ratio > 0.75 ? '#ef4444' : (ratio > 0.5 ? '#f59e0b' : '#10b981');
          const y = h - (r + 1) * rowH + 1;
          ctx.fillRect(c * colW + 1.5, y, Math.max(2, colW - 3), Math.max(2, rowH - 2.5));
        }
      }
    } else {
      // 1. Classic Spectrum Bars ('bars')
      const bars = 48;
      const barW = w / bars;
      const grad = ctx.createLinearGradient(0, h, 0, 0);
      grad.addColorStop(0, '#0284c7');
      grad.addColorStop(0.55, '#38bdf8');
      grad.addColorStop(1, '#10b981');
      ctx.fillStyle = grad;

      for (let i = 0; i < bars; i++) {
        const idx = Math.floor((i / bars) * (bins * 0.7));
        const bh = Math.max(3 * dpr, getNorm(idx, i) * h * 0.92);
        ctx.fillRect(i * barW + 1, h - bh, Math.max(2, barW - 2), bh);
      }
    }

    return maxVal > 10 ? maxBin : -1;
  }

  function startVisualizer() {
    if (visAnimId) cancelAnimationFrame(visAnimId);
    if (document.hidden) {
      visAnimId = null;
      return;
    }
    const canvas = $('playerVisualizer');
    const isMob = /Android|iPhone|iPad|iPod|Mobi/i.test(navigator.userAgent || '');
    let frameCount = 0;

    const draw = () => {
      if (document.hidden) {
        visAnimId = null;
        return;
      }
      const activeA = audioEl && !audioEl.paused;
      const activeB = audioElB && !audioElB.paused;
      const activeNative = nativePlaybackActive && nativeIsPlaying;
      const playerHidden = $('playerView')?.classList.contains('hidden');

      if (!playerHidden) {
        // On mobile smartphones render visualizer at ~30fps to free CPU/GPU for silky-smooth audio
        if (!isMob || (frameCount++ % 2 === 0)) {
          drawVisualizerFrame(canvas, (activeA || activeB) ? analyser : null, visMode);
          if ((playerMode === 'pro' || playerMode === 'mixer') && mixerNodes) {
            updateMixerVuMeters();
          }
        }
      }

      if (activeA || activeB || activeNative) {
        visAnimId = requestAnimationFrame(draw);
      } else {
        visAnimId = null;
      }
    };
    draw();
  }

  let visResumeTimer = null;
  let nativePlaybackActive = false;
  let nativeIsPlaying = false;
  let nativePosSec = 0;
  let nativeDurSec = 0;
  let nativePollTimer = null;
  let nativeListenerRegistered = false;

  function canUseNativeAndroid() {
    // Always use unified Web Audio pipeline (audioEl + AudioContext + real AnalyserNode FFT)
    // so the Player spectrum stays 100% synced, switching to Master never stops/glitches audio,
    // and Android Doze/Standby never leaves a stale MediaPlayer service blocking playback.
    return false;
  }

  function updateNativeSeekUI(posSec, durSec) {
    nativePosSec = Math.max(0, posSec || 0);
    if (durSec > 0) nativeDurSec = durSec;
    const d = nativeDurSec || (deckATrack ? deckATrack.duration : 0) || 0;
    const seek = $('playerSeek');
    if (seek && d > 0) {
      seek.max = d;
      seek.value = Math.min(d, nativePosSec);
      seek.disabled = false;
    }
    if ($('playerCurTime')) $('playerCurTime').textContent = formatMMSS(nativePosSec);
    if ($('playerTotTime') && d > 0) $('playerTotTime').textContent = formatMMSS(d);
  }

  function stopNativePoll() {
    if (nativePollTimer) {
      clearInterval(nativePollTimer);
      nativePollTimer = null;
    }
  }

  function startNativePoll() {
    stopNativePoll();
    if (document.hidden || !nativePlaybackActive) return;
    nativePollTimer = setInterval(() => {
      if (document.hidden || !nativePlaybackActive) {
        stopNativePoll();
        return;
      }
      const p = getAndroidFolderPlugin();
      if (!p || typeof p.nativeGetState !== 'function') return;
      p.nativeGetState().then((st) => {
        if (!nativePlaybackActive || !st) return;
        nativeIsPlaying = !!st.playing;
        updatePlayPauseIcons(nativeIsPlaying);
        updateNativeSeekUI((st.positionMs || 0) / 1000, (st.durationMs || 0) / 1000);
      }).catch(() => {});
    }, 500);
  }

  function ensureNativeEventListener() {
    if (nativeListenerRegistered) return;
    const p = getAndroidFolderPlugin();
    if (!p || typeof p.addListener !== 'function') return;
    nativeListenerRegistered = true;
    p.addListener('nativeAudioEvent', (ev) => {
      if (!ev || !nativePlaybackActive) return;
      if (ev.type === 'play') {
        nativeIsPlaying = true;
        updatePlayPauseIcons(true);
        updateNativeSeekUI((ev.positionMs || 0) / 1000, (ev.durationMs || 0) / 1000);
        if (!document.hidden) {
          startNativePoll();
          startVisualizer();
        }
      } else if (ev.type === 'pause') {
        nativeIsPlaying = false;
        updatePlayPauseIcons(false);
        stopNativePoll();
      } else if (ev.type === 'ended') {
        nativeIsPlaying = false;
        stopNativePoll();
        handleTrackEnded();
      } else if (ev.type === 'next') {
        playNext(false);
      } else if (ev.type === 'prev') {
        playPrev();
      } else if (ev.type === 'time') {
        updateNativeSeekUI((ev.positionMs || 0) / 1000, (ev.durationMs || 0) / 1000);
      } else if (ev.type === 'error') {
        nativeIsPlaying = false;
        stopNativePoll();
        updatePlayPauseIcons(false);
        notify('Não foi possível reproduzir esta faixa nativamente.');
      }
    });
  }

  function stopNativeIfActive() {
    if (!nativePlaybackActive) return;
    nativePlaybackActive = false;
    nativeIsPlaying = false;
    stopNativePoll();
    const p = getAndroidFolderPlugin();
    if (p && typeof p.nativeStop === 'function') {
      p.nativeStop().catch(() => {});
    }
  }

  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      stopNativePoll();
      if (visResumeTimer) {
        clearTimeout(visResumeTimer);
        visResumeTimer = null;
      }
      if (visAnimId) {
        cancelAnimationFrame(visAnimId);
        visAnimId = null;
      }
      // Keep AudioContext running while Web Audio music plays so lock/unlock/app-switch stays seamless
      if (!nativePlaybackActive && playerCtx && playerCtx.state === 'suspended' && ((audioEl && !audioEl.paused) || (audioElB && !audioElB.paused))) {
        playerCtx.resume().catch(() => {});
      }
    } else if (nativePlaybackActive) {
      if (nativeIsPlaying) {
        startNativePoll();
        startVisualizer();
      }
    } else if ((audioEl && !audioEl.paused) || (audioElB && !audioElB.paused)) {
      if (playerCtx && (playerCtx.state === 'suspended' || playerCtx.state === 'interrupted')) {
        playerCtx.resume().catch(() => {});
      }
      // Defer visualizer restart slightly so unlock/app-switch GPU work never steals CPU from audio
      if (visResumeTimer) clearTimeout(visResumeTimer);
      visResumeTimer = setTimeout(() => {
        visResumeTimer = null;
        if (!document.hidden && ((audioEl && !audioEl.paused) || (audioElB && !audioElB.paused))) {
          startVisualizer();
        }
      }, 300);
    }
  });

  // Unlock AudioContext seamlessly on return to foreground or first touch after idle
  function tryUnlockAudioContext() {
    if (playerCtx && !nativePlaybackActive && (playerCtx.state === 'suspended' || playerCtx.state === 'interrupted')) {
      playerCtx.resume().catch(() => {});
    }
  }
  window.addEventListener('pageshow', () => {
    tryUnlockAudioContext();
    if (!document.hidden && ((audioEl && !audioEl.paused) || (audioElB && !audioElB.paused) || (nativePlaybackActive && nativeIsPlaying))) {
      startVisualizer();
    }
  });
  window.addEventListener('focus', tryUnlockAudioContext);
  document.addEventListener('touchstart', tryUnlockAudioContext, { passive: true });
  document.addEventListener('pointerdown', tryUnlockAudioContext, { passive: true });

  // --- Offline Embedded Cover Art Extractor (ID3v2 APIC + FLAC PICTURE) ---
  function readSynchsafe(bytes, off) {
    return ((bytes[off] & 0x7f) << 21) | ((bytes[off + 1] & 0x7f) << 14) | ((bytes[off + 2] & 0x7f) << 7) | (bytes[off + 3] & 0x7f);
  }

  function readUint32BE(bytes, off) {
    return ((bytes[off] << 24) >>> 0) + (bytes[off + 1] << 16) + (bytes[off + 2] << 8) + bytes[off + 3];
  }

  async function extractCoverArt(file) {
    if (!file || typeof file.slice !== 'function') return null;
    try {
      // Read up to 2 MB header slice for embedded cover art
      const buf = await file.slice(0, 2 * 1024 * 1024).arrayBuffer();
      const b = new Uint8Array(buf);
      if (b.length < 16) return null;

      // 1) ID3v2 (MP3 / AIFF)
      if (b[0] === 0x49 && b[1] === 0x44 && b[2] === 0x33) {
        const version = b[3];
        const tagSize = readSynchsafe(b, 6);
        let pos = 10;
        const limit = Math.min(b.length, 10 + tagSize);
        while (pos + 10 <= limit) {
          const id = String.fromCharCode(b[pos], b[pos + 1], b[pos + 2], b[pos + 3]);
          if (id === '\0\0\0\0') break;
          const size = version >= 4 ? readSynchsafe(b, pos + 4) : readUint32BE(b, pos + 4);
          if (size <= 0 || pos + 10 + size > b.length) break;
          if (id === 'APIC') {
            const frame = b.subarray(pos + 10, pos + 10 + size);
            const enc = frame[0];
            let p = 1;
            let mimeEnd = p;
            while (mimeEnd < frame.length && frame[mimeEnd] !== 0) mimeEnd++;
            const mime = new TextDecoder('ascii').decode(frame.subarray(p, mimeEnd)) || 'image/jpeg';
            p = mimeEnd + 2; // skip null + picture type byte
            // Skip description string
            if (enc === 1 || enc === 2) {
              while (p + 1 < frame.length && !(frame[p] === 0 && frame[p + 1] === 0)) p += 2;
              p += 2;
            } else {
              while (p < frame.length && frame[p] !== 0) p++;
              p += 1;
            }
            if (p < frame.length) {
              const imgBytes = frame.subarray(p);
              return URL.createObjectURL(new Blob([imgBytes], { type: mime }));
            }
          }
          pos += 10 + size;
        }
      }

      // 2) FLAC METADATA_BLOCK_PICTURE (type 6)
      if (b[0] === 0x66 && b[1] === 0x4c && b[2] === 0x61 && b[3] === 0x43) {
        let pos = 4;
        while (pos + 4 <= b.length) {
          const hdr = b[pos];
          const isLast = (hdr & 0x80) !== 0;
          const blockType = hdr & 0x7f;
          const len = (b[pos + 1] << 16) | (b[pos + 2] << 8) | b[pos + 3];
          pos += 4;
          if (pos + len > b.length) break;
          if (blockType === 6 && len > 32) {
            let p = pos + 4; // skip picture type
            const mimeLen = readUint32BE(b, p); p += 4;
            const mime = new TextDecoder('ascii').decode(b.subarray(p, p + mimeLen)) || 'image/jpeg';
            p += mimeLen;
            const descLen = readUint32BE(b, p); p += 4 + descLen;
            p += 16; // width, height, depth, colors
            const dataLen = readUint32BE(b, p); p += 4;
            if (dataLen > 0 && p + dataLen <= pos + len) {
              return URL.createObjectURL(new Blob([b.subarray(p, p + dataLen)], { type: mime }));
            }
          }
          pos += len;
          if (isLast) break;
        }
      }
    } catch (_) {}
    return null;
  }

  function applyCoverArtUI(coverUrl) {
    const img = $('playerCoverArt');
    const wrap = img ? img.closest('.deck-art-wrap') : null;
    if (!img) return;
    if (coverUrl) {
      img.src = coverUrl;
      img.classList.remove('hidden');
      if (wrap) wrap.classList.add('has-cover');
    } else {
      img.removeAttribute('src');
      img.classList.add('hidden');
      if (wrap) wrap.classList.remove('has-cover');
    }
  }

  async function loadTrackToDeckA(track, autoPlay = true, startSec = 0) {
    if (!track) return;
    if (onBeforePlay) onBeforePlay();

    deckATrack = track;
    currentTrackId = track.id;
    selectedTrackId = track.id;

    // On Android APK (Simple Player), play directly via native MediaPlayer inside foreground service:
    // ZERO WebView audio stutter on lock, auto-lock, unlock, or app switching!
    if (canUseNativeAndroid(track)) {
      const p = getAndroidFolderPlugin();
      if (audioEl && !audioEl.paused) audioEl.pause();
      if (audioElB && !audioElB.paused) audioElB.pause();
      if (visAnimId) { cancelAnimationFrame(visAnimId); visAnimId = null; }

      nativePlaybackActive = true;
      nativeIsPlaying = !!autoPlay;
      nativePosSec = 0;
      nativeDurSec = track.duration || 0;
      ensureNativeEventListener();

      $('playerTrackTitle').textContent = track.title;
      $('playerTrackMeta').textContent = `${track.ext.toUpperCase()} • ${formatMMSS(track.duration)} • ${(track.file.size / (1024 * 1024)).toFixed(2)} MB`;
      $('playerFormatBadge').textContent = track.ext.toUpperCase();
      updateNativeSeekUI(0, track.duration || 0);
      applyCoverArtUI(track.coverUrl || null);
      updatePlayPauseIcons(!!autoPlay);
      updateDeckButtons();
      renderPlaylistTable();
      persistLibraryMeta();

      if (autoPlay) {
        try {
          await p.nativePlay({
            uri: track.androidUri,
            title: track.title,
            volume: isMuted ? 0 : (parseFloat($('plVolume').value) || 1),
            speed: parseFloat($('plSpeed').value) || 1,
            startMs: Math.max(0, Math.round((startSec || 0) * 1000))
          });
          if (!document.hidden) {
            startNativePoll();
            startVisualizer();
          }
          return;
        } catch (err) {
          console.warn('nativePlay failed, falling back to Web Audio pipeline:', err);
          nativePlaybackActive = false;
          nativeIsPlaying = false;
          stopNativePoll();
          // Fall through seamlessly to Web Audio fallback below
        }
      } else {
        return;
      }
    }

    stopNativeIfActive();
    ensureAudioPipeline();

    // Resolve Android SAF content:// URI lazily into a local cached URL for smooth streaming/seeking
    if (!track.url && track.androidUri) {
      const plugin = getAndroidFolderPlugin();
      if (plugin && typeof plugin.resolvePlayableUrl === 'function') {
        try {
          const res = await plugin.resolvePlayableUrl({
            uri: track.androidUri,
            name: (track.file && track.file.name) || `${track.title}.${track.ext}`,
            size: (track.file && track.file.size) || 0
          });
          if (currentTrackId !== track.id) return;
          if (res && res.url) track.url = res.url;
        } catch (err) {
          console.error(err);
          notify('Não foi possível abrir esta faixa da pasta.');
          return;
        }
      }
    }

    audioEl.src = track.url;
    if (startSec > 0) {
      const seekTarget = startSec;
      const applySeek = () => {
        try {
          if (isFinite(seekTarget) && seekTarget > 0) {
            audioEl.currentTime = seekTarget;
          }
        } catch (_) {}
      };
      if (audioEl.readyState >= 1) applySeek();
      else audioEl.addEventListener('loadedmetadata', applySeek, { once: true });
    }
    if (playerMode !== 'pro') {
      audioEl.playbackRate = parseFloat($('plSpeed').value) || 1;
    }
    updateMediaSession(track);
    if (autoPlay) {
      if (playerCtx && (playerCtx.state === 'suspended' || playerCtx.state === 'interrupted')) {
        playerCtx.resume().catch(() => {});
      }
      audioEl.play().catch(async (err) => {
        // Recover automatically if Android cleared a cached local URL after hours/Doze Mode
        if (track.androidUri) {
          const plugin = getAndroidFolderPlugin();
          if (plugin && typeof plugin.resolvePlayableUrl === 'function') {
            try {
              track.url = '';
              const res = await plugin.resolvePlayableUrl({
                uri: track.androidUri,
                name: (track.file && track.file.name) || `${track.title}.${track.ext}`,
                size: (track.file && track.file.size) || 0
              });
              if (currentTrackId === track.id && res && res.url) {
                track.url = res.url;
                audioEl.src = track.url;
                if (playerCtx && (playerCtx.state === 'suspended' || playerCtx.state === 'interrupted')) {
                  playerCtx.resume().catch(() => {});
                }
                await audioEl.play();
                if (!document.hidden) startVisualizer();
                return;
              }
            } catch (retryErr) {
              console.error('Retry play failed:', retryErr);
            }
          }
        }
        console.error(err);
        notify('Não foi possível reproduzir esta faixa.');
      });
    }

    $('playerTrackTitle').textContent = track.title;
    $('playerTrackMeta').textContent = `${track.ext.toUpperCase()} • ${formatMMSS(track.duration)} • ${(track.file.size / (1024 * 1024)).toFixed(2)} MB`;
    $('playerFormatBadge').textContent = track.ext.toUpperCase();

    // Update embedded album/artist cover art behind sound waves (skip on very large files to keep memory low)
    if (track.coverUrl !== undefined) {
      applyCoverArtUI(track.coverUrl);
    } else if (track.file && (!track.file.size || track.file.size <= 40 * 1024 * 1024)) {
      applyCoverArtUI(null);
      extractCoverArt(track.file).then((url) => {
        track.coverUrl = url || '';
        if (currentTrackId === track.id) applyCoverArtUI(url);
      });
    } else {
      applyCoverArtUI(null);
    }

    updateDeckButtons();
    renderPlaylistTable();
    persistLibraryMeta();
    if (window.DJConsole) window.DJConsole.onTrackLoaded('A', track);
  }

  function loadAndPlayTrack(track) {
    loadTrackToDeckA(track, true);
  }

  function handleTrackEnded() {
    if (repeatMode === 'one') {
      if (nativePlaybackActive && deckATrack && deckATrack.androidUri) {
        loadAndPlayTrack(deckATrack);
        return;
      }
      audioEl.currentTime = 0;
      audioEl.play();
      return;
    }
    if (playOrderMode === 'single-stop') {
      stopPlayer();
      notify('Faixa finalizada — aguardando escolha da próxima música.');
      return;
    }
    playNext(true);
  }

  function playNext(autoEnded = false) {
    const list = getActiveList();
    if (!list.tracks.length) return;

    if ((shuffleOn || playOrderMode === 'shuffle') && list.tracks.length > 1) {
      let nextIdx;
      const curIdx = list.tracks.findIndex(t => t.id === currentTrackId);
      do {
        nextIdx = Math.floor(Math.random() * list.tracks.length);
      } while (nextIdx === curIdx);
      loadAndPlayTrack(list.tracks[nextIdx]);
      return;
    }

    const curIdx = list.tracks.findIndex(t => t.id === currentTrackId);
    const nextIdx = curIdx + 1;
    if (nextIdx < list.tracks.length) {
      loadAndPlayTrack(list.tracks[nextIdx]);
    } else if (repeatMode === 'all' || !autoEnded) {
      loadAndPlayTrack(list.tracks[0]);
    } else {
      stopPlayer();
    }
  }

  function playPrev() {
    const list = getActiveList();
    if (!list.tracks.length) return;
    if (nativePlaybackActive) {
      if (nativePosSec > 3) {
        const p = getAndroidFolderPlugin();
        if (p && typeof p.nativeSeek === 'function') p.nativeSeek({ positionMs: 0 }).catch(() => {});
        updateNativeSeekUI(0, nativeDurSec);
        return;
      }
    } else if (audioEl && audioEl.currentTime > 3) {
      audioEl.currentTime = 0;
      return;
    }
    const curIdx = list.tracks.findIndex(t => t.id === currentTrackId);
    const prevIdx = curIdx <= 0 ? list.tracks.length - 1 : curIdx - 1;
    loadAndPlayTrack(list.tracks[prevIdx]);
  }

  function stopPlayer() {
    if (nativePlaybackActive) {
      stopNativeIfActive();
      updateNativeSeekUI(0, nativeDurSec);
    }
    if (audioEl) {
      audioEl.pause();
      audioEl.currentTime = 0;
    }
    if (audioElB) {
      audioElB.pause();
      audioElB.currentTime = 0;
      updateDeckBPlayBtn(false);
      updateDeckBSeekUI();
    }
    updatePlayPauseIcons(false);
    updateSeekUI();
  }

  function updateDeckButtons() {
    const list = getActiveList();
    const hasTracks = list.tracks.length > 0;
    $('plBtnPlayPause').disabled = !hasTracks;
    $('plBtnStop').disabled = !hasTracks;
    $('plBtnPrev').disabled = !hasTracks;
    $('plBtnNext').disabled = !hasTracks;
    $('playerSeek').disabled = !hasTracks;
    $('plBtnExportM3U').disabled = !hasTracks;
  }

  // --- Probe duration using temporary Audio element ---
  function probeDuration(url) {
    return new Promise((resolve) => {
      const a = new Audio();
      let settled = false;
      const done = (val) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        a.onloadedmetadata = null;
        a.onerror = null;
        a.src = '';
        resolve(val);
      };
      const timer = setTimeout(() => done(0), 3000);
      a.preload = 'metadata';
      a.onloadedmetadata = () => done(isFinite(a.duration) ? a.duration : 0);
      a.onerror = () => done(0);
      a.src = url;
    });
  }

  const AUDIO_EXT_RE = /\.(mp3|wav|flac|ogg|aac|m4a|opus|webm|aiff|aif|wma|au)$/i;

  function isAudioFile(file) {
    return (file.type && file.type.startsWith('audio/')) || AUDIO_EXT_RE.test(file.name);
  }

  function toTrackFileWrapper(item) {
    if (item instanceof Blob) return item;
    if (item.uri || item.androidUri) {
      const uri = item.uri || item.androidUri;
      return {
        name: item.name,
        type: item.mimeType || item.type || 'audio/mpeg',
        size: item.size || 0,
        androidUri: uri,
        arrayBuffer: async () => {
          const plugin = getAndroidFolderPlugin();
          if (!plugin) {
            throw new Error('Plugin Android indisponível para ler arquivo.');
          }
          // Prefer disk-cached streaming URL + fetch to avoid huge Base64 bridge OOM on >60/120 min files
          if (typeof plugin.resolvePlayableUrl === 'function') {
            const resolved = await plugin.resolvePlayableUrl({
              uri,
              name: item.name || 'audio.mp3',
              size: item.size || 0
            });
            if (resolved && resolved.url) {
              const resp = await fetch(resolved.url);
              if (resp.ok) return await resp.arrayBuffer();
            }
          }
          if (typeof plugin.readFileBase64 === 'function') {
            const res = await plugin.readFileBase64({ uri });
            return base64ToArrayBuffer(res.base64);
          }
          throw new Error('Não foi possível ler o arquivo no Android.');
        }
      };
    }
    return {
      name: item.name,
      size: item.size || 0,
      path: item.path,
      arrayBuffer: () => window.sonicforgeDesktop.readFileBuffer(item.path)
    };
  }

  // --- Persistent Offline Library Storage (IndexedDB — Web, Android & Windows) ---
  const IDB_NAME = 'sonicforge_library_v3';
  const IDB_VER = 2;
  let idbInstance = null;

  function openLibraryDB() {
    if (idbInstance) return Promise.resolve(idbInstance);
    if (typeof indexedDB === 'undefined') return Promise.resolve(null);
    return new Promise((resolve) => {
      try {
        const req = indexedDB.open(IDB_NAME, IDB_VER);
        req.onupgradeneeded = (e) => {
          const db = e.target.result;
          if (!db.objectStoreNames.contains('meta')) db.createObjectStore('meta');
          if (!db.objectStoreNames.contains('blobs')) db.createObjectStore('blobs');
          if (!db.objectStoreNames.contains('handles')) db.createObjectStore('handles');
        };
        req.onsuccess = (e) => {
          idbInstance = e.target.result;
          resolve(idbInstance);
        };
        req.onerror = () => resolve(null);
      } catch (_) {
        resolve(null);
      }
    });
  }

  const MAX_IDB_BLOB_BYTES = 30 * 1024 * 1024; // Avoid OOM crashes on >60/120 min files

  async function saveTrackBlob(trackId, item) {
    // 1) Never duplicate audio binaries when a native/persistent reference already exists:
    //    Windows Desktop uses file.path, Android APK uses content:// URI.
    if (item && (item.path || item.uri || item.androidUri)) {
      return;
    }

    const db = await openLibraryDB();
    if (!db) return;

    // 2) Web/Chromium PWA: persist lightweight FileSystemFileHandle (~bytes) instead of audio Blob
    if (item && item._sfHandle && db.objectStoreNames.contains('handles')) {
      try {
        await new Promise((resolve) => {
          const tx = db.transaction('handles', 'readwrite');
          tx.objectStore('handles').put(item._sfHandle, trackId);
          tx.oncomplete = () => resolve();
          tx.onerror = () => resolve();
        });
        return;
      } catch (_) {}
    }

    // 3) Fallback for browsers without persistent handles (capped at 30 MB to prevent OOM/bloat)
    const size = (item && typeof item.size === 'number') ? item.size : 0;
    if (size > MAX_IDB_BLOB_BYTES) {
      return;
    }
    try {
      let blob = null;
      if (item instanceof Blob) {
        blob = item;
      } else if (item && typeof item.arrayBuffer === 'function') {
        const ab = await item.arrayBuffer();
        blob = new Blob([ab], { type: item.type || 'audio/mpeg' });
      }
      if (!blob || blob.size > MAX_IDB_BLOB_BYTES) return;
      await new Promise((resolve) => {
        const tx = db.transaction('blobs', 'readwrite');
        tx.objectStore('blobs').put(blob, trackId);
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
      });
    } catch (err) {
      if (err && err.name === 'QuotaExceededError') {
        notify('Espaço local quase cheio: algumas músicas podem não ficar salvas.');
      }
    }
  }

  async function clearPlaybackCache() {
    let freedMB = 0;
    try {
      const plugin = getAndroidFolderPlugin();
      if (plugin && typeof plugin.clearAudioCache === 'function') {
        const res = await plugin.clearAudioCache();
        if (res && typeof res.freedBytes === 'number') {
          freedMB += res.freedBytes / (1024 * 1024);
        }
      }
    } catch (_) {}
    try {
      const db = await openLibraryDB();
      if (db && db.objectStoreNames.contains('blobs')) {
        await new Promise((resolve) => {
          const tx = db.transaction('blobs', 'readwrite');
          tx.objectStore('blobs').clear();
          tx.oncomplete = () => resolve();
          tx.onerror = () => resolve();
        });
      }
    } catch (_) {}
    notify(freedMB > 0
      ? `Cache limpo! ${freedMB.toFixed(1)} MB liberados.`
      : 'Cache de reprodução limpo.');
  }

  async function deleteTrackBlobs(trackIds) {
    if (!trackIds || !trackIds.length) return;
    const db = await openLibraryDB();
    if (!db) return;
    try {
      await new Promise((resolve) => {
        const tx = db.transaction('blobs', 'readwrite');
        const store = tx.objectStore('blobs');
        trackIds.forEach((id) => store.delete(id));
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
      });
    } catch (_) {}
  }

  async function persistLibraryMeta() {
    const db = await openLibraryDB();
    if (!db) return;
    try {
      const serialized = {
        activeListId,
        currentTrackId,
        modeListMap,
        playlists: playlists.map((l) => ({
          id: l.id,
          name: l.name,
          tracks: l.tracks.map((t) => ({
            id: t.id,
            title: t.title,
            ext: t.ext,
            duration: t.duration || 0,
            name: (t.file && t.file.name) || `${t.title}.${t.ext}`,
            type: (t.file && t.file.type) || 'audio/mpeg',
            size: (t.file && t.file.size) || 0,
            nativeUrl: (t.file && t.file.path && typeof t.url === 'string' && t.url.startsWith('file://')) ? t.url : '',
            path: (t.file && t.file.path) || '',
            androidUri: t.androidUri || (t.file && t.file.androidUri) || ''
          }))
        }))
      };
      await new Promise((resolve) => {
        const tx = db.transaction('meta', 'readwrite');
        tx.objectStore('meta').put(serialized, 'library');
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
      });
    } catch (_) {}
  }

  async function restoreLibraryFromIDB() {
    const db = await openLibraryDB();
    if (!db) return;
    try {
      const meta = await new Promise((resolve) => {
        const tx = db.transaction('meta', 'readonly');
        const req = tx.objectStore('meta').get('library');
        req.onsuccess = () => resolve(req.result || null);
        req.onerror = () => resolve(null);
      });
      if (!meta || !Array.isArray(meta.playlists) || !meta.playlists.length) return;

      const restoredLists = [];
      let totalRestored = 0;

      for (const l of meta.playlists) {
        const restoredTracks = [];
        for (const t of (l.tracks || [])) {
          let url = '';
          let fileObj = null;

          // 1) Prefer lightweight FileSystemFileHandle (Web/Chromium PWA) if available
          let handleObj = null;
          if (db.objectStoreNames.contains('handles')) {
            try {
              handleObj = await new Promise((resolve) => {
                const tx = db.transaction('handles', 'readonly');
                const req = tx.objectStore('handles').get(t.id);
                req.onsuccess = () => resolve(req.result || null);
                req.onerror = () => resolve(null);
              });
            } catch (_) {
              handleObj = null;
            }
          }

          if (handleObj && typeof handleObj.getFile === 'function') {
            try {
              const perm = typeof handleObj.queryPermission === 'function'
                ? await handleObj.queryPermission({ mode: 'read' })
                : 'granted';
              if (perm === 'granted') {
                const hf = await handleObj.getFile();
                hf._sfHandle = handleObj;
                url = URL.createObjectURL(hf);
                fileObj = hf;
              }
            } catch (_) {}
          }

          // 2) Legacy IndexedDB Blob fallback (skip huge >30 MB blobs during startup to prevent OOM)
          if (!url && (!t.size || t.size <= MAX_IDB_BLOB_BYTES) && !t.nativeUrl && !t.androidUri) {
            let blob = null;
            try {
              blob = await new Promise((resolve) => {
                const tx = db.transaction('blobs', 'readonly');
                const req = tx.objectStore('blobs').get(t.id);
                req.onsuccess = () => resolve(req.result || null);
                req.onerror = () => resolve(null);
              });
            } catch (_) {
              blob = null;
            }

            if (blob instanceof Blob) {
              url = URL.createObjectURL(blob);
              try {
                fileObj = new File([blob], t.name || `${t.title}.${t.ext}`, { type: t.type || blob.type || 'audio/mpeg' });
              } catch (_) {
                fileObj = Object.assign(blob, { name: t.name || `${t.title}.${t.ext}` });
              }
            }
          }

          if (!url && t.nativeUrl && window.sonicforgeDesktop) {
            url = t.nativeUrl;
            fileObj = toTrackFileWrapper({ name: t.name, type: t.type, size: t.size, path: t.path, url: t.nativeUrl });
          } else if (!url && t.androidUri && getAndroidFolderPlugin()) {
            fileObj = toTrackFileWrapper({ name: t.name, mimeType: t.type, size: t.size, uri: t.androidUri });
          }

          if ((url || t.androidUri) && fileObj) {
            restoredTracks.push({
              id: t.id,
              file: fileObj,
              url: url || '',
              androidUri: t.androidUri || '',
              title: t.title,
              ext: t.ext,
              duration: t.duration || 0
            });
            totalRestored++;
          }
        }
        restoredLists.push({ id: l.id, name: l.name, tracks: restoredTracks });
      }

      if (!restoredLists.length) return;
      playlists = restoredLists;
      activeListId = playlists.some((l) => l.id === meta.activeListId) ? meta.activeListId : playlists[0].id;
      if (meta.modeListMap && typeof meta.modeListMap === 'object') {
        modeListMap = { ...modeListMap, ...meta.modeListMap };
      }
      renderListSelector();
      renderPlaylistTable();
      updateDeckButtons();

      // Restore last active track in Deck A + seek position + auto-resume if it was playing
      let savedSession = null;
      try {
        savedSession = JSON.parse(localStorage.getItem('sonicforge_playback_session_v3') || 'null');
      } catch (_) {}

      const targetTrackId = (savedSession && savedSession.currentTrackId) || meta.currentTrackId;
      if (targetTrackId) {
        for (const l of playlists) {
          const found = l.tracks.find((tr) => tr.id === targetTrackId);
          if (found) {
            loadTrackToDeckA(found, false);
            if (savedSession && savedSession.currentTime > 0 && audioEl) {
              const applySeek = () => {
                try {
                  if (isFinite(audioEl.duration) && savedSession.currentTime < audioEl.duration) {
                    audioEl.currentTime = savedSession.currentTime;
                  }
                } catch (_) {}
                if (savedSession.wasPlaying) {
                  const tryResume = () => {
                    audioEl.play().catch(() => {
                      notify('Toque ou clique em qualquer lugar para retomar a música.');
                      const resumeOnce = () => {
                        audioEl.play().catch(() => {});
                        document.removeEventListener('pointerdown', resumeOnce);
                        document.removeEventListener('keydown', resumeOnce);
                      };
                      document.addEventListener('pointerdown', resumeOnce, { once: true });
                      document.addEventListener('keydown', resumeOnce, { once: true });
                    });
                  };
                  tryResume();
                }
              };
              if (audioEl.readyState >= 1) applySeek();
              else audioEl.addEventListener('loadedmetadata', applySeek, { once: true });
            }
            break;
          }
        }
      }
      if (totalRestored > 0) {
        notify(`${totalRestored} música(s) restaurada(s) da biblioteca salva.`);
      }
    } catch (_) {}
  }

  function setScanStatus(visible, text) {
    const box = $('plScanStatus');
    const lbl = $('plScanText');
    if (!box) return;
    box.classList.toggle('hidden', !visible);
    if (lbl && text) lbl.textContent = text;
  }

  let lastKnownPlaying = false;
  let lastKnownTime = 0;

  function savePlaybackSession(forceKeepPlaying = false) {
    try {
      const curTime = (audioEl && isFinite(audioEl.currentTime) && audioEl.currentTime > 0)
        ? audioEl.currentTime
        : lastKnownTime;
      if (audioEl && isFinite(audioEl.currentTime) && audioEl.currentTime > 0) {
        lastKnownTime = audioEl.currentTime;
      }
      const isPlayingNow = audioEl ? (!audioEl.paused && !audioEl.ended) : false;
      const wasPlaying = forceKeepPlaying ? lastKnownPlaying : isPlayingNow;
      if (!forceKeepPlaying) lastKnownPlaying = isPlayingNow;
      const state = {
        currentTrackId,
        currentTime: curTime,
        wasPlaying,
        playerMode,
        updatedAt: Date.now()
      };
      localStorage.setItem('sonicforge_playback_session_v3', JSON.stringify(state));
    } catch (_) {}
  }

  async function addFiles(fileList) {
    const list = getActiveList();
    const candidates = Array.from(fileList).filter(isAudioFile);
    if (!candidates.length) {
      setScanStatus(false);
      notify('Nenhum arquivo de áudio encontrado.');
      return;
    }

    let added = 0;
    setScanStatus(true, `Carregando 0 de ${candidates.length} música(s)...`);

    const CONCURRENCY = 6;
    for (let i = 0; i < candidates.length; i += CONCURRENCY) {
      const batch = candidates.slice(i, i + CONCURRENCY);
      const tracks = await Promise.all(batch.map(async (item) => {
        const isAndroidSaf = !(item instanceof Blob) && typeof item.uri === 'string';
        const isNative = !isAndroidSaf && !(item instanceof Blob) && typeof item.url === 'string';
        const url = isAndroidSaf ? '' : (isNative ? item.url : URL.createObjectURL(item));
        const extMatch = item.name.match(/\.([^.]+)$/);
        const ext = extMatch ? extMatch[1].toLowerCase() : 'audio';
        const title = item.name.replace(/\.[^/.]+$/, '');
        const duration = isAndroidSaf ? (Number(item.duration) || 0) : await probeDuration(url);
        const id = 'trk_' + Math.random().toString(36).slice(2, 10);
        // Save binary audio offline for Web/Blob tracks (Android SAF persists by URI)
        if (!isAndroidSaf) {
          await saveTrackBlob(id, item);
        }
        return {
          id,
          file: toTrackFileWrapper(item),
          url,
          androidUri: isAndroidSaf ? item.uri : '',
          title,
          ext,
          duration
        };
      }));
      list.tracks.push(...tracks);
      added += tracks.length;
      setScanStatus(true, `Salvando biblioteca: ${added} de ${candidates.length} música(s)...`);
    }

    list.tracks.sort((a, b) => a.title.localeCompare(b.title, undefined, { numeric: true, sensitivity: 'base' }));
    renderPlaylistTable();
    updateDeckButtons();
    persistLibraryMeta();
    setScanStatus(false);
    if (added > 0) notify(`${added} música(s) adicionada(s) e salva(s) em "${list.name}"`);
  }

  async function collectFilesFromDirHandle(dirHandle, outFiles) {
    for await (const entry of dirHandle.values()) {
      if (entry.kind === 'file') {
        try {
          const file = await entry.getFile();
          if (isAudioFile(file)) {
            file._sfHandle = entry;
            outFiles.push(file);
          }
        } catch (_) {}
      } else if (entry.kind === 'directory') {
        try {
          await collectFilesFromDirHandle(entry, outFiles);
        } catch (_) {}
      }
    }
  }

  async function scanFolderOrDisk() {
    if (window.sonicforgeDesktop && typeof window.sonicforgeDesktop.scanFolder === 'function') {
      try {
        notify('Selecione uma pasta ou disco...');
        const res = await window.sonicforgeDesktop.scanFolder();
        if (!res || res.canceled) return;
        notify(`Varredura concluída (${res.files.length} arquivo(s)). Carregando...`);
        await addFiles(res.files);
        return;
      } catch (err) {
        console.error(err);
        notify('Erro ao escanear pasta/disco.');
        return;
      }
    }
    const androidFolder = getAndroidFolderPlugin();
    if (androidFolder && typeof androidFolder.scanFolder === 'function') {
      try {
        notify('Selecione uma pasta de músicas...');
        const res = await androidFolder.scanFolder();
        if (!res || res.canceled) return;
        notify(`Varredura concluída (${res.files.length} arquivo(s)). Carregando...`);
        await addFiles(res.files);
        return;
      } catch (err) {
        console.error(err);
        notify('Erro ao escanear pasta no Android.');
        return;
      }
    }
    if (location.protocol !== 'file:' && typeof window.showDirectoryPicker === 'function') {
      try {
        const dirHandle = await window.showDirectoryPicker({ mode: 'read' });
        setScanStatus(true, 'Varrendo pasta e subpastas em busca de áudios...');
        const found = [];
        await collectFilesFromDirHandle(dirHandle, found);
        setScanStatus(true, `${found.length} áudio(s) encontrado(s). Carregando...`);
        await addFiles(found);
        return;
      } catch (err) {
        if (err && err.name === 'AbortError') return;
        // Fallback to webkitdirectory below if restricted
      }
    }
    const folderInput = $('plFolderInput');
    const isAndroidBrowser = /Android/i.test(navigator.userAgent || '');
    if (isAndroidBrowser || !('webkitdirectory' in folderInput)) {
      notify('Selecione um ou mais áudios da pasta (seu navegador não permite escanear diretório).');
      $('plFileInput').click();
      return;
    }
    folderInput.click();
  }

  // --- Playlist Rendering & Organization ---
  function renderListSelector() {
    const sel = $('plSelectList');
    sel.innerHTML = playlists.map(l =>
      `<option value="${l.id}" ${l.id === activeListId ? 'selected' : ''}>${escapeHtml(l.name)} (${l.tracks.length})</option>`
    ).join('');
    $('plBtnDeleteList').disabled = playlists.length <= 1;
  }

  function renderPlaylistTable() {
    renderListSelector();
    const list = getActiveList();
    const q = searchQuery.trim().toLowerCase();
    const filtered = q
      ? list.tracks.filter(t => t.title.toLowerCase().includes(q) || t.ext.toLowerCase().includes(q))
      : list.tracks;

    const totalDur = list.tracks.reduce((sum, t) => sum + (t.duration || 0), 0);
    $('plCountLabel').textContent = `${list.tracks.length} música(s) • ${formatMMSS(totalDur)} total`;

    const tbody = $('plTableBody');
    if (filtered.length === 0) {
      tbody.innerHTML = `<tr class="batch-empty-row"><td colspan="5">${
        list.tracks.length === 0
          ? 'Arraste suas músicas para cá ou clique em "+ Adicionar Músicas" para montar sua playlist.'
          : 'Nenhuma música encontrada para esse filtro.'
      }</td></tr>`;
      return;
    }

    tbody.innerHTML = filtered.map((t, idx) => {
      const isCur = t.id === currentTrackId;
      const isSel = t.id === selectedTrackId;
      const rowCls = [isCur ? 'active-track' : '', isSel && !isCur ? 'selected-track' : ''].filter(Boolean).join(' ');
      return `<tr data-id="${t.id}" draggable="true" class="${rowCls}">
        <td>${isCur ? '▶' : idx + 1}</td>
        <td>${escapeHtml(t.title)}</td>
        <td class="mono-time">${formatMMSS(t.duration)}</td>
        <td><span class="status-pill status-pending">${t.ext.toUpperCase()}</span></td>
        <td>
          <div class="pl-row-actions">
            <button class="icon-btn-sm" data-act="up" data-id="${t.id}" title="Mover para cima">▲</button>
            <button class="icon-btn-sm" data-act="down" data-id="${t.id}" title="Mover para baixo">▼</button>
            <button class="tool-btn" data-act="deckA" data-id="${t.id}" title="Carregar no Canal A (Mesa de Som Pro)">A</button>
            <button class="tool-btn" data-act="deckB" data-id="${t.id}" title="Carregar no Canal B (Mesa de Som Pro)">B</button>
            <button class="tool-btn" data-act="edit" data-id="${t.id}" title="Abrir no Editor de Áudio">Editar</button>
            <button class="icon-btn-sm" data-act="del" data-id="${t.id}" title="Remover da lista">✕</button>
          </div>
        </td>
      </tr>`;
    }).join('');
  }

  function escapeHtml(str) {
    return str.replace(/[&<>"']/g, m => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m]));
  }

  function moveTrack(trackId, delta) {
    const list = getActiveList();
    const idx = list.tracks.findIndex(t => t.id === trackId);
    const target = idx + delta;
    if (idx < 0 || target < 0 || target >= list.tracks.length) return;
    const [item] = list.tracks.splice(idx, 1);
    list.tracks.splice(target, 0, item);
    renderPlaylistTable();
    persistLibraryMeta();
  }

  function exportM3U() {
    const list = getActiveList();
    if (!list.tracks.length) return;
    const lines = ['#EXTM3U'];
    for (const t of list.tracks) {
      lines.push(`#EXTINF:${Math.round(t.duration)},${t.title}`);
      lines.push(t.file.name);
    }
    const blob = new Blob([lines.join('\n')], { type: 'audio/x-mpegurl' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${list.name.replace(/[^\w\-]+/g, '_')}.m3u`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 3000);
    notify('Playlist .M3U exportada!');
  }

  // --- Init Event Listeners ---
  function init(callbacks = {}) {
    onOpenInEditor = callbacks.onOpenInEditor || null;
    onAddToBatch = callbacks.onAddToBatch || null;
    onNotify = callbacks.onNotify || null;
    onBeforePlay = callbacks.onBeforePlay || null;

    const addBtnLabel = document.querySelector('label[for="plFileInput"]');
    addBtnLabel?.addEventListener('click', async (e) => {
      const p = getAndroidFolderPlugin();
      if (p && typeof p.pickAudioFiles === 'function') {
        e.preventDefault();
        try {
          const res = await p.pickAudioFiles();
          if (res && !res.canceled && Array.isArray(res.files) && res.files.length) {
            await addFiles(res.files);
          }
        } catch (err) {
          console.error(err);
          notify('Erro ao selecionar arquivos de áudio.');
        }
      }
    });

    $('plFileInput').addEventListener('change', (e) => {
      if (e.target.files.length) addFiles(e.target.files);
      e.target.value = '';
    });

    $('btnDrawerClearCache')?.addEventListener('click', () => {
      clearPlaybackCache();
      $('btnCloseDrawer')?.click();
    });

    $('plBtnScanFolder').addEventListener('click', scanFolderOrDisk);
    $('plFolderInput').addEventListener('change', (e) => {
      if (e.target.files.length) {
        notify('Processando arquivos da pasta...');
        addFiles(e.target.files);
      }
      e.target.value = '';
    });

    // 5 Sound-Wave Visualizers switcher (live at any moment)
    $('plVisBar').addEventListener('click', (e) => {
      const btn = e.target.closest('.vis-pill');
      if (!btn) return;
      visMode = btn.getAttribute('data-vis');
      $('plVisBar').querySelectorAll('.vis-pill').forEach(p => {
        p.classList.toggle('active', p === btn);
      });
      if (analyser && audioEl && !audioEl.paused) {
        drawVisualizerFrame($('playerVisualizer'), analyser, visMode);
      }
    });

    // 5 Live Effect Models Tray
    $('plFxGrid').addEventListener('click', (e) => {
      const btn = e.target.closest('.pl-fx-btn');
      if (!btn) return;
      const fxKey = btn.getAttribute('data-fx');
      if (activeEffects.has(fxKey)) {
        activeEffects.delete(fxKey);
        btn.setAttribute('aria-pressed', 'false');
      } else {
        activeEffects.add(fxKey);
        btn.setAttribute('aria-pressed', 'true');
      }
      updateLiveEffects();
    });

    $('plFxIntensity').addEventListener('input', (e) => {
      fxIntensity = parseFloat(e.target.value);
      $('plFxIntensityVal').textContent = `${Math.round(fxIntensity * 100)}%`;
      updateLiveEffects();
    });

    const dropZone = $('playlistDropZone');
    dropZone.addEventListener('dragover', (e) => {
      const types = Array.from(e.dataTransfer?.types || []);
      if (types.includes('Files')) {
        e.preventDefault();
        dropZone.classList.add('drag-over');
      }
    });
    dropZone.addEventListener('dragleave', () => dropZone.classList.remove('drag-over'));
    dropZone.addEventListener('drop', (e) => {
      if (e.dataTransfer?.files && e.dataTransfer.files.length) {
        e.preventDefault();
        dropZone.classList.remove('drag-over');
        addFiles(e.dataTransfer.files);
      }
    });

    // Deck controls
    $('plBtnPlayPause').addEventListener('click', () => {
      const list = getActiveList();
      if (!list.tracks.length) return;
      const selectedTrack = selectedTrackId ? list.tracks.find(t => t.id === selectedTrackId) : null;
      if (nativePlaybackActive) {
        const p = getAndroidFolderPlugin();
        if (!nativeIsPlaying && selectedTrack && selectedTrack.id !== currentTrackId) {
          loadAndPlayTrack(selectedTrack);
        } else if (!nativeIsPlaying) {
          if (onBeforePlay) onBeforePlay();
          if (p && typeof p.nativeResume === 'function') p.nativeResume().catch(() => {});
          nativeIsPlaying = true;
          updatePlayPauseIcons(true);
          if (!document.hidden) {
            startNativePoll();
            startVisualizer();
          }
        } else {
          if (p && typeof p.nativePause === 'function') p.nativePause().catch(() => {});
          nativeIsPlaying = false;
          updatePlayPauseIcons(false);
          stopNativePoll();
        }
        return;
      }
      if (!currentTrackId || !audioEl || !audioEl.src || (audioEl.paused && selectedTrack && selectedTrack.id !== currentTrackId)) {
        loadAndPlayTrack(selectedTrack || list.tracks[0]);
      } else if (audioEl.paused) {
        if (onBeforePlay) onBeforePlay();
        ensureAudioPipeline();
        audioEl.play();
      } else {
        audioEl.pause();
      }
    });

    $('plBtnStop').addEventListener('click', stopPlayer);
    $('plBtnNext').addEventListener('click', () => playNext(false));
    $('plBtnPrev').addEventListener('click', playPrev);

    $('plBtnShuffle').addEventListener('click', () => {
      shuffleOn = !shuffleOn;
      $('plBtnShuffle').setAttribute('aria-pressed', String(shuffleOn));
      notify(shuffleOn ? 'Modo aleatório ativado' : 'Modo aleatório desativado');
    });

    $('plBtnRepeat').addEventListener('click', () => {
      const order = ['off', 'all', 'one'];
      repeatMode = order[(order.indexOf(repeatMode) + 1) % order.length];
      $('plBtnRepeat').setAttribute('data-repeat', repeatMode);
      const labels = { off: 'Desligado', all: 'Repetir Lista', one: 'Repetir Faixa' };
      $('plBtnRepeat').title = `Modo de Repetição: ${labels[repeatMode]}`;
      notify(`Repetição: ${labels[repeatMode]}`);
    });

    $('playerSeek').addEventListener('input', (e) => {
      const sec = parseFloat(e.target.value);
      if (nativePlaybackActive) {
        const p = getAndroidFolderPlugin();
        if (p && typeof p.nativeSeek === 'function') p.nativeSeek({ positionMs: Math.round(sec * 1000) }).catch(() => {});
        updateNativeSeekUI(sec, nativeDurSec);
        return;
      }
      if (audioEl && isFinite(audioEl.duration)) {
        audioEl.currentTime = sec;
      }
    });

    $('plVolume').addEventListener('input', (e) => {
      const v = parseFloat(e.target.value);
      isMuted = v === 0;
      lastVolume = v > 0 ? v : lastVolume;
      $('plValVolume').textContent = `${Math.round(v * 100)}%`;
      $('plBtnMute').textContent = isMuted ? '🔇' : '🔊';
      if (nativePlaybackActive) {
        const p = getAndroidFolderPlugin();
        if (p && typeof p.nativeSetVolume === 'function') p.nativeSetVolume({ volume: v }).catch(() => {});
      }
      if (gainNode && playerCtx) {
        gainNode.gain.setTargetAtTime(v, playerCtx.currentTime, 0.015);
      }
    });

    $('plBtnMute').addEventListener('click', () => {
      isMuted = !isMuted;
      const v = isMuted ? 0 : lastVolume;
      $('plVolume').value = v;
      $('plValVolume').textContent = `${Math.round(v * 100)}%`;
      $('plBtnMute').textContent = isMuted ? '🔇' : '🔊';
      if (nativePlaybackActive) {
        const p = getAndroidFolderPlugin();
        if (p && typeof p.nativeSetVolume === 'function') p.nativeSetVolume({ volume: v }).catch(() => {});
      }
      if (gainNode && playerCtx) {
        gainNode.gain.setTargetAtTime(v, playerCtx.currentTime, 0.015);
      }
    });

    $('plEqPreset').addEventListener('change', (e) => applyEqPreset(e.target.value));
    $('plSpeed').addEventListener('change', (e) => {
      const sp = parseFloat(e.target.value);
      if (nativePlaybackActive) {
        const p = getAndroidFolderPlugin();
        if (p && typeof p.nativeSetSpeed === 'function') p.nativeSetSpeed({ speed: sp }).catch(() => {});
      }
      if (audioEl) audioEl.playbackRate = sp;
    });

    // Playlist Management
    $('plSelectList').addEventListener('change', (e) => {
      activeListId = e.target.value;
      if (syncMode === 'independent') {
        modeListMap[playerMode] = activeListId;
      } else {
        Object.keys(modeListMap).forEach((k) => { modeListMap[k] = activeListId; });
      }
      renderPlaylistTable();
      updateDeckButtons();
      persistLibraryMeta();
    });

    $('plBtnNewList').addEventListener('click', async () => {
      const name = await askPlaylistName('Nova Playlist', `Playlist ${playlists.length + 1}`);
      if (!name || !name.trim()) return;
      const id = 'lst_' + Math.random().toString(36).slice(2, 8);
      playlists.push({ id, name: name.trim(), tracks: [] });
      activeListId = id;
      modeListMap[playerMode] = id;
      if (syncMode !== 'independent') {
        Object.keys(modeListMap).forEach((k) => { modeListMap[k] = id; });
      }
      renderPlaylistTable();
      updateDeckButtons();
      persistLibraryMeta();
    });

    $('plBtnRenameList').addEventListener('click', async () => {
      const list = getActiveList();
      const name = await askPlaylistName('Renomear Playlist', list.name);
      if (!name || !name.trim()) return;
      list.name = name.trim();
      renderListSelector();
      persistLibraryMeta();
    });

    $('plBtnDeleteList').addEventListener('click', () => {
      if (playlists.length <= 1) return;
      const list = getActiveList();
      const removedIds = list.tracks.map(t => t.id);
      list.tracks.forEach(t => URL.revokeObjectURL(t.url));
      playlists = playlists.filter(l => l.id !== activeListId);
      activeListId = playlists[0].id;
      deleteTrackBlobs(removedIds);
      renderPlaylistTable();
      updateDeckButtons();
      persistLibraryMeta();
    });

    $('plSearch').addEventListener('input', (e) => {
      searchQuery = e.target.value;
      renderPlaylistTable();
    });

    $('plBtnSortName').addEventListener('click', () => {
      getActiveList().tracks.sort((a, b) => a.title.localeCompare(b.title, undefined, { numeric: true, sensitivity: 'base' }));
      renderPlaylistTable();
      persistLibraryMeta();
      notify('Lista ordenada em ordem alfabética (A-Z)');
    });

    $('plBtnSortDur').addEventListener('click', () => {
      getActiveList().tracks.sort((a, b) => (a.duration || 0) - (b.duration || 0));
      renderPlaylistTable();
      persistLibraryMeta();
    });

    $('plBtnShuffleOrder').addEventListener('click', () => {
      const arr = getActiveList().tracks;
      for (let i = arr.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [arr[i], arr[j]] = [arr[j], arr[i]];
      }
      renderPlaylistTable();
      persistLibraryMeta();
    });

    $('plBtnClearList').addEventListener('click', () => {
      const list = getActiveList();
      const removedIds = list.tracks.map(t => t.id);
      list.tracks.forEach(t => URL.revokeObjectURL(t.url));
      list.tracks = [];
      deleteTrackBlobs(removedIds);
      stopPlayer();
      currentTrackId = null;
      renderPlaylistTable();
      updateDeckButtons();
      persistLibraryMeta();
    });

    $('plBtnExportM3U').addEventListener('click', exportM3U);

    // Play Order Selector (Sequência / Aleatório / Toca e Para)
    const orderSel = $('plPlayOrderSelect');
    if (orderSel) {
      try {
        const savedOrder = localStorage.getItem('sonicforge_play_order_v3');
        if (['sequence', 'shuffle', 'single-stop'].includes(savedOrder)) {
          playOrderMode = savedOrder;
          orderSel.value = savedOrder;
          shuffleOn = (savedOrder === 'shuffle');
        }
      } catch (_) {}
      orderSel.addEventListener('change', (e) => {
        playOrderMode = e.target.value;
        shuffleOn = (playOrderMode === 'shuffle');
        try { localStorage.setItem('sonicforge_play_order_v3', playOrderMode); } catch (_) {}
        const shBtn = $('plBtnShuffle');
        if (shBtn) shBtn.setAttribute('aria-pressed', String(shuffleOn));
        notify(
          playOrderMode === 'single-stop'
            ? 'Modo: Toca e Para (aguarda próxima escolha).'
            : playOrderMode === 'shuffle'
              ? 'Modo: Aleatório.'
              : 'Modo: Em sequência.'
        );
      });
    }

    // Table row clicks & drag-and-drop reorder
    const tbody = $('plTableBody');
    tbody.addEventListener('click', (e) => {
      const btn = e.target.closest('button');
      if (btn) {
        e.stopPropagation();
        const act = btn.getAttribute('data-act');
        const id = btn.getAttribute('data-id');
        const list = getActiveList();
        if (act === 'up') moveTrack(id, -1);
        else if (act === 'down') moveTrack(id, 1);
        else if (act === 'del') {
          const t = list.tracks.find(x => x.id === id);
          if (t) URL.revokeObjectURL(t.url);
          list.tracks = list.tracks.filter(x => x.id !== id);
          deleteTrackBlobs([id]);
          if (currentTrackId === id) { stopPlayer(); currentTrackId = null; }
          renderPlaylistTable();
          updateDeckButtons();
          persistLibraryMeta();
        } else if (act === 'edit') {
          const t = list.tracks.find(x => x.id === id);
          if (t && onOpenInEditor) onOpenInEditor(t.file);
        } else if (act === 'deckA') {
          const t = list.tracks.find(x => x.id === id);
          if (t) {
            if (playerMode === 'simple' || playerMode === 'master') setPlayerMode('mixer');
            loadTrackToDeckA(t, false);
            notify(`Canal A carregado na ${playerMode === 'pro' ? 'Mesa DJ Pro' : 'Mesa de Som Pro'}: ${t.title}`);
          }
        } else if (act === 'deckB') {
          const t = list.tracks.find(x => x.id === id);
          if (t) loadTrackToDeckB(t);
        }
        return;
      }

      const row = e.target.closest('tr[data-id]');
      if (row) {
        selectedTrackId = row.getAttribute('data-id');
        renderPlaylistTable();
      }
    });

    tbody.addEventListener('dblclick', (e) => {
      if (e.target.closest('button')) return;
      const row = e.target.closest('tr[data-id]');
      if (row) {
        const id = row.getAttribute('data-id');
        const track = getActiveList().tracks.find(t => t.id === id);
        if (track) loadAndPlayTrack(track);
      }
    });

    // --- Pro Mixer, Deck B, Sampler Pads & Keyboard Shortcuts ---
    initProMixerAndShortcuts(tbody);
    initYoutubeDownloader();

    tbody.addEventListener('dragstart', (e) => {
      const row = e.target.closest('tr[data-id]');
      if (!row) return;
      dragTrackId = row.getAttribute('data-id');
      if (e.dataTransfer) {
        e.dataTransfer.setData('text/dj-track-id', dragTrackId);
      }
      row.classList.add('dragging');
    });

    tbody.addEventListener('dragend', (e) => {
      const row = e.target.closest('tr[data-id]');
      if (row) row.classList.remove('dragging');
      dragTrackId = null;
    });

    tbody.addEventListener('dragover', (e) => {
      if (dragTrackId) e.preventDefault();
    });

    tbody.addEventListener('drop', (e) => {
      if (!dragTrackId) return;
      e.preventDefault();
      const targetRow = e.target.closest('tr[data-id]');
      if (!targetRow) return;
      const targetId = targetRow.getAttribute('data-id');
      if (targetId === dragTrackId) return;

      const tracks = getActiveList().tracks;
      const fromIdx = tracks.findIndex(t => t.id === dragTrackId);
      const toIdx = tracks.findIndex(t => t.id === targetId);
      if (fromIdx >= 0 && toIdx >= 0) {
        const [moved] = tracks.splice(fromIdx, 1);
        tracks.splice(toIdx, 0, moved);
        renderPlaylistTable();
        persistLibraryMeta();
      }
    });

    renderPlaylistTable();
    updateDeckButtons();
    startVisualizer();
    // Save playback progress regularly & preserve playing state right before reload
    setInterval(() => savePlaybackSession(false), 800);
    window.addEventListener('beforeunload', () => savePlaybackSession(true));
    window.addEventListener('pagehide', () => savePlaybackSession(true));
    restoreLibraryFromIDB();
  }

  // =========================================================================
  // Pro Mixer Console (Mesa de Som Profissional), Deck B, Sampler & Shortcuts
  // =========================================================================

  function applyChannelFilter(filterNode, val, now) {
    if (!filterNode) return;
    if (Math.abs(val) < 0.04) {
      filterNode.type = 'allpass';
      filterNode.frequency.setTargetAtTime(1000, now, 0.02);
    } else if (val < 0) {
      filterNode.type = 'lowpass';
      const freq = 120 * Math.pow(20000 / 120, 1 + val);
      filterNode.frequency.setTargetAtTime(Math.max(100, Math.min(20000, freq)), now, 0.02);
      filterNode.Q.setTargetAtTime(2.4, now, 0.02);
    } else {
      filterNode.type = 'highpass';
      const freq = 20 * Math.pow(6000 / 20, val);
      filterNode.frequency.setTargetAtTime(Math.max(20, Math.min(6000, freq)), now, 0.02);
      filterNode.Q.setTargetAtTime(2.4, now, 0.02);
    }
  }

  function applyMixerState() {
    if (!mixerNodes || !playerCtx) return;
    const now = playerCtx.currentTime;
    const s = mixerState;

    // In simple mode, keep Channel A at unity and crossfader full A so nothing surprises the user
    const isPro = playerMode === 'pro' || playerMode === 'mixer';
    const cross = isPro ? s.crossfader : -1;
    const norm = (cross + 1) * 0.5;
    let crossA = 1;
    let crossB = 0;
    if (s.crossCurve === 'blend') {
      crossA = 1 - norm;
      crossB = norm;
    } else if (s.crossCurve === 'scratch') {
      crossA = cross > 0.85 ? 0 : 1;
      crossB = cross < -0.85 ? 0 : 1;
    } else {
      // Equal-power curve
      crossA = Math.cos(norm * Math.PI * 0.5);
      crossB = Math.sin(norm * Math.PI * 0.5);
    }

    const anySolo = isPro && (s.soloA || s.soloB);
    const anyPfl = isPro && (s.pflA || s.pflB);
    const muteEffA = isPro ? (s.muteA || (anySolo && !s.soloA)) : false;
    const muteEffB = isPro ? (s.muteB || (anySolo && !s.soloB)) : true;

    let gainOutA = muteEffA ? 0 : (isPro ? s.faderA * crossA : 1);
    let gainOutB = muteEffB ? 0 : s.faderB * crossB;
    if (anyPfl) {
      const cueBlend = 1 - s.cueMix;
      const mstBlend = s.cueMix;
      gainOutA = s.pflA ? Math.max(gainOutA * mstBlend, s.faderA * cueBlend) : gainOutA * mstBlend;
      gainOutB = s.pflB ? Math.max(gainOutB * mstBlend, s.faderB * cueBlend) : gainOutB * mstBlend;
    }

    mixerNodes.chAGain.gain.setTargetAtTime(isPro ? s.gainA : 1, now, 0.02);
    mixerNodes.chALow.gain.setTargetAtTime(isPro ? (s.killLowA ? -40 : s.lowA) : 0, now, 0.02);
    mixerNodes.chAMid.gain.setTargetAtTime(isPro ? (s.killMidA ? -40 : s.midA) : 0, now, 0.02);
    mixerNodes.chAHigh.gain.setTargetAtTime(isPro ? (s.killHighA ? -40 : s.highA) : 0, now, 0.02);
    applyChannelFilter(mixerNodes.chAFilter, isPro ? s.filterA : 0, now);
    mixerNodes.chAPan.pan.setTargetAtTime(isPro ? s.panA : 0, now, 0.02);
    mixerNodes.chAFader.gain.setTargetAtTime(gainOutA, now, 0.02);

    mixerNodes.chBGain.gain.setTargetAtTime(s.gainB, now, 0.02);
    mixerNodes.chBLow.gain.setTargetAtTime(s.killLowB ? -40 : s.lowB, now, 0.02);
    mixerNodes.chBMid.gain.setTargetAtTime(s.killMidB ? -40 : s.midB, now, 0.02);
    mixerNodes.chBHigh.gain.setTargetAtTime(s.killHighB ? -40 : s.highB, now, 0.02);
    applyChannelFilter(mixerNodes.chBFilter, s.filterB, now);
    mixerNodes.chBPan.pan.setTargetAtTime(s.panB, now, 0.02);
    mixerNodes.chBFader.gain.setTargetAtTime(gainOutB, now, 0.02);

    mixerNodes.masterGain.gain.setTargetAtTime(isPro ? s.masterFader : 1, now, 0.02);
    mixerNodes.masterLimiter.threshold.setTargetAtTime(isPro && s.limiterOn ? -1.5 : 0, now, 0.02);
    mixerNodes.masterLimiter.ratio.setTargetAtTime(isPro && s.limiterOn ? 12 : 1, now, 0.02);
  }

  function calcAnalyserRmsPct(node) {
    if (!node) return 0;
    const buf = new Uint8Array(node.fftSize);
    node.getByteTimeDomainData(buf);
    let sum = 0;
    for (let i = 0; i < buf.length; i++) {
      const v = (buf[i] - 128) / 128;
      sum += v * v;
    }
    const rms = Math.sqrt(sum / buf.length);
    return Math.min(100, Math.round(rms * 240));
  }

  function updateMixerVuMeters() {
    const pctA = calcAnalyserRmsPct(mixerNodes.chAAnalyser) + '%';
    const pctB = calcAnalyserRmsPct(mixerNodes.chBAnalyser) + '%';
    const pctML = calcAnalyserRmsPct(mixerNodes.masterAnalyserL) + '%';
    const pctMR = calcAnalyserRmsPct(mixerNodes.masterAnalyserR) + '%';
    if ($('mxVuA')) $('mxVuA').style.height = pctA;
    if ($('mxVuB')) $('mxVuB').style.height = pctB;
    if ($('mxVuMasterL')) $('mxVuMasterL').style.height = pctML;
    if ($('mxVuMasterR')) $('mxVuMasterR').style.height = pctMR;
    if ($('smxVuA')) $('smxVuA').style.height = pctA;
    if ($('smxVuB')) $('smxVuB').style.height = pctB;
    if ($('smxVuMasterL')) $('smxVuMasterL').style.height = pctML;
    if ($('smxVuMasterR')) $('smxVuMasterR').style.height = pctMR;
  }

  function updateDeckBPlayBtn(playing) {
    const btn = $('deckBPlayBtn');
    if (btn) btn.textContent = playing ? '⏸ Pause B' : '▶ Play B';
  }

  function updateDeckBSeekUI() {
    if (!audioElB) return;
    const cur = audioElB.currentTime || 0;
    const dur = isFinite(audioElB.duration) ? audioElB.duration : 0;
    if ($('deckBCurTime')) $('deckBCurTime').textContent = formatMMSS(cur);
    if ($('deckBTotTime')) $('deckBTotTime').textContent = formatMMSS(dur);
    if ($('deckBSeek') && dur > 0) {
      $('deckBSeek').value = String((cur / dur) * 100);
    }
  }

  function loadTrackToDeckB(track) {
    if (!track) return;
    if (playerMode === 'simple' || playerMode === 'master') setPlayerMode('mixer');
    ensureAudioPipeline();
    deckBTrack = track;
    audioElB.src = track.url;
    if (playerMode === 'mixer' && $('deckBSpeed')) {
      audioElB.playbackRate = parseFloat($('deckBSpeed').value) || 1;
    }
    if ($('deckBTitle')) $('deckBTitle').textContent = track.title;
    if ($('deckBPlayBtn')) $('deckBPlayBtn').disabled = false;
    if ($('deckBStopBtn')) $('deckBStopBtn').disabled = false;
    if ($('deckBCueBtn')) $('deckBCueBtn').disabled = false;
    if ($('deckBSeek')) $('deckBSeek').disabled = false;
    if (window.DJConsole) window.DJConsole.onTrackLoaded('B', track);
    notify(`Deck B carregado: ${track.title}`);
  }

  function toggleDeckBPlay() {
    if (!deckBTrack) {
      notify('Carregue uma faixa no Deck B primeiro.');
      return;
    }
    ensureAudioPipeline();
    if (audioElB.paused) {
      audioElB.play().catch(() => notify('Não foi possível reproduzir no Deck B.'));
    } else {
      audioElB.pause();
    }
  }

  // --- 8 Sampler / Soundboard Pads (Synth defaults + custom file support) ---
  const SAMPLER_DEFAULTS = [
    { name: 'Impacto', type: 'boom' },
    { name: 'Airhorn', type: 'horn' },
    { name: 'Caixa', type: 'snare' },
    { name: 'Laser', type: 'laser' },
    { name: 'Sino', type: 'bell' },
    { name: 'Aplauso', type: 'clap' },
    { name: 'Vinheta', type: 'chord' },
    { name: 'Bleep', type: 'bleep' }
  ];
  const samplerPads = SAMPLER_DEFAULTS.map((d, i) => ({
    index: i,
    name: d.name,
    type: d.type,
    buffer: null
  }));
  let pendingPadLoadIndex = -1;

  function renderSamplerPads() {
    const grid = $('plSamplerGrid');
    if (!grid) return;
    grid.innerHTML = samplerPads.map((p, idx) => `
      <div class="sampler-pad" data-pad="${idx}" role="button" tabindex="0" title="Disparar Pad ${idx + 1} (tecla ${idx + 1})">
        <span class="pad-key">[${idx + 1}]</span>
        <span class="pad-name">${escapeHtml(p.name)}</span>
        <button class="pad-load-btn" type="button" data-pad-load="${idx}" title="Carregar áudio neste pad">📁</button>
      </div>
    `).join('');
  }

  function playSynthPad(type, dest) {
    const now = playerCtx.currentTime;
    if (type === 'boom') {
      const osc = playerCtx.createOscillator();
      const g = playerCtx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(140, now);
      osc.frequency.exponentialRampToValueAtTime(34, now + 0.45);
      g.gain.setValueAtTime(0.9, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.5);
      osc.connect(g); g.connect(dest);
      osc.start(now); osc.stop(now + 0.52);
    } else if (type === 'horn') {
      [392, 493.88, 587.33].forEach((freq) => {
        const osc = playerCtx.createOscillator();
        const g = playerCtx.createGain();
        osc.type = 'sawtooth';
        osc.frequency.setValueAtTime(freq, now);
        g.gain.setValueAtTime(0.18, now);
        g.gain.exponentialRampToValueAtTime(0.001, now + 0.55);
        osc.connect(g); g.connect(dest);
        osc.start(now); osc.stop(now + 0.58);
      });
    } else if (type === 'snare' || type === 'clap') {
      const len = Math.floor(playerCtx.sampleRate * (type === 'clap' ? 0.35 : 0.2));
      const buf = playerCtx.createBuffer(1, len, playerCtx.sampleRate);
      const data = buf.getChannelData(0);
      for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * Math.exp(-i / (len * 0.3));
      const src = playerCtx.createBufferSource();
      src.buffer = buf;
      const flt = playerCtx.createBiquadFilter();
      flt.type = 'bandpass';
      flt.frequency.value = type === 'clap' ? 1400 : 2200;
      const g = playerCtx.createGain();
      g.gain.setValueAtTime(0.7, now);
      src.connect(flt); flt.connect(g); g.connect(dest);
      src.start(now);
    } else if (type === 'laser') {
      const osc = playerCtx.createOscillator();
      const g = playerCtx.createGain();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(1600, now);
      osc.frequency.exponentialRampToValueAtTime(110, now + 0.28);
      g.gain.setValueAtTime(0.35, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.3);
      osc.connect(g); g.connect(dest);
      osc.start(now); osc.stop(now + 0.32);
    } else if (type === 'bell') {
      const osc = playerCtx.createOscillator();
      const g = playerCtx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(1046.5, now);
      g.gain.setValueAtTime(0.5, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.8);
      osc.connect(g); g.connect(dest);
      osc.start(now); osc.stop(now + 0.82);
    } else if (type === 'chord') {
      [261.63, 329.63, 392, 523.25].forEach((freq) => {
        const osc = playerCtx.createOscillator();
        const g = playerCtx.createGain();
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(freq, now);
        g.gain.setValueAtTime(0.18, now);
        g.gain.exponentialRampToValueAtTime(0.001, now + 0.65);
        osc.connect(g); g.connect(dest);
        osc.start(now); osc.stop(now + 0.68);
      });
    } else {
      const osc = playerCtx.createOscillator();
      const g = playerCtx.createGain();
      osc.type = 'square';
      osc.frequency.setValueAtTime(880, now);
      g.gain.setValueAtTime(0.25, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.14);
      osc.connect(g); g.connect(dest);
      osc.start(now); osc.stop(now + 0.15);
    }
  }

  function triggerSamplerPad(idx) {
    const pad = samplerPads[idx];
    if (!pad) return;
    ensureAudioPipeline();
    const dest = mixerNodes ? mixerNodes.masterGain : playerCtx.destination;

    if (pad.buffer) {
      const src = playerCtx.createBufferSource();
      src.buffer = pad.buffer;
      src.connect(dest);
      src.start(0);
    } else {
      playSynthPad(pad.type, dest);
    }

    const el = document.querySelector(`.sampler-pad[data-pad="${idx}"]`);
    if (el) {
      el.classList.add('firing');
      setTimeout(() => el.classList.remove('firing'), 160);
    }
  }

  function setSyncMode(mode) {
    syncMode = ['sync-track', 'sync-list', 'independent'].includes(mode) ? mode : 'sync-track';
    const sel = $('plSyncModeSelect');
    if (sel && sel.value !== syncMode) sel.value = syncMode;
    const badge = $('plSyncStatusBadge');
    if (badge) {
      badge.textContent = syncMode === 'sync-track'
        ? '🔗 Mesma Música'
        : syncMode === 'sync-list'
          ? '📋 Mesma Lista'
          : '🔀 Independentes';
    }
    const drawerSel = $('drawerSyncSelect');
    if (drawerSel && drawerSel.value !== syncMode) drawerSel.value = syncMode;
    try { localStorage.setItem('sonicforge_sync_mode_v3', syncMode); } catch (_) {}
  }

  function setPlayerMode(mode) {
    const prevMode = playerMode;
    playerMode = ['simple', 'master', 'mixer', 'pro'].includes(mode) ? mode : 'simple';
    let nativeHandoff = null;
    if (playerMode !== 'simple' && nativePlaybackActive) {
      if (deckATrack) {
        nativeHandoff = {
          track: deckATrack,
          pos: nativePosSec || 0,
          wasPlaying: !!nativeIsPlaying
        };
      }
      stopNativeIfActive();
    }
    const isSimple = playerMode === 'simple';
    const isMaster = playerMode === 'master';
    const isMixer = playerMode === 'mixer';
    const isPro = playerMode === 'pro';

    // Handle Playlist / Track Sync between Player modes
    if (syncMode === 'independent') {
      modeListMap[prevMode] = activeListId;
      const targetList = modeListMap[playerMode];
      if (targetList && playlists.some((l) => l.id === targetList)) {
        activeListId = targetList;
      }
      renderListSelector();
      renderPlaylistTable();
    } else if (syncMode === 'sync-track' && deckATrack && window.DJConsole && isPro) {
      window.DJConsole.onTrackLoaded('A', deckATrack);
    }

    if ($('playerLayout')) {
      $('playerLayout').classList.toggle('master-mode', isMaster);
      $('playerLayout').classList.toggle('mixer-mode', isMixer);
      $('playerLayout').classList.toggle('pro-mode', isPro);
    }
    if ($('plSimpleDeck')) $('plSimpleDeck').classList.toggle('hidden', !isSimple);
    if ($('plMasterRackPanel')) $('plMasterRackPanel').classList.toggle('hidden', !isMaster);
    if ($('plClassicMixerPanel')) $('plClassicMixerPanel').classList.toggle('hidden', !isMixer);
    if ($('plProMixerPanel')) $('plProMixerPanel').classList.toggle('hidden', !isPro);
    if ($('plModeSimpleBtn')) $('plModeSimpleBtn').classList.toggle('active', isSimple);
    if ($('plModeMasterBtn')) $('plModeMasterBtn').classList.toggle('active', isMaster);
    if ($('plModeMixerBtn')) $('plModeMixerBtn').classList.toggle('active', isMixer);
    if ($('plModeProBtn')) $('plModeProBtn').classList.toggle('active', isPro);
    try { localStorage.setItem('sonicforge_pl_mode_v1', playerMode); } catch (_) {}
    applyMixerState();
    if (isMaster && window.MasterRack && typeof window.MasterRack.onShow === 'function') {
      window.MasterRack.onShow();
    }
    if (nativeHandoff) {
      loadTrackToDeckA(nativeHandoff.track, nativeHandoff.wasPlaying, nativeHandoff.pos);
    }
  }

  // --- Customizable Keyboard Shortcuts ---
  const SHORTCUT_STORAGE_KEY = 'sonicforge_pl_shortcuts_v1';
  const SHORTCUT_DEFS = [
    { id: 'playPause', label: 'Tocar / Pausar (Deck A)', defaultCode: 'Space' },
    { id: 'stop', label: 'Parar Reprodução (Deck A)', defaultCode: 'KeyS' },
    { id: 'seekBack', label: 'Retroceder 5 segundos', defaultCode: 'ArrowLeft' },
    { id: 'seekFwd', label: 'Avançar 5 segundos', defaultCode: 'ArrowRight' },
    { id: 'prevTrack', label: 'Faixa Anterior', defaultCode: 'KeyJ' },
    { id: 'nextTrack', label: 'Próxima Faixa', defaultCode: 'KeyK' },
    { id: 'volUp', label: 'Aumentar Volume', defaultCode: 'Equal' },
    { id: 'volDown', label: 'Diminuir Volume', defaultCode: 'Minus' },
    { id: 'mute', label: 'Mudo / Desmutar', defaultCode: 'KeyM' },
    { id: 'repeat', label: 'Alternar Repetição', defaultCode: 'KeyR' },
    { id: 'shuffle', label: 'Alternar Aleatório (Shuffle)', defaultCode: 'KeyH' },
    { id: 'toggleProMode', label: 'Alternar Simples / Mesa Pro', defaultCode: 'KeyP' },
    { id: 'deckBPlay', label: 'Tocar / Pausar Deck B (Mesa Pro)', defaultCode: 'KeyB' },
    { id: 'crossLeft', label: 'Crossfader para Deck A', defaultCode: 'BracketLeft' },
    { id: 'crossCenter', label: 'Centralizar Crossfader', defaultCode: 'Backslash' },
    { id: 'crossRight', label: 'Crossfader para Deck B', defaultCode: 'BracketRight' },
    { id: 'pad1', label: 'Sampler Pad 1', defaultCode: 'Digit1' },
    { id: 'pad2', label: 'Sampler Pad 2', defaultCode: 'Digit2' },
    { id: 'pad3', label: 'Sampler Pad 3', defaultCode: 'Digit3' },
    { id: 'pad4', label: 'Sampler Pad 4', defaultCode: 'Digit4' },
    { id: 'pad5', label: 'Sampler Pad 5', defaultCode: 'Digit5' },
    { id: 'pad6', label: 'Sampler Pad 6', defaultCode: 'Digit6' },
    { id: 'pad7', label: 'Sampler Pad 7', defaultCode: 'Digit7' },
    { id: 'pad8', label: 'Sampler Pad 8', defaultCode: 'Digit8' }
  ];

  let shortcutMap = {};
  let recordingShortcutId = null;

  function loadShortcuts() {
    const defaults = {};
    SHORTCUT_DEFS.forEach(d => { defaults[d.id] = d.defaultCode; });
    try {
      const saved = JSON.parse(localStorage.getItem(SHORTCUT_STORAGE_KEY) || 'null');
      shortcutMap = saved ? { ...defaults, ...saved } : defaults;
    } catch (_) {
      shortcutMap = defaults;
    }
  }

  function saveShortcuts() {
    try { localStorage.setItem(SHORTCUT_STORAGE_KEY, JSON.stringify(shortcutMap)); } catch (_) {}
  }

  function formatKeyCode(code) {
    if (!code) return '---';
    if (code === 'Space') return 'Espaço';
    if (code.startsWith('Key')) return code.slice(3);
    if (code.startsWith('Digit')) return code.slice(5);
    if (code === 'ArrowLeft') return '←';
    if (code === 'ArrowRight') return '→';
    if (code === 'Equal') return '+ / =';
    if (code === 'Minus') return '-';
    if (code === 'BracketLeft') return '[';
    if (code === 'BracketRight') return ']';
    if (code === 'Backslash') return '\\';
    return code;
  }

  function renderShortcutsModalList() {
    const listEl = $('plShortcutsList');
    if (!listEl) return;
    listEl.innerHTML = SHORTCUT_DEFS.map(def => {
      const isRec = recordingShortcutId === def.id;
      return `<div class="shortcut-row">
        <span>${escapeHtml(def.label)}</span>
        <button type="button" class="shortcut-key-btn ${isRec ? 'recording' : ''}" data-sc-id="${def.id}">
          ${isRec ? 'Pressione tecla...' : escapeHtml(formatKeyCode(shortcutMap[def.id]))}
        </button>
      </div>`;
    }).join('');
  }

  function initProMixerAndShortcuts(tbody) {
    loadShortcuts();
    renderSamplerPads();
    setPlayerMode('simple');

    try {
      const savedSc = localStorage.getItem('sonicforge_pl_shortcuts_on_v1');
      if (savedSc === 'false') {
        shortcutsEnabled = false;
        $('plShortcutsToggle').classList.remove('active');
        $('plShortcutsToggle').setAttribute('aria-pressed', 'false');
        $('plShortcutsToggle').textContent = '⌨ Atalhos: OFF';
      }
    } catch (_) {}

    $('plModeSimpleBtn')?.addEventListener('click', () => setPlayerMode('simple'));
    $('plModeMasterBtn')?.addEventListener('click', () => setPlayerMode('master'));
    $('plModeMixerBtn')?.addEventListener('click', () => setPlayerMode('mixer'));
    $('plModeProBtn')?.addEventListener('click', () => setPlayerMode('pro'));

    // Sync Mode selector (Mesma Música / Mesma Lista / Independentes)
    try {
      const savedSync = localStorage.getItem('sonicforge_sync_mode_v3');
      if (savedSync) setSyncMode(savedSync);
      else setSyncMode('sync-track');
    } catch (_) {
      setSyncMode('sync-track');
    }
    $('plSyncModeSelect')?.addEventListener('change', (e) => {
      setSyncMode(e.target.value);
      notify(
        e.target.value === 'sync-track'
          ? 'Sincronizado: todos os players usam a mesma música.'
          : e.target.value === 'sync-list'
            ? 'Sincronizado: todos os players usam a mesma lista.'
            : 'Modo independente: cada player pode usar sua própria lista.'
      );
    });
    $('drawerSyncSelect')?.addEventListener('change', (e) => {
      setSyncMode(e.target.value);
    });

    // Quick Tool Icon Buttons inside Simple Player (Mobile/Tablet Hero)
    document.querySelectorAll('[data-quick-tool]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const tool = btn.getAttribute('data-quick-tool');
        const layoutEl = $('playerLayout');
        if (tool === 'master') {
          if (layoutEl) layoutEl.setAttribute('data-mob-tab', 'master');
          setPlayerMode('master');
        } else if (tool === 'mixer') {
          if (layoutEl) layoutEl.setAttribute('data-mob-tab', 'mixer');
          setPlayerMode('mixer');
        } else if (tool === 'dj') {
          setPlayerMode('pro');
        } else if (tool === 'list') {
          if (layoutEl) layoutEl.setAttribute('data-mob-tab', 'list');
          document.querySelectorAll('#plMobileNav .pl-mob-tab').forEach((b) => {
            b.classList.toggle('active', b.getAttribute('data-mob-tab') === 'list');
          });
        } else if (tool === 'editor') {
          document.getElementById('tabEditor')?.click();
        } else if (tool === 'converter') {
          document.getElementById('tabConverter')?.click();
        }
      });
    });

    // Mobile Quick Section Switcher
    const mobTabs = document.querySelectorAll('#plMobileNav .pl-mob-tab');
    const layoutEl = $('playerLayout');
    if (layoutEl && !layoutEl.getAttribute('data-mob-tab')) {
      layoutEl.setAttribute('data-mob-tab', 'both');
    }
    mobTabs.forEach((btn) => {
      btn.addEventListener('click', () => {
        const tab = btn.getAttribute('data-mob-tab');
        mobTabs.forEach((b) => b.classList.toggle('active', b === btn));
        if (layoutEl) layoutEl.setAttribute('data-mob-tab', tab);
        if (tab === 'master') setPlayerMode('master');
        else if (tab === 'mixer') setPlayerMode('mixer');
        else if (tab === 'deck' || tab === 'both') {
          if (playerMode === 'mixer' || playerMode === 'master') setPlayerMode('simple');
        }
      });
    });

    const fxToggleBtn = $('plMobileFxToggle');
    if (fxToggleBtn && $('plSimpleDeck')) {
      fxToggleBtn.addEventListener('click', () => {
        const open = $('plSimpleDeck').classList.toggle('mobile-fx-open');
        fxToggleBtn.setAttribute('aria-expanded', String(open));
        fxToggleBtn.textContent = open ? '▾ Ocultar Controles & Efeitos' : '⚙ Equalizador, Volume & Efeitos Ao Vivo';
      });
    }

    $('plShortcutsToggle')?.addEventListener('click', () => {
      shortcutsEnabled = !shortcutsEnabled;
      const btn = $('plShortcutsToggle');
      btn.classList.toggle('active', shortcutsEnabled);
      btn.setAttribute('aria-pressed', String(shortcutsEnabled));
      btn.textContent = shortcutsEnabled ? '⌨ Atalhos: ON' : '⌨ Atalhos: OFF';
      try { localStorage.setItem('sonicforge_pl_shortcuts_on_v1', String(shortcutsEnabled)); } catch (_) {}
      notify(shortcutsEnabled ? 'Atalhos de teclado ativados.' : 'Atalhos de teclado desativados.');
    });

    // Shortcuts Modal
    const openShortcutsModal = () => {
      recordingShortcutId = null;
      renderShortcutsModalList();
      $('plShortcutsModal')?.classList.remove('hidden');
    };
    const closeShortcutsModal = () => {
      recordingShortcutId = null;
      $('plShortcutsModal')?.classList.add('hidden');
    };
    $('plBtnShortcutsHelp')?.addEventListener('click', openShortcutsModal);
    $('plBtnCloseShortcuts')?.addEventListener('click', closeShortcutsModal);
    $('plBtnCloseShortcutsFooter')?.addEventListener('click', closeShortcutsModal);
    $('plBtnResetShortcuts')?.addEventListener('click', () => {
      SHORTCUT_DEFS.forEach(d => { shortcutMap[d.id] = d.defaultCode; });
      recordingShortcutId = null;
      saveShortcuts();
      renderShortcutsModalList();
      notify('Atalhos restaurados para o padrão.');
    });
    $('plShortcutsList')?.addEventListener('click', (e) => {
      const btn = e.target.closest('.shortcut-key-btn');
      if (!btn) return;
      recordingShortcutId = btn.getAttribute('data-sc-id');
      renderShortcutsModalList();
    });

    // Channel A & B Mixer controls
    const bindRange = (id, key, onChange) => {
      const el = $(id);
      if (!el) return;
      el.addEventListener('input', () => {
        mixerState[key] = parseFloat(el.value);
        if (onChange) onChange(mixerState[key]);
        applyMixerState();
      });
    };
    bindRange('mxGainA', 'gainA');
    bindRange('mxHighA', 'highA');
    bindRange('mxMidA', 'midA');
    bindRange('mxLowA', 'lowA');
    bindRange('djFilterA', 'filterA');
    bindRange('mxPanA', 'panA');
    bindRange('mxFaderA', 'faderA', (v) => { $('mxFaderAVal').textContent = Math.round(v * 100) + '%'; });

    bindRange('mxGainB', 'gainB');
    bindRange('mxHighB', 'highB');
    bindRange('mxMidB', 'midB');
    bindRange('mxLowB', 'lowB');
    bindRange('djFilterB', 'filterB');
    bindRange('mxPanB', 'panB');
    bindRange('mxFaderB', 'faderB', (v) => { $('mxFaderBVal').textContent = Math.round(v * 100) + '%'; });

    bindRange('mxFaderMaster', 'masterFader', (v) => { $('mxFaderMasterVal').textContent = Math.round(v * 100) + '%'; });
    bindRange('djCueMix', 'cueMix');
    bindRange('mxCrossfader', 'crossfader', () => {
      if (window.DJConsole) window.DJConsole.cancelAutoMix();
    });
    $('djCrossCurve')?.addEventListener('change', (e) => {
      mixerState.crossCurve = e.target.value || 'power';
      applyMixerState();
    });

    // Classic Mesa de Som Pro (smx*) bindings
    bindRange('smxGainA', 'gainA');
    bindRange('smxHighA', 'highA');
    bindRange('smxMidA', 'midA');
    bindRange('smxLowA', 'lowA');
    bindRange('smxPanA', 'panA');
    bindRange('smxFaderA', 'faderA', (v) => { if ($('smxFaderAVal')) $('smxFaderAVal').textContent = Math.round(v * 100) + '%'; });
    bindRange('smxGainB', 'gainB');
    bindRange('smxHighB', 'highB');
    bindRange('smxMidB', 'midB');
    bindRange('smxLowB', 'lowB');
    bindRange('smxPanB', 'panB');
    bindRange('smxFaderB', 'faderB', (v) => { if ($('smxFaderBVal')) $('smxFaderBVal').textContent = Math.round(v * 100) + '%'; });
    bindRange('smxFaderMaster', 'masterFader', (v) => { if ($('smxFaderMasterVal')) $('smxFaderMasterVal').textContent = Math.round(v * 100) + '%'; });
    bindRange('smxCrossfader', 'crossfader');

    const bindToggle = (id, key, labelOn, labelOff) => {
      const btn = $(id);
      if (!btn) return;
      btn.addEventListener('click', () => {
        mixerState[key] = !mixerState[key];
        btn.classList.toggle('active', mixerState[key]);
        btn.setAttribute('aria-pressed', String(mixerState[key]));
        if (labelOn && labelOff) btn.textContent = mixerState[key] ? labelOn : labelOff;
        applyMixerState();
      });
    };
    bindToggle('mxMuteA', 'muteA');
    bindToggle('mxSoloA', 'soloA');
    bindToggle('djPflA', 'pflA');
    bindToggle('djKillHighA', 'killHighA');
    bindToggle('djKillMidA', 'killMidA');
    bindToggle('djKillLowA', 'killLowA');
    bindToggle('mxMuteB', 'muteB');
    bindToggle('mxSoloB', 'soloB');
    bindToggle('djPflB', 'pflB');
    bindToggle('djKillHighB', 'killHighB');
    bindToggle('djKillMidB', 'killMidB');
    bindToggle('djKillLowB', 'killLowB');
    bindToggle('mxLimiterBtn', 'limiterOn', 'LIMITER ON', 'LIMITER OFF');

    bindToggle('smxMuteA', 'muteA');
    bindToggle('smxSoloA', 'soloA');
    bindToggle('smxMuteB', 'muteB');
    bindToggle('smxSoloB', 'soloB');
    bindToggle('smxLimiterBtn', 'limiterOn', 'LIMITER ON', 'LIMITER OFF');

    $('smxResetEqA')?.addEventListener('click', () => {
      Object.assign(mixerState, { highA: 0, midA: 0, lowA: 0, panA: 0 });
      ['smxHighA','smxMidA','smxLowA','smxPanA'].forEach(id => { if ($(id)) $(id).value = '0'; });
      applyMixerState();
    });
    $('smxResetEqB')?.addEventListener('click', () => {
      Object.assign(mixerState, { highB: 0, midB: 0, lowB: 0, panB: 0 });
      ['smxHighB','smxMidB','smxLowB','smxPanB'].forEach(id => { if ($(id)) $(id).value = '0'; });
      applyMixerState();
    });
    $('smxCrossCenterBtn')?.addEventListener('click', () => {
      mixerState.crossfader = 0;
      if ($('smxCrossfader')) $('smxCrossfader').value = '0';
      applyMixerState();
    });
    $('smxResetAllBtn')?.addEventListener('click', () => {
      Object.assign(mixerState, {
        gainA: 1, highA: 0, midA: 0, lowA: 0, panA: 0, faderA: 1, muteA: false, soloA: false,
        gainB: 1, highB: 0, midB: 0, lowB: 0, panB: 0, faderB: 1, muteB: false, soloB: false,
        masterFader: 0.9, crossfader: -1, limiterOn: true
      });
      ['smxGainA','smxFaderA','smxGainB','smxFaderB'].forEach(id => { if ($(id)) $(id).value = '1'; });
      ['smxHighA','smxMidA','smxLowA','smxPanA','smxHighB','smxMidB','smxLowB','smxPanB'].forEach(id => { if ($(id)) $(id).value = '0'; });
      if ($('smxFaderMaster')) $('smxFaderMaster').value = '0.9';
      if ($('smxCrossfader')) $('smxCrossfader').value = '-1';
      if ($('smxFaderAVal')) $('smxFaderAVal').textContent = '100%';
      if ($('smxFaderBVal')) $('smxFaderBVal').textContent = '100%';
      if ($('smxFaderMasterVal')) $('smxFaderMasterVal').textContent = '90%';
      ['smxMuteA','smxSoloA','smxMuteB','smxSoloB'].forEach(id => {
        if ($(id)) { $(id).classList.remove('active'); $(id).setAttribute('aria-pressed', 'false'); }
      });
      if ($('smxLimiterBtn')) { $('smxLimiterBtn').classList.add('active'); $('smxLimiterBtn').textContent = 'LIMITER ON'; }
      applyMixerState();
      notify('Mesa de som resetada.');
    });

    // Classic Mesa de Som Pro Deck B mini-transport controls
    $('deckBLoadSelBtn')?.addEventListener('click', () => {
      const list = getActiveList();
      const target = list.tracks.find(t => t.id === (selectedTrackId || currentTrackId)) || list.tracks[0];
      if (!target) return notify('Adicione músicas na playlist primeiro.');
      loadTrackToDeckB(target);
    });
    $('deckBFileInput')?.addEventListener('change', (e) => {
      const file = e.target.files[0];
      if (file) {
        const url = URL.createObjectURL(file);
        const ext = (file.name.split('.').pop() || 'audio').toLowerCase();
        loadTrackToDeckB({ id: 'b_' + Date.now(), title: file.name.replace(/\.[^/.]+$/, ''), url, file, ext, duration: 0 });
      }
      e.target.value = '';
    });
    $('deckBPlayBtn')?.addEventListener('click', toggleDeckBPlay);
    $('deckBStopBtn')?.addEventListener('click', () => {
      if (!audioElB) return;
      audioElB.pause(); audioElB.currentTime = 0;
      updateDeckBPlayBtn(false); updateDeckBSeekUI();
    });
    $('deckBCueBtn')?.addEventListener('click', () => {
      if (!audioElB) return;
      audioElB.currentTime = 0;
      updateDeckBSeekUI();
    });
    $('deckBSeek')?.addEventListener('input', (e) => {
      if (!audioElB || !isFinite(audioElB.duration)) return;
      audioElB.currentTime = (parseFloat(e.target.value) / 100) * audioElB.duration;
    });
    $('deckBSpeed')?.addEventListener('change', (e) => {
      if (audioElB) audioElB.playbackRate = parseFloat(e.target.value) || 1;
    });

    $('mxResetEqA')?.addEventListener('click', () => {
      Object.assign(mixerState, { highA: 0, midA: 0, lowA: 0, filterA: 0, panA: 0, killHighA: false, killMidA: false, killLowA: false });
      $('mxHighA').value = '0'; $('mxMidA').value = '0'; $('mxLowA').value = '0'; $('djFilterA').value = '0'; $('mxPanA').value = '0';
      ['djKillHighA','djKillMidA','djKillLowA'].forEach(id => $(id)?.classList.remove('active'));
      applyMixerState();
    });
    $('mxResetEqB')?.addEventListener('click', () => {
      Object.assign(mixerState, { highB: 0, midB: 0, lowB: 0, filterB: 0, panB: 0, killHighB: false, killMidB: false, killLowB: false });
      $('mxHighB').value = '0'; $('mxMidB').value = '0'; $('mxLowB').value = '0'; $('djFilterB').value = '0'; $('mxPanB').value = '0';
      ['djKillHighB','djKillMidB','djKillLowB'].forEach(id => $(id)?.classList.remove('active'));
      applyMixerState();
    });
    $('mxCrossCenterBtn')?.addEventListener('click', () => {
      if (window.DJConsole) window.DJConsole.cancelAutoMix();
      mixerState.crossfader = 0;
      $('mxCrossfader').value = '0';
      applyMixerState();
    });
    $('mxResetAllBtn')?.addEventListener('click', () => {
      if (window.DJConsole) window.DJConsole.cancelAutoMix();
      Object.assign(mixerState, {
        gainA: 1, highA: 0, midA: 0, lowA: 0, filterA: 0, panA: 0, faderA: 1,
        muteA: false, soloA: false, pflA: false, killHighA: false, killMidA: false, killLowA: false,
        gainB: 1, highB: 0, midB: 0, lowB: 0, filterB: 0, panB: 0, faderB: 1,
        muteB: false, soloB: false, pflB: false, killHighB: false, killMidB: false, killLowB: false,
        masterFader: 0.9, crossfader: -1, cueMix: 0.5, crossCurve: 'power', limiterOn: true
      });
      ['mxGainA','mxFaderA','mxGainB','mxFaderB'].forEach(id => { if ($(id)) $(id).value = '1'; });
      ['mxHighA','mxMidA','mxLowA','djFilterA','mxPanA','mxHighB','mxMidB','mxLowB','djFilterB','mxPanB'].forEach(id => { if ($(id)) $(id).value = '0'; });
      $('mxFaderMaster').value = '0.9';
      if ($('djCueMix')) $('djCueMix').value = '0.5';
      if ($('djCrossCurve')) $('djCrossCurve').value = 'power';
      $('mxCrossfader').value = '-1';
      $('mxFaderAVal').textContent = '100%';
      $('mxFaderBVal').textContent = '100%';
      $('mxFaderMasterVal').textContent = '90%';
      ['mxMuteA','mxSoloA','djPflA','djKillHighA','djKillMidA','djKillLowA','mxMuteB','mxSoloB','djPflB','djKillHighB','djKillMidB','djKillLowB'].forEach(id => {
        if ($(id)) { $(id).classList.remove('active'); $(id).setAttribute('aria-pressed', 'false'); }
      });
      $('mxLimiterBtn').classList.add('active'); $('mxLimiterBtn').textContent = 'LIMITER ON';
      applyMixerState();
      notify('Mesa de DJ resetada.');
    });

    // Initialize Professional DJ Console Engine (Waveforms, Jog Wheels, Hot Cues, Loops, BPM, Sync, REC)
    if (window.DJConsole) {
      window.DJConsole.init({
        ensurePipeline: () => { ensureAudioPipeline(); return playerCtx; },
        getAudioEl: (deckId) => (deckId === 'B' ? audioElB : audioEl),
        getDeckInputNode: (deckId) => (deckId === 'B' ? mixerNodes?.chBGain : gainNode),
        getMasterTapNode: () => (mixerNodes ? mixerNodes.masterLimiter : null),
        isProMode: () => playerMode === 'pro',
        getCrossfader: () => mixerState.crossfader,
        setCrossfader: (v) => {
          mixerState.crossfader = Math.max(-1, Math.min(1, v));
          if ($('mxCrossfader')) $('mxCrossfader').value = String(mixerState.crossfader);
          applyMixerState();
        },
        toggleDeckPlay: (deckId) => {
          if (deckId === 'B') {
            toggleDeckBPlay();
          } else {
            if (!deckATrack) return notify('Carregue uma faixa no Deck A primeiro.');
            ensureAudioPipeline();
            if (audioEl.paused) {
              if (onBeforePlay) onBeforePlay();
              audioEl.play().catch(() => notify('Não foi possível reproduzir no Deck A.'));
            } else {
              audioEl.pause();
            }
          }
        },
        loadSelectedToDeck: (deckId) => {
          const list = getActiveList();
          const target = list.tracks.find(t => t.id === (selectedTrackId || currentTrackId)) || list.tracks[0];
          if (!target) return notify('Adicione músicas na playlist primeiro.');
          if (deckId === 'B') loadTrackToDeckB(target);
          else { loadTrackToDeckA(target, false); notify(`Deck A carregado: ${target.title}`); }
        },
        loadTrackIdToDeck: (deckId, trackId) => {
          const list = getActiveList();
          const target = list.tracks.find(t => t.id === trackId);
          if (!target) return;
          if (deckId === 'B') loadTrackToDeckB(target);
          else { loadTrackToDeckA(target, false); notify(`Deck A carregado: ${target.title}`); }
        },
        loadFileToDeck: (deckId, file) => {
          const url = URL.createObjectURL(file);
          const ext = (file.name.split('.').pop() || 'audio').toLowerCase();
          const track = { id: `${deckId.toLowerCase()}_${Date.now()}`, title: file.name.replace(/\.[^/.]+$/, ''), url, file, ext, duration: 0 };
          if (deckId === 'B') loadTrackToDeckB(track);
          else { loadTrackToDeckA(track, false); notify(`Deck A carregado: ${track.title}`); }
        },
        notify
      });
    }

    // Sampler Pads events
    $('plSamplerGrid')?.addEventListener('click', (e) => {
      const loadBtn = e.target.closest('[data-pad-load]');
      if (loadBtn) {
        e.stopPropagation();
        pendingPadLoadIndex = parseInt(loadBtn.getAttribute('data-pad-load'), 10);
        $('plPadFileInput')?.click();
        return;
      }
      const padEl = e.target.closest('.sampler-pad[data-pad]');
      if (padEl) {
        triggerSamplerPad(parseInt(padEl.getAttribute('data-pad'), 10));
      }
    });
    $('plPadFileInput')?.addEventListener('change', async (e) => {
      const file = e.target.files[0];
      if (file && pendingPadLoadIndex >= 0 && pendingPadLoadIndex < samplerPads.length) {
        try {
          ensureAudioPipeline();
          const arr = await file.arrayBuffer();
          const buf = await playerCtx.decodeAudioData(arr);
          samplerPads[pendingPadLoadIndex].buffer = buf;
          samplerPads[pendingPadLoadIndex].name = file.name.replace(/\.[^/.]+$/, '').slice(0, 14);
          renderSamplerPads();
          notify(`Pad ${pendingPadLoadIndex + 1} carregado: ${samplerPads[pendingPadLoadIndex].name}`);
        } catch (_) {
          notify('Não foi possível decodificar o áudio do pad.');
        }
      }
      pendingPadLoadIndex = -1;
      e.target.value = '';
    });

    // Unified Keyboard Shortcuts + Playlist Arrow Navigation
    window.addEventListener('keydown', (e) => {
      const modal = $('plShortcutsModal');
      if (modal && !modal.classList.contains('hidden')) {
        if (e.key === 'Escape') {
          if (recordingShortcutId) {
            recordingShortcutId = null;
            renderShortcutsModalList();
          } else {
            closeShortcutsModal();
          }
          return;
        }
        if (recordingShortcutId) {
          e.preventDefault();
          shortcutMap[recordingShortcutId] = e.code;
          recordingShortcutId = null;
          saveShortcuts();
          renderShortcutsModalList();
          return;
        }
        return;
      }

      const playerView = $('playerView');
      if (!playerView || playerView.classList.contains('hidden')) return;
      if (['INPUT', 'SELECT', 'TEXTAREA'].includes(document.activeElement.tagName)) return;

      // Playlist navigation (always active)
      const list = getActiveList();
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        if (!list.tracks.length) return;
        e.preventDefault();
        const curIdx = list.tracks.findIndex(t => t.id === (selectedTrackId || currentTrackId));
        const nextIdx = e.key === 'ArrowDown'
          ? Math.min(list.tracks.length - 1, curIdx + 1)
          : Math.max(0, curIdx <= 0 ? 0 : curIdx - 1);
        selectedTrackId = list.tracks[nextIdx].id;
        renderPlaylistTable();
        const rowEl = tbody.querySelector(`tr[data-id="${selectedTrackId}"]`);
        if (rowEl) rowEl.scrollIntoView({ block: 'nearest' });
        return;
      }
      if (e.key === 'Enter' && selectedTrackId) {
        const track = list.tracks.find(t => t.id === selectedTrackId);
        if (track) loadAndPlayTrack(track);
        return;
      }

      // Hardware Media Keys
      if (e.code === 'MediaPlayPause') { e.preventDefault(); $('plBtnPlayPause')?.click(); return; }
      if (e.code === 'MediaStop') { e.preventDefault(); stopPlayer(); return; }
      if (e.code === 'MediaNextTrack') { e.preventDefault(); playNext(false); return; }
      if (e.code === 'MediaPreviousTrack') { e.preventDefault(); playPrev(); return; }

      if (!shortcutsEnabled || e.ctrlKey || e.altKey || e.metaKey) return;

      const matched = Object.keys(shortcutMap).find(id => shortcutMap[id] === e.code);
      if (!matched) return;
      e.preventDefault();

      switch (matched) {
        case 'playPause': $('plBtnPlayPause')?.click(); break;
        case 'stop': stopPlayer(); break;
        case 'seekBack':
          if (audioEl && isFinite(audioEl.duration)) audioEl.currentTime = Math.max(0, audioEl.currentTime - 5);
          break;
        case 'seekFwd':
          if (audioEl && isFinite(audioEl.duration)) audioEl.currentTime = Math.min(audioEl.duration, audioEl.currentTime + 5);
          break;
        case 'prevTrack': playPrev(); break;
        case 'nextTrack': playNext(false); break;
        case 'volUp': {
          const vol = $('plVolume');
          vol.value = String(Math.min(1, parseFloat(vol.value) + 0.05));
          vol.dispatchEvent(new Event('input'));
          break;
        }
        case 'volDown': {
          const vol = $('plVolume');
          vol.value = String(Math.max(0, parseFloat(vol.value) - 0.05));
          vol.dispatchEvent(new Event('input'));
          break;
        }
        case 'mute': $('plBtnMute')?.click(); break;
        case 'repeat': $('plBtnRepeat')?.click(); break;
        case 'shuffle': $('plBtnShuffle')?.click(); break;
        case 'toggleProMode': {
          const order = ['simple', 'master', 'mixer', 'pro'];
          setPlayerMode(order[(order.indexOf(playerMode) + 1) % order.length]);
          break;
        }
        case 'deckBPlay': toggleDeckBPlay(); break;
        case 'crossLeft':
          mixerState.crossfader = Math.max(-1, mixerState.crossfader - 0.2);
          if ($('mxCrossfader')) $('mxCrossfader').value = String(mixerState.crossfader);
          applyMixerState();
          break;
        case 'crossCenter':
          mixerState.crossfader = 0;
          if ($('mxCrossfader')) $('mxCrossfader').value = '0';
          applyMixerState();
          break;
        case 'crossRight':
          mixerState.crossfader = Math.min(1, mixerState.crossfader + 0.2);
          if ($('mxCrossfader')) $('mxCrossfader').value = String(mixerState.crossfader);
          applyMixerState();
          break;
        default:
          if (matched.startsWith('pad')) {
            const idx = parseInt(matched.slice(3), 10) - 1;
            triggerSamplerPad(idx);
          }
      }
    });
  }

  function initYoutubeDownloader() {
    const modal = $('plYoutubeModal');
    if (!modal) return;
    let selectedOutputDir = '';
    let isDownloading = false;

    const close = () => {
      if (isDownloading) {
        if (window.sonicforgeDesktop?.cancelYoutube) {
          $('plYtProgressText').textContent = 'Cancelando download...';
          window.sonicforgeDesktop.cancelYoutube();
        }
        return;
      }
      modal.classList.add('hidden');
    };

    const setDownloadUi = (active) => {
      isDownloading = active;
      $('plBtnStartYoutube').disabled = active || !(window.sonicforgeDesktop && typeof window.sonicforgeDesktop.downloadYoutube === 'function');
      $('plBtnYtChooseFolder').disabled = active || !(window.sonicforgeDesktop && typeof window.sonicforgeDesktop.chooseDownloadFolder === 'function');
      $('plBtnCancelYoutube').disabled = false;
      $('plBtnCancelYoutube').textContent = active ? 'Cancelar' : 'Fechar';
    };

    const updateBitrateVis = () => {
      const fmt = $('plYtFormat').value;
      const lossless = fmt === 'wav' || fmt === 'flac';
      $('plYtBitrateGroup')?.classList.toggle('hidden', lossless);
    };
    $('plYtFormat')?.addEventListener('change', updateBitrateVis);
    updateBitrateVis();

    $('batchBtnYoutube')?.addEventListener('click', () => {
      const hasDesktop = !!(window.sonicforgeDesktop && typeof window.sonicforgeDesktop.downloadYoutube === 'function');
      $('plYtWebNotice')?.classList.toggle('hidden', hasDesktop);
      $('plBtnStartYoutube').disabled = !hasDesktop || isDownloading;
      $('plBtnYtChooseFolder').disabled = !hasDesktop;
      $('plYtProgressWrap')?.classList.add('hidden');
      modal.classList.remove('hidden');
      $('plYtUrl')?.focus();
    });

    $('plBtnCloseYoutube')?.addEventListener('click', close);
    $('plBtnCancelYoutube')?.addEventListener('click', close);

    $('plBtnYtChooseFolder')?.addEventListener('click', async () => {
      if (!window.sonicforgeDesktop?.chooseDownloadFolder) return;
      const res = await window.sonicforgeDesktop.chooseDownloadFolder();
      if (res && !res.canceled && res.path) {
        selectedOutputDir = res.path;
        $('plYtFolderPath').value = res.path;
      }
    });

    if (window.sonicforgeDesktop?.onYoutubeProgress) {
      window.sonicforgeDesktop.onYoutubeProgress((data) => {
        $('plYtProgressWrap')?.classList.remove('hidden');
        if (typeof data.percent === 'number') {
          $('plYtProgressFill').style.width = `${Math.max(0, Math.min(100, data.percent))}%`;
        }
        if (data.status) {
          $('plYtProgressText').textContent = data.status;
        }
      });
    }

    $('plBtnStartYoutube')?.addEventListener('click', async () => {
      if (isDownloading) return;
      const url = ($('plYtUrl')?.value || '').trim();
      if (!url) {
        notify('Cole o link do YouTube primeiro.');
        return;
      }

      setDownloadUi(true);
      $('plYtProgressWrap')?.classList.remove('hidden');
      $('plYtProgressFill').style.width = '8%';
      $('plYtProgressText').textContent = 'Conectando ao YouTube...';

      try {
        const fileInfo = await window.sonicforgeDesktop.downloadYoutube({
          url,
          format: $('plYtFormat').value,
          bitrate: $('plYtBitrate').value,
          outputDir: selectedOutputDir
        });
        if ($('plYtAddPlaylist')?.checked && fileInfo && onAddToBatch) {
          onAddToBatch(toTrackFileWrapper(fileInfo), { preConverted: true });
        }
        notify(`Áudio baixado: ${fileInfo.name}`);
        $('plYtUrl').value = '';
        setDownloadUi(false);
        close();
      } catch (err) {
        const msg = err?.message || 'Erro ao baixar áudio do YouTube.';
        $('plYtProgressText').textContent = msg;
        notify(msg);
        setDownloadUi(false);
      }
    });
  }

  function askPlaylistName(title, defaultValue) {
    return new Promise((resolve) => {
      const modal = $('plNameModal');
      const input = $('plNameInput');
      const titleEl = $('plNameModalTitle');
      if (!modal || !input) {
        resolve(defaultValue || '');
        return;
      }
      if (titleEl) titleEl.textContent = title || 'Nome da Playlist';
      input.value = defaultValue || '';
      modal.classList.remove('hidden');
      setTimeout(() => { input.focus(); input.select(); }, 20);

      const cleanup = (val) => {
        modal.classList.add('hidden');
        $('plBtnConfirmNameModal')?.removeEventListener('click', onConfirm);
        $('plBtnCancelNameModal')?.removeEventListener('click', onCancel);
        $('plBtnCloseNameModal')?.removeEventListener('click', onCancel);
        input.removeEventListener('keydown', onKey);
        resolve(val);
      };
      const onConfirm = () => cleanup(input.value.trim() || defaultValue || '');
      const onCancel = () => cleanup(null);
      const onKey = (e) => {
        if (e.key === 'Enter') { e.preventDefault(); onConfirm(); }
        else if (e.key === 'Escape') { e.preventDefault(); onCancel(); }
      };

      $('plBtnConfirmNameModal')?.addEventListener('click', onConfirm);
      $('plBtnCancelNameModal')?.addEventListener('click', onCancel);
      $('plBtnCloseNameModal')?.addEventListener('click', onCancel);
      input.addEventListener('keydown', onKey);
    });
  }

  async function addToActivePlaylist(fileList) {
    if (!fileList || !fileList.length) return;
    await addFiles(fileList);
  }

  async function createPlaylistWithFiles(name, fileList) {
    const cleanName = (name || '').trim() || `Convertidos ${new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`;
    const id = 'pl_' + Math.random().toString(36).slice(2, 9);
    playlists.push({ id, name: cleanName, tracks: [] });
    activeListId = id;
    renderListSelector();
    renderPlaylistTable();
    if (fileList && fileList.length) {
      await addFiles(fileList);
    }
    return cleanName;
  }

  return {
    init,
    stop: stopPlayer,
    drawVisualizerFrame,
    addToActivePlaylist,
    createPlaylistWithFiles,
    askPlaylistName,
    ensureAudioPipeline,
    getAudioNodes: () => ({
      ctx: playerCtx,
      analyser,
      masterGain: mixerNodes?.masterGain,
      masterLimiter: mixerNodes?.masterLimiter,
      masterAnalyserL: mixerNodes?.masterAnalyserL,
      masterAnalyserR: mixerNodes?.masterAnalyserR,
      eqLow,
      eqMid,
      eqHigh,
      fxNodes
    }),
    setPlayerMode,
    setSyncMode,
    getSyncMode: () => syncMode
  };
})();
