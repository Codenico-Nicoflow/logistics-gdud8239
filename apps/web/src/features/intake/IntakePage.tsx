import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { z } from 'zod';
import { createPortal } from 'react-dom';
import { useCheckIntakeMutation, useItemsQuery, useSubmitIntakeMutation } from '../../lib/api';
import {
  apiErrorMessage,
  Button,
  CategoryDot,
  Modal,
  Panel,
  Select,
  Serial,
  Spinner,
  TableScroll,
  Td,
  Th,
  TextField,
} from '../../components/ui';
import { useToast } from '../../components/toast';
import { he } from '../../i18n/he';
import type { DuplicateChoice, IntakeDuplicate, Item, IntakeRow } from '../../lib/types';
import { clearLocalDraft, readLocalDraft, useDraftScope, writeLocalDraft } from '../../lib/localDraft';
import { isKitItem } from '../../lib/types';

/** One row being typed into the grid, before it is sent. */
type DraftRow = {
  key: string;
  query: string;
  item: Item | null;
  kind: 'serial' | 'bulk';
  serial: string;
  quantity: string;
  notes: string;
};

const DRAFT = 'intake';
const itemShape = z.custom<Item>(
  (v) => typeof v === 'object' && v !== null && 'id' in v && typeof v.id === 'string' && 'name' in v && typeof v.name === 'string',
);
const draftSchema = z.array(
  z.object({
    key: z.string(),
    query: z.string(),
    item: itemShape.nullable(),
    kind: z.enum(['serial', 'bulk']),
    serial: z.string(),
    quantity: z.string(),
    notes: z.string(),
  }),
);

function isBlank(r: DraftRow): boolean {
  return !r.item && !r.query.trim() && !r.serial.trim() && !r.quantity.trim() && !r.notes.trim();
}

function emptyRow(): DraftRow {
  return {
    key: Math.random().toString(36).slice(2),
    query: '',
    item: null,
    kind: 'serial',
    serial: '',
    quantity: '',
    notes: '',
  };
}

/**
 * קליטת ציוד — what actually arrived at the armory, typed in row by row from
 * the source sheet. Not necessarily ימ"ח — it can equally be a חטיבה
 * delivery, so the screen and its name stay source-agnostic. Every row is
 * matched to a real catalog item before it can be submitted: the sheet's own
 * names ("MMX3", "לאור 3*") are not assumed to match ours, so an unresolved
 * row blocks the submit rather than guessing.
 */
