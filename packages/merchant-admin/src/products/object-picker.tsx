import { useListVizblObjects } from '@vizbl/admin-api/generated/hooks/Vizbl/useListVizblObjects';
import { useDebouncedValue } from '@tanstack/react-pacer/debouncer';
import { keepPreviousData } from '@tanstack/react-query';
import { CheckIcon, ChevronLeftIcon, ChevronRightIcon, SearchIcon } from 'lucide-react';
import { Fragment, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { InputGroup, InputGroupAddon, InputGroupInput } from '@/components/ui/input-group';
import { Skeleton } from '@/components/ui/skeleton';
import { Spinner } from '@/components/ui/spinner';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { cn } from '@/lib/utils';
import { AnimatedHeight } from '../animated-height';
import { ICON } from '../icons';
import { apiMessage } from '../query';
import { useBrand } from '../shop';
import { ProductImage } from './image';
import { KindArt } from './kind-art';
import { type ObjectLinkKind, objectLinkKinds, WIDGET_OF_KIND } from './links';

const FIRST_PAGE = 1;
const SEARCH_WAIT_MS = 250;
const SKELETON_ROWS = ['first', 'second', 'third', 'fourth'];

/** A 3D object, or one material of it (a color or finish), as the product's object. */
export type ObjectChoice = { tinuuid: string; hid: string | null };

/** Column headings as the product list sets them: small capitals over the rows. */
const HEADING = 'text-xs font-medium tracking-wide text-muted-foreground uppercase';
const CHOICE = 'border outline-none transition-colors duration-150 hover:bg-muted/50 focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none';

/** The cards of the first step: what the button opens, one per Vizbl product. */
function KindCards({ onChoose }: { onChoose: (kind: ObjectLinkKind) => void }) {
  const { t } = useTranslation();
  return (
    <ul className="grid gap-3 sm:grid-cols-3">
      {objectLinkKinds.map((option) => (
        <li key={option} className="grid">
          <button
            type="button"
            className={cn(CHOICE, 'group grid content-start gap-1.5 rounded-xl p-3 text-start hover:border-primary/50')}
            onClick={() => onChoose(option)}
          >
            <KindArt kind={option} />
            <span className="mt-1.5 font-medium">{t(`widget.${WIDGET_OF_KIND[option]}`)}</span>
            <span className="text-sm text-muted-foreground text-pretty">{t(`picker.kind.${option}`)}</span>
          </button>
        </li>
      ))}
    </ul>
  );
}

/**
 * The objects of the account as a table, one chosen at a time: the object itself, or one material
 * of it (a color or finish) from the rows under it, which its arrow folds away.
 */
/**
 * The Vizbl product whose objects the picker lists for a kind (VZ-2618): a rug or a flooring links only an
 * object of that product, so the list holds only those. 3D & AR lists every object: on Shopify an account's
 * 3D objects may belong to core-ar-shopify as well as core-ar.
 */
const PICKER_PRODUCT_TYPE: Record<ObjectLinkKind, string | undefined> = { 'core-ar': undefined, rugs: 'rugs', flooring: 'flooring' };

/** The products whose objects are not 3D & AR models: a rug or a flooring made for its own viewer. */
const ROOM_ONLY_PRODUCT_TYPES: ReadonlySet<string> = new Set(['rugs', 'flooring']);

/**
 * VZ-2657: 3D & AR lists every product type (see above), so it also listed rugs and floorings, which link only as
 * themselves. An object activated for nothing but rugs or flooring is left out; one with no activation, or with a
 * core-ar one, stays.
 */
export const isRoomOnlyObject = (object: { activated_product_types: string[] }): boolean =>
  object.activated_product_types.length > 0 && object.activated_product_types.every((type) => ROOM_ONLY_PRODUCT_TYPES.has(type));

function ObjectList({
  kind,
  choice,
  onChoose,
  busy,
}: {
  kind: ObjectLinkKind;
  choice: ObjectChoice | null;
  onChoose: (choice: ObjectChoice) => void;
  busy: boolean;
}) {
  const { t } = useTranslation();
  const brand = useBrand();
  const [input, setInput] = useState('');
  const [search] = useDebouncedValue(input.trim(), { wait: SEARCH_WAIT_MS });
  const [pagination, setPagination] = useState({ search: '', page: FIRST_PAGE });
  const page = pagination.search === search ? pagination.page : FIRST_PAGE;
  const objects = useListVizblObjects(
    { params: { q: search || undefined, page, product_type: PICKER_PRODUCT_TYPE[kind] } },
    { query: { placeholderData: keepPreviousData, meta: { inlineError: true } } },
  );
  const pages = Math.max(FIRST_PAGE, objects.data?.pages_count ?? FIRST_PAGE);
  const items = (objects.data?.items ?? []).filter((object) => kind !== 'core-ar' || !isRoomOnlyObject(object));
  /** Materials show from the start; these are the objects the merchant folded theirs away for. */
  const [folded, setFolded] = useState<ReadonlySet<string>>(new Set());
  const toggle = (tinuuid: string) =>
    setFolded((hidden) => {
      const next = new Set(hidden);
      if (!next.delete(tinuuid)) next.add(tinuuid);
      return next;
    });
  return (
    <div className="grid gap-3">
      <InputGroup>
        <InputGroupAddon>
          <SearchIcon {...ICON} />
        </InputGroupAddon>
        <InputGroupInput
          type="search"
          aria-label={t('picker.search')}
          placeholder={t('picker.search')}
          value={input}
          onChange={(event) => setInput(event.currentTarget.value)}
        />
      </InputGroup>
      {/* As tall as the screen leaves room for; a longer list scrolls inside the dialog, without a bar of its own beside the rows. */}
      <div className="max-h-[min(22rem,45dvh)] overflow-y-auto overscroll-contain p-0.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        {objects.error ? (
          <Alert variant="destructive">
            <AlertDescription>{apiMessage(objects.error)}</AlertDescription>
          </Alert>
        ) : objects.isPending ? (
          <div className="grid gap-2" aria-hidden="true">
            {SKELETON_ROWS.map((row) => (
              <Skeleton key={row} className="h-12 w-full rounded-lg" />
            ))}
          </div>
        ) : items.length === 0 ? (
          <div className="grid gap-1 py-8 text-center">
            <p className="font-medium">{t(search ? 'picker.noResults' : 'picker.empty')}</p>
            {search ? null : <p className="text-muted-foreground">{t('picker.emptyHint', { brand })}</p>}
          </div>
        ) : (
          <Table aria-label={t('picker.table')}>
            <TableHeader>
              <TableRow className="hover:bg-transparent">
                <TableHead scope="col" className={HEADING}>
                  {t('picker.object')}
                </TableHead>
                <TableHead scope="col" className={cn(HEADING, 'hidden sm:table-cell')}>
                  {t('picker.materials')}
                </TableHead>
                <TableHead scope="col" className={HEADING}>
                  <span className="sr-only">{t('products.actions')}</span>
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {items.map((object) => {
                const name = object.name ?? t('picker.untitled');
                // An object of one material is that material: there is nothing to choose between, so it is not offered apart.
                const materials = object.variants.length > 1 ? object.variants : [];
                const open = !folded.has(object.tinuuid);
                const select = ({ hid, label }: { hid: string | null; label: string }) => {
                  const chosen = choice?.tinuuid === object.tinuuid && choice.hid === hid;
                  return (
                    <Button
                      size="sm"
                      // Quiet until pointed at: a column of outlined buttons would outweigh the names beside it.
                      variant={chosen ? 'default' : 'ghost'}
                      disabled={busy}
                      aria-pressed={chosen}
                      aria-label={label}
                      onClick={() => onChoose({ tinuuid: object.tinuuid, hid })}
                    >
                      {chosen ? <CheckIcon {...ICON} data-icon="inline-start" /> : null}
                      {t(chosen ? 'picker.selected' : 'picker.select')}
                    </Button>
                  );
                };
                return (
                  <Fragment key={object.tinuuid}>
                    <TableRow>
                      <TableCell className="whitespace-normal">
                        <div className="flex min-w-0 items-center gap-2">
                          {/* The same place in every row, so the names line up whether an object has materials or not. */}
                          {materials.length ? (
                            <Button
                              variant="ghost"
                              size="icon-sm"
                              aria-expanded={open}
                              aria-label={t(open ? 'picker.hideMaterials' : 'picker.showMaterials', { name })}
                              onClick={() => toggle(object.tinuuid)}
                            >
                              <ChevronRightIcon
                                {...ICON}
                                className={cn('transition-transform duration-200 rtl:rotate-180', open && 'rotate-90 rtl:rotate-90')}
                              />
                            </Button>
                          ) : (
                            <span className="size-8 shrink-0" />
                          )}
                          <ProductImage key={object.preview_url ?? ''} src={object.preview_url} size="md" />
                          <span className="line-clamp-2 min-w-0 font-medium break-words" title={name}>
                            {name}
                          </span>
                        </div>
                      </TableCell>
                      <TableCell className="hidden text-muted-foreground tabular-nums sm:table-cell">
                        {materials.length ? t('picker.materialCount', { count: materials.length }) : <span aria-hidden="true">—</span>}
                      </TableCell>
                      <TableCell className="text-end">{select({ hid: null, label: t('picker.selectObject', { name }) })}</TableCell>
                    </TableRow>
                    {open
                      ? materials.map((material) => {
                          const materialName = material.name ?? material.hid;
                          return (
                            <TableRow key={material.hid} className="bg-muted/30">
                              {/* Under the object's name, past its arrow and its picture. */}
                              <TableCell colSpan={2} className="ps-[6.5rem] whitespace-normal">
                                <span className="line-clamp-2 break-words" title={materialName}>
                                  {materialName}
                                </span>
                              </TableCell>
                              <TableCell className="text-end">
                                {select({ hid: material.hid, label: t('picker.selectMaterial', { name: materialName }) })}
                              </TableCell>
                            </TableRow>
                          );
                        })
                      : null}
                  </Fragment>
                );
              })}
            </TableBody>
          </Table>
        )}
      </div>
      {pages > 1 ? (
        <div className="flex items-center justify-center gap-2">
          <Button
            variant="secondary"
            size="icon-sm"
            aria-label={t('products.previous')}
            disabled={page <= FIRST_PAGE || objects.isFetching}
            onClick={() => setPagination({ search, page: page - 1 })}
          >
            <ChevronLeftIcon {...ICON} className="rtl:rotate-180" />
          </Button>
          <span className="text-muted-foreground tabular-nums">{t('products.page', { page, pages })}</span>
          <Button
            variant="secondary"
            size="icon-sm"
            aria-label={t('products.next')}
            disabled={page >= pages || objects.isFetching}
            onClick={() => setPagination({ search, page: page + 1 })}
          >
            <ChevronRightIcon {...ICON} className="rtl:rotate-180" />
          </Button>
        </div>
      ) : null}
    </div>
  );
}

