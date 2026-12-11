import { setPlacement } from '@vizbl/admin-api/generated/clients/Placement/setPlacement';
import { checkVizblKey } from '@vizbl/admin-api/generated/clients/Vizbl/checkVizblKey';
import { getVizblQueryKey } from '@vizbl/admin-api/generated/hooks/Vizbl/useGetVizbl';
import { useSyncVizbl } from '@vizbl/admin-api/generated/hooks/Vizbl/useSyncVizbl';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { CheckIcon } from 'lucide-react';
import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { toast } from '@/components/ui/toast';
import { cn } from '@/lib/utils';
import { BrandLink, useBrandSite } from '../brand-site';
import { ConnectButton } from '../connect';
import { ExternalLinkGlyph } from '../external-link';
import { ICON } from '../icons';
import { linkButton } from '../link-button';
import { apiMessage } from '../query';
import { widgetHint } from '../settings/advanced';
import { dialogPlacement, type PlacementSettings, placementPosition, storedPlacement } from '../settings/button-form';
import { PlacementDialog } from '../settings/placement-dialog';
import { useBrand, useShop } from '../shop';
import { chosenPlacement, nextStep, type SetupStep, type StepStatus } from './setup';

/**
 * How a step's action looks: the step to do now gets a button under its reason; every other step's
 * action is a link at the end of its line, the size of its text. The page's one filled button is the
 * assistant's Send, so the step stands out by its ring, its reason and its place, not by a second fill.
 */
type ActionLook = 'now' | 'later';
const ACTION = {
  now: { variant: 'outline', className: undefined },
  later: { variant: 'link', className: 'h-auto px-0 py-1 has-data-[icon=inline-end]:pr-0' },
} as const satisfies Record<ActionLook, { variant: 'outline' | 'link'; className: string | undefined }>;

function SyncAction({ look }: { look: ActionLook }) {
  const { t } = useTranslation();
  const brand = useBrand();
  const client = useQueryClient();
  const sync = useSyncVizbl({
    mutation: {
      onSuccess: async () => {
        await client.invalidateQueries({ queryKey: getVizblQueryKey() });
        toast.add({ title: t('home.setup.account.synced', { brand }), type: 'success' });
      },
    },
  });
  return (
    <Button variant={ACTION[look].variant} size="sm" className={ACTION[look].className} disabled={sync.isPending} onClick={() => sync.mutate()}>
      {t('home.setup.account.sync')}
    </Button>
  );
}

function CheckAction({ keys, look }: { keys: string[]; look: ActionLook }) {
  const { t } = useTranslation();
  const client = useQueryClient();
  // The generated hook runs one check per call; these run together and settle as one action.
  const check = useMutation({
    mutationFn: () => Promise.all(keys.map((key_id) => checkVizblKey({ data: { key_id } }))),
    onSettled: () => client.invalidateQueries({ queryKey: getVizblQueryKey() }),
  });
  return (
    <Button variant={ACTION[look].variant} size="sm" className={ACTION[look].className} disabled={check.isPending} onClick={() => check.mutate()}>
      {t('home.setup.account.check')}
    </Button>
  );
}

/** An answer a step waits for: on its way, failed with its error, and how to ask for it again. */
type StepQuery = { error: unknown; retry: () => void };
/** The answers the storefront step reads besides the steps themselves. */
type SetupQueries = { placement: StepQuery; theme: StepQuery };

/**
 * The step's own action: the dialog of the three positions, as Settings has it. Applying a position is
 * the merchant's choice of it (`confirmed`), which is what the step waits for.
 */
function PlacementAction({ placement, look, label }: { placement: Extract<SetupStep, { id: 'storefront' }>['placement']; look: ActionLook; label: string }) {
  const { platform } = useShop();
  const client = useQueryClient();
  const [open, setOpen] = useState(false);
  const save = useMutation({
    mutationFn: (next: PlacementSettings) => setPlacement({ data: storedPlacement({ placement: next, confirmed: true }) }),
    meta: { inlineError: true },
    onSuccess: async () => {
      await client.invalidateQueries();
      setOpen(false);
    },
  });
  return (
    <>
      <Button
        variant={ACTION[look].variant}
        size="sm"
        className={ACTION[look].className}
        aria-haspopup="dialog"
        onClick={() => {
          save.reset();
          setOpen(true);
        }}
      >
        {label}
      </Button>
      <PlacementDialog
        open={open}
        onOpenChange={setOpen}
        placement={dialogPlacement({ placement, platform })}
        platform={platform}
        button={undefined}
        onApply={(next) => save.mutate(next)}
        saving={save.isPending}
        error={save.isError ? apiMessage(save.error) : undefined}
      />
    </>
  );
}

