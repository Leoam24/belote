import {
  TOTAL_CARD_POINTS,
  SUITS,
  CARD_VALUES,
  getDeckRanksForSuit,
  getCardPoints,
  calculateRound,
  recomputeGame,
  getDealerForRound,
} from './rules.js';
import {
  loadState,
  saveState,
  generateId,
  exportDataAsJSON,
  parseImportedJSON,
  computeStats,
} from './storage.js';

// ============================================================================
// Application State
// ============================================================================

let state = loadState();
if (state.activeGame) {
  state.activeGame = recomputeGame(state.activeGame);
}

let currentTab = 'game'; // 'game' | 'history' | 'stats' | 'settings'
let historySearch = '';
let toastTimer = null;
let dismissedEasterEggRoundId = null;

const CASSANDRE_EASTER_EGG_QUOTE =
  'Je vous jure que je ne veux plus entendre parler de cette règle de points débile !';

function teamHasCassandre(game, team) {
  if (!game) return false;
  const teamName = team === 'A' ? game.teamA : game.teamB;
  const teamPlayers =
    Array.isArray(game.players) && game.players.length === 4
      ? team === 'A'
        ? [game.players[0], game.players[2]]
        : [game.players[1], game.players[3]]
      : [];
  return [teamName, ...teamPlayers].some((name) =>
    String(name || '')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .includes('cassandre')
  );
}

function isCassandre80Dedans(game, round, outcome) {
  if (!game || !round) return false;
  if (round.mode !== 'normal') return false;
  if (outcome !== 'dedans') return false;
  if (Number(round.takerCardPoints) !== 80) return false;
  return teamHasCassandre(game, round.taker);
}

// DOM Refs
const headerTitle = document.getElementById('header-title');
const headerActions = document.getElementById('header-actions');
const mainContent = document.getElementById('main-content');
const fabContainer = document.getElementById('fab-container');
const btnAddRound = document.getElementById('btn-add-round');
const sheetBackdrop = document.getElementById('sheet-backdrop');
const sheetContent = document.getElementById('sheet-content');
const toastEl = document.getElementById('toast');
const importFileInput = document.getElementById('import-file-input');
const tabButtons = document.querySelectorAll('.tab-item');

// ============================================================================
// Helpers
// ============================================================================

function persist() {
  saveState(state);
}

function applyTheme() {
  const theme = state.settings?.theme || 'auto';
  if (theme === 'light' || theme === 'dark') {
    document.documentElement.setAttribute('data-theme', theme);
  } else {
    document.documentElement.removeAttribute('data-theme');
  }
}

function showToast(message) {
  toastEl.textContent = message;
  toastEl.classList.remove('hidden');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    toastEl.classList.add('hidden');
  }, 2400);
}

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function formatDate(iso) {
  if (!iso) return '';
  try {
    return new Intl.DateTimeFormat('fr-FR', {
      day: 'numeric',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
    }).format(new Date(iso));
  } catch {
    return '';
  }
}

function suitHtml(suitId) {
  const s = SUITS.find((x) => x.id === suitId);
  if (!s) return '<span style="opacity:0.35">•</span>';
  return `<span class="${s.color === 'red' ? 'red' : ''}">${s.symbol}</span>`;
}

function buildShareText(game) {
  const g = recomputeGame(game);
  const winnerName =
    g.totalA > g.totalB ? g.teamA : g.totalB > g.totalA ? g.teamB : 'Égalité';
  const lines = [
    `♠♥ Belote — ${g.teamA} vs ${g.teamB}`,
    `Score final : ${g.teamA} ${g.totalA} – ${g.totalB} ${g.teamB} (objectif ${g.targetScore})`,
    g.totalA !== g.totalB ? `🏆 Vainqueur : ${winnerName}` : '🤝 Match nul',
    `${g.rounds.length} mène${g.rounds.length > 1 ? 's' : ''}`,
  ];
  return lines.join('\n');
}

async function shareGame(game) {
  const text = buildShareText(game);
  if (navigator.share) {
    try {
      await navigator.share({ title: 'Résultat Belote', text });
      return;
    } catch (err) {
      if (err?.name === 'AbortError') return;
    }
  }
  try {
    await navigator.clipboard.writeText(text);
    showToast('Récap copié dans le presse-papiers');
  } catch {
    showToast('Partage indisponible sur ce navigateur');
  }
}

// ============================================================================
// Sheet Management
// ============================================================================

function openSheet(html, onBind) {
  sheetContent.innerHTML = html;
  sheetBackdrop.classList.remove('hidden');
  sheetBackdrop.setAttribute('aria-hidden', 'false');
  document.body.classList.add('sheet-open');
  document.body.style.overflow = 'hidden';
  const closeBtn = sheetContent.querySelector('[data-close-sheet]');
  if (closeBtn) {
    closeBtn.addEventListener('click', closeSheet);
  }
  if (typeof onBind === 'function') {
    onBind(sheetContent);
  }
}

function closeSheet() {
  sheetBackdrop.classList.add('hidden');
  sheetBackdrop.setAttribute('aria-hidden', 'true');
  sheetContent.innerHTML = '';
  document.body.classList.remove('sheet-open');
  document.body.style.overflow = '';
}

sheetBackdrop.addEventListener('click', (e) => {
  if (e.target === sheetBackdrop) closeSheet();
});

// ============================================================================
// Main Render Router
// ============================================================================

function render() {
  tabButtons.forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.tab === currentTab);
  });

  fabContainer.classList.toggle(
    'hidden',
    !(currentTab === 'game' && state.activeGame)
  );

  if (currentTab === 'game') renderGameTab();
  else if (currentTab === 'history') renderHistoryTab();
  else if (currentTab === 'stats') renderStatsTab();
  else if (currentTab === 'settings') renderSettingsTab();
}

// ============================================================================
// TAB 1: Active Game
// ============================================================================

