/* =========================================================================
   SonicForge PRO 3.0 — Smart PWA Device Detector & Theme Manager
   Identifies Windows, macOS, Linux, Android, iOS, Electron Desktop, or
   installed Standalone PWA and adapts manifest + UI + install flow.
   ========================================================================= */
const SonicForgePlatform = (() => {
  'use strict';

  const THEME_STORAGE_KEY = 'sonicforge_theme_v3';
  const THEMES = [
    { id: 'astral', label: 'Astral Neon', desc: 'Matte escuro com anéis magenta/violeta', metaColor: '#111116' },
    { id: 'soundwave', label: 'SoundWave Glass', desc: 'Glassmorphism índigo/azul vibrante', metaColor: '#0e1330' },
    { id: 'puremix', label: 'PureMix Studio', desc: 'Console analógico 4 bandas', metaColor: '#16161a' },
    { id: 'prism', label: 'Prism Light', desc: 'Glassmorphism lavanda claro', metaColor: '#8d9bf5' }
  ];

  let deferredPrompt = null;
  let deviceInfo = null;

  function detectDevice() {
    const ua = navigator.userAgent || '';
    const platform = (navigator.userAgentData && navigator.userAgentData.platform) || navigator.platform || '';
    const isElectron = !!(window.sonicforgeDesktop || /Electron/i.test(ua));
    const isCapacitor = !!(window.Capacitor && window.Capacitor.isNativePlatform && window.Capacitor.isNativePlatform());
    const isIOS = /iPad|iPhone|iPod/i.test(ua) || (platform === 'MacIntel' && navigator.maxTouchPoints > 1);
    const isAndroid = /Android/i.test(ua);
    const isWindows = /Win/i.test(platform) || /Windows NT/i.test(ua);
    const isMac = !isIOS && (/Mac/i.test(platform) || /Macintosh/i.test(ua));
    const isLinux = !isAndroid && (/Linux/i.test(platform) || /Linux/i.test(ua));
    const isMobileUA = isAndroid || isIOS || /Mobi/i.test(ua);
    const isTablet = /iPad|Tablet/i.test(ua) || (isAndroid && !/Mobile/i.test(ua));
    const isSmallScreen = window.matchMedia('(max-width: 960px)').matches;
    const isMobile = !isElectron && (isMobileUA || isSmallScreen);
    const isStandalone = window.matchMedia('(display-mode: standalone)').matches ||
      window.matchMedia('(display-mode: window-controls-overlay)').matches ||
      navigator.standalone === true;

    let osName = 'Web';
    let targetLabel = 'Web / Desktop';
    let manifestFile = 'manifest.json';
    let variant = 'web-desktop';

    if (isElectron) {
      osName = 'Windows App';
      targetLabel = 'Desktop Nativo (Electron)';
      manifestFile = 'manifest-windows.json';
      variant = 'windows-app';
    } else if (isCapacitor || isAndroid) {
      osName = isTablet ? 'Android Tablet' : 'Android';
      targetLabel = isCapacitor ? 'App Android Nativo' : (isTablet ? 'PWA Tablet Android' : 'PWA Smartphone Android');
      manifestFile = 'manifest-mobile.json';
      variant = 'android';
    } else if (isIOS) {
      osName = isTablet ? 'iPadOS' : 'iOS (iPhone)';
      targetLabel = isTablet ? 'PWA iPadOS' : 'PWA iPhone (Safari)';
      manifestFile = 'manifest-mobile.json';
      variant = 'ios';
    } else if (isWindows) {
      osName = 'Windows';
      targetLabel = 'PWA Windows Desktop';
      manifestFile = 'manifest-windows.json';
      variant = 'windows';
    } else if (isMac) {
      osName = 'macOS';
      targetLabel = 'PWA macOS Desktop';
      manifestFile = 'manifest-windows.json';
      variant = 'macos';
    } else if (isLinux) {
      osName = 'Linux';
      targetLabel = 'PWA Linux Desktop';
      manifestFile = 'manifest-windows.json';
      variant = 'linux';
    }

    return {
      osName,
      targetLabel,
      manifestFile,
      variant,
      isElectron,
      isCapacitor,
      isIOS,
      isAndroid,
      isWindows,
      isMac,
      isLinux,
      isTablet,
      isMobile,
      isDesktop: !isMobile,
      isStandalone,
      canAutoInstall: !isElectron && !isCapacitor && !isStandalone && !isIOS
    };
  }

  function applyDeviceClasses(info) {
    const root = document.documentElement;
    const classes = [
      'device-windows', 'device-macos', 'device-linux', 'device-android', 'device-ios',
      'device-electron', 'device-capacitor', 'device-mobile', 'device-desktop',
      'device-tablet', 'display-standalone', 'display-browser'
    ];
    root.classList.remove(...classes);

    if (info.isElectron) root.classList.add('device-electron');
    if (info.isCapacitor) root.classList.add('device-capacitor');
    if (info.isWindows) root.classList.add('device-windows');
    if (info.isMac) root.classList.add('device-macos');
    if (info.isLinux) root.classList.add('device-linux');
    if (info.isAndroid) root.classList.add('device-android');
    if (info.isIOS) root.classList.add('device-ios');
    if (info.isTablet) root.classList.add('device-tablet');
    root.classList.add(info.isMobile ? 'device-mobile' : 'device-desktop');
    root.classList.add(info.isStandalone ? 'display-standalone' : 'display-browser');

    root.setAttribute('data-platform', info.variant);
  }

  function applyAdaptiveManifest(info) {
    let link = document.querySelector('link[rel="manifest"]');
    if (!link) {
      link = document.createElement('link');
      link.rel = 'manifest';
      document.head.appendChild(link);
    }
    if (link.getAttribute('href') !== info.manifestFile) {
      link.setAttribute('href', info.manifestFile);
    }
  }

  function updateInstallUI() {
    const info = deviceInfo || detectDevice();
    const btnTop = document.getElementById('btnInstallPwa');
    const lblTop = document.getElementById('btnInstallPwaLabel');
    const badgeEl = document.getElementById('pwaDeviceBadge');
    const modalTarget = document.getElementById('pwaModalTarget');
    const modalStatus = document.getElementById('pwaModalStatus');
    const modalManifest = document.getElementById('pwaModalManifest');
    const modalAction = document.getElementById('btnPwaModalInstall');
    const iosHint = document.getElementById('pwaIosHint');
    const installedHint = document.getElementById('pwaInstalledHint');

    if (badgeEl) {
      badgeEl.textContent = info.isElectron
        ? 'WIN APP'
        : info.isStandalone
          ? `${info.osName} • APP`
          : info.osName.toUpperCase();
    }

    if (btnTop && lblTop) {
      if (info.isElectron || info.isCapacitor || info.isStandalone) {
        btnTop.classList.add('is-installed');
        lblTop.textContent = info.isElectron ? 'Desktop' : 'Instalado';
        btnTop.title = `Executando como ${info.targetLabel}`;
      } else {
        btnTop.classList.remove('is-installed');
        lblTop.textContent = info.isMobile ? 'Instalar App' : 'Instalar PC';
        btnTop.title = `Instalar versão adequada: ${info.targetLabel}`;
      }
    }

    if (modalTarget) modalTarget.textContent = info.targetLabel;
    if (modalManifest) modalManifest.textContent = info.manifestFile;
    if (modalStatus) {
      if (info.isElectron) modalStatus.textContent = 'App Desktop Windows (Electron)';
      else if (info.isCapacitor) modalStatus.textContent = 'App Android Nativo (Capacitor)';
      else if (info.isStandalone) modalStatus.textContent = 'PWA Instalado (Modo Standalone)';
      else if (deferredPrompt) modalStatus.textContent = 'Pronto para instalação em 1 clique';
      else if (info.isIOS) modalStatus.textContent = 'Instalação manual via Safari (iOS)';
      else modalStatus.textContent = 'Executando no navegador';
    }

    if (iosHint) iosHint.classList.toggle('hidden', !(info.isIOS && !info.isStandalone));
    if (installedHint) installedHint.classList.toggle('hidden', !(info.isElectron || info.isCapacitor || info.isStandalone));

    if (modalAction) {
      const hideBtn = info.isElectron || info.isCapacitor || info.isStandalone || (info.isIOS && !deferredPrompt);
      modalAction.classList.toggle('hidden', hideBtn);
      modalAction.textContent = info.isMobile
        ? `Instalar para ${info.osName}`
        : `Instalar Versão ${info.osName}`;
    }
  }

  async function triggerInstall() {
    const info = deviceInfo || detectDevice();
    if (deferredPrompt) {
      try {
        deferredPrompt.prompt();
        const choice = await deferredPrompt.userChoice;
        if (choice && choice.outcome === 'accepted') {
          deferredPrompt = null;
          const toast = document.getElementById('toast');
          if (toast) {
            toast.textContent = `SonicForge PRO 3.0 instalado para ${info.osName}!`;
            toast.classList.remove('hidden');
            setTimeout(() => toast.classList.add('hidden'), 3200);
          }
          closeModal();
        }
      } catch (_) {}
      updateInstallUI();
      return;
    }
    openModal();
  }

  function openModal() {
    updateInstallUI();
    document.getElementById('pwaInstallModal')?.classList.remove('hidden');
  }

  function closeModal() {
    document.getElementById('pwaInstallModal')?.classList.add('hidden');
  }

  function setTheme(themeId) {
    const valid = THEMES.find(t => t.id === themeId) || THEMES[0];
    document.documentElement.setAttribute('data-theme', valid.id);
    const metaTheme = document.querySelector('meta[name="theme-color"]');
    if (metaTheme) metaTheme.setAttribute('content', valid.metaColor);
    try { localStorage.setItem(THEME_STORAGE_KEY, valid.id); } catch (_) {}

    document.querySelectorAll('[data-theme-pick]').forEach(btn => {
      const active = btn.getAttribute('data-theme-pick') === valid.id;
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-pressed', String(active));
    });

    const themeSel = document.getElementById('themeSelect');
    if (themeSel && themeSel.value !== valid.id) themeSel.value = valid.id;
  }

  function getInitialTheme() {
    try {
      const saved = localStorage.getItem(THEME_STORAGE_KEY);
      if (saved && THEMES.some(t => t.id === saved)) return saved;
    } catch (_) {}
    return 'astral';
  }

  function applyUrlParams() {
    try {
      const params = new URLSearchParams(window.location.search);
      const mode = params.get('mode');
      if (mode === 'editor') document.getElementById('tabEditor')?.click();
      else if (mode === 'converter') document.getElementById('tabConverter')?.click();
      const pl = params.get('pl');
      if (pl === 'master') document.getElementById('plModeMasterBtn')?.click();
      else if (pl === 'mixer') document.getElementById('plModeMixerBtn')?.click();
      else if (pl === 'pro') document.getElementById('plModeProBtn')?.click();
    } catch (_) {}
  }

  function bindUI() {
    document.getElementById('btnInstallPwa')?.addEventListener('click', () => {
      if (deferredPrompt) triggerInstall();
      else openModal();
    });
    document.getElementById('btnClosePwaModal')?.addEventListener('click', closeModal);
    document.getElementById('btnClosePwaModalFooter')?.addEventListener('click', closeModal);
    document.getElementById('btnPwaModalInstall')?.addEventListener('click', triggerInstall);
    document.getElementById('pwaInstallModal')?.addEventListener('click', (e) => {
      if (e.target && e.target.id === 'pwaInstallModal') closeModal();
    });

    document.getElementById('themeSelect')?.addEventListener('change', (e) => {
      setTheme(e.target.value);
    });
    document.querySelectorAll('[data-theme-pick]').forEach(btn => {
      btn.addEventListener('click', () => setTheme(btn.getAttribute('data-theme-pick')));
    });

    // Auto-close sleek dropdown menus after action or outside click
    document.querySelectorAll('.sf-dropdown .sf-dd-item').forEach(btn => {
      btn.addEventListener('click', () => {
        const dd = btn.closest('details.sf-dropdown');
        if (dd) dd.removeAttribute('open');
      });
    });
    document.addEventListener('click', (e) => {
      document.querySelectorAll('details.sf-dropdown[open]').forEach(dd => {
        if (!dd.contains(e.target)) dd.removeAttribute('open');
      });
    });

    // Single source of truth to keep Bottom Nav, Drawer & Top Tabs synchronized
    // AND persist the active view across page reloads (F5 / refresh)
    const NAV_STATE_KEY = 'sonicforge_nav_state_v3';
    const saveNavState = (mainTab, plMode, mobTab) => {
      try {
        const cur = JSON.parse(localStorage.getItem(NAV_STATE_KEY) || '{}');
        localStorage.setItem(NAV_STATE_KEY, JSON.stringify({
          mainTab: mainTab || cur.mainTab || 'player',
          plMode: plMode || cur.plMode || 'simple',
          mobTab: mobTab || cur.mobTab || 'both'
        }));
      } catch (_) {}
    };

    const syncNavHighlight = (dest) => {
      const bottomKey = (dest === 'simple' || dest === 'mixer' || dest === 'player')
        ? 'player'
        : (dest === 'pro' || dest === 'dj')
          ? 'dj'
          : dest;
      document.querySelectorAll('[data-bottom-nav]').forEach(b => {
        b.classList.toggle('active', b.getAttribute('data-bottom-nav') === bottomKey);
      });
      document.querySelectorAll('[data-drawer-nav]').forEach(b => {
        const d = b.getAttribute('data-drawer-nav');
        b.classList.toggle('active', d === dest || (dest === 'player' && d === 'simple') || (dest === 'dj' && d === 'pro'));
      });
      if (dest === 'editor' || dest === 'converter') saveNavState(dest);
      else if (dest === 'player') saveNavState('player');
      else if (['simple', 'master', 'mixer', 'pro'].includes(dest)) saveNavState('player', dest);
      else if (dest === 'dj') saveNavState('player', 'pro');
    };

    // Slide-Over Navigation Drawer
    const drawer = document.getElementById('appDrawer');
    const drawerBackdrop = document.getElementById('appDrawerBackdrop');
    const openDrawer = () => {
      drawer?.classList.remove('hidden');
      drawerBackdrop?.classList.remove('hidden');
    };
    const closeDrawer = () => {
      drawer?.classList.add('hidden');
      drawerBackdrop?.classList.add('hidden');
    };
    document.getElementById('btnOpenDrawer')?.addEventListener('click', openDrawer);
    document.getElementById('btnCloseDrawer')?.addEventListener('click', closeDrawer);
    drawerBackdrop?.addEventListener('click', closeDrawer);
    document.getElementById('btnDrawerInstallPwa')?.addEventListener('click', () => {
      closeDrawer();
      openModal();
    });
    document.querySelectorAll('[data-drawer-nav]').forEach(btn => {
      btn.addEventListener('click', () => {
        const dest = btn.getAttribute('data-drawer-nav');
        closeDrawer();
        syncNavHighlight(dest);
        if (dest === 'editor') {
          document.getElementById('tabEditor')?.click();
        } else if (dest === 'converter') {
          document.getElementById('tabConverter')?.click();
        } else {
          document.getElementById('tabPlayer')?.click();
          if (window.MusicPlayer && typeof window.MusicPlayer.setPlayerMode === 'function') {
            window.MusicPlayer.setPlayerMode(dest);
          }
          const layoutEl = document.getElementById('playerLayout');
          if (layoutEl) {
            layoutEl.setAttribute('data-mob-tab', (dest === 'simple' || dest === 'pro') ? 'both' : dest);
          }
          document.querySelectorAll('#plMobileNav .pl-mob-tab').forEach(b => {
            const mt = b.getAttribute('data-mob-tab');
            b.classList.toggle('active', mt === ((dest === 'simple' || dest === 'pro') ? 'both' : dest));
          });
        }
      });
    });

    // Bottom Mobile Navigation Bar (SoundWave Glass inspired)
    document.querySelectorAll('[data-bottom-nav]').forEach(btn => {
      btn.addEventListener('click', () => {
        const target = btn.getAttribute('data-bottom-nav');
        syncNavHighlight(target);
        if (target === 'player') {
          document.getElementById('tabPlayer')?.click();
          document.getElementById('plModeSimpleBtn')?.click();
          const layoutEl = document.getElementById('playerLayout');
          if (layoutEl) layoutEl.setAttribute('data-mob-tab', 'both');
        } else if (target === 'master') {
          document.getElementById('tabPlayer')?.click();
          document.getElementById('plModeMasterBtn')?.click();
          const layoutEl = document.getElementById('playerLayout');
          if (layoutEl) layoutEl.setAttribute('data-mob-tab', 'master');
        } else if (target === 'dj') {
          document.getElementById('tabPlayer')?.click();
          document.getElementById('plModeProBtn')?.click();
          const layoutEl = document.getElementById('playerLayout');
          if (layoutEl) layoutEl.setAttribute('data-mob-tab', 'both');
        } else if (target === 'editor') {
          document.getElementById('tabEditor')?.click();
        } else if (target === 'converter') {
          document.getElementById('tabConverter')?.click();
        }
      });
    });

    // Keep Bottom Nav & Drawer synced when top tabs, mode pills, or quick tools are clicked
    document.getElementById('tabPlayer')?.addEventListener('click', () => syncNavHighlight('player'));
    document.getElementById('tabEditor')?.addEventListener('click', () => syncNavHighlight('editor'));
    document.getElementById('tabConverter')?.addEventListener('click', () => syncNavHighlight('converter'));
    document.getElementById('plModeSimpleBtn')?.addEventListener('click', () => syncNavHighlight('simple'));
    document.getElementById('plModeMasterBtn')?.addEventListener('click', () => syncNavHighlight('master'));
    document.getElementById('plModeMixerBtn')?.addEventListener('click', () => syncNavHighlight('mixer'));
    document.getElementById('plModeProBtn')?.addEventListener('click', () => syncNavHighlight('pro'));
    document.querySelectorAll('[data-quick-tool]').forEach(btn => {
      btn.addEventListener('click', () => {
        const tool = btn.getAttribute('data-quick-tool');
        if (tool !== 'list') syncNavHighlight(tool);
      });
    });
    // Restore last active screen/mode on reload (or default to simple)
    let restoredOnInit = false;
    try {
      const params = new URLSearchParams(window.location.search);
      const hasUrlParam = params.has('mode') || params.has('pl');
      if (!hasUrlParam) {
        const saved = JSON.parse(localStorage.getItem(NAV_STATE_KEY) || 'null');
        if (saved && saved.mainTab) {
          restoredOnInit = true;
          setTimeout(() => {
            if (saved.mainTab === 'editor') {
              document.getElementById('tabEditor')?.click();
            } else if (saved.mainTab === 'converter') {
              document.getElementById('tabConverter')?.click();
            } else {
              document.getElementById('tabPlayer')?.click();
              const targetMode = ['simple', 'master', 'mixer', 'pro'].includes(saved.plMode) ? saved.plMode : 'simple';
              if (window.MusicPlayer && typeof window.MusicPlayer.setPlayerMode === 'function') {
                window.MusicPlayer.setPlayerMode(targetMode);
              }
              syncNavHighlight(targetMode);
              const layoutEl = document.getElementById('playerLayout');
              if (layoutEl && saved.mobTab) {
                layoutEl.setAttribute('data-mob-tab', saved.mobTab);
              }
            }
          }, 90);
        }
      }
    } catch (_) {}
    if (!restoredOnInit) syncNavHighlight('simple');

    window.addEventListener('beforeinstallprompt', (e) => {
      e.preventDefault();
      deferredPrompt = e;
      updateInstallUI();
    });

    window.addEventListener('appinstalled', () => {
      deferredPrompt = null;
      deviceInfo = detectDevice();
      deviceInfo.isStandalone = true;
      applyDeviceClasses(deviceInfo);
      updateInstallUI();
    });

    window.addEventListener('resize', () => {
      const next = detectDevice();
      if (next.isMobile !== deviceInfo.isMobile) {
        deviceInfo = next;
        applyDeviceClasses(deviceInfo);
        updateInstallUI();
      }
    });
  }

  function init() {
    deviceInfo = detectDevice();
    applyDeviceClasses(deviceInfo);
    applyAdaptiveManifest(deviceInfo);
    setTheme(getInitialTheme());
    bindUI();
    updateInstallUI();
    setTimeout(applyUrlParams, 80);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }

  return {
    getDeviceInfo: () => deviceInfo || detectDevice(),
    setTheme,
    getThemes: () => THEMES,
    openInstallModal: openModal,
    triggerInstall
  };
})();

window.SonicForgePlatform = SonicForgePlatform;
