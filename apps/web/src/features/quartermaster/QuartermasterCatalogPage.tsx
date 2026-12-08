import { useMemo, useState, type CSSProperties, type ReactNode } from 'react';
import {
  useCreateQmItemMutation,
  useQmIntakeMutation,
  useQmItemsQuery,
  useQmMovementsQuery,
  useQmWriteOffMutation,
  useUpdateQmItemMutation,
} from '../../lib/api';
import {
  apiErrorMessage,
  Button,
  Checkbox,
  EmptyState,
  formatDateTime,
  Modal,
  Panel,
  SearchField,
  Spinner,
  Tag,
  TableScroll,
  Td,
  TextField,
  Th,
} from '../../components/ui';
import { useToast } from '../../components/toast';
import { he } from '../../i18n/he';
import { normalizeSearch } from '../../lib/search';
import type { QmItem, QmMovement } from '../../lib/types';

const t = he.quartermaster;

type Dialog =
  | { kind: 'create' }
  | { kind: 'edit'; item: QmItem }
  | { kind: 'intake'; item: QmItem }
  | { kind: 'writeOff'; item: QmItem }
  | { kind: 'history'; item: QmItem };

/** A whole number of at least `min`, or null: what a quantity field is allowed to hold. */
function wholeNumber(raw: string, min: number): number | null {
  const n = Number(raw);
  return raw.trim() !== '' && Number.isInteger(n) && n >= min && n <= 1_000_000 ? n : null;
}

/**
 * אפסנאות's catalog: what equipment the battalion holds and how much of it. מצבה is a result of the history, so
 * the only ways to move it are קליטה and גריעה, each of which leaves a line behind. Whoever works in אפסנאות also adds and edits items.
 * A phone gets a card per item and a desk gets the table, both drawn from the same pieces.
 */
export function QuartermasterCatalogPage({ canManage }: { canManage: boolean }) {
  const [query, setQuery] = useState('');
  const [showInactive, setShowInactive] = useState(false);
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const items = useQmItemsQuery(canManage && showInactive ? { includeInactive: true } : undefined);

  const rows = useMemo(() => {
    const all = items.data ?? [];
    const q = normalizeSearch(query);
    return q ? all.filter((i) => normalizeSearch(i.name).includes(q)) : all;
  }, [items.data, query]);

  if (items.isLoading) return <Spinner />;

  const open = (next: Dialog) => () => setDialog(next);
  const actions = (item: QmItem): ReactNode => (
    <ItemActions item={item} canManage={canManage} onOpen={(kind) => setDialog({ kind, item })} />
  );

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-display font-bold">{t.title}</h1>
          <p className="mt-1 text-ink-soft">{t.subtitle}</p>
        </div>
        {canManage && <Button onClick={open({ kind: 'create' })}>{t.add}</Button>}
      </div>

      <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
        <SearchField value={query} onSearch={setQuery} placeholder={t.searchPlaceholder} debounceMs={0} className="w-full sm:max-w-xs" />
        {canManage && <Checkbox checked={showInactive} onChange={setShowInactive} label={t.showInactive} />}
      </div>

      <Panel>
        {rows.length === 0 ? (
          <EmptyState>{query.trim() ? t.noMatch : canManage ? t.emptyAdmin : t.empty}</EmptyState>
        ) : (
          <>
            <ul className="divide-y divide-rule sm:hidden">
              {rows.map((item, i) => (
                <li key={item.id} className={`qm-row space-y-3 px-4 py-3 ${item.isActive ? '' : 'opacity-60'}`} style={{ '--i': i } as CSSProperties}>
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="text-body font-semibold">{item.name}</div>
                      <div className="mt-1 flex flex-wrap items-center gap-1.5">
                        <ItemTags item={item} />
                      </div>
                    </div>
                    <StockFigure item={item} />
                  </div>
                  {actions(item)}
                </li>
              ))}
            </ul>

            <div className="hidden sm:block">
              <TableScroll>
                <table className="row-hover w-full">
                  <thead>
                    <tr>
                      <Th>{t.itemName}</Th>
                      <Th numeric>{t.stock}</Th>
                      <Th>{t.unit}</Th>
                      <Th />
                      <Th />
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((item, i) => (
                      <tr key={item.id} className={`qm-row ${item.isActive ? '' : 'opacity-60'}`} style={{ '--i': i } as CSSProperties}>
                        <Td className="font-semibold">{item.name}</Td>
                        <Td numeric>
                          <StockFigure item={item} />
                        </Td>
                        <Td className="text-meta text-graphite">{item.unitOfMeasure}</Td>
                        <Td>
                          <span className="inline-flex flex-wrap items-center gap-1.5">
                            <ItemTags item={item} />
                          </span>
                        </Td>
                        <Td>{actions(item)}</Td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </TableScroll>
            </div>
          </>
        )}
      </Panel>

      {dialog?.kind === 'create' && <ItemDialog onClose={() => setDialog(null)} />}
      {dialog?.kind === 'edit' && <ItemDialog item={dialog.item} onClose={() => setDialog(null)} />}
      {(dialog?.kind === 'intake' || dialog?.kind === 'writeOff') && (
        <QuantityDialog mode={dialog.kind} item={dialog.item} onClose={() => setDialog(null)} />
      )}
      {dialog?.kind === 'history' && <HistoryDialog item={dialog.item} onClose={() => setDialog(null)} />}
    </div>
  );
}

/** Re-keyed on the value, so a changed stock pops once and an unchanged one never replays. */
function StockFigure({ item }: { item: QmItem }) {
  return (
    <span key={item.stockQty} className="stock-pop inline-flex items-baseline gap-1 tabular-nums">
      <span className="text-title font-bold text-field-dark">{item.stockQty}</span>
      <span className="text-micro text-graphite sm:hidden">{item.unitOfMeasure}</span>
    </span>
  );
}

function ItemTags({ item }: { item: QmItem }) {
  return (
    <>
      {!item.isActive && <Tag tone="brass">{t.inactive}</Tag>}
      {item.heldQty > 0 && (
        <Tag tone="brass">
          {t.held} {item.heldQty}
        </Tag>
      )}
      {item.showInGrid && <Tag>{t.inGrid}</Tag>}
    </>
  );
}

/** The same buttons in both layouts: full-size on a phone, compact in the table. */
function ItemActions({ item, canManage, onOpen }: { item: QmItem; canManage: boolean; onOpen: (kind: 'intake' | 'writeOff' | 'history' | 'edit') => void }) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      {item.isActive && (
        <>
          <Button size="sm" onClick={() => onOpen('intake')}>
            {t.intake}
          </Button>
          <Button size="sm" variant="quiet" onClick={() => onOpen('writeOff')} disabled={item.availableQty <= 0}>
            {t.writeOff}
          </Button>
        </>
      )}
      <Button size="sm" variant="quiet" onClick={() => onOpen('history')}>
        {t.history}
      </Button>
      {canManage && (
        <Button size="sm" variant="quiet" onClick={() => onOpen('edit')}>
          {t.edit}
        </Button>
      )}
    </div>
  );
}

