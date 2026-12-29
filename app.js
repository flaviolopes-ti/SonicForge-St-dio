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
  let extraSources = [];
  let fxNodes = null;
  let impulseBuffer = null;
  let analyserL = null;
  let analyserR = null;
  let analyserMain = null;
  let animFrameId = null;

  // --- Multitrack Studio State (3 independent tracks: Faixa 1, Faixa 2, Faixa 3) ---
  function createDefaultFxParams() {
    return {
      gainDb: 0, pan: 0, speed: 1,
      eqLow: 0, eqMid: 0, eqHigh: 0,
      hpf: 20, lpf: 20000,
      compThresh: 0, compRatio: 1,
      delayMix: 0, delayTimeMs: 250,
      reverbMix: 0, chorusMix: 0, tremoloMix: 0,
      trebleDb: 0, driveMix: 0, autopanMix: 0, subbassDb: 0
    };
  }

  function hasNonDefaultFx(fx) {
    if (!fx) return false;
    const d = createDefaultFxParams();
    return Object.keys(d).some(k => Math.abs((Number(fx[k]) || 0) - d[k]) > 0.001);
  }

  function createEmptyTrackSlot(idx) {
    return {
      idx,
      label: `Faixa ${idx + 1}`,
      buffer: null,
      fileName: '',
      undoStack: [],
      redoStack: [],
      playheadSec: 0,
      selStartSec: null,
      selEndSec: null,
      volume: 1,
      pan: 0,
      offsetSec: 0,
      muted: false,
      solo: false,
      fx: createDefaultFxParams(),
      liveFx: true
    };
  }
  let trackSlots = [createEmptyTrackSlot(0), createEmptyTrackSlot(1), createEmptyTrackSlot(2)];
  let activeTrackIdx = 0;
  let pendingExportBuffer = null;
  let pendingExportName = '';
  let liveTrackNodes = [null, null, null]; // { src, gainNode, panNode } active during main playback
  let trackPlayers = [null, null, null];   // independent per-track simultaneous players connected to master bus/analysers
  let editorMixBus = null;
  let editorPostGain = null;
  let moveTrackMode = false;
  let draggingTrackIdx = -1;
  let draggingTrackStartSec = 0;
  let draggingTrackStartOff = 0;
  const TRACK_COLORS = ['#ec4899', '#8b5cf6', '#38bdf8'];
  const TRACK_BG_TINTS = ['rgba(236,72,153,0.10)', 'rgba(139,92,246,0.10)', 'rgba(56,189,248,0.10)'];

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
    btnClearEditor: $('btnClearEditor'),
    postExportModal: $('postExportModal'),
    postExportMsg: $('postExportMsg'),
    btnClosePostExport: $('btnClosePostExport'),
    btnPostExportKeep: $('btnPostExportKeep'),
    btnPostExportClear: $('btnPostExportClear'),
    btnMtAutoSync: $('btnMtAutoSync'),
    btnMtResetSync: $('btnMtResetSync'),
    btnMtMixExport: $('btnMtMixExport'),
    btnMtDragMode: $('btnMtDragMode'),
    mtActiveLabel: $('mtActiveLabel'),
    rackActiveTrackBadge: $('rackActiveTrackBadge'),
    btnFxCompareAB: $('btnFxCompareAB'),
    fxAbHint: $('fxAbHint'),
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

  function applyFxParamsToUI(fx, liveFxOn) {
    const p = fx || createDefaultFxParams();
    if (els.fxGain) els.fxGain.value = p.gainDb;
    if (els.fxPan) els.fxPan.value = p.pan;
    if (els.fxSpeed) els.fxSpeed.value = p.speed;
    if (els.fxEqLow) els.fxEqLow.value = p.eqLow;
    if (els.fxEqMid) els.fxEqMid.value = p.eqMid;
    if (els.fxEqHigh) els.fxEqHigh.value = p.eqHigh;
    if (els.fxHpf) els.fxHpf.value = p.hpf;
    if (els.fxLpf) els.fxLpf.value = p.lpf;
    if (els.fxCompThresh) els.fxCompThresh.value = p.compThresh;
    if (els.fxCompRatio) els.fxCompRatio.value = p.compRatio;
    if (els.fxDelayMix) els.fxDelayMix.value = p.delayMix;
    if (els.fxDelayTime) els.fxDelayTime.value = p.delayTimeMs;
    if (els.fxReverbMix) els.fxReverbMix.value = p.reverbMix;
    if (els.fxChorus) els.fxChorus.value = p.chorusMix;
    if (els.fxTremolo) els.fxTremolo.value = p.tremoloMix;
    if (els.fxTreble) els.fxTreble.value = p.trebleDb;
    if (els.fxDrive) els.fxDrive.value = p.driveMix;
    if (els.fxAutopan) els.fxAutopan.value = p.autopanMix;
    if (els.fxSubbass) els.fxSubbass.value = p.subbassDb;
    if (els.chkLiveFx && typeof liveFxOn === 'boolean') els.chkLiveFx.checked = liveFxOn;
    updateFxLabels(true);
  }

  function applyFxNodeParams(nodes, fx, srcNode) {
    if (!nodes || !audioCtx || !fx) return;
    const now = audioCtx.currentTime;
    try {
      nodes.masterGain.gain.setTargetAtTime(Math.pow(10, fx.gainDb / 20), now, 0.015);
      nodes.panner.pan.setTargetAtTime(fx.pan, now, 0.015);
      nodes.eqLow.gain.setTargetAtTime(fx.eqLow, now, 0.015);
      nodes.eqMid.gain.setTargetAtTime(fx.eqMid, now, 0.015);
      nodes.eqHigh.gain.setTargetAtTime(fx.eqHigh, now, 0.015);
      nodes.hpf.frequency.setTargetAtTime(fx.hpf, now, 0.015);
      nodes.lpf.frequency.setTargetAtTime(fx.lpf, now, 0.015);
      nodes.comp.threshold.setTargetAtTime(fx.compThresh, now, 0.015);
      nodes.comp.ratio.setTargetAtTime(fx.compRatio, now, 0.015);
      nodes.delayWet.gain.setTargetAtTime(fx.delayMix, now, 0.015);
      nodes.delayNode.delayTime.setTargetAtTime(fx.delayTimeMs / 1000, now, 0.015);
      nodes.reverbWet.gain.setTargetAtTime(fx.reverbMix, now, 0.015);
      nodes.chorusWet.gain.setTargetAtTime(fx.chorusMix, now, 0.015);
      nodes.tremoloDepth.gain.setTargetAtTime(0.45 * fx.tremoloMix, now, 0.015);
      nodes.treble.gain.setTargetAtTime(fx.trebleDb, now, 0.015);
      nodes.driveWet.gain.setTargetAtTime(0.65 * fx.driveMix, now, 0.015);
      nodes.autopanDepth.gain.setTargetAtTime(fx.autopanMix, now, 0.015);
      nodes.subbass.gain.setTargetAtTime(fx.subbassDb, now, 0.015);
      if (srcNode && srcNode.playbackRate) {
        srcNode.playbackRate.setTargetAtTime(fx.speed, now, 0.015);
      }
    } catch (_) {}
  }

  function buildTrackDryWetChain(ctx, srcNode, trackOutGain, slot) {
    const dryGain = ctx.createGain();
    const wetGain = ctx.createGain();
    const fxIn = ctx.createGain();
    const fxParams = slot.fx || createDefaultFxParams();
    const isWet = (slot.liveFx !== false) && !slot.abOriginal;
    dryGain.gain.value = isWet ? 0 : 1;
    wetGain.gain.value = isWet ? 1 : 0;

    srcNode.connect(dryGain);
    dryGain.connect(trackOutGain);

    srcNode.connect(fxIn);
    const nodes = DSP.buildEffectsGraph(ctx, fxIn, wetGain, fxParams, impulseBuffer);
    wetGain.connect(trackOutGain);

    if (srcNode.playbackRate) {
      srcNode.playbackRate.value = isWet ? (fxParams.speed || 1) : 1;
    }
    return { dryGain, wetGain, fxNodes: nodes };
  }

  function updateAbButtonUI() {
    const slot = trackSlots[activeTrackIdx];
    const isOrig = !!(slot && slot.abOriginal);
    const liveOn = slot ? slot.liveFx !== false : true;
    if (els.btnFxCompareAB) {
      els.btnFxCompareAB.classList.toggle('is-original', isOrig);
      els.btnFxCompareAB.setAttribute('aria-pressed', String(isOrig));
      els.btnFxCompareAB.textContent = isOrig ? 'A/B: Original' : 'A/B: Com Efeitos';
    }
    if (els.fxAbHint) {
      els.fxAbHint.textContent = isOrig
        ? `Faixa ${activeTrackIdx + 1}: áudio original (sem efeitos)`
        : (liveOn ? `Faixa ${activeTrackIdx + 1}: ajustes em tempo real` : `Faixa ${activeTrackIdx + 1}: prévia desativada`);
    }
  }

  function updateFxLabels(skipSaveToSlot = false) {
    const fx = getFxParams();
    if (!skipSaveToSlot && trackSlots[activeTrackIdx]) {
      trackSlots[activeTrackIdx].fx = fx;
      if (els.chkLiveFx) trackSlots[activeTrackIdx].liveFx = els.chkLiveFx.checked;
    }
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

    const activeSlot = trackSlots[activeTrackIdx];
    const activeWet = activeSlot && activeSlot.liveFx !== false && !activeSlot.abOriginal;
    if (activeWet) {
      const liveEntry = liveTrackNodes[activeTrackIdx];
      if (liveEntry && liveEntry.fxNodes) applyFxNodeParams(liveEntry.fxNodes, fx, liveEntry.src);
      const tpEntry = trackPlayers[activeTrackIdx];
      if (tpEntry && tpEntry.fxNodes) applyFxNodeParams(tpEntry.fxNodes, fx, tpEntry.src);
    }
    updateAbButtonUI();
    if (fxNodes && els.chkLiveFx.checked && audioCtx) {
      applyFxNodeParams(fxNodes, fx, sourceNode);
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

  function getActiveOffsetSec() {
    const slot = trackSlots[activeTrackIdx];
    return slot ? (slot.offsetSec || 0) : 0;
  }

  // Convert timeline selection [selStartSec, selEndSec] into LOCAL sample time of the active track buffer!
  function getActiveTrackLocalSelection() {
    if (!currentBuffer || !hasSelection()) return null;
    const off = getActiveOffsetSec();
    const [s, e] = getOrderedSelection();
    const localS = Math.max(0, Math.min(currentBuffer.duration, s - off));
    const localE = Math.max(0, Math.min(currentBuffer.duration, e - off));
    if (localE - localS <= 0.005) return null;
    return [localS, localE];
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
    const total = Math.max(getProjectDuration(), currentBuffer ? currentBuffer.duration : 0);
    if (total <= 0) return { start: 0, end: 1, span: 1 };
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
    const loadedCount = getLoadedTracks().length;
    if (els.btnClearEditor) els.btnClearEditor.disabled = !hasBuf && loadedCount === 0;
    if (els.btnMtAutoSync) els.btnMtAutoSync.disabled = loadedCount < 2;
    if (els.btnMtResetSync) els.btnMtResetSync.disabled = loadedCount === 0;
    if (els.btnMtMixExport) els.btnMtMixExport.disabled = loadedCount === 0;
    syncActiveTrackFromGlobals();
    renderMultitrackUI();

    if (hasBuf) {
      els.lcdMeta.textContent = `${currentBuffer.sampleRate} Hz • ${currentBuffer.numberOfChannels === 1 ? 'Mono' : 'Estéreo'} • ${currentBuffer.duration.toFixed(2)}s`;
      els.lcdTime.textContent = formatTime(playheadSec);
    } else {
      els.lcdMeta.textContent = 'Sem arquivo carregado';
      els.lcdTime.textContent = '00:00.000';
    }
    updateSelectionInfo();
  }

  // --- Multitrack Helpers (Independent Editing, Simultaneous Play, Auto-Sync & Mixdown) ---
  function syncActiveTrackFromGlobals() {
    const slot = trackSlots[activeTrackIdx];
    if (!slot) return;
    slot.buffer = currentBuffer;
    slot.fileName = currentBuffer ? fileName : '';
    slot.undoStack = undoStack;
    slot.redoStack = redoStack;
    slot.playheadSec = playheadSec;
    slot.selStartSec = selStartSec;
    slot.selEndSec = selEndSec;
    slot.fx = getFxParams();
    if (els.chkLiveFx) slot.liveFx = els.chkLiveFx.checked;
  }

  function loadGlobalsFromActiveTrack() {
    const slot = trackSlots[activeTrackIdx];
    if (!slot) return;
    currentBuffer = slot.buffer;
    fileName = slot.fileName || 'audio_editado';
    undoStack = slot.undoStack || [];
    redoStack = slot.redoStack || [];
    playheadSec = slot.playheadSec || 0;
    selStartSec = slot.selStartSec;
    selEndSec = slot.selEndSec;
    if (!slot.fx) slot.fx = createDefaultFxParams();
    applyFxParamsToUI(slot.fx, slot.liveFx !== false);
    if (els.rackActiveTrackBadge) {
      els.rackActiveTrackBadge.textContent = `Faixa ${activeTrackIdx + 1}`;
      els.rackActiveTrackBadge.className = `rack-track-badge t${activeTrackIdx}`;
    }
    if (els.btnApplyFx) {
      els.btnApplyFx.textContent = `Aplicar à Faixa ${activeTrackIdx + 1}`;
    }
    zoom = 1;
    scrollRatio = 0;
    if (els.zoomSlider) els.zoomSlider.value = 1;
    if (els.scrollSlider) els.scrollSlider.value = 0;
  }

  function getLoadedTracks() {
    syncActiveTrackFromGlobals();
    return trackSlots.filter(s => !!s.buffer);
  }

  function getAudibleTracks() {
    const loaded = getLoadedTracks();
    const anySolo = loaded.some(s => s.solo);
    return loaded.filter(s => anySolo ? s.solo : !s.muted);
  }

  function getProjectDuration() {
    const loaded = getLoadedTracks();
    if (!loaded.length) return 0;
    return loaded.reduce((maxD, s) => Math.max(maxD, (s.offsetSec || 0) + s.buffer.duration), 0);
  }

  function renderMultitrackUI() {
    const activeLabel = els.mtActiveLabel;
    if (activeLabel) {
      const n = getLoadedTracks().length;
      activeLabel.textContent = `Editando: Faixa ${activeTrackIdx + 1} • ${n} carregada(s) • Reprodução simultânea`;
    }
    trackSlots.forEach((slot, idx) => {
      const row = document.querySelector(`.mt-track-row[data-track-idx="${idx}"]`);
      if (row) {
        row.classList.toggle('is-active', idx === activeTrackIdx);
        row.classList.toggle('has-audio', !!slot.buffer);
      }
      const nameEl = document.getElementById(`mtName${idx}`);
      if (nameEl) {
        nameEl.textContent = slot.buffer
          ? `${slot.fileName || 'Sem nome'} (${slot.buffer.duration.toFixed(1)}s)`
          : 'Vazia';
      }
      const volEl = document.querySelector(`[data-mt-vol="${idx}"]`);
      if (volEl && document.activeElement !== volEl) volEl.value = String(slot.volume);
      const panEl = document.querySelector(`[data-mt-pan="${idx}"]`);
      if (panEl && document.activeElement !== panEl) panEl.value = String(slot.pan);
      const offEl = document.querySelector(`[data-mt-offset="${idx}"]`);
      if (offEl && document.activeElement !== offEl) offEl.value = (slot.offsetSec || 0).toFixed(2);
      const muteBtn = document.querySelector(`[data-mt-mute="${idx}"]`);
      if (muteBtn) {
        muteBtn.classList.toggle('is-on', !!slot.muted);
        muteBtn.setAttribute('aria-pressed', String(!!slot.muted));
      }
      const soloBtn = document.querySelector(`[data-mt-solo="${idx}"]`);
      if (soloBtn) {
        soloBtn.classList.toggle('is-on', !!slot.solo);
        soloBtn.setAttribute('aria-pressed', String(!!slot.solo));
      }
      const playBtn = document.querySelector(`[data-mt-play="${idx}"]`);
      const isRowPlaying = !!(
        trackPlayers[idx] ||
        (isPlaying && liveTrackNodes[idx] && isTrackAudible(idx))
      );
      if (playBtn) {
        playBtn.textContent = isRowPlaying ? '⏸' : '▶';
        playBtn.classList.toggle('is-playing', isRowPlaying);
        playBtn.setAttribute('aria-pressed', String(isRowPlaying));
        playBtn.disabled = !slot.buffer;
      }
      const stopBtn = document.querySelector(`[data-mt-stop="${idx}"]`);
      if (stopBtn) stopBtn.disabled = !slot.buffer;
      if (row) row.classList.toggle('is-playing-row', isRowPlaying);
    });
  }

  function anyTrackPlayerActive() {
    return trackPlayers.some(Boolean);
  }

  function ensureEditorMasterBus() {
    const ctx = getAudioContext();
    if (!analyserMain) {
      analyserMain = ctx.createAnalyser();
      analyserMain.fftSize = 1024;
      analyserMain.smoothingTimeConstant = 0.8;
    }
    if (!analyserL || !analyserR) {
      const splitter = ctx.createChannelSplitter(2);
      analyserL = ctx.createAnalyser();
      analyserR = ctx.createAnalyser();
      analyserL.fftSize = 256;
      analyserR.fftSize = 256;
      editorPostGain = ctx.createGain();
      editorPostGain.connect(analyserMain);
      editorPostGain.connect(splitter);
      splitter.connect(analyserL, 0);
      splitter.connect(analyserR, 1);
      analyserMain.connect(ctx.destination);
    }
    if (!editorMixBus) {
      editorMixBus = ctx.createGain();
      editorMixBus.gain.value = 1;
      editorMixBus.connect(editorPostGain);
    }
    return { ctx, mixBus: editorMixBus, postGain: editorPostGain };
  }

  function ensureAnimLoopRunning() {
    if (!animFrameId && (isPlaying || anyTrackPlayerActive())) {
      tickAnimation();
    }
  }

  function isTrackAudible(idx) {
    const loaded = getLoadedTracks();
    const anySolo = loaded.some(s => s.solo);
    const slot = trackSlots[idx];
    if (!slot || !slot.buffer) return false;
    return anySolo ? !!slot.solo : !slot.muted;
  }

  function applyLiveTrackMixParams() {
    if (!audioCtx) return;
    const now = audioCtx.currentTime;
    const loaded = getLoadedTracks();
    const anySolo = loaded.some(s => s.solo);

    for (let idx = 0; idx < 3; idx++) {
      const slot = trackSlots[idx];
      const live = liveTrackNodes[idx];
      if (live && slot) {
        const audibleNow = anySolo ? !!slot.solo : !slot.muted;
        const targetGain = audibleNow ? slot.volume : 0;
        const isWet = (slot.liveFx !== false) && !slot.abOriginal;
        try {
          live.gainNode.gain.setTargetAtTime(targetGain, now, 0.015);
          live.panNode.pan.setTargetAtTime(slot.pan, now, 0.015);
          if (live.dryGain && live.wetGain) {
            live.dryGain.gain.setTargetAtTime(isWet ? 0 : 1, now, 0.015);
            live.wetGain.gain.setTargetAtTime(isWet ? 1 : 0, now, 0.015);
          }
          if (live.src && live.src.playbackRate) {
            live.src.playbackRate.setTargetAtTime(isWet ? ((slot.fx && slot.fx.speed) || 1) : 1, now, 0.015);
          }
        } catch (_) {}
      }
      const tp = trackPlayers[idx];
      if (tp && slot) {
        const audibleP = anySolo ? !!slot.solo : !slot.muted;
        const isWet = (slot.liveFx !== false) && !slot.abOriginal;
        try {
          tp.gainNode.gain.setTargetAtTime(audibleP ? slot.volume : 0, now, 0.015);
          tp.panNode.pan.setTargetAtTime(slot.pan, now, 0.015);
          if (tp.dryGain && tp.wetGain) {
            tp.dryGain.gain.setTargetAtTime(isWet ? 0 : 1, now, 0.015);
            tp.wetGain.gain.setTargetAtTime(isWet ? 1 : 0, now, 0.015);
          }
          if (tp.src && tp.src.playbackRate) {
            tp.src.playbackRate.setTargetAtTime(isWet ? ((slot.fx && slot.fx.speed) || 1) : 1, now, 0.015);
          }
        } catch (_) {}
      }
    }
    updateAbButtonUI();
    renderMultitrackUI();
  }

  function stopPreviewTrack(targetIdx) {
    const indices = (typeof targetIdx === 'number') ? [targetIdx] : [0, 1, 2];
    for (const i of indices) {
      const tp = trackPlayers[i];
      if (!tp) continue;
      try { tp.src.onended = null; tp.src.stop(); } catch (_) {}
      try { tp.src.disconnect(); } catch (_) {}
      try { tp.gainNode.disconnect(); } catch (_) {}
      try { tp.panNode.disconnect(); } catch (_) {}
      trackPlayers[i] = null;
    }
    renderMultitrackUI();
    if (!isPlaying && !anyTrackPlayerActive()) {
      updateTransportUIStopped();
      clearMeters();
      drawAll();
    }
  }

  function toggleTrackPreview(idx) {
    const slot = trackSlots[idx];
    if (!slot || !slot.buffer) {
      showToast(`Carregue um áudio na Faixa ${idx + 1} primeiro.`);
      return;
    }

    // If main multitrack playback is already running, toggle Mute/Audible instantly for that track!
    if (isPlaying && liveTrackNodes[idx]) {
      const loaded = getLoadedTracks();
      const anySolo = loaded.some(s => s.solo);
      if (anySolo) {
        slot.solo = !slot.solo;
      } else {
        slot.muted = !slot.muted;
      }
      applyLiveTrackMixParams();
      return;
    }

    // If THIS track is already playing independently, stop/pause ONLY this track!
    if (trackPlayers[idx]) {
      stopPreviewTrack(idx);
      return;
    }

    // Start THIS track WITHOUT stopping any other playing track! Route through master bus -> analysers!
    const { ctx, mixBus } = ensureEditorMasterBus();
    const src = ctx.createBufferSource();
    src.buffer = slot.buffer;
    const g = ctx.createGain();
    const loaded = getLoadedTracks();
    const anySolo = loaded.some(s => s.solo);
    const audibleNow = anySolo ? !!slot.solo : !slot.muted;
    g.gain.value = audibleNow ? slot.volume : 0;
    const p = ctx.createStereoPanner();
    p.pan.value = slot.pan;
    const fxChain = buildTrackDryWetChain(ctx, src, g, slot);
    g.connect(p);
    p.connect(mixBus);

    // If another track is already running via trackPlayers, align playhead smoothly
    const trackOff = slot.offsetSec || 0;
    const startSec = Math.max(0, playheadSec - trackOff);
    const safeOffset = startSec < slot.buffer.duration ? startSec : 0;

    src.onended = () => {
      if (trackPlayers[idx] && trackPlayers[idx].src === src) {
        trackPlayers[idx] = null;
        renderMultitrackUI();
        if (!isPlaying && !anyTrackPlayerActive()) {
          updateTransportUIStopped();
          clearMeters();
          drawAll();
        }
      }
    };
    trackPlayers[idx] = { idx, src, gainNode: g, panNode: p, dryGain: fxChain.dryGain, wetGain: fxChain.wetGain, fxNodes: fxChain.fxNodes, startedAt: ctx.currentTime, startOffset: safeOffset + trackOff };
    if (!anyTrackPlayerActive() && !isPlaying) {
      playStartTime = ctx.currentTime;
      playStartOffset = safeOffset + trackOff;
    } else if (els.btnPlayPause) {
      els.btnPlayPause.classList.add('playing');
      els.iconPlay.classList.add('hidden');
      els.iconPause.classList.remove('hidden');
    }
    src.start(ctx.currentTime, safeOffset);
    renderMultitrackUI();
    ensureAnimLoopRunning();
  }

  function stopSingleTrack(idx) {
    if (trackPlayers[idx]) {
      stopPreviewTrack(idx);
      return;
    }
    if (isPlaying && liveTrackNodes[idx]) {
      // Silence this track in real time without stopping the rest of the session
      trackSlots[idx].muted = true;
      trackSlots[idx].solo = false;
      applyLiveTrackMixParams();
      showToast(`Faixa ${idx + 1} pausada/silenciada em tempo real.`);
    }
  }

  function selectTrackSlot(idx) {
    if (idx < 0 || idx > 2 || idx === activeTrackIdx) return;
    // IMPORTANT: Do NOT stop playback when switching tracks to inspect/edit another waveform!
    syncActiveTrackFromGlobals();
    activeTrackIdx = idx;
    loadGlobalsFromActiveTrack();
    updateUIState();
    drawAll();
    showToast(`Editando ${trackSlots[idx].label}${isPlaying ? ' (reprodução mantida)' : ''}`);
  }

  async function loadAudioFileToSlot(file, idx) {
    if (!file || idx < 0 || idx > 2) return;
    try {
      // Do NOT stop other tracks that are currently playing!
      syncActiveTrackFromGlobals();
      const ctx = getAudioContext();
      const arrayBuf = await file.arrayBuffer();
      const decoded = await ctx.decodeAudioData(arrayBuf);
      const slot = trackSlots[idx];
      slot.buffer = decoded;
      slot.fileName = file.name.replace(/\.[^/.]+$/, '');
      slot.undoStack = [];
      slot.redoStack = [];
      slot.playheadSec = 0;
      slot.selStartSec = null;
      slot.selEndSec = null;
      activeTrackIdx = idx;
      loadGlobalsFromActiveTrack();
      markEditorDirty();
      updateUIState();
      drawAll();
      showToast(`${slot.label}: ${file.name}${(isPlaying || anyTrackPlayerActive()) ? ' (reprodução mantida)' : ''}`);
    } catch (err) {
      console.error(err);
      showToast('Erro ao decodificar áudio. Verifique se o formato é suportado.');
    }
  }

  function clearTrackSlot(idx) {
    if (idx < 0 || idx > 2) return;
    // Only stop the cleared track — keep all other playing tracks running!
    stopPreviewTrack(idx);
    if (liveTrackNodes[idx]) {
      try { liveTrackNodes[idx].src.onended = null; liveTrackNodes[idx].src.stop(); } catch (_) {}
      try { liveTrackNodes[idx].src.disconnect(); } catch (_) {}
      liveTrackNodes[idx] = null;
    }
    syncActiveTrackFromGlobals();
    trackSlots[idx] = createEmptyTrackSlot(idx);
    if (idx === activeTrackIdx) {
      loadGlobalsFromActiveTrack();
    }
    updateUIState();
    drawAll();
    showToast(`Faixa ${idx + 1} removida.`);
  }

  function clearEditorWorkspace() {
    stopPlayback();
    trackSlots = [createEmptyTrackSlot(0), createEmptyTrackSlot(1), createEmptyTrackSlot(2)];
    activeTrackIdx = 0;
    currentBuffer = null;
    fileName = 'audio_editado';
    undoStack = [];
    redoStack = [];
    playheadSec = 0;
    selStartSec = null;
    selEndSec = null;
    pendingExportBuffer = null;
    pendingExportName = '';
    editorFiles = [];
    activeEditorFileId = null;
    editorDirty = false;
    zoom = 1;
    scrollRatio = 0;
    if (els.zoomSlider) els.zoomSlider.value = 1;
    if (els.scrollSlider) els.scrollSlider.value = 0;
    if (els.fileInputMain) els.fileInputMain.value = '';
    if (els.edFileSelect) renderEditorFileSelect();
    discardEditorDraft();
    updateUIState();
    drawAll();
    showToast('Área de edição limpa. Pronto para nova edição!');
  }

  function computeRmsEnvelope(buffer, hopSec = 0.01) {
    const sr = buffer.sampleRate;
    const hop = Math.max(1, Math.floor(sr * hopSec));
    const nFrames = Math.floor(buffer.length / hop);
    const env = new Float32Array(nFrames);
    const ch0 = buffer.getChannelData(0);
    const ch1 = buffer.numberOfChannels > 1 ? buffer.getChannelData(1) : null;
    let sumAll = 0;
    for (let i = 0; i < nFrames; i++) {
      let acc = 0;
      const start = i * hop;
      const end = Math.min(buffer.length, start + hop);
      for (let j = start; j < end; j++) {
        const s = ch1 ? 0.5 * (ch0[j] + ch1[j]) : ch0[j];
        acc += s * s;
      }
      const rms = Math.sqrt(acc / Math.max(1, end - start));
      env[i] = rms;
      sumAll += rms;
    }
    const mean = sumAll / Math.max(1, nFrames);
    // Use onset-like energy (high-pass difference) for sharper vocal/instrument alignment
    const onset = new Float32Array(nFrames);
    for (let i = 1; i < nFrames; i++) {
      const diff = env[i] - env[i - 1];
      onset[i] = diff > 0 ? diff : 0;
    }
    return { env, onset, mean, hopSec };
  }

  function findBestLagSec(refOnset, tgtOnset, hopSec = 0.01, maxLagSec = 15) {
    const maxLag = Math.min(Math.floor(maxLagSec / hopSec), Math.max(refOnset.length, tgtOnset.length) - 1);
    const step = 1;
    let bestLag = 0;
    let bestScore = -1;
    for (let lag = -maxLag; lag <= maxLag; lag += step) {
      let dot = 0;
      let n1 = 0;
      let n2 = 0;
      const iStart = Math.max(0, lag);
      const iEnd = Math.min(refOnset.length, tgtOnset.length + lag);
      if (iEnd - iStart < 20) continue;
      for (let i = iStart; i < iEnd; i++) {
        const a = refOnset[i];
        const b = tgtOnset[i - lag];
        dot += a * b;
        n1 += a * a;
        n2 += b * b;
      }
      const denom = Math.sqrt(n1 * n2);
      const score = denom > 1e-8 ? dot / denom : 0;
      if (score > bestScore) {
        bestScore = score;
        bestLag = lag;
      }
    }
    return { lagSec: bestLag * hopSec, score: bestScore };
  }

  function autoSyncTracks() {
    const loaded = getLoadedTracks();
    if (loaded.length < 2) {
      showToast('Carregue pelo menos 2 faixas para sincronizar.');
      return;
    }
    stopPlayback();
    const ref = loaded[0];
    const refEnv = computeRmsEnvelope(ref.buffer, 0.01);
    const rawOffsets = new Map();
    rawOffsets.set(ref.idx, 0);

    for (let k = 1; k < loaded.length; k++) {
      const tgt = loaded[k];
      const tgtEnv = computeRmsEnvelope(tgt.buffer, 0.01);
      const { lagSec } = findBestLagSec(refEnv.onset, tgtEnv.onset, 0.01, 15);
      rawOffsets.set(tgt.idx, lagSec);
    }

    // Shift all offsets so the earliest track starts at 0.00s
    let minOff = 0;
    rawOffsets.forEach((v) => { if (v < minOff) minOff = v; });
    rawOffsets.forEach((v, idx) => {
      trackSlots[idx].offsetSec = Math.max(0, Number((v - minOff).toFixed(3)));
    });

    renderMultitrackUI();
    showToast('Faixas sincronizadas! Ajuste "Início (s)" se quiser ajuste fino.');
  }

  function resetSyncOffsets() {
    trackSlots.forEach(s => { s.offsetSec = 0; });
    renderMultitrackUI();
    showToast('Deslocamentos de sincronização zerados.');
  }

  async function renderMultitrackMixBuffer() {
    const audible = getAudibleTracks();
    if (!audible.length) {
      throw new Error('Nenhuma faixa audível para unir (verifique Mute/Solo).');
    }
    const targetSr = Math.max(...audible.map(s => s.buffer.sampleRate));
    const maxDur = audible.reduce((m, s) => Math.max(m, (s.offsetSec || 0) + s.buffer.duration), 0);
    const totalFrames = Math.max(1, Math.ceil(maxDur * targetSr));
    const offline = new OfflineAudioContext(2, totalFrames, targetSr);

    // Master bus with gentle limiter to prevent clipping when summing 3 tracks
    const limiter = offline.createDynamicsCompressor();
    limiter.threshold.value = -1.5;
    limiter.knee.value = 6;
    limiter.ratio.value = 12;
    limiter.attack.value = 0.003;
    limiter.release.value = 0.12;
    limiter.connect(offline.destination);

    const mixGain = offline.createGain();
    mixGain.gain.value = audible.length > 1 ? 0.88 : 1.0;
    mixGain.connect(limiter);

    for (const slot of audible) {
      let trackBuf = slot.buffer;
      // Automatically bake each track's independent FX Rack settings when mixing down!
      if (slot.liveFx !== false && hasNonDefaultFx(slot.fx)) {
        try {
          trackBuf = await DSP.renderEffectsOffline(trackBuf, slot.fx);
        } catch (err) {
          console.warn(`FX render fallback on ${slot.label}:`, err);
        }
      }
      const src = offline.createBufferSource();
      src.buffer = trackBuf;
      const g = offline.createGain();
      g.gain.value = slot.volume;
      const p = offline.createStereoPanner();
      p.pan.value = slot.pan;
      src.connect(g);
      g.connect(p);
      p.connect(mixGain);
      src.start(Math.max(0, slot.offsetSec || 0));
    }

    return await offline.startRendering();
  }

  async function openMixExportModal() {
    try {
      stopPlayback();
      showToast('Preparando mix das faixas...');
      const mixed = await renderMultitrackMixBuffer();
      pendingExportBuffer = mixed;
      pendingExportName = `mix_${getAudibleTracks().length}_faixas`;
      openExportModal(true);
    } catch (err) {
      console.error(err);
      showToast(err.message || 'Erro ao unir as faixas.');
    }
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

  // --- Playback & Telemetry (Real-Time Simultaneous 3-Track Mix Engine) ---
  function startPlayback() {
    stopPreviewTrack();
    const loaded = getLoadedTracks();
    const projectDur = getProjectDuration();
    if ((!currentBuffer && loaded.length === 0) || isPlaying) return;
    const ctx = getAudioContext();

    const [selS, selE] = getOrderedSelection();
    const useSelection = hasSelection() && currentBuffer;
    let startOffset = playheadSec;

    if (useSelection && (startOffset < selS || startOffset >= selE)) {
      startOffset = selS;
      playheadSec = selS;
    } else if (startOffset >= Math.max(projectDur, currentBuffer ? currentBuffer.duration : 0)) {
      startOffset = 0;
      playheadSec = 0;
    }

    const fx = getFxParams();
    const liveFxOn = els.chkLiveFx.checked;
    const rate = liveFxOn ? fx.speed : 1;

    // Shared Master Bus -> Analysers (Spectrum + Stereo VU) -> Speakers
    // Each track now gets its OWN independent real-time DSP chain with instant A/B dry/wet bypass!
    const { mixBus, postGain } = ensureEditorMasterBus();
    mixBus.gain.value = loaded.length > 1 ? 0.88 : 1.0;
    try { mixBus.disconnect(); } catch (_) {}
    fxNodes = null;
    mixBus.connect(postGain);

    // Start ALL loaded tracks in sample-accurate sync so Mute/Solo/Volume/Pan respond in real time!
    const tracksToPlay = loaded.length ? loaded : (currentBuffer ? [trackSlots[activeTrackIdx]] : []);
    const anySolo = tracksToPlay.some(s => s && s.solo);
    extraSources = [];
    liveTrackNodes = [null, null, null];
    let primarySrc = null;
    const nowCtx = ctx.currentTime;

    for (const slot of tracksToPlay) {
      if (!slot || !slot.buffer) continue;
      const trackOff = slot.offsetSec || 0;
      const trackEnd = trackOff + slot.buffer.duration;
      if (!isLooping && startOffset >= trackEnd) continue;

      const src = ctx.createBufferSource();
      src.buffer = slot.buffer;
      src.playbackRate.value = rate;

      const g = ctx.createGain();
      const audibleNow = anySolo ? !!slot.solo : !slot.muted;
      g.gain.value = audibleNow ? slot.volume : 0;
      const p = ctx.createStereoPanner();
      p.pan.value = slot.pan;

      const fxChain = buildTrackDryWetChain(ctx, src, g, slot);
      g.connect(p);
      p.connect(mixBus);

      if (isLooping && tracksToPlay.length === 1) {
        src.loop = true;
        src.loopStart = useSelection ? selS : 0;
        src.loopEnd = useSelection ? selE : slot.buffer.duration;
        src.start(nowCtx, Math.max(0, startOffset - trackOff));
      } else if (startOffset < trackOff) {
        const delay = (trackOff - startOffset) / Math.max(0.1, rate);
        src.start(nowCtx + delay, 0);
      } else {
        const bufOffset = startOffset - trackOff;
        const dur = useSelection && slot.idx === activeTrackIdx
          ? Math.max(0.01, selE - startOffset)
          : Math.max(0.01, slot.buffer.duration - bufOffset);
        src.start(nowCtx, bufOffset, dur);
      }

      liveTrackNodes[slot.idx] = { src, gainNode: g, panNode: p, dryGain: fxChain.dryGain, wetGain: fxChain.wetGain, fxNodes: fxChain.fxNodes };
      if (!primarySrc || trackEnd >= (primarySrc._trackEnd || 0)) {
        primarySrc = src;
        primarySrc._trackEnd = trackEnd;
      }
      extraSources.push(src);
    }

    if (!primarySrc) return;
    sourceNode = primarySrc;
    playStartTime = nowCtx;
    playStartOffset = startOffset;
    isPlaying = true;

    els.btnPlayPause.classList.add('playing');
    els.iconPlay.classList.add('hidden');
    els.iconPause.classList.remove('hidden');
    renderMultitrackUI();

    primarySrc.onended = () => {
      if (isPlaying && !isLooping && sourceNode === primarySrc) {
        isPlaying = false;
        playheadSec = useSelection ? selS : 0;
        stopSourceOnly();
        updateTransportUIStopped();
        renderMultitrackUI();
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
    stopPreviewTrack();
    liveTrackNodes = [null, null, null];
    if (extraSources && extraSources.length) {
      extraSources.forEach(s => {
        try { s.onended = null; s.stop(); } catch (_) {}
        try { s.disconnect(); } catch (_) {}
      });
      extraSources = [];
    }
    if (sourceNode) {
      try { sourceNode.onended = null; sourceNode.stop(); } catch (_) {}
      try { sourceNode.disconnect(); } catch (_) {}
      sourceNode = null;
    }
    renderMultitrackUI();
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
    const anyInd = anyTrackPlayerActive();
    if ((!isPlaying && !anyInd) || (!currentBuffer && getLoadedTracks().length === 0)) {
      animFrameId = null;
      return;
    }

    const totalDur = Math.max(getProjectDuration(), currentBuffer ? currentBuffer.duration : 0);
    const rate = els.chkLiveFx.checked ? parseFloat(els.fxSpeed.value) : 1;
    let cur = playheadSec;
    if (isPlaying && audioCtx) {
      cur = playStartOffset + (audioCtx.currentTime - playStartTime) * rate;
    } else if (anyInd && audioCtx) {
      const firstActive = trackPlayers.find(Boolean);
      if (firstActive) cur = firstActive.startOffset + (audioCtx.currentTime - firstActive.startedAt);
    }

    if (isLooping && currentBuffer) {
      const [s, e] = hasSelection() ? getOrderedSelection() : [0, currentBuffer.duration];
      const span = Math.max(0.01, e - s);
      cur = s + ((cur - s) % span);
    }

    playheadSec = totalDur > 0 ? Math.min(cur, totalDur) : cur;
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

    // Draw ONE combined mono (L+R) waveform lane per loaded track positioned at its offsetSec!
    const loaded = getLoadedTracks();
    const laneCount = Math.max(1, loaded.length);
    const laneH = h / laneCount;
    const span = Math.max(0.001, end - start);

    loaded.forEach((slot, laneIdx) => {
      const buf = slot.buffer;
      if (!buf) return;
      const laneTop = laneH * laneIdx;
      const midY = laneTop + laneH / 2;
      const amp = laneH * 0.40;
      const color = TRACK_COLORS[slot.idx] || '#0ea5e9';
      const tint = TRACK_BG_TINTS[slot.idx] || 'rgba(14,165,233,0.1)';
      const off = slot.offsetSec || 0;
      const clipEnd = off + buf.duration;

      // Highlight lane background for active track
      if (slot.idx === activeTrackIdx) {
        ctx.fillStyle = tint;
        ctx.fillRect(0, laneTop, w, laneH);
      }

      // Lane separator
      if (laneIdx > 0) {
        ctx.strokeStyle = 'rgba(255,255,255,0.09)';
        ctx.lineWidth = dpr;
        ctx.beginPath();
        ctx.moveTo(0, laneTop);
        ctx.lineTo(w, laneTop);
        ctx.stroke();
      }

      // Center zero line
      ctx.strokeStyle = 'rgba(255,255,255,0.06)';
      ctx.lineWidth = dpr;
      ctx.beginPath();
      ctx.moveTo(0, midY);
      ctx.lineTo(w, midY);
      ctx.stroke();

      // Clip rectangle bounds on visible timeline
      const visClipStart = Math.max(start, off);
      const visClipEnd = Math.min(end, clipEnd);
      if (visClipEnd > visClipStart) {
        const xStart = Math.floor(((visClipStart - start) / span) * w);
        const xEnd = Math.ceil(((visClipEnd - start) / span) * w);
        const sr = buf.sampleRate;
        const ch0 = buf.getChannelData(0);
        const ch1 = buf.numberOfChannels > 1 ? buf.getChannelData(1) : null;

        // Subtle clip region pill behind wave
        ctx.fillStyle = 'rgba(255,255,255,0.03)';
        ctx.fillRect(xStart, laneTop + 3 * dpr, Math.max(2, xEnd - xStart), laneH - 6 * dpr);

        ctx.fillStyle = color;
        for (let px = xStart; px < xEnd; px++) {
          const t0 = start + (px / w) * span - off;
          const t1 = start + ((px + 1) / w) * span - off;
          const s0 = Math.max(0, Math.floor(t0 * sr));
          const s1 = Math.min(buf.length, Math.max(s0 + 1, Math.ceil(t1 * sr)));
          let min = 1, max = -1;
          const stride = Math.max(1, Math.floor((s1 - s0) / 36));
          for (let i = s0; i < s1; i += stride) {
            const v = ch1 ? 0.5 * (ch0[i] + ch1[i]) : ch0[i];
            if (v < min) min = v;
            if (v > max) max = v;
          }
          if (min > max) { min = 0; max = 0; }
          const yTop = midY - max * amp;
          const yBot = midY - min * amp;
          ctx.fillRect(px, yTop, 1, Math.max(1, yBot - yTop));
        }

        // Distinct left start edge bar for crisp visual alignment
        ctx.fillStyle = color;
        ctx.fillRect(xStart, laneTop + 2 * dpr, Math.max(2 * dpr, 2.5 * dpr), laneH - 4 * dpr);

        // Grab-header strip & track clip label badge (drag directly from here to shift left/right!)
        const labelText = `✥ F${slot.idx + 1}: ${slot.fileName || 'Áudio'} (${off.toFixed(2)}s)`;
        ctx.font = `700 ${Math.round(10 * dpr)}px system-ui, -apple-system, sans-serif`;
        const lx = Math.max(4 * dpr, xStart + 6 * dpr);
        const ly = laneTop + 14 * dpr;
        const badgeW = Math.min(w - lx - 4 * dpr, ctx.measureText(labelText).width + 10 * dpr);
        ctx.fillStyle = 'rgba(10,10,16,0.82)';
        ctx.fillRect(lx - 4 * dpr, laneTop + 2 * dpr, Math.max(40 * dpr, badgeW), 17 * dpr);
        ctx.strokeStyle = color;
        ctx.lineWidth = Math.max(1, dpr);
        ctx.strokeRect(lx - 4 * dpr, laneTop + 2 * dpr, Math.max(40 * dpr, badgeW), 17 * dpr);
        ctx.fillStyle = '#f4f3f8';
        ctx.fillText(labelText, lx, ly);
      }
    });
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
    const loadedSig = getLoadedTracks().map(s => `${s.idx}:${s.buffer.length}:${(s.offsetSec || 0).toFixed(3)}:${s.idx === activeTrackIdx ? 1 : 0}`).join(';');
    const nextKey = `${loadedSig}|${w}|${h}|${dpr}|${start.toFixed(4)}|${end.toFixed(4)}`;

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

    // Draw vertical alignment snap guide across all lanes while moving a track
    if (dragMode === 'move-track' && draggingTrackIdx >= 0 && trackSlots[draggingTrackIdx]) {
      const offSec = trackSlots[draggingTrackIdx].offsetSec || 0;
      if (offSec >= start && offSec <= end) {
        const gx = ((offSec - start) / span) * w;
        ctx.save();
        ctx.strokeStyle = TRACK_COLORS[draggingTrackIdx] || '#38bdf8';
        ctx.lineWidth = Math.max(1.5, 2 * dpr);
        ctx.setLineDash([5 * dpr, 4 * dpr]);
        ctx.beginPath();
        ctx.moveTo(gx, 0);
        ctx.lineTo(gx, h);
        ctx.stroke();
        ctx.restore();
      }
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
    const projDur = Math.max(getProjectDuration(), currentBuffer ? currentBuffer.duration : 0);
    const maxSec = dragMode === 'move-track' ? Math.max(3600, projDur + 60) : Math.max(0.01, projDur);
    return Math.max(0, Math.min(maxSec, start + ratio * span));
  }

  function secToClientX(sec) {
    const rect = els.waveformCanvas.getBoundingClientRect();
    const { start, span } = getVisibleWindow();
    return rect.left + ((sec - start) / span) * rect.width;
  }

  els.waveformCanvas.addEventListener('pointerdown', (e) => {
    if (!currentBuffer && !getLoadedTracks().length) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    if (activePointerId !== null) return;
    if (e.pointerType !== 'mouse' && e.cancelable) e.preventDefault();
    activePointerId = e.pointerId;
    try { els.waveformCanvas.setPointerCapture(e.pointerId); } catch (_) {}

    // Allow direct horizontal drag from the top handle strip of any track (works on mouse & touch!),
    // OR from anywhere on the wave when Move Track Mode or Shift/Alt is active.
    const loadedForDrag = getLoadedTracks();
    if (loadedForDrag.length) {
      const rect = els.waveformCanvas.getBoundingClientRect();
      const laneHeightPx = Math.max(1, rect.height) / loadedForDrag.length;
      const relY = Math.max(0, Math.min(rect.height - 1, e.clientY - rect.top));
      const laneIdx = Math.floor(relY / laneHeightPx);
      const yInLane = relY - laneIdx * laneHeightPx;
      const handleStripPx = e.pointerType === 'touch' ? 32 : 24;
      const hitHeaderHandle = yInLane <= handleStripPx;

      if (moveTrackMode || e.shiftKey || e.altKey || hitHeaderHandle) {
        const targetSlot = loadedForDrag[laneIdx];
        isDragging = true;
        dragMode = 'move-track';
        draggingTrackIdx = targetSlot.idx;
        draggingTrackStartSec = xToSec(e.clientX);
        draggingTrackStartOff = targetSlot.offsetSec || 0;
        if (targetSlot.idx !== activeTrackIdx) selectTrackSlot(targetSlot.idx);
        return;
      }
    }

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
    if (!isDragging || e.pointerId !== activePointerId) return;
    if (e.pointerType !== 'mouse' && e.cancelable) e.preventDefault();
    if (dragMode === 'move-track' && draggingTrackIdx >= 0) {
      const curSec = xToSec(e.clientX);
      const delta = curSec - draggingTrackStartSec;
      const newOff = Math.max(0, Math.min(3600, Number((draggingTrackStartOff + delta).toFixed(3))));
      trackSlots[draggingTrackIdx].offsetSec = newOff;
      waveformCacheKey = '';
      renderMultitrackUI();
      drawAll();
      return;
    }
    if (!currentBuffer) return;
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
    if (dragMode === 'move-track') {
      if (draggingTrackIdx >= 0) {
        showToast(`Faixa ${draggingTrackIdx + 1} alinhada em ${trackSlots[draggingTrackIdx].offsetSec.toFixed(2)}s`);
      }
      draggingTrackIdx = -1;
      dragMode = 'new';
      drawAll();
      return;
    }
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
    const range = getActiveTrackLocalSelection();
    if (!range) {
      showToast('A seleção está fora do áudio desta faixa.');
      return;
    }
    const [s, e] = range;
    const off = getActiveOffsetSec();
    const sr = currentBuffer.sampleRate;
    clipboardBuffer = DSP.sliceBuffer(getAudioContext(), currentBuffer, Math.floor(s * sr), Math.floor(e * sr));
    applyEdit((ctx, buf) => DSP.deleteSelection(ctx, buf, Math.floor(s * sr), Math.floor(e * sr)), 'Seleção recortada');
    playheadSec = s + off;
    updateUIState();
    drawAll();
  });

  els.btnCopy.addEventListener('click', () => {
    const range = getActiveTrackLocalSelection();
    if (!range) {
      showToast('A seleção está fora do áudio desta faixa.');
      return;
    }
    const [s, e] = range;
    const sr = currentBuffer.sampleRate;
    clipboardBuffer = DSP.sliceBuffer(getAudioContext(), currentBuffer, Math.floor(s * sr), Math.floor(e * sr));
    updateUIState();
    showToast('Seleção copiada');
  });

  els.btnPaste.addEventListener('click', () => {
    if (!currentBuffer || !clipboardBuffer) return;
    const localPlayhead = Math.max(0, Math.min(currentBuffer.duration, playheadSec - getActiveOffsetSec()));
    const atSample = Math.floor(localPlayhead * currentBuffer.sampleRate);
    applyEdit((ctx, buf) => DSP.insertBuffer(ctx, buf, clipboardBuffer, atSample), 'Áudio colado');
  });

  els.btnDeleteSel.addEventListener('click', () => {
    const range = getActiveTrackLocalSelection();
    if (!range) {
      showToast('A seleção está fora do áudio desta faixa.');
      return;
    }
    const [s, e] = range;
    const off = getActiveOffsetSec();
    const sr = currentBuffer.sampleRate;
    applyEdit((ctx, buf) => DSP.deleteSelection(ctx, buf, Math.floor(s * sr), Math.floor(e * sr)), 'Seleção removida');
    playheadSec = s + off;
    updateUIState();
    drawAll();
  });

  els.btnTrim.addEventListener('click', () => {
    const range = getActiveTrackLocalSelection();
    if (!range) {
      showToast('A seleção está fora do áudio desta faixa.');
      return;
    }
    const [s, e] = range;
    const off = getActiveOffsetSec();
    const sr = currentBuffer.sampleRate;
    applyEdit((ctx, buf) => DSP.sliceBuffer(ctx, buf, Math.floor(s * sr), Math.floor(e * sr)), 'Áudio aparado (Trim)');
    playheadSec = off;
    updateUIState();
    drawAll();
  });

  els.btnSilence.addEventListener('click', () => {
    const range = getActiveTrackLocalSelection();
    if (!range) {
      showToast('A seleção está fora do áudio desta faixa.');
      return;
    }
    const [s, e] = range;
    const sr = currentBuffer.sampleRate;
    applyEdit((ctx, buf) => DSP.silenceSelection(ctx, buf, Math.floor(s * sr), Math.floor(e * sr)), 'Seleção silenciada');
  });

  els.btnFadeIn.addEventListener('click', () => {
    if (!currentBuffer) return;
    const sr = currentBuffer.sampleRate;
    let range;
    if (hasSelection()) {
      range = getActiveTrackLocalSelection();
      if (!range) {
        showToast('A seleção está fora do áudio desta faixa.');
        return;
      }
    } else {
      range = [0, Math.min(2.0, currentBuffer.duration * 0.25)];
    }
    const [s, e] = range;
    applyEdit((ctx, buf) => DSP.fadeSelection(ctx, buf, Math.floor(s * sr), Math.floor(e * sr), 'in'), 'Fade In aplicado');
  });

  els.btnFadeOut.addEventListener('click', () => {
    if (!currentBuffer) return;
    const sr = currentBuffer.sampleRate;
    let range;
    if (hasSelection()) {
      range = getActiveTrackLocalSelection();
      if (!range) {
        showToast('A seleção está fora do áudio desta faixa.');
        return;
      }
    } else {
      range = [Math.max(0, currentBuffer.duration - Math.min(2.0, currentBuffer.duration * 0.25)), currentBuffer.duration];
    }
    const [s, e] = range;
    applyEdit((ctx, buf) => DSP.fadeSelection(ctx, buf, Math.floor(s * sr), Math.floor(e * sr), 'out'), 'Fade Out aplicado');
  });

  els.btnNormalize.addEventListener('click', () => {
    applyEdit((ctx, buf) => DSP.normalizeBuffer(ctx, buf, -0.5), 'Normalizado para -0.5 dB');
  });

  els.btnReverse.addEventListener('click', () => {
    if (!currentBuffer) return;
    const sr = currentBuffer.sampleRate;
    let range;
    if (hasSelection()) {
      range = getActiveTrackLocalSelection();
      if (!range) {
        showToast('A seleção está fora do áudio desta faixa.');
        return;
      }
    } else {
      range = [0, currentBuffer.duration];
    }
    const [s, e] = range;
    applyEdit((ctx, buf) => DSP.reverseBuffer(ctx, buf, Math.floor(s * sr), Math.floor(e * sr)), 'Áudio invertido');
  });

  els.btnTrimSilence.addEventListener('click', () => {
    applyEdit((ctx, buf) => DSP.trimSilenceEdges(ctx, buf, -48), 'Silêncio das bordas removido');
  });

  els.btnApplyFx.addEventListener('click', async () => {
    const targetIdx = activeTrackIdx;
    const slot = trackSlots[targetIdx];
    if (!currentBuffer || !slot) return;
    els.btnApplyFx.disabled = true;
    els.btnApplyFx.textContent = `Renderizando F${targetIdx + 1}...`;
    try {
      pushUndo();
      const fxToApply = getFxParams();
      const rendered = await DSP.renderEffectsOffline(currentBuffer, fxToApply);
      slot.buffer = rendered;
      slot.fx = createDefaultFxParams();
      if (activeTrackIdx === targetIdx) {
        currentBuffer = rendered;
        resetFxControls();
        playheadSec = 0;
        clearSelection();
      }
      markEditorDirty();
      updateUIState();
      drawAll();
      showToast(`Efeitos aplicados exclusivamente à Faixa ${targetIdx + 1}!`);
    } catch (err) {
      console.error(err);
      showToast(`Erro ao aplicar efeitos à Faixa ${targetIdx + 1}.`);
    } finally {
      els.btnApplyFx.disabled = !currentBuffer;
      els.btnApplyFx.textContent = `Aplicar à Faixa ${activeTrackIdx + 1}`;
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

  function openExportModal(isMixMode = false) {
    const targetBuf = isMixMode && pendingExportBuffer ? pendingExportBuffer : currentBuffer;
    if (!targetBuf) return;
    if (!isMixMode) {
      pendingExportBuffer = null;
      pendingExportName = '';
    }
    els.exportFilename.value = isMixMode && pendingExportName ? pendingExportName : fileName;
    els.exportSampleRate.value = String(targetBuf.sampleRate);
    els.exportChannels.value = String(Math.min(2, targetBuf.numberOfChannels));
    const canSliceSel = !isMixMode && hasSelection();
    els.exportSelectionOnly.disabled = !canSliceSel;
    if (!canSliceSel) els.exportSelectionOnly.checked = false;
    updateExportSummary();
    els.exportModal.classList.remove('hidden');
  }

  async function confirmExport() {
    const isMix = !!pendingExportBuffer;
    let buf = isMix ? pendingExportBuffer : currentBuffer;
    if (!buf) return;
    els.btnConfirmExport.disabled = true;
    els.btnConfirmExport.textContent = 'Convertendo...';
    try {
      if (!isMix && els.exportSelectionOnly.checked && hasSelection()) {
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
      pendingExportBuffer = null;
      pendingExportName = '';
      els.exportModal.classList.add('hidden');
      showToast(`Exportado: ${outName}`);
      if (els.postExportModal) {
        if (els.postExportMsg) {
          els.postExportMsg.textContent = `O arquivo "${outName}" foi salvo com sucesso. Deseja continuar trabalhando com o áudio atual ou limpar a área de edição para iniciar um novo projeto?`;
        }
        els.postExportModal.classList.remove('hidden');
      }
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
      // Place incoming track automatically into the next empty sequential slot (Faixa 1 -> 2 -> 3)!
      syncActiveTrackFromGlobals();
      const emptyIdx = trackSlots.findIndex(s => !s.buffer);
      const targetIdx = emptyIdx !== -1 ? emptyIdx : activeTrackIdx;
      loadAudioFileToSlot(firstNew.file, targetIdx);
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
      ensureAnimLoopRunning();
    }
    // IMPORTANT: Never stop audio when switching to Player or Batch Converter — only Pause/Stop stops playback!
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
  // --- Clear Editor, Post-Export Dialog & 3-Track Multitrack Listeners ---
  els.btnClearEditor?.addEventListener('click', () => {
    clearEditorWorkspace();
  });

  const closePostExport = () => els.postExportModal?.classList.add('hidden');
  els.btnClosePostExport?.addEventListener('click', closePostExport);
  els.btnPostExportKeep?.addEventListener('click', () => {
    closePostExport();
    showToast('Continuando edição do projeto atual.');
  });
  els.btnPostExportClear?.addEventListener('click', () => {
    closePostExport();
    clearEditorWorkspace();
  });

  els.btnMtAutoSync?.addEventListener('click', () => autoSyncTracks());
  els.btnMtResetSync?.addEventListener('click', () => resetSyncOffsets());
  els.btnMtMixExport?.addEventListener('click', () => openMixExportModal());
  els.btnFxCompareAB?.addEventListener('click', () => {
    const slot = trackSlots[activeTrackIdx];
    if (!slot) return;
    slot.abOriginal = !slot.abOriginal;
    applyLiveTrackMixParams();
    updateAbButtonUI();
    showToast(slot.abOriginal
      ? `Faixa ${activeTrackIdx + 1}: ouvindo áudio ORIGINAL (sem efeitos).`
      : `Faixa ${activeTrackIdx + 1}: ouvindo áudio COM EFEITOS.`);
  });
  els.chkLiveFx?.addEventListener('change', () => {
    const slot = trackSlots[activeTrackIdx];
    if (slot) slot.liveFx = els.chkLiveFx.checked;
    applyLiveTrackMixParams();
    updateAbButtonUI();
  });
  els.btnMtDragMode?.addEventListener('click', () => {
    moveTrackMode = !moveTrackMode;
    els.btnMtDragMode.classList.toggle('is-on', moveTrackMode);
    els.btnMtDragMode.setAttribute('aria-pressed', String(moveTrackMode));
    els.waveformCanvas?.classList.toggle('is-move-mode', moveTrackMode);
    showToast(moveTrackMode ? 'Modo Mover Faixas ativo — arraste as ondas na linha do tempo.' : 'Modo Seleção de Trecho ativo.');
  });

  const mtList = document.getElementById('mtTracksList');
  if (mtList) {
    mtList.addEventListener('click', (e) => {
      const playBtn = e.target.closest('[data-mt-play]');
      if (playBtn) {
        toggleTrackPreview(parseInt(playBtn.getAttribute('data-mt-play'), 10));
        return;
      }
      const stopBtn = e.target.closest('[data-mt-stop]');
      if (stopBtn) {
        stopSingleTrack(parseInt(stopBtn.getAttribute('data-mt-stop'), 10));
        return;
      }
      const selBtn = e.target.closest('[data-mt-select]');
      if (selBtn) {
        selectTrackSlot(parseInt(selBtn.getAttribute('data-mt-select'), 10));
        return;
      }
      const muteBtn = e.target.closest('[data-mt-mute]');
      if (muteBtn) {
        const idx = parseInt(muteBtn.getAttribute('data-mt-mute'), 10);
        trackSlots[idx].muted = !trackSlots[idx].muted;
        applyLiveTrackMixParams();
        return;
      }
      const soloBtn = e.target.closest('[data-mt-solo]');
      if (soloBtn) {
        const idx = parseInt(soloBtn.getAttribute('data-mt-solo'), 10);
        trackSlots[idx].solo = !trackSlots[idx].solo;
        applyLiveTrackMixParams();
        return;
      }
      const clearBtn = e.target.closest('[data-mt-clear]');
      if (clearBtn) {
        clearTrackSlot(parseInt(clearBtn.getAttribute('data-mt-clear'), 10));
      }
    });

    mtList.addEventListener('input', (e) => {
      const volIdx = e.target.getAttribute('data-mt-vol');
      if (volIdx !== null) {
        trackSlots[parseInt(volIdx, 10)].volume = parseFloat(e.target.value);
        applyLiveTrackMixParams();
        return;
      }
      const panIdx = e.target.getAttribute('data-mt-pan');
      if (panIdx !== null) {
        trackSlots[parseInt(panIdx, 10)].pan = parseFloat(e.target.value);
        applyLiveTrackMixParams();
      }
    });

    mtList.addEventListener('change', (e) => {
      const offIdx = e.target.getAttribute('data-mt-offset');
      if (offIdx !== null) {
        const v = Math.max(0, Math.min(3600, parseFloat(e.target.value) || 0));
        trackSlots[parseInt(offIdx, 10)].offsetSec = Number(v.toFixed(3));
        renderMultitrackUI();
        return;
      }
      const fileIdx = e.target.getAttribute('data-mt-file');
      if (fileIdx !== null && e.target.files && e.target.files[0]) {
        const idx = parseInt(fileIdx, 10);
        const f = e.target.files[0];
        e.target.value = '';
        loadAudioFileToSlot(f, idx);
      }
    });
  }

  // Platform visibility: YouTube-to-Audio is Desktop Windows (Electron) only
  const isDesktopElectron = !!(window.SonicForgeDesktop || (window.process && window.process.versions && window.process.versions.electron) || /Electron/i.test(navigator.userAgent || ''));
  if (!isDesktopElectron) {
    document.getElementById('batchBtnYoutube')?.classList.add('hidden');
    document.getElementById('btnDrawerConvYoutube')?.classList.add('hidden');
  }
  // Smartphones: avoid stuck "split" (Lado a Lado) DJ layout
  if (window.innerWidth <= 900) {
    try {
      if (localStorage.getItem('sonicforge_dj_layout_v1') === 'split') {
        localStorage.setItem('sonicforge_dj_layout_v1', 'classic');
      }
    } catch (_) {}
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
