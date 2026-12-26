/**
 * app.js — SonicForge Studio Main Controller
 */
(function () {
  'use strict';

  const DSP = window.AudioDSP;
  const Encoders = window.AudioEncoders;

  // --- State ---
  let audioCtx = null;
  let currentBuffer = null;
  let clipboardBuffer = null;
  let fileName = 'audio_editado';
  let undoStack = [];
  let redoStack = [];
  const MAX_UNDO = 25;

  // Playback state
  let isPlaying = false;
  let isLooping = false;
  let playheadSec = 0;
  let playStartTime = 0;
  let playStartOffset = 0;
  let sourceNode = null;
  let fxNodes = null;
  let impulseBuffer = null;
  let analyserL = null;
  let analyserR = null;
  let analyserMain = null;
  let animFrameId = null;

  // View / Selection state
  let zoom = 1;
  let scrollRatio = 0; // 0..1 of scrollable range
  let selStartSec = null;
  let selEndSec = null;
  let isDragging = false;
  let dragAnchorSec = 0;

  // Recording state
  let mediaRecorder = null;
  let recChunks = [];
  let isRecording = false;

  // Batch queue
  let batchItems = [];

  // Editor loaded files (kept in alphabetical order)
  let editorFiles = [];
  let activeEditorFileId = null;

  // --- DOM Elements ---
  const $ = (id) => document.getElementById(id);

  const els = {
    tabEditor: $('tabEditor'),
    tabPlayer: $('tabPlayer'),
    tabConverter: $('tabConverter'),
    editorView: $('editorView'),
    playerView: $('playerView'),
    converterView: $('converterView'),

    btnSkipStart: $('btnSkipStart'),
    btnPlayPause: $('btnPlayPause'),
    iconPlay: $('iconPlay'),
    iconPause: $('iconPause'),
    btnStop: $('btnStop'),
    btnLoop: $('btnLoop'),
    btnRecord: $('btnRecord'),
    btnStartRecordEmpty: $('btnStartRecordEmpty'),

    lcdTime: $('lcdTime'),
    lcdMeta: $('lcdMeta'),
    btnUndo: $('btnUndo'),
    btnRedo: $('btnRedo'),
    fileInputMain: $('fileInputMain'),
    btnOpenExport: $('btnOpenExport'),
    btnGenerateDemo: $('btnGenerateDemo'),

    btnCut: $('btnCut'),
    edFileSelect: $('edFileSelect'),
    edVisMode: $('edVisMode'),
    btnCopy: $('btnCopy'),
    btnPaste: $('btnPaste'),
    btnDeleteSel: $('btnDeleteSel'),
    btnTrim: $('btnTrim'),
    btnSilence: $('btnSilence'),
    btnFadeIn: $('btnFadeIn'),
    btnFadeOut: $('btnFadeOut'),
    btnNormalize: $('btnNormalize'),
    btnReverse: $('btnReverse'),
    btnTrimSilence: $('btnTrimSilence'),

    btnZoomOut: $('btnZoomOut'),
    btnZoomIn: $('btnZoomIn'),
    btnZoomFit: $('btnZoomFit'),
    zoomSlider: $('zoomSlider'),
    scrollSlider: $('scrollSlider'),
    selectionInfo: $('selectionInfo'),
    btnMarkIn: $('btnMarkIn'),
    btnMarkOut: $('btnMarkOut'),
    selStartInput: $('selStartInput'),
    selEndInput: $('selEndInput'),
    btnSelAll: $('btnSelAll'),
    btnClearSel: $('btnClearSel'),
    chkEdAutoSave: $('chkEdAutoSave'),
    selEdAutoSaveInterval: $('selEdAutoSaveInterval'),
    btnEdSaveNow: $('btnEdSaveNow'),
    btnEdDiscardDraft: $('btnEdDiscardDraft'),
    edAutoSaveStatus: $('edAutoSaveStatus'),

    waveformDropZone: $('waveformDropZone'),
    emptyOverlay: $('emptyOverlay'),
    rulerCanvas: $('rulerCanvas'),
    waveformCanvas: $('waveformCanvas'),
    spectrumCanvas: $('spectrumCanvas'),
    peakFreqLabel: $('peakFreqLabel'),
    peakDbLabel: $('peakDbLabel'),
    vuLeft: $('vuLeft'),
    vuRight: $('vuRight'),

    chkLiveFx: $('chkLiveFx'),
    fxGain: $('fxGain'),
    fxPan: $('fxPan'),
    fxSpeed: $('fxSpeed'),
    fxEqLow: $('fxEqLow'),
    fxEqMid: $('fxEqMid'),
    fxEqHigh: $('fxEqHigh'),
    fxHpf: $('fxHpf'),
    fxLpf: $('fxLpf'),
    fxCompThresh: $('fxCompThresh'),
    fxCompRatio: $('fxCompRatio'),
    fxDelayMix: $('fxDelayMix'),
    fxDelayTime: $('fxDelayTime'),
    fxReverbMix: $('fxReverbMix'),
    fxChorus: $('fxChorus'),
    fxTremolo: $('fxTremolo'),
    fxTreble: $('fxTreble'),
    fxDrive: $('fxDrive'),
    fxAutopan: $('fxAutopan'),
    fxSubbass: $('fxSubbass'),
    btnResetFx: $('btnResetFx'),
    btnApplyFx: $('btnApplyFx'),

    exportModal: $('exportModal'),
    btnCloseExport: $('btnCloseExport'),
    btnCancelExport: $('btnCancelExport'),
    btnConfirmExport: $('btnConfirmExport'),
    exportFilename: $('exportFilename'),
    exportFormat: $('exportFormat'),
    exportBitrate: $('exportBitrate'),
    groupBitrate: $('groupBitrate'),
    exportBitDepth: $('exportBitDepth'),
    groupBitDepth: $('groupBitDepth'),
    exportSampleRate: $('exportSampleRate'),
    exportChannels: $('exportChannels'),
    exportBakeFx: $('exportBakeFx'),
    exportSelectionOnly: $('exportSelectionOnly'),
    exportSummary: $('exportSummary'),

    btnOpenDonate: $('btnOpenDonate'),
    donateModal: $('donateModal'),
    btnCloseDonate: $('btnCloseDonate'),
    btnCloseDonateFooter: $('btnCloseDonateFooter'),
    btnCopyPix: $('btnCopyPix'),
    pixKeyText: $('pixKeyText'),

    batchFileInput: $('batchFileInput'),
    batchDropZone: $('batchDropZone'),
    batchTableBody: $('batchTableBody'),
    btnBatchSortAZ: $('btnBatchSortAZ'),
    btnClearBatch: $('btnClearBatch'),
    btnRunBatch: $('btnRunBatch'),
    btnBatchSendPlayer: $('btnBatchSendPlayer'),
    btnBatchCreatePlaylist: $('btnBatchCreatePlaylist'),
    batchSelectAll: $('batchSelectAll'),
    batchFormat: $('batchFormat'),
    batchBitrate: $('batchBitrate'),
    batchGroupBitrate: $('batchGroupBitrate'),
    batchBitDepth: $('batchBitDepth'),
    batchGroupBitDepth: $('batchGroupBitDepth'),
    batchSampleRate: $('batchSampleRate'),
    batchChannels: $('batchChannels'),
    batchEffectMode: $('batchEffectMode'),
    batchNormalize: $('batchNormalize'),

    toast: $('toast')
  };

  // --- Helpers ---
  function getAudioContext() {
    if (!audioCtx) {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      try {
        audioCtx = new Ctx({ latencyHint: 'playback' });
      } catch (_) {
        audioCtx = new Ctx();
      }
      impulseBuffer = DSP.createImpulseResponse(audioCtx, 1.6, 2.6);
    }
    if (audioCtx.state === 'suspended') {
      audioCtx.resume();
    }
    return audioCtx;
  }

  let toastTimer = null;
  function showToast(msg) {
    els.toast.textContent = msg;
    els.toast.classList.remove('hidden');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => els.toast.classList.add('hidden'), 3000);
  }

  function formatTime(sec) {
    if (!isFinite(sec) || sec < 0) sec = 0;
    const mins = Math.floor(sec / 60);
    const secs = Math.floor(sec % 60);
    const ms = Math.floor((sec % 1) * 1000);
    return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}.${String(ms).padStart(3, '0')}`;
  }

  function formatBytes(bytes) {
    if (bytes < 1024) return bytes + ' B';
    if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + ' KB';
    return (bytes / (1024 * 1024)).toFixed(2) + ' MB';
  }

  function getFxParams() {
    return {
      gainDb: parseFloat(els.fxGain.value),
      pan: parseFloat(els.fxPan.value),
      speed: parseFloat(els.fxSpeed.value),
      eqLow: parseFloat(els.fxEqLow.value),
      eqMid: parseFloat(els.fxEqMid.value),
      eqHigh: parseFloat(els.fxEqHigh.value),
      hpf: parseFloat(els.fxHpf.value),
      lpf: parseFloat(els.fxLpf.value),
      compThresh: parseFloat(els.fxCompThresh.value),
      compRatio: parseFloat(els.fxCompRatio.value),
      delayMix: parseFloat(els.fxDelayMix.value),
      delayTimeMs: parseFloat(els.fxDelayTime.value),
      reverbMix: parseFloat(els.fxReverbMix.value),
      chorusMix: parseFloat(els.fxChorus.value),
      tremoloMix: parseFloat(els.fxTremolo.value),
      trebleDb: parseFloat(els.fxTreble.value),
      driveMix: parseFloat(els.fxDrive.value),
      autopanMix: parseFloat(els.fxAutopan.value),
      subbassDb: parseFloat(els.fxSubbass.value)
    };
  }

  function updateFxLabels() {
    const fx = getFxParams();
    $('valGain').textContent = `${fx.gainDb >= 0 ? '+' : ''}${fx.gainDb.toFixed(1)} dB`;
    $('valPan').textContent = fx.pan === 0 ? 'Centro' : (fx.pan < 0 ? `L ${Math.round(-fx.pan * 100)}%` : `R ${Math.round(fx.pan * 100)}%`);
    $('valSpeed').textContent = `${fx.speed.toFixed(2)}x`;
    $('valEqLow').textContent = `${fx.eqLow >= 0 ? '+' : ''}${fx.eqLow} dB`;
    $('valEqMid').textContent = `${fx.eqMid >= 0 ? '+' : ''}${fx.eqMid} dB`;
    $('valEqHigh').textContent = `${fx.eqHigh >= 0 ? '+' : ''}${fx.eqHigh} dB`;
    $('valHpf').textContent = `${fx.hpf} Hz`;
    $('valLpf').textContent = `${fx.lpf} Hz`;
    $('valCompThresh').textContent = `${fx.compThresh} dB`;
    $('valCompRatio').textContent = `${fx.compRatio}:1`;
    $('valDelayMix').textContent = `${Math.round(fx.delayMix * 100)}%`;
    $('valDelayTime').textContent = `${fx.delayTimeMs} ms`;
    $('valReverbMix').textContent = `${Math.round(fx.reverbMix * 100)}%`;
    $('valChorus').textContent = `${Math.round(fx.chorusMix * 100)}%`;
    $('valTremolo').textContent = `${Math.round(fx.tremoloMix * 100)}%`;
    $('valTreble').textContent = `+${fx.trebleDb} dB`;
    $('valDrive').textContent = `${Math.round(fx.driveMix * 100)}%`;
    $('valAutopan').textContent = `${Math.round(fx.autopanMix * 100)}%`;
    $('valSubbass').textContent = `+${fx.subbassDb} dB`;

    if (fxNodes && els.chkLiveFx.checked && audioCtx) {
      const now = audioCtx.currentTime;
      fxNodes.masterGain.gain.setTargetAtTime(Math.pow(10, fx.gainDb / 20), now, 0.015);
      fxNodes.panner.pan.setTargetAtTime(fx.pan, now, 0.015);
      fxNodes.eqLow.gain.setTargetAtTime(fx.eqLow, now, 0.015);
      fxNodes.eqMid.gain.setTargetAtTime(fx.eqMid, now, 0.015);
      fxNodes.eqHigh.gain.setTargetAtTime(fx.eqHigh, now, 0.015);
      fxNodes.hpf.frequency.setTargetAtTime(fx.hpf, now, 0.015);
      fxNodes.lpf.frequency.setTargetAtTime(fx.lpf, now, 0.015);
      fxNodes.comp.threshold.setTargetAtTime(fx.compThresh, now, 0.015);
      fxNodes.comp.ratio.setTargetAtTime(fx.compRatio, now, 0.015);
      fxNodes.delayWet.gain.setTargetAtTime(fx.delayMix, now, 0.015);
      fxNodes.delayNode.delayTime.setTargetAtTime(fx.delayTimeMs / 1000, now, 0.015);
      fxNodes.reverbWet.gain.setTargetAtTime(fx.reverbMix, now, 0.015);
      fxNodes.chorusWet.gain.setTargetAtTime(fx.chorusMix, now, 0.015);
      fxNodes.tremoloDepth.gain.setTargetAtTime(0.45 * fx.tremoloMix, now, 0.015);
      fxNodes.treble.gain.setTargetAtTime(fx.trebleDb, now, 0.015);
      fxNodes.driveWet.gain.setTargetAtTime(0.65 * fx.driveMix, now, 0.015);
      fxNodes.autopanDepth.gain.setTargetAtTime(fx.autopanMix, now, 0.015);
      fxNodes.subbass.gain.setTargetAtTime(fx.subbassDb, now, 0.015);
      if (sourceNode) {
        sourceNode.playbackRate.setTargetAtTime(fx.speed, now, 0.015);
      }
    }
  }

  function resetFxControls() {
    els.fxGain.value = 0;
    els.fxPan.value = 0;
    els.fxSpeed.value = 1;
    els.fxEqLow.value = 0;
    els.fxEqMid.value = 0;
    els.fxEqHigh.value = 0;
    els.fxHpf.value = 20;
    els.fxLpf.value = 20000;
    els.fxCompThresh.value = 0;
    els.fxCompRatio.value = 1;
    els.fxDelayMix.value = 0;
    els.fxDelayTime.value = 250;
    els.fxReverbMix.value = 0;
    els.fxChorus.value = 0;
    els.fxTremolo.value = 0;
    els.fxTreble.value = 0;
    els.fxDrive.value = 0;
    els.fxAutopan.value = 0;
    els.fxSubbass.value = 0;
    updateFxLabels();
  }

  // --- Undo / Redo (memory-safe for >60/120 min audio files) ---
  function getMaxUndoForBuffer(buf) {
    if (!buf) return MAX_UNDO;
    const dur = buf.duration || 0;
    if (dur > 2700) return 0; // >45 min: avoid multi-GB Float32 PCM clones
    if (dur > 1200) return 1; // 20-45 min
    if (dur > 600) return 2;  // 10-20 min
    return MAX_UNDO;
  }

  function pushUndo() {
    if (!currentBuffer) return;
    const limit = getMaxUndoForBuffer(currentBuffer);
    if (limit <= 0) {
      undoStack = [];
      redoStack = [];
      updateUIState();
      return;
    }
    try {
      undoStack.push(DSP.cloneBuffer(getAudioContext(), currentBuffer));
      while (undoStack.length > limit) undoStack.shift();
      redoStack = [];
    } catch (_) {
      undoStack = [];
    }
    updateUIState();
  }

  function undo() {
    if (!undoStack.length) return;
    stopPlayback();
    redoStack.push(DSP.cloneBuffer(getAudioContext(), currentBuffer));
    currentBuffer = undoStack.pop();
    playheadSec = Math.min(playheadSec, currentBuffer.duration);
    clearSelection();
    markEditorDirty();
    updateUIState();
    drawAll();
    showToast('Ação desfeita');
  }

  function redo() {
    if (!redoStack.length) return;
    stopPlayback();
    undoStack.push(DSP.cloneBuffer(getAudioContext(), currentBuffer));
    currentBuffer = redoStack.pop();
    playheadSec = Math.min(playheadSec, currentBuffer.duration);
    clearSelection();
    markEditorDirty();
    updateUIState();
    drawAll();
    showToast('Ação refeita');
  }

  // --- Selection & Viewport ---
  function hasSelection() {
    return selStartSec !== null && selEndSec !== null && Math.abs(selEndSec - selStartSec) > 0.005;
  }

  function getOrderedSelection() {
    if (!hasSelection()) return [0, currentBuffer ? currentBuffer.duration : 0];
    return [Math.min(selStartSec, selEndSec), Math.max(selStartSec, selEndSec)];
  }

  function clearSelection() {
    selStartSec = null;
    selEndSec = null;
    updateSelectionInfo();
  }

  function updateSelectionInfo() {
    const hasBuf = !!currentBuffer;
    const hasSel = hasBuf && hasSelection();
    if (!hasSel) {
      els.selectionInfo.textContent = hasBuf ? 'Seleção: Nenhuma (arraste na onda ou use [ Início / Fim ])' : 'Seleção: Nenhuma';
      if (els.selStartInput) els.selStartInput.value = '';
      if (els.selEndInput) els.selEndInput.value = '';
    } else {
      const [s, e] = getOrderedSelection();
      els.selectionInfo.textContent = `Seleção: ${formatTime(s)} → ${formatTime(e)} (${(e - s).toFixed(2)}s)`;
      if (els.selStartInput && document.activeElement !== els.selStartInput) {
        els.selStartInput.value = s.toFixed(2);
      }
      if (els.selEndInput && document.activeElement !== els.selEndInput) {
        els.selEndInput.value = e.toFixed(2);
      }
    }
    els.btnCut.disabled = !hasSel;
    els.btnCopy.disabled = !hasSel;
    els.btnDeleteSel.disabled = !hasSel;
    els.btnTrim.disabled = !hasSel;
    els.btnSilence.disabled = !hasSel;
    if (els.btnClearSel) els.btnClearSel.disabled = !hasSel;
  }

  function getVisibleWindow() {
    if (!currentBuffer) return { start: 0, end: 1, span: 1 };
    const total = currentBuffer.duration;
    const span = total / zoom;
    const maxStart = Math.max(0, total - span);
    const start = scrollRatio * maxStart;
    return { start, end: start + span, span };
  }

  function updateUIState() {
    const hasBuf = !!currentBuffer;
    els.emptyOverlay.classList.toggle('hidden', hasBuf);

    els.btnSkipStart.disabled = !hasBuf;
    els.btnPlayPause.disabled = !hasBuf;
    els.btnStop.disabled = !hasBuf;
    els.btnOpenExport.disabled = !hasBuf;
    els.btnApplyFx.disabled = !hasBuf;

    els.btnUndo.disabled = undoStack.length === 0;
    els.btnRedo.disabled = redoStack.length === 0;

    els.btnPaste.disabled = !hasBuf || !clipboardBuffer;
    els.btnFadeIn.disabled = !hasBuf;
    els.btnFadeOut.disabled = !hasBuf;
    els.btnNormalize.disabled = !hasBuf;
    els.btnReverse.disabled = !hasBuf;
    els.btnTrimSilence.disabled = !hasBuf;

    els.btnZoomOut.disabled = !hasBuf;
    els.btnZoomIn.disabled = !hasBuf;
    els.btnZoomFit.disabled = !hasBuf;
    els.zoomSlider.disabled = !hasBuf;
    els.scrollSlider.disabled = !hasBuf || zoom <= 1.01;
    if (els.btnMarkIn) els.btnMarkIn.disabled = !hasBuf;
    if (els.btnMarkOut) els.btnMarkOut.disabled = !hasBuf;
    if (els.btnSelAll) els.btnSelAll.disabled = !hasBuf;
    if (els.selStartInput) {
      els.selStartInput.disabled = !hasBuf;
      if (hasBuf) els.selStartInput.max = currentBuffer.duration.toFixed(2);
    }
    if (els.selEndInput) {
      els.selEndInput.disabled = !hasBuf;
      if (hasBuf) els.selEndInput.max = currentBuffer.duration.toFixed(2);
    }
    if (els.btnEdSaveNow) els.btnEdSaveNow.disabled = !hasBuf;

    if (hasBuf) {
      els.lcdMeta.textContent = `${currentBuffer.sampleRate} Hz • ${currentBuffer.numberOfChannels === 1 ? 'Mono' : 'Estéreo'} • ${currentBuffer.duration.toFixed(2)}s`;
      els.lcdTime.textContent = formatTime(playheadSec);
    } else {
      els.lcdMeta.textContent = 'Sem arquivo carregado';
      els.lcdTime.textContent = '00:00.000';
    }
    updateSelectionInfo();
  }

  // --- Load Audio ---
  async function loadAudioFile(file) {
    try {
      stopPlayback();
      const ctx = getAudioContext();
      const arrayBuf = await file.arrayBuffer();
      const decoded = await ctx.decodeAudioData(arrayBuf);
      currentBuffer = decoded;
      fileName = file.name.replace(/\.[^/.]+$/, '');
      undoStack = [];
      redoStack = [];
      playheadSec = 0;
      zoom = 1;
      scrollRatio = 0;
      els.zoomSlider.value = 1;
      els.scrollSlider.value = 0;
      clearSelection();
      markEditorDirty();
      updateUIState();
      drawAll();
      showToast(`Carregado: ${file.name}`);
      if (editorAutoSaveEnabled && currentBuffer.duration <= 900) {
        setTimeout(() => {
          if (currentBuffer && editorDirty) saveEditorDraft(true);
        }, 1500);
      }
    } catch (err) {
      console.error(err);
      showToast('Erro ao decodificar áudio. Verifique se o formato é suportado pelo navegador.');
    }
  }

  function generateDemoAudio() {
    stopPlayback();
    const ctx = getAudioContext();
    const sr = ctx.sampleRate;
    const dur = 6.0;
    const len = Math.floor(sr * dur);
    const buf = ctx.createBuffer(2, len, sr);
    const freqs = [220, 277.18, 329.63, 440]; // A major chord

    for (let c = 0; c < 2; c++) {
      const data = buf.getChannelData(c);
      for (let i = 0; i < len; i++) {
        const t = i / sr;
        const beat = (t % 0.5) < 0.08 ? Math.exp(-(t % 0.5) * 35) * 0.35 : 0;
        let pad = 0;
        for (let f = 0; f < freqs.length; f++) {
          const detune = c === 0 ? 1 : 1.003;
          pad += Math.sin(2 * Math.PI * freqs[f] * detune * t) * 0.14;
        }
        const env = Math.min(1, t / 0.15) * Math.min(1, (dur - t) / 0.4);
        data[i] = (pad + beat * Math.sin(2 * Math.PI * 110 * t)) * env;
      }
    }

    currentBuffer = buf;
    fileName = 'demo_sintetizador';
    undoStack = [];
    redoStack = [];
    playheadSec = 0;
    zoom = 1;
    scrollRatio = 0;
    clearSelection();
    markEditorDirty();
    updateUIState();
    drawAll();
    showToast('Áudio de demonstração gerado (6.0s Estéreo)');
  }

  // --- Playback & Telemetry ---
  function startPlayback() {
    if (!currentBuffer || isPlaying) return;
    const ctx = getAudioContext();

    const [selS, selE] = getOrderedSelection();
    const useSelection = hasSelection();
    let startOffset = playheadSec;

    if (useSelection && (startOffset < selS || startOffset >= selE)) {
      startOffset = selS;
      playheadSec = selS;
    } else if (startOffset >= currentBuffer.duration) {
      startOffset = 0;
      playheadSec = 0;
    }

    const src = ctx.createBufferSource();
    src.buffer = currentBuffer;
    const fx = getFxParams();
    const liveFxOn = els.chkLiveFx.checked;
    src.playbackRate.value = liveFxOn ? fx.speed : 1;

    // Analysers for Spectrum & Stereo VU
    analyserMain = ctx.createAnalyser();
    analyserMain.fftSize = 1024;
    analyserMain.smoothingTimeConstant = 0.8;

    const splitter = ctx.createChannelSplitter(2);
    analyserL = ctx.createAnalyser();
    analyserR = ctx.createAnalyser();
    analyserL.fftSize = 256;
    analyserR.fftSize = 256;

    const postGain = ctx.createGain();
    postGain.connect(analyserMain);
    postGain.connect(splitter);
    splitter.connect(analyserL, 0);
    splitter.connect(analyserR, currentBuffer.numberOfChannels > 1 ? 1 : 0);
    analyserMain.connect(ctx.destination);

    if (liveFxOn) {
      fxNodes = DSP.buildEffectsGraph(ctx, src, postGain, fx, impulseBuffer);
    } else {
      fxNodes = null;
      src.connect(postGain);
    }

    if (isLooping) {
      src.loop = true;
      src.loopStart = useSelection ? selS : 0;
      src.loopEnd = useSelection ? selE : currentBuffer.duration;
      src.start(0, startOffset);
    } else if (useSelection) {
      src.start(0, startOffset, selE - startOffset);
    } else {
      src.start(0, startOffset);
    }

    sourceNode = src;
    playStartTime = ctx.currentTime;
    playStartOffset = startOffset;
    isPlaying = true;

    els.btnPlayPause.classList.add('playing');
    els.iconPlay.classList.add('hidden');
    els.iconPause.classList.remove('hidden');

    src.onended = () => {
      if (isPlaying && !isLooping && sourceNode === src) {
        isPlaying = false;
        playheadSec = useSelection ? selS : 0;
        updateTransportUIStopped();
        drawAll();
      }
    };

    tickAnimation();
  }

  function pausePlayback() {
    if (!isPlaying) return;
    const rate = els.chkLiveFx.checked ? parseFloat(els.fxSpeed.value) : 1;
    playheadSec = playStartOffset + (audioCtx.currentTime - playStartTime) * rate;
    if (playheadSec > currentBuffer.duration) playheadSec = 0;
    stopSourceOnly();
    updateTransportUIStopped();
    drawAll();
  }

  function stopPlayback() {
    stopSourceOnly();
    if (currentBuffer) {
      playheadSec = hasSelection() ? getOrderedSelection()[0] : 0;
    } else {
      playheadSec = 0;
    }
    updateTransportUIStopped();
    clearMeters();
    drawAll();
  }

  function stopSourceOnly() {
    isPlaying = false;
    if (sourceNode) {
      try { sourceNode.onended = null; sourceNode.stop(); } catch (_) {}
      sourceNode.disconnect();
      sourceNode = null;
    }
    fxNodes = null;
    if (animFrameId) {
      cancelAnimationFrame(animFrameId);
      animFrameId = null;
    }
  }

  function updateTransportUIStopped() {
    els.btnPlayPause.classList.remove('playing');
    els.iconPlay.classList.remove('hidden');
    els.iconPause.classList.add('hidden');
    els.lcdTime.textContent = formatTime(playheadSec);
  }

  let lastMeterDrawMs = 0;
  let meterBufL = null;
  let meterBufR = null;
  let rulerCacheKey = '';
  let rulerFontFamily = '';
  let waveformCacheCanvas = null;
  let waveformCacheKey = '';
  let waveformCacheBufferRef = null;

  function tickAnimation() {
    if (!isPlaying || !currentBuffer) return;

    const rate = els.chkLiveFx.checked ? parseFloat(els.fxSpeed.value) : 1;
    let cur = playStartOffset + (audioCtx.currentTime - playStartTime) * rate;

    if (isLooping) {
      const [s, e] = hasSelection() ? getOrderedSelection() : [0, currentBuffer.duration];
      const span = Math.max(0.01, e - s);
      cur = s + ((cur - s) % span);
    }

    playheadSec = Math.min(cur, currentBuffer.duration);
    if (!document.hidden) {
      els.lcdTime.textContent = formatTime(playheadSec);
      drawAll();
      const now = performance.now();
      if (now - lastMeterDrawMs >= 33) {
        lastMeterDrawMs = now;
        drawMeters();
      }
    }
    animFrameId = requestAnimationFrame(tickAnimation);
  }

  // --- Meters & Spectrum ---
  function clearMeters() {
    els.vuLeft.style.width = '0%';
    els.vuRight.style.width = '0%';
    els.peakDbLabel.textContent = '-∞ dB';
    els.peakFreqLabel.textContent = '— Hz';
    const ctx = els.spectrumCanvas.getContext('2d');
    const w = els.spectrumCanvas.width;
    const h = els.spectrumCanvas.height;
    ctx.clearRect(0, 0, w, h);
  }

  function getPeakDb(analyser, which) {
    if (!analyser) return -Infinity;
    let buf = which === 'L' ? meterBufL : meterBufR;
    if (!buf || buf.length !== analyser.fftSize) {
      buf = new Float32Array(analyser.fftSize);
      if (which === 'L') meterBufL = buf;
      else meterBufR = buf;
    }
    analyser.getFloatTimeDomainData(buf);
    let peak = 0;
    for (let i = 0; i < buf.length; i++) {
      const a = Math.abs(buf[i]);
      if (a > peak) peak = a;
    }
    return peak > 1e-6 ? 20 * Math.log10(peak) : -Infinity;
  }

  function dbToPercent(db) {
    if (!isFinite(db)) return 0;
    return Math.max(0, Math.min(100, ((db + 60) / 60) * 100));
  }

  function drawMeters() {
    const dbL = getPeakDb(analyserL, 'L');
    const dbR = getPeakDb(analyserR, 'R');
    els.vuLeft.style.width = dbToPercent(dbL) + '%';
    els.vuRight.style.width = dbToPercent(dbR) + '%';

    const maxDb = Math.max(dbL, dbR);
    els.peakDbLabel.textContent = isFinite(maxDb) ? `${maxDb.toFixed(1)} dB` : '-∞ dB';

    // 5 Sound-Wave Visualizers shared with Player
    if (!analyserMain) return;
    let maxBin = -1;
    if (window.MusicPlayer && window.MusicPlayer.drawVisualizerFrame) {
      maxBin = window.MusicPlayer.drawVisualizerFrame(els.spectrumCanvas, analyserMain, els.edVisMode.value);
    }

    if (maxBin >= 0 && audioCtx) {
      const hz = Math.round((maxBin * audioCtx.sampleRate) / analyserMain.fftSize);
      els.peakFreqLabel.textContent = `${hz} Hz`;
    }
  }

  // --- Waveform & Ruler Drawing ---
  function resizeCanvasToDisplay(canvas) {
    const dpr = window.devicePixelRatio || 1;
    const rect = canvas.getBoundingClientRect();
    const tw = Math.max(1, Math.floor(rect.width * dpr));
    const th = Math.max(1, Math.floor(rect.height * dpr));
    if (canvas.width !== tw || canvas.height !== th) {
      canvas.width = tw;
      canvas.height = th;
    }
    return { w: tw, h: th, dpr };
  }

  function drawAll() {
    drawRuler();
    drawWaveform();
  }

  function drawRuler() {
    const { w, h, dpr } = resizeCanvasToDisplay(els.rulerCanvas);
    if (!currentBuffer) {
      rulerCacheKey = '';
      els.rulerCanvas.getContext('2d').clearRect(0, 0, w, h);
      return;
    }

    const { start, span } = getVisibleWindow();
    const nextKey = `${w}|${h}|${dpr}|${start.toFixed(4)}|${span.toFixed(4)}`;
    if (nextKey === rulerCacheKey) return;
    rulerCacheKey = nextKey;

    const ctx = els.rulerCanvas.getContext('2d');
    ctx.clearRect(0, 0, w, h);

    if (!rulerFontFamily) {
      rulerFontFamily = getComputedStyle(document.body).fontFamily || 'sans-serif';
    }

    const stepChoices = [0.05, 0.1, 0.25, 0.5, 1, 2, 5, 10, 15, 30, 60];
    const targetTicks = Math.max(4, Math.floor(w / (95 * dpr)));
    const rawStep = span / targetTicks;
    const step = stepChoices.find(s => s >= rawStep) || 60;

    ctx.strokeStyle = '#33415a';
    ctx.fillStyle = '#8a99b3';
    ctx.font = `${10 * dpr}px ${rulerFontFamily}`;
    ctx.lineWidth = dpr;

    const firstTick = Math.ceil(start / step) * step;
    for (let t = firstTick; t <= start + span; t += step) {
      const x = ((t - start) / span) * w;
      ctx.beginPath();
      ctx.moveTo(x, h * 0.45);
      ctx.lineTo(x, h);
      ctx.stroke();
      ctx.fillText(t.toFixed(step < 1 ? 2 : 1) + 's', x + 4 * dpr, h * 0.65);
    }
  }

  function renderWaveformCache(w, h, dpr, start, end) {
    if (!waveformCacheCanvas) {
      waveformCacheCanvas = document.createElement('canvas');
    }
    if (waveformCacheCanvas.width !== w || waveformCacheCanvas.height !== h) {
      waveformCacheCanvas.width = w;
      waveformCacheCanvas.height = h;
    }
    const ctx = waveformCacheCanvas.getContext('2d');
    ctx.clearRect(0, 0, w, h);

    const sr = currentBuffer.sampleRate;
    const startSample = Math.floor(start * sr);
    const endSample = Math.min(currentBuffer.length, Math.ceil(end * sr));
    const totalVisibleSamples = Math.max(1, endSample - startSample);
    const numCh = currentBuffer.numberOfChannels;
    const laneH = h / numCh;

    // Draw each channel once into offscreen cache (pure waveform, zero selection dependency)
    for (let c = 0; c < numCh; c++) {
      const data = currentBuffer.getChannelData(c);
      const midY = laneH * c + laneH / 2;
      const amp = laneH * 0.44;

      // Center zero line
      ctx.strokeStyle = '#1e2738';
      ctx.lineWidth = dpr;
      ctx.beginPath();
      ctx.moveTo(0, midY);
      ctx.lineTo(w, midY);
      ctx.stroke();

      // Peak bars per pixel column
      const samplesPerPx = totalVisibleSamples / w;
      ctx.fillStyle = '#0ea5e9';
      for (let px = 0; px < w; px++) {
        const s0 = startSample + Math.floor(px * samplesPerPx);
        const s1 = Math.min(currentBuffer.length, startSample + Math.ceil((px + 1) * samplesPerPx));
        let min = 1, max = -1;
        const stride = Math.max(1, Math.floor((s1 - s0) / 48));
        for (let i = s0; i < s1; i += stride) {
          const v = data[i];
          if (v < min) min = v;
          if (v > max) max = v;
        }
        if (min > max) { min = 0; max = 0; }
        const yTop = midY - max * amp;
        const yBot = midY - min * amp;
        ctx.fillRect(px, yTop, 1, Math.max(1, yBot - yTop));
      }
    }
  }

  function drawWaveform() {
    const rect = els.waveformCanvas.getBoundingClientRect();
    if (rect.width < 2 || rect.height < 2) return;
    const { w, h, dpr } = resizeCanvasToDisplay(els.waveformCanvas);
    const ctx = els.waveformCanvas.getContext('2d');
    ctx.clearRect(0, 0, w, h);

    if (!currentBuffer) {
      waveformCacheKey = '';
      waveformCacheBufferRef = null;
      return;
    }

    const { start, end, span } = getVisibleWindow();
    const nextKey = `${currentBuffer.length}|${currentBuffer.numberOfChannels}|${w}|${h}|${dpr}|${start.toFixed(4)}|${end.toFixed(4)}`;

    if (waveformCacheBufferRef !== currentBuffer || nextKey !== waveformCacheKey) {
      waveformCacheBufferRef = currentBuffer;
      waveformCacheKey = nextKey;
      renderWaveformCache(w, h, dpr, start, end);
    }

    // Single fast blit from cached offscreen canvas instead of rescanning millions of samples every frame
    ctx.drawImage(waveformCacheCanvas, 0, 0);

    // Draw selection overlay + touch-friendly grab handles over cached waveform
    if (hasSelection()) {
      const [s, e] = getOrderedSelection();
      const x1 = ((s - start) / span) * w;
      const x2 = ((e - start) / span) * w;
      ctx.fillStyle = 'rgba(56, 189, 248, 0.16)';
      ctx.fillRect(x1, 0, Math.max(1, x2 - x1), h);

      const drawHandle = (secPos, color) => {
        if (secPos < start || secPos > end) return;
        const hx = ((secPos - start) / span) * w;
        const hy = h * 0.5;
        const r = Math.max(8, 9 * dpr);
        ctx.save();
        ctx.strokeStyle = color;
        ctx.lineWidth = Math.max(2, 2 * dpr);
        ctx.beginPath();
        ctx.moveTo(hx, 0);
        ctx.lineTo(hx, h);
        ctx.stroke();

        ctx.fillStyle = color;
        ctx.beginPath();
        ctx.arc(hx, hy, r, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = '#0d1017';
        ctx.lineWidth = Math.max(1.5, 1.5 * dpr);
        ctx.stroke();

        // Subtle grip bars inside handle
        ctx.strokeStyle = '#0d1017';
        ctx.lineWidth = Math.max(1, 1.2 * dpr);
        ctx.beginPath();
        ctx.moveTo(hx - 2.2 * dpr, hy - 3.5 * dpr);
        ctx.lineTo(hx - 2.2 * dpr, hy + 3.5 * dpr);
        ctx.moveTo(hx + 2.2 * dpr, hy - 3.5 * dpr);
        ctx.lineTo(hx + 2.2 * dpr, hy + 3.5 * dpr);
        ctx.stroke();
        ctx.restore();
      };
      drawHandle(s, '#38bdf8');
      drawHandle(e, '#38bdf8');
    }

    // Draw live playhead over cached waveform
    if (playheadSec >= start && playheadSec <= end) {
      const px = ((playheadSec - start) / span) * w;
      ctx.strokeStyle = '#f59e0b';
      ctx.lineWidth = 2 * dpr;
      ctx.beginPath();
      ctx.moveTo(px, 0);
      ctx.lineTo(px, h);
      ctx.stroke();

      ctx.fillStyle = '#f59e0b';
      ctx.beginPath();
      ctx.moveTo(px - 6 * dpr, 0);
      ctx.lineTo(px + 6 * dpr, 0);
      ctx.lineTo(px, 8 * dpr);
      ctx.closePath();
      ctx.fill();
    }
  }

  // --- Unified Pointer (Mouse + Touch + Stylus) Interaction on Waveform ---
  let dragMode = 'new'; // 'new' | 'start' | 'end'
  let dragStartClientX = 0;
  let activePointerId = null;

  function xToSec(clientX) {
    const rect = els.waveformCanvas.getBoundingClientRect();
    const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / Math.max(1, rect.width)));
    const { start, span } = getVisibleWindow();
    return Math.max(0, Math.min(currentBuffer.duration, start + ratio * span));
  }

  function secToClientX(sec) {
    const rect = els.waveformCanvas.getBoundingClientRect();
    const { start, span } = getVisibleWindow();
    return rect.left + ((sec - start) / span) * rect.width;
  }

  els.waveformCanvas.addEventListener('pointerdown', (e) => {
    if (!currentBuffer) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    if (activePointerId !== null) return;
    if (e.pointerType !== 'mouse' && e.cancelable) e.preventDefault();
    activePointerId = e.pointerId;
    try { els.waveformCanvas.setPointerCapture(e.pointerId); } catch (_) {}

    isDragging = true;
    dragStartClientX = e.clientX;
    const hitTol = e.pointerType === 'touch' ? 28 : 14;

    if (hasSelection()) {
      const [s, en] = getOrderedSelection();
      const xStart = secToClientX(s);
      const xEnd = secToClientX(en);
      if (Math.abs(e.clientX - xStart) <= hitTol) {
        dragMode = 'start';
        selStartSec = s;
        selEndSec = en;
        drawAll();
        return;
      }
      if (Math.abs(e.clientX - xEnd) <= hitTol) {
        dragMode = 'end';
        selStartSec = s;
        selEndSec = en;
        drawAll();
        return;
      }
    }

    dragMode = 'new';
    dragAnchorSec = xToSec(e.clientX);
    playheadSec = dragAnchorSec;
    updateUIState();
    drawAll();
  });

  els.waveformCanvas.addEventListener('pointermove', (e) => {
    if (!isDragging || !currentBuffer || e.pointerId !== activePointerId) return;
    if (e.pointerType !== 'mouse' && e.cancelable) e.preventDefault();
    const curSec = xToSec(e.clientX);
    if (dragMode === 'start') {
      selStartSec = curSec;
    } else if (dragMode === 'end') {
      selEndSec = curSec;
    } else {
      if (Math.abs(e.clientX - dragStartClientX) < 6) {
        playheadSec = curSec;
        drawAll();
        return;
      }
      selStartSec = dragAnchorSec;
      selEndSec = curSec;
    }
    updateSelectionInfo();
    drawAll();
  });

  const finishPointerDrag = (e) => {
    if (!isDragging || (e && activePointerId !== null && e.pointerId !== activePointerId)) return;
    if (e && activePointerId !== null) {
      try { els.waveformCanvas.releasePointerCapture(activePointerId); } catch (_) {}
    }
    isDragging = false;
    activePointerId = null;
    if (dragMode === 'new' && Math.abs((e ? e.clientX : dragStartClientX) - dragStartClientX) < 6) {
      // Single tap moves playhead cleanly without leaving a tiny accidental selection
      clearSelection();
    } else if (!hasSelection()) {
      clearSelection();
    } else {
      const [s, en] = getOrderedSelection();
      selStartSec = s;
      selEndSec = en;
      if (dragMode === 'new') playheadSec = s;
    }
    dragMode = 'new';
    if (isPlaying) {
      stopSourceOnly();
      startPlayback();
    }
    updateSelectionInfo();
    drawAll();
  };

  els.waveformCanvas.addEventListener('pointerup', finishPointerDrag);
  els.waveformCanvas.addEventListener('pointercancel', finishPointerDrag);

  // Touch-friendly Selection Buttons & Numeric Inputs
  els.btnMarkIn?.addEventListener('click', () => {
    if (!currentBuffer) return;
    const t = Math.max(0, Math.min(currentBuffer.duration, playheadSec));
    selStartSec = t;
    if (selEndSec === null || selEndSec <= t) selEndSec = currentBuffer.duration;
    updateSelectionInfo();
    drawAll();
    showToast(`Início marcado em ${formatTime(t)}`);
  });

  els.btnMarkOut?.addEventListener('click', () => {
    if (!currentBuffer) return;
    const t = Math.max(0, Math.min(currentBuffer.duration, playheadSec));
    selEndSec = t;
    if (selStartSec === null || selStartSec >= t) selStartSec = 0;
    updateSelectionInfo();
    drawAll();
    showToast(`Fim marcado em ${formatTime(t)}`);
  });

  els.btnSelAll?.addEventListener('click', () => {
    if (!currentBuffer) return;
    selStartSec = 0;
    selEndSec = currentBuffer.duration;
    updateSelectionInfo();
    drawAll();
  });

  els.btnClearSel?.addEventListener('click', () => {
    clearSelection();
    drawAll();
  });

  const applyManualSelInputs = () => {
    if (!currentBuffer) return;
    const sRaw = parseFloat(els.selStartInput?.value);
    const eRaw = parseFloat(els.selEndInput?.value);
    if (!Number.isFinite(sRaw) && !Number.isFinite(eRaw)) return;
    const s = Number.isFinite(sRaw) ? Math.max(0, Math.min(currentBuffer.duration, sRaw)) : 0;
    const en = Number.isFinite(eRaw) ? Math.max(0, Math.min(currentBuffer.duration, eRaw)) : currentBuffer.duration;
    selStartSec = Math.min(s, en);
    selEndSec = Math.max(s, en);
    updateSelectionInfo();
    drawAll();
  };
  els.selStartInput?.addEventListener('change', applyManualSelInputs);
  els.selEndInput?.addEventListener('change', applyManualSelInputs);

  els.waveformCanvas.addEventListener('dblclick', () => {
    if (!currentBuffer) return;
    selStartSec = 0;
    selEndSec = currentBuffer.duration;
    updateSelectionInfo();
    drawAll();
  });

  els.waveformCanvas.addEventListener('wheel', (e) => {
    if (!currentBuffer) return;
    e.preventDefault();
    const factor = e.deltaY < 0 ? 1.25 : 0.8;
    setZoom(zoom * factor);
  }, { passive: false });

  function setZoom(newZoom) {
    zoom = Math.max(1, Math.min(40, newZoom));
    els.zoomSlider.value = zoom;
    els.scrollSlider.disabled = zoom <= 1.01;
    if (zoom <= 1.01) {
      scrollRatio = 0;
      els.scrollSlider.value = 0;
    }
    drawAll();
  }

  // --- Editing Actions ---
  function applyEdit(fn, label) {
    if (!currentBuffer) return;
    stopPlayback();
    pushUndo();
    currentBuffer = fn(getAudioContext(), currentBuffer);
    playheadSec = Math.min(playheadSec, currentBuffer.duration);
    clearSelection();
    markEditorDirty();
    updateUIState();
    drawAll();
    if (label) showToast(label);
  }

  els.btnCut.addEventListener('click', () => {
    if (!hasSelection()) return;
    const [s, e] = getOrderedSelection();
    const sr = currentBuffer.sampleRate;
    clipboardBuffer = DSP.sliceBuffer(getAudioContext(), currentBuffer, Math.floor(s * sr), Math.floor(e * sr));
    applyEdit((ctx, buf) => DSP.deleteSelection(ctx, buf, Math.floor(s * sr), Math.floor(e * sr)), 'Seleção recortada');
    playheadSec = s;
    updateUIState();
    drawAll();
  });

  els.btnCopy.addEventListener('click', () => {
    if (!hasSelection()) return;
    const [s, e] = getOrderedSelection();
    const sr = currentBuffer.sampleRate;
    clipboardBuffer = DSP.sliceBuffer(getAudioContext(), currentBuffer, Math.floor(s * sr), Math.floor(e * sr));
    updateUIState();
    showToast('Seleção copiada');
  });

  els.btnPaste.addEventListener('click', () => {
    if (!currentBuffer || !clipboardBuffer) return;
    const atSample = Math.floor(playheadSec * currentBuffer.sampleRate);
    applyEdit((ctx, buf) => DSP.insertBuffer(ctx, buf, clipboardBuffer, atSample), 'Áudio colado');
  });

  els.btnDeleteSel.addEventListener('click', () => {
    if (!hasSelection()) return;
    const [s, e] = getOrderedSelection();
    const sr = currentBuffer.sampleRate;
    applyEdit((ctx, buf) => DSP.deleteSelection(ctx, buf, Math.floor(s * sr), Math.floor(e * sr)), 'Seleção removida');
    playheadSec = s;
    updateUIState();
    drawAll();
  });

  els.btnTrim.addEventListener('click', () => {
    if (!hasSelection()) return;
    const [s, e] = getOrderedSelection();
    const sr = currentBuffer.sampleRate;
    applyEdit((ctx, buf) => DSP.sliceBuffer(ctx, buf, Math.floor(s * sr), Math.floor(e * sr)), 'Áudio aparado (Trim)');
    playheadSec = 0;
    updateUIState();
    drawAll();
  });

  els.btnSilence.addEventListener('click', () => {
    if (!hasSelection()) return;
    const [s, e] = getOrderedSelection();
    const sr = currentBuffer.sampleRate;
    applyEdit((ctx, buf) => DSP.silenceSelection(ctx, buf, Math.floor(s * sr), Math.floor(e * sr)), 'Seleção silenciada');
  });

  els.btnFadeIn.addEventListener('click', () => {
    const sr = currentBuffer.sampleRate;
    const [s, e] = hasSelection() ? getOrderedSelection() : [0, Math.min(2.0, currentBuffer.duration * 0.25)];
    applyEdit((ctx, buf) => DSP.fadeSelection(ctx, buf, Math.floor(s * sr), Math.floor(e * sr), 'in'), 'Fade In aplicado');
  });

  els.btnFadeOut.addEventListener('click', () => {
    const sr = currentBuffer.sampleRate;
    const [s, e] = hasSelection() ? getOrderedSelection() : [Math.max(0, currentBuffer.duration - Math.min(2.0, currentBuffer.duration * 0.25)), currentBuffer.duration];
    applyEdit((ctx, buf) => DSP.fadeSelection(ctx, buf, Math.floor(s * sr), Math.floor(e * sr), 'out'), 'Fade Out aplicado');
  });

  els.btnNormalize.addEventListener('click', () => {
    applyEdit((ctx, buf) => DSP.normalizeBuffer(ctx, buf, -0.5), 'Normalizado para -0.5 dB');
  });

  els.btnReverse.addEventListener('click', () => {
    const sr = currentBuffer.sampleRate;
    const [s, e] = hasSelection() ? getOrderedSelection() : [0, currentBuffer.duration];
    applyEdit((ctx, buf) => DSP.reverseBuffer(ctx, buf, Math.floor(s * sr), Math.floor(e * sr)), 'Áudio invertido');
  });

  els.btnTrimSilence.addEventListener('click', () => {
    applyEdit((ctx, buf) => DSP.trimSilenceEdges(ctx, buf, -48), 'Silêncio das bordas removido');
  });

  els.btnApplyFx.addEventListener('click', async () => {
    if (!currentBuffer) return;
    stopPlayback();
    els.btnApplyFx.disabled = true;
    els.btnApplyFx.textContent = 'Renderizando...';
    try {
      pushUndo();
      currentBuffer = await DSP.renderEffectsOffline(currentBuffer, getFxParams());
      resetFxControls();
      playheadSec = 0;
      clearSelection();
      markEditorDirty();
      updateUIState();
      drawAll();
      showToast('Efeitos aplicados ao áudio!');
    } catch (err) {
      console.error(err);
      showToast('Erro ao aplicar efeitos.');
    } finally {
      els.btnApplyFx.disabled = !currentBuffer;
      els.btnApplyFx.textContent = 'Aplicar ao Áudio';
    }
  });

  // --- Microphone Recording ---
  async function toggleRecording() {
    if (isRecording) {
      mediaRecorder.stop();
      isRecording = false;
      els.btnRecord.classList.remove('recording');
      showToast('Processando gravação...');
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      recChunks = [];
      mediaRecorder = new MediaRecorder(stream);
      mediaRecorder.ondataavailable = (e) => {
        if (e.data.size > 0) recChunks.push(e.data);
      };
      mediaRecorder.onstop = async () => {
        stream.getTracks().forEach(t => t.stop());
        const blob = new Blob(recChunks, { type: mediaRecorder.mimeType || 'audio/webm' });
        const arr = await blob.arrayBuffer();
        const ctx = getAudioContext();
        currentBuffer = await ctx.decodeAudioData(arr);
        fileName = 'gravacao_' + new Date().toISOString().slice(11, 19).replace(/:/g, '-');
        undoStack = [];
        redoStack = [];
        playheadSec = 0;
        clearSelection();
        markEditorDirty();
        updateUIState();
        drawAll();
        showToast('Gravação concluída!');
      };
      mediaRecorder.start();
      isRecording = true;
      els.btnRecord.classList.add('recording');
      showToast('Gravando microfone... Clique no botão vermelho para parar.');
    } catch (err) {
      console.error(err);
      showToast('Permissão de microfone negada ou dispositivo não encontrado.');
    }
  }

  // --- Export Modal ---
  function updateExportSummary() {
    if (!currentBuffer) return;
    const fmt = els.exportFormat.value;
    const sr = parseInt(els.exportSampleRate.value, 10);
    const ch = parseInt(els.exportChannels.value, 10);
    const bps = parseInt(els.exportBitDepth.value, 10);
    const kbps = parseInt(els.exportBitrate.value, 10);
    const [s, e] = getOrderedSelection();
    const dur = (els.exportSelectionOnly.checked && hasSelection()) ? (e - s) : currentBuffer.duration;

    const isMp3 = fmt === 'mp3';
    const isOpus = fmt === 'webm' || fmt === 'ogg';
    const isUlaw = fmt === 'ulaw';
    els.groupBitrate.classList.toggle('hidden', !isMp3);
    els.groupBitDepth.classList.toggle('hidden', isMp3 || isOpus || isUlaw);

    if (isMp3) {
      els.exportSummary.textContent = `Estimativa: ~${formatBytes((kbps * 1000 / 8) * dur)} (MP3 ${kbps} kbps • ${dur.toFixed(1)}s)`;
    } else if (isOpus) {
      els.exportSummary.textContent = `Estimativa: ~${formatBytes((192000 / 8) * dur)} (Opus 192 kbps • ${dur.toFixed(1)}s)`;
    } else if (isUlaw) {
      els.exportSummary.textContent = `Estimativa: ~${formatBytes(Math.ceil(dur * sr * ch))} (${sr} Hz, 8-bit μ-Law, ${ch} ch)`;
    } else {
      const bytes = Math.ceil(dur * sr * ch * (bps / 8));
      els.exportSummary.textContent = `Estimativa: ~${formatBytes(bytes)} (${sr} Hz, ${bps}-bit, ${ch} ch)`;
    }
  }

  function openExportModal() {
    if (!currentBuffer) return;
    els.exportFilename.value = fileName;
    els.exportSampleRate.value = String(currentBuffer.sampleRate);
    els.exportChannels.value = String(Math.min(2, currentBuffer.numberOfChannels));
    els.exportSelectionOnly.disabled = !hasSelection();
    if (!hasSelection()) els.exportSelectionOnly.checked = false;
    updateExportSummary();
    els.exportModal.classList.remove('hidden');
  }

  async function confirmExport() {
    if (!currentBuffer) return;
    els.btnConfirmExport.disabled = true;
    els.btnConfirmExport.textContent = 'Convertendo...';
    try {
      let buf = currentBuffer;
      if (els.exportSelectionOnly.checked && hasSelection()) {
        const [s, e] = getOrderedSelection();
        buf = DSP.sliceBuffer(getAudioContext(), buf, Math.floor(s * buf.sampleRate), Math.floor(e * buf.sampleRate));
      }
      if (els.exportBakeFx.checked) {
        buf = await DSP.renderEffectsOffline(buf, getFxParams());
      }

      const opts = {
        format: els.exportFormat.value,
        bitDepth: parseInt(els.exportBitDepth.value, 10),
        bitrate: parseInt(els.exportBitrate.value, 10),
        sampleRate: parseInt(els.exportSampleRate.value, 10),
        channels: parseInt(els.exportChannels.value, 10)
      };

      const { blob, ext } = await Encoders.exportAudio(buf, opts);
      const outName = (els.exportFilename.value.trim() || 'audio_exportado') + '.' + ext;
      triggerDownload(blob, outName);
      els.exportModal.classList.add('hidden');
      showToast(`Exportado: ${outName}`);
    } catch (err) {
      console.error(err);
      showToast(err.message || 'Erro ao exportar áudio.');
    } finally {
      els.btnConfirmExport.disabled = false;
      els.btnConfirmExport.textContent = 'Renderizar e Baixar';
    }
  }

  function triggerDownload(blob, filename) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
  }

  function sortAlpha(arr, key) {
    arr.sort((a, b) => a[key].localeCompare(b[key], undefined, { numeric: true, sensitivity: 'base' }));
  }

  function addEditorFiles(fileList) {
    let firstNew = null;
    for (const file of fileList) {
      const existing = editorFiles.find(x => x.name === file.name && x.file.size === file.size);
      if (!existing) {
        const entry = { id: 'ed_' + Math.random().toString(36).slice(2, 9), name: file.name, file };
        editorFiles.push(entry);
        if (!firstNew) firstNew = entry;
      } else if (!firstNew) {
        firstNew = existing;
      }
    }
    sortAlpha(editorFiles, 'name');
    renderEditorFileSelect();
    if (firstNew) {
      activeEditorFileId = firstNew.id;
      els.edFileSelect.value = firstNew.id;
      loadAudioFile(firstNew.file);
    }
  }

  function renderEditorFileSelect() {
    els.edFileSelect.classList.toggle('hidden', editorFiles.length === 0);
    els.edFileSelect.innerHTML = editorFiles.map(f =>
      `<option value="${f.id}" ${f.id === activeEditorFileId ? 'selected' : ''}>${escapeHtml(f.name)}</option>`
    ).join('');
  }

  // --- Batch Converter ---
  async function addBatchFiles(fileList, opts = {}) {
    const ctx = getAudioContext();
    const preConverted = !!opts.preConverted;
    for (const file of fileList) {
      const id = Math.random().toString(36).slice(2, 9);
      const item = {
        id,
        file,
        name: file.name,
        baseName: file.name.replace(/\.[^/.]+$/, ''),
        buffer: null,
        status: preConverted ? 'done' : 'pending',
        blob: null,
        outName: preConverted ? file.name : '',
        selected: false
      };
      batchItems.push(item);
      sortAlpha(batchItems, 'name');
      renderBatchTable();

      try {
        // Avoid loading/decoding huge files (>40 MB, e.g. >60 min) into renderer RAM eagerly
        const isLargeFile = typeof file.size === 'number' && file.size > 40 * 1024 * 1024;
        if (!isLargeFile) {
          const arr = await file.arrayBuffer();
          if (preConverted) {
            item.blob = new Blob([arr]);
          }
          item.buffer = await ctx.decodeAudioData(arr);
        }
      } catch (_) {
        if (!preConverted) item.status = 'error';
      }
      renderBatchTable();
    }
  }

  function batchItemToPlayerFile(item) {
    if (item.blob) {
      return new File([item.blob], item.outName || item.name, { type: item.blob.type || 'audio/mpeg' });
    }
    return item.file;
  }

  function getTargetBatchItems() {
    const selected = batchItems.filter(i => i.selected && i.status !== 'error');
    if (selected.length > 0) return selected;
    return batchItems.filter(i => i.status === 'done');
  }

  function renderBatchTable() {
    const hasItems = batchItems.length > 0;
    const selectedCount = batchItems.filter(i => i.selected).length;
    const doneCount = batchItems.filter(i => i.status === 'done').length;

    els.btnClearBatch.disabled = !hasItems;
    els.btnBatchSortAZ.disabled = batchItems.length < 2;
    els.btnRunBatch.disabled = batchItems.filter(i => i.buffer && i.status !== 'done').length === 0;
    if (els.btnBatchSendPlayer) els.btnBatchSendPlayer.disabled = (selectedCount === 0 && doneCount === 0);
    if (els.btnBatchCreatePlaylist) els.btnBatchCreatePlaylist.disabled = (selectedCount === 0 && doneCount === 0);
    if (els.batchSelectAll) {
      els.batchSelectAll.disabled = !hasItems;
      els.batchSelectAll.checked = hasItems && selectedCount === batchItems.length;
    }

    if (batchItems.length === 0) {
      els.batchTableBody.innerHTML = `<tr class="batch-empty-row"><td colspan="6">Arraste vários arquivos de áudio para cá ou clique em "+ Adicionar Arquivos".</td></tr>`;
      return;
    }

    els.batchTableBody.innerHTML = batchItems.map(item => {
      const dur = item.buffer ? `${item.buffer.duration.toFixed(2)}s` : '—';
      const orig = item.buffer ? `${item.buffer.sampleRate} Hz / ${item.buffer.numberOfChannels}ch` : 'Não decodificado';
      const statusMap = {
        pending: ['Pendente', 'status-pending'],
        working: ['Convertendo...', 'status-working'],
        done: ['Concluído', 'status-done'],
        error: ['Erro', 'status-error']
      };
      const [label, cls] = statusMap[item.status] || statusMap.pending;
      const primaryAct = item.blob
        ? `<button class="tool-btn" data-dl="${item.id}">Baixar</button>`
        : `<button class="tool-btn" data-rm="${item.id}">Remover</button>`;
      const sendBtn = item.status !== 'error'
        ? `<button class="tool-btn" data-to-player="${item.id}" title="Enviar somente este arquivo para o Player (sem tocar)">P/ Player</button>`
        : '';

      return `<tr>
        <td><input type="checkbox" class="batch-row-chk" data-chk="${item.id}" ${item.selected ? 'checked' : ''}></td>
        <td>${escapeHtml(item.name)}</td>
        <td>${dur}</td>
        <td>${orig}</td>
        <td><span class="status-pill ${cls}">${label}</span></td>
        <td><div class="pl-row-actions">${primaryAct}${sendBtn}</div></td>
      </tr>`;
    }).join('');
  }

  function escapeHtml(str) {
    return str.replace(/[&<>"']/g, m => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m]));
  }

  function getBatchFxParams(mode) {
    const base = {
      gainDb: 0, pan: 0, speed: 1,
      eqLow: 0, eqMid: 0, eqHigh: 0,
      hpf: 20, lpf: 20000,
      compThresh: 0, compRatio: 1,
      delayMix: 0, delayTimeMs: 250, reverbMix: 0
    };
    switch (mode) {
      case 'rack': return getFxParams();
      case 'master': return { ...base, eqLow: 2.5, eqHigh: 2.5, hpf: 35, compThresh: -16, compRatio: 3.5 };
      case 'bass': return { ...base, eqLow: 8, eqMid: -1, eqHigh: 1 };
      case 'vocal': return { ...base, hpf: 90, eqLow: -3, eqMid: 4.5, eqHigh: 3, compThresh: -18, compRatio: 4 };
      case 'reverb': return { ...base, reverbMix: 0.45 };
      case 'lofi': return { ...base, hpf: 380, lpf: 3400, compThresh: -14, compRatio: 3 };
      default: return null;
    }
  }

  async function runBatchConversion() {
    els.btnRunBatch.disabled = true;
    const fmt = els.batchFormat.value;
    const bps = parseInt(els.batchBitDepth.value, 10);
    const kbps = parseInt(els.batchBitrate.value, 10);
    const srVal = els.batchSampleRate.value;
    const chVal = els.batchChannels.value;
    const fxMode = els.batchEffectMode.value;
    const fxParams = getBatchFxParams(fxMode);
    const norm = els.batchNormalize.checked;

    for (const item of batchItems) {
      if (!item.buffer || item.status === 'error') continue;
      item.status = 'working';
      renderBatchTable();

      try {
        let buf = item.buffer;
        if (fxParams) {
          buf = await DSP.renderEffectsOffline(buf, fxParams);
        }
        if (norm) {
          buf = DSP.normalizeBuffer(getAudioContext(), buf, -0.5);
        }
        const targetSr = srVal === 'original' ? buf.sampleRate : parseInt(srVal, 10);
        const targetCh = chVal === 'original' ? buf.numberOfChannels : parseInt(chVal, 10);
        const { blob, ext } = await Encoders.exportAudio(buf, {
          format: fmt,
          bitDepth: bps,
          bitrate: kbps,
          sampleRate: targetSr,
          channels: targetCh
        });
        item.blob = blob;
        item.outName = `${item.baseName}.${ext}`;
        item.status = 'done';
        triggerDownload(blob, item.outName);
      } catch (err) {
        console.error(err);
        item.status = 'error';
      }
      renderBatchTable();
    }
    showToast('Conversão em lote finalizada!');
  }

  // --- Editor Auto-Save & Session Restore (IndexedDB: Web, Windows, Android) ---
  const ED_DB_NAME = 'sonicforge_editor_autosave_v1';
  const ED_DB_VER = 1;
  const ED_PREFS_KEY = 'sonicforge_editor_autosave_prefs_v1';
  const ACTIVE_MODE_KEY = 'sonicforge_active_mode_v1';
  let edDbInstance = null;
  let editorDirty = false;
  let isAutoSaving = false;
  let editorAutoSaveEnabled = true;
  let editorAutoSaveIntervalSec = 60;
  let editorAutoSaveTimer = null;

  function loadAutoSavePrefs() {
    try {
      const raw = localStorage.getItem(ED_PREFS_KEY);
      if (raw) {
        const p = JSON.parse(raw);
        if (typeof p.enabled === 'boolean') editorAutoSaveEnabled = p.enabled;
        if ([15, 30, 60, 120, 300].includes(Number(p.intervalSec))) {
          editorAutoSaveIntervalSec = Number(p.intervalSec);
        }
      }
    } catch (_) {}
    if (els.chkEdAutoSave) els.chkEdAutoSave.checked = editorAutoSaveEnabled;
    if (els.selEdAutoSaveInterval) els.selEdAutoSaveInterval.value = String(editorAutoSaveIntervalSec);
  }

  function saveAutoSavePrefs() {
    try {
      localStorage.setItem(ED_PREFS_KEY, JSON.stringify({
        enabled: editorAutoSaveEnabled,
        intervalSec: editorAutoSaveIntervalSec
      }));
    } catch (_) {}
  }

  function openEditorDraftDB() {
    if (edDbInstance) return Promise.resolve(edDbInstance);
    if (typeof indexedDB === 'undefined') return Promise.resolve(null);
    return new Promise((resolve) => {
      try {
        const req = indexedDB.open(ED_DB_NAME, ED_DB_VER);
        req.onupgradeneeded = (e) => {
          const db = e.target.result;
          if (!db.objectStoreNames.contains('draft')) {
            db.createObjectStore('draft');
          }
        };
        req.onsuccess = (e) => {
          edDbInstance = e.target.result;
          resolve(edDbInstance);
        };
        req.onerror = () => resolve(null);
      } catch (_) {
        resolve(null);
      }
    });
  }

  function setAutoSaveStatus(text, hasDraft) {
    if (els.edAutoSaveStatus) els.edAutoSaveStatus.textContent = text;
    if (els.btnEdDiscardDraft && typeof hasDraft === 'boolean') {
      els.btnEdDiscardDraft.classList.toggle('hidden', !hasDraft);
    }
  }

  function markEditorDirty() {
    editorDirty = true;
    if (currentBuffer) {
      setAutoSaveStatus('Alterações pendentes...', undefined);
    }
  }

  async function saveEditorDraft(silent = false) {
    if (!currentBuffer || isAutoSaving) return false;
    isAutoSaving = true;
    try {
      const db = await openEditorDraftDB();
      if (!db) {
        if (!silent) showToast('Armazenamento local indisponível.');
        return false;
      }
      if (!window.AudioEncoders || typeof window.AudioEncoders.encodeWAV !== 'function') {
        return false;
      }
      setAutoSaveStatus('Salvando backup...', undefined);
      const wavBlob = window.AudioEncoders.encodeWAV(currentBuffer, 16);
      const savedAt = Date.now();
      const record = {
        fileName: fileName || 'sem_titulo',
        wavBlob,
        sampleRate: currentBuffer.sampleRate,
        numberOfChannels: currentBuffer.numberOfChannels,
        duration: currentBuffer.duration,
        selStartSec,
        selEndSec,
        playheadSec,
        zoom,
        scrollRatio,
        savedAt
      };
      await new Promise((resolve, reject) => {
        const tx = db.transaction('draft', 'readwrite');
        tx.objectStore('draft').put(record, 'current');
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
      editorDirty = false;
      const hm = new Date(savedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
      setAutoSaveStatus(`Backup salvo • ${hm}`, true);
      if (!silent) showToast(`Cópia de segurança salva (${hm})`);
      return true;
    } catch (err) {
      console.error('Erro no auto-save do editor:', err);
      setAutoSaveStatus('Falha ao salvar backup', undefined);
      if (!silent) showToast('Não foi possível salvar o backup (memória/armazenamento insuficiente).');
      return false;
    } finally {
      isAutoSaving = false;
    }
  }

  async function discardEditorDraft() {
    try {
      const db = await openEditorDraftDB();
      if (!db) return;
      await new Promise((resolve) => {
        const tx = db.transaction('draft', 'readwrite');
        tx.objectStore('draft').delete('current');
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
      });
      editorDirty = false;
      setAutoSaveStatus('Sem backup', false);
      showToast('Backup de restauração descartado.');
    } catch (_) {}
  }

  async function restoreEditorSession() {
    let savedMode = '';
    try { savedMode = localStorage.getItem(ACTIVE_MODE_KEY) || ''; } catch (_) {}

    const db = await openEditorDraftDB();
    let draft = null;
    if (db) {
      draft = await new Promise((resolve) => {
        try {
          const tx = db.transaction('draft', 'readonly');
          const req = tx.objectStore('draft').get('current');
          req.onsuccess = () => resolve(req.result || null);
          req.onerror = () => resolve(null);
        } catch (_) {
          resolve(null);
        }
      });
    }

    if (draft && draft.wavBlob) {
      try {
        const ctx = getAudioContext();
        const arr = await draft.wavBlob.arrayBuffer();
        currentBuffer = await ctx.decodeAudioData(arr);
        fileName = draft.fileName || 'edicao_restaurada';
        undoStack = [];
        redoStack = [];
        playheadSec = Math.min(Number(draft.playheadSec) || 0, currentBuffer.duration);
        selStartSec = (typeof draft.selStartSec === 'number') ? Math.max(0, Math.min(currentBuffer.duration, draft.selStartSec)) : null;
        selEndSec = (typeof draft.selEndSec === 'number') ? Math.max(0, Math.min(currentBuffer.duration, draft.selEndSec)) : null;
        zoom = Math.max(1, Math.min(40, Number(draft.zoom) || 1));
        scrollRatio = Math.max(0, Math.min(1, Number(draft.scrollRatio) || 0));
        els.zoomSlider.value = zoom;
        els.scrollSlider.value = scrollRatio;
        editorDirty = false;
        const hm = draft.savedAt ? new Date(draft.savedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : '';
        setAutoSaveStatus(hm ? `Restaurado • ${hm}` : 'Backup restaurado', true);
        updateUIState();
        if (savedMode === 'editor' || savedMode === '') {
          switchMode('editor');
        }
        drawAll();
        showToast(`Edição restaurada: ${fileName}`);
        return;
      } catch (err) {
        console.error('Erro ao restaurar backup do editor:', err);
      }
    }

    setAutoSaveStatus('Sem backup', false);
    if (savedMode === 'editor' || savedMode === 'converter' || savedMode === 'player') {
      switchMode(savedMode);
    }
  }

  function restartAutoSaveTimer() {
    if (editorAutoSaveTimer) {
      clearInterval(editorAutoSaveTimer);
      editorAutoSaveTimer = null;
    }
    if (!editorAutoSaveEnabled) return;
    editorAutoSaveTimer = setInterval(() => {
      if (currentBuffer && editorDirty && currentBuffer.duration <= 900) {
        saveEditorDraft(true);
      }
    }, editorAutoSaveIntervalSec * 1000);
  }

  els.chkEdAutoSave?.addEventListener('change', () => {
    editorAutoSaveEnabled = !!els.chkEdAutoSave.checked;
    saveAutoSavePrefs();
    restartAutoSaveTimer();
    showToast(editorAutoSaveEnabled ? `Auto-save ativado (${editorAutoSaveIntervalSec}s)` : 'Auto-save desativado');
  });

  els.selEdAutoSaveInterval?.addEventListener('change', () => {
    const val = Number(els.selEdAutoSaveInterval.value);
    if ([15, 30, 60, 120, 300].includes(val)) {
      editorAutoSaveIntervalSec = val;
      saveAutoSavePrefs();
      restartAutoSaveTimer();
      showToast(`Auto-save definido para a cada ${val >= 60 ? (val / 60) + ' min' : val + 's'}`);
    }
  });

  els.btnEdSaveNow?.addEventListener('click', () => saveEditorDraft(false));
  els.btnEdDiscardDraft?.addEventListener('click', discardEditorDraft);

  document.addEventListener('visibilitychange', () => {
    if (document.hidden && editorAutoSaveEnabled && currentBuffer && editorDirty) {
      saveEditorDraft(true);
    }
  });
  window.addEventListener('pagehide', () => {
    if (editorAutoSaveEnabled && currentBuffer && editorDirty) {
      saveEditorDraft(true);
    }
  });

  // --- Event Bindings ---
  function switchMode(mode) {
    try { localStorage.setItem(ACTIVE_MODE_KEY, mode); } catch (_) {}
    els.tabEditor.classList.toggle('active', mode === 'editor');
    els.tabPlayer.classList.toggle('active', mode === 'player');
    els.tabConverter.classList.toggle('active', mode === 'converter');

    els.editorView.classList.toggle('hidden', mode !== 'editor');
    els.playerView.classList.toggle('hidden', mode !== 'player');
    els.converterView.classList.toggle('hidden', mode !== 'converter');

    if (mode === 'editor') {
      drawAll();
    } else {
      stopPlayback();
    }
  }

  els.tabEditor.addEventListener('click', () => switchMode('editor'));
  els.tabPlayer.addEventListener('click', () => switchMode('player'));
  els.tabConverter.addEventListener('click', () => switchMode('converter'));

  els.fileInputMain.addEventListener('change', (e) => {
    if (e.target.files.length) {
      switchMode('editor');
      addEditorFiles(e.target.files);
    }
    e.target.value = '';
  });

  els.edFileSelect.addEventListener('change', (e) => {
    const entry = editorFiles.find(x => x.id === e.target.value);
    if (entry) {
      activeEditorFileId = entry.id;
      loadAudioFile(entry.file);
    }
  });

  els.btnGenerateDemo.addEventListener('click', generateDemoAudio);
  els.btnRecord.addEventListener('click', toggleRecording);
  els.btnStartRecordEmpty.addEventListener('click', toggleRecording);

  els.btnPlayPause.addEventListener('click', () => {
    if (isPlaying) pausePlayback();
    else startPlayback();
  });
  els.btnStop.addEventListener('click', stopPlayback);
  els.btnSkipStart.addEventListener('click', () => {
    playheadSec = 0;
    if (isPlaying) { stopSourceOnly(); startPlayback(); }
    else { updateUIState(); drawAll(); }
  });

  els.btnLoop.addEventListener('click', () => {
    isLooping = !isLooping;
    els.btnLoop.setAttribute('aria-pressed', String(isLooping));
    if (sourceNode) sourceNode.loop = isLooping;
  });

  els.btnUndo.addEventListener('click', undo);
  els.btnRedo.addEventListener('click', redo);

  els.btnZoomIn.addEventListener('click', () => setZoom(zoom * 1.5));
  els.btnZoomOut.addEventListener('click', () => setZoom(zoom / 1.5));
  els.btnZoomFit.addEventListener('click', () => setZoom(1));
  els.zoomSlider.addEventListener('input', (e) => setZoom(parseFloat(e.target.value)));
  els.scrollSlider.addEventListener('input', (e) => {
    scrollRatio = parseFloat(e.target.value);
    drawAll();
  });

  // DSP Sliders
  [
    els.fxGain, els.fxPan, els.fxSpeed,
    els.fxEqLow, els.fxEqMid, els.fxEqHigh,
    els.fxHpf, els.fxLpf, els.fxCompThresh,
    els.fxCompRatio, els.fxDelayMix, els.fxDelayTime, els.fxReverbMix,
    els.fxChorus, els.fxTremolo, els.fxTreble, els.fxDrive, els.fxAutopan, els.fxSubbass
  ].forEach(el => el.addEventListener('input', updateFxLabels));

  els.chkLiveFx.addEventListener('change', () => {
    if (isPlaying) {
      pausePlayback();
      startPlayback();
    }
  });
  els.btnResetFx.addEventListener('click', resetFxControls);

  // Export modal events
  els.btnOpenExport.addEventListener('click', openExportModal);
  els.btnCloseExport.addEventListener('click', () => els.exportModal.classList.add('hidden'));
  els.btnCancelExport.addEventListener('click', () => els.exportModal.classList.add('hidden'));
  els.btnConfirmExport.addEventListener('click', confirmExport);
  [els.exportFormat, els.exportBitrate, els.exportBitDepth, els.exportSampleRate, els.exportChannels, els.exportSelectionOnly]
    .forEach(el => el.addEventListener('change', updateExportSummary));

  els.batchFormat.addEventListener('change', () => {
    const fmt = els.batchFormat.value;
    const isMp3 = fmt === 'mp3';
    const isOpus = fmt === 'webm' || fmt === 'ogg';
    const isUlaw = fmt === 'ulaw';
    els.batchGroupBitrate.classList.toggle('hidden', !isMp3);
    els.batchGroupBitDepth.classList.toggle('hidden', isMp3 || isOpus || isUlaw);
  });

  // Donate / Pix modal events
  els.btnOpenDonate.addEventListener('click', () => els.donateModal.classList.remove('hidden'));
  $('btnDrawerDonate')?.addEventListener('click', () => {
    $('btnCloseDrawer')?.click();
    els.donateModal.classList.remove('hidden');
  });
  els.btnCloseDonate.addEventListener('click', () => els.donateModal.classList.add('hidden'));
  els.btnCloseDonateFooter.addEventListener('click', () => els.donateModal.classList.add('hidden'));
  els.donateModal.addEventListener('click', (e) => {
    if (e.target === els.donateModal) els.donateModal.classList.add('hidden');
  });

  els.btnCopyPix.addEventListener('click', async () => {
    const key = els.pixKeyText.textContent.trim();
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(key);
      } else {
        throw new Error('fallback');
      }
    } catch (_) {
      const ta = document.createElement('textarea');
      ta.value = key;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      ta.remove();
    }
    const prev = els.btnCopyPix.textContent;
    els.btnCopyPix.textContent = 'Copiado ✓';
    showToast(`Chave Pix copiada: ${key}`);
    setTimeout(() => { els.btnCopyPix.textContent = prev; }, 2200);
  });

  // Drag & Drop Editor
  els.waveformDropZone.addEventListener('dragover', (e) => {
    e.preventDefault();
    els.waveformDropZone.classList.add('drag-over');
  });
  els.waveformDropZone.addEventListener('dragleave', () => {
    els.waveformDropZone.classList.remove('drag-over');
  });
  els.waveformDropZone.addEventListener('drop', (e) => {
    e.preventDefault();
    els.waveformDropZone.classList.remove('drag-over');
    if (e.dataTransfer.files.length) addEditorFiles(e.dataTransfer.files);
  });

  // Batch Converter Events
  els.batchFileInput.addEventListener('change', (e) => {
    if (e.target.files.length) addBatchFiles(e.target.files);
    e.target.value = '';
  });
  els.batchDropZone.addEventListener('dragover', (e) => {
    e.preventDefault();
    els.batchDropZone.classList.add('drag-over');
  });
  els.batchDropZone.addEventListener('dragleave', () => {
    els.batchDropZone.classList.remove('drag-over');
  });
  els.batchDropZone.addEventListener('drop', (e) => {
    e.preventDefault();
    els.batchDropZone.classList.remove('drag-over');
    if (e.dataTransfer.files.length) addBatchFiles(e.dataTransfer.files);
  });

  els.batchTableBody.addEventListener('change', (e) => {
    const chkId = e.target.getAttribute('data-chk');
    if (chkId) {
      const item = batchItems.find(i => i.id === chkId);
      if (item) {
        item.selected = e.target.checked;
        renderBatchTable();
      }
    }
  });

  els.batchTableBody.addEventListener('click', async (e) => {
    const dlId = e.target.getAttribute('data-dl');
    const rmId = e.target.getAttribute('data-rm');
    const toPlayerId = e.target.getAttribute('data-to-player');
    if (dlId) {
      const item = batchItems.find(i => i.id === dlId);
      if (item && item.blob) triggerDownload(item.blob, item.outName);
    } else if (rmId) {
      batchItems = batchItems.filter(i => i.id !== rmId);
      renderBatchTable();
    } else if (toPlayerId && window.MusicPlayer?.addToActivePlaylist) {
      const item = batchItems.find(i => i.id === toPlayerId);
      if (item) {
        await window.MusicPlayer.addToActivePlaylist([batchItemToPlayerFile(item)]);
        showToast(`"${item.outName || item.name}" enviado para o Player (sem tocar).`);
      }
    }
  });

  els.batchSelectAll?.addEventListener('change', (e) => {
    const checked = e.target.checked;
    batchItems.forEach(i => { i.selected = checked; });
    renderBatchTable();
  });

  els.btnBatchSendPlayer?.addEventListener('click', async () => {
    const targets = getTargetBatchItems();
    if (!targets.length || !window.MusicPlayer?.addToActivePlaylist) return;
    await window.MusicPlayer.addToActivePlaylist(targets.map(batchItemToPlayerFile));
    showToast(`${targets.length} música(s) enviada(s) para o Player (sem tocar).`);
  });

  els.btnBatchCreatePlaylist?.addEventListener('click', async () => {
    const targets = getTargetBatchItems();
    if (!targets.length || !window.MusicPlayer?.createPlaylistWithFiles) return;
    const defaultName = `Convertidos ${new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`;
    const name = window.MusicPlayer.askPlaylistName
      ? await window.MusicPlayer.askPlaylistName('Nome da nova playlist no Player', defaultName)
      : defaultName;
    if (name === null) return;
    const createdName = await window.MusicPlayer.createPlaylistWithFiles(name, targets.map(batchItemToPlayerFile));
    showToast(`Playlist "${createdName}" criada no Player com ${targets.length} música(s) (sem tocar).`);
  });

  els.btnBatchSortAZ.addEventListener('click', () => {
    sortAlpha(batchItems, 'name');
    renderBatchTable();
    showToast('Arquivos do lote ordenados de A-Z');
  });

  els.btnClearBatch.addEventListener('click', () => {
    batchItems = [];
    renderBatchTable();
  });
  els.btnRunBatch.addEventListener('click', runBatchConversion);

  // Keyboard Shortcuts (Editor view only)
  window.addEventListener('keydown', (e) => {
    if (els.editorView.classList.contains('hidden')) return;
    if (['INPUT', 'SELECT', 'TEXTAREA'].includes(document.activeElement.tagName)) return;
    if (!els.exportModal.classList.contains('hidden')) {
      if (e.key === 'Escape') els.exportModal.classList.add('hidden');
      return;
    }
    if (!els.donateModal.classList.contains('hidden')) {
      if (e.key === 'Escape') els.donateModal.classList.add('hidden');
      return;
    }

    if (e.code === 'Space') {
      e.preventDefault();
      if (currentBuffer) isPlaying ? pausePlayback() : startPlayback();
    } else if (e.ctrlKey && e.key.toLowerCase() === 'z') {
      e.preventDefault();
      undo();
    } else if (e.ctrlKey && e.key.toLowerCase() === 'y') {
      e.preventDefault();
      redo();
    } else if (e.ctrlKey && e.key.toLowerCase() === 'a') {
      if (currentBuffer) {
        e.preventDefault();
        selStartSec = 0;
        selEndSec = currentBuffer.duration;
        updateSelectionInfo();
        drawAll();
      }
    } else if (e.key === 'Delete' && hasSelection()) {
      els.btnDeleteSel.click();
    } else if (e.key === 'Home' && currentBuffer) {
      els.btnSkipStart.click();
    } else if (e.key.toLowerCase() === 'l') {
      els.btnLoop.click();
    }
  });

  window.addEventListener('resize', drawAll);

  // --- Accordions ("efeito sanfona") for Editor Rack, Modules & Metadata ---
  function initEditorAccordions() {
    const isMobile = window.matchMedia('(max-width: 960px)').matches;
    const triggers = document.querySelectorAll('.ed-acc-trigger[data-acc-target]');
    triggers.forEach((trigger) => {
      const targetId = trigger.getAttribute('data-acc-target');
      const body = targetId ? document.getElementById(targetId) : null;
      if (!body) return;

      const setOpen = (open) => {
        trigger.setAttribute('aria-expanded', open ? 'true' : 'false');
        body.classList.toggle('is-collapsed', !open);
      };

      // Collapsed by default on smartphones, expanded on desktop
      setOpen(!isMobile);

      const toggle = (e) => {
        if (e.target.closest('input, label.toggle-pill, select, button')) return;
        const currentlyOpen = trigger.getAttribute('aria-expanded') === 'true';
        setOpen(!currentlyOpen);
      };

      trigger.addEventListener('click', toggle);
      trigger.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          toggle(e);
        }
      });
    });
  }

  // --- Nested Drawer Submenus (Player, Editor, Conversor, Menu) ---
  function initDrawerSubmenus() {
    const triggers = document.querySelectorAll('.drawer-group-trigger[data-drawer-acc]');
    triggers.forEach((trigger) => {
      const targetId = trigger.getAttribute('data-drawer-acc');
      const body = targetId ? document.getElementById(targetId) : null;
      if (!body) return;

      trigger.addEventListener('click', () => {
        const isOpen = trigger.getAttribute('aria-expanded') === 'true';
        // Close sibling groups so the menu stays compact like nested modals
        triggers.forEach((other) => {
          const oid = other.getAttribute('data-drawer-acc');
          const ob = oid ? document.getElementById(oid) : null;
          other.setAttribute('aria-expanded', 'false');
          ob?.classList.add('is-collapsed');
        });
        if (!isOpen) {
          trigger.setAttribute('aria-expanded', 'true');
          body.classList.remove('is-collapsed');
        }
      });
    });

    $('btnDrawerEdOpenFile')?.addEventListener('click', () => {
      $('btnCloseDrawer')?.click();
      switchMode('editor');
      els.fileInputMain?.click();
    });
    $('btnDrawerEdExport')?.addEventListener('click', () => {
      $('btnCloseDrawer')?.click();
      switchMode('editor');
      if (els.btnOpenExport && !els.btnOpenExport.disabled) {
        els.btnOpenExport.click();
      } else {
        showToast('Abra um áudio no Editor antes de exportar.');
      }
    });
    $('btnDrawerConvExtract')?.addEventListener('click', () => {
      $('btnCloseDrawer')?.click();
      switchMode('converter');
      $('batchBtnExtractVideo')?.click();
    });
    $('btnDrawerConvYoutube')?.addEventListener('click', () => {
      $('btnCloseDrawer')?.click();
      switchMode('converter');
      $('batchBtnYoutube')?.click();
    });
  }

  // Initialize
  initDrawerSubmenus();
  initEditorAccordions();
  loadAutoSavePrefs();
  restartAutoSaveTimer();
  updateFxLabels();
  updateUIState();
  if (window.MusicPlayer) {
    window.MusicPlayer.init({
      onNotify: showToast,
      onBeforePlay: stopPlayback,
      onOpenInEditor: (file) => {
        switchMode('editor');
        addEditorFiles([file]);
      },
      onAddToBatch: (file, opts) => {
        switchMode('converter');
        addBatchFiles([file], opts);
      }
    });
  }
  restoreEditorSession();
  const isCapacitorNative = !!(window.Capacitor && typeof window.Capacitor.isNativePlatform === 'function' && window.Capacitor.isNativePlatform());
  if ('serviceWorker' in navigator) {
    if (isCapacitorNative) {
      // Never keep a stale Service Worker inside the Capacitor Android APK WebView
      navigator.serviceWorker.getRegistrations().then((regs) => {
        regs.forEach((r) => r.unregister().catch(() => {}));
      }).catch(() => {});
      if ('caches' in window) {
        caches.keys().then((keys) => keys.forEach((k) => caches.delete(k).catch(() => {}))).catch(() => {});
      }
    } else if (location.protocol === 'https:' || location.protocol === 'http:') {
      navigator.serviceWorker.register('./sw.js').catch(() => {});
    }
  }
})();