/** What a step says (its count beside its name, its detail under it) and the action it runs itself (spec v3, 4.1). */
function useStepContent({ step, look, queries }: { step: SetupStep; look: ActionLook; queries: SetupQueries }) {
  const { t } = useTranslation();
  const { brand, cabinet } = useBrandSite();
  const { platform } = useShop();
  const { variant, className } = ACTION[look];
  switch (step.id) {
    case 'account': {
      const title = t('home.setup.account.title', { brand });
      if (!step.connected) return { title, detail: t('home.setup.account.todo'), action: <ConnectButton variant={variant} className={className} /> };
      if (!step.issue)
        return {
          title,
          detail: t('home.setup.account.done', { company: step.company ?? brand }),
          action: <BrandLink href={cabinet} label={t('home.setup.account.open', { brand })} variant={variant} className={className} />,
        };
      // A widget that cannot open is the account's to fix. A failed check says what failed and, as
      // Settings does, what fixes it; a sync, when it does, is the action.
      const fix = step.issue === 'failed' ? widgetHint({ code: step.failure, hasKey: true }) : undefined;
      const failed = [
        t('home.setup.account.failed', { reason: step.failure ? t(`settings.advanced.checkCode.${step.failure}`, { brand }) : '' }),
        fix ? t(fix.key, { brand, domain: step.host }) : null,
      ];
      const detail = {
        missing: t('home.setup.account.missing', { brand }),
        unchecked: t('home.setup.account.unchecked'),
        failed: failed.filter((sentence) => sentence !== null).join(' '),
      };
      return {
        // Connected already: the row says what is left, so it never asks to connect an account that is.
        title: t(`home.setup.account.titleIssue.${step.issue}`),
        detail: detail[step.issue],
        action:
          step.issue === 'missing' || fix?.sync ? (
            <SyncAction look={look} />
          ) : step.issue === 'unchecked' ? (
            <CheckAction keys={step.unchecked} look={look} />
          ) : null,
      };
    }
    case 'objects':
      return {
        title: t('home.setup.objects.title'),
        detail:
          step.products === 0
            ? t('home.setup.objects.empty')
            : step.review > 0
              ? t('home.setup.objects.review', { count: step.review })
              : t('home.setup.objects.detail', { objects: step.objects, products: step.products }),
        // The list is worth opening whatever the count, so the row always offers it.
        action: (
          <Link to="/products" aria-label={t('home.setup.objects.actionLabel')} className={cn(linkButton({ variant, size: 'sm' }), className)}>
            {t('home.setup.objects.action')}
          </Link>
        ),
      };
    case 'storefront': {
      const title = t('home.setup.storefront.title');
      // The place is not known yet, or its answer failed: say so, and offer nothing that would write over it.
      if (step.status === 'unknown') {
        const failed = queries.placement.error;
        return {
          title,
          detail: failed ? apiMessage(failed) : t('common.loading'),
          action: failed ? (
            <Button variant={variant} size="sm" className={className} onClick={queries.placement.retry}>
              {t('common.retry')}
            </Button>
          ) : null,
        };
      }
      const chosen = chosenPlacement({ placement: step.placement, platform });
      // Named as the merchant picked it: under the price is an "after" placement at the price (VZ-2300).
      const position = chosen
        ? t(`settings.button.modes.${placementPosition({ placement: { mode: chosen.mode, selector: chosen.selector ?? '' }, platform })}.title`)
        : '';
      const change = (
        <PlacementAction
          placement={step.placement}
          look={chosen && step.status !== 'done' ? 'later' : look}
          label={t(`home.setup.storefront.${chosen ? 'change' : 'choose'}`)}
        />
      );
      if (!chosen) return { title, detail: t('home.setup.storefront.todo'), action: change };
      if (step.status === 'done') return { title, detail: t('home.setup.storefront.done', { position }), action: change };
      // The position is chosen and the theme does not show the buttons there yet: the check says what to switch on,
      // and where; a check that failed says why and is asked for again.
      const fix = step.report?.fix;
      const themeFailed = !step.report && !step.checking ? queries.theme.error : undefined;
      const said = step.report ? (fix?.text ?? step.report.finding) : themeFailed ? apiMessage(themeFailed) : undefined;
      return {
        title,
        detail: step.checking ? t('home.setup.storefront.checking') : [t('home.setup.storefront.chosen', { position }), said].filter(Boolean).join(' '),
        action: (
          <span className="flex flex-wrap items-center gap-x-4 gap-y-2">
            {fix?.link ? (
              // The theme editor is a page of the host admin, not of this frame.
              <a href={fix.link} target="_top" className={cn(linkButton({ variant, size: 'sm' }), className)}>
                {t('home.setup.storefront.fix')}
                <ExternalLinkGlyph />
              </a>
            ) : themeFailed ? (
              <Button variant={variant} size="sm" className={className} onClick={queries.theme.retry}>
                {t('common.retry')}
              </Button>
            ) : null}
            {change}
          </span>
        ),
      };
    }
  }
}

