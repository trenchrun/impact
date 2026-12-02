/** Impact: the world with the player minus the same world without them, person by person. */
import { WEALTH_EPS, WELLBEING_EPS } from './config.ts';
import type { World } from './world.ts';

export interface ImpactSummary {
  /** People whose lives measurably differ because you exist. */
  touched: number;
  betterOff: number;
  worseOff: number;
  jobsGained: number;
  jobsLost: number;
  /** Total change in other people's savings ($). */
  wealthDelta: number;
  /** Sum of wellbeing changes across everyone (in person-wellbeing units). */
  wellbeingDelta: number;
  /** People holding your idea (none exist in the world without you). */
  ideaHolders: number;
}

export function emptyImpact(): ImpactSummary {
  return { touched: 0, betterOff: 0, worseOff: 0, jobsGained: 0, jobsLost: 0, wealthDelta: 0, wellbeingDelta: 0, ideaHolders: 0 };
}

/** Compares two worlds person by person; `perCell` receives the wellbeing change summed per map cell. */
export function measureImpact(withYou: World, withoutYou: World, perCell?: Float32Array): ImpactSummary {
  const a = withYou.s;
  const b = withoutYou.s;
  const { n, viewCell } = withYou.pop;
  const out = emptyImpact();
  perCell?.fill(0);
  for (let i = 0; i < n; i++) {
    const dWealth = a.wealth[i] - b.wealth[i];
    const dWell = a.wellbeing[i] - b.wellbeing[i];
    const empA = a.employer[i] >= 0;
    const empB = b.employer[i] >= 0;
    const differs =
      dWealth > WEALTH_EPS || dWealth < -WEALTH_EPS || dWell > WELLBEING_EPS || dWell < -WELLBEING_EPS ||
      a.employer[i] !== b.employer[i] || a.idea[i] !== b.idea[i] || a.edu[i] !== b.edu[i];
    if (!differs) continue;
    out.touched++;
    if (dWell > WELLBEING_EPS) out.betterOff++;
    else if (dWell < -WELLBEING_EPS) out.worseOff++;
    if (empA && !empB) out.jobsGained++;
    else if (!empA && empB) out.jobsLost++;
    out.wealthDelta += dWealth;
    out.wellbeingDelta += dWell;
    if (perCell) perCell[viewCell[i]] += dWell;
  }
  out.ideaHolders = a.ideaCount - b.ideaCount;
  return out;
}
