/* =========================================================================
   SonicForge PRO 3.1 — Interactive Guided Onboarding Tour
   Works seamlessly on Windows Desktop, Android APK, and Web/PWA.
   Shows spotlight highlight, directional arrow, and tooltip bubbles on first
   use (and can be re-opened anytime from the menu drawer).
   ========================================================================= */
window.SonicForgeTour = (function () {
  'use strict';

  const STORAGE_KEY = 'sonicforge_onboarding_done_v1';
  let active = false;
  let steps = [];
  let currentIndex = 0;

  let backdropEl = null;
  let ringEl = null;
  let bubbleEl = null;
  let arrowEl = null;

  function isVisible(el) {
    if (!el) return false;
    const style = window.getComputedStyle(el);
    if (style.display === 'none' || style.visibility === 'hidden' || parseFloat(style.opacity) === 0) {
      return false;
    }
    const r = el.getBoundingClientRect();
    return r.width > 4 && r.height > 4;
  }

  function findFirstVisible(selectors) {
    for (const sel of selectors) {
      const el = document.querySelector(sel);
      if (isVisible(el)) return el;
    }
    return null;
  }

  function buildSteps() {
    const raw = [
      {
        selectors: ['#btnOpenDrawer'],
        title: 'Menu Principal',
        text: 'Abra aqui para alternar entre Player, Master Rack EQ, Mesa DJ, Editor, Conversor, temas, limpeza de cache e este guia.'
      },
      {
        selectors: ['#tabPlayer', '.mobile-bottom-nav [data-bottom-nav="player"]'],
        title: 'Player de Música',
        text: 'Ouça suas músicas com visualizadores de ondas em tempo real e playlists leves (sem duplicar os arquivos).'
      },
      {
        selectors: ['label[for="plFileInput"]', '#plBtnPlayPause'],
        title: 'Adicionar Músicas',
        text: 'Toque em "+ Adicionar" para escolher áudios ou abra o menu da lista para escanear pastas e subpastas inteiras.'
      },
      {
        selectors: ['#plBtnPlayPause'],
        title: 'Controles de Reprodução',
        text: 'Reproduza, pause e controle suas faixas. No Android, a música continua fluida mesmo bloqueando a tela ou trocando de app.'
      },
      {
        selectors: ['#tabEditor', '.mobile-bottom-nav [data-bottom-nav="editor"]'],
        title: 'Editor de Áudio',
        text: 'Selecione trechos arrastando na onda ou usando "[ Início / Fim ]", corte, aplique efeitos e use o salvamento automático.'
      },
      {
        selectors: ['#tabConverter', '.mobile-bottom-nav [data-bottom-nav="converter"]'],
        title: 'Conversor em Lote',
        text: 'Converta várias faixas de uma vez, extraia áudio de vídeos e, no Windows, baixe áudios do YouTube.'
      },
      {
        selectors: ['#themeSelect'],
        title: 'Temas Visuais',
        text: 'Personalize a aparência entre Astral Neon, SoundWave Glass e PureMix Studio.'
      },
      {
        selectors: ['#btnOpenDonate'],
        title: 'Apoiar o Projeto',
        text: 'O SonicForge PRO é gratuito e offline. Se ele ajudar no seu dia a dia, toque em Apoiar para contribuir.'
      }
    ];

    return raw
      .map((s) => ({ ...s, el: findFirstVisible(s.selectors) }))
      .filter((s) => !!s.el);
  }

  function createUI() {
    if (bubbleEl) return;

    backdropEl = document.createElement('div');
    backdropEl.className = 'sf-tour-backdrop hidden';

    ringEl = document.createElement('div');
    ringEl.className = 'sf-tour-ring hidden';

    bubbleEl = document.createElement('div');
    bubbleEl.className = 'sf-tour-bubble hidden';
    bubbleEl.setAttribute('role', 'dialog');
    bubbleEl.setAttribute('aria-modal', 'true');
    bubbleEl.innerHTML = `
      <div class="sf-tour-arrow" aria-hidden="true"></div>
      <div class="sf-tour-head">
        <span class="sf-tour-step" id="sfTourStep">1 / 1</span>
        <button class="sf-tour-close" id="sfTourSkip" type="button" aria-label="Pular guia">Pular</button>
      </div>
      <h3 class="sf-tour-title" id="sfTourTitle"></h3>
      <p class="sf-tour-text" id="sfTourText"></p>
      <div class="sf-tour-foot">
        <div class="sf-tour-dots" id="sfTourDots"></div>
        <div class="sf-tour-actions">
          <button class="btn btn-secondary sf-tour-btn" id="sfTourPrev" type="button">Anterior</button>
          <button class="btn btn-primary sf-tour-btn" id="sfTourNext" type="button">Próximo →</button>
        </div>
      </div>
    `;

    arrowEl = bubbleEl.querySelector('.sf-tour-arrow');

    document.body.appendChild(backdropEl);
    document.body.appendChild(ringEl);
    document.body.appendChild(bubbleEl);

    bubbleEl.querySelector('#sfTourSkip').addEventListener('click', () => finish(true));
    bubbleEl.querySelector('#sfTourPrev').addEventListener('click', () => go(currentIndex - 1));
    bubbleEl.querySelector('#sfTourNext').addEventListener('click', () => {
      if (currentIndex >= steps.length - 1) finish(true);
      else go(currentIndex + 1);
    });
    backdropEl.addEventListener('click', () => finish(true));
  }

  function positionBubble(target) {
    if (!active || !target || !bubbleEl || !ringEl) return;
    const r = target.getBoundingClientRect();
    const pad = 6;

    ringEl.style.top = `${Math.max(2, r.top - pad)}px`;
    ringEl.style.left = `${Math.max(2, r.left - pad)}px`;
    ringEl.style.width = `${Math.min(window.innerWidth - 4, r.width + pad * 2)}px`;
    ringEl.style.height = `${Math.min(window.innerHeight - 4, r.height + pad * 2)}px`;

    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const bw = Math.min(310, vw - 24);
    bubbleEl.style.width = `${bw}px`;

    // Force layout measurement after width is set
    const bh = bubbleEl.offsetHeight || 170;
    const gap = 14;

    const spaceBelow = vh - r.bottom;
    const spaceAbove = r.top;

    let place = 'bottom';
    if (spaceBelow >= bh + gap + 8) place = 'bottom';
    else if (spaceAbove >= bh + gap + 8) place = 'top';
    else place = spaceBelow >= spaceAbove ? 'bottom' : 'top';

    let top = place === 'bottom' ? r.bottom + gap : r.top - bh - gap;
    top = Math.max(12, Math.min(vh - bh - 12, top));

    const targetCenterX = r.left + r.width / 2;
    let left = targetCenterX - bw / 2;
    left = Math.max(12, Math.min(vw - bw - 12, left));

    bubbleEl.style.top = `${top}px`;
    bubbleEl.style.left = `${left}px`;
    bubbleEl.setAttribute('data-place', place);

    if (arrowEl) {
      const arrowLeft = Math.max(18, Math.min(bw - 18, targetCenterX - left));
      arrowEl.style.left = `${arrowLeft}px`;
    }
  }

  function renderStep() {
    const step = steps[currentIndex];
    if (!step) {
      finish(true);
      return;
    }

    // Refresh target element reference in case layout changed
    step.el = findFirstVisible(step.selectors) || step.el;
    if (!isVisible(step.el)) {
      if (currentIndex < steps.length - 1) {
        currentIndex++;
        renderStep();
        return;
      }
      finish(true);
      return;
    }

    try {
      step.el.scrollIntoView({ behavior: 'auto', block: 'nearest', inline: 'nearest' });
    } catch (_) {}

    bubbleEl.querySelector('#sfTourStep').textContent = `${currentIndex + 1} / ${steps.length}`;
    bubbleEl.querySelector('#sfTourTitle').textContent = step.title;
    bubbleEl.querySelector('#sfTourText').textContent = step.text;

    const prevBtn = bubbleEl.querySelector('#sfTourPrev');
    const nextBtn = bubbleEl.querySelector('#sfTourNext');
    prevBtn.disabled = currentIndex === 0;
    nextBtn.textContent = currentIndex === steps.length - 1 ? 'Concluir' : 'Próximo →';

    const dots = bubbleEl.querySelector('#sfTourDots');
    dots.innerHTML = steps
      .map((_, i) => `<span class="sf-tour-dot${i === currentIndex ? ' active' : ''}"></span>`)
      .join('');

    positionBubble(step.el);
  }

  function go(idx) {
    if (idx < 0 || idx >= steps.length) return;
    currentIndex = idx;
    renderStep();
  }

  function start(force = false) {
    if (!force) {
      try {
        if (localStorage.getItem(STORAGE_KEY) === '1') return;
      } catch (_) {}
    }

    steps = buildSteps();
    if (!steps.length) return;

    createUI();
    active = true;
    currentIndex = 0;
    backdropEl.classList.remove('hidden');
    ringEl.classList.remove('hidden');
    bubbleEl.classList.remove('hidden');
    renderStep();
  }

  function finish(markDone = true) {
    active = false;
    if (markDone) {
      try { localStorage.setItem(STORAGE_KEY, '1'); } catch (_) {}
    }
    backdropEl?.classList.add('hidden');
    ringEl?.classList.add('hidden');
    bubbleEl?.classList.add('hidden');
  }

  function handleKey(e) {
    if (!active) return;
    if (e.key === 'Escape') {
      finish(true);
    } else if (e.key === 'ArrowRight' || e.key === 'Enter') {
      e.preventDefault();
      if (currentIndex >= steps.length - 1) finish(true);
      else go(currentIndex + 1);
    } else if (e.key === 'ArrowLeft') {
      e.preventDefault();
      go(currentIndex - 1);
    }
  }

  function handleReposition() {
    if (!active || !steps[currentIndex]) return;
    positionBubble(steps[currentIndex].el);
  }

  window.addEventListener('keydown', handleKey);
  window.addEventListener('resize', handleReposition);
  window.addEventListener('scroll', handleReposition, true);

  document.addEventListener('DOMContentLoaded', () => {
    document.getElementById('btnDrawerTour')?.addEventListener('click', () => {
      document.getElementById('btnCloseDrawer')?.click();
      setTimeout(() => start(true), 220);
    });

    // Auto-start gently on first access after layout settles
    setTimeout(() => start(false), 900);
  });

  return { start: () => start(true), stop: () => finish(false) };
})();
