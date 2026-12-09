// Profile tab: populated, empty (brand-new player), loading and error states, the Week | Month toggle, and the fifth bottom-nav tab.
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { App } from '../../src/App';
import { ProfileScreen } from '../../src/screens/Profile/ProfileScreen';
import { createDemoServices } from '../../src/ui/demoServices';
import type { AppServices, ProfileDashboard } from '../../src/ui/services';
import { resetUiStores, useNav } from '../../src/ui/stores';
import { renderUi } from './helpers';

beforeEach(() => resetUiStores());
afterEach(() => cleanup());

const withProfile = (getDashboard: AppServices['profile']['getDashboard']): AppServices => ({ ...createDemoServices(), profile: { getDashboard } });

describe('Profile screen: populated', () => {
  it('shows the header, five trend charts with deltas, ranked mistakes, and the two separate cards', async () => {
    renderUi(<ProfileScreen />);
    expect(screen.getByRole('status')).toBeTruthy(); // skeleton at once
    expect(await screen.findByRole('heading', { level: 1, name: 'Profile' })).toBeTruthy();
    await screen.findByText('Last 7 days', { selector: 'h2' });
    expect(document.querySelector('.pf-rating')!.textContent).toBe('1642');
    expect(screen.getByText(/in a row/)).toBeTruthy();
    for (const label of ['Rating', 'Game accuracy', 'Puzzles solved', 'Minutes trained', 'Games played']) expect(screen.getByRole('heading', { level: 3, name: label })).toBeTruthy();
    expect(screen.getAllByRole('img').length).toBe(5); // one labelled chart per metric
    expect(screen.getByRole('heading', { name: 'Common mistakes' })).toBeTruthy();
    const good = screen.getByRole('heading', { name: 'Going well' }).closest('.card') as HTMLElement;
    const bad = screen.getByRole('heading', { name: 'Needs work' }).closest('.card') as HTMLElement;
    expect(good).not.toBe(bad);
    const n = (el: HTMLElement) => el.querySelectorAll('li').length;
    expect(n(good)).toBeGreaterThanOrEqual(3); expect(n(good)).toBeLessThanOrEqual(5);
    expect(n(bad)).toBeGreaterThanOrEqual(3); expect(n(bad)).toBeLessThanOrEqual(5);
    // every item states where its numbers come from
    for (const li of [...good.querySelectorAll('li'), ...bad.querySelectorAll('li')]) expect(li.textContent).toMatch(/last \d+ days/i);
  });

  it('a change is shown with an arrow, a signed number AND words (not colour alone)', async () => {
    renderUi(<ProfileScreen />);
    const rating = (await screen.findByRole('heading', { level: 3, name: 'Rating' })).closest('article') as HTMLElement;
    const delta = rating.querySelector('.pf-delta') as HTMLElement;
    expect(delta.textContent).toMatch(/[▲▼]/);
    expect(delta.textContent).toMatch(/[+−]\d+/);
    expect(delta.textContent).toMatch(/\b(up|down) from the 7 days before/);
  });

  it('charts carry a text summary and print their values as text', async () => {
    renderUi(<ProfileScreen />);
    const chart = (await screen.findAllByRole('img'))[0]!;
    expect(chart.getAttribute('aria-label')).toMatch(/^Rating, last 7 days: /);
    expect(chart.textContent).toMatch(/\d{4}/);
  });

  it('Week | Month toggle switches the period and the number of points', async () => {
    renderUi(<ProfileScreen />);
    await screen.findByRole('heading', { level: 3, name: 'Rating' });
    expect(screen.getByRole('button', { name: 'Week' }).getAttribute('aria-pressed')).toBe('true');
    expect(screen.getAllByRole('img')[0]!.querySelectorAll('.pf-chart-col').length).toBe(7);
    fireEvent.click(screen.getByRole('button', { name: 'Month' }));
    await waitFor(() => expect(screen.getByText(/Last 4 weeks, compared with the 4 weeks before/)).toBeTruthy());
    expect(screen.getByRole('button', { name: 'Month' }).getAttribute('aria-pressed')).toBe('true');
    expect(screen.getAllByRole('img')[0]!.querySelectorAll('.pf-chart-col').length).toBe(4);
  });

  it('tapping a mistake that has a matching Train screen goes there; the back link returns to Profile', async () => {
    render(<App services={createDemoServices()} />);
    fireEvent.click(within(screen.getByRole('navigation', { name: 'Main' })).getByRole('button', { name: 'Profile' }));
    const row = (await screen.findAllByRole('button', { name: /Practise this/ }))[0]!;
    fireEvent.click(row);
    expect(['middlegame', 'tactics', 'openings', 'endgames']).toContain(useNav.getState().route);
    expect(useNav.getState().params.from).toBe('profile');
    fireEvent.click(screen.getAllByRole('button').find((b) => b.className.includes('back-link'))!);
    expect(useNav.getState().route).toBe('profile');
  });

  it('plain language: no jargon or guide wording', async () => {
    renderUi(<ProfileScreen />);
    await screen.findByRole('heading', { name: 'Going well' });
    const text = document.body.textContent ?? '';
    expect(text).not.toMatch(/\b(PCI|win.?prob|centipawn|stockfish|tutorial|guide|how to|glossary|ACPL|SRS)\b/i);
    expect(text).not.toMatch(/undefined|NaN|\[object/);
  });
});

describe('Profile screen: brand-new player', () => {
  it('shows one message and one action, not a blank page', async () => {
    renderUi(<ProfileScreen />, { services: createDemoServices({ profile: 'EMPTY' }) });
    const btn = await screen.findByRole('button', { name: 'Play your first game' });
    expect(screen.getByText(/rating, trends and mistakes will show up here/)).toBeTruthy();
    expect(screen.queryByRole('heading', { name: 'Going well' })).toBeNull();
    expect(screen.queryAllByRole('img')).toHaveLength(0);
    fireEvent.click(btn);
    expect(useNav.getState().route).toBe('play');
  });
});

describe('Profile screen: loading and errors', () => {
  it('the skeleton shows immediately while the data loads, then gives way to the page', async () => {
    let release: (d: ProfileDashboard) => void = () => undefined;
    const base = createDemoServices();
    const pending = new Promise<ProfileDashboard>((r) => { release = r; });
    renderUi(<ProfileScreen />, { services: withProfile(() => pending) });
    expect(screen.getByRole('status').textContent).toMatch(/Loading your profile/);
    expect(screen.getByRole('status').getAttribute('aria-busy')).toBe('true');
    expect(document.querySelectorAll('.pf-sk').length).toBeGreaterThanOrEqual(3);
    release(await base.profile.getDashboard('WEEK'));
    await screen.findByRole('heading', { level: 3, name: 'Rating' });
    expect(screen.queryByText(/Loading your profile/)).toBeNull();
  });

  it('a failed load shows a plain message and a retry', async () => {
    let calls = 0;
    const base = createDemoServices();
    renderUi(<ProfileScreen />, { services: withProfile(async (r) => { if (++calls === 1) throw new Error('The database is busy.'); return base.profile.getDashboard(r); }) });
    expect((await screen.findByRole('alert')).textContent).toMatch(/The database is busy/);
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    await screen.findByRole('heading', { level: 3, name: 'Rating' });
  });

  it('thin data: the cards say "Not enough games yet" instead of inventing items', async () => {
    const base = createDemoServices();
    const thin = async (r: 'WEEK' | 'MONTH'): Promise<ProfileDashboard> => {
      const d = await base.profile.getDashboard(r);
      const note = { items: [], status: 'NOT_ENOUGH' as const, message: 'Not enough games yet. Finish 3 more games and this fills in.' };
      return { ...d, goingWell: note, needsWork: note, mistakes: { items: [], status: 'NOT_ENOUGH', message: 'Not enough games yet. Finish 3 more games and your repeated mistakes show up here.', source: 's' } };
    };
    renderUi(<ProfileScreen />, { services: withProfile(thin) });
    await screen.findByRole('heading', { name: 'Needs work' });
    expect(screen.getAllByText(/^Not enough games yet/).length).toBe(3);
  });
});

describe('five-tab navigation', () => {
  it('has Today, Play, Train, Progress, Profile in one five-column row, and Profile opens its screen', async () => {
    render(<App services={createDemoServices()} />);
    const nav = screen.getByRole('navigation', { name: 'Main' });
    expect(within(nav).getAllByRole('button').map((b) => b.textContent)).toEqual(['Today', 'Play', 'Train', 'Progress', 'Profile']);
    expect((nav as HTMLElement).style.gridTemplateColumns).toContain('repeat(5');
    fireEvent.click(within(nav).getByRole('button', { name: 'Profile' }));
    expect(await screen.findByRole('heading', { level: 1, name: 'Profile' })).toBeTruthy();
    expect(within(nav).getByRole('button', { name: 'Profile' }).getAttribute('aria-current')).toBe('page');
    expect(within(nav).getByRole('button', { name: 'Profile' }).querySelector('svg')).toBeTruthy();
  });
});
