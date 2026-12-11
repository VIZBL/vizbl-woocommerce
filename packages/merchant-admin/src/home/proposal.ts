import { z } from 'zod';

const names = z.array(z.string()).optional();

/**
 * What a proposal card shows. The contract types `summary` as an open object whose fields depend on
 * the proposal's kind, so it is parsed here, at the boundary; a summary that does not fit shows
 * only the proposal's kind.
 */
const proposalSummary = z.object({
  title: z.string().optional(),
  label: z.string().optional(),
  // A placement without a CSS selector says `null` (VZ-2774): null must not void the whole summary.
  selector: z.string().nullish(),
  /** A placement's position (VZ-2774). */
  mode: z.enum(['block', 'after', 'floating']).optional().catch(undefined),
  shows_on: z.object({ collections: names, tags: names, product_types: names }).optional(),
  /** VZ-2769: the button's address is the merchant's to give, on the card; `hint` says what to paste. */
  needs_address: z.object({ kind: z.enum(['link', 'whatsapp']).catch('link'), hint: z.string() }).optional(),
});
type ProposalSummary = z.infer<typeof proposalSummary>;

export function parseProposalSummary(summary: unknown): ProposalSummary {
  const parsed = proposalSummary.safeParse(summary);
  return parsed.success ? parsed.data : {};
}

type RuleCondition = { kind: 'collections' | 'tags' | 'types'; list: string };

/** Where a proposed button shows: every product when it names no condition. */
export function proposalConditions(showsOn: NonNullable<ProposalSummary['shows_on']>): RuleCondition[] {
  const conditions: RuleCondition[] = [];
  if (showsOn.collections?.length) conditions.push({ kind: 'collections', list: showsOn.collections.join(', ') });
  if (showsOn.tags?.length) conditions.push({ kind: 'tags', list: showsOn.tags.join(', ') });
  if (showsOn.product_types?.length) conditions.push({ kind: 'types', list: showsOn.product_types.join(', ') });
  return conditions;
}
