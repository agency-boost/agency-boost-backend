import { RECRUITMENT_HESITATIONS, RECRUITMENT_MOTIVATIONS } from '@/domain/constants';

/**
 * **A port of the recruitment prototype's `renderPlan`** (Phase 17, exit test 3), over the backend's own constants.
 *
 * The plan the API serves is compared, brief for brief, with what `renderPlan` would draw from the same words: the
 * playbook in the prototype's shapes, its chips' labels and its chips' order. The chips are `RECRUITMENT_MOTIVATIONS`
 * and `RECRUITMENT_HESITATIONS`, which are the prototype's, in its order, with the client's shorter words
 * (P18.7-T6 AC-2).
 */

/** One profile, in the prototype's shape. */
export interface PrototypeProfile {
  label: string;
  tagline: string;
  bestFor: string;
  benefits: string[];
  openings: Record<string, string>;
}
export interface PrototypeObjection { says: string; reply: string }

/** The words of the plan a playbook in the prototype's own shapes renders. */
export interface PrototypeWords {
  PROFILES: Record<string, PrototypeProfile>;
  OBJECTIONS: Record<string, PrototypeObjection>;
  OBJECTION_OVERRIDES: Record<string, Record<string, PrototypeObjection>>;
  CLOSING: string;
}

/** What `renderPlan` draws, block by block, in the order it draws it. */
export interface RenderedPlan {
  tag: string;
  heading: string;
  tagline: string;
  pill: string;
  goodFitFor: string;
  openingsLabel: string;
  openings: { tag: string | null; line: string }[];
  benefits: string[];
  objections: { says: string; reply: string }[];
  nextAction: string;
}

/**
 * **A port of `renderPlan`** (`:565-621`), statement for statement, over a playbook in the prototype's
 * shapes — the HTML template replaced by the values it interpolates, so a test can compare them.
 *
 * A motivation's tag is its chip's label, as `renderPlan` reads it from the chip — the chip **as it ships**, so the
 * client's shorter words tag an opening as they label its chip (P18.7-T6 AC-2).
 */
export function renderPlanPort(
  words: PrototypeWords,
  state: { type: string; motivation: string[]; hesitation: string[] },
): RenderedPlan {
  const labelFor = (val: string) => RECRUITMENT_MOTIVATIONS.find((c) => c.code === val)!.label;
  const profile = words.PROFILES[state.type];
  const multiMotivation = state.motivation.length > 1;
  const openings = state.motivation.map((m) => ({
    tag: multiMotivation ? labelFor(m) : null,
    line: profile.openings[m],
  }));
  const objections = state.hesitation.map((h) => {
    const objection = (words.OBJECTION_OVERRIDES[state.type] && words.OBJECTION_OVERRIDES[state.type][h])
      || words.OBJECTIONS[h];
    return { says: objection.says, reply: objection.reply };
  });
  return {
    tag: 'Candidate profile',
    heading: profile.label,
    tagline: profile.tagline,
    pill: 'Plan ready',
    goodFitFor: profile.bestFor,
    openingsLabel: `Opening line${multiMotivation ? 's' : ''}`,
    openings,
    benefits: [...profile.benefits],
    objections,
    nextAction: words.CLOSING,
  };
}

/**
 * The chips a brief selects, **in the chips' order** (`:521`): `Array.from(group.querySelectorAll(
 * '.chip.selected'))` reads the DOM in document order, whatever order they were clicked in.
 */
export function inChipOrder(question: 'motivation' | 'hesitation', chosen: readonly string[]): string[] {
  const chips = question === 'motivation' ? RECRUITMENT_MOTIVATIONS : RECRUITMENT_HESITATIONS;
  return chips.map((c) => c.code).filter((code) => chosen.includes(code));
}

/** Every non-empty subset of a list, each in the list's order: 2ⁿ − 1 of them. */
export function nonEmptySubsets<T>(items: readonly T[]): T[][] {
  const out: T[][] = [];
  for (let mask = 1; mask < 1 << items.length; mask += 1) {
    out.push(items.filter((_, i) => (mask & (1 << i)) !== 0));
  }
  return out;
}
