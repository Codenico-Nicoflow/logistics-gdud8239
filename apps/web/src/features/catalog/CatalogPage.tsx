import { useEffect, useMemo, useState } from 'react';
import {
  useCreateItemMutation,
  useDeleteItemMutation,
  useItemQuery,
  useItemsQuery,
  useLazyDeletionCheckQuery,
  useRemoveInstanceMutation,
  useSetInstanceStatusMutation,
  useSetInstanceStockMutation,
  useReplaceRepairedMutation,
  useSubmitIntakeMutation,
  useSummaryQuery,
  useUpdateItemMutation,
} from '../../lib/api';
import {
  apiErrorMessage,
  Button,
  CategoryTag,
  Modal,
  EmptyState,
  Panel,
  SearchField,
  Select,
  Serial,
  Spinner,
  TableScroll,
  Tag,
  Td,
  Th,
  TextField,
  Checkbox,
} from '../../components/ui';
import { useToast } from '../../components/toast';
import { he } from '../../i18n/he';
import { itemMatches, normalizeSearch } from '../../lib/search';
import { ItemOrderDialog } from './ItemOrderDialog';
import { IFSUN_DEFAULT_CATEGORIES, type DeletionCheck, type Item, type ItemCategory, type ItemInstanceWithHolder } from '../../lib/types';

const CATEGORIES: ItemCategory[] = ['WEAPON', 'OPTICS', 'DRONE', 'ACCESSORY', 'GEAR', 'AMMO', 'KIT'];

