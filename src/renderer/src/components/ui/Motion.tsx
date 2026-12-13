// Numbers and rings that move to their value instead of jumping: a total whose digits roll, a ring
// filling, a tick drawing itself. With calm motion on they simply show the value.
import { useEffect, useRef, useState, type CSSProperties } from "react";
import { animate, motion, useAnimate } from "motion/react";
import { useReduced } from "@/theme";
import { drawCircle, drawTick, ease, ROLL_STAGGER } from "@/theme/motion";
import { groupNumber } from "@myapp/core";

export function useCountUp(value: number, ms = 700) {
  const reduced = useReduced();
  const [shown, setShown] = useState(reduced ? value : 0);
  const from = useRef(reduced ? value : 0);
  useEffect(() => {
    if (reduced) {
      setShown(value);
      from.current = value;
      return;
    }
    const c = animate(from.current, value, { duration: ms / 1000, ease: ease.out, onUpdate: (v) => setShown(v) });
    from.current = value;
    return () => c.stop();
  }, [value, ms, reduced]);
  return shown;
}

// "Roll, don't jump": each digit that changes rolls to its new value on a strip of 0-9, a beat after
// the one before; the rest stay still. The real text is in the page (copy, search and screen
// readers get "12,400"); the strips are drawn by CSS (.roll in styles/app.css), so they add nothing
// to it. A digit that wasn't there before rolls up from 0.
const isDigit = (c: string | undefined) => !!c && c >= "0" && c <= "9";
export function Rolling({ text, className }: { text: string; className?: string }) {
  // what it showed before, kept the way React allows (no ref read while drawing)
  const [seen, setSeen] = useState<{ text: string; prev: string | null }>({ text, prev: null });
  if (seen.text !== text) setSeen({ text, prev: seen.text });
  const prev = seen.text === text ? seen.prev : seen.text;
  const chars = Array.from(text);
  const was = chars.map((_, i) => (prev == null ? undefined : prev[prev.length - chars.length + i]));
  const delays: number[] = [];
  let changed = 0;
  for (let i = 0; i < chars.length; i++) {
    const moves = isDigit(chars[i]) && was[i] !== chars[i];
    delays.push(moves ? Math.min(changed, 6) * ROLL_STAGGER : 0);
    if (moves) changed += 1;
  }
  return (
    <span className={`tnum inline-flex ${className || ""}`}>
      {chars.map((ch, i) => {
        const at = chars.length - i; // counted from the right, so the units stay the units
        return isDigit(ch) ? (
          <span key={`d${at}`} className="roll" data-fresh={!isDigit(was[i]) || undefined} style={{ "--d": Number(ch), "--delay": `${delays[i]}s` } as CSSProperties}>
            {ch}
          </span>
        ) : (
          <span key={`c${at}`} className="whitespace-pre">
            {ch}
          </span>
        );
      })}
    </span>
  );
}

export function CountUp({ value, format = (n) => groupNumber(n), className }: { value: number; format?: (n: number) => string; className?: string }) {
  return <Rolling text={format(Math.round(value))} className={className} />;
}

// "Draw the win": a circle draws itself, then the tick inside it. For a moment worth marking (saved,
// done); about half a second in all.
export function DrawnCheck({ size = 18, className }: { size?: number; className?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" className={`shrink-0 text-success ${className || ""}`} aria-hidden>
      <motion.circle cx="12" cy="12" r="10" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" initial={{ pathLength: 0 }} animate={{ pathLength: 1 }} transition={drawCircle} style={{ rotate: -90, transformOrigin: "50% 50%" }} />
      <motion.path d="M7.6 12.4l3 3 5.9-6.2" fill="none" stroke="currentColor" strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round" initial={{ pathLength: 0, opacity: 0 }} animate={{ pathLength: 1, opacity: 1 }} transition={{ ...drawTick, opacity: { duration: 0.01, delay: drawTick.delay } }} />
    </svg>
  );
}

// A small "no" shake (a wrong password): left, right, smaller, still. Returns the element to put
// it on and the function that shakes it. Nothing moves with calm motion on.
export function useShake<T extends HTMLElement = HTMLDivElement>() {
  const [scope, run] = useAnimate<T>();
  const reduced = useReduced();
  const shake = () => {
    if (reduced || !scope.current) return;
    run(scope.current, { x: [0, -9, 8, -6, 4, -2, 0] }, { duration: 0.42, ease: "easeOut" });
  };
  return { ref: scope, shake };
}

export function ProgressRing({
  value,
  size = 56,
  stroke = 6,
  track = "var(--c-line)",
  color = "url(#ring-grad)",
  children,
  className,
}: {
  value: number; // 0..1
  size?: number;
  stroke?: number;
  track?: string;
  color?: string;
  children?: React.ReactNode;
  className?: string;
}) {
  const reduced = useReduced();
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const v = Math.max(0, Math.min(1, value || 0));
  return (
    <div className={`relative grid shrink-0 place-items-center ${className || ""}`} style={{ width: size, height: size }}>
      <svg width={size} height={size} className="-rotate-90">
        <defs>
          <linearGradient id="ring-grad" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor="var(--c-accent2)" />
            <stop offset="100%" stopColor="var(--c-accent)" />
          </linearGradient>
        </defs>
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={track} strokeWidth={stroke} />
        <motion.circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke={color}
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={c}
          initial={{ strokeDashoffset: reduced ? c * (1 - v) : c }}
          animate={{ strokeDashoffset: c * (1 - v) }}
          transition={{ duration: reduced ? 0 : 0.9, ease: ease.out }}
          style={{ filter: v > 0 ? "drop-shadow(0 0 6px var(--c-glow))" : undefined }}
        />
      </svg>
      {children && <div className="absolute inset-0 grid place-items-center">{children}</div>}
    </div>
  );
}

// a soft pulse behind something that is live (the next thing, a running task): a few beats when it
// appears, then still. An endless one keeps the window redrawing for as long as it's on screen.
export const Pulse = ({ color = "var(--c-accent)", size = 8, beats = 4 }: { color?: string; size?: number; beats?: number }) => (
  <span className="relative inline-flex" style={{ width: size, height: size }}>
    <span className="absolute inset-0 rounded-full" style={{ background: color, opacity: 0, animation: `pulse-ring 1.8s var(--ease-out) ${beats}` }} />
    <span className="relative rounded-full" style={{ width: size, height: size, background: color }} />
  </span>
);
