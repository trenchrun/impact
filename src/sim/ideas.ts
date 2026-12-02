/** Spreading the player's idea: telling contacts once, persuading one person, and starting the commitments that keep spreading it. */
import type { ActionResult } from './actions.ts';
import { money } from './commitments.ts';
import { CAMPAIGN_COST_PER_DAY, CAMPAIGN_HOURS, CAMPAIGN_REACH, IDEA_STRENGTH_MIN, PROMOTE_IDEA_HOURS, SHARE_CONVINCE_P } from './config.ts';
import { nameOf } from './population.ts';
import { P, rnd } from './rng.ts';
import type { Player, World } from './world.ts';

/** Makes `text` your idea and tells each contact once; its strength comes from your charisma. */
export function shareIdea(world: World, player: Player, text: string): ActionResult {
  const { pop, s } = world;
  const idea = text.trim();
  player.idea = idea;
  s.ideaStrength = IDEA_STRENGTH_MIN + (1 - IDEA_STRENGTH_MIN) * player.spec.traits.charisma;
  let convinced = 0;
  for (const t of player.ties) {
    if (!s.idea[t] && rnd(pop.seed, t, s.day, P.IDEA_SEED) < SHARE_CONVINCE_P * s.ideaStrength * pop.openness[t]) {
      s.idea[t] = 1;
      convinced++;
    }
  }
  s.ideaCount += convinced;
  return {
    ok: true,
    message: `You told the people you know about "${idea}". ${convinced} of them were convinced right away.`,
  };
}

/** Starts the commitment to keep telling your contacts about your idea every day. */
export function promoteIdea(world: World, player: Player): ActionResult {
  player.commitments.push({ id: player.nextCommitmentId++, kind: 'promoteIdea', since: world.s.day });
  return {
    ok: true,
    message: `You will keep telling the people you know about "${player.idea}" every day, ${PROMOTE_IDEA_HOURS} hours a week.`,
  };
}

/** Makes the case for your idea to one person; they adopt it with the chance a contact told once has. */
export function persuade(world: World, player: Player, person: number): ActionResult {
  const { pop, s } = world;
  const name = nameOf(pop.seed, person);
  if (rnd(pop.seed, person, s.day, P.PERSUADE) >= SHARE_CONVINCE_P * s.ideaStrength * pop.openness[person]) {
    return { ok: false, message: `${name} heard you out but wasn't convinced. Try again another day.` };
  }
  s.idea[person] = 1;
  s.ideaCount++;
  return { ok: true, message: `You convinced ${name} of "${player.idea}".` };
}

/** Starts an idea campaign in the cell, which canvasses CAMPAIGN_REACH of its residents a day. */
export function campaign(world: World, player: Player, cell: number): ActionResult {
  player.commitments.push({ id: player.nextCommitmentId++, kind: 'campaign', since: world.s.day, cell });
  return {
    ok: true,
    message: `You started campaigning for "${player.idea}" here: about ${CAMPAIGN_REACH} residents a day, ${CAMPAIGN_HOURS} hours a week, ${money(CAMPAIGN_COST_PER_DAY)} a day.`,
  };
}
