/**
 * Belote Classique — Local Storage & Data Persistence
 * Uses localStorage with schema versioning and JSON import/export for backup.
 */

const STORAGE_KEY = 'belote_app_v1';

const DEFAULT_SETTINGS = {
  defaultTargetScore: 1000,
  capotPoints: 252,
  roundTens: false,
  theme: 'auto', // 'auto' | 'light' | 'dark'
  lastTeamA: 'Nous',
  lastTeamB: 'Eux',
  lastPlayers: ['', '', '', ''],
};

function createEmptyState() {
  return {
    version: 1,
    activeGame: null,
    history: [],
    settings: { ...DEFAULT_SETTINGS },
  };
}

export function loadState() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return createEmptyState();
    const parsed = JSON.parse(raw);
    return {
      version: 1,
      activeGame: parsed.activeGame || null,
      history: Array.isArray(parsed.history) ? parsed.history : [],
      settings: { ...DEFAULT_SETTINGS, ...(parsed.settings || {}) },
    };
  } catch (err) {
    console.error('Erreur chargement localStorage:', err);
    return createEmptyState();
  }
}

export function saveState(state) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    return true;
  } catch (err) {
    console.error('Erreur sauvegarde localStorage:', err);
    return false;
  }
}

export function generateId(prefix = 'id') {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

export function exportDataAsJSON(state) {
  const payload = {
    app: 'Belote Compagnon',
    exportedAt: new Date().toISOString(),
    version: 1,
    activeGame: state.activeGame,
    history: state.history,
    settings: state.settings,
  };
  return JSON.stringify(payload, null, 2);
}

export function parseImportedJSON(jsonString) {
  const parsed = JSON.parse(jsonString);
  if (!parsed || typeof parsed !== 'object') {
    throw new Error('Fichier JSON invalide.');
  }
  if (!Array.isArray(parsed.history) && !parsed.activeGame) {
    throw new Error('Aucune donnée de partie trouvée dans ce fichier.');
  }
  return {
    version: 1,
    activeGame: parsed.activeGame || null,
    history: Array.isArray(parsed.history) ? parsed.history : [],
    settings: { ...DEFAULT_SETTINGS, ...(parsed.settings || {}) },
  };
}

/**
 * Compute aggregate statistics across all completed games (and optionally current game).
 */
export function computeStats(history) {
  const games = Array.isArray(history) ? history : [];
  const totalGames = games.length;
  let totalRounds = 0;
  let totalBelotes = 0;
  let totalCapots = 0;
  let totalDedans = 0;
  let totalLitiges = 0;
  let contractsTaken = 0;
  let contractsMade = 0;

  const suitCounts = { spades: 0, hearts: 0, diamonds: 0, clubs: 0 };
  const teamStats = new Map(); // normalized team name -> { name, played, wins, pointsFor, pointsAgainst, capots, belotes }

  let highestGameScore = null;

  for (const game of games) {
    const rounds = game.rounds || [];
    totalRounds += rounds.length;

    const nameA = (game.teamA || 'Nous').trim();
    const nameB = (game.teamB || 'Eux').trim();
    const keyA = nameA.toLowerCase();
    const keyB = nameB.toLowerCase();

    if (!teamStats.has(keyA)) {
      teamStats.set(keyA, {
        name: nameA,
        played: 0,
        wins: 0,
        pointsFor: 0,
        pointsAgainst: 0,
        capots: 0,
        belotes: 0,
      });
    }
    if (!teamStats.has(keyB)) {
      teamStats.set(keyB, {
        name: nameB,
        played: 0,
        wins: 0,
        pointsFor: 0,
        pointsAgainst: 0,
        capots: 0,
        belotes: 0,
      });
    }

    const statA = teamStats.get(keyA);
    const statB = teamStats.get(keyB);

    statA.played += 1;
    statB.played += 1;
    statA.pointsFor += game.totalA || 0;
    statA.pointsAgainst += game.totalB || 0;
    statB.pointsFor += game.totalB || 0;
    statB.pointsAgainst += game.totalA || 0;

    if ((game.totalA || 0) > (game.totalB || 0)) {
      statA.wins += 1;
    } else if ((game.totalB || 0) > (game.totalA || 0)) {
      statB.wins += 1;
    }

    const bestInGame = Math.max(game.totalA || 0, game.totalB || 0);
    if (!highestGameScore || bestInGame > highestGameScore.score) {
      highestGameScore = {
        score: bestInGame,
        team: (game.totalA || 0) >= (game.totalB || 0) ? nameA : nameB,
        date: game.finishedAt || game.createdAt,
      };
    }

    for (const r of rounds) {
      contractsTaken += 1;
      if (r.outcome === 'made' || (r.outcome === 'capot' && r.winner === r.taker)) {
        contractsMade += 1;
      }
      if (r.outcome === 'dedans') totalDedans += 1;
      if (r.outcome === 'litige') totalLitiges += 1;
      if (r.outcome === 'capot') {
        totalCapots += 1;
        if (r.winner === 'A') statA.capots += 1;
        if (r.winner === 'B') statB.capots += 1;
      }
      if (r.belote === 'A') {
        totalBelotes += 1;
        statA.belotes += 1;
      } else if (r.belote === 'B') {
        totalBelotes += 1;
        statB.belotes += 1;
      }
      if (r.suit && suitCounts[r.suit] !== undefined) {
        suitCounts[r.suit] += 1;
      }
    }
  }

  const leaderboard = Array.from(teamStats.values()).sort((a, b) => {
    if (b.wins !== a.wins) return b.wins - a.wins;
    const rateA = a.played ? a.wins / a.played : 0;
    const rateB = b.played ? b.wins / b.played : 0;
    if (rateB !== rateA) return rateB - rateA;
    return b.pointsFor - a.pointsFor;
  });

  const contractSuccessRate = contractsTaken
    ? Math.round((contractsMade / contractsTaken) * 100)
    : 0;

  return {
    totalGames,
    totalRounds,
    totalBelotes,
    totalCapots,
    totalDedans,
    totalLitiges,
    contractSuccessRate,
    suitCounts,
    leaderboard,
    highestGameScore,
  };
}
