// Demo data for the Profile tab (browser demo build and UI tests): a believable player whose game accuracy and rating improved over the
// last two months, with a few repeated mistakes. It is plain ProfileFacts, so the demo runs through the very same rules as the real app.
import { addDays, emptyWindow, type DayFacts, type ProfileFacts } from '../domain/profileDashboard';

/** Small deterministic generator: the same day always gives the same numbers (no flicker between renders). */
function noise(i: number, salt: number): number {
  const x = Math.sin(i * 12.9898 + salt * 78.233) * 43758.5453;
  return x - Math.floor(x);
}

export function demoProfileFacts(today: string): ProfileFacts {
  const days: Record<string, DayFacts> = {};
  const activity: string[] = [];
  for (let back = 59; back >= 0; back--) {
    const day = addDays(today, -back);
    // Rest day roughly every fifth day, except the last 6 days, which are all active (a 6-day streak).
    if (back >= 6 && Math.floor(noise(back, 1) * 5) === 0) continue;
    const progress = (59 - back) / 59; // 0 = two months ago, 1 = today
    const playGame = noise(back, 2) > 0.45 || back < 3;
    const f: DayFacts = {};
    const puzzles = 6 + Math.floor(noise(back, 3) * 10);
    f.puzzles = puzzles; f.puzzlesOk = Math.round(puzzles * (0.5 + 0.22 * progress + (noise(back, 4) - 0.5) * 0.12));
    f.minutes = 14 + Math.round(noise(back, 5) * 22);
    f.srsN = 8; f.srsOk = Math.round(8 * (0.7 + 0.15 * progress));
    f.sessions = 1; f.sessionsDone = noise(back, 6) > 0.25 ? 1 : 0;
    if (playGame) {
      const moves = 28 + Math.floor(noise(back, 7) * 14);
      f.games = 1; f.analysed = 1; f.accN = moves;
      f.accSum = moves * (66 + 14 * progress + (noise(back, 8) - 0.5) * 6);
      f.blunders = Math.round((1.9 - 1.0 * progress) * (0.6 + noise(back, 9) * 0.8));
      f.costly = f.blunders + 1 + Math.floor(noise(back, 10) * 2);
      f.minutes = (f.minutes ?? 0) + 12 + Math.round(noise(back, 11) * 10);
    }
    days[day] = f;
    activity.push(day);
  }
  const window = emptyWindow();
  window.phases = {
    OPENING: { moves: 118, accSum: 118 * 84, costly: 3 },
    MIDDLEGAME: { moves: 246, accSum: 246 * 71, costly: 17 },
    ENDGAME: { moves: 96, accSum: 96 * 77, costly: 5 },
  };
  window.motifs = { HANGING_PIECE: 7, FORK: 4, BACK_RANK_WEAKNESS: 2 };
  window.puzzleMisses = { forks: 6, pins: 3, 'back-rank mates': 3 };
  window.costlyMoves = 25; window.impulsiveCostly = 9; window.lostOnTime = 0;
  window.openings = [{ name: 'Sicilian Defense: Najdorf', games: 4, behind: 3 }, { name: 'Italian Game', games: 5, behind: 0 }, { name: 'Queen’s Gambit Declined', games: 3, behind: 1 }];
  window.eval15 = { n: 9, sum: 1.8 };
  window.conversion = { ahead: 5, won: 1 };
  return {
    today, rating: { current: 1642, provisional: false },
    ratingHistory: [{ day: addDays(today, -52), rating: 1608 }, { day: addDays(today, -33), rating: 1619 }, { day: addDays(today, -19), rating: 1631 }, { day: addDays(today, -3), rating: 1642 }],
    activityDays: activity, days, window,
  };
}
