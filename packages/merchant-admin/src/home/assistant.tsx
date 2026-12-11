import { ApiError } from '@vizbl/admin-api/client';
import { useApplyAssistantProposal } from '@vizbl/admin-api/generated/hooks/Assistant/useApplyAssistantProposal';
import { useDiscardAssistantProposal } from '@vizbl/admin-api/generated/hooks/Assistant/useDiscardAssistantProposal';
import {
  getAssistantConversationQueryKey,
  getAssistantConversationQueryOptions,
  useGetAssistantConversation,
} from '@vizbl/admin-api/generated/hooks/Assistant/useGetAssistantConversation';
import { useGetAssistantFirstRun } from '@vizbl/admin-api/generated/hooks/Assistant/useGetAssistantFirstRun';
import { getAssistantStatusQueryKey, useGetAssistantStatus } from '@vizbl/admin-api/generated/hooks/Assistant/useGetAssistantStatus';
import { useSendAssistantMessage } from '@vizbl/admin-api/generated/hooks/Assistant/useSendAssistantMessage';
import { useUndoAssistantChange } from '@vizbl/admin-api/generated/hooks/Assistant/useUndoAssistantChange';
import type { AssistantProposal } from '@vizbl/admin-api/generated/types/AssistantProposal';
import { STORAGE_PREFIX } from '@vizbl/app-id';
import { useQueryClient } from '@tanstack/react-query';
import {
  ArrowDownIcon,
  ArrowUpIcon,
  CheckIcon,
  LoaderCircleIcon,
  MessageCircleDashedIcon,
  RotateCwIcon,
  Undo2Icon,
  WandSparklesIcon,
  XIcon,
} from 'lucide-react';
import { type ReactNode, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Alert, AlertAction, AlertDescription } from '@/components/ui/alert';
import { Bubble, BubbleContent } from '@/components/ui/bubble';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from '@/components/ui/empty';
import { Field, FieldDescription, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { InputGroup, InputGroupAddon, InputGroupButton, InputGroupTextarea } from '@/components/ui/input-group';
import { Item, ItemActions, ItemContent, ItemDescription, ItemMedia, ItemTitle } from '@/components/ui/item';
import { Message, MessageContent } from '@/components/ui/message';
import {
  MessageScroller,
  MessageScrollerButton,
  MessageScrollerContent,
  MessageScrollerItem,
  MessageScrollerProvider,
  MessageScrollerViewport,
} from '@/components/ui/message-scroller';
import { Skeleton } from '@/components/ui/skeleton';
import { toast } from '@/components/ui/toast';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { Trace, TraceCollapsible, TraceCollapsibleContent, TraceCollapsibleTrigger, TraceIcon, TraceLine, TraceTitle } from '@/components/ui/trace';
import { cn } from '@/lib/utils';
import { ICON } from '../icons';
import { merchantTabStorage } from '../platform';
import { apiMessage } from '../query';
import { MessageLimit } from './message-limit';
import { parseProposalSummary, proposalConditions } from './proposal';
import { RichText } from './rich-text';

/** The conversation of this browser tab, so that a reload continues it. */
const SESSION_KEY = `${STORAGE_PREFIX}assistant.session`;
/** Suggestions the first screen offers, at most (spec v3, 4.1). */
const MAX_SUGGESTIONS = 3;

function useAssistantSession() {
  const [session, setSession] = useState<string | null>(() => merchantTabStorage()?.getItem(SESSION_KEY) ?? null);
  const remember = (id: string | null) => {
    setSession(id);
    const storage = merchantTabStorage();
    try {
      if (id) storage?.setItem(SESSION_KEY, id);
      else storage?.removeItem(SESSION_KEY);
    } catch (error) {
      // A full storage only costs continuing the conversation after a reload.
      if (!(error instanceof DOMException) || error.name !== 'QuotaExceededError') throw error;
    }
  };
  return [session, remember] as const;
}

/** The assistant's turn: its words as plain text, no mark and no bubble (AI Elements' Message). */
function AssistantSays({ children }: { children: ReactNode }) {
  return (
    <Message>
      <MessageContent className="gap-3">{children}</MessageContent>
    </Message>
  );
}

/** The merchant's turn: their words in a bubble of the brand's blue at the end of the line (white on it measures 5.6:1). */
function MerchantSays({ text }: { text: string }) {
  const { t } = useTranslation();
  return (
    <Message align="end">
      <MessageContent>
        <Bubble align="end" variant="default">
          <BubbleContent className="rounded-3xl px-4 py-2.5">
            <span className="sr-only">{t('assistant.you')}: </span>
            <span className="whitespace-pre-wrap">{text}</span>
          </BubbleContent>
        </Bubble>
      </MessageContent>
    </Message>
  );
}

/** While the reply is on its way: a running line, its words shimmering and its loader turning (both still under reduced motion). */
function Thinking() {
  const { t } = useTranslation();
  return (
    <AssistantSays>
      <Trace role="status">
        <TraceLine status="running">
          <TraceIcon>
            <LoaderCircleIcon className="motion-safe:animate-spin" />
          </TraceIcon>
          <TraceTitle>{t('assistant.thinking')}</TraceTitle>
        </TraceLine>
      </Trace>
    </AssistantSays>
  );
}

/** An action on the whole conversation in its header: a round icon button, its tooltip and accessible name saying what it does. */
function ConversationAction({ label, icon: Icon, disabled, onClick }: { label: string; icon: typeof Undo2Icon; disabled: boolean; onClick: () => void }) {
  return (
    <Tooltip>
      <TooltipTrigger render={<Button variant="outline" size="icon" className="rounded-full" aria-label={label} disabled={disabled} onClick={onClick} />}>
        <Icon {...ICON} />
      </TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  );
}

/** What a drafted change would do, in terms and values, from its summary. */
function useProposalFacts(proposal: AssistantProposal) {
  const { t } = useTranslation();
  const summary = parseProposalSummary(proposal.summary);
  const conditions = summary.shows_on ? proposalConditions(summary.shows_on) : [];
  const facts = [
    summary.label ? { term: t('assistant.label'), value: summary.label } : null,
    summary.shows_on
      ? {
          term: t('assistant.showsOn'),
          value: conditions.length ? conditions.map(({ kind, list }) => t(`assistant.${kind}`, { list })).join(' · ') : t('assistant.allProducts'),
        }
      : null,
    // A placement says where the buttons go and that it moves every one of them (VZ-2774).
    proposal.kind === 'placement' && summary.mode ? { term: t('assistant.selector'), value: t(`settings.button.modes.${summary.mode}.title`) } : null,
    summary.selector ? { term: proposal.kind === 'placement' ? t('assistant.customSelector') : t('assistant.selector'), value: summary.selector } : null,
    proposal.kind === 'placement' ? { term: t('assistant.appliesTo'), value: t('assistant.allButtons') } : null,
  ].filter((fact) => fact !== null);
  return { title: summary.title ?? t(`assistant.kind.${proposal.kind}`), facts, needsAddress: summary.needs_address };
}

function Facts({ facts }: { facts: { term: string; value: string }[] }) {
  return (
    <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1 text-sm">
      {facts.map(({ term, value }) => (
        <div key={term} className="contents">
          <dt className="text-muted-foreground">{term}</dt>
          <dd className="break-words text-foreground">{value}</dd>
        </div>
      ))}
    </dl>
  );
}

/**
 * A drafted change waiting for the merchant (AI Elements' Confirmation): an item with what it does, Discard and Apply.
 * A button whose address only the merchant knows asks for it here (VZ-2769), and applies once it is typed.
 */
function ProposalRequest({
  proposal,
  onApply,
  onDiscard,
  busy,
}: {
  proposal: AssistantProposal;
  onApply: (address?: string) => void;
  onDiscard: () => void;
  busy: boolean;
}) {
  const { t } = useTranslation();
  const { title, facts, needsAddress } = useProposalFacts(proposal);
  const [address, setAddress] = useState('');
  const addressId = `proposal-address-${proposal.id}`;
  const typed = address.trim();
  const ask = needsAddress?.kind === 'whatsapp' ? 'whatsapp' : 'address';
  return (
    <Item variant="outline" className="rounded-2xl" render={<li />}>
      <ItemMedia variant="icon" className="text-primary">
        <WandSparklesIcon {...ICON} />
      </ItemMedia>
      <ItemContent className="gap-2">
        <ItemTitle className="break-words">{title}</ItemTitle>
        <ItemDescription>{t(`assistant.kind.${proposal.kind}`)}</ItemDescription>
        {facts.length ? <Facts facts={facts} /> : null}
        {needsAddress ? (
          <Field className="pt-1">
            <FieldLabel htmlFor={addressId}>{t(`assistant.${ask}`)}</FieldLabel>
            <Input
              id={addressId}
              inputMode={ask === 'whatsapp' ? 'tel' : 'url'}
              autoComplete="off"
              spellCheck={false}
              placeholder={t(`assistant.${ask}Placeholder`)}
              value={address}
              onChange={(event) => setAddress(event.target.value)}
              aria-describedby={`${addressId}-hint`}
            />
            <FieldDescription id={`${addressId}-hint`}>{needsAddress.hint || t(`assistant.${ask}Hint`)}</FieldDescription>
          </Field>
        ) : null}
      </ItemContent>
      <ItemActions className="basis-full justify-end">
        <Button size="sm" variant="outline" className="rounded-full" disabled={busy} onClick={onDiscard}>
          {t('common.discard')}
        </Button>
        <Button
          size="sm"
          className="rounded-full"
          disabled={busy || (needsAddress !== undefined && !typed)}
          onClick={() => onApply(needsAddress ? typed : undefined)}
        >
          {t('assistant.apply')}
        </Button>
      </ItemActions>
    </Item>
  );
}

/** A settled change's mark; its words say the outcome, as AI Elements' lines do ("Ran …", "Failed to run …"). */
const SETTLED_ICON = { applied: CheckIcon, discarded: XIcon, reverted: Undo2Icon } as const satisfies Record<
  Exclude<AssistantProposal['status'], 'pending'>,
  typeof CheckIcon
>;

/** A settled change (AI Elements' Tool line): one quiet line that opens to what it did. */
function ProposalOutcome({ proposal, outcome }: { proposal: AssistantProposal; outcome: keyof typeof SETTLED_ICON }) {
  const { t } = useTranslation();
  const { title, facts } = useProposalFacts(proposal);
  const Icon = SETTLED_ICON[outcome];
  const line = (
    <TraceLine>
      <TraceIcon>
        <Icon />
      </TraceIcon>
      {/* The line's title wraps instead of truncating: the change's full name is nowhere else once it is settled. */}
      <TraceTitle className="whitespace-normal">{t(`assistant.outcome.${outcome}`, { title })}</TraceTitle>
    </TraceLine>
  );
  return (
    <li>
      <Trace>
        {facts.length ? (
          <TraceCollapsible>
            <TraceCollapsibleTrigger>{line}</TraceCollapsibleTrigger>
            <TraceCollapsibleContent>
              <Facts facts={facts} />
            </TraceCollapsibleContent>
          </TraceCollapsible>
        ) : (
          line
        )}
      </Trace>
    </li>
  );
}

/**
 * The assistant, as Home's main area (spec v3, 4.1), on shadcn's AI Elements: the conversation in a
 * message scroller that keeps the merchant's place, turns as messages, drafted changes as
 * confirmations and settled ones as tool lines, and the field as a prompt input. It reads and drafts;
 * nothing changes until the merchant applies a proposal, and the latest applied change can be undone.
 */
export function Assistant({ greeting }: { greeting: string | undefined }) {
  const { t } = useTranslation();
  const client = useQueryClient();
  const [stored, remember] = useAssistantSession();
  const [text, setText] = useState('');
  // Where the message being sent lands in the conversation: the length it had when it was sent.
  const [draftAt, setDraftAt] = useState(0);
  const inline = { meta: { inlineError: true } };
  const status = useGetAssistantStatus({ query: inline });
  const available = status.data?.available === true;
  const conversation = useGetAssistantConversation({ id: stored ?? undefined }, { query: { ...inline, enabled: stored !== null } });
  // A conversation the server no longer has (expired) is over: the next message starts a new one.
  const session = conversation.error instanceof ApiError && conversation.error.status === 404 ? null : stored;
  // Suggestions are extras: when they fail, the shared notice says so and the chat still works.
  const firstRun = useGetAssistantFirstRun({ query: { enabled: available && session === null } });

  const send = useSendAssistantMessage({
    mutation: {
      ...inline,
      // Settles once the reply is on screen, so the merchant's message never blinks out in between.
      onSuccess: async (turn) => {
        await client.fetchQuery({ ...getAssistantConversationQueryOptions({ id: turn.session_id }), staleTime: 0 });
        remember(turn.session_id);
        await client.invalidateQueries({ queryKey: getAssistantStatusQueryKey() });
      },
    },
  });
  const refreshConversation = () => client.invalidateQueries({ queryKey: getAssistantConversationQueryKey({ id: session ?? undefined }) });
  const undo = useUndoAssistantChange({
    mutation: {
      onSuccess: async ({ undone }) => {
        toast.add({ title: t('assistant.undone', { title: undone }) });
        await client.invalidateQueries();
      },
    },
  });
  const apply = useApplyAssistantProposal({
    mutation: {
      onSuccess: async () => {
        // The change is live; its notice offers to take it back in place.
        toast.add({ title: t('assistant.applied'), actionProps: { children: t('assistant.undoAction'), onClick: () => undo.mutate() } });
        // An applied proposal can change buttons, placement and readiness anywhere in the app.
        await client.invalidateQueries();
      },
    },
  });
  const discard = useDiscardAssistantProposal({ mutation: { onSuccess: refreshConversation } });

  // Messages have no ids; a conversation only grows, so a message's position is its identity.
  const items = session === null ? [] : (conversation.data?.items ?? []).map((item, position) => ({ ...item, id: `${position}:${item.role}` }));
  const proposals = session === null ? [] : (conversation.data?.proposals ?? []);
  const draft = send.isPending || send.isError ? send.variables?.data.text : undefined;
  const failed = send.isError ? send.variables : undefined;
  // The message being sent is the turn it becomes once stored: same place, same key, so it stays one
  // element and keeps anchoring the view while its reply arrives under it.
  const turns = draft !== undefined && items.length <= draftAt ? [...items, { role: 'merchant' as const, text: draft, id: `${draftAt}:merchant` }] : items;

  const submit = (message: string) => {
    const value = message.trim();
    if (!value || !available || send.isPending) return;
    setText('');
    setDraftAt(items.length);
    send.mutate({ data: { session_id: session, text: value } });
  };
  const suggestions = session === null ? (firstRun.data?.suggestions.slice(0, MAX_SUGGESTIONS) ?? []) : [];
  const usage = status.data && available ? status.data : undefined;

  const empty = turns.length === 0 && proposals.length === 0 && !send.isPending;

  return (
    // AI Elements' Chat: a header, the thread (or what it is for, while empty), then suggestions and the prompt.
    <Card className="h-[34rem] min-w-0 gap-0 py-0">
      <div className="flex items-start justify-between gap-4 px-5 pt-5 pb-3 sm:px-6">
        <div className="grid gap-1">
          <h2 className="font-medium">{t('assistant.title')}</h2>
          <p className="text-sm text-muted-foreground text-pretty">{t('assistant.hint')}</p>
        </div>
        <div className="flex shrink-0 gap-2">
          <ConversationAction label={t('assistant.undo')} icon={Undo2Icon} disabled={undo.isPending} onClick={() => undo.mutate()} />
          {/* Only a conversation can be left for a new one; a disabled icon would never show its tooltip. */}
          {session === null ? null : (
            <ConversationAction
              label={t('assistant.newChat')}
              icon={RotateCwIcon}
              disabled={send.isPending}
              onClick={() => {
                remember(null);
                send.reset();
              }}
            />
          )}
        </div>
      </div>
      <div className="min-h-0 flex-1">
        {empty ? (
          <Empty className="h-full p-6">
            <EmptyHeader>
              <EmptyMedia variant="icon" className="rounded-xl">
                <MessageCircleDashedIcon />
              </EmptyMedia>
              <EmptyTitle>{t('assistant.emptyTitle')}</EmptyTitle>
              {/* The first message, written from the setup state without the model. */}
              <EmptyDescription>{greeting ?? <Skeleton className="mx-auto h-4 w-64 max-w-full" />}</EmptyDescription>
            </EmptyHeader>
          </Empty>
        ) : (
          // Follows the conversation while the merchant is at its latest message; a sent message anchors its reply.
          <MessageScrollerProvider autoScroll>
            <MessageScroller>
              <MessageScrollerViewport aria-label={t('assistant.log')}>
                <MessageScrollerContent className="gap-6 px-5 py-2 sm:px-6">
                  {turns.map((item) => (
                    <MessageScrollerItem key={item.id} scrollAnchor={item.role === 'merchant'}>
                      {item.role === 'merchant' ? (
                        <MerchantSays text={item.text} />
                      ) : (
                        <AssistantSays>
                          <RichText text={item.text} />
                        </AssistantSays>
                      )}
                    </MessageScrollerItem>
                  ))}
                  {proposals.length ? (
                    // Drafted changes wait as items; settled ones read as lines.
                    <MessageScrollerItem>
                      <ul aria-label={t('assistant.changes')} className="grid grid-cols-[minmax(0,1fr)] gap-3">
                        {proposals.map((proposal) =>
                          proposal.status === 'pending' ? (
                            <ProposalRequest
                              key={proposal.id}
                              proposal={proposal}
                              busy={apply.isPending || discard.isPending}
                              onApply={(address) => apply.mutate({ id: proposal.id, data: address ? { address } : {} })}
                              onDiscard={() => discard.mutate({ id: proposal.id })}
                            />
                          ) : (
                            <ProposalOutcome key={proposal.id} proposal={proposal} outcome={proposal.status} />
                          ),
                        )}
                      </ul>
                    </MessageScrollerItem>
                  ) : null}
                  {send.isPending ? (
                    <MessageScrollerItem>
                      <Thinking />
                    </MessageScrollerItem>
                  ) : null}
                  {failed ? (
                    <MessageScrollerItem>
                      {/* The message stays on screen above; trying again sends it as it was. */}
                      <Alert variant="destructive">
                        <AlertDescription>{t('assistant.failed', { reason: apiMessage(send.error) })}</AlertDescription>
                        <AlertAction>
                          <Button variant="secondary" size="sm" onClick={() => send.mutate(failed)}>
                            {t('common.retry')}
                          </Button>
                        </AlertAction>
                      </Alert>
                    </MessageScrollerItem>
                  ) : null}
                  {session !== null && conversation.error ? (
                    <MessageScrollerItem>
                      <Alert variant="destructive">
                        <AlertDescription>{apiMessage(conversation.error)}</AlertDescription>
                        <AlertAction>
                          <Button variant="secondary" size="sm" onClick={() => void conversation.refetch()}>
                            {t('common.retry')}
                          </Button>
                        </AlertAction>
                      </Alert>
                    </MessageScrollerItem>
                  ) : null}
                </MessageScrollerContent>
              </MessageScrollerViewport>
              {/* Shows once the latest message is out of view; the label is the kit's, translated. */}
              <MessageScrollerButton className="rounded-full">
                <ArrowDownIcon {...ICON} />
                <span className="sr-only">{t('assistant.toLatest')}</span>
              </MessageScrollerButton>
            </MessageScroller>
          </MessageScrollerProvider>
        )}
      </div>
      <div className="grid gap-2 px-5 pt-3 pb-5 sm:px-6">
        {status.error ? (
          <Alert variant="destructive">
            <AlertDescription>{apiMessage(status.error)}</AlertDescription>
            <AlertAction>
              <Button variant="secondary" size="sm" onClick={() => void status.refetch()}>
                {t('common.retry')}
              </Button>
            </AlertAction>
          </Alert>
        ) : status.data && !available ? (
          <p className="text-sm text-muted-foreground text-pretty">{t('assistant.unavailable')}</p>
        ) : null}
        {suggestions.length ? (
          // AI Elements' Suggestion: one row of pills that scrolls sideways, its edge faded so the rest reads as there.
          <ul aria-label={t('assistant.suggestions')} className="no-scrollbar flex scroll-fade-x gap-2 overflow-x-auto overscroll-x-contain">
            {suggestions.map((suggestion) => (
              <li key={suggestion.title} className="shrink-0">
                <Button variant="outline" size="sm" className="rounded-full" disabled={send.isPending} onClick={() => submit(suggestion.prompt)}>
                  {suggestion.title}
                </Button>
              </li>
            ))}
          </ul>
        ) : null}
        {/* AI Elements' Prompt Input: a soft field, then a bar with the day's limit and Send. */}
        <form
          onSubmit={(event) => {
            event.preventDefault();
            submit(text);
          }}
        >
          <InputGroup className={cn('rounded-2xl border-transparent bg-muted shadow-none', !available && 'opacity-60')}>
            <InputGroupTextarea
              aria-label={t('assistant.message')}
              placeholder={t('assistant.placeholder')}
              rows={1}
              value={text}
              disabled={!available}
              onChange={(event) => setText(event.currentTarget.value)}
              onKeyDown={(event) => {
                // Enter sends, Shift+Enter starts a new line; Enter while composing (IME) picks a candidate.
                if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
                  event.preventDefault();
                  submit(text);
                }
              }}
              // Grows with its text up to ten lines, never wider than the bar: a word with no break opportunity
              // (a pasted link, a key mashed down) breaks anywhere instead of widening the field, the card and
              // the page. 16px on a phone, where iOS zooms into smaller fields.
              className="max-h-60 min-h-14 w-full min-w-0 px-3.5 pt-3 text-base wrap-anywhere sm:text-sm"
            />
            <InputGroupAddon align="block-end" className="pt-1">
              {usage ? <MessageLimit used={usage.used_today} limit={usage.daily_limit} /> : null}
              <InputGroupButton
                type="submit"
                size="icon-sm"
                variant="default"
                className="ms-auto rounded-full"
                aria-label={t('assistant.send')}
                disabled={!available || !text.trim() || send.isPending}
              >
                <ArrowUpIcon {...ICON} />
              </InputGroupButton>
            </InputGroupAddon>
          </InputGroup>
        </form>
      </div>
    </Card>
  );
}
