/* =========================================================================
   SonicForge PRO 3.1 — Native Feedback & Bug Report Modal (Web3Forms)
   Works on Web/PWA, Windows Electron Desktop, and Android APK.
   Sends suggestions and bug reports straight to Gmail without a backend.
   ========================================================================= */
(function () {
  'use strict';

  const ACCESS_KEY = '9fbe2009-9127-42cc-b2e3-361a123b5380';
  const ENDPOINT = 'https://api.web3forms.com/submit';
  const APP_VERSION = '3.1';

  function detectPlatformLabel() {
    const ua = navigator.userAgent || '';
    const isElectron = !!(window.sonicforgeDesktop || /Electron/i.test(ua));
    const isCapacitor = !!(window.Capacitor && window.Capacitor.isNativePlatform && window.Capacitor.isNativePlatform());
    const isAndroid = /Android/i.test(ua);
    const isIOS = /iPad|iPhone|iPod/i.test(ua);
    const isStandalone = window.matchMedia && window.matchMedia('(display-mode: standalone)').matches;

    if (isElectron) return 'Windows Desktop (Electron)';
    if (isCapacitor) return 'Android APK';
    if (isAndroid) return isStandalone ? 'PWA Android' : 'Web Android';
    if (isIOS) return isStandalone ? 'PWA iOS' : 'Web iOS';
    return isStandalone ? 'PWA Desktop' : 'Web Desktop';
  }

  function init() {
    const modal = document.getElementById('feedbackModal');
    const openBtn = document.getElementById('btnDrawerFeedback');
    const closeBtn = document.getElementById('btnCloseFeedback');
    const cancelBtn = document.getElementById('btnCancelFeedback');
    const sendBtn = document.getElementById('btnSendFeedback');
    const form = document.getElementById('feedbackForm');
    const typeEl = document.getElementById('fbType');
    const nameEl = document.getElementById('fbName');
    const emailEl = document.getElementById('fbEmail');
    const msgEl = document.getElementById('fbMessage');
    const envEl = document.getElementById('fbEnvInfo');
    const statusEl = document.getElementById('fbStatus');

    if (!modal || !form || !sendBtn) return;

    let sending = false;

    const setStatus = (text, kind = '') => {
      if (!statusEl) return;
      statusEl.textContent = text;
      statusEl.className = 'fb-status' + (kind ? ` is-${kind}` : '');
    };

    const open = (prefill) => {
      document.getElementById('btnCloseDrawer')?.click();
      const platform = detectPlatformLabel();
      if (envEl) envEl.textContent = `Versão ${APP_VERSION} • ${platform}`;
      setStatus('');
      if (prefill && prefill.code) {
        if (typeEl) typeEl.value = 'Reportar bug / erro';
        const lines = [
          `Código do erro: ${prefill.code} — ${prefill.title || ''}`,
          prefill.cause ? `Possível causa: ${prefill.cause}` : '',
          prefill.detail ? `Detalhe técnico: ${prefill.detail}` : '',
          '',
          'Descreva o que você estava fazendo quando ocorreu:'
        ].filter(Boolean);
        if (msgEl) msgEl.value = lines.join('\n') + '\n';
      }
      modal.classList.remove('hidden');
      setTimeout(() => {
        if (msgEl) {
          msgEl.focus();
          if (prefill && prefill.code) {
            msgEl.setSelectionRange(msgEl.value.length, msgEl.value.length);
          }
        }
      }, 80);
    };

    window.SonicForgeFeedback = {
      openReport: (errObj) => open(errObj || { code: 'SF-SYS-001', title: 'Erro reportado' })
    };

    const close = () => {
      if (sending) return;
      modal.classList.add('hidden');
    };

    openBtn?.addEventListener('click', open);
    closeBtn?.addEventListener('click', close);
    cancelBtn?.addEventListener('click', close);
    modal.addEventListener('click', (e) => {
      if (e.target === modal) close();
    });
    window.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && !modal.classList.contains('hidden')) close();
    });

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (sending) return;

      const type = typeEl ? typeEl.value : 'Sugestão de melhoria';
      const name = (nameEl?.value || '').trim();
      const email = (emailEl?.value || '').trim();
      const message = (msgEl?.value || '').trim();

      if (message.length < 8) {
        setStatus('Descreva sua sugestão ou problema com pelo menos 8 caracteres.', 'error');
        msgEl?.focus();
        return;
      }

      if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        setStatus('Informe um e-mail válido ou deixe o campo em branco.', 'error');
        emailEl?.focus();
        return;
      }

      if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        setStatus('Sem conexão com a internet. Conecte-se para enviar.', 'error');
        return;
      }

      const platform = detectPlatformLabel();
      const payload = {
        access_key: ACCESS_KEY,
        subject: `[SonicForge PRO ${APP_VERSION}] ${type} — ${platform}`,
        from_name: name || 'Usuário SonicForge PRO',
        botcheck: false,
        message: [
          `Tipo: ${type}`,
          `Plataforma: ${platform}`,
          `Versão: ${APP_VERSION}`,
          `Tela: ${window.innerWidth}x${window.innerHeight}`,
          `Data: ${new Date().toLocaleString('pt-BR')}`,
          email ? `E-mail para retorno: ${email}` : 'E-mail para retorno: (não informado)',
          '',
          'Mensagem:',
          message
        ].join('\n')
      };
      if (email) payload.replyto = email;

      sending = true;
      sendBtn.disabled = true;
      sendBtn.textContent = 'Enviando...';
      setStatus('Enviando mensagem...', '');

      try {
        const resp = await fetch(ENDPOINT, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Accept': 'application/json'
          },
          body: JSON.stringify(payload)
        });
        const data = await resp.json().catch(() => ({}));

        if (resp.ok && data && data.success) {
          setStatus('Mensagem enviada com sucesso! Obrigado por ajudar a melhorar o SonicForge PRO.', 'ok');
          if (msgEl) msgEl.value = '';
          const toast = document.getElementById('toast');
          if (toast) {
            toast.textContent = 'Feedback enviado com sucesso!';
            toast.classList.remove('hidden');
            setTimeout(() => toast.classList.add('hidden'), 3000);
          }
          setTimeout(() => {
            sending = false;
            sendBtn.disabled = false;
            sendBtn.textContent = 'Enviar';
            modal.classList.add('hidden');
          }, 1400);
          return;
        }

        const errMsg = (data && data.message) ? data.message : 'Não foi possível enviar agora. Tente novamente.';
        setStatus(errMsg, 'error');
      } catch (_) {
        setStatus('Falha de conexão ao enviar. Verifique sua internet e tente novamente.', 'error');
      }

      sending = false;
      sendBtn.disabled = false;
      sendBtn.textContent = 'Enviar';
    });
  }

  document.addEventListener('DOMContentLoaded', init);
})();