/**
 * The merchant's 3D objects from their Vizbl account (spec v3, 4.2: the main way to set a
 * product's object), in two steps of one dialog: what the button opens, then the object. The
 * object is chosen first and confirmed after, so a slip of the pointer links nothing.
 */
export function ObjectPicker({
  open,
  onOpenChange,
  title,
  note,
  confirm,
  busy,
  kind,
  onKindChange,
  onPick,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  /** What the link reaches beyond the row it was opened from, said under the dialog's own description. */
  note?: string;
  /** What the button that makes the link says. */
  confirm: string;
  busy: boolean;
  /** The Vizbl product the link opens; null while the merchant has yet to choose it. */
  kind: ObjectLinkKind | null;
  /** Given where the Vizbl product is the merchant's to choose: the dialog asks for it first, and lets them go back to it. */
  onKindChange?: (kind: ObjectLinkKind | null) => void;
  onPick: (choice: ObjectChoice) => void;
}) {
  const { t } = useTranslation();
  const brand = useBrand();
  const [choice, setChoice] = useState<ObjectChoice | null>(null);
  // A dialog opened again, or sent back to its first step, starts without a choice.
  const [shown, setShown] = useState({ open, kind });
  if (shown.open !== open || shown.kind !== kind) {
    setShown({ open, kind });
    setChoice(null);
  }
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent showCloseButton={false} className="sm:max-w-xl">
        {/* The two steps differ in height: the dialog grows and shrinks between them instead of jumping. */}
        <AnimatedHeight className="grid gap-5">
          <DialogHeader>
            {/* The title names the product, which a merchant may have named at any length. */}
            <DialogTitle className="line-clamp-2 break-words" title={title}>
              {title}
            </DialogTitle>
            <DialogDescription>
              {kind === null ? t('picker.kindDescription', { brand }) : t('picker.description', { brand, kind: t(`widget.${WIDGET_OF_KIND[kind]}`) })}
              {note ? <span className="mt-1 block">{note}</span> : null}
            </DialogDescription>
          </DialogHeader>
          {kind === null ? (
            <KindCards onChoose={(chosen) => onKindChange?.(chosen)} />
          ) : (
            <ObjectList key={kind} kind={kind} choice={choice} onChoose={setChoice} busy={busy} />
          )}
          <DialogFooter className={cn('items-center', kind !== null && onKindChange && 'sm:justify-between')}>
            {kind !== null && onKindChange ? (
              <Button variant="ghost" disabled={busy} onClick={() => onKindChange(null)}>
                <ChevronLeftIcon {...ICON} data-icon="inline-start" className="rtl:rotate-180" />
                {t('picker.back')}
              </Button>
            ) : null}
            <div className="flex flex-col-reverse gap-2 sm:flex-row">
              <DialogClose render={<Button variant="secondary" />}>{t('common.cancel')}</DialogClose>
              {kind !== null ? (
                <Button disabled={!choice || busy} aria-busy={busy} onClick={() => choice && onPick(choice)}>
                  {busy ? <Spinner data-icon="inline-start" /> : null}
                  {confirm}
                </Button>
              ) : null}
            </div>
          </DialogFooter>
        </AnimatedHeight>
      </DialogContent>
    </Dialog>
  );
}
