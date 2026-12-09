// Game UI hardening: safe-area insets (status bar / gesture bar), back controls, promotion choice, score sheet, system bars.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { SystemBarsStyle } from '@capacitor/core';
import { vi } from 'vitest';
import { App } from '../../src/App';
import { IronChessboard } from '../../src/components/board/IronChessboard';
import { MoveStrip } from '../../src/components/board/MoveStrip';
import { systemBarsStyleFor } from '../../src/platform/systemBars';
import { createDemoServices } from '../../src/ui/demoServices';
import { resetUiStores, useNav } from '../../src/ui/stores';
import { recorder, renderUi } from './helpers';

const root = join(__dirname, '..', '..', '..');
const css = readFileSync(join(root, 'app', 'src', 'styles.css'), 'utf8');
const rule = (selector: string) => {
  const m = css.match(new RegExp(`(?:^|\\n)${selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')} \\{([^}]*)\\}`));
  return m ? m[1]! : '';
};

beforeEach(() => resetUiStores());

describe('safe areas (edge-to-edge Android)', () => {
  test('the page is drawn behind the system bars (viewport-fit=cover)', () => {
    expect(readFileSync(join(root, 'app', 'index.html'), 'utf8')).toMatch(/viewport-fit=cover/);
  });

  test('--inset-* take the larger of env() and the Capacitor-injected --safe-area-inset-* (never the sum)', () => {
    for (const side of ['top', 'right', 'bottom', 'left']) {
      expect(css).toMatch(new RegExp(`--inset-${side}: max\\(env\\(safe-area-inset-${side}, 0px\\), var\\(--safe-area-inset-${side}, 0px\\)\\)`));
    }
  });

  test('the app shell applies the top inset exactly once, so no screen (e.g. the back link) can sit under the status bar', () => {
    expect(rule('.app')).toMatch(/padding: var\(--inset-top\) var\(--inset-right\) 0 var\(--inset-left\)/);
    // nothing else pads the top by the inset: that would double it
    const topPaddings = css.split('\n').filter((l) => /padding(-top)?:[^;]*--inset-top/.test(l) && !l.trim().startsWith('.app {') && !l.includes('.pause-overlay'));
    expect(topPaddings).toEqual([]);
  });

  test('bottom navigation and the game bottom padding respect the gesture bar; no raw env() outside the token definitions', () => {
    expect(rule('.bottom-nav')).toMatch(/--inset-bottom/);
    expect(rule('.app-main')).toMatch(/--inset-bottom/);
    expect(rule('.app-main.is-locked')).toMatch(/--inset-bottom/);
    const raw = css.split('\n').filter((l) => /env\(safe-area-inset/.test(l) && !l.includes('--inset-'));
    expect(raw).toEqual([]);
  });

  test('a fixed status-bar scrim keeps scrolling content from showing under the clock and battery icons', () => {
    expect(css).toMatch(/\.app::before \{[^}]*position: fixed[^}]*height: var\(--inset-top\)/);
  });

  test('Capacitor insets handling is left on its default (css) so env()/--safe-area-inset-* are provided', () => {
    const cfg = readFileSync(join(root, 'capacitor.config.ts'), 'utf8');
    expect(cfg).not.toMatch(/SystemBars|insetsHandling/);
  });
});

