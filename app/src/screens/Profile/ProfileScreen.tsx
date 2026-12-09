// Profile: your own performance on one calm page. Header (rating, streak, last 7 days), Week | Month trends, common mistakes,
// then "Going well" and "Needs work". Everything is computed on the phone from data that is already stored (profileService).
import { useState } from 'react';
import './profile.css';
import { useAsync } from '../../ui/hooks';
import { useServices } from '../../ui/ServicesContext';
import { useNav } from '../../ui/stores';
import { Icon } from '../../components/common/icons';
import { ErrorNote, Screen } from '../../components/common/ui';
import type { ProfileDashboard, ProfileInsightList, ProfileMetric, ProfileMistake, ProfileRange } from '../../ui/services';
import { TrendChart } from './TrendChart';

const RANGES: { id: ProfileRange; label: string }[] = [{ id: 'WEEK', label: 'Week' }, { id: 'MONTH', label: 'Month' }];

export function ProfileScreen() {
  const s = useServices();
  const [range, setRange] = useState<ProfileRange>('WEEK');
  const d = useAsync(() => s.profile.getDashboard(range), [range]);
  return (
    <Screen title="Profile">
      {d.error && !d.data && (
        <div className="card">
          <ErrorNote error={d.error} />
          <button type="button" className="btn" onClick={d.reload}>Try again</button>
        </div>
      )}
      {!d.data && !d.error && <ProfileSkeleton />}
      {d.data && !d.data.hasData && <EmptyProfile />}
      {d.data && d.data.hasData && (
        <div className={d.loading ? 'pf-stale' : undefined} aria-busy={d.loading}>
          <HeaderCard data={d.data} />
          <section aria-labelledby="pf-trends">
            <div className="pf-section-head">
              <h2 id="pf-trends" className="pf-h2">Trends</h2>
              <div className="pf-seg" role="group" aria-label="Trend period">
                {RANGES.map((r) => (
                  <button key={r.id} type="button" className={`pf-seg-btn${range === r.id ? ' on' : ''}`} aria-pressed={range === r.id} onClick={() => setRange(r.id)}>{r.label}</button>
                ))}
              </div>
            </div>
            <p className="muted small pf-period">{d.data.periods.current}, compared with {d.data.periods.previous}.</p>
            {d.data.metrics.map((m) => <MetricCard key={m.id} metric={m} periods={d.data!.periods} />)}
          </section>
          <MistakesSection data={d.data} />
          <section aria-label="Going well and needs work" className="pf-split">
            <InsightCard kind="good" title="Going well" list={d.data.goingWell} />
            <InsightCard kind="bad" title="Needs work" list={d.data.needsWork} />
          </section>
        </div>
      )}
    </Screen>
  );
}

// ------------------------------------------------------------------------------------------------ states
function ProfileSkeleton() {
  return (
    <div className="pf-skel" role="status" aria-live="polite" aria-busy="true">
      <span className="pf-sr">Loading your profile</span>
      <div className="pf-sk pf-sk-head" />
      <div className="pf-sk pf-sk-line" />
      <div className="pf-sk pf-sk-card" />
      <div className="pf-sk pf-sk-card" />
      <div className="pf-sk pf-sk-card" />
    </div>
  );
}

function EmptyProfile() {
  const go = useNav((n) => n.go);
  return (
    <div className="card pf-empty">
      <h2 className="pf-h2">Your profile is waiting for your first game</h2>
      <p>Play a game and your rating, trends and mistakes will show up here.</p>
      <button type="button" className="btn btn-primary btn-big" onClick={() => go('play')}>Play your first game</button>
    </div>
  );
}

// ------------------------------------------------------------------------------------------------ header
function HeaderCard({ data }: { data: ProfileDashboard }) {
  const h = data.header;
  return (
    <div className="card pf-head" aria-label="Your summary">
      <div className="pf-head-top">
        <div>
          <div className="pf-rating">{h.rating}{h.provisional ? ' ±' : ''}</div>
          <div className="pf-cap">Rating{h.provisional ? ', provisional' : ''}</div>
        </div>
        <div className="pf-streak">
          <div className="pf-streak-n">{h.streakDays}</div>
          <div className="pf-cap">{h.streakDays === 1 ? 'day in a row' : 'days in a row'}</div>
        </div>
      </div>
      <h2 className="pf-h3">Last 7 days</h2>
      <dl className="pf-week">
        <div><dd>{h.week.games}</dd><dt>{h.week.games === 1 ? 'Game' : 'Games'}</dt></div>
        <div><dd>{h.week.minutes}</dd><dt>Minutes</dt></div>
        <div><dd>{h.week.puzzles}</dd><dt>Puzzles{h.week.puzzleSuccessPct === null ? '' : `, ${h.week.puzzleSuccessPct}% solved`}</dt></div>
        <div><dd>{h.week.activeDays}/7</dd><dt>Active days</dt></div>
      </dl>
    </div>
  );
}

