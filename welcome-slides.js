/* SonicForge PRO 3.1 - (c) 2026 Flavio Lopes (Braganca). Todos os direitos reservados.
   Apresentação Inicial (5 slides com swipe lateral, Desktop/PWA/APK/AAB) */
window.SonicForgeWelcomeSlides = (function () {
  'use strict';

  const STORAGE_KEY = 'sonicforge_intro_slides_done_v1';
  const TOUR_STORAGE_KEY = 'sonicforge_onboarding_done_v2';
  const TOTAL_SLIDES = 5;

  let backdropEl = null;
  let trackEl = null;
  let viewportEl = null;
  let dotsEl = null;
  let prevBtn = null;
  let nextBtn = null;
  let skipBtn = null;
  let current = 0;
  let isOpen = false;
  let openedManually = false;

  let dragging = false;
  let startX = 0;
  let deltaX = 0;

  function isDesktopElectron() {
    return !!(
      window.SonicForgeDesktop ||
      (window.process && window.process.versions && window.process.versions.electron) ||
      /Electron/i.test(navigator.userAgent || '')
    );
  }

  function hasSeenSlides() {
    try {
      return localStorage.getItem(STORAGE_KEY) === '1';
    } catch (_) {
      return false;
    }
  }

  function hasSeenTour() {
    try {
      return localStorage.getItem(TOUR_STORAGE_KEY) === '1';
    } catch (_) {
      return false;
    }
  }

  function markSlidesDone(alsoMarkTourDone) {
    try {
      localStorage.setItem(STORAGE_KEY, '1');
      if (alsoMarkTourDone) localStorage.setItem(TOUR_STORAGE_KEY, '1');
    } catch (_) {}
  }

  function buildModal() {
    if (backdropEl) return;

    const showYtTip = isDesktopElectron();
    const ytTipHtml = showYtTip
      ? '<div class="sf-ws-card sf-ws-tip"><span class="sf-ws-tip-tag">Windows</span><span>No <strong>Windows Desktop</strong>, você também conta com a extração de áudio do YouTube integrada ao conversor.</span></div>'
      : '<div class="sf-ws-card sf-ws-tip"><span class="sf-ws-tip-tag">Offline</span><span>Conversão rápida direto no dispositivo, sem enviar seus arquivos para servidores externos.</span></div>';

    backdropEl = document.createElement('div');
    backdropEl.id = 'sfWelcomeSlidesBackdrop';
    backdropEl.className = 'sf-ws-backdrop hidden';
    backdropEl.setAttribute('role', 'dialog');
    backdropEl.setAttribute('aria-modal', 'true');
    backdropEl.setAttribute('aria-label', 'Apresentação de boas-vindas do SonicForge PRO');

    backdropEl.innerHTML = [
      '<div class="sf-ws-dialog">',
      '  <div class="sf-ws-topbar">',
      '    <div class="sf-ws-brand">',
      '      <span class="sf-ws-brand-badge"><img src="icon-192x192.png" alt="SonicForge PRO"></span>',
      '      <span>SONICFORGE <em>PRO</em></span>',
      '    </div>',
      '    <button type="button" class="sf-ws-skip" id="sfWsSkipBtn">Pular</button>',
      '  </div>',
      '  <div class="sf-ws-viewport" id="sfWsViewport">',
      '    <div class="sf-ws-track" id="sfWsTrack">',

      // SLIDE 1: BOAS-VINDAS
      '      <section class="sf-ws-slide" aria-label="Boas-vindas">',
      '        <div class="sf-ws-head">',
      '          <span class="sf-ws-pill">Estúdio completo • 100% offline</span>',
      '          <div class="sf-ws-hero-orb" aria-hidden="true">',
      '            <div class="sf-ws-eq"><span></span><span></span><span></span><span></span><span></span><span></span></div>',
      '          </div>',
      '          <h2 class="sf-ws-title">Seu estúdio de áudio <span class="sf-ws-grad">no bolso e no PC</span></h2>',
      '          <p class="sf-ws-subtitle">Ouça, equalize, mixe, edite em até 3 faixas e converta seus áudios com processamento rápido e privado direto no aparelho.</p>',
      '        </div>',
      '        <div class="sf-ws-chips">',
      '          <span class="sf-ws-chip">Sem nuvem</span>',
      '          <span class="sf-ws-chip">Privacidade total</span>',
      '          <span class="sf-ws-chip">Áudio de estúdio</span>',
      '        </div>',
      '      </section>',

      // SLIDE 2: PLAYER E TODOS OS MODOS
      '      <section class="sf-ws-slide" aria-label="Player e todos os modos">',
      '        <div class="sf-ws-head">',
      '          <span class="sf-ws-pill is-cyan">Player inteligente</span>',
      '          <h2 class="sf-ws-title">4 modos para <span class="sf-ws-grad">ouvir e mixar</span></h2>',
      '          <p class="sf-ws-subtitle">Alterne entre os modos a qualquer momento sem interromper a música.</p>',
      '        </div>',
      '        <div class="sf-ws-modes">',
      '          <div class="sf-ws-card sf-ws-mode-item"><span class="sf-ws-mode-num c1">01</span><div><div class="sf-ws-mode-title">Player Simples</div><div class="sf-ws-mode-desc">Playlists A–Z, escaneamento de pastas e 5 visualizadores de espectro ao vivo.</div></div></div>',
      '          <div class="sf-ws-card sf-ws-mode-item"><span class="sf-ws-mode-num c2">02</span><div><div class="sf-ws-mode-title">Equalizador Master</div><div class="sf-ws-mode-desc">Console de 4 bandas, presets prontos, matriz Mid/Side real e medidores VU.</div></div></div>',
      '          <div class="sf-ws-card sf-ws-mode-item"><span class="sf-ws-mode-num c3">03</span><div><div class="sf-ws-mode-title">Mesa Pro</div><div class="sf-ws-mode-desc">Faders de volume, graves/médios/agudos, Pan e efeitos em tempo real.</div></div></div>',
      '          <div class="sf-ws-card sf-ws-mode-item"><span class="sf-ws-mode-num c4">04</span><div><div class="sf-ws-mode-title">Sonic DJ</div><div class="sf-ws-mode-desc">Dois decks independentes com crossfader e recursos rápidos de mixagem.</div></div></div>',
      '        </div>',
      '      </section>',

      // SLIDE 3: EDITOR MULTIFAIXA
      '      <section class="sf-ws-slide" aria-label="Editor multifaixa">',
      '        <div class="sf-ws-head">',
      '          <span class="sf-ws-pill is-purple">Editor multifaixa</span>',
      '          <h2 class="sf-ws-title">Edite e una até <span class="sf-ws-grad">3 faixas</span></h2>',
      '          <p class="sf-ws-subtitle">Trabalhe com voz, back vocal e violão tocando juntos em perfeita sincronia.</p>',
      '        </div>',
      '        <div class="sf-ws-card sf-ws-timeline">',
      '          <div class="sf-ws-tl-head"><span>Linha do tempo interativa</span><span class="sf-ws-tl-badge">A/B em tempo real</span></div>',
      '          <div class="sf-ws-lane"><span class="sf-ws-lane-label f1">F1</span><div class="sf-ws-lane-track"><div class="sf-ws-clip f1">Voz Principal</div></div></div>',
      '          <div class="sf-ws-lane"><span class="sf-ws-lane-label f2">F2</span><div class="sf-ws-lane-track"><div class="sf-ws-clip f2">Back Vocal ↔</div></div></div>',
      '          <div class="sf-ws-lane"><span class="sf-ws-lane-label f3">F3</span><div class="sf-ws-lane-track"><div class="sf-ws-clip f3">Violão Base</div></div></div>',
      '        </div>',
      '        <div class="sf-ws-mini-grid">',
      '          <div class="sf-ws-card"><div class="sf-ws-mini-title">Arraste p/ sincronizar</div><div class="sf-ws-mini-desc">Mova cada faixa lateralmente com precisão.</div></div>',
      '          <div class="sf-ws-card"><div class="sf-ws-mini-title">Rack por faixa</div><div class="sf-ws-mini-desc">Ajuste efeitos independentes antes de aplicar.</div></div>',
      '          <div class="sf-ws-card"><div class="sf-ws-mini-title">Cortes e Fades</div><div class="sf-ws-mini-desc">Recorte, normalização, fade-in/out e silêncio.</div></div>',
      '          <div class="sf-ws-card"><div class="sf-ws-mini-title">Unir e Limpar</div><div class="sf-ws-mini-desc">Exporte a mix final ou limpe a área com 1 clique.</div></div>',
      '        </div>',
      '      </section>',

      // SLIDE 4: CONVERSOR EM LOTE
      '      <section class="sf-ws-slide" aria-label="Conversor em lote">',
      '        <div class="sf-ws-head">',
      '          <span class="sf-ws-pill is-green">Conversor &amp; exportação</span>',
      '          <h2 class="sf-ws-title">Converta vários áudios <span class="sf-ws-grad">de uma vez</span></h2>',
      '          <p class="sf-ws-subtitle">Transforme lotes inteiros para o formato ideal sem depender da internet.</p>',
      '        </div>',
      '        <div class="sf-ws-card" style="display:flex;flex-direction:column;gap:14px;">',
      '          <div class="sf-ws-flow">',
      '            <div class="sf-ws-flow-step"><div class="sf-ws-flow-title">Seus áudios</div><div class="sf-ws-flow-sub">1 ou vários</div></div>',
      '            <span class="sf-ws-flow-arrow">→</span>',
      '            <div class="sf-ws-flow-step mid"><div class="sf-ws-flow-title">Qualidade</div><div class="sf-ws-flow-sub">Taxa de bits</div></div>',
      '            <span class="sf-ws-flow-arrow">→</span>',
      '            <div class="sf-ws-flow-step end"><div class="sf-ws-flow-title">Pronto!</div><div class="sf-ws-flow-sub">Salvo local</div></div>',
      '          </div>',
      '          <div class="sf-ws-chips">',
      '            <span class="sf-ws-chip">MP3</span>',
      '            <span class="sf-ws-chip">WAV</span>',
      '            <span class="sf-ws-chip">FLAC</span>',
      '            <span class="sf-ws-chip">OGG</span>',
      '            <span class="sf-ws-chip">M4A</span>',
      '          </div>',
      '        </div>',
      ytTipHtml,
      '      </section>',

      // SLIDE 5: ESCOLHA FINAL
      '      <section class="sf-ws-slide" aria-label="Começar">',
      '        <div class="sf-ws-head">',
      '          <span class="sf-ws-pill">Tudo pronto</span>',
      '          <div class="sf-ws-cta-icon" aria-hidden="true">',
      '            <svg viewBox="0 0 24 24" width="32" height="32" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><polygon points="10 8 16 12 10 16 10 8" fill="#fff" stroke="none"/></svg>',
      '          </div>',
      '          <h2 class="sf-ws-title">Como você prefere <span class="sf-ws-grad">começar?</span></h2>',
      '          <p class="sf-ws-subtitle">Conheça cada botão na prática com o <strong>Modo Orientador</strong> (7 guias rápidos) ou entre direto no estúdio.</p>',
      '        </div>',
      '        <div class="sf-ws-cta-stack">',
      '          <button type="button" class="sf-ws-btn-primary" id="sfWsStartGuideBtn">Iniciar Modo Orientador</button>',
      '          <button type="button" class="sf-ws-btn-secondary" id="sfWsEnterStudioBtn">Pular e abrir o estúdio</button>',
      '        </div>',
      '        <p class="sf-ws-note">Você pode rever esta apresentação sempre que quiser no menu principal.</p>',
      '      </section>',

      '    </div>',
      '  </div>',
      '  <div class="sf-ws-footer">',
      '    <button type="button" class="sf-ws-nav-btn sf-ws-nav-prev" id="sfWsPrevBtn">← Voltar</button>',
      '    <div class="sf-ws-dots" id="sfWsDots"></div>',
      '    <button type="button" class="sf-ws-nav-btn sf-ws-nav-next" id="sfWsNextBtn">Próximo →</button>',
      '  </div>',
      '</div>'
    ].join('\n');

    document.body.appendChild(backdropEl);

    trackEl = document.getElementById('sfWsTrack');
    viewportEl = document.getElementById('sfWsViewport');
    dotsEl = document.getElementById('sfWsDots');
    prevBtn = document.getElementById('sfWsPrevBtn');
    nextBtn = document.getElementById('sfWsNextBtn');
    skipBtn = document.getElementById('sfWsSkipBtn');

    skipBtn.addEventListener('click', () => close(!openedManually));
    document.getElementById('sfWsEnterStudioBtn').addEventListener('click', () => close(!openedManually));
    document.getElementById('sfWsStartGuideBtn').addEventListener('click', () => {
      markSlidesDone(false);
      isOpen = false;
      backdropEl.classList.remove('is-open');
      setTimeout(() => {
        if (!isOpen) backdropEl.classList.add('hidden');
        if (window.SonicForgeTour && typeof window.SonicForgeTour.openMenu === 'function') {
          window.SonicForgeTour.openMenu();
        }
      }, 180);
    });

    prevBtn.addEventListener('click', () => goTo(current - 1));
    nextBtn.addEventListener('click', () => {
      if (current < TOTAL_SLIDES - 1) goTo(current + 1);
      else close(!openedManually);
    });

    backdropEl.addEventListener('click', (e) => {
      if (e.target === backdropEl) close(!openedManually);
    });

    // Swipe / drag with Pointer Events (works with touch and mouse)
    viewportEl.addEventListener('pointerdown', (e) => {
      if (e.target.closest('button')) return;
      dragging = true;
      startX = e.clientX;
      deltaX = 0;
      trackEl.style.transition = 'none';
    });
    window.addEventListener('pointermove', (e) => {
      if (!dragging || !isOpen) return;
      deltaX = e.clientX - startX;
      const w = viewportEl.clientWidth || 1;
      const pct = (deltaX / w) * 100;
      trackEl.style.transform = 'translateX(' + (-(current * 100) + pct) + '%)';
    });
    window.addEventListener('pointerup', () => {
      if (!dragging) return;
      dragging = false;
      const w = viewportEl.clientWidth || 320;
      const threshold = Math.min(80, w * 0.16);
      if (deltaX < -threshold && current < TOTAL_SLIDES - 1) goTo(current + 1);
      else if (deltaX > threshold && current > 0) goTo(current - 1);
      else goTo(current);
    });
    window.addEventListener('pointercancel', () => {
      if (!dragging) return;
      dragging = false;
      goTo(current);
    });
  }

  function renderDots() {
    if (!dotsEl) return;
    dotsEl.innerHTML = '';
    for (let i = 0; i < TOTAL_SLIDES; i++) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'sf-ws-dot' + (i === current ? ' is-active' : '');
      b.setAttribute('aria-label', 'Ir para o slide ' + (i + 1));
      b.addEventListener('click', () => goTo(i));
      dotsEl.appendChild(b);
    }
  }

  function goTo(index) {
    current = Math.max(0, Math.min(TOTAL_SLIDES - 1, index));
    if (trackEl) {
      trackEl.style.transition = 'transform 340ms cubic-bezier(0.22, 1, 0.36, 1)';
      trackEl.style.transform = 'translateX(-' + (current * 100) + '%)';
    }
    if (prevBtn) prevBtn.disabled = current === 0;
    if (nextBtn) nextBtn.textContent = current === TOTAL_SLIDES - 1 ? 'Concluir' : 'Próximo →';
    if (skipBtn) skipBtn.classList.toggle('is-hidden', current === TOTAL_SLIDES - 1);
    renderDots();
  }

  function open(manual) {
    buildModal();
    document.getElementById('btnCloseDrawer')?.click();
    document.getElementById('tourMenuModal')?.classList.add('hidden');
    openedManually = !!manual;
    isOpen = true;
    goTo(0);
    backdropEl.classList.remove('hidden');
    requestAnimationFrame(() => {
      backdropEl.classList.add('is-open');
    });
  }

  function close(alsoMarkTourDone) {
    if (!backdropEl) return;
    markSlidesDone(!!alsoMarkTourDone);
    isOpen = false;
    backdropEl.classList.remove('is-open');
    setTimeout(() => {
      if (!isOpen && backdropEl) backdropEl.classList.add('hidden');
    }, 240);
  }

  window.addEventListener('keydown', (e) => {
    if (!isOpen) return;
    if (e.key === 'Escape') {
      e.preventDefault();
      close(!openedManually);
    } else if (e.key === 'ArrowRight') {
      e.preventDefault();
      if (current < TOTAL_SLIDES - 1) goTo(current + 1);
    } else if (e.key === 'ArrowLeft') {
      e.preventDefault();
      if (current > 0) goTo(current - 1);
    }
  });

  document.addEventListener('DOMContentLoaded', () => {
    document.getElementById('btnDrawerWelcomeSlides')?.addEventListener('click', () => open(true));

    // Primeira abertura automática: exibe apenas para novos usuários (antes do menu do Modo Orientador)
    setTimeout(() => {
      if (!hasSeenSlides() && !hasSeenTour()) {
        open(false);
      }
    }, 650);
  });

  return {
    open: () => open(true),
    close: () => close(false),
    isOpen: () => isOpen,
    shouldShowAuto: () => !hasSeenSlides() && !hasSeenTour()
  };
})();
