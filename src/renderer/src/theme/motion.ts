// One motion language, the phone's: short and eased. Entrances rise a few pixels and fade. The one
// overshoot allowed is a release: a pressed button sinks, then comes back a touch past its size
// and settles (a timed curve, not a spring), and a rolling digit lands the same way.
import type { Transition, Variants } from "motion/react";

export const ease = {
  standard: [0.2, 0, 0, 1] as const,
  out: [0, 0, 0.2, 1] as const,
  in: [0.4, 0, 1, 1] as const,
  // a little past, then back: a released press
  back: [0.34, 1.56, 0.64, 1] as const,
  // less past: a digit landing
  settle: [0.3, 1.28, 0.6, 1] as const,
  // slow in and out: a line being drawn
  draw: [0.65, 0, 0.35, 1] as const,
};
export const dur = { fast: 0.16, base: 0.24, slow: 0.34 };

export const glide: Transition = { duration: dur.base, ease: ease.standard };

// "fast, then slow": something opening (a section, a preview), and the rows below making room
export const expand: Transition = { duration: 0.35, ease: ease.out };
export const opens = { initial: { opacity: 0, height: 0 }, animate: { opacity: 1, height: "auto" }, exit: { opacity: 0, height: 0, transition: { duration: dur.fast, ease: ease.in } }, transition: expand } as const;

// "roll, don't jump": a number's digits roll to the new value, each a beat after the one before
export const roll: Transition = { duration: 0.56, ease: ease.settle };
export const ROLL_STAGGER = 0.07;

// "lift, then make room": a dragged row grows a little; the others slide out of its way
export const LIFT = 1.03;
export const makeRoom: Transition = { duration: 0.2, ease: ease.standard };
export const DRAG_ELASTIC = 0.35; // past the end of the list, a drag moves a third as far

// "draw the win": a circle, then a tick, about half a second
export const drawCircle: Transition = { duration: 0.28, ease: ease.draw };
export const drawTick: Transition = { duration: 0.19, ease: ease.out, delay: 0.28 };
export const WIN_MS = 470;
export const quick: Transition = { duration: dur.fast, ease: ease.standard };

// staggered list/card entrance, capped so long lists don't drag
export const rise = (i = 0, step = 0.035): { initial: any; animate: any; transition: Transition } => ({
  initial: { opacity: 0, y: 8 },
  animate: { opacity: 1, y: 0 },
  transition: { duration: dur.slow, ease: ease.out, delay: Math.min(i, 10) * step },
});

export const page: Variants = {
  initial: { opacity: 0, y: 6 },
  enter: { opacity: 1, y: 0, transition: { duration: 0.26, ease: ease.out } },
  exit: { opacity: 0, y: -4, transition: { duration: 0.14, ease: ease.in } },
};

export const pop: Variants = {
  initial: { opacity: 0, scale: 0.97, y: 6 },
  enter: { opacity: 1, scale: 1, y: 0, transition: { duration: 0.2, ease: ease.out } },
  exit: { opacity: 0, scale: 0.98, y: 4, transition: { duration: 0.13, ease: ease.in } },
};