// ------------------------------------------------------------------------------------------------ trends
const MINUS = '−';

/** Change vs the previous period: arrow + signed number + words, never colour alone. */
export function Delta({ metric, previousName }: { metric: ProfileMetric; previousName: string }) {
  if (metric.delta === null) return <p className="pf-delta pf-flat">Not enough data to compare yet</p>;
  const unit = metric.unit === '%' ? (Math.abs(metric.delta) === 1 ? ' point' : ' points') : metric.unit;
  const d = metric.delta;
  if (d === 0) return <p className="pf-delta pf-flat"><span aria-hidden="true">{'●'}</span> No change from {previousName}</p>;
  const up = d > 0;
  const n = Math.abs(d);
  return (
    <p className={`pf-delta ${up ? 'pf-up' : 'pf-down'}`}>
      <span aria-hidden="true">{up ? '▲' : '▼'}</span> {up ? '+' : MINUS}{n}{unit}
      <span className="pf-delta-words"> {up ? 'up' : 'down'} from {previousName}</span>
    </p>
  );
}

function MetricCard({ metric, periods }: { metric: ProfileMetric; periods: ProfileDashboard['periods'] }) {
  const shown = metric.current === null ? 'Not enough data' : `${metric.current}${metric.unit === '%' ? '%' : metric.unit}`;
  return (
    <article className="card pf-metric" aria-label={`${metric.label}: ${shown}`}>
      <div className="pf-metric-top">
        <h3 className="pf-h3">{metric.label}</h3>
        <div className={`pf-now${metric.current === null ? ' pf-now-none' : ''}`}>{shown}</div>
      </div>
      <Delta metric={metric} previousName={periods.previous} />
      <TrendChart metric={metric} periodName={periods.current} />
      <p className="muted small pf-basis">{metric.basis}</p>
    </article>
  );
}

// ------------------------------------------------------------------------------------------------ mistakes
function MistakeRow({ m, rank }: { m: ProfileMistake; rank: number }) {
  const go = useNav((n) => n.go);
  const body = (
    <>
      <span className="pf-rank" aria-hidden="true">{rank}</span>
      <span className="pf-mistake-text">
        <strong>{m.title}</strong>
        <span className="pf-mistake-desc">{m.description}</span>
      </span>
      <span className="pf-count"><strong>{m.count}</strong><span>{m.count === 1 ? 'time' : 'times'}</span></span>
      {m.route && <Icon name="chevron" />}
    </>
  );
  return m.route
    ? <li><button type="button" className="pf-mistake pf-tap" aria-label={`${m.title}, ${m.count} times. Practise this`} onClick={() => go(m.route!, { from: 'profile' })}>{body}</button></li>
    : <li><div className="pf-mistake">{body}</div></li>;
}

function MistakesSection({ data }: { data: ProfileDashboard }) {
  const m = data.mistakes;
  return (
    <section aria-labelledby="pf-mistakes">
      <h2 id="pf-mistakes" className="pf-h2 pf-block-title">Common mistakes</h2>
      {m.items.length > 0 ? (
        <>
          <ol className="pf-mistakes">{m.items.map((x, i) => <MistakeRow key={x.id} m={x} rank={i + 1} />)}</ol>
          <p className="muted small">{m.source}</p>
        </>
      ) : (
        <div className="card"><p className="pf-note">{m.message}</p></div>
      )}
    </section>
  );
}

// ------------------------------------------------------------------------------------------------ going well / needs work
function InsightCard({ kind, title, list }: { kind: 'good' | 'bad'; title: string; list: ProfileInsightList }) {
  return (
    <div className={`card pf-insight pf-insight-${kind}`}>
      <h2 className="pf-h2 pf-insight-title">
        <svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
          {kind === 'good' ? <path d="M5 12.5l4.5 4.5L19 7.5" /> : <path d="M12 5v9M12 18.5v.5" />}
        </svg>
        {title}
      </h2>
      {list.items.length > 0 ? (
        <ul className="pf-insights">
          {list.items.map((i) => (
            <li key={i.id}>
              <strong>{i.title}</strong>
              <span className="pf-insight-detail">{i.detail}</span>
              <span className="pf-insight-src">{i.source}</span>
            </li>
          ))}
        </ul>
      ) : <p className="pf-note">{list.message}</p>}
    </div>
  );
}