export function CatalogPage() {
  const { data: items, isLoading } = useItemsQuery();
  const [ordering, setOrdering] = useState(false);
  const { data: summary } = useSummaryQuery();
  const [editing, setEditing] = useState<Item | null>(null);
  const [adding, setAdding] = useState(false);
  const [removing, setRemoving] = useState<Item | null>(null);
  const [viewingInstances, setViewingInstances] = useState<Item | null>(null);

  const [query, setQuery] = useState('');

  const issuedByName = new Map((summary ?? []).map((r) => [r.itemName, r.issued]));
  // Matches the name-mapping aliases too, so the sheet's own name ("MMX3") finds the catalog item.
  const rows = useMemo(() => {
    const q = normalizeSearch(query);
    return (items ?? []).filter((i) => itemMatches(i, q));
  }, [items, query]);

  if (isLoading) return <Spinner />;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-display font-bold">{he.catalog.title}</h1>
          <p className="mt-1 text-ink-soft">{he.catalog.subtitle}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="quiet" onClick={() => setOrdering(true)}>
            {he.catalog.order.open}
          </Button>
          <Button onClick={() => setAdding(true)}>{he.catalog.add}</Button>
        </div>
      </div>
      {ordering && <ItemOrderDialog onClose={() => setOrdering(false)} />}

      <SearchField value={query} onSearch={setQuery} placeholder={he.catalog.searchPlaceholder} debounceMs={0} className="w-full sm:max-w-xs" />

      <Panel>
        {rows.length === 0 && <EmptyState>{he.catalog.noMatch}</EmptyState>}
        {/* Phone: a card per item. Ten columns cannot fit, and a table cut off inside its card hid most
            of them (stock, repair, the row actions) behind a sideways scroll. */}
        <ul className="divide-y divide-rule sm:hidden">
          {rows.map((item) => {
            const onHand = item.authorizedQty - item.yamahQty - item.repairQty;
            return (
              <li key={item.id} className={`space-y-3 px-4 py-3 ${item.isActive ? '' : 'opacity-50'}`}>
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="text-body font-semibold">{item.name}</div>
                    <div className="mt-1 flex flex-wrap items-center gap-1.5">
                      <CategoryTag category={item.category} />
                      {item.isSerialized && <Tag tone="brass">{he.catalog.serialized}</Tag>}
                      {!item.isActive && <Tag>{he.catalog.deactivated}</Tag>}
                    </div>
                  </div>
                  <SummaryToggle item={item} />
                </div>
                <dl className="grid grid-cols-5 gap-1.5 text-center">
                  {[
                    [he.catalog.authorized, item.authorizedQty],
                    [he.catalog.yamahQty, item.yamahQty],
                    [he.catalog.repairQty, item.repairQty],
                    [he.catalog.onHand, onHand],
                    [he.catalog.issued, issuedByName.get(item.name) ?? 0],
                  ].map(([label, value]) => (
                    <div key={String(label)} className="rounded-ctl bg-card px-1 py-1.5">
                      <dt className="text-micro leading-tight text-graphite">{label}</dt>
                      <dd className="mt-0.5 text-body font-bold">{value}</dd>
                    </div>
                  ))}
                </dl>
                <RepairSerialsLine item={item} />
                <div className="grid grid-cols-3 gap-2">
                  <Button variant="quiet" size="sm" onClick={() => setViewingInstances(item)}>
                    {he.catalog.instances}
                  </Button>
                  <Button variant="quiet" size="sm" onClick={() => setEditing(item)}>
                    {he.catalog.edit}
                  </Button>
                  <Button variant="quiet" size="sm" onClick={() => setRemoving(item)}>
                    {he.catalog.remove}
                  </Button>
                </div>
              </li>
            );
          })}
        </ul>

        <div className="hidden sm:block">
        <TableScroll flow>
          <table className="row-hover w-full">
            <thead>
              <tr>
                <Th>{he.catalog.name}</Th>
                <Th>{he.catalog.category}</Th>
                <Th numeric>{he.catalog.serialized}</Th>
                <Th numeric>{he.catalog.authorized}</Th>
                <Th numeric>{he.catalog.yamahQty}</Th>
                <Th numeric>{he.catalog.repairQty}</Th>
                <Th numeric>{he.catalog.onHand}</Th>
                <Th numeric>{he.catalog.issued}</Th>
                <Th numeric>{he.catalog.inSummary}</Th>
                <Th />
              </tr>
            </thead>
            <tbody>
              {rows.map((item) => (
                <tr key={item.id} className={item.isActive ? undefined : 'opacity-50'}>
                  <Td className="font-semibold">
                    {item.name}
                    {!item.isActive && (
                      <Tag>
                        <span className="mx-1">{he.catalog.deactivated}</span>
                      </Tag>
                    )}
                  </Td>
                  <Td>
                    <CategoryTag category={item.category} />
                  </Td>
                  <Td numeric>
                    {item.isSerialized ? (
                      <Tag tone="brass">{he.common.yes}</Tag>
                    ) : (
                      <span className="text-graphite">{he.common.no}</span>
                    )}
                  </Td>
                  <Td numeric>
                    <button
                      onClick={() => setViewingInstances(item)}
                      className="font-semibold text-field-dark hover:underline"
                    >
                      {item.authorizedQty}
                    </button>
                  </Td>
                  <Td numeric>{item.yamahQty}</Td>
                  <Td numeric>
                    {item.repairQty}
                    <RepairSerialsLine item={item} compact />
                  </Td>
                  <Td numeric className="font-semibold">
                    {item.authorizedQty - item.yamahQty - item.repairQty}
                  </Td>
                  <Td numeric className="text-field-dark">
                    {issuedByName.get(item.name) ?? 0}
                  </Td>
                  <Td numeric>
                    <SummaryToggle item={item} />
                  </Td>
                  <Td>
                    <div className="flex gap-1">
                      <Button variant="quiet" size="sm" onClick={() => setViewingInstances(item)}>
                        {he.catalog.instances}
                      </Button>
                      <Button variant="quiet" size="sm" onClick={() => setEditing(item)}>
                        {he.catalog.edit}
                      </Button>
                      <Button variant="quiet" size="sm" onClick={() => setRemoving(item)}>
                        {he.catalog.remove}
                      </Button>
                    </div>
                  </Td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableScroll>
        </div>
      </Panel>

      {adding && <ItemDialog onClose={() => setAdding(false)} />}
      {editing && (
        <ItemDialog
          item={editing}
          onClose={() => setEditing(null)}
          onManageInstances={() => {
            setViewingInstances(editing);
            setEditing(null);
          }}
        />
      )}
      {removing && <RemoveDialog item={removing} onClose={() => setRemoving(null)} />}
      {viewingInstances && (
        <InstancesDialog item={viewingInstances} onClose={() => setViewingInstances(null)} />
      )}
    </div>
  );
}

/**
 * Every מסד registered under one item, with who currently holds it. This is
 * the only place that lists them individually — the catalog row above only
 * ever shows a count, which is easy to confirm but gives no way to check a
 * specific serial was actually recorded.
 */
function InstancesDialog({ item, onClose }: { item: Item; onClose: () => void }) {
  const { data, isLoading } = useItemQuery(item.id);

  return (
    <Modal onClose={onClose} className="flex max-h-[85dvh] w-full max-w-lg flex-col overflow-hidden">
        <header className="flex shrink-0 items-center justify-between gap-3 border-b border-rule bg-card px-4 py-3">
          <h2 className="text-lead font-semibold">{he.catalog.instancesTitle(item.name)}</h2>
          <Button variant="quiet" size="sm" onClick={onClose}>
            {he.common.close}
          </Button>
        </header>
        <div className="scroll-slim min-h-0 flex-1 overflow-y-auto">
          {isLoading ? (
            <Spinner />
          ) : !data || data.instances.length === 0 ? (
            <p className="px-4 py-6 text-center text-graphite">{he.catalog.noInstances}</p>
          ) : (
            <>
            {/* Phone: a card per serial. Five columns with a status menu and a remove link in each cannot fit
                a phone, and made every control a tiny target. */}
            <ul className="divide-y divide-rule sm:hidden">
              {data.instances.map((inst) => {
                const holder = inst.signatures[0]?.soldier;
                return (
                  <li key={inst.id} className="space-y-2 px-4 py-3">
                    <div className="flex items-center justify-between gap-2">
                      <Serial value={inst.serial} />
                      <RemoveInstanceButton instanceId={inst.id} serial={inst.serial} held={!!holder} />
                    </div>
                    {inst.inStock === false && <NotInStock instanceId={inst.id} serial={inst.serial} />}
                    {inst.status === 'IN_REPAIR' && <ReplaceRepairedButton item={item} oldSerial={inst.serial} />}
                    <InstanceStatusSelect instance={inst} held={!!holder} />
                    <div className="text-meta">
                      {holder ? (
                        `${holder.firstName} ${holder.lastName}`
                      ) : (
                        <span className="text-graphite">{he.catalog.instanceInArmory}</span>
                      )}
                    </div>
                    {inst.notes && <div className="text-meta text-graphite">{inst.notes}</div>}
                  </li>
                );
              })}
            </ul>

            <div className="hidden sm:block">
            <TableScroll>
              <table className="row-hover w-full">
                <thead>
                  <tr>
                    <Th>{he.signatures.serial}</Th>
                    <Th>{he.catalog.instanceStatus}</Th>
                    <Th>{he.catalog.instanceHolder}</Th>
                    <Th>{he.intake.notes}</Th>
                    <Th />
                  </tr>
                </thead>
                <tbody>
                  {data.instances.map((inst) => {
                    const holder = inst.signatures[0]?.soldier;
                    return (
                      <tr key={inst.id}>
                        <Td>
                          <Serial value={inst.serial} />
                          {inst.inStock === false && <NotInStock instanceId={inst.id} serial={inst.serial} />}
                        </Td>
                        <Td>
                          <InstanceStatusSelect instance={inst} held={!!holder} />
                        </Td>
                        <Td>
                          {holder ? (
                            `${holder.firstName} ${holder.lastName}`
                          ) : (
                            <span className="text-graphite">{he.catalog.instanceInArmory}</span>
                          )}
                        </Td>
                        <Td className="text-meta text-graphite">{inst.notes ?? ''}</Td>
                        <Td numeric>
                          {inst.status === 'IN_REPAIR' && (
                            <span className="me-3">
                              <ReplaceRepairedButton item={item} oldSerial={inst.serial} />
                            </span>
                          )}
                          <RemoveInstanceButton
                            instanceId={inst.id}
                            serial={inst.serial}
                            held={!!holder}
                          />
                        </Td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </TableScroll>
            </div>
            </>
          )}
        </div>
        <AddInstanceForm item={item} />
    </Modal>
  );
}

/** A מסד a soldier holds that מצבה does not count, with the one tap that counts it. */
function NotInStock({ instanceId, serial }: { instanceId: string; serial: string }) {
  const [setStock, { isLoading }] = useSetInstanceStockMutation();
  const toast = useToast();
  async function add(): Promise<void> {
    const result = await setStock({ instanceId, inStock: true });
    if (result.data) toast.success({ title: he.catalog.addedToStock(serial) });
    else toast.error({ title: he.toast.failed, detail: apiErrorMessage(result.error) ?? undefined });
  }
  return (
    <span className="mt-1 flex flex-wrap items-center gap-2">
      <Tag tone="brass">{he.catalog.notInStock}</Tag>
      <Button variant="quiet" size="sm" onClick={() => void add()} disabled={isLoading}>
        {he.catalog.addToStock}
      </Button>
    </span>
  );
}

/**
 * Changes one מסד's status in place — OK, FAULTY, DISABLED, or IN_REPAIR
 * (sent out to be fixed, so it should stop counting toward בפועל the same
 * way a held signature already does). Disabled while the מסד is signed out:
 * the backend rejects that too, but disabling the control here means the
 * operator sees why immediately instead of via a toast after picking it.
 */
function InstanceStatusSelect({
  instance,
  held,
}: {
  instance: ItemInstanceWithHolder;
  held: boolean;
}) {
  const [setStatus, { isLoading }] = useSetInstanceStatusMutation();
  const toast = useToast();

  async function change(status: string): Promise<void> {
    if (!status || status === instance.status) return;
    const result = await setStatus({ instanceId: instance.id, status: status as typeof instance.status });
    if (result.data) {
      toast.success({
        title: he.catalog.statusChanged(instance.serial, he.instanceStatus[result.data.status]),
      });
    } else {
      toast.error({ title: he.toast.failed, detail: apiErrorMessage(result.error) ?? undefined });
    }
  }

  if (held) {
    return <Tag tone="oxide">{he.instanceStatus[instance.status]}</Tag>;
  }

  return (
    <Select
      value={instance.status}
      onChange={(v) => v && change(v)}
      disabled={isLoading}
      options={(['OK', 'FAULTY', 'IN_REPAIR', 'DISABLED'] as const).map((s) => ({
        value: s,
        label: he.instanceStatus[s],
      }))}
    />
  );
}

/**
 * Adds stock by hand — a soldier handed back something off-book, or a מסד
 * missed the intake sheet. The serial is always optional here, even for an
 * item the catalog marks as דורש מסד: when it's left blank this just adds
 * to the count, same as קליטת ימ"ח's bulk rows.
 */
function AddInstanceForm({ item }: { item: Item }) {
  const [serial, setSerial] = useState('');
  const [quantity, setQuantity] = useState('1');
  const [submit, { isLoading, error }] = useSubmitIntakeMutation();
  const toast = useToast();

  async function add(): Promise<void> {
    const trimmed = serial.trim();
    const result = await submit({
      rows: trimmed
        ? [{ itemId: item.id, kind: 'serial', serial: trimmed }]
        : [{ itemId: item.id, kind: 'bulk', quantity: Number(quantity) || 1 }],
    });
    if (result.data) {
      toast.success({
        title: he.catalog.instanceAdded,
        detail: trimmed ? trimmed : he.catalog.quantityAdded(Number(quantity) || 1),
      });
      setSerial('');
      setQuantity('1');
    } else {
      toast.error({ title: he.toast.failed, detail: apiErrorMessage(result.error) ?? undefined });
    }
  }

  return (
    <div className="shrink-0 border-t border-rule bg-card px-4 py-3">
      <p className="mb-2 text-meta font-semibold text-ink-soft">{he.catalog.addInstance}</p>
      <div className="flex flex-wrap items-end gap-2">
        <label className="block w-full sm:w-auto">
          <span className="mb-1 block text-micro text-graphite">{he.catalog.optionalSerial}</span>
          <input
            value={serial}
            onChange={(e) => setSerial(e.target.value)}
            placeholder={he.catalog.optionalSerialPlaceholder}
            className="serial h-11 w-full rounded-ctl border-2 border-brass bg-brass-wash px-2.5 text-meta sm:h-9 sm:w-40"
          />
        </label>
        {!serial.trim() && (
          <label className="block">
            <span className="mb-1 block text-micro text-graphite">{he.catalog.quantity}</span>
            <input
              type="number"
              min={1}
              value={quantity}
              onChange={(e) => setQuantity(e.target.value)}
              className="serial h-11 w-24 rounded-ctl border border-rule-strong bg-card-raised px-2.5 text-center text-meta sm:h-9 sm:w-20"
            />
          </label>
        )}
        <Button size="sm" onClick={() => void add()} disabled={isLoading}>
          {he.catalog.addInstance}
        </Button>
      </div>
      {apiErrorMessage(error) && (
        <p className="mt-1.5 text-micro text-oxide">{apiErrorMessage(error)}</p>
      )}
    </div>
  );
}

/**
 * A unit that went to repair and came back as a different one because it could not be fixed. One dialog for
 * a serialized item (from its מסדים) and a bulk one (from its repair list).
 */
function ReplaceRepairedButton({ item, oldSerial }: { item: Item; oldSerial: string }) {
  const [open, setOpen] = useState(false);
  const [newSerial, setNewSerial] = useState('');
  const [notes, setNotes] = useState('');
  const [replace, { isLoading, error }] = useReplaceRepairedMutation();
  const toast = useToast();

  async function submit(): Promise<void> {
    const result = await replace({ itemId: item.id, oldSerial, newSerial: newSerial.trim(), notes: notes.trim() || undefined });
    if (result.data) {
      toast.success({ title: he.catalog.replaced(oldSerial, newSerial.trim()) });
      setOpen(false);
      setNewSerial('');
      setNotes('');
    }
  }

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="inline-flex min-h-10 items-center text-meta font-semibold text-field hover:underline"
      >
        {he.catalog.replaceRepaired}
      </button>
      {open && (
        <Dialog title={he.catalog.replaceRepairedTitle(oldSerial)} onClose={() => setOpen(false)}>
          <p className="text-meta text-graphite">{he.catalog.replaceRepairedHint}</p>
          <TextField label={he.catalog.replaceNewSerial} value={newSerial} onChange={setNewSerial} required maxLength={60} />
          <TextField label={he.catalog.replaceNotes} value={notes} onChange={setNotes} maxLength={300} />
          {apiErrorMessage(error) && (
            <p className="rounded-ctl bg-oxide-wash px-3 py-2 text-meta text-oxide">{apiErrorMessage(error)}</p>
          )}
          <div className="flex gap-2">
            <Button onClick={() => void submit()} disabled={isLoading || !newSerial.trim()}>
              {he.catalog.replaceConfirm}
            </Button>
            <Button variant="quiet" onClick={() => setOpen(false)}>
              {he.common.cancel}
            </Button>
          </div>
        </Dialog>
      )}
    </>
  );
}

/**
 * A held מסד can never be removed here — the return flow is the only way a
 * signature closes, so the button is disabled with an explanation instead of
 * firing a request that the backend would reject anyway.
 */
function RemoveInstanceButton({
  instanceId,
  serial,
  held,
}: {
  instanceId: string;
  serial: string;
  held: boolean;
}) {
  const [confirming, setConfirming] = useState(false);
  const [remove, { isLoading, error }] = useRemoveInstanceMutation();
  const toast = useToast();

  async function handleRemove(): Promise<void> {
    const result = await remove(instanceId);
    if (result.data) {
      setConfirming(false);
    } else {
      toast.error({ title: he.toast.failed, detail: apiErrorMessage(result.error) ?? undefined });
    }
  }

  if (held) {
    return <span className="text-meta text-graphite">{he.catalog.cannotRemoveInstance}</span>;
  }

  return (
    <>
      <button
        onClick={() => setConfirming(true)}
        className="inline-flex min-h-10 items-center text-meta font-semibold text-oxide hover:underline"
      >
        {he.catalog.removeInstance}
      </button>
      {confirming && (
        <Dialog title={he.catalog.removeInstanceTitle(serial)} onClose={() => setConfirming(false)}>
          <p className="text-ink-soft">{he.catalog.removeInstanceConfirm}</p>
          {apiErrorMessage(error) && (
            <p className="rounded-ctl bg-oxide-wash px-3 py-2 text-meta text-oxide">
              {apiErrorMessage(error)}
            </p>
          )}
          <div className="flex gap-2">
            <Button variant="danger" onClick={() => void handleRemove()} disabled={isLoading}>
              {he.catalog.removeInstance}
            </Button>
            <Button variant="quiet" onClick={() => setConfirming(false)}>
              {he.common.cancel}
            </Button>
          </div>
        </Dialog>
      )}
    </>
  );
}

function Dialog({
  title,
  children,
  onClose,
}: {
  title: string;
  children: React.ReactNode;
  onClose: () => void;
}) {
  return (
    <Modal onClose={onClose}>
        <header className="rounded-t-panel border-b border-rule bg-card px-4 py-3">
          <h2 className="text-lead font-semibold">{title}</h2>
        </header>
        <div className="space-y-3 px-4 py-4">{children}</div>
    </Modal>
  );
}

function ItemDialog({
  item,
  onClose,
  onManageInstances,
}: {
  item?: Item;
  onClose: () => void;
  onManageInstances?: () => void;
}) {
  const [name, setName] = useState(item?.name ?? '');
  const [category, setCategory] = useState<ItemCategory>(item?.category ?? 'WEAPON');
  const [isSerialized, setIsSerialized] = useState(item?.isSerialized ?? true);
  const [inSummary, setInSummary] = useState(item?.inSummary ?? true);
  const [ifsunAllowed, setIfsunAllowed] = useState(item?.ifsunAllowed ?? IFSUN_DEFAULT_CATEGORIES.includes('WEAPON'));
  // A new item follows its category until the admin decides; an existing one keeps what it has.
  const [ifsunTouched, setIfsunTouched] = useState(!!item);
  const [authorizedQty, setAuthorizedQty] = useState(String(item?.authorizedQty ?? 0));
  const [yamahQty, setYamahQty] = useState(String(item?.yamahQty ?? 0));
  const [repairQty, setRepairQty] = useState(String(item?.repairQty ?? 0));
  const [repairSerials, setRepairSerials] = useState<string[]>(item?.repairSerials ?? []);
  const [aliases, setAliases] = useState((item?.aliases ?? []).join(', '));

  const [create, createState] = useCreateItemMutation();
  const [update, updateState] = useUpdateItemMutation();
  const toast = useToast();
  const isSaving = createState.isLoading || updateState.isLoading;
  const message = apiErrorMessage(createState.error ?? updateState.error);

  // An existing serial item's number is sent only when it was changed here, so a form left open cannot put back an old one.
  const serialStock = isSerialized && !!item;
  const matsevaUnchanged = serialStock && Number(authorizedQty) === item.authorizedQty;

  async function submit(): Promise<void> {
    const payload = {
      name: name.trim(),
      category,
      isSerialized,
      inSummary,
      ifsunAllowed,
      authorizedQty: Number(authorizedQty) || 0,
      yamahQty: Number(yamahQty) || 0,
      // A serialized item's repair list is its מסדים marked בתיקון (derived), so nothing is sent for it.
      ...(isSerialized ? {} : { repairQty: Number(repairQty) || 0, repairSerials }),
      aliases: aliases
        .split(',')
        .map((a) => a.trim())
        .filter(Boolean),
    };
    const { authorizedQty: typed, ...rest } = payload;
    const result = item
      ? await update({ id: item.id, ...rest, ...(matsevaUnchanged ? {} : { authorizedQty: typed }) })
      : await create(payload);
    if (result.data) {
      toast.success({
        title: item ? he.toast.itemUpdated : he.toast.itemCreated,
        detail: payload.name,
      });
      onClose();
    } else {
      toast.error({ title: he.toast.failed, detail: apiErrorMessage(result.error) ?? undefined });
    }
  }

  return (
    <Dialog
      title={item ? he.catalog.editTitle(item.name) : he.catalog.addTitle}
      onClose={onClose}
    >
      <TextField label={he.catalog.name} value={name} onChange={setName} autoFocus required />
      <Select
        label={he.catalog.category}
        value={category}
        onChange={(v) => {
          if (!v) return;
          setCategory(v as ItemCategory);
          if (!ifsunTouched) setIfsunAllowed(IFSUN_DEFAULT_CATEGORIES.includes(v as ItemCategory));
        }}
        options={CATEGORIES.map((c) => ({ value: c, label: he.categories[c] }))}
      />
      {category === 'KIT' ? (
        <p className="rounded-ctl bg-card px-3 py-2 text-meta text-ink-soft">{he.catalog.kitHint}</p>
      ) : (
        <>
      <CheckRow
        label={he.catalog.serialized}
        hint={he.catalog.serializedHint}
        checked={isSerialized}
        onChange={setIsSerialized}
      />
      <CheckRow
        label={he.catalog.inSummary}
        hint={he.catalog.inSummaryHint}
        checked={inSummary}
        onChange={setInSummary}
      />
      <CheckRow
        label={he.catalog.ifsunAllowed}
        hint={he.catalog.ifsunAllowedHint}
        checked={ifsunAllowed}
        onChange={(v) => {
          setIfsunTouched(true);
          setIfsunAllowed(v);
        }}
      />
      <div className="space-y-1">
        <TextField
          label={he.catalog.authorized}
          value={authorizedQty}
          onChange={setAuthorizedQty}
          type="number"
          required
          hint={serialStock ? he.catalog.authorizedSerialHint : undefined}
        />
        {serialStock && onManageInstances && (
          <button type="button" onClick={onManageInstances} className="min-h-11 text-meta font-semibold text-field-dark hover:underline">
            {he.catalog.manageInstances}
          </button>
        )}
      </div>
      <TextField
        label={he.catalog.yamahQty}
        value={yamahQty}
        onChange={setYamahQty}
        type="number"
        required
      />
      {isSerialized ? (
        item && (
          <div className="rounded-ctl border border-rule bg-card px-3 py-2">
            <span className="block text-meta text-graphite">{he.catalog.repairQty}</span>
            <div className="mt-1 flex items-center justify-between gap-2">
              <span className="font-semibold">{he.catalog.repairDerived(item.repairQty)}</span>
              {onManageInstances && (
                <button onClick={onManageInstances} className="text-meta font-semibold text-field-dark hover:underline">
                  {he.catalog.manageInstances}
                </button>
              )}
            </div>
            <RepairSerialsLine item={item} />
          </div>
        )
      ) : (
        <>
          <TextField
            label={he.catalog.repairQty}
            value={repairQty}
            onChange={setRepairQty}
            type="number"
            required
          />
          <RepairSerialsEditor serials={repairSerials} onChange={setRepairSerials} units={Number(repairQty) || 0} />
        </>
      )}
        </>
      )}
      <TextField
        label={he.catalog.aliases}
        value={aliases}
        onChange={setAliases}
        hint={he.catalog.aliasesHint}
      />

      {message && (
        <p role="alert" className="rounded-ctl bg-oxide-wash px-3 py-2 text-meta text-oxide">
          {message}
        </p>
      )}

      <div className="flex gap-2">
        <Button onClick={() => void submit()} disabled={isSaving || !name.trim()}>
          {isSaving ? he.common.saving : he.common.save}
        </Button>
        <Button variant="quiet" onClick={onClose}>
          {he.common.cancel}
        </Button>
      </div>
    </Dialog>
  );
}

/**
 * Deletion is checked before it is offered: the dialog asks the API what is
 * blocking and says so plainly, rather than letting the operator press delete
 * and handing back a failure.
 */
function RemoveDialog({ item, onClose }: { item: Item; onClose: () => void }) {
  const [check, setCheck] = useState<DeletionCheck | null>(null);
  const [runCheck, { isFetching }] = useLazyDeletionCheckQuery();
  const [remove, removeState] = useDeleteItemMutation();
  const [update, updateState] = useUpdateItemMutation();
  const toast = useToast();

  useEffect(() => {
    void runCheck(item.id).then((r) => {
      if (r.data) setCheck(r.data);
    });
  }, [item.id, runCheck]);

  async function confirmDelete(): Promise<void> {
    const result = await remove(item.id);
    if (result.data) {
      toast.success({ title: he.toast.itemRemoved, detail: item.name });
      onClose();
    } else {
      toast.error({ title: he.toast.failed, detail: apiErrorMessage(result.error) ?? undefined });
    }
  }

  async function deactivate(): Promise<void> {
    const result = await update({ id: item.id, isActive: false });
    if (result.data) {
      toast.success({ title: he.toast.itemDeactivated, detail: item.name });
      onClose();
    } else {
      toast.error({ title: he.toast.failed, detail: apiErrorMessage(result.error) ?? undefined });
    }
  }

  const message = apiErrorMessage(removeState.error ?? updateState.error);

  return (
    <Dialog title={he.catalog.removeTitle(item.name)} onClose={onClose}>
      {isFetching || !check ? (
        <Spinner />
      ) : check.canDelete ? (
        <>
          <p className="text-ink-soft">{he.catalog.removeConfirm}</p>
          <div className="flex gap-2">
            <Button variant="danger" onClick={() => void confirmDelete()} disabled={removeState.isLoading}>
              {he.catalog.remove}
            </Button>
            <Button variant="quiet" onClick={onClose}>
              {he.common.cancel}
            </Button>
          </div>
        </>
      ) : (
        <>
          <div className="rounded-ctl bg-oxide-wash px-3 py-2">
            <p className="font-semibold text-oxide">{he.catalog.cannotRemove}</p>
            <ul className="mt-1 list-inside list-disc text-meta text-ink-soft">
              {check.reasons.map((r) => (
                <li key={r}>{r}</li>
              ))}
            </ul>
          </div>
          <p className="text-meta text-graphite">{he.catalog.cannotRemoveHint}</p>
          <div className="flex gap-2">
            {item.isActive && (
              <Button onClick={() => void deactivate()} disabled={updateState.isLoading}>
                {he.catalog.deactivate}
              </Button>
            )}
            <Button variant="quiet" onClick={onClose}>
              {he.common.close}
            </Button>
          </div>
        </>
      )}
      {message && (
        <p role="alert" className="rounded-ctl bg-oxide-wash px-3 py-2 text-meta text-oxide">
          {message}
        </p>
      )}
    </Dialog>
  );
}

/** A labelled checkbox with an explanation, which these two flags both need. */
function CheckRow({
  label,
  hint,
  checked,
  onChange,
}: {
  label: string;
  hint: string;
  checked: boolean;
  onChange: (value: boolean) => void;
}) {
  return (
    <Checkbox
      checked={checked}
      onChange={onChange}
      label={label}
      hint={hint}
      className="rounded-ctl border border-rule bg-card px-3 py-2"
    />
  );
}

/**
 * Clears an item out of מסכם straight from the table.
 *
 * Deciding which items to count is a pass down the whole list, so it would be
 * tedious through the edit dialog one item at a time.
 */
function SummaryToggle({ item }: { item: Item }) {
  const [update, { isLoading }] = useUpdateItemMutation();
  const toast = useToast();

  async function toggle(inSummary: boolean): Promise<void> {
    const result = await update({ id: item.id, inSummary });
    if ('data' in result && result.data) {
      // Worth announcing because the effect is elsewhere: the item appears in
      // or disappears from מסכם and the count sheet, neither of which is on
      // screen when the box is ticked.
      toast.success({
        title: he.toast.summaryChanged,
        detail: inSummary
          ? he.catalog.nowInSummary(item.name)
          : he.catalog.nowOutOfSummary(item.name),
      });
    } else if ('error' in result) {
      toast.error({ title: he.toast.failed, detail: apiErrorMessage(result.error) ?? undefined });
    }
  }

  // The label is the tap target: a bare 13px checkbox is nearly impossible to hit with a thumb. On a phone
  // it also says what it is; on a desktop the checkbox sits alone in its column, as before.
  return (
    <Checkbox
      checked={item.inSummary}
      disabled={isLoading}
      ariaLabel={`${he.catalog.inSummary} — ${item.name}`}
      onChange={(next) => void toggle(next)}
      label={<span className="font-normal text-ink-soft sm:hidden">{he.catalog.inSummary}</span>}
      className="sm:min-h-0"
    />
  );
}

/** The מסדים of what is in repair, under the count. Nothing is drawn when there are none to show. */
function RepairSerialsLine({ item, compact = false }: { item: Item; compact?: boolean }) {
  if (item.repairSerials.length === 0) return null;
  // A bulk unit's repair list sits right here, so this is where one that came back as another is recorded.
  if (!item.isSerialized) {
    return (
      <div className="space-y-0.5">
        <div className="serial text-micro text-graphite">{he.catalog.inRepairSerials(item.repairSerials.join(', '))}</div>
        <div className="flex flex-wrap gap-x-3">
          {item.repairSerials.map((serial) => (
            <span key={serial} className="inline-flex items-center gap-1 text-micro">
              <span className="serial">{serial}</span>
              <ReplaceRepairedButton item={item} oldSerial={serial} />
            </span>
          ))}
        </div>
      </div>
    );
  }
  return (
    <div className={`serial text-micro text-graphite ${compact ? 'mt-0.5 font-normal' : ''}`} title={item.repairSerials.join(', ')}>
      {he.catalog.inRepairSerials(item.repairSerials.join(', '))}
    </div>
  );
}

/**
 * The מסדים of the bulk units in repair, kept beside the typed count. A unit may have no מסד, so the list can
 * be shorter than the count but never longer — adding stops at the count.
 */
export function RepairSerialsEditor({
  serials,
  onChange,
  units,
}: {
  serials: string[];
  onChange: (next: string[]) => void;
  units: number;
}) {
  const [draft, setDraft] = useState('');
  const full = serials.length >= units;
  const typed = draft.trim();
  const duplicate = serials.some((s) => s.toLowerCase() === typed.toLowerCase());

  function add(): void {
    if (!typed || full || duplicate) return;
    onChange([...serials, typed]);
    setDraft('');
  }

  return (
    <div className="space-y-2">
      <span className="block text-meta font-semibold text-ink-soft">{he.catalog.repairSerials}</span>
      {serials.length > 0 && (
        <ul className="flex flex-wrap gap-1.5">
          {serials.map((serial) => (
            <li key={serial} className="serial inline-flex items-center gap-1 rounded-ctl border border-rule bg-card px-2 py-1 text-meta">
              {serial}
              <button
                type="button"
                onClick={() => onChange(serials.filter((s) => s !== serial))}
                className="text-graphite hover:text-oxide"
              >
                <span aria-hidden="true">✕</span>
                <span className="sr-only">{he.catalog.removeRepairSerial(serial)}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      <div className="flex gap-2">
        <input
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              add();
            }
          }}
          placeholder={he.catalog.repairSerialPlaceholder}
          maxLength={60}
          disabled={full}
          className="h-11 w-full rounded-ctl border border-rule-strong bg-card-raised px-3 text-[16px] sm:text-body placeholder:text-graphite shadow-inset-field focus:outline-none focus-visible:ring-2 focus-visible:ring-field/40 disabled:opacity-50"
        />
        <Button variant="quiet" onClick={add} disabled={full || !typed || duplicate}>
          {he.catalog.addRepairSerial}
        </Button>
      </div>
      <p className="text-meta text-graphite">
        {duplicate && typed ? he.catalog.repairSerialDuplicate : full && units > 0 ? he.catalog.repairLimitReached : he.catalog.repairSerialsHint(serials.length, units)}
      </p>
    </div>
  );
}
