import React, { useMemo } from 'react';
import { useFestiveMode } from '../../utils/festive';

const FLAKE_COUNT = 36;

// Deterministic pseudo-random so flakes don't jump around between renders.
function seeded(i: number, salt: number) {
  const x = Math.sin(i * 12.9898 + salt * 78.233) * 43758.5453;
  return x - Math.floor(x);
}

/**
 * Light decorative snowfall. Purely visual: aria-hidden, no pointer events,
 * hidden from print, and not rendered at all for reduced-motion users (CSS).
 */
export function Snowfall() {
  const festive = useFestiveMode();

  const flakes = useMemo(
    () =>
      Array.from({ length: FLAKE_COUNT }, (_, i) => {
        const size = 3 + seeded(i, 1) * 5;
        return {
          left: `${seeded(i, 2) * 100}%`,
          size,
          duration: 11 + seeded(i, 3) * 12,
          delay: -seeded(i, 4) * 20,
          drift: `${(seeded(i, 5) - 0.5) * 80}px`,
          opacity: 0.35 + seeded(i, 6) * 0.5,
        };
      }),
    [],
  );

  if (!festive) return null;

  return (
    <div aria-hidden="true" className="penny-snowfall no-print">
      {flakes.map((f, i) => (
        <span
          key={i}
          className="penny-snowflake"
          style={
            {
              left: f.left,
              width: f.size,
              height: f.size,
              opacity: f.opacity,
              animationDuration: `${f.duration}s`,
              animationDelay: `${f.delay}s`,
              '--drift': f.drift,
            } as React.CSSProperties
          }
        />
      ))}
    </div>
  );
}

export default Snowfall;
