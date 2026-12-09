// PM-23 / PM-27: the Train area on the REAL services (sql.js + bundled content, no puzzle pack) shows content or one action, never a bare dead end.
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { createNodeEngine } from '../../src/engine/nodeEngine';
import { EngineBridge } from '../../src/engine/engineBridge';
import { openSqlJsDb } from '../../src/data/sqljsDb';
import { migrate } from '../../src/data/migrate';
import { createRealServices, type RealServicesDeps } from '../../src/integration/realServices';
import { OpeningsScreen } from '../../src/screens/Openings/OpeningsScreen';
import { TacticsScreen } from '../../src/screens/Tactics/TacticsScreen';
import { TodayScreen } from '../../src/screens/Today/TodayScreen';
import { MiddlegameScreen } from '../../src/screens/Middlegame/MiddlegameScreen';
import { EndgamesScreen } from '../../src/screens/Endgames/EndgamesScreen';
import type { UciEngine } from '../../src/shared/types';
import { resetUiStores } from '../../src/ui/stores';
import { FakeTime, MemorySecretStore, seqIds } from '../data/helpers';
import { renderUi } from './helpers';

let eng: UciEngine;
beforeAll(async () => { eng = await createNodeEngine(); }, 60000);
afterAll(async () => { await eng.quit(); });
beforeEach(() => { resetUiStores(); });

async function boot() {
  const db = await openSqlJsDb();
  await migrate(db);
  const deps: RealServicesDeps = {
    db, engine: new EngineBridge({ wasm: async () => eng }), secrets: new MemorySecretStore(), time: new FakeTime(), ids: seqIds(`t${Math.random().toString(36).slice(2, 6)}`),
    http: { async request() { return { status: 404, headers: {}, body: '' }; } }, connectivity: { isOnline: async () => false },
    openBytes: (b) => openSqlJsDb(b), timers: { setInterval: () => 1, clearInterval: () => undefined },
    benchmarkOptions: { nodes: 20_000, maxMs: 2000 }, analyseOnStart: false, maintenanceOnStart: false,
  };
  const H = await createRealServices(deps);
  return { H, db };
}

describe('Train on the real services, first launch', () => {
  it('My openings: all 8 slots hold a real opening and the primary action practises them', async () => {
    const { H } = await boot();
    renderUi(<OpeningsScreen />, { services: H.services });
    expect(await screen.findByText('Ruy Lopez, Closed')).toBeTruthy();
    expect(screen.getByText('Sicilian, Najdorf')).toBeTruthy();
    expect(screen.queryByText(/no lines here yet/i)).toBeNull();
    expect(screen.queryByRole('button', { name: /add a starter line/i })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /^Practise \d+ moves? now/ }));
    expect(await screen.findByText(/before you drill this line/i)).toBeTruthy(); // Practice opens on a real line
  }, 60000);

  it('an emptied slot offers one action that puts the starter line back; After games offers "Play a game"', async () => {
    const { H, db } = await boot();
    await db.run("DELETE FROM repertoires WHERE color = 'BLACK' AND arsenal_type = 'SURPRISE_SIDELINE'");
    renderUi(<OpeningsScreen />, { services: H.services });
    await screen.findByText('Ruy Lopez, Closed');
    expect(screen.queryByText('Accelerated Dragon')).toBeNull();
    fireEvent.click(await screen.findByRole('button', { name: /add a starter line/i }));
    expect(await screen.findByText('Accelerated Dragon')).toBeTruthy();
    fireEvent.click(screen.getByRole('tab', { name: 'After games' }));
    expect(await screen.findByRole('button', { name: 'Play a game' })).toBeTruthy();
  }, 60000);

  it('Puzzles without a pack: every sub-tab shows a way forward, never a bare "No puzzles available."', async () => {
    const { H } = await boot();
    renderUi(<TacticsScreen />, { services: H.services });
    for (const name of ['Solve', 'Warm-up', 'Repeat rounds']) {
      fireEvent.click(screen.getByRole('tab', { name }));
      expect(await screen.findByRole('button', { name: /middlegame skill/i })).toBeTruthy();
    }
    expect(screen.queryByRole('button', { name: /start warm-up/i })).toBeNull();
    fireEvent.click(screen.getByRole('tab', { name: 'Missed puzzles' }));
    expect(await screen.findByRole('button', { name: 'Solve puzzles' })).toBeTruthy();
    fireEvent.click(screen.getByRole('tab', { name: 'My mistakes' }));
    expect(await screen.findByRole('button', { name: 'Play a game' })).toBeTruthy();
  }, 60000);

  it('Today does not send the player into the empty warm-up', async () => {
    const { H } = await boot();
    renderUi(<TodayScreen />, { services: H.services });
    await screen.findByRole('button', { name: /today's training/i });
    await waitFor(() => expect(screen.getByText(/^Next:/).textContent).not.toMatch(/warm-up|tactics/i));
  }, 60000);

  it('Middlegames and Endgames have content from the bundle', async () => {
    const { H } = await boot();
    renderUi(<MiddlegameScreen />, { services: H.services });
    expect(await screen.findByText('Prophylaxis')).toBeTruthy();
    cleanup();
    renderUi(<EndgamesScreen />, { services: H.services });
    expect((await screen.findAllByRole('button', { name: 'Practise' })).length).toBeGreaterThan(5);
  }, 60000);
});

describe('shell CSS: compact top, instant press feedback (PM-24, PM-25)', () => {
  const css = readFileSync(resolve(__dirname, '../../src/styles.css'), 'utf8');
  it('the back control is a sticky top bar, at least 44px high and wide', () => {
    expect(css).toMatch(/\.topbar \{[^}]*position: sticky;[^}]*top: var\(--inset-top\)/);
    expect(css).toMatch(/\.back-link \{[^}]*min-height: 48px;[^}]*min-width: 48px/);
  });
  it('every tappable thing removes the 300ms delay and shows a pressed state', () => {
    expect(css).toMatch(/button, \[role='tab'\][^{]*\{ touch-action: manipulation; \}/);
    for (const sel of ['.btn:active', '.nav-btn:active', '.tab:active', '.big-card:active']) expect(css).toContain(sel);
  });
  it('loading shows placeholders on the first frame, not a blank screen', async () => {
    const { Loading } = await import('../../src/components/common/ui');
    const { container } = renderUi(<Loading />);
    expect(container.querySelector('.skeleton')).not.toBeNull();
  });
});