function renderGameTab() {
  const game = state.activeGame ? recomputeGame(state.activeGame) : null;
  state.activeGame = game;

  headerTitle.textContent = game ? 'Partie en cours' : 'Belote';

  if (!game) {
    headerActions.innerHTML = '';
    mainContent.innerHTML = `
      <section class="card empty-hero">
        <div class="empty-icon" aria-hidden="true">♠<span class="red">♥</span></div>
        <h2>Prêt pour une Belote ?</h2>
        <p>Compte les mènes facilement, suis le donneur à chaque tour et garde tout l'historique sur ton iPhone.</p>
        <button id="btn-start-first" class="btn-primary btn-full" type="button" style="margin-top: 8px;">
          Nouvelle partie
        </button>
      </section>
      ${
        state.history.length > 0
          ? `
        <section class="card">
          <div class="card-title">Dernière partie</div>
          ${renderHistoryCardInner(state.history[0])}
          <button id="btn-rematch-last" class="btn-secondary btn-full" type="button" style="margin-top: 12px;">
            Revanche (${escapeHtml(state.history[0].teamA)} vs ${escapeHtml(state.history[0].teamB)})
          </button>
        </section>
      `
          : ''
      }
    `;

    document
      .getElementById('btn-start-first')
      .addEventListener('click', () => openNewGameSheet());
    const rematchBtn = document.getElementById('btn-rematch-last');
    if (rematchBtn) {
      rematchBtn.addEventListener('click', () =>
        startRematch(state.history[0])
      );
    }
    return;
  }

  // Active game header actions
  headerActions.innerHTML = `
    <button id="btn-share-active" class="btn-header" type="button" title="Partager">Partager</button>
    <button id="btn-game-menu" class="btn-header accent" type="button">Options</button>
  `;
  document
    .getElementById('btn-share-active')
    .addEventListener('click', () => shareGame(game));
  document
    .getElementById('btn-game-menu')
    .addEventListener('click', () => openGameOptionsSheet(game));

  const pctA = Math.min(100, Math.round((game.totalA / game.targetScore) * 100));
  const pctB = Math.min(100, Math.round((game.totalB / game.targetScore) * 100));
  const dealer = getDealerForRound(game, game.rounds.length);

  const playersA =
    game.players && game.players[0] && game.players[2]
      ? `${game.players[0]} & ${game.players[2]}`
      : '';
  const playersB =
    game.players && game.players[1] && game.players[3]
      ? `${game.players[1]} & ${game.players[3]}`
      : '';

  let bannersHtml = '';
  const lastRound =
    game.rounds.length > 0 ? game.rounds[game.rounds.length - 1] : null;
  if (
    lastRound &&
    lastRound.id !== dismissedEasterEggRoundId &&
    isCassandre80Dedans(game, lastRound, lastRound.outcome)
  ) {
    bannersHtml += `
      <div class="banner banner-easter-egg" role="status">
        <div class="banner-easter-egg-body">
          <span class="banner-easter-egg-quote">« ${escapeHtml(CASSANDRE_EASTER_EGG_QUOTE)} »</span>
          <span class="banner-easter-egg-meta">— Cassandre, dedans à 80 pts</span>
        </div>
        <button id="btn-dismiss-easter-egg" class="banner-easter-egg-close" type="button" aria-label="Fermer">✕</button>
      </div>
    `;
  }

  if (game.pendingLitige > 0) {
    bannersHtml += `
      <div class="banner banner-litige">
        <span>⚖️ Litige en jeu : <strong>+${game.pendingLitige} pts</strong> pour le gagnant de la prochaine mène</span>
      </div>
    `;
  }

  if (game.targetReached) {
    const winnerName = game.leader === 'A' ? game.teamA : game.teamB;
    bannersHtml += `
      <div class="banner banner-victory">
        <div class="banner-victory-top">
          <span>🏆</span>
          <span>${escapeHtml(winnerName)} atteint les ${game.targetScore} pts !</span>
        </div>
        <div class="banner-victory-actions">
          <button id="btn-finish-archive" class="btn-primary" style="height:42px;font-size:0.88rem;" type="button">
            Terminer & Sauver
          </button>
          <button id="btn-share-win" class="btn-secondary" style="height:42px;font-size:0.88rem;" type="button">
            Partager le score
          </button>
        </div>
      </div>
    `;
  }

  const roundsHtml =
    game.rounds.length === 0
      ? `<div class="rounds-empty">Aucune mène enregistrée.<br/>Appuie sur <strong>+ Nouvelle mène</strong> en bas.</div>`
      : [...game.rounds]
          .reverse()
          .map((r) => {
            const badgesA = buildRoundBadges(r, 'A');
            const badgesB = buildRoundBadges(r, 'B');
            return `
              <button class="round-row" data-round-id="${escapeHtml(r.id)}" type="button">
                <div class="round-num">
                  <span class="round-index tabular">#${r.index}</span>
                  <span class="round-suit">${suitHtml(r.suit)}</span>
                </div>
                <div class="round-cell">
                  <div class="round-pts-line">
                    ${badgesA}
                    <span class="round-pts tabular ${r.pointsA === 0 ? 'zero' : ''}">${r.pointsA > 0 ? `+${r.pointsA}` : '0'}</span>
                  </div>
                  <span class="round-cumul tabular">${r.totalA}</span>
                </div>
                <div class="round-cell">
                  <div class="round-pts-line">
                    ${badgesB}
                    <span class="round-pts tabular ${r.pointsB === 0 ? 'zero' : ''}">${r.pointsB > 0 ? `+${r.pointsB}` : '0'}</span>
                  </div>
                  <span class="round-cumul tabular">${r.totalB}</span>
                </div>
              </button>
            `;
          })
          .join('');

  mainContent.innerHTML = `
    <section class="scoreboard">
      <div class="scoreboard-meta">
        <span class="pill-light tabular">Objectif ${game.targetScore} pts</span>
        ${
          dealer
            ? `<button id="btn-shift-dealer" class="pill-light clickable" type="button" title="Changer le donneur">🃏 Donneur : ${escapeHtml(dealer.name)}</button>`
            : `<span class="pill-light tabular">Mène ${game.rounds.length + 1}</span>`
        }
      </div>
      <div class="score-grid">
        <div class="score-team">
          <div class="score-team-name">
            ${game.leader === 'A' ? '<span aria-hidden="true">👑</span>' : ''}
            <span>${escapeHtml(game.teamA)}</span>
          </div>
          ${playersA ? `<div class="score-team-players">${escapeHtml(playersA)}</div>` : ''}
          <div class="score-value tabular">${game.totalA}</div>
          <div class="progress-track">
            <div class="progress-fill ${game.leader === 'A' ? 'leading' : ''}" style="width:${pctA}%"></div>
          </div>
        </div>
        <div class="score-divider"></div>
        <div class="score-team">
          <div class="score-team-name">
            ${game.leader === 'B' ? '<span aria-hidden="true">👑</span>' : ''}
            <span>${escapeHtml(game.teamB)}</span>
          </div>
          ${playersB ? `<div class="score-team-players">${escapeHtml(playersB)}</div>` : ''}
          <div class="score-value tabular">${game.totalB}</div>
          <div class="progress-track">
            <div class="progress-fill ${game.leader === 'B' ? 'leading' : ''}" style="width:${pctB}%"></div>
          </div>
        </div>
      </div>
    </section>

    ${bannersHtml}

    <section class="card rounds-card">
      <div class="rounds-header">
        <span>Tour</span>
        <span>${escapeHtml(game.teamA)}</span>
        <span>${escapeHtml(game.teamB)}</span>
      </div>
      <div class="rounds-list">
        ${roundsHtml}
      </div>
    </section>
  `;

  const shiftDealerBtn = document.getElementById('btn-shift-dealer');
  if (shiftDealerBtn) {
    shiftDealerBtn.addEventListener('click', () => {
      state.activeGame.firstDealerIndex =
        ((state.activeGame.firstDealerIndex || 0) + 1) % 4;
      persist();
      render();
      showToast('Donneur avancé d’un joueur');
    });
  }

  const finishBtn = document.getElementById('btn-finish-archive');
  if (finishBtn) {
    finishBtn.addEventListener('click', () => finishActiveGame());
  }

  const shareWinBtn = document.getElementById('btn-share-win');
  if (shareWinBtn) {
    shareWinBtn.addEventListener('click', () => shareGame(game));
  }

  const dismissEggBtn = document.getElementById('btn-dismiss-easter-egg');
  if (dismissEggBtn && lastRound) {
    dismissEggBtn.addEventListener('click', () => {
      dismissedEasterEggRoundId = lastRound.id;
      render();
    });
  }

  mainContent.querySelectorAll('.round-row').forEach((row) => {
    row.addEventListener('click', () => {
      const round = game.rounds.find((r) => r.id === row.dataset.roundId);
      if (round) openRoundSheet(round);
    });
  });
}

function buildRoundBadges(round, team) {
  const tags = [];
  if (round.taker === team) {
    tags.push('<span class="badge badge-taker">Pris</span>');
  }
  if (round.belote === team) {
    tags.push('<span class="badge badge-belote">B+20</span>');
  }
  if (round.outcome === 'capot' && round.winner === team) {
    tags.push('<span class="badge badge-capot">Capot</span>');
  }
  if (round.outcome === 'dedans' && round.taker === team) {
    tags.push('<span class="badge badge-dedans">Dedans</span>');
  }
  if (round.outcome === 'litige' && round.taker === team) {
    tags.push('<span class="badge badge-litige">Litige</span>');
  }
  return tags.join('');
}

// ============================================================================
// Bottom Sheet: New Game
// ============================================================================

