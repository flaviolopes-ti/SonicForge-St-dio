/* =========================================================================
   SonicForge PRO 3.1 — Error Identifier, Catalog & Legal Modal Controller
   Captures unexpected runtime errors locally, shows a clear error code with
   possible cause + "Reportar" button pre-filling feedback.js, and powers
   the Error Catalog and Privacy/Terms modals from the app menu.
   ========================================================================= */
window.SonicForgeErrors = (function () {
  'use strict';

  const CATALOG = [
    {
      code: 'SF-AUD-001',
      title: 'Falha ao reproduzir áudio',
      cause: 'O arquivo pode estar corrompido, ter sido movido/apagado ou usar um codec não suportado pelo aparelho.',
      action: 'Verifique se o arquivo ainda está na pasta original ou tente convertê-lo para MP3/WAV.'
    },
    {
      code: 'SF-AUD-002',
      title: 'Erro ao decodificar arquivo no Editor',
      cause: 'Formato não suportado pela Web Audio API ou arquivo grande demais para a memória disponível.',
      action: 'Converta o arquivo para MP3 ou WAV 16-bit antes de abrir no Editor.'
    },
    {
      code: 'SF-EDIT-001',
      title: 'Falha ao aplicar efeito ou edição',
      cause: 'Processamento interrompido por falta de memória em faixa muito longa ou seleção inválida.',
      action: 'Tente editar um trecho menor (usando [ Início / Fim ]) ou feche outros aplicativos.'
    },
    {
      code: 'SF-MEM-001',
      title: 'Memória ou armazenamento insuficiente',
      cause: 'O dispositivo ficou sem RAM ou espaço livre no navegador/app (IndexedDB/cache).',
      action: 'Use "Limpar Cache de Reprodução" no menu ou libere espaço no aparelho.'
    },
    {
      code: 'SF-SCAN-001',
      title: 'Falha ao escanear pasta ou ler arquivo',
      cause: 'Permissão de leitura negada, pasta indisponível ou navegador sem suporte a leitura de diretório.',
      action: 'Selecione a pasta novamente ou use o botão "+ Adicionar".'
    },
    {
      code: 'SF-CONV-001',
      title: 'Erro no Conversor em Lote / Extração de Áudio',
      cause: 'Codec não reconhecido, arquivo protegido ou memória insuficiente durante a conversão.',
      action: 'Tente converter o arquivo individualmente ou escolha um formato mais leve (MP3/OGG/M4A).'
    },
    {
      code: 'SF-YT-001',
      title: 'Falha no download de áudio do YouTube (Windows)',
      cause: 'Bloqueio temporário (HTTP 403/429), vídeo privado/restrito, queda de rede ou motor yt-dlp desatualizado.',
      action: 'Confirme se o vídeo é público, verifique sua conexão e tente novamente.'
    },
    {
      code: 'SF-NET-001',
      title: 'Falha de conexão de rede',
      cause: 'Dispositivo offline ou servidor externo temporariamente indisponível (ex.: envio de feedback).',
      action: 'O reprodutor, editor e conversor continuam funcionando offline. Reconecte para enviar mensagens.'
    },
    {
      code: 'SF-SYS-001',
      title: 'Erro interno inesperado',
      cause: 'Exceção de execução não prevista em uma rotina do aplicativo.',
      action: 'Clique em "Reportar" para enviar o código e o detalhe técnico ao desenvolvedor.'
    }
  ];

  const RECENT_LIMIT = 10;
  const recentErrors = [];
  const lastShownMap = new Map();
  const THROTTLE_MS = 12000;
  let bannerEl = null;
  let bannerHideTimer = null;
  let activeError = null;

  function findEntry(code) {
    return CATALOG.find((c) => c.code === code) || CATALOG[CATALOG.length - 1];
  }

  function classifyError(rawMsg) {
    const m = String(rawMsg || '').toLowerCase();
    if (!m) return 'SF-SYS-001';
    if (m.includes('quotaexceeded') || m.includes('out of memory') || m.includes('allocation failed') || m.includes('armazenamento')) {
      return 'SF-MEM-001';
    }
    if (m.includes('decodeaudiodata') || m.includes('encodingerror') || m.includes('unable to decode')) {
      return 'SF-AUD-002';
    }
    if (m.includes('yt-dlp') || m.includes('youtube') || m.includes('http error 403') || m.includes('http error 429')) {
      return 'SF-YT-001';
    }
    if (m.includes('failed to fetch') || m.includes('networkerror') || m.includes('offline')) {
      return 'SF-NET-001';
    }
    if (m.includes('notallowederror') || m.includes('permission') || m.includes('escanear pasta')) {
      return 'SF-SCAN-001';
    }
    if (m.includes('play()') || m.includes('mediaerror') || m.includes('reproduzir')) {
      return 'SF-AUD-001';
    }
    return 'SF-SYS-001';
  }

  function isIgnoredNoise(rawMsg) {
    const m = String(rawMsg || '').toLowerCase();
    if (!m) return true;
    return (
      m.includes('aborterror') ||
      m.includes('cancelado pelo usuário') ||
      m.includes('resizeobserver loop') ||
      m.includes('script error.') ||
      m.includes('non-error promise rejection')
    );
  }

  function openReportFor(errObj) {
    hideBanner();
    const catModal = document.getElementById('errorCatalogModal');
    if (catModal) catModal.classList.add('hidden');

    if (window.SonicForgeFeedback && typeof window.SonicForgeFeedback.openReport === 'function') {
      window.SonicForgeFeedback.openReport(errObj);
    } else {
      document.getElementById('btnDrawerFeedback')?.click();
    }
  }

  function ensureBanner() {
    if (bannerEl) return bannerEl;
    bannerEl = document.createElement('div');
    bannerEl.className = 'sf-err-banner hidden';
    bannerEl.setAttribute('role', 'alert');
    bannerEl.innerHTML = `
      <div class="sf-err-top">
        <span class="sf-err-code" id="sfErrCode">SF-SYS-001</span>
        <strong class="sf-err-title" id="sfErrTitle">Erro detectado</strong>
      </div>
      <p class="sf-err-desc" id="sfErrDesc"></p>
      <div class="sf-err-actions">
        <button class="btn btn-secondary sf-err-btn" id="sfErrClose" type="button">Fechar</button>
        <button class="btn btn-primary sf-err-btn" id="sfErrReport" type="button">Reportar</button>
      </div>
    `;
    document.body.appendChild(bannerEl);

    bannerEl.querySelector('#sfErrClose').addEventListener('click', hideBanner);
    bannerEl.querySelector('#sfErrReport').addEventListener('click', () => {
      if (activeError) openReportFor(activeError);
    });
    return bannerEl;
  }

  function hideBanner() {
    if (bannerHideTimer) {
      clearTimeout(bannerHideTimer);
      bannerHideTimer = null;
    }
    if (bannerEl) bannerEl.classList.add('hidden');
  }

  function showBanner(errObj) {
    const el = ensureBanner();
    activeError = errObj;
    el.querySelector('#sfErrCode').textContent = errObj.code;
    el.querySelector('#sfErrTitle').textContent = errObj.title;
    el.querySelector('#sfErrDesc').textContent = errObj.cause;
    el.classList.remove('hidden');

    if (bannerHideTimer) clearTimeout(bannerHideTimer);
    bannerHideTimer = setTimeout(hideBanner, 12000);
  }

  function record(code, rawDetail = '', options = {}) {
    const detail = String(rawDetail || '').slice(0, 400);
    if (!options.force && isIgnoredNoise(detail)) return null;

    const entry = findEntry(code || classifyError(detail));
    const errObj = {
      code: entry.code,
      title: entry.title,
      cause: entry.cause,
      action: entry.action,
      detail,
      at: new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', second: '2-digit' })
    };

    recentErrors.unshift(errObj);
    if (recentErrors.length > RECENT_LIMIT) recentErrors.pop();

    const dedupeKey = `${errObj.code}:${detail.slice(0, 80)}`;
    const now = Date.now();
    const last = lastShownMap.get(dedupeKey) || 0;
    if (options.force || now - last > THROTTLE_MS) {
      lastShownMap.set(dedupeKey, now);
      if (options.silent !== true) showBanner(errObj);
    }

    renderCatalogModal();
    return errObj;
  }

  function escapeHtml(str) {
    return String(str || '').replace(/[&<>"']/g, (c) => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
    }[c]));
  }

  function renderCatalogModal() {
    const recentWrap = document.getElementById('errRecentWrap');
    const recentList = document.getElementById('errRecentList');
    const catalogList = document.getElementById('errCatalogList');

    if (recentWrap && recentList) {
      if (recentErrors.length === 0) {
        recentWrap.classList.add('hidden');
        recentList.innerHTML = '';
      } else {
        recentWrap.classList.remove('hidden');
        recentList.innerHTML = recentErrors.map((e, idx) => `
          <div class="err-cat-item is-recent">
            <div class="err-cat-head">
              <span class="sf-err-code">${escapeHtml(e.code)}</span>
              <strong>${escapeHtml(e.title)}</strong>
              <span class="err-cat-time">${escapeHtml(e.at)}</span>
            </div>
            ${e.detail ? `<div class="err-cat-detail">${escapeHtml(e.detail)}</div>` : ''}
            <div class="err-cat-foot">
              <button class="btn btn-primary sf-err-btn" type="button" data-report-recent="${idx}">Reportar este erro</button>
            </div>
          </div>
        `).join('');

        recentList.querySelectorAll('[data-report-recent]').forEach((btn) => {
          btn.addEventListener('click', () => {
            const idx = Number(btn.getAttribute('data-report-recent'));
            if (recentErrors[idx]) openReportFor(recentErrors[idx]);
          });
        });
      }
    }

    if (catalogList) {
      catalogList.innerHTML = CATALOG.map((c) => `
        <div class="err-cat-item">
          <div class="err-cat-head">
            <span class="sf-err-code">${escapeHtml(c.code)}</span>
            <strong>${escapeHtml(c.title)}</strong>
          </div>
          <p class="err-cat-text"><strong>Possível causa:</strong> ${escapeHtml(c.cause)}</p>
          <p class="err-cat-text"><strong>O que fazer:</strong> ${escapeHtml(c.action)}</p>
          <div class="err-cat-foot">
            <button class="btn btn-secondary sf-err-btn" type="button" data-report-code="${escapeHtml(c.code)}">Reportar</button>
          </div>
        </div>
      `).join('');

      catalogList.querySelectorAll('[data-report-code]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const entry = findEntry(btn.getAttribute('data-report-code'));
          openReportFor({ code: entry.code, title: entry.title, cause: entry.cause, detail: '' });
        });
      });
    }
  }

  function initModals() {
    const errModal = document.getElementById('errorCatalogModal');
    const legalModal = document.getElementById('legalModal');

    document.getElementById('btnDrawerErrors')?.addEventListener('click', () => {
      document.getElementById('btnCloseDrawer')?.click();
      renderCatalogModal();
      errModal?.classList.remove('hidden');
    });
    document.getElementById('btnCloseErrorCatalog')?.addEventListener('click', () => errModal?.classList.add('hidden'));
    document.getElementById('btnCloseErrorCatalogFooter')?.addEventListener('click', () => errModal?.classList.add('hidden'));
    errModal?.addEventListener('click', (e) => {
      if (e.target === errModal) errModal.classList.add('hidden');
    });

    const switchLegalTab = (tabName) => {
      document.querySelectorAll('[data-legal-tab]').forEach((b) => {
        b.classList.toggle('active', b.getAttribute('data-legal-tab') === tabName);
      });
      document.getElementById('legalPrivacyPane')?.classList.toggle('hidden', tabName !== 'privacy');
      document.getElementById('legalTermsPane')?.classList.toggle('hidden', tabName !== 'terms');
    };

    document.getElementById('btnDrawerLegal')?.addEventListener('click', () => {
      document.getElementById('btnCloseDrawer')?.click();
      switchLegalTab('privacy');
      legalModal?.classList.remove('hidden');
    });
    document.getElementById('btnCloseLegal')?.addEventListener('click', () => legalModal?.classList.add('hidden'));
    document.getElementById('btnCloseLegalFooter')?.addEventListener('click', () => legalModal?.classList.add('hidden'));
    legalModal?.addEventListener('click', (e) => {
      if (e.target === legalModal) legalModal.classList.add('hidden');
    });
    document.querySelectorAll('[data-legal-tab]').forEach((btn) => {
      btn.addEventListener('click', () => switchLegalTab(btn.getAttribute('data-legal-tab')));
    });

    window.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        errModal?.classList.add('hidden');
        legalModal?.classList.add('hidden');
      }
    });
  }

  // Global uncaught error & rejection listeners
  window.addEventListener('error', (e) => {
    const msg = (e && (e.message || (e.error && e.error.message))) || '';
    if (!msg || isIgnoredNoise(msg)) return;
    record(classifyError(msg), msg);
  });

  window.addEventListener('unhandledrejection', (e) => {
    const reason = e && e.reason;
    const msg = (reason && (reason.message || String(reason))) || '';
    if (!msg || isIgnoredNoise(msg)) return;
    record(classifyError(msg), msg);
  });

  document.addEventListener('DOMContentLoaded', () => {
    renderCatalogModal();
    initModals();
  });

  return {
    report: (code, detail, opts) => record(code, detail, opts),
    catalog: CATALOG,
    getRecent: () => [...recentErrors]
  };
})();
