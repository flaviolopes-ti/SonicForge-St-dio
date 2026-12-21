/**
 * dsp.js — Non-destructive AudioBuffer Editing & Web Audio DSP Mastering Engine
 */
window.AudioDSP = (function () {
  'use strict';

  function cloneBuffer(ctx, buf) {
    const out = ctx.createBuffer(buf.numberOfChannels, buf.length, buf.sampleRate);
    for (let c = 0; c < buf.numberOfChannels; c++) {
      out.getChannelData(c).set(buf.getChannelData(c));
    }
    return out;
  }

  function sliceBuffer(ctx, buf, startSample, endSample) {
    const s = Math.max(0, Math.min(startSample, buf.length));
    const e = Math.max(s, Math.min(endSample, buf.length));
    const len = Math.max(1, e - s);
    const out = ctx.createBuffer(buf.numberOfChannels, len, buf.sampleRate);
    for (let c = 0; c < buf.numberOfChannels; c++) {
      out.getChannelData(c).set(buf.getChannelData(c).subarray(s, e));
    }
    return out;
  }

  function deleteSelection(ctx, buf, startSample, endSample) {
    const s = Math.max(0, Math.min(startSample, buf.length));
    const e = Math.max(s, Math.min(endSample, buf.length));
    const newLen = buf.length - (e - s);
    if (newLen <= 0) {
      return ctx.createBuffer(buf.numberOfChannels, 1, buf.sampleRate);
    }
    const out = ctx.createBuffer(buf.numberOfChannels, newLen, buf.sampleRate);
    for (let c = 0; c < buf.numberOfChannels; c++) {
      const src = buf.getChannelData(c);
      const dst = out.getChannelData(c);
      dst.set(src.subarray(0, s), 0);
      dst.set(src.subarray(e), s);
    }
    return out;
  }

  function insertBuffer(ctx, baseBuf, insertBuf, atSample) {
    const pos = Math.max(0, Math.min(atSample, baseBuf.length));
    const outCh = Math.max(baseBuf.numberOfChannels, insertBuf.numberOfChannels);
    const newLen = baseBuf.length + insertBuf.length;
    const out = ctx.createBuffer(outCh, newLen, baseBuf.sampleRate);

    for (let c = 0; c < outCh; c++) {
      const baseData = baseBuf.getChannelData(Math.min(c, baseBuf.numberOfChannels - 1));
      const insData = insertBuf.getChannelData(Math.min(c, insertBuf.numberOfChannels - 1));
      const dst = out.getChannelData(c);
      dst.set(baseData.subarray(0, pos), 0);
      dst.set(insData, pos);
      dst.set(baseData.subarray(pos), pos + insertBuf.length);
    }
    return out;
  }

  function silenceSelection(ctx, buf, startSample, endSample) {
    const out = cloneBuffer(ctx, buf);
    const s = Math.max(0, startSample);
    const e = Math.min(buf.length, endSample);
    for (let c = 0; c < out.numberOfChannels; c++) {
      out.getChannelData(c).fill(0, s, e);
    }
    return out;
  }

  function fadeSelection(ctx, buf, startSample, endSample, direction) {
    const out = cloneBuffer(ctx, buf);
    const s = Math.max(0, startSample);
    const e = Math.min(buf.length, endSample);
    const len = e - s;
    if (len <= 1) return out;

    for (let c = 0; c < out.numberOfChannels; c++) {
      const data = out.getChannelData(c);
      for (let i = 0; i < len; i++) {
        const t = i / (len - 1);
        // Smooth S-curve (cosine) fade
        const gain = direction === 'in'
          ? 0.5 * (1 - Math.cos(Math.PI * t))
          : 0.5 * (1 + Math.cos(Math.PI * t));
        data[s + i] *= gain;
      }
    }
    return out;
  }

  function reverseBuffer(ctx, buf, startSample, endSample) {
    const out = cloneBuffer(ctx, buf);
    const s = Math.max(0, startSample);
    const e = Math.min(buf.length, endSample);
    for (let c = 0; c < out.numberOfChannels; c++) {
      const data = out.getChannelData(c);
      let left = s;
      let right = e - 1;
      while (left < right) {
        const tmp = data[left];
        data[left] = data[right];
        data[right] = tmp;
        left++;
        right--;
      }
    }
    return out;
  }

  function normalizeBuffer(ctx, buf, targetDb = -0.5) {
    let peak = 0;
    for (let c = 0; c < buf.numberOfChannels; c++) {
      const data = buf.getChannelData(c);
      for (let i = 0; i < data.length; i++) {
        const a = Math.abs(data[i]);
        if (a > peak) peak = a;
      }
    }
    if (peak < 1e-6) return cloneBuffer(ctx, buf);

    const targetAmp = Math.pow(10, targetDb / 20);
    const gain = targetAmp / peak;
    const out = cloneBuffer(ctx, buf);
    for (let c = 0; c < out.numberOfChannels; c++) {
      const data = out.getChannelData(c);
      for (let i = 0; i < data.length; i++) {
        data[i] *= gain;
      }
    }
    return out;
  }

  function trimSilenceEdges(ctx, buf, thresholdDb = -48) {
    const thresh = Math.pow(10, thresholdDb / 20);
    let start = 0;
    let end = buf.length - 1;

    const hasSignalAt = (idx) => {
      for (let c = 0; c < buf.numberOfChannels; c++) {
        if (Math.abs(buf.getChannelData(c)[idx]) > thresh) return true;
      }
      return false;
    };

    while (start < buf.length && !hasSignalAt(start)) start++;
    while (end > start && !hasSignalAt(end)) end--;

    if (start >= end) return cloneBuffer(ctx, buf);
    return sliceBuffer(ctx, buf, start, end + 1);
  }

  /**
   * Generate algorithmic stereo room reverb impulse response
   */
  function createImpulseResponse(ctx, durationSec = 1.6, decay = 2.6) {
    const len = Math.floor(ctx.sampleRate * durationSec);
    const impulse = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let c = 0; c < 2; c++) {
      const data = impulse.getChannelData(c);
      for (let i = 0; i < len; i++) {
        const env = Math.pow(1 - i / len, decay);
        data[i] = (Math.random() * 2 - 1) * env;
      }
    }
    return impulse;
  }

  /**
   * Generate soft-clipping overdrive curve for WaveShaperNode
   */
  function makeDriveCurve(amount = 40) {
    const n = 256;
    const curve = new Float32Array(n);
    const k = amount;
    for (let i = 0; i < n; i++) {
      const x = (i * 2) / n - 1;
      curve[i] = ((3 + k) * x * 20 * (Math.PI / 180)) / (Math.PI + k * Math.abs(x));
    }
    return curve;
  }

  /**
   * Build full DSP effect chain between sourceNode and destinationNode
   */
  function buildEffectsGraph(ctx, sourceNode, destinationNode, fx, impulseBuffer) {
    // 1. High-Pass & Low-Pass
    const hpf = ctx.createBiquadFilter();
    hpf.type = 'highpass';
    hpf.frequency.value = fx.hpf;

    const lpf = ctx.createBiquadFilter();
    lpf.type = 'lowpass';
    lpf.frequency.value = fx.lpf;

    // 2. 3-Band EQ + Sub-Bass & Treble Boost
    const subbass = ctx.createBiquadFilter();
    subbass.type = 'peaking';
    subbass.frequency.value = 55;
    subbass.Q.value = 1.3;
    subbass.gain.value = fx.subbassDb || 0;

    const eqLow = ctx.createBiquadFilter();
    eqLow.type = 'lowshelf';
    eqLow.frequency.value = 100;
    eqLow.gain.value = fx.eqLow;

    const eqMid = ctx.createBiquadFilter();
    eqMid.type = 'peaking';
    eqMid.frequency.value = 1000;
    eqMid.Q.value = 1.0;
    eqMid.gain.value = fx.eqMid;

    const eqHigh = ctx.createBiquadFilter();
    eqHigh.type = 'highshelf';
    eqHigh.frequency.value = 8000;
    eqHigh.gain.value = fx.eqHigh;

    const treble = ctx.createBiquadFilter();
    treble.type = 'highshelf';
    treble.frequency.value = 7000;
    treble.gain.value = fx.trebleDb || 0;

    // 3. Dynamics Compressor
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = fx.compThresh;
    comp.ratio.value = fx.compRatio;
    comp.attack.value = 0.005;
    comp.release.value = 0.15;

    // 4. Tremolo & 8D Auto-Pan
    const tremoloGain = ctx.createGain();
    tremoloGain.gain.value = 1.0;
    const tremoloLfo = ctx.createOscillator();
    tremoloLfo.frequency.value = 5.0;
    const tremoloDepth = ctx.createGain();
    tremoloDepth.gain.value = 0.45 * (fx.tremoloMix || 0);
    tremoloLfo.connect(tremoloDepth);
    tremoloDepth.connect(tremoloGain.gain);
    tremoloLfo.start(0);

    const autoPanner = ctx.createStereoPanner();
    autoPanner.pan.value = 0;
    const autopanLfo = ctx.createOscillator();
    autopanLfo.frequency.value = 0.25;
    const autopanDepth = ctx.createGain();
    autopanDepth.gain.value = fx.autopanMix || 0;
    autopanLfo.connect(autopanDepth);
    autopanDepth.connect(autoPanner.pan);
    autopanLfo.start(0);

    // 5. Master Gain & Manual Stereo Pan
    const masterGain = ctx.createGain();
    masterGain.gain.value = Math.pow(10, fx.gainDb / 20);

    const panner = ctx.createStereoPanner();
    panner.pan.value = fx.pan;

    // Connect serial core chain
    sourceNode.connect(hpf);
    hpf.connect(lpf);
    lpf.connect(subbass);
    subbass.connect(eqLow);
    eqLow.connect(eqMid);
    eqMid.connect(eqHigh);
    eqHigh.connect(treble);
    treble.connect(comp);
    comp.connect(tremoloGain);
    tremoloGain.connect(autoPanner);
    autoPanner.connect(panner);
    panner.connect(masterGain);

    // Dry path
    masterGain.connect(destinationNode);

    // 6. Overdrive / Saturation send
    const shaper = ctx.createWaveShaper();
    shaper.curve = makeDriveCurve(45);
    shaper.oversample = '2x';
    const driveWet = ctx.createGain();
    driveWet.gain.value = (fx.driveMix || 0) * 0.65;
    masterGain.connect(shaper);
    shaper.connect(driveWet);
    driveWet.connect(destinationNode);

    // 7. Chorus send
    const chorusDelay = ctx.createDelay(0.1);
    chorusDelay.delayTime.value = 0.018;
    const chorusLfo = ctx.createOscillator();
    chorusLfo.frequency.value = 1.2;
    const chorusDepth = ctx.createGain();
    chorusDepth.gain.value = 0.004;
    chorusLfo.connect(chorusDepth);
    chorusDepth.connect(chorusDelay.delayTime);
    chorusLfo.start(0);
    const chorusWet = ctx.createGain();
    chorusWet.gain.value = fx.chorusMix || 0;
    masterGain.connect(chorusDelay);
    chorusDelay.connect(chorusWet);
    chorusWet.connect(destinationNode);

    // 8. Delay (Echo) send
    const delayNode = ctx.createDelay(2.0);
    delayNode.delayTime.value = fx.delayTimeMs / 1000;
    const delayFeedback = ctx.createGain();
    delayFeedback.gain.value = 0.35;
    const delayWet = ctx.createGain();
    delayWet.gain.value = fx.delayMix;

    masterGain.connect(delayNode);
    delayNode.connect(delayFeedback);
    delayFeedback.connect(delayNode);
    delayNode.connect(delayWet);
    delayWet.connect(destinationNode);

    // 9. Convolution Reverb send
    const reverbWet = ctx.createGain();
    reverbWet.gain.value = fx.reverbMix;
    let convolver = null;
    if (impulseBuffer) {
      convolver = ctx.createConvolver();
      convolver.buffer = impulseBuffer;
      masterGain.connect(convolver);
      convolver.connect(reverbWet);
      reverbWet.connect(destinationNode);
    }

    return {
      hpf, lpf, subbass, eqLow, eqMid, eqHigh, treble,
      comp, panner, masterGain,
      tremoloDepth, autopanDepth, driveWet, chorusWet,
      delayNode, delayWet, reverbWet
    };
  }

  /**
   * Render DSP effects permanently into a new AudioBuffer using OfflineAudioContext
   */
  async function renderEffectsOffline(audioBuffer, fx) {
    const rate = fx.speed || 1;
    const tailSec = (fx.reverbMix > 0 || fx.delayMix > 0) ? 1.2 : 0;
    const outLength = Math.max(1, Math.ceil((audioBuffer.duration / rate + tailSec) * audioBuffer.sampleRate));

    const offline = new OfflineAudioContext(
      audioBuffer.numberOfChannels,
      outLength,
      audioBuffer.sampleRate
    );

    const src = offline.createBufferSource();
    src.buffer = audioBuffer;
    src.playbackRate.value = rate;

    const impulse = createImpulseResponse(offline, 1.6, 2.6);
    buildEffectsGraph(offline, src, offline.destination, fx, impulse);
    src.start(0);
    return await offline.startRendering();
  }

  return {
    cloneBuffer,
    sliceBuffer,
    deleteSelection,
    insertBuffer,
    silenceSelection,
    fadeSelection,
    reverseBuffer,
    normalizeBuffer,
    trimSilenceEdges,
    createImpulseResponse,
    makeDriveCurve,
    buildEffectsGraph,
    renderEffectsOffline
  };
})();