export function IntakePage() {
  const items = useItemsQuery();
  const [rows, setRows] = useState<DraftRow[]>([emptyRow()]);
  // A long list of מסדים typed from a delivery sheet is exactly what a stray back swipe used to wipe out.
  const scope = useDraftScope();
  const [restoredFor, setRestoredFor] = useState<string | null>(null);
  useEffect(() => {
    if (scope === null || restoredFor === scope) return;
    setRestoredFor(scope);
    const saved = readLocalDraft(DRAFT, scope, draftSchema);
    if (saved && saved.length > 0) setRows(saved);
  }, [scope, restoredFor]);
  useEffect(() => {
    if (restoredFor === null) return;
    if (rows.every(isBlank)) clearLocalDraft(DRAFT, restoredFor);
    else writeLocalDraft(DRAFT, restoredFor, rows);
  }, [rows, restoredFor]);
  const [submit, { isLoading, error }] = useSubmitIntakeMutation();
  const [check, { isLoading: isChecking }] = useCheckIntakeMutation();
  const toast = useToast();

  const catalog = useMemo(() => (items.data ?? []).filter((i) => i.isActive && !isKitItem(i)), [items.data]);

  function patch(key: string, changes: Partial<DraftRow>): void {
    setRows((rs) => rs.map((r) => (r.key === key ? { ...r, ...changes } : r)));
  }

  function removeRow(key: string): void {
    setRows((rs) => rs.filter((r) => r.key !== key));
  }

  function addRow(): void {
    setRows((rs) => [...rs, emptyRow()]);
  }

  const resolvedCount = rows.filter((r) => r.item).length;
  const unresolvedCount = rows.filter((r) => r.query.trim() && !r.item).length;
  const ready =
    rows.length > 0 &&
    rows.every(
      (r) =>
        r.item &&
        (r.kind === 'serial' ? r.serial.trim().length > 0 : Number(r.quantity) > 0),
    );

  const [confirming, setConfirming] = useState(false);
  const [duplicates, setDuplicates] = useState<IntakeDuplicate[]>([]);
  // Keyed by item + serial; absent means the default, skip.
  const [choices, setChoices] = useState<Record<string, DuplicateChoice>>({});

  // A serial typed twice on one sheet is one unit: the second row can only be a typo or a paste slip.
  const sameSheet = useMemo(() => {
    const seen = new Set<string>();
    const dup = new Set<string>();
    for (const r of rows) {
      if (!r.item || r.kind !== 'serial' || !r.serial.trim()) continue;
      const k = duplicateKey(r.item.id, r.serial);
      if (seen.has(k)) dup.add(r.serial.trim());
      seen.add(k);
    }
    return [...dup];
  }, [rows]);

  // What will move מצבה: a duplicate counts only when the operator chose to add it, and then as one unit.
  const groups = useMemo(() => {
    if (!confirming) return [];
    const dupKeys = new Set(duplicates.map((d) => duplicateKey(d.itemId, d.serial)));
    return groupForConfirm(rows, (r) => !dupKeys.has(duplicateKey(r.item!.id, r.serial)) || choices[duplicateKey(r.item!.id, r.serial)] === 'add_to_qty');
  }, [confirming, rows, duplicates, choices]);

  function buildRows(): IntakeRow[] {
    return rows.map((r) => ({
      itemId: r.item!.id,
      kind: r.kind,
      ...(r.kind === 'serial'
        ? { serial: r.serial.trim(), onDuplicate: choices[duplicateKey(r.item!.id, r.serial)] ?? 'skip' }
        : { quantity: Number(r.quantity) }),
      ...(r.notes.trim() ? { notes: r.notes.trim() } : {}),
    }));
  }

  async function openConfirm(): Promise<void> {
    const found = await check({ rows: buildRows() });
    if (!found.data) {
      toast.error({ title: he.toast.failed, detail: apiErrorMessage(found.error) ?? undefined });
      return;
    }
    setDuplicates(found.data);
    setChoices({});
    setConfirming(true);
  }
  
  async function handleSubmit(): Promise<void> {
    setConfirming(false);
    const result = await submit({ rows: buildRows() });
    if (result.data) {
      toast.success({
        title: he.intake.submitted,
        detail: he.intake.submittedDetail(result.data),
      });
      setRows([emptyRow()]);
    } else {
      toast.error({ title: he.toast.failed, detail: apiErrorMessage(result.error) ?? undefined });
    }
  }

  if (items.isLoading) return <Spinner />;

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-display font-bold">{he.intake.title}</h1>
        <p className="mt-1 text-ink-soft">{he.intake.subtitle}</p>
        <p className="mt-1 text-meta text-graphite">{he.intake.kindHint}</p>
      </div>

      <Panel title={he.intake.rows}>
        {/* Four columns (search / kind / value / remove) never fit a phone
            width, so below sm each row renders as a stacked card instead of
            forcing horizontal scroll on what is a form, not a report. */}
        <div className="hidden sm:block">
          <TableScroll>
            <table className="row-hover w-full">
              <thead>
                <tr>
                  <Th>{he.intake.itemSearch}</Th>
                  <Th>{he.intake.kind}</Th>
                  <Th>{he.intake.value}</Th>
                  <Th>{he.intake.notes}</Th>
                  <Th />
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <IntakeRowEditor
                    key={row.key}
                    row={row}
                    catalog={catalog}
                    onPatch={(changes) => patch(row.key, changes)}
                    onRemove={() => removeRow(row.key)}
                  />
                ))}
              </tbody>
            </table>
          </TableScroll>
        </div>

        <ul className="space-y-3 p-3 sm:hidden">
          {rows.map((row) => (
            <IntakeRowCard
              key={row.key}
              row={row}
              catalog={catalog}
              onPatch={(changes) => patch(row.key, changes)}
              onRemove={() => removeRow(row.key)}
            />
          ))}
        </ul>

        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-rule px-4 py-3">
          <Button variant="quiet" onClick={addRow}>
            {he.intake.addRow}
          </Button>
          <div className="flex items-center gap-3 text-meta text-graphite">
            {unresolvedCount > 0 && (
              <span className="text-oxide">{he.intake.unresolvedCount(unresolvedCount)}</span>
            )}
            <span>{he.intake.resolvedCount(resolvedCount, rows.length)}</span>
          </div>
        </div>
      </Panel>

      {apiErrorMessage(error) && (
        <p className="rounded-ctl bg-oxide-wash px-3 py-2 text-meta text-oxide">
          {apiErrorMessage(error)}
        </p>
      )}

      {sameSheet.length > 0 && (
        <p className="rounded-ctl bg-oxide-wash px-3 py-2 text-meta text-oxide">{he.intake.sameSheetDuplicate(sameSheet)}</p>
      )}

      <Button onClick={() => void openConfirm()} disabled={!ready || isLoading || isChecking || sameSheet.length > 0}>
        {isLoading ? he.intake.submitting : isChecking ? he.intake.checking : he.intake.submit}
      </Button>

      {confirming && (
        <Modal onClose={() => setConfirming(false)} className="flex max-h-[85dvh] w-full max-w-lg flex-col overflow-hidden" scroll={false}>
          <header className="shrink-0 border-b border-rule bg-card px-4 py-3">
            <h2 className="text-lead font-semibold">{he.intake.confirm.title}</h2>
            <p className="mt-1 text-meta text-graphite">{he.intake.confirm.body}</p>
          </header>
          <ul className="scroll-slim min-h-0 flex-1 divide-y divide-rule overflow-y-auto">
            {duplicates.length > 0 && (
              <li className="space-y-2 bg-brass-wash px-4 py-3">
                <div>
                  <div className="text-body font-semibold">{he.intake.duplicates.title}</div>
                  <p className="text-meta text-graphite">{he.intake.duplicates.hint}</p>
                </div>
                {duplicates.map((d) => (
                  <DuplicateRow
                    key={duplicateKey(d.itemId, d.serial)}
                    duplicate={d}
                    itemName={rows.find((r) => r.item?.id === d.itemId)?.item?.name ?? ''}
                    choice={choices[duplicateKey(d.itemId, d.serial)] ?? 'skip'}
                    onChoose={(c) => setChoices((cs) => ({ ...cs, [duplicateKey(d.itemId, d.serial)]: c }))}
                  />
                ))}
              </li>
            )}
            {groups.map((g) => (
              <li key={g.item.id} className="space-y-1.5 px-4 py-3">
                <div className="flex items-baseline justify-between gap-2">
                  <span className="text-body font-semibold">{g.item.name}</span>
                  <span className="shrink-0 text-meta text-graphite">
                    {he.intake.confirm.onStockNow} {g.item.authorizedQty}
                  </span>
                </div>
                {g.serials.length > 0 && (
                  <div className="text-meta font-semibold">{he.intake.confirm.serialsOfItem(g.serials.length)}</div>
                )}
                {g.serials.length > 0 && (
                  <div className="flex flex-wrap gap-1.5">
                    {g.serials.map((serial) => (
                      <Serial key={serial} value={serial} />
                    ))}
                  </div>
                )}
                {g.bulkQty > 0 && <div className="text-body">{he.intake.confirm.bulkLine(g.bulkQty)}</div>}
              </li>
            ))}
          </ul>
          <footer className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-t border-rule bg-card px-4 py-3">
            <span className="text-meta font-semibold">
              {he.intake.confirm.total(
                groups.length,
                groups.reduce((n, g) => n + g.serials.length, 0),
              )}
            </span>
            <div className="flex gap-2">
              <Button variant="quiet" onClick={() => setConfirming(false)}>
                {he.intake.confirm.back}
              </Button>
              <Button onClick={() => void handleSubmit()}>{he.intake.confirm.go}</Button>
            </div>
          </footer>
        </Modal>
      )}
    </div>
  );
}

