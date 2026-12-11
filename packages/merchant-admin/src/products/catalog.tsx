import { setStoreProductLinkActive } from '@vizbl/admin-api/generated/clients/Vizbl/setStoreProductLinkActive';
import { getStoreProductsSummaryQueryKey, useGetStoreProductsSummary } from '@vizbl/admin-api/generated/hooks/Vizbl/useGetStoreProductsSummary';
import { useGetVizbl } from '@vizbl/admin-api/generated/hooks/Vizbl/useGetVizbl';
import { useLinkStoreProduct } from '@vizbl/admin-api/generated/hooks/Vizbl/useLinkStoreProduct';
import { listStoreProductsQueryKey, useListStoreProducts } from '@vizbl/admin-api/generated/hooks/Vizbl/useListStoreProducts';
import { useListVizblObjects } from '@vizbl/admin-api/generated/hooks/Vizbl/useListVizblObjects';
import type { StoreProduct } from '@vizbl/admin-api/generated/types/StoreProduct';
import type { StoreProductLink } from '@vizbl/admin-api/generated/types/StoreProductLink';
import { useDebouncedValue } from '@tanstack/react-pacer/debouncer';
import { keepPreviousData, useMutation, useQueryClient } from '@tanstack/react-query';
import { ChevronDownIcon, ChevronLeftIcon, ChevronRightIcon, CircleAlertIcon, EllipsisIcon, PackageIcon, SearchIcon } from 'lucide-react';
import { useMemo, useState } from 'react';
import { Trans, useTranslation } from 'react-i18next';
import { Alert, AlertAction, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from '@/components/ui/empty';
import { InputGroup, InputGroupAddon, InputGroupInput } from '@/components/ui/input-group';
import { Skeleton } from '@/components/ui/skeleton';
import { Switch } from '@/components/ui/switch';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { toast } from '@/components/ui/toast';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { cn } from '@/lib/utils';
import { ConnectButton } from '../connect';
import { ICON } from '../icons';
import { PageHeader } from '../page';
import { apiMessage } from '../query';
import { useBrand } from '../shop';
import { Coverage, STRONG } from './coverage';
import { ProductImage } from './image';
import {
  buttonOn,
  groupByProduct,
  type LinkFilter,
  type LinkOffer,
  linkFilters,
  type ObjectLinkKind,
  type ProductGroup,
  type ProductState,
  rowOffer,
  WIDGET_OF_KIND,
  wholeProductOffer,
} from './links';
import { type ObjectChoice, ObjectPicker } from './object-picker';
import { ProductStateBadge } from './status';

const FIRST_PAGE = 1;
const SEARCH_WAIT_MS = 250;
/** Placeholder rows while the first page loads; named so each keeps its identity across renders. */
const SKELETON_ROWS = ['first', 'second', 'third', 'fourth', 'fifth'];
const EMPTY_PRODUCTS: StoreProduct[] = [];
/** Column headings as the v3 mockup sets them: small capitals over the rows. */
const HEADING = 'text-xs font-medium tracking-wide text-muted-foreground uppercase';

/** A notice is read at a glance: a product's name in it stops at this many characters. */
const NOTICE_NAME_MAX = 48;
const noticeName = (name: string) => (name.length > NOTICE_NAME_MAX ? `${name.slice(0, NOTICE_NAME_MAX).trimEnd()}…` : name);

/** After a change of a link, the list and the counts above it are read again. */
function useRefreshProducts() {
  const client = useQueryClient();
  return () =>
    Promise.all([
      client.invalidateQueries({ queryKey: listStoreProductsQueryKey() }),
      client.invalidateQueries({ queryKey: getStoreProductsSummaryQueryKey() }),
    ]);
}

/**
 * The account's models by id, to name the model a link holds: the list of products carries only the
 * id. One page of the account's own list, until the products' answer names the model itself (VZ-2551);
 * a linked model past that page is said to be linked, without its name. Its loading and its failure
 * show as such, never as a row without a model.
 */
function useModels() {
  const models = useListVizblObjects({ params: {} }, { query: { meta: { inlineError: true } } });
  const byId = useMemo(() => new Map((models.data?.items ?? []).map((model) => [model.tinuuid, model])), [models.data]);
  return { byId, pending: models.isPending, error: models.error, retry: () => void models.refetch() };
}

/**
 * The dialog that links a product, or one variant of it, to a model of the account: first which Vizbl
 * product opens, then the model. A link of the product itself shows for every variant without its own.
 * Changing the model of a link goes straight to the models: the Vizbl product stays what it was.
 * Every way into it on a row (the model, the row's one button, the menu) opens this one dialog.
 */
function useLinkDialog({ offer, name, variants }: { offer: LinkOffer | null; name: string; variants: number }) {
  const { t } = useTranslation();
  const refresh = useRefreshProducts();
  // Changing a model keeps the Vizbl product its link has; anything else asks which one first.
  const knownKind = offer?.change ? offer.kind : null;
  const [open, setOpen] = useState(false);
  const [kind, setKind] = useState<ObjectLinkKind | null>(knownKind);
  const link = useLinkStoreProduct({
    mutation: {
      onSuccess: async () => {
        setOpen(false);
        await refresh();
        toast.add({ title: t(offer?.change ? 'products.changed' : 'products.linked', { name: noticeName(name) }), type: 'success' });
      },
    },
  });
  if (!offer) return { start: undefined, dialog: null };
  const pick = ({ tinuuid, hid }: ObjectChoice) => {
    if (!kind) return;
    const target = {
      product_id: offer.productId,
      ...(offer.variantId ? { variant_id: offer.variantId } : {}),
      // VZ-2649: a link of the whole product makes its own row in Vizbl: named, it lists beside its variants.
      ...(offer.scope === 'product' && name ? { title: name } : {}),
    };
    link.mutate({ data: { ...target, kind, tinuuid, ...(hid ? { variant_hid: hid } : {}) } });
  };
  const title = t(offer.change ? 'products.changeFor' : 'products.linkFor', { name });
  return {
    title,
    start: () => {
      setKind(knownKind);
      setOpen(true);
    },
    dialog: (
      <ObjectPicker
        open={open}
        onOpenChange={setOpen}
        title={title}
        // A product's own link reaches its variants: the dialog says so before the merchant chooses.
        note={offer.scope === 'product' && variants > 0 ? t('products.linkAllNote', { count: variants }) : undefined}
        confirm={t(offer.change ? 'picker.change' : 'picker.link')}
        busy={link.isPending}
        kind={kind}
        onKindChange={knownKind ? undefined : setKind}
        onPick={pick}
      />
    ),
  };
}

/** The Vizbl products the links open, once each. */
function LinkKinds({ links }: { links: StoreProductLink[] }) {
  const { t } = useTranslation();
  if (!links.length) return <span className="text-muted-foreground">—</span>;
  return <>{[...new Set(links.map((link) => t(`widget.${WIDGET_OF_KIND[link.kind]}`)))].join(', ')}</>;
}

/**
 * What the row is linked to, which is the row's own answer: the model by its picture and name, with
 * its material under it. Where there is no model yet the cell holds the one thing to do: link one.
 */
/** The rows whose one action is "Link model": the others change their model from the menu. */
const waitsForModel = (state: ProductState) => state === 'needs_review' || state === 'unlinked';

function ModelCell({
  links,
  state,
  summary,
  start,
  title,
}: {
  links: StoreProductLink[];
  state: ProductState;
  /** A product shown with its variants says how many of them are linked instead of naming one model. */
  summary?: string;
  /** Opens the link dialog; absent where the row has no link of its own to make or change. */
  start: (() => void) | undefined;
  title: string | undefined;
}) {
  const { t } = useTranslation();
  const models = useModels();
  // One action, one name, one look: the state beside it says which rows wait for the merchant.
  if (waitsForModel(state) && start)
    return (
      <Button variant="outline" size="sm" aria-label={title} onClick={start}>
        {t('products.linkModel')}
      </Button>
    );
  if (summary) return <span className="text-muted-foreground">{summary}</span>;
  const held = links.find((link) => link.tinuuid);
  if (!held?.tinuuid) return <span className="text-muted-foreground">—</span>;
  const model = models.byId.get(held.tinuuid);
  if (!model) {
    // Linked all the same: while the names load the cell waits, and a name it cannot have says the model is there.
    if (models.pending) return <Skeleton className="h-4 w-28" />;
    return <span className={cn('text-muted-foreground', state === 'disabled' && 'opacity-60')}>{t('products.modelLinked')}</span>;
  }
  const material = model.variants.find((variant) => variant.hid === held.variant_hid);
  const modelName = model.name ?? t('picker.untitled');
  return (
    <span className={cn('flex min-w-0 items-center gap-2.5', state === 'disabled' && 'opacity-60')}>
      <ProductImage key={material?.preview_url ?? model.preview_url ?? ''} src={material?.preview_url ?? model.preview_url} size="sm" />
      {/* A merchant names models and materials freely: a long name ends with an ellipsis here and is whole on hover. */}
      <span className="grid max-w-56 min-w-0 sm:min-w-28">
        <span className="truncate" title={modelName}>
          {modelName}
        </span>
        {material?.name ? (
          <span className="truncate text-caption text-muted-foreground" title={material.name}>
            {material.name}
          </span>
        ) : null}
      </span>
    </span>
  );
}

/**
 * The button on this product, on or off: Vizbl keeps a switch per link, so a product linked to several
 * Vizbl products, or a product with several variants, switches them together. Without a link there is
 * nothing to switch.
 */
function ButtonSwitch({ links, name, none }: { links: StoreProductLink[]; name: string; none: string }) {
  const { t } = useTranslation();
  const refresh = useRefreshProducts();
  const on = buttonOn({ links });
  // The generated hook switches one link per call; these are switched together and settle as one action.
  const switching = useMutation({
    mutationFn: (active: boolean) => Promise.all(links.map((link) => setStoreProductLinkActive({ linkId: link.id, data: { active } }))),
    onSettled: refresh,
  });
  if (on === null)
    return (
      <span className="text-muted-foreground">
        <span aria-hidden="true">—</span>
        <span className="sr-only">{none}</span>
      </span>
    );
  return (
    <Switch
      checked={switching.isPending ? switching.variables : on}
      disabled={switching.isPending}
      aria-label={t('products.buttonFor', { name })}
      onCheckedChange={(next) => switching.mutate(next)}
    />
  );
}

/** What is rarely done to a row, behind one menu: another model for it. */
function RowMenu({ name, change, label }: { name: string; change: (() => void) | undefined; label: string }) {
  const { t } = useTranslation();
  if (!change) return null;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger render={<Button variant="ghost" size="icon-sm" aria-label={t('products.more', { name })} />}>
        <EllipsisIcon {...ICON} />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-auto min-w-40">
        <DropdownMenuItem onClick={change}>{label}</DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

const CELL = 'px-3 py-3';

/** The model, what its button opens, the state, the switch and the menu: the same cells for a product and for one variant of it. */
function LinkCells({
  links,
  state,
  note,
  summary,
  name,
  link,
  switched = links,
  opens = links,
  noSwitch,
  variants = 0,
}: {
  /** The links the row shows its model of: a variant without one of its own shows the product's. */
  links: StoreProductLink[];
  /**
   * The links the row's switch turns off and on: for a product shown with its variants, those of every variant
   * too; for a variant, its own only, so switching one size leaves the product and the other sizes as they are.
   */
  switched?: StoreProductLink[];
  /** The links whose Vizbl products the row says its button opens. */
  opens?: StoreProductLink[];
  /** What the switch's column says where the row has nothing of its own to switch. */
  noSwitch?: string;
  state: ProductState;
  /** What the state alone does not say, under it. */
  note?: string;
  summary?: string;
  name: string;
  /** What the row's link does, or null where the row has none of its own to make or change. */
  link: LinkOffer | null;
  /** How many variants the row's product has; none for a product without them and for a variant's own row. */
  variants?: number;
}) {
  const { t } = useTranslation();
  const { start, title, dialog } = useLinkDialog({ offer: link, name, variants });
  return (
    <>
      <TableCell className={cn(CELL, 'whitespace-normal max-sm:min-w-0 max-sm:pt-1')}>
        <ModelCell links={links} state={state} summary={summary} start={start} title={title} />
      </TableCell>
      <TableCell className={cn(CELL, 'hidden lg:table-cell')}>
        <LinkKinds links={opens} />
      </TableCell>
      <TableCell className={cn(CELL, 'hidden whitespace-normal sm:table-cell')}>
        {/* As wide as its state: a narrow table scrolls sideways instead of laying the state under the switch. */}
        <div className="grid min-w-max justify-items-start gap-1">
          <ProductStateBadge state={state} />
          {note ? <span className="text-caption text-muted-foreground">{note}</span> : null}
        </div>
      </TableCell>
      <TableCell className={cn(CELL, 'max-sm:pt-1')}>
        <ButtonSwitch links={switched} name={name} none={noSwitch ?? t('products.noButton')} />
      </TableCell>
      <TableCell className={cn(CELL, 'w-px text-end max-sm:w-auto max-sm:pt-1')}>
        <RowMenu
          name={name}
          change={start && !waitsForModel(state) ? start : undefined}
          // A row with a link changes its model; a variant that uses the product's gets one of its own.
          label={t(link?.change ? 'products.changeLink' : 'products.linkOwn')}
        />
        {dialog}
      </TableCell>
    </>
  );
}

/**
 * A product of the list. One with several variants is a summary of them: how many are linked and the
 * state that most needs the merchant, with the variants under it, each with its own model. It opens
 * by itself while a variant waits for a choice. The product is linked as a whole only while none of
 * its variants is linked; after that each variant is its own.
 */
function ProductRows({ group }: { group: ProductGroup }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(group.state === 'needs_review');
  const name = group.title ?? t('products.untitled');
  const count = group.variants.length;
  const whole = group.only ? null : wholeProductOffer(group);
  const untouched = group.variants.every((variant) => variant.state === 'unlinked');
  // The product's own model, once it has one, is changed from its row; otherwise the row links only a product nothing is linked in.
  const productLink = group.only ? rowOffer({ row: group.only }) : whole?.change || untouched ? whole : null;
  const linked = group.variants.filter((variant) => variant.state === 'linked').length;
  return (
    <>
      <TableRow className="max-sm:grid max-sm:grid-cols-[minmax(0,1fr)_auto_auto] max-sm:items-center max-sm:gap-x-2">
        <TableCell className={cn(CELL, 'whitespace-normal max-sm:col-span-3 max-sm:pb-1')}>
          <div className="flex min-w-0 items-center gap-3">
            <ProductImage key={group.image ?? ''} src={group.image} size="md" />
            <div className="grid min-w-0 justify-items-start gap-1">
              {/* Two lines at most, whole on hover: a long title must not push the model off a phone's screen. */}
              <span className="line-clamp-2 font-medium break-words" title={name}>
                {name}
              </span>
              {count ? (
                <Button
                  variant="link"
                  size="sm"
                  className="h-auto px-0 py-0 text-caption text-muted-foreground has-data-[icon=inline-end]:pr-0"
                  aria-expanded={open}
                  aria-label={t(open ? 'products.hideVariants' : 'products.showVariants', { count, name })}
                  onClick={() => setOpen((shown) => !shown)}
                >
                  {t('products.variantCount', { count })}
                  <ChevronDownIcon {...ICON} data-icon="inline-end" className={cn('transition-transform duration-200', open && 'rotate-180')} />
                </Button>
              ) : group.only?.sku ? (
                <span className="max-w-full truncate text-caption text-muted-foreground" title={group.only.sku}>
                  {t('products.sku', { sku: group.only.sku })}
                </span>
              ) : null}
              {/* Where its column does not fit, the state moves under the title. */}
              <span className="sm:hidden">
                <ProductStateBadge state={group.state} />
              </span>
            </div>
          </div>
        </TableCell>
        <LinkCells
          links={group.only ? group.links : group.ownLinks}
          switched={group.links}
          opens={group.links}
          state={group.state}
          summary={count && !group.ownLinks.length && !untouched ? t('products.variantsLinked', { done: linked, count }) : undefined}
          name={name}
          link={productLink}
          variants={count}
        />
      </TableRow>
      {open
        ? group.variants.map(({ row, name: variant, inherits, state }) => {
            const variantName = variant ?? t('products.untitled');
            return (
              <TableRow key={row.id} className="bg-muted/30 max-sm:grid max-sm:grid-cols-[minmax(0,1fr)_auto_auto] max-sm:items-center max-sm:gap-x-2">
                {/* Under the product's name, past its picture. */}
                <TableCell className={cn(CELL, 'ps-16 whitespace-normal max-sm:col-span-3 max-sm:pb-1 max-sm:ps-6')}>
                  <div className="grid min-w-0 justify-items-start gap-1">
                    <span className="line-clamp-2 break-words" title={variantName}>
                      {variantName}
                    </span>
                    {row.sku ? (
                      <span className="max-w-full truncate text-caption text-muted-foreground" title={row.sku}>
                        {t('products.sku', { sku: row.sku })}
                      </span>
                    ) : null}
                    <span className="sm:hidden">
                      <ProductStateBadge state={state} />
                    </span>
                  </div>
                </TableCell>
                <LinkCells
                  links={inherits ? group.ownLinks : row.links}
                  switched={row.links}
                  noSwitch={inherits ? t('products.inheritsSwitch') : undefined}
                  state={state}
                  note={inherits ? t('products.inherits') : undefined}
                  name={t('products.variantOf', { variant: variantName, name })}
                  link={rowOffer({ row, inherits })}
                />
              </TableRow>
            );
          })
        : null}
    </>
  );
}

function ProductTable({ products }: { products: StoreProduct[] }) {
  const { t } = useTranslation();
  const groups = useMemo(() => groupByProduct(products), [products]);
  // Inside the card's inset, as in the v3 mockup: row lines stop short of the card's edges. With the
  // cells' own padding the first column lines up with the search above.
  return (
    <div className="px-1 sm:px-3">
      <Table aria-label={t('products.table')}>
        {/* VZ-2622: a frame narrower than the columns gets each product as a block (its title, then the model, the
            switch and the menu) and no header: nothing is pushed out to be scrolled to sideways. */}
        <TableHeader className="max-sm:hidden">
          <TableRow className="hover:bg-transparent">
            <TableHead scope="col" className={cn(HEADING, 'px-3 sm:w-1/3')}>
              {t('products.product')}
            </TableHead>
            <TableHead scope="col" className={cn(HEADING, 'px-3')}>
              {t('products.model')}
            </TableHead>
            <TableHead scope="col" className={cn(HEADING, 'hidden px-3 lg:table-cell')}>
              {t('products.widget')}
            </TableHead>
            <TableHead scope="col" className={cn(HEADING, 'hidden px-3 sm:table-cell')}>
              {t('products.status')}
            </TableHead>
            <TableHead scope="col" className={cn(HEADING, 'px-3')}>
              {t('products.button')}
            </TableHead>
            <TableHead scope="col" className={cn(HEADING, 'px-3')}>
              <span className="sr-only">{t('products.actions')}</span>
            </TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {groups.map((group) => (
            <ProductRows key={group.key} group={group} />
          ))}
        </TableBody>
      </Table>
    </div>
  );
}

function LoadingRows() {
  const { t } = useTranslation();
  return (
    <div className="grid gap-3 px-4 pb-4 sm:px-6">
      <span role="status" className="sr-only">
        {t('common.loading')}
      </span>
      {SKELETON_ROWS.map((row) => (
        <div key={row} className="flex items-center gap-3" aria-hidden="true">
          <Skeleton className="size-10 rounded-lg" />
          <Skeleton className="h-4 w-48 max-w-[50%]" />
          <Skeleton className="ms-auto h-5 w-24 rounded-full" />
        </div>
      ))}
    </div>
  );
}

/** The link filters as one row of toggles; the pressed one is filled, as in the v3 mockup. */
function LinkFilters({ value, onChange }: { value: LinkFilter; onChange: (filter: LinkFilter) => void }) {
  const { t } = useTranslation();
  return (
    <ToggleGroup
      aria-label={t('products.filter')}
      variant="outline"
      spacing={1.5}
      value={[value]}
      // A filter is always on: pressing the current one again keeps it.
      onValueChange={(next) => {
        const filter = linkFilters.find((entry) => entry === next[0]);
        if (filter) onChange(filter);
      }}
      className="flex-wrap"
    >
      {linkFilters.map((filter) => (
        <ToggleGroupItem key={filter} value={filter} className="aria-pressed:border-foreground aria-pressed:bg-foreground aria-pressed:text-background">
          {t(`products.filters.${filter}`)}
        </ToggleGroupItem>
      ))}
    </ToggleGroup>
  );
}

/** The store's products as Vizbl knows them; the list, the filter and the search are Vizbl's own. */
function ConnectedCatalog() {
  const { t } = useTranslation();
  const brand = useBrand();
  const [input, setInput] = useState('');
  const [search] = useDebouncedValue(input.trim(), { wait: SEARCH_WAIT_MS });
  const [filter, setFilter] = useState<LinkFilter>('all');
  // A page belongs to one search and one filter: a change of either starts from the first page.
  const [pagination, setPagination] = useState({ search: '', filter, page: FIRST_PAGE });
  const page = pagination.search === search && pagination.filter === filter ? pagination.page : FIRST_PAGE;
  const query = useListStoreProducts(
    { params: { q: search || undefined, page, state: filter === 'all' ? undefined : filter } },
    { query: { placeholderData: keepPreviousData, meta: { inlineError: true } } },
  );
  const summary = useGetStoreProductsSummary({ query: { meta: { inlineError: true } } }).data;
  const models = useModels();
  const products = query.data?.items ?? EMPTY_PRODUCTS;
  const pages = Math.max(FIRST_PAGE, query.data?.pages ?? FIRST_PAGE);
  const narrowed = search !== '' || filter !== 'all';

  return (
    <Card className="gap-0 overflow-hidden py-0">
      {/* How far the whole store is, above the search and the table it sums up. */}
      {summary?.products ? (
        <div className="px-4 pt-4 sm:px-6 sm:pt-5">
          <Coverage done={summary.linked} total={summary.products} hint={t('products.coverageHint', { brand })}>
            <Trans i18nKey="products.coverage" count={summary.products} values={{ done: summary.linked }} components={STRONG} />
          </Coverage>
        </div>
      ) : null}
      {summary?.needs_review && filter !== 'needs_review' ? (
        <div className="px-4 pt-4 sm:px-6">
          <Alert>
            <CircleAlertIcon {...ICON} className="text-warning" />
            <AlertDescription>{t('products.attention', { count: summary.needs_review })}</AlertDescription>
            <AlertAction>
              <Button variant="secondary" size="sm" onClick={() => setFilter('needs_review')}>
                {t('products.attentionShow')}
              </Button>
            </AlertAction>
          </Alert>
        </div>
      ) : null}
      {models.error ? (
        // The names are extras: the links stand, and the rows say a model is linked without its name.
        <div className="px-4 pt-4 sm:px-6">
          <Alert variant="destructive">
            <AlertDescription>{t('products.modelsFailed')}</AlertDescription>
            <AlertAction>
              <Button variant="secondary" size="sm" onClick={models.retry}>
                {t('common.retry')}
              </Button>
            </AlertAction>
          </Alert>
        </div>
      ) : null}
      <div className="flex flex-wrap items-center gap-3 p-4 sm:px-6">
        <InputGroup className="min-w-48 flex-1">
          <InputGroupAddon>
            <SearchIcon {...ICON} />
          </InputGroupAddon>
          <InputGroupInput
            type="search"
            aria-label={t('products.search')}
            placeholder={t('products.searchHint')}
            value={input}
            onChange={(event) => setInput(event.currentTarget.value)}
          />
        </InputGroup>
        <LinkFilters value={filter} onChange={setFilter} />
        {query.data ? (
          <p className="sr-only" aria-live="polite">
            {t('products.count', { count: query.data.total })}
          </p>
        ) : null}
      </div>
      {query.error ? (
        <div className="px-4 pb-4 sm:px-6">
          <Alert variant="destructive">
            <AlertDescription>{apiMessage(query.error)}</AlertDescription>
            <AlertAction>
              <Button variant="secondary" size="sm" onClick={() => void query.refetch()}>
                {t('common.retry')}
              </Button>
            </AlertAction>
          </Alert>
        </div>
      ) : query.isPending ? (
        <LoadingRows />
      ) : products.length ? (
        <ProductTable products={products} />
      ) : (
        <Empty>
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <PackageIcon {...ICON} />
            </EmptyMedia>
            <EmptyTitle>{t(narrowed ? 'products.noResults' : 'products.empty')}</EmptyTitle>
            <EmptyDescription>{t(narrowed ? 'products.noResultsHint' : 'products.emptyHint', { brand })}</EmptyDescription>
          </EmptyHeader>
        </Empty>
      )}
      {pages > 1 ? (
        <nav aria-label={t('products.pages')} className="flex flex-wrap items-center justify-end gap-3 border-t p-4 sm:px-6">
          <span className="text-muted-foreground tabular-nums">{t('products.page', { page, pages })}</span>
          <Button variant="outline" disabled={page <= FIRST_PAGE || query.isFetching} onClick={() => setPagination({ search, filter, page: page - 1 })}>
            <ChevronLeftIcon {...ICON} data-icon="inline-start" className="rtl:rotate-180" />
            {t('products.previous')}
          </Button>
          <Button variant="outline" disabled={page >= pages || query.isFetching} onClick={() => setPagination({ search, filter, page: page + 1 })}>
            {t('products.next')}
            <ChevronRightIcon {...ICON} data-icon="inline-end" className="rtl:rotate-180" />
          </Button>
        </nav>
      ) : null}
    </Card>
  );
}

export function ProductCatalog() {
  const { t } = useTranslation();
  const brand = useBrand();
  const vizbl = useGetVizbl({ query: { meta: { inlineError: true } } });
  return (
    <div className="grid gap-6">
      <PageHeader title={t('products.title')} description={t('products.description', { brand })} />
      {vizbl.error ? (
        <Alert variant="destructive">
          <AlertDescription>{apiMessage(vizbl.error)}</AlertDescription>
          <AlertAction>
            <Button variant="secondary" size="sm" onClick={() => void vizbl.refetch()}>
              {t('common.retry')}
            </Button>
          </AlertAction>
        </Alert>
      ) : !vizbl.data ? (
        <Card className="py-4">
          <LoadingRows />
        </Card>
      ) : vizbl.data.connection.connected ? (
        <ConnectedCatalog />
      ) : (
        // Vizbl keeps the products and their links: without the account there is nothing to list.
        <Card>
          <Empty>
            <EmptyHeader>
              <EmptyMedia variant="icon">
                <PackageIcon {...ICON} />
              </EmptyMedia>
              <EmptyTitle>{t('products.connectTitle', { brand })}</EmptyTitle>
              <EmptyDescription>{t('products.connectHint', { brand })}</EmptyDescription>
            </EmptyHeader>
            <EmptyContent>
              <ConnectButton variant="default" />
            </EmptyContent>
          </Empty>
        </Card>
      )}
    </div>
  );
}