describe('back and exit paths', () => {
  test('every sub-screen shows a visible back link under the status bar area; the game hides it (no way out but finishing)', async () => {
    render(<App services={createDemoServices()} />);
    const nav = screen.getByRole('navigation', { name: 'Main' });
    fireEvent.click(within(nav).getByRole('button', { name: 'Progress' }));
    fireEvent.click(await screen.findByRole('button', { name: /^Game history/ }));
    await screen.findByRole('heading', { level: 1, name: 'Game history' });
    const links = Array.from(document.querySelectorAll('.app-main > .topbar > .back-link'));
    expect(links.length).toBe(1);
    expect(links[0]!.textContent).toBe('Progress');
    fireEvent.click(links[0] as HTMLElement);
    expect(await screen.findByRole('heading', { level: 1, name: 'Progress' })).toBeTruthy();
  });

  test('a locked (live game) shell has no back link and the compact bottom padding class', async () => {
    useNav.setState({ route: 'review', params: {}, locked: true });
    render(<App services={createDemoServices()} />);
    expect(document.querySelector('.back-link')).toBeNull();
    expect(document.querySelector('main.app-main.is-locked')).not.toBeNull();
  });

  test('"All games" and the back link are both on the game review screen', async () => {
    render(<App services={createDemoServices()} />);
    useNav.setState({ route: 'review', params: { gameId: 'sample-1', from: 'play' }, locked: false });
    expect(await screen.findByRole('button', { name: 'All games' })).toBeTruthy();
    expect(document.querySelector('.app-main > .topbar > .back-link')?.textContent).toBe('Play');
  });
});

describe('promotion choice', () => {
  const PROMO_FEN = '8/4P2k/8/8/8/8/8/K7 w - - 0 1';

  test('a pawn reaching the last rank asks for the piece; nothing is sent until one is chosen', () => {
    const rec = recorder();
    const onMove = vi.fn();
    renderUi(<IronChessboard mode="LIVE" fen={PROMO_FEN} playerColor="WHITE" interactive onMove={onMove} />, { adapter: rec.factory });
    expect(screen.queryByRole('dialog', { name: /promotion/i })).toBeNull();
    act(() => { rec.last().movable!.events!.after!('e7' as never, 'e8' as never, {} as never); });
    return waitFor(() => expect(screen.getByRole('dialog', { name: /promotion/i })).toBeTruthy()).then(() => {
      expect(onMove).not.toHaveBeenCalled();
      expect(within(screen.getByRole('dialog', { name: /promotion/i })).getAllByRole('button').map((b) => b.textContent)).toEqual(['Queen', 'Rook', 'Bishop', 'Knight']);
      fireEvent.click(screen.getByRole('button', { name: 'Knight' }));
      expect(onMove).toHaveBeenCalledWith('e7e8n');
      expect(screen.queryByRole('dialog', { name: /promotion/i })).toBeNull();
    });
  });

  test('an ordinary move is sent straight away', () => {
    const rec = recorder();
    const onMove = vi.fn();
    renderUi(<IronChessboard mode="LIVE" fen={PROMO_FEN} playerColor="WHITE" interactive onMove={onMove} />, { adapter: rec.factory });
    rec.last().movable!.events!.after!('a1' as never, 'a2' as never, {} as never);
    expect(onMove).toHaveBeenCalledWith('a1a2');
  });
});

describe('score sheet and system bars', () => {
  test('the live score sheet lists moves with numbers, read-only, and is empty before the first move', () => {
    const { container, rerender } = render(<MoveStrip moves={[]} startingFen="rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1" />);
    expect(container.querySelector('.move-strip')).toBeNull();
    rerender(<MoveStrip startingFen="rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1" moves={[
      { ply: 1, san: 'e4', uci: 'e2e4', side: 'WHITE' }, { ply: 2, san: 'e5', uci: 'e7e5', side: 'BLACK' }, { ply: 3, san: 'Nf3', uci: 'g1f3', side: 'WHITE' },
    ]} />);
    expect(screen.getByRole('list', { name: 'Moves played' }).textContent).toBe('1. e4e52. Nf3');
    expect(screen.queryAllByRole('button')).toHaveLength(0);
  });

  test('status-bar icon colour follows the chosen theme (Capacitor names the style after the background)', () => {
    expect(systemBarsStyleFor('dark')).toBe(SystemBarsStyle.Dark);
    expect(systemBarsStyleFor('light')).toBe(SystemBarsStyle.Light);
    expect(systemBarsStyleFor('system')).toBe(SystemBarsStyle.Default);
  });
});
