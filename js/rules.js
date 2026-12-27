/**
 * Belote Classique — Scoring & Rules Engine
 * Pure functions, zero dependencies, easy to unit-test and extend.
 */

export const TOTAL_CARD_POINTS = 162;
export const BELOTE_BONUS = 20;

export const SUITS = [
  { id: 'spades', symbol: '♠', label: 'Pique', color: 'dark' },
  { id: 'hearts', symbol: '♥', label: 'Cœur', color: 'red' },
  { id: 'diamonds', symbol: '♦', label: 'Carreau', color: 'red' },
  { id: 'clubs', symbol: '♣', label: 'Trèfle', color: 'dark' },
];

export const CARD_VALUES = {
  trump: [
    { label: 'Valet', short: 'V', points: 20 },
    { label: '9', short: '9', points: 14 },
    { label: 'As', short: 'A', points: 11 },
    { label: '10', short: '10', points: 10 },
    { label: 'Roi', short: 'R', points: 4 },
    { label: 'Dame', short: 'D', points: 3 },
  ],
  plain: [
    { label: 'As', short: 'A', points: 11 },
    { label: '10', short: '10', points: 10 },
    { label: 'Roi', short: 'R', points: 4 },
    { label: 'Dame', short: 'D', points: 3 },
    { label: 'Valet', short: 'V', points: 2 },
  ],
};

export const DECK_RANKS = [
  { id: 'A', label: 'As', short: 'A', trumpPoints: 11, plainPoints: 11 },
  { id: '10', label: '10', short: '10', trumpPoints: 10, plainPoints: 10 },
  { id: 'R', label: 'Roi', short: 'R', trumpPoints: 4, plainPoints: 4 },
  { id: 'D', label: 'Dame', short: 'D', trumpPoints: 3, plainPoints: 3 },
  { id: 'V', label: 'Valet', short: 'V', trumpPoints: 20, plainPoints: 2 },
  { id: '9', label: '9', short: '9', trumpPoints: 14, plainPoints: 0 },
  { id: '8', label: '8', short: '8', trumpPoints: 0, plainPoints: 0 },
  { id: '7', label: '7', short: '7', trumpPoints: 0, plainPoints: 0 },
];

const TRUMP_RANK_ORDER = ['V', '9', 'A', '10', 'R', 'D', '8', '7'];
const PLAIN_RANK_ORDER = ['A', '10', 'R', 'D', 'V', '9', '8', '7'];

export function getDeckRanksForSuit(isTrump) {
  const order = isTrump ? TRUMP_RANK_ORDER : PLAIN_RANK_ORDER;
  return order.map((id) => {
    const rank = DECK_RANKS.find((r) => r.id === id);
    return {
      ...rank,
      points: isTrump ? rank.trumpPoints : rank.plainPoints,
    };
  });
}

export function getCardPoints(suitId, rankId, trumpSuitId) {
  const rank = DECK_RANKS.find((r) => r.id === rankId);
  if (!rank) return 0;
  return suitId === trumpSuitId ? rank.trumpPoints : rank.plainPoints;
}

/**
 * Round a score if the "arrondi à la dizaine" option is enabled.
 * Standard French Belote rounding: 0-5 rounds down, 6-9 rounds up (so 85 -> 80, 77 -> 80, sum stays 160).
 */
export function roundToTen(value) {
  const remainder = value % 10;
  const base = value - remainder;
  return remainder >= 6 ? base + 10 : base;
}

/**
 * Compute the points awarded for a single round of Belote Classique.
 *
 * @param {Object} input
 * @param {'A'|'B'} input.taker - Which team took (le preneur)
 * @param {'normal'|'dedans'|'capotA'|'capotB'} input.mode - Round outcome mode
 * @param {number} input.takerCardPoints - Raw card points (0..162) won by the taker (used in 'normal' mode)
 * @param {'none'|'A'|'B'} input.belote - Which team announced Belote-Rebelote (+20, unlosable)
 * @param {number} [input.pendingLitige=0] - Points carried over from a previous litige
 * @param {Object} [options]
 * @param {number} [options.capotPoints=252] - 252 (official) or 250 (variant)
 * @param {boolean} [options.roundTens=false] - Round scores to nearest 10
 *
 * @returns {Object} Detailed round result
 */