function ItemDialog({ item, onClose }: { item?: QmItem; onClose: () => void }) {
  const toast = useToast();
  const [create, creating] = useCreateQmItemMutation();
  const [update, updating] = useUpdateQmItemMutation();
  const [name, setName] = useState(item?.name ?? '');
  const [unit, setUnit] = useState(item?.unitOfMeasure ?? t.defaultUnit);
  const [showInGrid, setShowInGrid] = useState(item?.showInGrid ?? true);
  const [isActive, setIsActive] = useState(item?.isActive ?? true);
  const [opening, setOpening] = useState('');
  const message = apiErrorMessage(creating.error ?? updating.error);

  const openingQty = opening.trim() === '' ? 0 : wholeNumber(opening, 0);
  const valid = name.trim() !== '' && unit.trim() !== '' && openingQty !== null;

  async function submit(): Promise<void> {
    if (!valid) return;
    const result = item
      ? await update({ id: item.id, name: name.trim(), unitOfMeasure: unit.trim(), showInGrid, isActive })
      : await create({ name: name.trim(), unitOfMeasure: unit.trim(), showInGrid, ...(openingQty ? { openingQty } : {}) });
    if ('data' in result && result.data) {
      toast.success({ title: item ? t.toast.updated : t.toast.created, detail: result.data.name });
      onClose();
    } else if ('error' in result) {
      toast.error({ title: he.toast.failed, detail: apiErrorMessage(result.error) ?? undefined });
    }
  }

  return (
    <Modal onClose={onClose}>
      <header className="rounded-t-panel border-b border-rule bg-card px-4 py-3">
        <h2 className="text-lead font-semibold">{item ? t.itemDialog.editTitle(item.name) : t.itemDialog.addTitle}</h2>
      </header>
      <div className="space-y-3 px-4 py-4">
        <TextField label={t.itemDialog.name} value={name} onChange={setName} autoFocus required />
        <TextField label={t.itemDialog.unit} value={unit} onChange={setUnit} required />
        {!item && (
          <TextField
            label={t.itemDialog.openingQty}
            value={opening}
            onChange={setOpening}
            inputMode="numeric"
            hint={t.itemDialog.openingHint}
            error={openingQty === null ? ' ' : undefined}
          />
        )}
        <div>
          <Checkbox checked={showInGrid} onChange={setShowInGrid} label={t.itemDialog.showInGrid} />
          <p className="ps-9 text-micro text-graphite">{t.itemDialog.showInGridHint}</p>
        </div>
        {item && (
          <div>
            <Checkbox checked={isActive} onChange={setIsActive} label={t.itemDialog.active} />
            <p className="ps-9 text-micro text-graphite">{t.itemDialog.activeHint}</p>
          </div>
        )}
        {message && (
          <p role="alert" className="rounded-ctl bg-oxide-wash px-3 py-2 text-meta text-oxide">
            {message}
          </p>
        )}
        <div className="flex gap-2">
          <Button onClick={() => void submit()} disabled={!valid || creating.isLoading || updating.isLoading}>
            {he.common.save}
          </Button>
          <Button variant="quiet" onClick={onClose}>
            {he.common.cancel}
          </Button>
        </div>
      </div>
    </Modal>
  );
}

