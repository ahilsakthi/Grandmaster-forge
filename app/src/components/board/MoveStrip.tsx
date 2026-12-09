import { useEffect, useRef } from 'react';
import type { MoveView } from '../../ui/services';
import { fullMoveNumberAtPly } from '../../domain/startPosition';

/** Read-only score sheet for a live game: one quiet line of moves, newest at the end. Moves only; never an evaluation or a hint. */
export function MoveStrip({ moves, startingFen }: { moves: MoveView[]; startingFen: string }) {
  const el = useRef<HTMLOListElement>(null);
  useEffect(() => { if (el.current) el.current.scrollLeft = el.current.scrollWidth; }, [moves.length]);
  if (moves.length === 0) return null;
  return (
    <ol className="move-strip" aria-label="Moves played" ref={el}>
      {moves.map((m, i) => (
        <li key={m.ply} className={i === moves.length - 1 ? 'mv-last' : undefined}>
          {(m.side === 'WHITE' || i === 0) && <span className="mv-no">{fullMoveNumberAtPly(startingFen, m.ply)}{m.side === 'WHITE' ? '.' : '…'} </span>}{m.san}
        </li>
      ))}
    </ol>
  );
}