function openNewGameSheet(prefill = null) {
  const s = state.settings;
  const teamA = prefill?.teamA || s.lastTeamA || 'Nous';
  const teamB = prefill?.teamB || s.lastTeamB || 'Eux';
  const target = prefill?.targetScore || s.defaultTargetScore || 1000;
  const players = prefill?.players || s.lastPlayers || ['', '', '', ''];

  const html = `
    <div class="sheet-header">
      <h2>Nouvelle partie</h2>
      <button class="btn-close" data-close-sheet type="button" aria-label="Fermer">✕</button>
    </div>

    <div class="two-col">
      <div class="field-group">
        <label class="field-label" for="ng-team-a">Équipe 1</label>
        <input id="ng-team-a" class="text-input" type="text" maxlength="20" value="${escapeHtml(teamA)}" placeholder="Nous" />
      </div>
      <div class="field-group">
        <label class="field-label" for="ng-team-b">Équipe 2</label>
        <input id="ng-team-b" class="text-input" type="text" maxlength="20" value="${escapeHtml(teamB)}" placeholder="Eux" />
      </div>
    </div>

    <div class="field-group">
      <span class="field-label">Objectif de points</span>
      <div class="segmented" id="ng-target-seg">
        ${[500, 1000, 1500, 2000]
          .map(
            (val) =>
              `<button class="seg-btn ${target === val ? 'active-accent' : ''}" data-target="${val}" type="button">${val}</button>`
          )
          .join('')}
      </div>
    </div>

    <div class="field-group">
      <span class="field-label">Joueurs (optionnel — pour suivre le donneur)</span>
      <div class="two-col">
        <input id="ng-p0" class="text-input" type="text" maxlength="16" value="${escapeHtml(players[0] || '')}" placeholder="Éq. 1 — Joueur A" />
        <input id="ng-p1" class="text-input" type="text" maxlength="16" value="${escapeHtml(players[1] || '')}" placeholder="Éq. 2 — Joueur B" />
        <input id="ng-p2" class="text-input" type="text" maxlength="16" value="${escapeHtml(players[2] || '')}" placeholder="Éq. 1 — Joueur C" />
        <input id="ng-p3" class="text-input" type="text" maxlength="16" value="${escapeHtml(players[3] || '')}" placeholder="Éq. 2 — Joueur D" />
      </div>
    </div>

    <button id="ng-submit" class="btn-primary btn-full" type="button">
      Lancer la partie
    </button>
  `;

  openSheet(html, (root) => {
    let selectedTarget = target;
    root.querySelectorAll('#ng-target-seg .seg-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        selectedTarget = Number(btn.dataset.target);
        root.querySelectorAll('#ng-target-seg .seg-btn').forEach((b) => {
          b.classList.toggle('active-accent', b === btn);
        });
      });
    });

    root.querySelector('#ng-submit').addEventListener('click', () => {
      const nameA = root.querySelector('#ng-team-a').value.trim() || 'Nous';
      const nameB = root.querySelector('#ng-team-b').value.trim() || 'Eux';
      const pNames = [
        root.querySelector('#ng-p0').value.trim(),
        root.querySelector('#ng-p1').value.trim(),
        root.querySelector('#ng-p2').value.trim(),
        root.querySelector('#ng-p3').value.trim(),
      ];
      const hasAllPlayers = pNames.every((p) => p.length > 0);

      state.settings.lastTeamA = nameA;
      state.settings.lastTeamB = nameB;
      state.settings.lastPlayers = pNames;

      state.activeGame = recomputeGame({
        id: generateId('game'),
        teamA: nameA,
        teamB: nameB,
        players: hasAllPlayers ? pNames : null,
        firstDealerIndex: 0,
        targetScore: selectedTarget,
        rules: {
          capotPoints: state.settings.capotPoints ?? 252,
          roundTens: Boolean(state.settings.roundTens),
        },
        rounds: [],
        createdAt: new Date().toISOString(),
      });

      persist();
      closeSheet();
      currentTab = 'game';
      render();
      showToast('Bonne partie !');
    });
  });
}

function startRematch(oldGame) {
  openNewGameSheet({
    teamA: oldGame.teamA,
    teamB: oldGame.teamB,
    targetScore: oldGame.targetScore,
    players: oldGame.players || ['', '', '', ''],
  });
}

// ============================================================================
// Bottom Sheet: Add / Edit Round
// ============================================================================

