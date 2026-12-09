import { pickTodaySession, type TodaySessionInput } from '../../src/domain/todaySession';

const steps = (done: boolean[]): TodaySessionInput['steps'] => [
  { kind: 'WARMUP', title: 'Warm-up', done: done[0]!, target: 'tactics' },
  { kind: 'FOCUS', title: 'Opening drills', done: done[1]!, target: 'openings' },
  { kind: 'SPARRING', title: 'Play a game', done: done[2]!, target: 'play' },
  { kind: 'REVIEW', title: 'Review', done: done[3]!, target: 'review' },
];
const base: TodaySessionInput = { restDay: false, steps: steps([false, false, false, false]), journalDue: 0, openingsDue: 0 };

describe('no puzzles available (PM-27)', () => {
  it('skips the puzzle steps instead of opening an empty screen', () => {
    expect(pickTodaySession({ ...base, puzzlesAvailable: false })).toMatchObject({ route: 'openings', stepKind: 'FOCUS', phase: 'PLAN' });
    expect(pickTodaySession({ ...base, puzzlesAvailable: true })).toMatchObject({ route: 'tactics', tab: 'warmup' });
    const tactics: TodaySessionInput['steps'] = [
      { kind: 'WARMUP', title: 'Warm-up', done: false, target: 'tactics' },
      { kind: 'FOCUS', title: 'Tactics', done: false, target: 'tactics' },
      { kind: 'SPARRING', title: 'Play a game', done: false, target: 'play' },
    ];
    expect(pickTodaySession({ ...base, steps: tactics, puzzlesAvailable: false })).toMatchObject({ route: 'play', stepKind: 'SPARRING' });
  });

  it('with everything else done the fallback is a middlegame skill, never an empty puzzle screen', () => {
    expect(pickTodaySession({ ...base, steps: steps([true, true, true, true]), puzzlesAvailable: false })).toMatchObject({ route: 'middlegame', phase: 'EXTRA' });
  });
});