function duplicateKey(itemId: string, serial: string): string {
  return `${itemId}|${serial.trim()}`;
}

/** One already-existing מסד with its current state and the three things the operator can do about it. */
function DuplicateRow({
  duplicate,
  itemName,
  choice,
  onChoose,
}: {
  duplicate: IntakeDuplicate;
  itemName: string;
  choice: DuplicateChoice;
  onChoose: (c: DuplicateChoice) => void;
}) {
  const state = duplicate.holder
    ? he.intake.duplicates.heldBy(duplicate.holder)
    : duplicate.status === 'OK'
      ? he.intake.duplicates.inStock
      : he.instanceStatus[duplicate.status];
  const options: { value: DuplicateChoice; label: string }[] = [
    { value: 'skip', label: he.intake.duplicates.skip },
    { value: 'add_to_qty', label: he.intake.duplicates.addToQty },
    // Restoring only means something for a מסד that is out of order.
    ...(duplicate.status !== 'OK' ? [{ value: 'restore' as const, label: he.intake.duplicates.restore }] : []),
  ];
  return (
    <div className="flex flex-wrap items-center justify-between gap-2">
      <div className="flex min-w-0 flex-wrap items-center gap-2">
        <span className="text-body">{itemName}</span>
        <Serial value={duplicate.serial} />
        <span className="text-meta text-graphite">{state}</span>
      </div>
      <Select value={choice} onChange={(v) => v && onChoose(v)} options={options} className="w-52" />
    </div>
  );
}