function openRoundSheet(existingRound = null) {
  const game = state.activeGame;
  if (!game) return;

  const isEdit = Boolean(existingRound);

  // Compute pending litige right before this round
  let litigeBefore = game.pendingLitige || 0;
  if (isEdit) {
    const idx = game.rounds.findIndex((r) => r.id === existingRound.id);
    const subGame = recomputeGame({
      ...game,
      rounds: game.rounds.slice(0, Math.max(0, idx)),
    });
    litigeBefore = subGame.pendingLitige || 0;
  }

  const initialTaker = existingRound?.taker || 'A';
  const initialDefender = initialTaker === 'A' ? 'B' : 'A';

  let draft = {
    taker: initialTaker,
    suit: existingRound?.suit || null,
    mode: existingRound?.mode || 'normal', // 'normal' | 'dedans' | 'capotA' | 'capotB'
    inputFor: initialDefender, // par défaut, l'équipe qui n'a PAS pris
    typedPoints:
      existingRound && existingRound.mode === 'normal'
        ? String(TOTAL_CARD_POINTS - existingRound.takerCardPoints)
        : '',
    belote: existingRound?.belote || 'none',
    showCardHelper: false,
    showDeckPicker: false,
    selectedCards: [], // ordered list of 'suitId:rankId'
    deckDixDeDer: false,
  };

  function computeDeckTotal() {
    let sum = draft.deckDixDeDer ? 10 : 0;
    for (const key of draft.selectedCards) {
      const [suitId, rankId] = key.split(':');
      sum += getCardPoints(suitId, rankId, draft.suit);
    }
    return Math.min(TOTAL_CARD_POINTS, sum);
  }

  function getTakerCardPoints() {
    const val = Math.min(
      TOTAL_CARD_POINTS,
      Math.max(0, parseInt(draft.typedPoints, 10) || 0)
    );
    return draft.inputFor === draft.taker ? val : TOTAL_CARD_POINTS - val;
  }

  const html = `
    <div class="sheet-header">
      <h2>${isEdit ? `Modifier mène #${existingRound.index}` : `Mène #${game.rounds.length + 1}`}</h2>
      <button class="btn-close" data-close-sheet type="button" aria-label="Fermer">✕</button>
    </div>

    <div class="field-group">
      <span class="field-label">Qui a pris ?</span>
      <div class="segmented" id="r-taker-seg">
        <button class="seg-btn" data-taker="A" type="button">${escapeHtml(game.teamA)}</button>
        <button class="seg-btn" data-taker="B" type="button">${escapeHtml(game.teamB)}</button>
      </div>
    </div>

    <div class="field-group">
      <span class="field-label">Atout (optionnel)</span>
      <div class="suit-row" id="r-suit-row">
        ${SUITS.map(
          (s) =>
            `<button class="suit-btn ${s.color === 'red' ? 'red' : ''}" data-suit="${s.id}" type="button" aria-label="${s.label}">${s.symbol}</button>`
        ).join('')}
      </div>
    </div>

    <div class="field-group">
      <span class="field-label">Résultat de la mène</span>
      <div class="segmented" id="r-mode-seg">
        <button class="seg-btn" data-mode="normal" type="button">Points</button>
        <button class="seg-btn" data-mode="dedans" type="button">Dedans</button>
        <button class="seg-btn" data-mode="capot" type="button">Capot</button>
      </div>
    </div>

    <div id="r-normal-area" class="points-entry-box">
      <div class="points-entry-top">
        <span class="field-label" style="margin:0">Points comptés pour :</span>
        <div class="segmented" id="r-inputfor-seg" style="width: 190px;">
          <button class="seg-btn" style="height:32px;font-size:0.8rem;" data-for="A" type="button">${escapeHtml(game.teamA)}</button>
          <button class="seg-btn" style="height:32px;font-size:0.8rem;" data-for="B" type="button">${escapeHtml(game.teamB)}</button>
        </div>
      </div>

      <div class="points-input-row">
        <input id="r-points-input" class="score-input-big tabular" type="number" inputmode="numeric" pattern="[0-9]*" min="0" max="162" placeholder="0" value="${escapeHtml(draft.typedPoints)}" />
        <span class="points-vs">/ 162</span>
        <div class="score-complement">
          <span id="r-complement-val" class="score-complement-val tabular">162</span>
          <span id="r-complement-lbl" class="score-complement-lbl">Autre</span>
        </div>
      </div>

      <div class="points-helper-actions">
        <button id="r-toggle-deck" class="deck-picker-toggle" type="button" aria-expanded="false">
          <span class="deck-plus-badge" aria-hidden="true">+</span>
          <span>Compter par cartes</span>
        </button>
        <button id="r-toggle-helper" class="card-helper-toggle" type="button" aria-expanded="false">
          <span>🃏 Rapide</span>
        </button>
      </div>

      <div id="r-deck-picker" class="deck-picker hidden"></div>

      <div id="r-card-helper" class="card-helper hidden">
        <div>
          <div class="card-helper-section-title">Atout</div>
          <div class="card-chips">
            ${CARD_VALUES.trump
              .map(
                (c) =>
                  `<button class="card-chip" data-add-pts="${c.points}" type="button">${c.short} <span class="pts">+${c.points}</span></button>`
              )
              .join('')}
          </div>
        </div>
        <div>
          <div class="card-helper-section-title">Hors atout &amp; Dix de der</div>
          <div class="card-chips">
            ${CARD_VALUES.plain
              .map(
                (c) =>
                  `<button class="card-chip" data-add-pts="${c.points}" type="button">${c.short} <span class="pts">+${c.points}</span></button>`
              )
              .join('')}
            <button class="card-chip" data-add-pts="10" type="button">Dix de der <span class="pts">+10</span></button>
            <button class="card-chip" id="r-clear-pts" type="button" style="color:var(--danger);">RAZ</button>
          </div>
        </div>
      </div>
    </div>

    <div id="r-capot-area" class="field-group hidden">
      <span class="field-label">Qui a fait Capot (${game.rules?.capotPoints ?? 252} pts) ?</span>
      <div class="segmented" id="r-capot-seg">
        <button class="seg-btn" data-capot="capotA" type="button">${escapeHtml(game.teamA)}</button>
        <button class="seg-btn" data-capot="capotB" type="button">${escapeHtml(game.teamB)}</button>
      </div>
    </div>

    <div class="field-group">
      <span class="field-label">Belote-Rebelote (+20 pts)</span>
      <div class="segmented" id="r-belote-seg">
        <button class="seg-btn" data-belote="none" type="button">Aucune</button>
        <button class="seg-btn" data-belote="A" type="button">${escapeHtml(game.teamA)}</button>
        <button class="seg-btn" data-belote="B" type="button">${escapeHtml(game.teamB)}</button>
      </div>
    </div>

    <div id="r-preview" class="preview-box"></div>

    <div style="display:flex;flex-direction:column;gap:8px;">
      <button id="r-submit" class="btn-primary btn-full" type="button">
        ${isEdit ? 'Enregistrer la modification' : 'Valider la mène'}
      </button>
      ${
        isEdit
          ? `<button id="r-delete" class="btn-danger btn-full" type="button">Supprimer cette mène</button>`
          : ''
      }
    </div>
  `;

  openSheet(html, (root) => {
    const pointsInput = root.querySelector('#r-points-input');
    const complementVal = root.querySelector('#r-complement-val');
    const complementLbl = root.querySelector('#r-complement-lbl');
    const normalArea = root.querySelector('#r-normal-area');
    const capotArea = root.querySelector('#r-capot-area');
    const cardHelper = root.querySelector('#r-card-helper');
    const deckPicker = root.querySelector('#r-deck-picker');
    const toggleDeckBtn = root.querySelector('#r-toggle-deck');
    const toggleHelperBtn = root.querySelector('#r-toggle-helper');
    const previewEl = root.querySelector('#r-preview');
    const submitBtn = root.querySelector('#r-submit');

    function applyDeckTotal() {
      if (draft.selectedCards.length === 0 && !draft.deckDixDeDer) {
        draft.typedPoints = '';
        pointsInput.value = '';
      } else {
        draft.typedPoints = String(computeDeckTotal());
        pointsInput.value = draft.typedPoints;
      }
    }

    function renderDeckPicker() {
      if (!draft.showDeckPicker) return;
      const selectedSet = new Set(draft.selectedCards);
      const count = draft.selectedCards.length;
      const total = computeDeckTotal();
      const hasAny = count > 0 || draft.deckDixDeDer;

      // Put trump suit first if one is selected, otherwise keep standard order
      const orderedSuits = draft.suit
        ? [
            ...SUITS.filter((s) => s.id === draft.suit),
            ...SUITS.filter((s) => s.id !== draft.suit),
          ]
        : SUITS;

      const suitsHtml = orderedSuits
        .map((suit) => {
          const isTrump = draft.suit === suit.id;
          const ranks = getDeckRanksForSuit(isTrump);
          let suitSelectedPts = 0;
          const cardsHtml = ranks
            .map((rank) => {
              const key = `${suit.id}:${rank.id}`;
              const isSelected = selectedSet.has(key);
              if (isSelected) suitSelectedPts += rank.points;
              return `
                <button
                  class="deck-card ${suit.color === 'red' ? 'red' : ''} ${isSelected ? 'selected' : ''} ${rank.points === 0 ? 'zero-pts' : ''}"
                  data-deck-card="${key}"
                  type="button"
                  aria-pressed="${isSelected ? 'true' : 'false'}"
                  aria-label="${rank.label} de ${suit.label} (${rank.points} points)"
                >
                  <span class="deck-card-face">${rank.short}<span class="deck-card-suit">${suit.symbol}</span></span>
                  <span class="deck-card-pts tabular">${rank.points > 0 ? `+${rank.points}` : '0'}</span>
                  ${isSelected ? '<span class="deck-card-remove" aria-hidden="true">✕</span>' : ''}
                </button>
              `;
            })
            .join('');

          return `
            <div class="deck-suit-group ${isTrump ? 'is-trump' : ''}">
              <div class="deck-suit-header">
                <button class="deck-suit-title ${suit.color === 'red' ? 'red' : ''}" data-deck-set-suit="${suit.id}" type="button">
                  <span class="deck-suit-symbol">${suit.symbol}</span>
                  <span>${suit.label}</span>
                  ${
                    isTrump
                      ? '<span class="deck-trump-pill">Atout</span>'
                      : '<span class="deck-set-trump-hint">Mettre atout</span>'
                  }
                </button>
                ${suitSelectedPts > 0 ? `<span class="deck-suit-pts tabular">+${suitSelectedPts}</span>` : ''}
              </div>
              <div class="deck-cards-grid">${cardsHtml}</div>
            </div>
          `;
        })
        .join('');

      deckPicker.innerHTML = `
        <div class="deck-toolbar">
          <div class="deck-summary tabular">
            ${
              hasAny
                ? `<strong>${count}</strong> carte${count > 1 ? 's' : ''}${draft.deckDixDeDer ? ' + Dix' : ''} · <strong>${total} pts</strong>`
                : 'Touche les cartes pour additionner (retouche pour retirer)'
            }
          </div>
          <div class="deck-toolbar-actions">
            <button class="deck-action-btn ${draft.deckDixDeDer ? 'active' : ''}" data-deck-dix type="button">
              Dix de der +10
            </button>
            <button class="deck-action-btn" data-deck-undo type="button" ${!hasAny ? 'disabled' : ''}>
              ↩ Annuler
            </button>
            <button class="deck-action-btn danger" data-deck-clear type="button" ${!hasAny ? 'disabled' : ''}>
              RAZ
            </button>
          </div>
        </div>
        ${
          !draft.suit
            ? '<div class="deck-trump-tip">💡 Touche une couleur ci-dessous (ou l’atout en haut) pour compter Valet = 20 et 9 = 14.</div>'
            : ''
        }
        <div class="deck-suits-list">${suitsHtml}</div>
      `;
    }

    function syncUI() {
      // Taker buttons
      root.querySelectorAll('#r-taker-seg .seg-btn').forEach((b) => {
        b.classList.toggle('active-accent', b.dataset.taker === draft.taker);
      });

      // Suit buttons
      root.querySelectorAll('#r-suit-row .suit-btn').forEach((b) => {
        b.classList.toggle('active', b.dataset.suit === draft.suit);
      });

      // Mode buttons
      const modeTab =
        draft.mode === 'capotA' || draft.mode === 'capotB'
          ? 'capot'
          : draft.mode;
      root.querySelectorAll('#r-mode-seg .seg-btn').forEach((b) => {
        b.classList.toggle('active', b.dataset.mode === modeTab);
      });

      normalArea.classList.toggle('hidden', modeTab !== 'normal');
      capotArea.classList.toggle('hidden', modeTab !== 'capot');

      // Capot buttons
      root.querySelectorAll('#r-capot-seg .seg-btn').forEach((b) => {
        b.classList.toggle('active-accent', b.dataset.capot === draft.mode);
      });

      // InputFor buttons
      root.querySelectorAll('#r-inputfor-seg .seg-btn').forEach((b) => {
        b.classList.toggle('active', b.dataset.for === draft.inputFor);
      });

      // Belote buttons
      root.querySelectorAll('#r-belote-seg .seg-btn').forEach((b) => {
        b.classList.toggle('active', b.dataset.belote === draft.belote);
      });

      // Card helpers
      cardHelper.classList.toggle('hidden', !draft.showCardHelper);
      deckPicker.classList.toggle('hidden', !draft.showDeckPicker);
      toggleDeckBtn.classList.toggle('active', draft.showDeckPicker);
      toggleDeckBtn.setAttribute('aria-expanded', String(draft.showDeckPicker));
      toggleHelperBtn.classList.toggle('active', draft.showCardHelper);
      toggleHelperBtn.setAttribute('aria-expanded', String(draft.showCardHelper));
      renderDeckPicker();

      // Complement display
      const rawTyped = parseInt(draft.typedPoints, 10);
      const validTyped = Number.isNaN(rawTyped)
        ? 0
        : Math.min(TOTAL_CARD_POINTS, Math.max(0, rawTyped));
      complementVal.textContent = String(TOTAL_CARD_POINTS - validTyped);
      complementLbl.textContent =
        draft.inputFor === 'A' ? game.teamB : game.teamA;

      // Live preview
      const hasPoints =
        draft.mode !== 'normal' ||
        (draft.typedPoints !== '' && !Number.isNaN(rawTyped));

      if (!hasPoints) {
        previewEl.innerHTML = `
          <div class="preview-status">
            <span class="preview-label" style="color:var(--text-secondary);">Saisis les points d'une équipe</span>
            <span class="preview-sub">L'autre équipe est calculée automatiquement sur 162</span>
          </div>
        `;
        submitBtn.disabled = true;
        submitBtn.style.opacity = '0.5';
        return;
      }

      submitBtn.disabled = false;
      submitBtn.style.opacity = '1';

      const takerCardPoints = getTakerCardPoints();
      const res = calculateRound(
        {
          taker: draft.taker,
          mode: draft.mode,
          takerCardPoints,
          belote: draft.belote,
          pendingLitige: litigeBefore,
        },
        game.rules
      );

      let label = 'Contrat réussi ✓';
      if (res.outcome === 'dedans') label = 'Dedans !';
      else if (res.outcome === 'litige') label = 'Litige !';
      else if (res.outcome === 'capot') label = 'Capot !';

      let sub = '';
      if (res.litigeAmountAwarded > 0) {
        const lWinner = res.litigeAwardedTo === 'A' ? game.teamA : game.teamB;
        sub = `+${res.litigeAmountAwarded} pts de litige inclus pour ${lWinner}`;
      } else if (res.outcome === 'litige') {
        sub = `${res.nextLitige} pts en jeu pour la prochaine mène`;
      } else {
        const takerName = draft.taker === 'A' ? game.teamA : game.teamB;
        sub = `Preneur : ${takerName}`;
      }

      const showCassandreEgg = isCassandre80Dedans(
        game,
        { taker: draft.taker, mode: draft.mode, takerCardPoints },
        res.outcome
      );

      previewEl.innerHTML = `
        <div class="preview-main">
          <div class="preview-status">
            <span class="preview-label ${res.outcome}">${label}</span>
            <span class="preview-sub">${escapeHtml(sub)}</span>
          </div>
          <div class="preview-scores tabular">
            <div class="preview-team">
              <span class="preview-team-name">${escapeHtml(game.teamA)}</span>
              <span class="preview-team-pts">+${res.pointsA}</span>
            </div>
            <div class="preview-team">
              <span class="preview-team-name">${escapeHtml(game.teamB)}</span>
              <span class="preview-team-pts">+${res.pointsB}</span>
            </div>
          </div>
        </div>
        ${
          showCassandreEgg
            ? `<div class="preview-easter-egg">💬 « ${escapeHtml(CASSANDRE_EASTER_EGG_QUOTE)} »</div>`
            : ''
        }
      `;
    }

    // Bind events
    root.querySelectorAll('#r-taker-seg .seg-btn').forEach((b) => {
      b.addEventListener('click', () => {
        draft.taker = b.dataset.taker;
        if (draft.typedPoints === '') {
          draft.inputFor = draft.taker === 'A' ? 'B' : 'A';
        }
        syncUI();
      });
    });

    root.querySelectorAll('#r-suit-row .suit-btn').forEach((b) => {
      b.addEventListener('click', () => {
        draft.suit = draft.suit === b.dataset.suit ? null : b.dataset.suit;
        if (draft.selectedCards.length > 0 || draft.deckDixDeDer) {
          applyDeckTotal();
        }
        syncUI();
      });
    });

    root.querySelectorAll('#r-mode-seg .seg-btn').forEach((b) => {
      b.addEventListener('click', () => {
        const m = b.dataset.mode;
        if (m === 'capot') {
          draft.mode = draft.taker === 'A' ? 'capotA' : 'capotB';
        } else {
          draft.mode = m;
        }
        syncUI();
      });
    });

    root.querySelectorAll('#r-capot-seg .seg-btn').forEach((b) => {
      b.addEventListener('click', () => {
        draft.mode = b.dataset.capot;
        syncUI();
      });
    });

    root.querySelectorAll('#r-inputfor-seg .seg-btn').forEach((b) => {
      b.addEventListener('click', () => {
        draft.inputFor = b.dataset.for;
        syncUI();
      });
    });

    root.querySelectorAll('#r-belote-seg .seg-btn').forEach((b) => {
      b.addEventListener('click', () => {
        draft.belote = b.dataset.belote;
        syncUI();
      });
    });

    pointsInput.addEventListener('input', () => {
      let cleaned = pointsInput.value.replace(/[^0-9]/g, '');
      if (cleaned !== '' && parseInt(cleaned, 10) > TOTAL_CARD_POINTS) {
        cleaned = String(TOTAL_CARD_POINTS);
        pointsInput.value = cleaned;
      }
      draft.selectedCards = [];
      draft.deckDixDeDer = false;
      draft.typedPoints = cleaned;
      syncUI();
    });

    toggleDeckBtn.addEventListener('click', () => {
      draft.showDeckPicker = !draft.showDeckPicker;
      if (draft.showDeckPicker) draft.showCardHelper = false;
      syncUI();
    });

    toggleHelperBtn.addEventListener('click', () => {
      draft.showCardHelper = !draft.showCardHelper;
      if (draft.showCardHelper) draft.showDeckPicker = false;
      syncUI();
    });

    deckPicker.addEventListener('click', (e) => {
      const cardBtn = e.target.closest('[data-deck-card]');
      if (cardBtn) {
        const key = cardBtn.dataset.deckCard;
        const idx = draft.selectedCards.indexOf(key);
        if (idx !== -1) {
          draft.selectedCards.splice(idx, 1);
        } else {
          draft.selectedCards.push(key);
        }
        applyDeckTotal();
        syncUI();
        return;
      }

      const suitBtn = e.target.closest('[data-deck-set-suit]');
      if (suitBtn) {
        const suitId = suitBtn.dataset.deckSetSuit;
        draft.suit = draft.suit === suitId ? null : suitId;
        if (draft.selectedCards.length > 0 || draft.deckDixDeDer) {
          applyDeckTotal();
        }
        syncUI();
        return;
      }

      if (e.target.closest('[data-deck-dix]')) {
        draft.deckDixDeDer = !draft.deckDixDeDer;
        applyDeckTotal();
        syncUI();
        return;
      }

      if (e.target.closest('[data-deck-undo]')) {
        if (draft.selectedCards.length > 0) {
          draft.selectedCards.pop();
        } else if (draft.deckDixDeDer) {
          draft.deckDixDeDer = false;
        }
        applyDeckTotal();
        syncUI();
        return;
      }

      if (e.target.closest('[data-deck-clear]')) {
        draft.selectedCards = [];
        draft.deckDixDeDer = false;
        applyDeckTotal();
        syncUI();
      }
    });

    root.querySelectorAll('[data-add-pts]').forEach((chip) => {
      chip.addEventListener('click', () => {
        draft.selectedCards = [];
        draft.deckDixDeDer = false;
        const add = Number(chip.dataset.addPts);
        const cur = parseInt(draft.typedPoints, 10) || 0;
        const next = Math.min(TOTAL_CARD_POINTS, cur + add);
        draft.typedPoints = String(next);
        pointsInput.value = draft.typedPoints;
        syncUI();
      });
    });

    root.querySelector('#r-clear-pts').addEventListener('click', () => {
      draft.selectedCards = [];
      draft.deckDixDeDer = false;
      draft.typedPoints = '';
      pointsInput.value = '';
      syncUI();
    });

    submitBtn.addEventListener('click', () => {
      const roundRecord = {
        id: existingRound?.id || generateId('rnd'),
        taker: draft.taker,
        suit: draft.suit,
        mode: draft.mode,
        takerCardPoints: draft.mode === 'normal' ? getTakerCardPoints() : 0,
        belote: draft.belote,
        createdAt: existingRound?.createdAt || new Date().toISOString(),
      };

      if (isEdit) {
        const idx = state.activeGame.rounds.findIndex(
          (r) => r.id === existingRound.id
        );
        if (idx !== -1) state.activeGame.rounds[idx] = roundRecord;
      } else {
        state.activeGame.rounds.push(roundRecord);
      }

      state.activeGame = recomputeGame(state.activeGame);
      persist();
      closeSheet();
      render();
      showToast(isEdit ? 'Mène mise à jour' : 'Mène ajoutée');
    });

    const deleteBtn = root.querySelector('#r-delete');
    if (deleteBtn) {
      deleteBtn.addEventListener('click', () => {
        state.activeGame.rounds = state.activeGame.rounds.filter(
          (r) => r.id !== existingRound.id
        );
        state.activeGame = recomputeGame(state.activeGame);
        persist();
        closeSheet();
        render();
        showToast('Mène supprimée');
      });
    }

    syncUI();
  });
}

// ============================================================================
// Bottom Sheet: Game Options
// ============================================================================

function openGameOptionsSheet(game) {
  const html = `
    <div class="sheet-header">
      <h2>Options de la partie</h2>
      <button class="btn-close" data-close-sheet type="button" aria-label="Fermer">✕</button>
    </div>

    <div style="display:flex;flex-direction:column;gap:10px;">
      <button id="opt-finish" class="btn-primary btn-full" type="button">
        Terminer et archiver la partie
      </button>
      <button id="opt-share" class="btn-secondary btn-full" type="button">
        Partager le récapitulatif
      </button>
      <button id="opt-rename" class="btn-secondary btn-full" type="button">
        Modifier équipes, joueurs / objectif
      </button>
      <button id="opt-abandon" class="btn-danger btn-full" type="button">
        Abandonner sans sauvegarder
      </button>
    </div>
  `;

  openSheet(html, (root) => {
    root.querySelector('#opt-finish').addEventListener('click', () => {
      closeSheet();
      finishActiveGame();
    });
    root.querySelector('#opt-share').addEventListener('click', () => {
      closeSheet();
      shareGame(game);
    });
    root.querySelector('#opt-rename').addEventListener('click', () => {
      closeSheet();
      openEditGameMetaSheet(game);
    });
    root.querySelector('#opt-abandon').addEventListener('click', () => {
      if (
        game.rounds.length === 0 ||
        confirm('Abandonner la partie en cours sans la sauvegarder ?')
      ) {
        state.activeGame = null;
        persist();
        closeSheet();
        render();
        showToast('Partie annulée');
      }
    });
  });
}

function openEditGameMetaSheet(game) {
  const players = game.players || state.settings.lastPlayers || ['', '', '', ''];
  const html = `
    <div class="sheet-header">
      <h2>Modifier la partie</h2>
      <button class="btn-close" data-close-sheet type="button" aria-label="Fermer">✕</button>
    </div>
    <div class="two-col">
      <div class="field-group">
        <label class="field-label" for="eg-a">Équipe 1</label>
        <input id="eg-a" class="text-input" type="text" maxlength="20" value="${escapeHtml(game.teamA)}" />
      </div>
      <div class="field-group">
        <label class="field-label" for="eg-b">Équipe 2</label>
        <input id="eg-b" class="text-input" type="text" maxlength="20" value="${escapeHtml(game.teamB)}" />
      </div>
    </div>
    <div class="field-group">
      <span class="field-label">Joueurs dans les équipes (pour le donneur)</span>
      <div class="two-col">
        <input id="eg-p0" class="text-input" type="text" maxlength="16" value="${escapeHtml(players[0] || '')}" placeholder="Éq. 1 — Joueur A" />
        <input id="eg-p1" class="text-input" type="text" maxlength="16" value="${escapeHtml(players[1] || '')}" placeholder="Éq. 2 — Joueur B" />
        <input id="eg-p2" class="text-input" type="text" maxlength="16" value="${escapeHtml(players[2] || '')}" placeholder="Éq. 1 — Joueur C" />
        <input id="eg-p3" class="text-input" type="text" maxlength="16" value="${escapeHtml(players[3] || '')}" placeholder="Éq. 2 — Joueur D" />
      </div>
    </div>
    <div class="field-group">
      <label class="field-label" for="eg-target">Objectif de points</label>
      <input id="eg-target" class="text-input tabular" type="number" inputmode="numeric" min="100" max="10000" step="100" value="${game.targetScore}" />
    </div>
    <button id="eg-save" class="btn-primary btn-full" type="button">Enregistrer</button>
  `;

  openSheet(html, (root) => {
    root.querySelector('#eg-save').addEventListener('click', () => {
      const nameA = root.querySelector('#eg-a').value.trim() || 'Nous';
      const nameB = root.querySelector('#eg-b').value.trim() || 'Eux';
      const pNames = [
        root.querySelector('#eg-p0').value.trim(),
        root.querySelector('#eg-p1').value.trim(),
        root.querySelector('#eg-p2').value.trim(),
        root.querySelector('#eg-p3').value.trim(),
      ];
      const hasAllPlayers = pNames.every((p) => p.length > 0);

      state.activeGame.teamA = nameA;
      state.activeGame.teamB = nameB;
      state.activeGame.players = hasAllPlayers ? pNames : null;
      state.settings.lastTeamA = nameA;
      state.settings.lastTeamB = nameB;
      state.settings.lastPlayers = pNames;

      const newTarget = parseInt(root.querySelector('#eg-target').value, 10);
      if (newTarget >= 100) state.activeGame.targetScore = newTarget;
      state.activeGame = recomputeGame(state.activeGame);
      persist();
      closeSheet();
      render();
      showToast('Partie mise à jour');
    });
  });
}

function finishActiveGame() {
  if (!state.activeGame) return;
  const completed = recomputeGame({
    ...state.activeGame,
    finishedAt: new Date().toISOString(),
  });
  state.history.unshift(completed);
  state.activeGame = null;
  persist();
  currentTab = 'history';
  render();
  showToast('Partie enregistrée dans l’historique');
}

// ============================================================================
// TAB 2: History
// ============================================================================

function renderHistoryCardInner(game) {
  const winA = game.totalA > game.totalB;
  const winB = game.totalB > game.totalA;
  return `
    <div class="history-top">
      <span>${formatDate(game.finishedAt || game.createdAt)}</span>
      <span class="tabular">${game.rounds.length} mène${game.rounds.length > 1 ? 's' : ''} · Obj. ${game.targetScore}</span>
    </div>
    <div class="history-scores">
      <div class="history-team ${winA ? 'winner' : ''}">
        <span class="history-team-name">${winA ? '🏆 ' : ''}${escapeHtml(game.teamA)}</span>
        <span class="history-team-score tabular">${game.totalA}</span>
      </div>
      <span class="history-vs">–</span>
      <div class="history-team right ${winB ? 'winner' : ''}">
        <span class="history-team-name">${winB ? '🏆 ' : ''}${escapeHtml(game.teamB)}</span>
        <span class="history-team-score tabular">${game.totalB}</span>
      </div>
    </div>
  `;
}

function renderHistoryTab() {
  headerTitle.textContent = 'Historique';
  headerActions.innerHTML =
    state.history.length > 0
      ? `<span class="btn-header tabular">${state.history.length} partie${state.history.length > 1 ? 's' : ''}</span>`
      : '';

  if (state.history.length === 0) {
    mainContent.innerHTML = `
      <section class="card empty-hero">
        <div class="empty-icon" aria-hidden="true">📜</div>
        <h2>Aucune partie terminée</h2>
        <p>Tes parties archivées apparaîtront ici avec le détail de chaque mène.</p>
      </section>
    `;
    return;
  }

  const query = historySearch.trim().toLowerCase();
  const filtered = query
    ? state.history.filter(
        (g) =>
          g.teamA.toLowerCase().includes(query) ||
          g.teamB.toLowerCase().includes(query) ||
          (g.players || []).some((p) => p.toLowerCase().includes(query))
      )
    : state.history;

  mainContent.innerHTML = `
    <input id="history-search" class="text-input" type="search" placeholder="Filtrer par équipe ou joueur..." value="${escapeHtml(historySearch)}" />
    ${
      filtered.length === 0
        ? `<div class="card rounds-empty">Aucune partie trouvée pour « ${escapeHtml(historySearch)} ».</div>`
        : filtered
            .map(
              (g) => `
            <button class="history-item" data-game-id="${escapeHtml(g.id)}" type="button">
              ${renderHistoryCardInner(g)}
            </button>
          `
            )
            .join('')
    }
  `;

  const searchInput = document.getElementById('history-search');
  searchInput.addEventListener('input', (e) => {
    historySearch = e.target.value;
    renderHistoryTab();
    const fresh = document.getElementById('history-search');
    if (fresh) {
      fresh.focus();
      fresh.setSelectionRange(fresh.value.length, fresh.value.length);
    }
  });

  mainContent.querySelectorAll('.history-item').forEach((btn) => {
    btn.addEventListener('click', () => {
      const g = state.history.find((x) => x.id === btn.dataset.gameId);
      if (g) openHistoryDetailSheet(g);
    });
  });
}

function openHistoryDetailSheet(game) {
  const g = recomputeGame(game);
  const rowsHtml = g.rounds
    .map(
      (r) => `
      <div class="round-row" style="cursor:default;">
        <div class="round-num">
          <span class="round-index tabular">#${r.index}</span>
          <span class="round-suit">${suitHtml(r.suit)}</span>
        </div>
        <div class="round-cell">
          <div class="round-pts-line">
            ${buildRoundBadges(r, 'A')}
            <span class="round-pts tabular ${r.pointsA === 0 ? 'zero' : ''}">${r.pointsA > 0 ? `+${r.pointsA}` : '0'}</span>
          </div>
          <span class="round-cumul tabular">${r.totalA}</span>
        </div>
        <div class="round-cell">
          <div class="round-pts-line">
            ${buildRoundBadges(r, 'B')}
            <span class="round-pts tabular ${r.pointsB === 0 ? 'zero' : ''}">${r.pointsB > 0 ? `+${r.pointsB}` : '0'}</span>
          </div>
          <span class="round-cumul tabular">${r.totalB}</span>
        </div>
      </div>
    `
    )
    .join('');

  const html = `
    <div class="sheet-header">
      <h2>${escapeHtml(g.teamA)} vs ${escapeHtml(g.teamB)}</h2>
      <button class="btn-close" data-close-sheet type="button" aria-label="Fermer">✕</button>
    </div>

    <div class="card" style="padding:14px;">
      ${renderHistoryCardInner(g)}
    </div>

    <div class="card rounds-card">
      <div class="rounds-header">
        <span>Tour</span>
        <span>${escapeHtml(g.teamA)}</span>
        <span>${escapeHtml(g.teamB)}</span>
      </div>
      ${rowsHtml || '<div class="rounds-empty">Aucune mène</div>'}
    </div>

    <div class="two-col">
      <button id="hd-rematch" class="btn-primary" style="height:46px;" type="button">Revanche</button>
      <button id="hd-share" class="btn-secondary" type="button">Partager</button>
    </div>
    <button id="hd-delete" class="btn-danger btn-full" type="button">Supprimer de l'historique</button>
  `;

  openSheet(html, (root) => {
    root.querySelector('#hd-rematch').addEventListener('click', () => {
      closeSheet();
      startRematch(g);
    });
    root.querySelector('#hd-share').addEventListener('click', () => {
      shareGame(g);
    });
    root.querySelector('#hd-delete').addEventListener('click', () => {
      if (confirm('Supprimer définitivement cette partie de l’historique ?')) {
        state.history = state.history.filter((x) => x.id !== g.id);
        persist();
        closeSheet();
        render();
        showToast('Partie supprimée');
      }
    });
  });
}

// ============================================================================
// TAB 3: Statistics
// ============================================================================

function renderStatsTab() {
  headerTitle.textContent = 'Statistiques';
  headerActions.innerHTML = '';

  const stats = computeStats(state.history);

  if (stats.totalGames === 0) {
    mainContent.innerHTML = `
      <section class="card empty-hero">
        <div class="empty-icon" aria-hidden="true">📊</div>
        <h2>Pas encore de stats</h2>
        <p>Termine ta première partie pour voir les classements, taux de réussite des contrats, Capots et Belotes.</p>
      </section>
    `;
    return;
  }

  const leaderboardHtml = stats.leaderboard
    .map((team, idx) => {
      const rate = team.played ? Math.round((team.wins / team.played) * 100) : 0;
      return `
        <div class="leaderboard-row">
          <span class="lb-rank ${idx === 0 ? 'top' : ''}">${idx + 1}</span>
          <div class="lb-info">
            <div class="lb-name">${escapeHtml(team.name)}</div>
            <div class="lb-sub tabular">${team.wins} victoire${team.wins > 1 ? 's' : ''} / ${team.played} · ${team.capots} capot${team.capots > 1 ? 's' : ''} · ${team.belotes} belote${team.belotes > 1 ? 's' : ''}</div>
          </div>
          <span class="lb-winrate tabular">${rate}%</span>
        </div>
      `;
    })
    .join('');

  const suitTotal = Object.values(stats.suitCounts).reduce((a, b) => a + b, 0);
  const suitsHtml = SUITS.map((s) => {
    const count = stats.suitCounts[s.id] || 0;
    const pct = suitTotal ? Math.round((count / suitTotal) * 100) : 0;
    return `
      <div style="text-align:center;">
        <div style="font-size:1.5rem;" class="${s.color === 'red' ? 'red' : ''}">${s.symbol}</div>
        <div class="tabular" style="font-weight:800;font-size:0.95rem;">${count}</div>
        <div class="tabular" style="font-size:0.72rem;color:var(--text-tertiary);">${pct}%</div>
      </div>
    `;
  }).join('');

  mainContent.innerHTML = `
    <div class="kpi-grid">
      <div class="kpi-card">
        <span class="kpi-val tabular">${stats.totalGames}</span>
        <span class="kpi-label">Parties jouées</span>
      </div>
      <div class="kpi-card">
        <span class="kpi-val tabular">${stats.totalRounds}</span>
        <span class="kpi-label">Mènes comptées</span>
      </div>
      <div class="kpi-card">
        <span class="kpi-val tabular">${stats.contractSuccessRate}%</span>
        <span class="kpi-label">Contrats réussis</span>
      </div>
      <div class="kpi-card">
        <span class="kpi-val tabular">${stats.totalCapots} / ${stats.totalBelotes}</span>
        <span class="kpi-label">Capots / Belotes</span>
      </div>
    </div>

    ${
      stats.highestGameScore
        ? `
      <section class="card" style="display:flex;align-items:center;justify-content:space-between;gap:12px;">
        <div>
          <div class="card-title" style="margin-bottom:4px;">Record en une partie</div>
          <div style="font-weight:700;">${escapeHtml(stats.highestGameScore.team)}</div>
        </div>
        <div class="kpi-val tabular" style="font-size:1.9rem;">${stats.highestGameScore.score}</div>
      </section>
    `
        : ''
    }

    <section class="card">
      <div class="card-title">Classement des équipes</div>
      ${leaderboardHtml}
    </section>

    <section class="card">
      <div class="card-title">Atouts les plus joués</div>
      <div style="display:grid;grid-template-columns:repeat(4,1fr);gap:8px;">
        ${suitsHtml}
      </div>
    </section>
  `;
}

// ============================================================================
// TAB 4: Settings
// ============================================================================

function renderSettingsTab() {
  headerTitle.textContent = 'Réglages';
  headerActions.innerHTML = '';

  const s = state.settings;

  mainContent.innerHTML = `
    <section class="card">
      <div class="card-title">Règles par défaut</div>

      <div class="setting-row">
        <div class="setting-info">
          <span class="setting-title">Objectif par défaut</span>
          <span class="setting-desc">Score à atteindre pour gagner</span>
        </div>
        <div class="segmented" style="width:185px;">
          ${[500, 1000, 1500]
            .map(
              (v) =>
                `<button class="seg-btn ${s.defaultTargetScore === v ? 'active' : ''}" style="height:34px;font-size:0.8rem;" data-set-target="${v}" type="button">${v}</button>`
            )
            .join('')}
        </div>
      </div>

      <div class="setting-row">
        <div class="setting-info">
          <span class="setting-title">Points du Capot</span>
          <span class="setting-desc">Officiel 252 ou variante 250</span>
        </div>
        <div class="segmented" style="width:130px;">
          <button class="seg-btn ${s.capotPoints === 252 ? 'active' : ''}" style="height:34px;font-size:0.82rem;" data-set-capot="252" type="button">252</button>
          <button class="seg-btn ${s.capotPoints === 250 ? 'active' : ''}" style="height:34px;font-size:0.82rem;" data-set-capot="250" type="button">250</button>
        </div>
      </div>

      <div class="setting-row">
        <div class="setting-info">
          <span class="setting-title">Arrondir à la dizaine</span>
          <span class="setting-desc">Ex : 98 → 100, 64 → 60</span>
        </div>
        <label class="switch">
          <input id="set-round-tens" type="checkbox" ${s.roundTens ? 'checked' : ''} />
          <span class="slider"></span>
        </label>
      </div>
    </section>

    <section class="card">
      <div class="card-title">Apparence</div>
      <div class="segmented">
        <button class="seg-btn ${s.theme === 'auto' ? 'active' : ''}" data-set-theme="auto" type="button">Auto</button>
        <button class="seg-btn ${s.theme === 'light' ? 'active' : ''}" data-set-theme="light" type="button">Clair</button>
        <button class="seg-btn ${s.theme === 'dark' ? 'active' : ''}" data-set-theme="dark" type="button">Sombre</button>
      </div>
    </section>

    <section class="card">
      <div class="card-title">Sauvegarde locale</div>
      <p style="margin:0 0 12px;font-size:0.85rem;color:var(--text-secondary);line-height:1.45;">
        Toutes tes parties sont stockées directement sur ton iPhone. Tu peux exporter une copie JSON pour les transférer ou les sauvegarder.
      </p>
      <div class="two-col">
        <button id="btn-export-json" class="btn-secondary" type="button">Exporter JSON</button>
        <button id="btn-import-json" class="btn-secondary" type="button">Importer JSON</button>
      </div>
    </section>

    <section class="card">
      <div class="card-title">Installer sur iPhone</div>
      <ol class="guide-steps">
        <li>Ouvre cette page dans <strong>Safari</strong> sur ton iPhone.</li>
        <li>Appuie sur le bouton <strong>Partager</strong> (carré avec flèche vers le haut) en bas de l'écran.</li>
        <li>Choisis <strong>Sur l'écran d'accueil</strong> puis <strong>Ajouter</strong>.</li>
        <li>L'app s'ouvrira en plein écran et fonctionnera <strong>100% hors-ligne</strong> !</li>
      </ol>
    </section>
  `;

  mainContent.querySelectorAll('[data-set-target]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.settings.defaultTargetScore = Number(btn.dataset.setTarget);
      persist();
      renderSettingsTab();
    });
  });

  mainContent.querySelectorAll('[data-set-capot]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.settings.capotPoints = Number(btn.dataset.setCapot);
      persist();
      renderSettingsTab();
    });
  });

  document.getElementById('set-round-tens').addEventListener('change', (e) => {
    state.settings.roundTens = e.target.checked;
    persist();
  });

  mainContent.querySelectorAll('[data-set-theme]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.settings.theme = btn.dataset.setTheme;
      persist();
      applyTheme();
      renderSettingsTab();
    });
  });

  document.getElementById('btn-export-json').addEventListener('click', () => {
    const json = exportDataAsJSON(state);
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `belote-sauvegarde-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    showToast('Sauvegarde exportée');
  });

  document.getElementById('btn-import-json').addEventListener('click', () => {
    importFileInput.value = '';
    importFileInput.click();
  });
}

// ============================================================================
// Global Listeners & Service Worker Registration
// ============================================================================

tabButtons.forEach((btn) => {
  btn.addEventListener('click', () => {
    currentTab = btn.dataset.tab;
    render();
    window.scrollTo({ top: 0, behavior: 'instant' });
  });
});

btnAddRound.addEventListener('click', () => openRoundSheet(null));

importFileInput.addEventListener('change', async (e) => {
  const file = e.target.files?.[0];
  if (!file) return;
  try {
    const text = await file.text();
    const imported = parseImportedJSON(text);
    if (
      confirm(
        `Importer ${imported.history.length} partie(s) ? Cela remplacera les données actuelles.`
      )
    ) {
      state = imported;
      if (state.activeGame) {
        state.activeGame = recomputeGame(state.activeGame);
      }
      persist();
      applyTheme();
      render();
      showToast('Sauvegarde importée !');
    }
  } catch (err) {
    showToast(err.message || 'Erreur lors de l’import');
  }
});

if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  });
}

applyTheme();
render();
