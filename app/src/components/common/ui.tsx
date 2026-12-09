// Small shared UI building blocks.
import { startTransition, useEffect, useRef, useState, type ReactNode } from 'react';
import { Icon } from './icons';

export function Screen({ title, subtitle, children, actions }: { title: string; subtitle?: ReactNode; children: ReactNode; actions?: ReactNode }) {
  return (
    <section className="screen" aria-label={title}>
      <header className="screen-head">
        <div><h1>{title}</h1>{subtitle && <p className="muted">{subtitle}</p>}</div>
        {actions}
      </header>
      {children}
    </section>
  );
}

export function Card({ title, children, footer, tone }: { title?: ReactNode; children?: ReactNode; footer?: ReactNode; tone?: 'warn' | 'ok' | 'danger' }) {
  return (
    <div className={`card${tone ? ` card-${tone}` : ''}`}>
      {title && <h2 className="card-title">{title}</h2>}
      {children}
      {footer && <div className="card-foot">{footer}</div>}
    </div>
  );
}

export function Tabs<T extends string>({ tabs, value, onChange, label }: { tabs: { id: NoInfer<T>; label: string }[]; value: T; onChange(v: T): void; label: string }) {
  const row = useRef<HTMLDivElement>(null);
  // The tapped chip lights up on the same frame; the (possibly heavy) section below renders as a low-priority transition.
  const [shown, setShown] = useState(value);
  useEffect(() => setShown(value), [value]);
  const [edge, setEdge] = useState({ left: false, right: false });
  const measure = () => {
    const el = row.current; if (!el) return;
    const left = el.scrollLeft > 4; const right = el.scrollLeft + el.clientWidth < el.scrollWidth - 4;
    setEdge((e) => (e.left === left && e.right === right ? e : { left, right }));
  };
  // One scrolling row: bring the selected tab into view (a screen can open on its 5th tab).
  useEffect(() => {
    const el = row.current; const on = el?.querySelector<HTMLElement>('[aria-selected="true"]');
    if (el && on) el.scrollLeft = Math.max(0, on.offsetLeft - 16);
    measure();
  }, [shown]);
  return (
    <div className={`tabs${edge.left ? ' more-left' : ''}${edge.right ? ' more-right' : ''}`} role="tablist" aria-label={label} ref={row} onScroll={measure}>
      {tabs.map((t) => (
        <button key={t.id} type="button" role="tab" aria-selected={shown === t.id} className={shown === t.id ? 'tab active' : 'tab'} onClick={() => { setShown(t.id); startTransition(() => onChange(t.id)); }}>
          {t.label}
        </button>
      ))}
    </div>
  );
}

/** Loading state shown on the very first frame (never a blank or stale screen): soft placeholder blocks, no text to read. */
export function Loading({ what = 'Loading' }: { what?: string }) {
  return <div className="skeleton" role="status" aria-label={`${what}…`} aria-busy="true"><span /><span /><span /></div>;
}
export function ErrorNote({ error }: { error: string | null }) { return error ? <p className="error" role="alert">{error}</p> : null; }

/** "Lichess features need internet" (§5.2 queue rules, Invariant 6). */
export function OfflineBanner({ online, feature = 'This feature' }: { online: boolean; feature?: string }) {
  if (online) return null;
  return <div className="banner banner-offline" role="status">{feature} needs internet.</div>;
}

/** Two-step confirmation for destructive actions. */
export function ConfirmButton({ label, confirmLabel, prompt, onConfirm, danger, requireText }: {
  label: string; confirmLabel: string; prompt: string; onConfirm(): void | Promise<void>; danger?: boolean; requireText?: string;
}) {
  const [asking, setAsking] = useState(false);
  const [typed, setTyped] = useState('');
  const box = useRef<HTMLDivElement>(null);
  // On a short screen the question can open below the fold: bring it (and its buttons) into view.
  useEffect(() => { if (asking) box.current?.scrollIntoView?.({ block: 'nearest' }); }, [asking]);
  if (!asking) return <button type="button" className={danger ? 'btn btn-danger-outline' : 'btn'} onClick={() => setAsking(true)}>{label}</button>;
  const ok = !requireText || typed.trim().toUpperCase() === requireText.toUpperCase();
  return (
    <div className="confirm" role="alertdialog" aria-label={prompt} ref={box}>
      <p>{prompt}</p>
      {requireText && (
        <label className="field">Type {requireText} to confirm
          <input value={typed} onChange={(e) => setTyped(e.target.value)} aria-label={`Type ${requireText} to confirm`} />
        </label>
      )}
      <div className="row">
        <button type="button" className="btn" onClick={() => { setAsking(false); setTyped(''); }}>Cancel</button>
        <button type="button" className={danger ? 'btn btn-danger' : 'btn btn-primary'} disabled={!ok} onClick={() => { setAsking(false); setTyped(''); void onConfirm(); }}>{confirmLabel}</button>
      </div>
    </div>
  );
}

export function Stat({ label, value, hint }: { label: string; value: ReactNode; hint?: string }) {
  return <div className="stat"><div className="stat-value">{value}</div><div className="stat-label">{label}</div>{hint && <div className="muted small">{hint}</div>}</div>;
}

/** A large tappable row that leads to another screen: one title, at most one quiet line, a chevron. */
export function RowLink({ title, note, onClick }: { title: string; note?: ReactNode; onClick(): void }) {
  return (
    <button type="button" className="row-link" onClick={onClick}>
      <span className="row-link-text"><strong>{title}</strong>{note && <span className="muted small">{note}</span>}</span>
      <Icon name="chevron" />
    </button>
  );
}

/** Dead-end guard: an empty area always names what is missing in one line and offers exactly one action that works. */
export function EmptyState({ title, action, onAction, busy, bare }: { title: string; action: string; onAction(): void; busy?: boolean; bare?: boolean }) {
  return (
    <div className={bare ? 'empty-state' : 'card empty-state'} role="status">
      <h2 className="card-title">{title}</h2>
      <button type="button" className="btn btn-primary btn-big" disabled={busy} onClick={onAction}>{action}</button>
    </div>
  );
}
