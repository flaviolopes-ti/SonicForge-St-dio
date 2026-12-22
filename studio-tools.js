/* =========================================================================
   SonicForge PRO 3.1 — Studio Tools Suite
   1. Extração de Áudio de Vídeos (Offline via Web Audio + AudioEncoders)
   2. Editor de Metadados / Tags ID3v2.3 + Capa de Álbum (APIC)
   3. Remoção de Ruídos Seletiva & Remoção Inteligente (Smart Auto-Denoise)
   ========================================================================= */
window.StudioTools = (() => {
  'use strict';

  const $ = (id) => document.getElementById(id);

  let videoFile = null;
  let videoAudioBuf = null;
  let id3File = null;
  let id3CoverBytes = null;
  let id3CoverMime = 'image/jpeg';
  let denoiseFile = null;
  let denoiseOrigBuf = null;
  let denoiseCleanBuf = null;
  let previewSrc = null;
  let previewCtx = null;

  function showToast(msg) {
    const t = $('toast');
    if (!t) return;
    t.textContent = msg;
    t.classList.remove('hidden');
    clearTimeout(showToast._timer);
    showToast._timer = setTimeout(() => t.classList.add('hidden'), 3200);
  }

  function downloadBlob(blob, filename) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
  }

  function getAudioCtx() {
    if (!previewCtx) {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      previewCtx = new Ctx();
    }
    if (previewCtx.state === 'suspended') previewCtx.resume().catch(() => {});
    return previewCtx;
  }

  function stopPreview() {
    if (previewSrc) {
      try { previewSrc.stop(); } catch (_) {}
      previewSrc = null;
    }
  }

  async function decodeFileToAudioBuffer(file) {
    const ab = await file.arrayBuffer();
    const ctx = getAudioCtx();
    return await ctx.decodeAudioData(ab.slice(0));
  }

  async function encodeAudioBuffer(audioBuf, format, bitrate) {
    const enc = window.AudioEncoders;
    if (!enc) throw new Error('Motor de codificação não carregado.');
    const fmt = String(format || 'mp3').toLowerCase();
    if (fmt === 'mp3') return { blob: await enc.encodeMP3(audioBuf, Number(bitrate) || 192), ext: 'mp3' };
    if (fmt === 'wav') return { blob: enc.encodeWAV(audioBuf, 16), ext: 'wav' };
    if (fmt === 'flac') return { blob: enc.encodeFLAC(audioBuf, 16), ext: 'flac' };
    if (fmt === 'aiff') return { blob: enc.encodeAIFF(audioBuf, 16), ext: 'aiff' };
    if (fmt === 'ogg') return { blob: await enc.encodeOpusStream(audioBuf, 'ogg'), ext: 'ogg' };
    return { blob: await enc.encodeOpusStream(audioBuf, 'webm'), ext: 'webm' };
  }

  // =========================================================================
  // 1) VIDEO TO AUDIO EXTRACTOR
  // =========================================================================
  async function handleVideoSelect(file) {
    if (!file) return;
    videoFile = file;
    videoAudioBuf = null;
    const status = $('stVidStatus');
    const meta = $('stVidMeta');
    const btnExt = $('stVidExtractBtn');
    const btnPl = $('stVidSendPlaylistBtn');
    if (status) status.textContent = 'Decodificando trilha de áudio do vídeo...';
    if (btnExt) btnExt.disabled = true;
    if (btnPl) btnPl.disabled = true;

    try {
      videoAudioBuf = await decodeFileToAudioBuffer(file);
      const mins = Math.floor(videoAudioBuf.duration / 60);
      const secs = Math.floor(videoAudioBuf.duration % 60).toString().padStart(2, '0');
      if (meta) {
        meta.textContent = `${file.name} • ${mins}:${secs} • ${videoAudioBuf.sampleRate} Hz • ${videoAudioBuf.numberOfChannels === 1 ? 'Mono' : 'Estéreo'}`;
      }
      if (status) status.textContent = 'Áudio do vídeo pronto para extração!';
      if (btnExt) btnExt.disabled = false;
      if (btnPl) btnPl.disabled = false;
    } catch (err) {
      if (status) status.textContent = 'Não foi possível extrair áudio deste formato de vídeo no navegador.';
      if (meta) meta.textContent = 'Dica: tente MP4 (H.264/AAC), WebM ou MOV.';
      showToast('Erro ao ler trilha de áudio do vídeo.');
    }
  }

  async function runVideoExtract(sendToPlaylist) {
    if (!videoAudioBuf || !videoFile) return;
    const fmt = $('stVidFormat')?.value || 'mp3';
    const br = $('stVidBitrate')?.value || '192';
    const status = $('stVidStatus');
    const btnExt = $('stVidExtractBtn');
    const btnPl = $('stVidSendPlaylistBtn');
    if (btnExt) btnExt.disabled = true;
    if (btnPl) btnPl.disabled = true;
    if (status) status.textContent = `Extraindo e convertendo para ${fmt.toUpperCase()}...`;

    try {
      const { blob, ext } = await encodeAudioBuffer(videoAudioBuf, fmt, br);
      const baseName = videoFile.name.replace(/\.[^/.]+$/, '');
      const outName = `${baseName}_audio.${ext}`;
      if (sendToPlaylist && window.MusicPlayer && window.MusicPlayer.addToActivePlaylist) {
        const outFile = new File([blob], outName, { type: blob.type || 'audio/mpeg' });
        await window.MusicPlayer.addToActivePlaylist([outFile]);
        if (status) status.textContent = `Enviado para a playlist: ${outName}`;
        showToast(`Áudio extraído e enviado à playlist: ${outName}`);
      } else {
        downloadBlob(blob, outName);
        if (status) status.textContent = `Salvo com sucesso: ${outName}`;
        showToast(`Áudio extraído: ${outName}`);
      }
    } catch (err) {
      if (status) status.textContent = `Erro na extração: ${err?.message || err}`;
      showToast('Falha ao extrair áudio.');
    } finally {
      if (btnExt) btnExt.disabled = false;
      if (btnPl) btnPl.disabled = false;
    }
  }

  // =========================================================================
  // 2) ID3v2.3 METADATA TAG EDITOR + COVER ART (APIC)
  // =========================================================================
  function readSynchsafe(b, off) {
    return ((b[off] & 0x7f) << 21) | ((b[off + 1] & 0x7f) << 14) | ((b[off + 2] & 0x7f) << 7) | (b[off + 3] & 0x7f);
  }
  function writeSynchsafe(n) {
    return [(n >> 21) & 0x7f, (n >> 14) & 0x7f, (n >> 7) & 0x7f, n & 0x7f];
  }
  function readU32BE(b, off) {
    return ((b[off] << 24) >>> 0) + (b[off + 1] << 16) + (b[off + 2] << 8) + b[off + 3];
  }
  function writeU32BE(n) {
    return [(n >>> 24) & 0xff, (n >>> 16) & 0xff, (n >>> 8) & 0xff, n & 0xff];
  }

  function decodeTextFrame(frame) {
    if (!frame || frame.length < 2) return '';
    const enc = frame[0];
    const data = frame.subarray(1);
    try {
      if (enc === 1 || enc === 2) {
        return new TextDecoder(enc === 1 ? 'utf-16' : 'utf-16be').decode(data).replace(/\0+$/g, '').trim();
      }
      if (enc === 3) {
        return new TextDecoder('utf-8').decode(data).replace(/\0+$/g, '').trim();
      }
      return new TextDecoder('iso-8859-1').decode(data).replace(/\0+$/g, '').trim();
    } catch (_) {
      return '';
    }
  }

  function encodeUtf16LeWithBom(str) {
    const out = new Uint8Array(2 + str.length * 2);
    out[0] = 0xff; out[1] = 0xfe; // BOM LE
    for (let i = 0; i < str.length; i++) {
      const code = str.charCodeAt(i);
      out[2 + i * 2] = code & 0xff;
      out[3 + i * 2] = (code >> 8) & 0xff;
    }
    return out;
  }

  function buildId3TextFrame(id, value) {
    if (!value) return null;
    const textBytes = encodeUtf16LeWithBom(String(value));
    const payload = new Uint8Array(1 + textBytes.length);
    payload[0] = 1; // UTF-16 with BOM (best compatibility in Windows/Android/Web)
    payload.set(textBytes, 1);

    const frame = new Uint8Array(10 + payload.length);
    for (let i = 0; i < 4; i++) frame[i] = id.charCodeAt(i);
    frame.set(writeU32BE(payload.length), 4);
    frame[8] = 0; frame[9] = 0;
    frame.set(payload, 10);
    return frame;
  }

  function buildId3ApicFrame(imgBytes, mime) {
    if (!imgBytes || !imgBytes.length) return null;
    const mimeStr = mime || 'image/jpeg';
    const mimeBytes = new TextEncoder().encode(mimeStr);
    // [enc=0][mime][0x00][picType=3 Front Cover][desc=0x00][imgBytes]
    const payloadLen = 1 + mimeBytes.length + 1 + 1 + 1 + imgBytes.length;
    const payload = new Uint8Array(payloadLen);
    let p = 0;
    payload[p++] = 0; // ISO-8859-1
    payload.set(mimeBytes, p); p += mimeBytes.length;
    payload[p++] = 0; // mime null terminator
    payload[p++] = 3; // Cover (front)
    payload[p++] = 0; // empty description terminator
    payload.set(imgBytes, p);

    const frame = new Uint8Array(10 + payload.length);
    frame[0] = 65; frame[1] = 80; frame[2] = 73; frame[3] = 67; // APIC
    frame.set(writeU32BE(payload.length), 4);
    frame[8] = 0; frame[9] = 0;
    frame.set(payload, 10);
    return frame;
  }

  function parseId3Tags(arrayBuffer) {
    const b = new Uint8Array(arrayBuffer);
    const out = { title: '', artist: '', album: '', genre: '', year: '', coverBytes: null, coverMime: 'image/jpeg', audioOffset: 0 };
    if (b.length < 10 || b[0] !== 0x49 || b[1] !== 0x44 || b[2] !== 0x33) return out;
    const ver = b[3];
    const tagSize = readSynchsafe(b, 6);
    out.audioOffset = Math.min(b.length, 10 + tagSize);
    let pos = 10;
    while (pos + 10 <= out.audioOffset) {
      const id = String.fromCharCode(b[pos], b[pos + 1], b[pos + 2], b[pos + 3]);
      if (id === '\0\0\0\0') break;
      const size = ver >= 4 ? readSynchsafe(b, pos + 4) : readU32BE(b, pos + 4);
      if (size <= 0 || pos + 10 + size > out.audioOffset) break;
      const frame = b.subarray(pos + 10, pos + 10 + size);
      if (id === 'TIT2') out.title = decodeTextFrame(frame);
      else if (id === 'TPE1') out.artist = decodeTextFrame(frame);
      else if (id === 'TALB') out.album = decodeTextFrame(frame);
      else if (id === 'TCON') out.genre = decodeTextFrame(frame);
      else if (id === 'TYER' || id === 'TDRC') out.year = decodeTextFrame(frame);
      else if (id === 'APIC') {
        const enc = frame[0];
        let p = 1;
        let mimeEnd = p;
        while (mimeEnd < frame.length && frame[mimeEnd] !== 0) mimeEnd++;
        out.coverMime = new TextDecoder('ascii').decode(frame.subarray(p, mimeEnd)) || 'image/jpeg';
        p = mimeEnd + 2;
        if (enc === 1 || enc === 2) {
          while (p + 1 < frame.length && !(frame[p] === 0 && frame[p + 1] === 0)) p += 2;
          p += 2;
        } else {
          while (p < frame.length && frame[p] !== 0) p++;
          p += 1;
        }
        if (p < frame.length) out.coverBytes = new Uint8Array(frame.subarray(p));
      }
      pos += 10 + size;
    }
    return out;
  }

  function updateId3CoverPreview(bytes, mime) {
    const img = $('stId3CoverPreview');
    const empty = $('stId3CoverEmpty');
    if (!img) return;
    if (updateId3CoverPreview._url) {
      URL.revokeObjectURL(updateId3CoverPreview._url);
      updateId3CoverPreview._url = null;
    }
    if (bytes && bytes.length) {
      const url = URL.createObjectURL(new Blob([bytes], { type: mime || 'image/jpeg' }));
      updateId3CoverPreview._url = url;
      img.src = url;
      img.classList.remove('hidden');
      if (empty) empty.classList.add('hidden');
    } else {
      img.removeAttribute('src');
      img.classList.add('hidden');
      if (empty) empty.classList.remove('hidden');
    }
  }

  async function handleId3FileSelect(file) {
    if (!file) return;
    id3File = file;
    const ab = await file.arrayBuffer();
    const tags = parseId3Tags(ab);
    id3CoverBytes = tags.coverBytes;
    id3CoverMime = tags.coverMime || 'image/jpeg';

    if ($('stId3Title')) $('stId3Title').value = tags.title || file.name.replace(/\.[^/.]+$/, '');
    if ($('stId3Artist')) $('stId3Artist').value = tags.artist || '';
    if ($('stId3Album')) $('stId3Album').value = tags.album || '';
    if ($('stId3Genre')) $('stId3Genre').value = tags.genre || '';
    if ($('stId3Year')) $('stId3Year').value = tags.year || '';
    updateId3CoverPreview(id3CoverBytes, id3CoverMime);

    if ($('stId3Status')) $('stId3Status').textContent = `Arquivo carregado: ${file.name}`;
    if ($('stId3SaveBtn')) $('stId3SaveBtn').disabled = false;
    if ($('stId3SendPlaylistBtn')) $('stId3SendPlaylistBtn').disabled = false;
  }

  async function saveId3Tags(sendToPlaylist) {
    if (!id3File) return;
    const status = $('stId3Status');
    try {
      const ab = await id3File.arrayBuffer();
      const parsed = parseId3Tags(ab);
      let audioBytes = new Uint8Array(ab.slice(parsed.audioOffset));

      // If non-MP3 file was provided, convert to MP3 first so ID3v2.3 tags are universally supported
      const isMp3 = /\.mp3$/i.test(id3File.name) || id3File.type === 'audio/mpeg';
      if (!isMp3) {
        if (status) status.textContent = 'Convertendo para MP3 para gravar tags ID3v2.3...';
        const decoded = await decodeFileToAudioBuffer(id3File);
        const mp3Blob = await window.AudioEncoders.encodeMP3(decoded, 192);
        const mp3Ab = await mp3Blob.arrayBuffer();
        const mp3Parsed = parseId3Tags(mp3Ab);
        audioBytes = new Uint8Array(mp3Ab.slice(mp3Parsed.audioOffset));
      }

      const frames = [
        buildId3TextFrame('TIT2', $('stId3Title')?.value.trim()),
        buildId3TextFrame('TPE1', $('stId3Artist')?.value.trim()),
        buildId3TextFrame('TALB', $('stId3Album')?.value.trim()),
        buildId3TextFrame('TCON', $('stId3Genre')?.value.trim()),
        buildId3TextFrame('TYER', $('stId3Year')?.value.trim()),
        buildId3ApicFrame(id3CoverBytes, id3CoverMime)
      ].filter(Boolean);

      const bodySize = frames.reduce((sum, f) => sum + f.length, 0);
      const header = new Uint8Array(10);
      header[0] = 0x49; header[1] = 0x44; header[2] = 0x33; // "ID3"
      header[3] = 3; header[4] = 0; // v2.3.0
      header[5] = 0; // flags
      header.set(writeSynchsafe(bodySize), 6);

      const outParts = [header, ...frames, audioBytes];
      const finalBlob = new Blob(outParts, { type: 'audio/mpeg' });
      const cleanTitle = ($('stId3Title')?.value.trim() || id3File.name.replace(/\.[^/.]+$/, '')).replace(/[\\/:*?"<>|]/g, '_');
      const outName = `${cleanTitle}.mp3`;

      if (sendToPlaylist && window.MusicPlayer && window.MusicPlayer.addToActivePlaylist) {
        const outFile = new File([finalBlob], outName, { type: 'audio/mpeg' });
        await window.MusicPlayer.addToActivePlaylist([outFile]);
        if (status) status.textContent = `Adicionado à playlist com novas tags e capa: ${outName}`;
        showToast(`Tags ID3 salvas e enviadas para playlist!`);
      } else {
        downloadBlob(finalBlob, outName);
        if (status) status.textContent = `MP3 salvo com tags ID3v2.3: ${outName}`;
        showToast(`MP3 salvo com metadados: ${outName}`);
      }
    } catch (err) {
      if (status) status.textContent = `Erro ao salvar tags: ${err?.message || err}`;
      showToast('Erro ao gravar metadados ID3.');
    }
  }

  // =========================================================================
  // 3) NOISE REDUCTION & SMART AUTO-DENOISE
  // =========================================================================
  async function handleDenoiseSelect(file) {
    if (!file) return;
    denoiseFile = file;
    denoiseCleanBuf = null;
    if ($('stDnStatus')) $('stDnStatus').textContent = 'Analisando arquivo de áudio...';
    try {
      denoiseOrigBuf = await decodeFileToAudioBuffer(file);
      if ($('stDnStatus')) {
        $('stDnStatus').textContent = `Pronto: ${file.name} (${denoiseOrigBuf.duration.toFixed(1)}s • ${denoiseOrigBuf.sampleRate} Hz)`;
      }
      if ($('stDnProcessBtn')) $('stDnProcessBtn').disabled = false;
      if ($('stDnPlayOrigBtn')) $('stDnPlayOrigBtn').disabled = false;
      if ($('stDnPlayCleanBtn')) $('stDnPlayCleanBtn').disabled = true;
      if ($('stDnExportBtn')) $('stDnExportBtn').disabled = true;
      if ($('stDnSendPlaylistBtn')) $('stDnSendPlaylistBtn').disabled = true;
    } catch (_) {
      if ($('stDnStatus')) $('stDnStatus').textContent = 'Erro ao decodificar arquivo de áudio.';
      showToast('Erro ao carregar áudio para remoção de ruído.');
    }
  }

  async function processDenoise() {
    if (!denoiseOrigBuf) return;
    const smart = $('stDnSmart')?.checked;
    const rmHiss = $('stDnHiss')?.checked;
    const rmHum60 = $('stDnHum60')?.checked;
    const rmHum50 = $('stDnHum50')?.checked;
    const rmRumble = $('stDnRumble')?.checked;
    const rmGate = $('stDnGate')?.checked;
    const strength = Math.max(0.05, Math.min(1, (parseFloat($('stDnStrength')?.value) || 60) / 100));

    if ($('stDnStatus')) $('stDnStatus').textContent = 'Processando filtros e limpeza de ruído...';
    await new Promise(r => setTimeout(r, 20));

    const sr = denoiseOrigBuf.sampleRate;
    const ch = denoiseOrigBuf.numberOfChannels;
    const len = denoiseOrigBuf.length;

    const OfflineCtx = window.OfflineAudioContext || window.webkitOfflineAudioContext;
    const off = new OfflineCtx(ch, len, sr);
    const src = off.createBufferSource();
    src.buffer = denoiseOrigBuf;
    let node = src;

    // 1) Rumble / Wind / Low Mic Thump (High-pass)
    if (rmRumble || smart) {
      const hp = off.createBiquadFilter();
      hp.type = 'highpass';
      hp.frequency.value = rmRumble ? (75 + strength * 60) : (60 + strength * 28);
      hp.Q.value = 0.707;
      node.connect(hp);
      node = hp;
    }

    // 2) Hum 60 Hz + harmonics (Brasil / Américas)
    if (rmHum60) {
      for (const f of [60, 120, 180, 240]) {
        const notch = off.createBiquadFilter();
        notch.type = 'notch';
        notch.frequency.value = f;
        notch.Q.value = Math.max(4, 14 - strength * 8);
        node.connect(notch);
        node = notch;
      }
    }

    // 3) Hum 50 Hz + harmonics (Europa)
    if (rmHum50) {
      for (const f of [50, 100, 150, 200]) {
        const notch = off.createBiquadFilter();
        notch.type = 'notch';
        notch.frequency.value = f;
        notch.Q.value = Math.max(4, 14 - strength * 8);
        node.connect(notch);
        node = notch;
      }
    }

    // 4) Hiss / Static / Tape noise (gentle high-shelf + adaptive low-pass)
    if (rmHiss || smart) {
      const hs = off.createBiquadFilter();
      hs.type = 'highshelf';
      hs.frequency.value = rmHiss ? (4800 - strength * 1200) : 6400;
      hs.gain.value = -(rmHiss ? (6 + strength * 14) : (3 + strength * 6));
      node.connect(hs);
      node = hs;
    }

    node.connect(off.destination);
    src.start(0);
    const rendered = await off.startRendering();

    // 5) Smart Adaptive Noise Gate / Floor Reduction
    if (rmGate || smart) {
      const winSize = Math.max(256, Math.floor(sr * 0.02)); // 20 ms
      for (let c = 0; c < rendered.numberOfChannels; c++) {
        const data = rendered.getChannelData(c);
        const energies = [];
        for (let i = 0; i < data.length; i += winSize) {
          let sum = 0;
          const end = Math.min(data.length, i + winSize);
          for (let j = i; j < end; j++) sum += data[j] * data[j];
          energies.push(Math.sqrt(sum / Math.max(1, end - i)));
        }
        const sorted = energies.slice().sort((a, b) => a - b);
        const floor = sorted[Math.floor(sorted.length * 0.15)] || 0.004;
        const threshold = Math.max(0.002, floor * (smart ? (1.4 + strength * 1.8) : (1.8 + strength * 2.5)));
        const minGain = 1 - Math.min(0.92, strength * (rmGate ? 0.9 : 0.72));

        let env = 1;
        for (let i = 0; i < data.length; i++) {
          const wIdx = Math.min(energies.length - 1, Math.floor(i / winSize));
          const target = energies[wIdx] < threshold ? minGain : 1;
          env += (target - env) * 0.012;
          data[i] *= env;
        }
      }
    }

    denoiseCleanBuf = rendered;
    if ($('stDnStatus')) $('stDnStatus').textContent = 'Limpeza concluída! Ouça Antes vs Depois ou exporte.';
    if ($('stDnPlayCleanBtn')) $('stDnPlayCleanBtn').disabled = false;
    if ($('stDnExportBtn')) $('stDnExportBtn').disabled = false;
    if ($('stDnSendPlaylistBtn')) $('stDnSendPlaylistBtn').disabled = false;
    showToast('Remoção de ruído concluída!');
  }

  function playBufferPreview(buf) {
    stopPreview();
    if (!buf) return;
    const ctx = getAudioCtx();
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.connect(ctx.destination);
    src.start(0);
    previewSrc = src;
  }

  async function exportDenoised(sendToPlaylist) {
    if (!denoiseCleanBuf || !denoiseFile) return;
    const fmt = $('stDnFormat')?.value || 'mp3';
    if ($('stDnStatus')) $('stDnStatus').textContent = `Codificando áudio limpo (${fmt.toUpperCase()})...`;
    try {
      const { blob, ext } = await encodeAudioBuffer(denoiseCleanBuf, fmt, 192);
      const base = denoiseFile.name.replace(/\.[^/.]+$/, '');
      const outName = `${base}_sem_ruido.${ext}`;
      if (sendToPlaylist && window.MusicPlayer && window.MusicPlayer.addToActivePlaylist) {
        await window.MusicPlayer.addToActivePlaylist([new File([blob], outName, { type: blob.type || 'audio/mpeg' })]);
        if ($('stDnStatus')) $('stDnStatus').textContent = `Enviado para playlist: ${outName}`;
        showToast(`Áudio limpo enviado para playlist!`);
      } else {
        downloadBlob(blob, outName);
        if ($('stDnStatus')) $('stDnStatus').textContent = `Exportado: ${outName}`;
        showToast(`Áudio limpo salvo: ${outName}`);
      }
    } catch (err) {
      if ($('stDnStatus')) $('stDnStatus').textContent = `Erro ao exportar: ${err?.message || err}`;
      showToast('Erro ao exportar áudio limpo.');
    }
  }

  // =========================================================================
  // INIT & BINDINGS
  // =========================================================================
  function bindEvents() {
    // Video Extractor
    $('stVidFileInput')?.addEventListener('change', (e) => {
      if (e.target.files && e.target.files[0]) handleVideoSelect(e.target.files[0]);
      e.target.value = '';
    });
    $('stVidExtractBtn')?.addEventListener('click', () => runVideoExtract(false));
    $('stVidSendPlaylistBtn')?.addEventListener('click', () => runVideoExtract(true));

    // ID3 Editor
    $('stId3FileInput')?.addEventListener('change', (e) => {
      if (e.target.files && e.target.files[0]) handleId3FileSelect(e.target.files[0]);
      e.target.value = '';
    });
    $('stId3CoverInput')?.addEventListener('change', async (e) => {
      const f = e.target.files && e.target.files[0];
      if (!f) return;
      id3CoverBytes = new Uint8Array(await f.arrayBuffer());
      id3CoverMime = f.type || 'image/jpeg';
      updateId3CoverPreview(id3CoverBytes, id3CoverMime);
      e.target.value = '';
    });
    $('stId3ClearCoverBtn')?.addEventListener('click', () => {
      id3CoverBytes = null;
      updateId3CoverPreview(null);
    });
    $('stId3SaveBtn')?.addEventListener('click', () => saveId3Tags(false));
    $('stId3SendPlaylistBtn')?.addEventListener('click', () => saveId3Tags(true));

    // Denoise
    $('stDnFileInput')?.addEventListener('change', (e) => {
      if (e.target.files && e.target.files[0]) handleDenoiseSelect(e.target.files[0]);
      e.target.value = '';
    });
    $('stDnStrength')?.addEventListener('input', (e) => {
      if ($('stDnStrengthVal')) $('stDnStrengthVal').textContent = `${e.target.value}%`;
    });
    $('stDnProcessBtn')?.addEventListener('click', processDenoise);
    $('stDnPlayOrigBtn')?.addEventListener('click', () => playBufferPreview(denoiseOrigBuf));
    $('stDnPlayCleanBtn')?.addEventListener('click', () => playBufferPreview(denoiseCleanBuf));
    $('stDnStopBtn')?.addEventListener('click', stopPreview);
    $('stDnExportBtn')?.addEventListener('click', () => exportDenoised(false));
    $('stDnSendPlaylistBtn')?.addEventListener('click', () => exportDenoised(true));
  }

  function init() {
    bindEvents();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }

  return { init, parseId3Tags };
})();