export function calculateRound(input, options = {}) {
  const capotPoints = options.capotPoints ?? 252;
  const roundTens = Boolean(options.roundTens);

  const taker = input.taker === 'B' ? 'B' : 'A';
  const defender = taker === 'A' ? 'B' : 'A';
  const mode = input.mode || 'normal';
  const belote = input.belote || 'none';
  const pendingLitige = Math.max(0, Number(input.pendingLitige) || 0);

  const beloteA = belote === 'A' ? BELOTE_BONUS : 0;
  const beloteB = belote === 'B' ? BELOTE_BONUS : 0;

  let pointsA = 0;
  let pointsB = 0;
  let outcome = 'made'; // 'made' | 'dedans' | 'litige' | 'capot'
  let winner = null; // 'A' | 'B' | null (if litige)
  let nextLitige = 0;
  let litigeAwardedTo = null;
  let litigeAmountAwarded = 0;
  let cardPointsA = 0;
  let cardPointsB = 0;

  if (mode === 'capotA' || mode === 'capotB') {
    const capotTeam = mode === 'capotA' ? 'A' : 'B';
    outcome = 'capot';
    winner = capotTeam;
    cardPointsA = capotTeam === 'A' ? TOTAL_CARD_POINTS : 0;
    cardPointsB = capotTeam === 'B' ? TOTAL_CARD_POINTS : 0;
    pointsA = (capotTeam === 'A' ? capotPoints : 0) + beloteA;
    pointsB = (capotTeam === 'B' ? capotPoints : 0) + beloteB;
  } else if (mode === 'dedans') {
    outcome = 'dedans';
    winner = defender;
    cardPointsA = defender === 'A' ? TOTAL_CARD_POINTS : 0;
    cardPointsB = defender === 'B' ? TOTAL_CARD_POINTS : 0;
    pointsA = (defender === 'A' ? TOTAL_CARD_POINTS : 0) + beloteA;
    pointsB = (defender === 'B' ? TOTAL_CARD_POINTS : 0) + beloteB;
  } else {
    // Normal mode: validate takerCardPoints in [0, 162]
    const rawTaker = Math.min(
      TOTAL_CARD_POINTS,
      Math.max(0, Math.round(Number(input.takerCardPoints) || 0))
    );
    const rawDefender = TOTAL_CARD_POINTS - rawTaker;

    cardPointsA = taker === 'A' ? rawTaker : rawDefender;
    cardPointsB = taker === 'B' ? rawTaker : rawDefender;

    const takerTotal = rawTaker + (belote === taker ? BELOTE_BONUS : 0);
    const defenderTotal = rawDefender + (belote === defender ? BELOTE_BONUS : 0);

    if (rawTaker === TOTAL_CARD_POINTS) {
      // Entered 162 manually -> treat as Capot for taker
      outcome = 'capot';
      winner = taker;
      pointsA = (taker === 'A' ? capotPoints : 0) + beloteA;
      pointsB = (taker === 'B' ? capotPoints : 0) + beloteB;
    } else if (rawTaker === 0) {
      // Entered 0 manually -> treat as Capot for defender
      outcome = 'capot';
      winner = defender;
      pointsA = (defender === 'A' ? capotPoints : 0) + beloteA;
      pointsB = (defender === 'B' ? capotPoints : 0) + beloteB;
    } else if (takerTotal > defenderTotal) {
      // Contract made
      outcome = 'made';
      winner = taker;
      pointsA = cardPointsA + beloteA;
      pointsB = cardPointsB + beloteB;
    } else if (takerTotal === defenderTotal) {
      // Litige! Defender keeps their points, taker's card points go in suspens,
      // taker still keeps Belote-Rebelote (+20) immediately.
      outcome = 'litige';
      winner = null;
      if (taker === 'A') {
        pointsA = beloteA;
        pointsB = cardPointsB + beloteB;
        nextLitige = pendingLitige + cardPointsA;
      } else {
        pointsA = cardPointsA + beloteA;
        pointsB = beloteB;
        nextLitige = pendingLitige + cardPointsB;
      }
    } else {
      // Dedans (contract failed)
      outcome = 'dedans';
      winner = defender;
      pointsA = (defender === 'A' ? TOTAL_CARD_POINTS : 0) + beloteA;
      pointsB = (defender === 'B' ? TOTAL_CARD_POINTS : 0) + beloteB;
    }
  }

  // Apply optional rounding to nearest 10 (before adding litige pot)
  if (roundTens && outcome !== 'litige') {
    if (outcome === 'made') {
      // Round the smaller score, subtract from total to keep sum consistent
      const totalPool = TOTAL_CARD_POINTS + (belote !== 'none' ? BELOTE_BONUS : 0);
      const roundedPool = Math.round(totalPool / 10) * 10;
      if (pointsA <= pointsB) {
        pointsA = roundToTen(pointsA);
        pointsB = roundedPool - pointsA;
      } else {
        pointsB = roundToTen(pointsB);
        pointsA = roundedPool - pointsB;
      }
    } else {
      pointsA = Math.round(pointsA / 10) * 10;
      pointsB = Math.round(pointsB / 10) * 10;
    }
  }

  // Award any pending litige pot to the winner of this round
  if (pendingLitige > 0 && winner) {
    litigeAwardedTo = winner;
    litigeAmountAwarded = pendingLitige;
    if (winner === 'A') {
      pointsA += pendingLitige;
    } else {
      pointsB += pendingLitige;
    }
  }

  return {
    pointsA,
    pointsB,
    cardPointsA,
    cardPointsB,
    outcome,
    winner,
    nextLitige,
    litigeAwardedTo,
    litigeAmountAwarded,
  };
}

