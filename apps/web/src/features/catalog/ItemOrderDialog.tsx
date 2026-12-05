import { useState } from 'react';
import { useItemsAllQuery, useReorderItemsMutation } from '../../lib/api';
import { apiErrorMessage, Button, CategoryDot, Modal, Spinner, Tag } from '../../components/ui';
import { useToast } from '../../components/toast';
import { he } from '../../i18n/he';
import type { Item } from '../../lib/types';

const t = he.catalog.order;

/** The list with `id` taken out and put back at `index` (an index into the list without it). */
export function moved(ids: string[], id: string, index: number): string[] {
  const rest = ids.filter((x) => x !== id);
  rest.splice(Math.max(0, Math.min(index, rest.length)), 0, id);
  return rest;
}

/**
 * Arranges the order items appear in everywhere. On a phone, dragging a long list is fiddly, so the main gesture is
 * "pick this one up, put it down there"; the arrows move one step. Nothing is saved until "שמירת הסדר".
 */
export function ItemOrderDialog({ onClose }: { onClose: () => void }) {
  const toast = useToast();
  const { data, isLoading } = useItemsAllQuery();
  const [save, saving] = useReorderItemsMutation();
  // null until the person changes something: until then the server's order is shown as it is.
  const [draft, setDraft] = useState<string[] | null>(null);
  const [carrying, setCarrying] = useState<string | null>(null);
  const [askReset, setAskReset] = useState(false);

  const byId = new Map((data ?? []).map((i) => [i.id, i]));
  const ids = draft ?? (data ?? []).map((i) => i.id);
  const items = ids.flatMap((id) => (byId.get(id) ? [byId.get(id) as Item] : []));
  const dirty = draft !== null;

  const change = (next: string[]): void => setDraft(next);
  const step = (id: string, by: -1 | 1): void => {
    const at = ids.indexOf(id);
    const to = at + by;
    if (to < 0 || to >= ids.length) return;
    change(moved(ids, id, to));
  };
  const place = (index: number): void => {
    if (carrying) change(moved(ids, carrying, index));
    setCarrying(null);
  };

  async function submit(): Promise<void> {
    const res = await save({ ids });
    if ('error' in res) return void toast.error({ title: he.toast.failed, detail: apiErrorMessage(res.error) ?? undefined });
    toast.success({ title: t.saved });
    onClose();
  }

  async function reset(): Promise<void> {
    const res = await save({ reset: true });
    if ('error' in res) return void toast.error({ title: he.toast.failed, detail: apiErrorMessage(res.error) ?? undefined });
    toast.success({ title: t.resetDone });
    setDraft(null);
    setAskReset(false);
  }

  const slot = (index: number) =>
    carrying ? (
      <div key={`slot-${index}`} className="px-3">
        <button type="button" onClick={() => place(index)} className="my-0.5 flex min-h-10 w-full touch-manipulation items-center justify-center rounded-ctl border-2 border-dashed border-field bg-field-wash text-meta font-semibold text-field-dark">
          {t.placeHere}
        </button>
      </div>
    ) : null;

  return (
    <Modal onClose={onClose} className="flex max-h-[92dvh] w-full max-w-lg flex-col">
      <div className="space-y-1 border-b border-rule px-5 py-4">
        <h2 className="text-lead font-semibold">{t.title}</h2>
        <p className="text-meta text-ink-soft">{t.intro}</p>
        {carrying && <p className="rounded-ctl bg-brass-wash px-3 py-1.5 text-meta font-semibold text-brass">{t.moving(byId.get(carrying)?.name ?? '')}</p>}
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto">
        {isLoading ? (
          <Spinner />
        ) : (
          <div className="divide-y divide-rule py-1">
            {items.map((item, index) => {
              // While carrying, a slot is offered before every row except the two that would not move it.
              const slotBefore = carrying && carrying !== item.id && ids[index - 1] !== carrying;
              const rowIndexWithout = ids.filter((x) => x !== carrying).indexOf(item.id);
              return (
                <div key={item.id}>
                  {slotBefore && slot(rowIndexWithout)}
                  <div className={`flex items-center gap-2 px-3 py-1.5 ${carrying === item.id ? 'bg-brass-wash' : ''}`}>
                    <span className="w-7 shrink-0 text-center text-micro tabular-nums text-graphite" aria-label={t.position(index + 1)}>
                      {index + 1}
                    </span>
                    <span className="flex min-w-0 flex-1 items-center gap-2">
                      <CategoryDot category={item.category} />
                      <span className="truncate font-semibold">{item.name}</span>
                      {!item.isActive && <Tag>{t.inactive}</Tag>}
                    </span>
                    <button type="button" aria-label={`${t.up}: ${item.name}`} disabled={index === 0} onClick={() => step(item.id, -1)} className="inline-flex size-11 shrink-0 touch-manipulation items-center justify-center rounded-ctl text-ink-soft hover:bg-card disabled:opacity-30">
                      ▲
                    </button>
                    <button type="button" aria-label={`${t.down}: ${item.name}`} disabled={index === items.length - 1} onClick={() => step(item.id, 1)} className="inline-flex size-11 shrink-0 touch-manipulation items-center justify-center rounded-ctl text-ink-soft hover:bg-card disabled:opacity-30">
                      ▼
                    </button>
                    <Button variant="quiet" size="sm" onClick={() => setCarrying(carrying === item.id ? null : item.id)}>
                      {carrying === item.id ? t.cancelMove : t.move}
                    </Button>
                  </div>
                </div>
              );
            })}
            {carrying && ids[ids.length - 1] !== carrying && slot(ids.filter((x) => x !== carrying).length)}
          </div>
        )}
      </div>

      <div className="space-y-2 border-t border-rule px-5 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
        {askReset && (
          <p role="alert" className="rounded-ctl bg-oxide-wash px-3 py-2 text-meta text-oxide">
            {t.resetAsk}
          </p>
        )}
        <div className="flex flex-wrap items-center gap-2">
          <Button onClick={() => void submit()} disabled={!dirty || saving.isLoading}>
            {saving.isLoading ? t.saving : t.save}
          </Button>
          <Button variant="quiet" onClick={onClose}>
            {he.common.cancel}
          </Button>
          {askReset ? (
            <Button variant="danger" onClick={() => void reset()} disabled={saving.isLoading}>
              {t.confirmReset}
            </Button>
          ) : (
            <Button variant="quiet" onClick={() => setAskReset(true)} disabled={saving.isLoading}>
              {t.reset}
            </Button>
          )}
          {dirty && <span className="text-micro font-semibold text-brass">{t.unsaved}</span>}
        </div>
      </div>
    </Modal>
  );
}
