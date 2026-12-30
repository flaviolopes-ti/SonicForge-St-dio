/* SonicForge PRO 3.1 - (c) 2026 Flavio Lopes (Braganca). Todos os direitos reservados.
   Modo Orientador Completo: Player Simples, Master Rack EQ, Mesa Pro, DJ PRO, Editor Multifaixa & Conversor */
window.SonicForgeTour = (function () {
  'use strict';

  const STORAGE_KEY = 'sonicforge_onboarding_done_v2';
  let active = false;
  let steps = [];
  let idx = 0;
  let backdropEl = null;
  let ringEl = null;
  let bubbleEl = null;
  let arrowEl = null;

  function isVisible(el) {
    if (!el) return false;
    const cs = window.getComputedStyle(el);
    if (cs.display === 'none' || cs.visibility === 'hidden' || parseFloat(cs.opacity) === 0) return false;
    const r = el.getBoundingClientRect();
    return r.width > 4 && r.height > 4;
  }

  const TOURS = {
    player: {
      tabId: 'tabPlayer',
      plModeBtnId: 'plModeSimpleBtn',
      steps: [
        {
          selectors: ['label[for="plFileInput"]'],
          title: 'Player Simples • Adicionar Músicas',
          text: 'Toque em "+ Adicionar" para carregar uma ou várias faixas do aparelho. As playlists são organizadas de A–Z sem duplicar arquivos.'
        },
        {
          selectors: ['#plBtnScanFolder', '#plMoreMenuBtn', '.playlist-topbar'],
          title: 'Player Simples • Escanear Pastas',
          text: 'Use "Escanear Pasta / Disco" para importar pastas e subpastas inteiras automaticamente.'
        },
        {
          selectors: ['#plBtnPlayPause'],
          title: 'Player Simples • Tocar e Pausar',
          text: 'Controla a reprodução principal. No Android APK, o motor nativo mantém o áudio fluido mesmo com a tela bloqueada.'
        },
        {
          selectors: ['#plBtnPrev', '#plBtnNext'],
          title: 'Player Simples • Navegar nas Faixas',
          text: 'Troque rapidamente entre a faixa anterior e a próxima da playlist ativa.'
        },
        {
          selectors: ['#plBtnShuffle', '#plBtnRepeat'],
          title: 'Player Simples • Aleatório e Repetição',
          text: 'Ative Shuffle (aleatório) ou alterne entre desligado, repetir lista inteira e repetir uma faixa.'
        },
        {
          selectors: ['#plVisBar'],
          title: 'Player Simples • 5 Visualizadores',
          text: 'Alterne ao vivo entre Barras, Onda, Espelho, Circular e LED sem interromper a música.'
        },
        {
          selectors: ['#plModeMasterBtn', '#plModeMixerBtn', '#plModeProBtn', '#plMobileNav'],
          title: 'Player • Todos os Modos de Estúdio',
          text: 'Alterne a qualquer momento entre Player Simples, Equalizador Master, Mesa Pro e DJ PRO (sem perder a música em execução).'
        }
      ]
    },

    master: {
      tabId: 'tabPlayer',
      plModeBtnId: 'plModeMasterBtn',
      steps: [
        {
          selectors: ['#plModeMasterBtn'],
          title: 'Master Rack EQ • Modo Ativo',
          text: 'O Master Rack oferece equalização harmônica de 4 bandas (LOW, LOW-MID, HIGH-MID e AIR/HI) com visual de console analógico.'
        },
        {
          selectors: ['.mr-presets', '#plMasterRackPanel'],
          title: 'Master Rack EQ • Presets e Espectro',
          text: 'Escolha presets prontos (Flat, Vocals, Bass, Smooth, Low-End) e acompanhe o espectro colorido em tempo real.'
        },
        {
          selectors: ['.mr-bands-grid', '#plMasterRackPanel'],
          title: 'Master Rack EQ • 4 Bandas Independentes',
          text: 'Ajuste o ganho de cada faixa de frequência, alterne o caráter sonoro (ex.: Thick/Punch) e use Solo (S) ou Mute (M) por banda.'
        },
        {
          selectors: ['.mr-console-deck', '#plMasterRackPanel'],
          title: 'Master Rack EQ • Drive, VU e Faders',
          text: 'Controle o Drive central, monitoração estéreo nos medidores VU e faders finais de volume, agudos e eco.'
        }
      ]
    },

    mixer: {
      tabId: 'tabPlayer',
      plModeBtnId: 'plModeMixerBtn',
      steps: [
        {
          selectors: ['#plModeMixerBtn'],
          title: 'Mesa Pro • Mixer de Som',
          text: 'A Mesa Pro entrega controles de estúdio inspirados em consoles clássicos para moldar cada detalhe do áudio.'
        },
        {
          selectors: ['#plClassicMixerPanel'],
          title: 'Mesa Pro • Canais, EQ e Efeitos',
          text: 'Use os faders de volume, equalizador de graves/médios/agudos, panorama (Pan) e efeitos em tempo real com resposta imediata.'
        },
        {
          selectors: ['#plModeProBtn', '#plModeSimpleBtn'],
          title: 'Mesa Pro • Troca Livre de Modos',
          text: 'Volte ao Player Simples ou avance para o Console DJ PRO mantendo o controle total da sua playlist.'
        }
      ]
    },

    djpro: {
      tabId: 'tabPlayer',
      plModeBtnId: 'plModeProBtn',
      steps: [
        {
          selectors: ['#plModeProBtn'],
          title: 'DJ PRO • Console Dual-Deck',
          text: 'Módulo profissional para discotecagem ao vivo com dois Decks independentes (Deck A e Deck B).'
        },
        {
          selectors: ['#djDeckA', '#plProMixerPanel'],
          title: 'DJ PRO • Deck A & Jog Wheel',
          text: 'Carregue uma música no Deck A, analise o Auto-BPM/Beatgrid, faça scratch ou ajuste o tempo pela Jog Wheel e use Hot Cues e Loops.'
        },
        {
          selectors: ['#djDeckB', '#plProMixerPanel'],
          title: 'DJ PRO • Deck B & Sync',
          text: 'Carregue outra faixa no Deck B e use Beat Sync e Key Lock para mixar em perfeita sincronia de andamento.'
        },
        {
          selectors: ['.dj-center-mixer', '#plProMixerPanel'],
          title: 'DJ PRO • Mixer Central & Crossfader',
          text: 'Use os EQs, filtros bipolares, EQ Kill, Crossfader suave, Auto-Mix e PFL Cue para transições profissionais.'
        }
      ]
    },

    editor: {
      tabId: 'tabEditor',
      steps: [
        {
          selectors: ['label[for="fileInputMain"]'],
          title: 'Editor • Abrir Áudio',
          text: 'Carregue músicas (MP3, WAV, FLAC, OGG, M4A, etc.). Novos áudios entram automaticamente na próxima faixa vazia (Faixa 1 → 2 → 3) sem parar o que está tocando.'
        },
        {
          selectors: ['#btnPlayPause', '#btnStop', '#btnRecord'],
          title: 'Editor • Transporte e Gravação',
          text: 'Play/Pause/Stop controlam o mix das faixas juntas. O botão vermelho grava áudio direto do microfone. O áudio só para quando você aciona Pause ou Stop!'
        },
        {
          selectors: ['#btnClearEditor'],
          title: 'Editor • Limpar Editor (Novo Projeto)',
          text: 'Use "Limpar Editor" para zerar todas as faixas, histórico e backup e começar uma nova edição limpa. Ao exportar um arquivo, o app também pergunta se deseja limpar.'
        },
        {
          selectors: ['#edMultitrackPanel'],
          title: 'Editor • Estúdio Multifaixa (3 Faixas)',
          text: 'Trabalhe com até 3 faixas independentes (ex.: voz principal, back vocal e violão). Clicar em outra faixa para editar NÃO interrompe a música que está tocando!'
        },
        {
          selectors: ['[data-mt-play="0"]', '[data-mt-stop="0"]'],
          title: 'Editor • Play/Pause e Stop por Faixa',
          text: 'Cada faixa tem seu próprio ▶/⏸ e ■. Acionar ▶ de outra faixa coloca as duas (ou três) para tocar juntas até você pausar ou parar.'
        },
        {
          selectors: ['[data-mt-mute="0"]', '[data-mt-solo="0"]'],
          title: 'Editor • Mute (M) e Solo (S) em Tempo Real',
          text: 'Ative/desative Mute ou Solo e ajuste Volume e Pan com resposta instantânea durante a reprodução, sem estalos.'
        },
        {
          selectors: ['#btnMtDragMode'],
          title: 'Editor • Mover Faixas na Tela',
          text: 'Ative "Mover Faixas" (ou arraste direto pela alça ✥ no topo de cada onda) para deslizar qualquer faixa para esquerda ou direita no mouse ou no toque.'
        },
        {
          selectors: ['#btnMtAutoSync', '#btnMtResetSync'],
          title: 'Editor • Sincronização Inteligente',
          text: '"Sincronizar (Auto)" analisa os picos/energia das Faixas 2 e 3 em relação à Faixa 1 para alinhá-las automaticamente. "Zerar Sync" volta tudo para 0.00s.'
        },
        {
          selectors: ['#btnMtMixExport'],
          title: 'Editor • Unir Faixas (Mix)',
          text: 'Combine as faixas audíveis em um único arquivo final (já aplicando Volume, Pan, Offset e efeitos de cada faixa com limiter suave contra saturação).'
        },
        {
          selectors: ['#waveformCanvas'],
          title: 'Editor • Timeline Visual (1 Onda por Faixa)',
          text: 'Cada faixa aparece em uma única onda colorida (F1 magenta, F2 violeta, F3 ciano) na posição exata de entrada. Arraste a alça superior com linha guia para alinhar no detalhe.'
        },
        {
          selectors: ['#btnMarkIn', '#btnMarkOut'],
          title: 'Editor • Seleção Precisa de Trechos',
          text: 'Use "[ Início" e "Fim ]" (ou arraste sobre a parte inferior da onda) para marcar trechos exatos e aplicar cortes ou efeitos.'
        },
        {
          selectors: ['#btnCut', '#btnTrim', '#btnFadeIn'],
          title: 'Editor • Ferramentas de Edição Independentes',
          text: 'Recortar, Copiar, Colar, Excluir, Aparar (Trim), Silenciar, Fade In/Out, Normalizar, Reverter e Cortar Silêncio atuam apenas na faixa selecionada.'
        },
        {
          selectors: ['#btnUndo', '#btnRedo'],
          title: 'Editor • Desfazer e Refazer por Faixa',
          text: 'Cada faixa possui seu próprio histórico de Undo/Redo para experimentar edições com total segurança.'
        },
        {
          selectors: ['#spectrumCanvas', '#edVisMode'],
          title: 'Editor • Visualizador Compacto & VU',
          text: 'Acompanhe o espectro sonoro em tempo real (5 estilos visuais) e os níveis estéreo (L/R) enquanto ajusta suas faixas.'
        },
        {
          selectors: ['#chkEdAutoSave', '#btnEdSaveNow'],
          title: 'Editor • Salvamento Automático',
          text: 'Ative o auto-save (15s a 5 min) para proteger seu projeto localmente e restaurar automaticamente caso feche o app.'
        },
        {
          selectors: ['#rackActiveTrackBadge', '#dspSidebarAccordion'],
          title: 'Editor • Rack Independente por Faixa',
          text: 'O badge colorido mostra qual faixa você está ajustando. Cada faixa salva seus próprios 19 parâmetros de EQ, Compressor, Reverb, Delay, Drive e modulações.'
        },
        {
          selectors: ['#btnFxCompareAB', '#chkLiveFx'],
          title: 'Editor • Tempo Real e Comparação A/B',
          text: 'Ouça todos os ajustes do Rack em tempo real ANTES de aplicar. Use "A/B: Com Efeitos / Original" para comparar instantaneamente com o áudio original sem parar a música.'
        },
        {
          selectors: ['#btnApplyFx'],
          title: 'Editor • Aplicar à Faixa Selecionada',
          text: 'Quando aprovar o som na comparação A/B, clique em "Aplicar à Faixa X" para gravar os efeitos definitivamente apenas naquela faixa.'
        },
        {
          selectors: ['#btnOpenExport'],
          title: 'Editor • Exportar / Converter',
          text: 'Exporte a faixa selecionada em MP3, WAV, FLAC, AIFF, OGG, AU, μ-Law ou RAW PCM. Ao salvar, você escolhe entre continuar editando ou limpar a área.'
        }
      ]
    },

    converter: {
      tabId: 'tabConverter',
      steps: [
        {
          selectors: ['label[for="batchFileInput"]'],
          title: 'Conversor • Adicionar Arquivos',
          text: 'Adicione vários arquivos de áudio para converter todos em lote, 100% offline no seu dispositivo.'
        },
        {
          selectors: ['#batchBtnExtractVideo'],
          title: 'Conversor • Extrair Áudio de Vídeo',
          text: 'Escolha um vídeo local e separe apenas a trilha sonora para editar ou salvar.'
        },
        {
          selectors: ['#batchBtnYoutube'],
          title: 'Conversor • YouTube Áudio (Windows)',
          text: 'Na versão Desktop Windows, cole o link do YouTube para baixar o áudio no formato e bitrate desejados.'
        },
        {
          selectors: ['#btnBatchSortAZ', '#btnBatchSendPlayer'],
          title: 'Conversor • Organizar e Enviar',
          text: 'Ordene a fila de A–Z e envie os arquivos convertidos direto para o Player ou crie uma nova playlist.'
        },
        {
          selectors: ['#btnRunBatch'],
          title: 'Conversor • Converter Todos',
          text: 'Escolha o formato de saída e clique em "Converter Todos" para iniciar a conversão em lote.'
        }
      ]
    }
  };

  function positionBubble(targetEl) {
    if (!active || !targetEl || !bubbleEl || !ringEl) return;
    const r = targetEl.getBoundingClientRect();
    ringEl.style.top = `${Math.max(2, r.top - 6)}px`;
    ringEl.style.left = `${Math.max(2, r.left - 6)}px`;
    ringEl.style.width = `${Math.min(window.innerWidth - 4, r.width + 12)}px`;
    ringEl.style.height = `${Math.min(window.innerHeight - 4, r.height + 12)}px`;

    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const bw = Math.min(330, vw - 24);
    bubbleEl.style.width = `${bw}px`;
    const bh = bubbleEl.offsetHeight || 180;
    const spaceBelow = vh - r.bottom;
    const spaceAbove = r.top;

    let place = 'bottom';
    if (spaceBelow >= bh + 22) place = 'bottom';
    else if (spaceAbove >= bh + 22) place = 'top';
    else place = spaceBelow >= spaceAbove ? 'bottom' : 'top';

    let top = place === 'bottom' ? r.bottom + 14 : r.top - bh - 14;
    top = Math.max(12, Math.min(vh - bh - 12, top));
    const cx = r.left + r.width / 2;
    let left = cx - bw / 2;
    left = Math.max(12, Math.min(vw - bw - 12, left));

    bubbleEl.style.top = `${top}px`;
    bubbleEl.style.left = `${left}px`;
    bubbleEl.setAttribute('data-place', place);
    if (arrowEl) {
      arrowEl.style.left = `${Math.max(18, Math.min(bw - 18, cx - left))}px`;
    }
  }

  function ensureContextForStep(step) {
    let switched = false;
    if (step.tabId) {
      const viewMap = { tabPlayer: 'playerView', tabEditor: 'editorView', tabConverter: 'converterView' };
      const viewEl = document.getElementById(viewMap[step.tabId]);
      if (viewEl && viewEl.classList.contains('hidden')) {
        document.getElementById(step.tabId)?.click();
        switched = true;
      }
    }
    if (step.plModeBtnId) {
      const btn = document.getElementById(step.plModeBtnId);
      if (btn && !btn.classList.contains('active')) {
        btn.click();
        switched = true;
      }
    }
    return switched;
  }

  function showStep(dir = 1) {
    const step = steps[idx];
    if (!step) return closeTour(true);

    const switched = ensureContextForStep(step);
    const render = () => {
      if (!active) return;
      let target = null;
      for (const sel of step.selectors) {
        const el = document.querySelector(sel);
        if (isVisible(el)) {
          target = el;
          break;
        }
      }
      step.el = target;
      if (!target) {
        const nextIdx = idx + (dir >= 0 ? 1 : -1);
        if (nextIdx >= 0 && nextIdx < steps.length) {
          idx = nextIdx;
          showStep(dir);
          return;
        }
        return closeTour(true);
      }

      try { target.scrollIntoView({ behavior: 'auto', block: 'center', inline: 'nearest' }); } catch (_) {}
      bubbleEl.querySelector('#sfTourStep').textContent = `${idx + 1} / ${steps.length}`;
      bubbleEl.querySelector('#sfTourTitle').textContent = step.title;
      bubbleEl.querySelector('#sfTourText').textContent = step.text;

      const prevBtn = bubbleEl.querySelector('#sfTourPrev');
      const nextBtn = bubbleEl.querySelector('#sfTourNext');
      prevBtn.disabled = idx === 0;
      nextBtn.textContent = idx === steps.length - 1 ? 'Concluir' : 'Próximo →';

      const dotsEl = bubbleEl.querySelector('#sfTourDots');
      if (steps.length <= 12) {
        dotsEl.innerHTML = steps.map((_, i) => `<span class="sf-tour-dot${i === idx ? ' active' : ''}"></span>`).join('');
      } else {
        dotsEl.innerHTML = '';
      }
      positionBubble(target);
    };

    if (switched) setTimeout(render, 180);
    else render();
  }

  function goTo(targetIdx) {
    if (targetIdx < 0 || targetIdx >= steps.length) return;
    const dir = targetIdx >= idx ? 1 : -1;
    idx = targetIdx;
    showStep(dir);
  }

  function buildStepsFor(key) {
    const order = key === 'all' ? ['player', 'master', 'mixer', 'djpro', 'editor', 'converter'] : [key];
    const out = [];
    for (const k of order) {
      const group = TOURS[k];
      if (!group) continue;
      for (const s of group.steps) {
        out.push({ ...s, section: k, tabId: group.tabId, plModeBtnId: group.plModeBtnId || null, el: null });
      }
    }
    return out;
  }

  function start(key) {
    document.getElementById('tourMenuModal')?.classList.add('hidden');
    document.getElementById('btnCloseDrawer')?.click();
    steps = buildStepsFor(key || 'editor');
    if (!steps.length) return;

    if (!bubbleEl) {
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
          <button class="sf-tour-close" id="sfTourSkip" type="button" aria-label="Fechar guia">Fechar</button>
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

      bubbleEl.querySelector('#sfTourSkip').addEventListener('click', () => closeTour(true));
      bubbleEl.querySelector('#sfTourPrev').addEventListener('click', () => goTo(idx - 1));
      bubbleEl.querySelector('#sfTourNext').addEventListener('click', () => {
        if (idx >= steps.length - 1) closeTour(true);
        else goTo(idx + 1);
      });
      backdropEl.addEventListener('click', () => closeTour(true));
    }

    active = true;
    idx = 0;
    backdropEl.classList.remove('hidden');
    ringEl.classList.remove('hidden');
    bubbleEl.classList.remove('hidden');
    showStep(1);
  }

  function openMenu() {
    document.getElementById('btnCloseDrawer')?.click();
    document.getElementById('tourMenuModal')?.classList.remove('hidden');
  }

  function closeMenu(markDone = false) {
    document.getElementById('tourMenuModal')?.classList.add('hidden');
    if (markDone) {
      try { localStorage.setItem(STORAGE_KEY, '1'); } catch (_) {}
    }
  }

  function closeTour(markDone = true) {
    active = false;
    if (markDone) {
      try { localStorage.setItem(STORAGE_KEY, '1'); } catch (_) {}
    }
    backdropEl?.classList.add('hidden');
    ringEl?.classList.add('hidden');
    bubbleEl?.classList.add('hidden');
  }

  function reposition() {
    if (active && steps[idx] && steps[idx].el) positionBubble(steps[idx].el);
  }

  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      if (!document.getElementById('tourMenuModal')?.classList.contains('hidden')) closeMenu(true);
      else if (active) closeTour(true);
    } else if (active && (e.key === 'ArrowRight' || e.key === 'Enter')) {
      e.preventDefault();
      if (idx >= steps.length - 1) closeTour(true);
      else goTo(idx + 1);
    } else if (active && e.key === 'ArrowLeft') {
      e.preventDefault();
      goTo(idx - 1);
    }
  });
  window.addEventListener('resize', reposition);
  window.addEventListener('scroll', reposition, true);

  document.addEventListener('DOMContentLoaded', () => {
    document.getElementById('btnDrawerTour')?.addEventListener('click', openMenu);
    document.getElementById('btnCloseTourMenu')?.addEventListener('click', () => closeMenu(true));
    document.getElementById('btnSkipTourMenu')?.addEventListener('click', () => closeMenu(true));
    document.getElementById('tourMenuModal')?.addEventListener('click', (e) => {
      if (e.target === e.currentTarget) closeMenu(true);
    });
    document.querySelectorAll('[data-tour-start]').forEach((btn) => {
      btn.addEventListener('click', () => start(btn.getAttribute('data-tour-start')));
    });
    setTimeout(() => {
      try {
        if (localStorage.getItem(STORAGE_KEY) === '1') return;
        if (window.SonicForgeWelcomeSlides && (window.SonicForgeWelcomeSlides.isOpen() || window.SonicForgeWelcomeSlides.shouldShowAuto())) return;
      } catch (_) {}
      openMenu();
    }, 900);
  });

  return { openMenu, start, stop: () => closeTour(false) };
})();