function QuantityDialog({ mode, item, onClose }: { mode: 'intake' | 'writeOff'; item: QmItem; onClose: () => void }) {
  const toast = useToast();
  const [intake, intaking] = useQmIntakeMutation();
  const [writeOff, writingOff] = useQmWriteOffMutation();
  const [quantity, setQuantity] = useState('');
  const [text, setText] = useState('');
  const isWriteOff = mode === 'writeOff';

  const n = wholeNumber(quantity, 1);
  const tooMany = isWriteOff && n !== null && n > item.availableQty;
  const valid = n !== null && !tooMany && (!isWriteOff || text.trim().length >= 2);
  const message = apiErrorMessage(intaking.error ?? writingOff.error);

  async function submit(): Promise<void> {
    if (n === null || !valid) return;
    const result = isWriteOff
      ? await writeOff({ id: item.id, quantity: n, reason: text.trim() })
      : await intake({ id: item.id, quantity: n, ...(text.trim() ? { note: text.trim() } : {}) });
    if ('data' in result && result.data) {
      toast.success({ title: isWriteOff ? t.toast.writtenOff : t.toast.intake, detail: item.name });
      onClose();
    } else if ('error' in result) {
      toast.error({ title: he.toast.failed, detail: apiErrorMessage(result.error) ?? undefined });
    }
  }

  return (
    <Modal onClose={onClose}>
      <header className="rounded-t-panel border-b border-rule bg-card px-4 py-3">
        <h2 className="text-lead font-semibold">
          {isWriteOff ? t.quantityDialog.writeOffTitle(item.name) : t.quantityDialog.intakeTitle(item.name)}
        </h2>
        <p className="text-meta text-graphite">{t.quantityDialog.current(item.stockQty)}{item.heldQty > 0 ? ` · ${t.held} ${item.heldQty} · ${t.available} ${item.availableQty}` : ''}</p>
      </header>
      <div className="space-y-3 px-4 py-4">
        <TextField
          label={t.quantityDialog.quantity}
          value={quantity}
          onChange={setQuantity}
          inputMode="numeric"
          autoFocus
          required
          error={tooMany ? t.quantityDialog.tooMany(item.availableQty) : quantity.trim() !== '' && n === null ? ' ' : undefined}
        />
        <TextField
          label={isWriteOff ? t.quantityDialog.reason : t.quantityDialog.note}
          value={text}
          onChange={setText}
          required={isWriteOff}
          hint={isWriteOff ? t.quantityDialog.reasonHint : undefined}
        />
        {message && (
          <p role="alert" className="rounded-ctl bg-oxide-wash px-3 py-2 text-meta text-oxide">
            {message}
          </p>
        )}
        <div className="flex gap-2">
          <Button
            variant={isWriteOff ? 'danger' : 'primary'}
            onClick={() => void submit()}
            disabled={!valid || intaking.isLoading || writingOff.isLoading}
          >
            {isWriteOff ? t.writeOff : t.intake}
          </Button>
          <Button variant="quiet" onClick={onClose}>
            {he.common.cancel}
          </Button>
        </div>
      </div>
    </Modal>
  );
}

function HistoryDialog({ item, onClose }: { item: QmItem; onClose: () => void }) {
  const history = useQmMovementsQuery(item.id);
  const rows: QmMovement[] = history.data ?? [];
  return (
    <Modal onClose={onClose} className="w-full max-w-lg">
      <header className="rounded-t-panel border-b border-rule bg-card px-4 py-3">
        <h2 className="text-lead font-semibold">{t.historyDialog.title(item.name)}</h2>
      </header>
      <div className="px-4 py-3">
        {history.isLoading ? (
          <Spinner />
        ) : rows.length === 0 ? (
          <p className="text-ink-soft">{t.historyDialog.empty}</p>
        ) : (
          <ul className="divide-y divide-rule">
            {rows.map((m) => (
              <li key={m.id} className="flex items-start justify-between gap-3 py-3">
                <div className="min-w-0 space-y-0.5">
                  <Tag tone={m.kind === 'WRITE_OFF' ? 'oxide' : m.kind === 'INTAKE' ? 'field' : 'neutral'}>{t.kind[m.kind]}</Tag>
                  {m.reason && <div className="text-meta text-ink-soft">{m.reason}</div>}
                  <div className="text-micro text-graphite">
                    {formatDateTime(m.at)} · {t.historyDialog.by(m.actorNameSnapshot)}
                  </div>
                </div>
                <span className={`text-title font-bold tabular-nums ${m.kind === 'WRITE_OFF' ? 'text-oxide' : 'text-field-dark'}`} dir="ltr">
                  {m.kind === 'WRITE_OFF' ? '−' : '+'}
                  {m.quantity}
                </span>
              </li>
            ))}
          </ul>
        )}
        <div className="pt-3">
          <Button variant="quiet" onClick={onClose}>
            {he.common.close}
          </Button>
        </div>
      </div>
    </Modal>
  );
}