/** A step's state as a mark: filled when it is settled either way, an outline while it waits, dashed when nothing checks it. */
const MARK = {
  done: 'bg-success text-background',
  problem: 'bg-destructive text-background',
  todo: 'border-[1.5px] border-muted-foreground',
  unknown: 'border-[1.5px] border-dashed border-muted-foreground',
} satisfies Record<StepStatus, string>;

function StatusMark({ status, current }: { status: StepStatus; current: boolean }) {
  return (
    <span
      aria-hidden="true"
      className={cn('grid size-5 shrink-0 place-items-center rounded-full', MARK[status], current && status === 'todo' && 'border-primary')}
    >
      {status === 'done' ? <CheckIcon {...ICON} size={12} strokeWidth={3} /> : null}
      {status === 'problem' ? <span className="text-xs leading-none font-bold">!</span> : null}
    </span>
  );
}

/**
 * A step in the strip: its mark and its name, nothing that changes its size. Pressing it opens the step
 * in the panel under the strip, or closes it when it is the one open.
 */
function StepTab({
  step,
  queries,
  current,
  open,
  panelId,
  onToggle,
}: {
  step: SetupStep;
  queries: SetupQueries;
  current: boolean;
  open: boolean;
  panelId: string;
  onToggle: () => void;
}) {
  const { t } = useTranslation();
  const { title } = useStepContent({ step, look: 'later', queries });
  return (
    <li aria-current={current ? 'step' : undefined} className="min-w-0">
      <button
        type="button"
        aria-expanded={open}
        aria-controls={panelId}
        onClick={onToggle}
        className={cn(
          'flex max-w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-sm outline-none transition-colors duration-150 hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50',
          open && 'bg-muted font-medium',
        )}
      >
        <StatusMark status={step.status} current={current} />
        <span className="truncate">{title}</span>
        <span className="sr-only">: {t(`home.setup.status.${step.status}`)}</span>
      </button>
    </li>
  );
}

/** The open step: what it means or where it stands, and its action. The one place of the card whose height follows its text. */
function StepPanel({ step, queries }: { step: SetupStep; queries: SetupQueries }) {
  const { detail, action } = useStepContent({ step, look: 'now', queries });
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3 border-t border-border/60 px-5 py-4">
      <p className={cn('max-w-prose min-w-0 flex-1 basis-64 text-sm text-pretty', step.status === 'problem' ? 'text-destructive' : 'text-muted-foreground')}>
        {detail}
      </p>
      {action ? <div className="shrink-0">{action}</div> : null}
    </div>
  );
}

/**
 * Setup as a strip above the assistant, which has the page's width: the steps side by side in one line
 * of a fixed height, and under it one panel for one step. The step to do now is open from the start;
 * with every step done the strip stands alone, so the assistant has the page.
 */
export function SetupCard({ steps, queries, counting = false }: { steps: SetupStep[]; queries: SetupQueries; counting?: boolean }) {
  const { t } = useTranslation();
  const panelId = useId();
  const done = steps.filter((step) => step.status === 'done').length;
  const next = nextStep(steps);
  // The merchant's own choice of a step, or of none, lasts until the step to do now changes.
  const [chosen, setChosen] = useState<{ after: string | undefined; id: string | null }>();
  const openId = chosen && chosen.after === next?.id ? chosen.id : (next?.id ?? null);
  const open = steps.find((step) => step.id === openId);
  return (
    <Card className="gap-0 py-0">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 px-3 py-2.5">
        <h2 className="ps-2 text-sm font-semibold">{t('home.setup.title')}</h2>
        <ol className="flex min-w-0 flex-1 flex-wrap items-center gap-1">
          {steps.map((step) => (
            <StepTab
              key={step.id}
              step={step}
              queries={queries}
              current={step.id === next?.id}
              open={step.id === openId}
              panelId={panelId}
              onToggle={() => setChosen({ after: next?.id, id: step.id === openId ? null : step.id })}
            />
          ))}
        </ol>
        <p className={cn('pe-2 text-sm text-muted-foreground tabular-nums', counting && 'invisible')} aria-hidden={counting || undefined}>
          {t('home.setup.progress', { done, total: steps.length })}
        </p>
      </div>
      <div id={panelId}>{open ? <StepPanel key={open.id} step={open} queries={queries} /> : null}</div>
    </Card>
  );
}