/**
 * Recompute all cumulative totals and litige state across an entire game's rounds.
 * Keeps game state 100% consistent even after editing or deleting an earlier round.
 */
export function recomputeGame(game) {
  const options = {
    capotPoints: game.rules?.capotPoints ?? 252,
    roundTens: Boolean(game.rules?.roundTens),
  };

  let totalA = 0;
  let totalB = 0;
  let pendingLitige = 0;

  const computedRounds = (game.rounds || []).map((round, index) => {
    const res = calculateRound(
      {
        taker: round.taker,
        mode: round.mode,
        takerCardPoints: round.takerCardPoints,
        belote: round.belote,
        pendingLitige,
      },
      options
    );

    totalA += res.pointsA;
    totalB += res.pointsB;
    pendingLitige = res.nextLitige;

    return {
      ...round,
      index: index + 1,
      pointsA: res.pointsA,
      pointsB: res.pointsB,
      cardPointsA: res.cardPointsA,
      cardPointsB: res.cardPointsB,
      outcome: res.outcome,
      winner: res.winner,
      litigeAwardedTo: res.litigeAwardedTo,
      litigeAmountAwarded: res.litigeAmountAwarded,
      totalA,
      totalB,
    };
  });

  const target = game.targetScore || 1000;
  let leader = null;
  if (totalA > totalB) leader = 'A';
  else if (totalB > totalA) leader = 'B';

  const targetReached =
    (totalA >= target || totalB >= target) && totalA !== totalB;

  return {
    ...game,
    rounds: computedRounds,
    totalA,
    totalB,
    pendingLitige,
    leader,
    targetReached,
  };
}

/**
 * Determine which player deals for a given round index (0-based).
 * Standard seating order alternates teams: A1 -> B1 -> A2 -> B2.
 */
export function getDealerForRound(game, roundCount) {
  const players = game.players;
  if (!players || players.length !== 4) return null;
  const startIdx = game.firstDealerIndex || 0;
  const idx = (startIdx + roundCount) % 4;
  return {
    index: idx,
    name: players[idx],
    team: idx % 2 === 0 ? 'A' : 'B',
  };
}