type ConfirmGroup = { item: Item; serials: string[]; bulkQty: number };

/** The rows by item, so the confirmation reads as "this item: these מסדים / this much", the way מצבה will move. */
function groupForConfirm(rows: DraftRow[], counts: (r: DraftRow) => boolean): ConfirmGroup[] {
  const byItem = new Map<string, ConfirmGroup>();
  for (const r of rows) {
    if (!r.item) continue;
    const g = byItem.get(r.item.id) ?? { item: r.item, serials: [], bulkQty: 0 };
    if (r.kind === 'serial') {
      if (counts(r)) g.serials.push(r.serial.trim());
    } else g.bulkQty += Number(r.quantity);
    byItem.set(r.item.id, g);
  }
  return [...byItem.values()];
}

/** The item-search combobox, shared by the desktop table row and mobile card. */
function ItemSearchField({
  row,
  catalog,
  onPatch,
  inputClassName,
}: {
  row: DraftRow;
  catalog: Item[];
  onPatch: (changes: Partial<DraftRow>) => void;
  inputClassName: string;
}) {
  const matches = useMemo(() => {
    const q = row.query.trim().toLowerCase();
    if (!q || row.item) return [];
    return catalog
      .filter(
        (i) =>
          i.name.toLowerCase().includes(q) ||
          i.aliases.some((a) => a.toLowerCase().includes(q)),
      )
      .slice(0, 6);
  }, [catalog, row.query, row.item]);

  const inputRef = useRef<HTMLInputElement>(null);
  const [menuRect, setMenuRect] = useState<{ top: number; left: number; width: number } | null>(
    null,
  );

  // The menu is fixed to the screen (a portal, so the table's own scrolling cannot clip it), which means its
  // position goes stale whenever the page moves under it. On an iPhone the keyboard opening scrolls the page and
  // shrinks the visual viewport after the first measurement, so re-measure on every one of those.
  useLayoutEffect(() => {
    const input = inputRef.current;
    if (matches.length === 0 || !input) {
      setMenuRect(null);
      return;
    }
    const place = (): void => {
      const r = input.getBoundingClientRect();
      setMenuRect({ top: r.bottom, left: r.left, width: r.width });
    };
    place();
    const vv = window.visualViewport;
    window.addEventListener('scroll', place, true);
    window.addEventListener('resize', place);
    vv?.addEventListener('resize', place);
    vv?.addEventListener('scroll', place);
    return () => {
      window.removeEventListener('scroll', place, true);
      window.removeEventListener('resize', place);
      vv?.removeEventListener('resize', place);
      vv?.removeEventListener('scroll', place);
    };
  }, [matches.length, row.query]);

  if (row.item) {
    return (
      <span className="flex items-center gap-2">
        <span className="flex items-center gap-2 font-semibold">
          <CategoryDot category={row.item.category} />
          {row.item.name}
        </span>
        <button
          onClick={() => onPatch({ item: null, query: '' })}
          className="text-meta text-graphite hover:underline"
        >
          {he.intake.change}
        </button>
      </span>
    );
  }

  return (
    <div className="relative">
      <input
        ref={inputRef}
        value={row.query}
        onChange={(e) => onPatch({ query: e.target.value })}
        placeholder={he.intake.itemSearchPlaceholder}
        className={inputClassName}
      />
      {menuRect &&
        matches.length > 0 &&
        createPortal(
          <ul
            style={{
              position: 'fixed',
              top: menuRect.top,
              left: menuRect.left,
              width: Math.max(menuRect.width, 256),
            }}
            className="z-50 mt-1 rounded-ctl border border-rule-strong bg-card-raised shadow-lift"
          >
            {matches.map((i) => (
              <li key={i.id}>
                <button
                  onClick={() =>
                    onPatch({ item: i, query: i.name, kind: i.isSerialized ? 'serial' : 'bulk' })
                  }
                  className="flex w-full items-center gap-2 px-3 py-2 text-start hover:bg-field-wash"
                >
                  <CategoryDot category={i.category} />
                  {i.name}
                </button>
              </li>
            ))}
          </ul>,
          document.body,
        )}
      {row.query.trim() && matches.length === 0 && (
        <p className="mt-1 text-micro text-oxide">{he.intake.noMatch}</p>
      )}
    </div>
  );
}

