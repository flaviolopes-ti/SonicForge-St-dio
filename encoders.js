/**
 * encoders.js — Pure JavaScript Audio Resampler & Encoders (Zero external dependencies)
 * Supports: WAV (16/24/32f), FLAC (16/24-bit), AIFF (16/24-bit), RAW PCM, WebM/Opus
 */
window.AudioEncoders = (function () {
  'use strict';

  /**
   * Resample and/or remix channels using OfflineAudioContext
   */
  async function resampleAndMix(audioBuffer, targetSampleRate, targetChannels) {
    const sr = targetSampleRate || audioBuffer.sampleRate;
    const ch = targetChannels || audioBuffer.numberOfChannels;

    if (sr === audioBuffer.sampleRate && ch === audioBuffer.numberOfChannels) {
      return audioBuffer;
    }

    const targetLength = Math.max(1, Math.ceil(audioBuffer.duration * sr));
    const offline = new OfflineAudioContext(ch, targetLength, sr);
    const src = offline.createBufferSource();
    src.buffer = audioBuffer;
    src.connect(offline.destination);
    src.start(0);
    return await offline.startRendering();
  }

  function clamp(val) {
    return val < -1 ? -1 : val > 1 ? 1 : val;
  }

  function writeString(view, offset, str) {
    for (let i = 0; i < str.length; i++) {
      view.setUint8(offset + i, str.charCodeAt(i));
    }
  }

  /**
   * Encode AudioBuffer to WAV (16-bit PCM, 24-bit PCM, or 32-bit IEEE Float)
   */
  function encodeWAV(audioBuffer, bitDepth = 16) {
    const numChannels = audioBuffer.numberOfChannels;
    const sampleRate = audioBuffer.sampleRate;
    const numSamples = audioBuffer.length;
    const isFloat = bitDepth === 32;
    const bytesPerSample = bitDepth / 8;
    const blockAlign = numChannels * bytesPerSample;
    const byteRate = sampleRate * blockAlign;
    const dataSize = numSamples * blockAlign;

    const buffer = new ArrayBuffer(44 + dataSize);
    const view = new DataView(buffer);

    writeString(view, 0, 'RIFF');
    view.setUint32(4, 36 + dataSize, true);
    writeString(view, 8, 'WAVE');
    writeString(view, 12, 'fmt ');
    view.setUint32(16, 16, true); // PCM chunk size
    view.setUint16(20, isFloat ? 3 : 1, true); // 3 = IEEE Float, 1 = PCM
    view.setUint16(22, numChannels, true);
    view.setUint32(24, sampleRate, true);
    view.setUint32(28, byteRate, true);
    view.setUint16(32, blockAlign, true);
    view.setUint16(34, bitDepth, true);
    writeString(view, 36, 'data');
    view.setUint32(40, dataSize, true);

    const channels = [];
    for (let c = 0; c < numChannels; c++) {
      channels.push(audioBuffer.getChannelData(c));
    }

    let offset = 44;
    if (bitDepth === 16) {
      for (let i = 0; i < numSamples; i++) {
        for (let c = 0; c < numChannels; c++) {
          const s = clamp(channels[c][i]);
          view.setInt16(offset, s < 0 ? s * 0x8000 : s * 0x7FFF, true);
          offset += 2;
        }
      }
    } else if (bitDepth === 24) {
      for (let i = 0; i < numSamples; i++) {
        for (let c = 0; c < numChannels; c++) {
          const s = clamp(channels[c][i]);
          const val = Math.round(s < 0 ? s * 0x800000 : s * 0x7FFFFF);
          view.setUint8(offset, val & 0xFF);
          view.setUint8(offset + 1, (val >> 8) & 0xFF);
          view.setUint8(offset + 2, (val >> 16) & 0xFF);
          offset += 3;
        }
      }
    } else {
      for (let i = 0; i < numSamples; i++) {
        for (let c = 0; c < numChannels; c++) {
          view.setFloat32(offset, channels[c][i], true);
          offset += 4;
        }
      }
    }

    return new Blob([buffer], { type: 'audio/wav' });
  }

  /**
   * Write 80-bit IEEE 754 extended float (for AIFF sample rate)
   */
  function writeExtended80(view, offset, value) {
    if (value === 0) {
      for (let i = 0; i < 10; i++) view.setUint8(offset + i, 0);
      return;
    }
    const sign = value < 0 ? 0x8000 : 0;
    let absVal = Math.abs(value);
    const exp = Math.floor(Math.log2(absVal));
    const mantissa = absVal / Math.pow(2, exp);
    const biasedExp = exp + 16383;

    view.setUint16(offset, sign | biasedExp, false);
    const hi = Math.floor(mantissa * 0x80000000);
    const lo = Math.floor((mantissa * 0x80000000 - hi) * 0x100000000);
    view.setUint32(offset + 2, hi >>> 0, false);
    view.setUint32(offset + 6, lo >>> 0, false);
  }

  /**
   * Encode AudioBuffer to AIFF (16-bit or 24-bit Big-Endian PCM)
   */
  function encodeAIFF(audioBuffer, bitDepth = 16) {
    const bps = bitDepth === 24 ? 24 : 16;
    const numChannels = audioBuffer.numberOfChannels;
    const sampleRate = audioBuffer.sampleRate;
    const numSamples = audioBuffer.length;
    const bytesPerSample = bps / 8;
    const soundDataSize = numSamples * numChannels * bytesPerSample;
    const ssndChunkSize = 8 + soundDataSize;
    const totalSize = 4 + (8 + 18) + (8 + ssndChunkSize);

    const buffer = new ArrayBuffer(8 + totalSize);
    const view = new DataView(buffer);

    writeString(view, 0, 'FORM');
    view.setUint32(4, totalSize, false);
    writeString(view, 8, 'AIFF');

    // COMM chunk
    writeString(view, 12, 'COMM');
    view.setUint32(16, 18, false);
    view.setInt16(20, numChannels, false);
    view.setUint32(22, numSamples, false);
    view.setInt16(26, bps, false);
    writeExtended80(view, 28, sampleRate);

    // SSND chunk
    writeString(view, 38, 'SSND');
    view.setUint32(42, ssndChunkSize, false);
    view.setUint32(46, 0, false); // offset
    view.setUint32(50, 0, false); // blockSize

    const channels = [];
    for (let c = 0; c < numChannels; c++) {
      channels.push(audioBuffer.getChannelData(c));
    }

    let offset = 54;
    if (bps === 16) {
      for (let i = 0; i < numSamples; i++) {
        for (let c = 0; c < numChannels; c++) {
          const s = clamp(channels[c][i]);
          view.setInt16(offset, s < 0 ? s * 0x8000 : s * 0x7FFF, false);
          offset += 2;
        }
      }
    } else {
      for (let i = 0; i < numSamples; i++) {
        for (let c = 0; c < numChannels; c++) {
          const s = clamp(channels[c][i]);
          const val = Math.round(s < 0 ? s * 0x800000 : s * 0x7FFFFF);
          view.setUint8(offset, (val >> 16) & 0xFF);
          view.setUint8(offset + 1, (val >> 8) & 0xFF);
          view.setUint8(offset + 2, val & 0xFF);
          offset += 3;
        }
      }
    }

    return new Blob([buffer], { type: 'audio/aiff' });
  }

  /**
   * CRC-8 (poly 0x07) & CRC-16 (poly 0x8005) tables for FLAC framing
   */
  const CRC8_TABLE = new Uint8Array(256);
  const CRC16_TABLE = new Uint16Array(256);
  (function initCRCs() {
    for (let i = 0; i < 256; i++) {
      let c8 = i;
      let c16 = i << 8;
      for (let b = 0; b < 8; b++) {
        c8 = (c8 & 0x80) ? ((c8 << 1) ^ 0x07) : (c8 << 1);
        c16 = (c16 & 0x8000) ? ((c16 << 1) ^ 0x8005) : (c16 << 1);
      }
      CRC8_TABLE[i] = c8 & 0xFF;
      CRC16_TABLE[i] = c16 & 0xFFFF;
    }
  })();

  function crc8(bytes, start, end) {
    let crc = 0;
    for (let i = start; i < end; i++) {
      crc = CRC8_TABLE[crc ^ bytes[i]];
    }
    return crc;
  }

  function crc16(bytes, start, end) {
    let crc = 0;
    for (let i = start; i < end; i++) {
      crc = ((crc << 8) ^ CRC16_TABLE[((crc >> 8) ^ bytes[i]) & 0xFF]) & 0xFFFF;
    }
    return crc;
  }

  function encodeUtf8Number(n) {
    if (n < 0x80) return [n];
    const bytes = [];
    let len = 0;
    if (n < 0x800) len = 2;
    else if (n < 0x10000) len = 3;
    else if (n < 0x200000) len = 4;
    else if (n < 0x4000000) len = 5;
    else len = 6;

    for (let i = len - 1; i > 0; i--) {
      bytes[i] = 0x80 | (n & 0x3F);
      n = Math.floor(n / 64);
    }
    const mask = (0xFF << (8 - len)) & 0xFF;
    bytes[0] = mask | n;
    return bytes;
  }

  /**
   * Encode AudioBuffer to spec-compliant FLAC (16-bit or 24-bit lossless)
   */
  function encodeFLAC(audioBuffer, bitDepth = 16) {
    const bps = bitDepth === 24 ? 24 : 16;
    const bytesPerSample = bps / 8;
    const numChannels = Math.min(2, audioBuffer.numberOfChannels);
    const sampleRate = audioBuffer.sampleRate;
    const totalSamples = audioBuffer.length;
    const blockSize = 4096;

    const channels = [];
    for (let c = 0; c < numChannels; c++) {
      channels.push(audioBuffer.getChannelData(c));
    }

    const chunks = [];

    // 1. fLaC marker + STREAMINFO (4 + 4 + 34 = 42 bytes)
    const header = new Uint8Array(42);
    header[0] = 0x66; header[1] = 0x4C; header[2] = 0x61; header[3] = 0x43; // "fLaC"
    header[4] = 0x80; // Last metadata block = 1, type = 0 (STREAMINFO)
    header[5] = 0x00; header[6] = 0x00; header[7] = 34; // length = 34

    // minBlockSize, maxBlockSize
    header[8] = (blockSize >> 8) & 0xFF; header[9] = blockSize & 0xFF;
    header[10] = (blockSize >> 8) & 0xFF; header[11] = blockSize & 0xFF;
    // minFrameSize (0), maxFrameSize (0) -> bytes 12..17 are 0

    // Sample rate (20 bits), channels-1 (3 bits), bps-1 (5 bits), totalSamples (36 bits)
    header[18] = (sampleRate >> 12) & 0xFF;
    header[19] = (sampleRate >> 4) & 0xFF;
    header[20] = ((sampleRate & 0x0F) << 4) | (((numChannels - 1) & 0x07) << 1) | (((bps - 1) >> 4) & 0x01);
    header[21] = (((bps - 1) & 0x0F) << 4) | (Math.floor(totalSamples / 0x100000000) & 0x0F);
    header[22] = (totalSamples >>> 24) & 0xFF;
    header[23] = (totalSamples >>> 16) & 0xFF;
    header[24] = (totalSamples >>> 8) & 0xFF;
    header[25] = totalSamples & 0xFF;
    // bytes 26..41 = MD5 (zeros)
    chunks.push(header);

    // 2. Encode frames
    let frameIndex = 0;
    for (let start = 0; start < totalSamples; start += blockSize) {
      const curBlock = Math.min(blockSize, totalSamples - start);
      const utf8FrameNum = encodeUtf8Number(frameIndex++);
      const isStandard4096 = curBlock === 4096;

      // Max frame size: header (~12) + subframes (numChannels * (1 + curBlock * bytesPerSample)) + crc16 (2)
      const frameBuf = new Uint8Array(16 + numChannels * (1 + curBlock * bytesPerSample) + 2);
      let pos = 0;

      // Sync code 0xFFF8 (fixed blocksize)
      frameBuf[pos++] = 0xFF;
      frameBuf[pos++] = 0xF8;
      // Blocksize code (0xC0 = 4096, 0x70 = 16-bit (blocksize-1)) | Sample rate code (0 = from STREAMINFO)
      frameBuf[pos++] = isStandard4096 ? 0xC0 : 0x70;
      // Channel assignment: 0x00 (mono) or 0x10 (stereo L/R) | sample size code (0 = from STREAMINFO)
      frameBuf[pos++] = numChannels === 2 ? 0x10 : 0x00;

      for (let i = 0; i < utf8FrameNum.length; i++) {
        frameBuf[pos++] = utf8FrameNum[i];
      }

      if (!isStandard4096) {
        const bsMinus1 = curBlock - 1;
        frameBuf[pos++] = (bsMinus1 >> 8) & 0xFF;
        frameBuf[pos++] = bsMinus1 & 0xFF;
      }

      // Header CRC-8
      frameBuf[pos] = crc8(frameBuf, 0, pos);
      pos++;

      // Subframes
      for (let c = 0; c < numChannels; c++) {
        const chData = channels[c];

        // Check if block is constant (e.g., silence)
        let firstSample = Math.round(
          clamp(chData[start]) * (bps === 16 ? (chData[start] < 0 ? 0x8000 : 0x7FFF) : (chData[start] < 0 ? 0x800000 : 0x7FFFFF))
        );
        let isConstant = true;
        for (let i = 1; i < curBlock; i++) {
          const v = chData[start + i];
          const s = Math.round(clamp(v) * (bps === 16 ? (v < 0 ? 0x8000 : 0x7FFF) : (v < 0 ? 0x800000 : 0x7FFFFF)));
          if (s !== firstSample) {
            isConstant = false;
            break;
          }
        }

        if (isConstant) {
          frameBuf[pos++] = 0x00; // Subframe type: CONSTANT
          if (bps === 16) {
            frameBuf[pos++] = (firstSample >> 8) & 0xFF;
            frameBuf[pos++] = firstSample & 0xFF;
          } else {
            frameBuf[pos++] = (firstSample >> 16) & 0xFF;
            frameBuf[pos++] = (firstSample >> 8) & 0xFF;
            frameBuf[pos++] = firstSample & 0xFF;
          }
        } else {
          frameBuf[pos++] = 0x02; // Subframe type: VERBATIM (0 << 7 | 1 << 1 | 0)
          if (bps === 16) {
            for (let i = 0; i < curBlock; i++) {
              const v = clamp(chData[start + i]);
              const s = Math.round(v < 0 ? v * 0x8000 : v * 0x7FFF);
              frameBuf[pos++] = (s >> 8) & 0xFF;
              frameBuf[pos++] = s & 0xFF;
            }
          } else {
            for (let i = 0; i < curBlock; i++) {
              const v = clamp(chData[start + i]);
              const s = Math.round(v < 0 ? v * 0x800000 : v * 0x7FFFFF);
              frameBuf[pos++] = (s >> 16) & 0xFF;
              frameBuf[pos++] = (s >> 8) & 0xFF;
              frameBuf[pos++] = s & 0xFF;
            }
          }
        }
      }

      // Frame CRC-16
      const fCrc = crc16(frameBuf, 0, pos);
      frameBuf[pos++] = (fCrc >> 8) & 0xFF;
      frameBuf[pos++] = fCrc & 0xFF;

      chunks.push(frameBuf.subarray(0, pos));
    }

    return new Blob(chunks, { type: 'audio/flac' });
  }

  /**
   * Encode AudioBuffer to RAW PCM (16-bit or 32-bit Float Little-Endian)
   */
  function encodeRAW(audioBuffer, bitDepth = 16) {
    const numChannels = audioBuffer.numberOfChannels;
    const numSamples = audioBuffer.length;
    const bytesPerSample = bitDepth === 32 ? 4 : 2;
    const buffer = new ArrayBuffer(numSamples * numChannels * bytesPerSample);
    const view = new DataView(buffer);

    const channels = [];
    for (let c = 0; c < numChannels; c++) {
      channels.push(audioBuffer.getChannelData(c));
    }

    let offset = 0;
    if (bitDepth === 32) {
      for (let i = 0; i < numSamples; i++) {
        for (let c = 0; c < numChannels; c++) {
          view.setFloat32(offset, channels[c][i], true);
          offset += 4;
        }
      }
    } else {
      for (let i = 0; i < numSamples; i++) {
        for (let c = 0; c < numChannels; c++) {
          const s = clamp(channels[c][i]);
          view.setInt16(offset, s < 0 ? s * 0x8000 : s * 0x7FFF, true);
          offset += 2;
        }
      }
    }

    return new Blob([buffer], { type: 'application/octet-stream' });
  }

  /**
   * Encode AudioBuffer to MP3 (MPEG-1 Layer III) via bundled lamejs
   */
  async function encodeMP3(audioBuffer, kbps = 192) {
    if (!window.lamejs || !window.lamejs.Mp3Encoder) {
      throw new Error('Codificador MP3 (lame.min.js) não encontrado.');
    }

    const validRates = [8000, 11025, 12000, 16000, 22050, 24000, 32000, 44100, 48000];
    let buf = audioBuffer;
    if (!validRates.includes(buf.sampleRate)) {
      const targetSr = buf.sampleRate > 48000 ? 48000 : 44100;
      buf = await resampleAndMix(buf, targetSr, Math.min(2, buf.numberOfChannels));
    }

    const numChannels = Math.min(2, buf.numberOfChannels);
    const sampleRate = buf.sampleRate;
    const mp3enc = new window.lamejs.Mp3Encoder(numChannels, sampleRate, kbps);

    const floatToInt16 = (f32) => {
      const out = new Int16Array(f32.length);
      for (let i = 0; i < f32.length; i++) {
        const s = clamp(f32[i]);
        out[i] = s < 0 ? s * 0x8000 : s * 0x7FFF;
      }
      return out;
    };

    const left = floatToInt16(buf.getChannelData(0));
    const right = numChannels === 2 ? floatToInt16(buf.getChannelData(1)) : null;

    const mp3Data = [];
    const blockSize = 1152;
    for (let i = 0; i < left.length; i += blockSize) {
      const lChunk = left.subarray(i, i + blockSize);
      const mp3buf = right
        ? mp3enc.encodeBuffer(lChunk, right.subarray(i, i + blockSize))
        : mp3enc.encodeBuffer(lChunk);
      if (mp3buf.length > 0) mp3Data.push(mp3buf);
    }

    const end = mp3enc.flush();
    if (end.length > 0) mp3Data.push(end);

    return new Blob(mp3Data, { type: 'audio/mpeg' });
  }

  /**
   * Encode AudioBuffer to Sun/NeXT .AU (16-bit, 24-bit PCM or 32-bit Float)
   */
  function encodeAU(audioBuffer, bitDepth = 16) {
    const numChannels = audioBuffer.numberOfChannels;
    const sampleRate = audioBuffer.sampleRate;
    const numSamples = audioBuffer.length;
    const bytesPerSample = bitDepth / 8;
    const dataSize = numSamples * numChannels * bytesPerSample;
    const encoding = bitDepth === 32 ? 6 : (bitDepth === 24 ? 4 : 3);

    const buffer = new ArrayBuffer(24 + dataSize);
    const view = new DataView(buffer);

    writeString(view, 0, '.snd');
    view.setUint32(4, 24, false); // header size
    view.setUint32(8, dataSize, false);
    view.setUint32(12, encoding, false);
    view.setUint32(16, sampleRate, false);
    view.setUint32(20, numChannels, false);

    const channels = [];
    for (let c = 0; c < numChannels; c++) channels.push(audioBuffer.getChannelData(c));

    let offset = 24;
    if (bitDepth === 16) {
      for (let i = 0; i < numSamples; i++) {
        for (let c = 0; c < numChannels; c++) {
          const s = clamp(channels[c][i]);
          view.setInt16(offset, s < 0 ? s * 0x8000 : s * 0x7FFF, false);
          offset += 2;
        }
      }
    } else if (bitDepth === 24) {
      for (let i = 0; i < numSamples; i++) {
        for (let c = 0; c < numChannels; c++) {
          const s = clamp(channels[c][i]);
          const val = Math.round(s < 0 ? s * 0x800000 : s * 0x7FFFFF);
          view.setUint8(offset, (val >> 16) & 0xFF);
          view.setUint8(offset + 1, (val >> 8) & 0xFF);
          view.setUint8(offset + 2, val & 0xFF);
          offset += 3;
        }
      }
    } else {
      for (let i = 0; i < numSamples; i++) {
        for (let c = 0; c < numChannels; c++) {
          view.setFloat32(offset, channels[c][i], false);
          offset += 4;
        }
      }
    }

    return new Blob([buffer], { type: 'audio/basic' });
  }

  /**
   * Encode linear 16-bit sample to 8-bit G.711 u-law
   */
  function linearToMuLaw(sample) {
    const BIAS = 0x84;
    const CLIP = 32635;
    let sign = (sample >> 8) & 0x80;
    if (sign !== 0) sample = -sample;
    if (sample > CLIP) sample = CLIP;
    sample += BIAS;

    let exponent = 7;
    for (let expMask = 0x4000; (sample & expMask) === 0 && exponent > 0; exponent--, expMask >>= 1) {}
    const mantissa = (sample >> (exponent + 3)) & 0x0F;
    return (~(sign | (exponent << 4) | mantissa)) & 0xFF;
  }

  /**
   * Encode AudioBuffer to G.711 u-law WAV (Telephony / VoIP)
   */
  function encodeMuLawWAV(audioBuffer) {
    const numChannels = audioBuffer.numberOfChannels;
    const sampleRate = audioBuffer.sampleRate;
    const numSamples = audioBuffer.length;
    const dataSize = numSamples * numChannels;

    const buffer = new ArrayBuffer(44 + dataSize);
    const view = new DataView(buffer);

    writeString(view, 0, 'RIFF');
    view.setUint32(4, 36 + dataSize, true);
    writeString(view, 8, 'WAVE');
    writeString(view, 12, 'fmt ');
    view.setUint32(16, 16, true);
    view.setUint16(20, 7, true); // 7 = ITU G.711 u-law
    view.setUint16(22, numChannels, true);
    view.setUint32(24, sampleRate, true);
    view.setUint32(28, sampleRate * numChannels, true);
    view.setUint16(32, numChannels, true);
    view.setUint16(34, 8, true);
    writeString(view, 36, 'data');
    view.setUint32(40, dataSize, true);

    const channels = [];
    for (let c = 0; c < numChannels; c++) channels.push(audioBuffer.getChannelData(c));

    let offset = 44;
    for (let i = 0; i < numSamples; i++) {
      for (let c = 0; c < numChannels; c++) {
        const s = clamp(channels[c][i]);
        const pcm16 = Math.round(s < 0 ? s * 0x8000 : s * 0x7FFF);
        view.setUint8(offset++, linearToMuLaw(pcm16));
      }
    }

    return new Blob([buffer], { type: 'audio/wav' });
  }

  /**
   * Encode AudioBuffer to OGG/WebM Opus via MediaRecorder (browser-native)
   */
  function encodeOpusStream(audioBuffer, preferredFormat = 'webm') {
    return new Promise((resolve, reject) => {
      const candidates = preferredFormat === 'ogg'
        ? ['audio/ogg;codecs=opus', 'audio/ogg']
        : ['audio/webm;codecs=opus', 'audio/webm'];

      const mimeType = candidates.find(t => typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported(t));
      if (!mimeType) {
        reject(new Error(`Seu navegador não suporta codificação ${preferredFormat.toUpperCase()} Opus nativa. Use MP3, WAV, FLAC ou WebM.`));
        return;
      }

      const ctx = new AudioContext({ sampleRate: audioBuffer.sampleRate });
      const dest = ctx.createMediaStreamDestination();
      const src = ctx.createBufferSource();
      src.buffer = audioBuffer;
      src.connect(dest);

      const recorder = new MediaRecorder(dest.stream, { mimeType, audioBitsPerSecond: 192000 });
      const parts = [];

      recorder.ondataavailable = (e) => {
        if (e.data && e.data.size > 0) parts.push(e.data);
      };

      recorder.onstop = () => {
        ctx.close();
        resolve(new Blob(parts, { type: mimeType }));
      };

      recorder.onerror = (err) => {
        ctx.close();
        reject(err.error || new Error('Falha na codificação Opus.'));
      };

      recorder.start();
      src.start(0);
      src.onended = () => {
        setTimeout(() => {
          if (recorder.state !== 'inactive') recorder.stop();
        }, 120);
      };
    });
  }

  /**
   * Main export entry point
   */
  async function exportAudio(audioBuffer, options) {
    const { format, bitDepth, bitrate, sampleRate, channels } = options;
    const processed = await resampleAndMix(audioBuffer, sampleRate, channels);

    switch (format) {
      case 'mp3':
        return { blob: await encodeMP3(processed, bitrate || 192), ext: 'mp3' };
      case 'wav':
        return { blob: encodeWAV(processed, bitDepth), ext: 'wav' };
      case 'flac':
        return { blob: encodeFLAC(processed, bitDepth === 32 ? 24 : bitDepth), ext: 'flac' };
      case 'aiff':
        return { blob: encodeAIFF(processed, bitDepth === 32 ? 24 : bitDepth), ext: 'aiff' };
      case 'au':
        return { blob: encodeAU(processed, bitDepth), ext: 'au' };
      case 'ulaw':
        return { blob: encodeMuLawWAV(processed), ext: 'wav' };
      case 'raw':
        return { blob: encodeRAW(processed, bitDepth === 32 ? 32 : 16), ext: 'pcm' };
      case 'ogg':
        return { blob: await encodeOpusStream(processed, 'ogg'), ext: 'ogg' };
      case 'webm':
        return { blob: await encodeOpusStream(processed, 'webm'), ext: 'webm' };
      default:
        throw new Error('Formato não suportado: ' + format);
    }
  }

  return {
    resampleAndMix,
    encodeMP3,
    encodeWAV,
    encodeAIFF,
    encodeFLAC,
    encodeAU,
    encodeMuLawWAV,
    encodeRAW,
    encodeOpusStream,
    exportAudio
  };
})();