/** The kind selector (serial/bulk) — a fixed label once an item is picked. */
function KindField({ row, onPatch }: { row: DraftRow; onPatch: (changes: Partial<DraftRow>) => void }) {
  if (row.item?.isSerialized) {
    return <span className="text-meta text-graphite">{he.intake.kindSerial}</span>;
  }
  return (
    <Select
      value={row.kind}
      onChange={(v) => v && onPatch({ kind: v })}
      options={[
        { value: 'serial', label: he.intake.kindSerial },
        { value: 'bulk', label: he.intake.kindBulk },
      ]}
      className="w-32"
    />
  );
}

/** The serial or quantity input, depending on `row.kind`. */
function ValueField({
  row,
  onPatch,
  inputClassName,
}: {
  row: DraftRow;
  onPatch: (changes: Partial<DraftRow>) => void;
  inputClassName: string;
}) {
  return row.kind === 'serial' ? (
    <input
      value={row.serial}
      onChange={(e) => onPatch({ serial: e.target.value })}
      placeholder={he.intake.serialPlaceholder}
      className={`serial rounded-ctl border-2 border-brass bg-brass-wash px-2.5 py-1.5 ${inputClassName}`}
    />
  ) : (
    <input
      type="number"
      min={1}
      value={row.quantity}
      onChange={(e) => onPatch({ quantity: e.target.value })}
      placeholder={he.intake.quantityPlaceholder}
      className={`serial rounded-ctl border border-rule-strong bg-card-raised px-2.5 py-1.5 text-center ${inputClassName}`}
    />
  );
}

function IntakeRowEditor({
  row,
  catalog,
  onPatch,
  onRemove,
}: {
  row: DraftRow;
  catalog: Item[];
  onPatch: (changes: Partial<DraftRow>) => void;
  onRemove: () => void;
}) {
  return (
    <tr>
      <Td>
        <ItemSearchField
          row={row}
          catalog={catalog}
          onPatch={onPatch}
          inputClassName="w-full min-w-[12rem] rounded-ctl border border-rule-strong bg-card-raised px-2.5 py-1.5 text-body"
        />
      </Td>
      <Td>
        <KindField row={row} onPatch={onPatch} />
      </Td>
      <Td>
        <ValueField row={row} onPatch={onPatch} inputClassName="w-full" />
      </Td>
      <Td>
        <input
          value={row.notes}
          onChange={(e) => onPatch({ notes: e.target.value })}
          placeholder={he.intake.notesPlaceholder}
          className="w-full min-w-[10rem] rounded-ctl border border-rule-strong bg-card-raised px-2.5 py-1.5 text-body shadow-inset-field"
        />
      </Td>
      <Td>
        <button onClick={onRemove} className="text-meta font-semibold text-oxide hover:underline">
          {he.form1008.remove}
        </button>
      </Td>
    </tr>
  );
}

/**
 * The same row, stacked as a labeled card for phones — one field per line,
 * full width, no horizontal scroll. Shown instead of the table below `sm`.
 */
function IntakeRowCard({
  row,
  catalog,
  onPatch,
  onRemove,
}: {
  row: DraftRow;
  catalog: Item[];
  onPatch: (changes: Partial<DraftRow>) => void;
  onRemove: () => void;
}) {
  return (
    <li className="space-y-3 rounded-ctl border border-rule bg-card-raised px-3 py-3">
      <div className="flex items-center justify-between gap-2">
        <span className="text-meta font-semibold text-ink-soft">{he.intake.itemSearch}</span>
        <button
          onClick={onRemove}
          className="shrink-0 text-meta font-semibold text-oxide hover:underline"
        >
          {he.form1008.remove}
        </button>
      </div>

      <ItemSearchField
        row={row}
        catalog={catalog}
        onPatch={onPatch}
        inputClassName="h-11 w-full rounded-ctl border border-rule-strong bg-card-raised px-3 text-body"
      />

      <div className="grid grid-cols-2 gap-3">
        <label className="block">
          <span className="mb-1 block text-meta font-semibold text-ink-soft">{he.intake.kind}</span>
          <KindField row={row} onPatch={onPatch} />
        </label>
        <label className="block">
          <span className="mb-1 block text-meta font-semibold text-ink-soft">{he.intake.value}</span>
          <ValueField row={row} onPatch={onPatch} inputClassName="h-11 w-full text-body" />
        </label>
      </div>

      <TextField
        label={he.intake.notes}
        value={row.notes}
        onChange={(notes) => onPatch({ notes })}
        placeholder={he.intake.notesPlaceholder}
      />
    </li>
  );
}
