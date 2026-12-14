# Back navigation

The app runs in a browser, often on a phone, so "back" comes from many places: an iPhone or Android edge
swipe, Android's back key, a Mac trackpad swipe, a mouse's back button, Alt+←. All of them fire the same
`popstate`, so the app handles back once, in history, and every platform follows.

Agreed rules (December 2026):

| Where | What back does |
|---|---|
| A multi-step flow (ניפוק, אפסנאות issue, re-issue) | One step back. Past the first step, leaves the screen. |
| After signing | Starts a fresh form. Never reopens the basket of a submitted form. |
| An open dialog | Closes the top dialog. On a confirmation, back is "cancel", never "confirm". |
| חתימות / ערכות details on a phone | Back to the list, with its filters and scroll. |
| Tabs inside a screen | Ignored (the tab is kept in the URL with `replace`). |

Unsaved work is kept as a draft on the device instead of asking "are you sure?". Signatures are never stored.

## Flows: `useFlowSteps` (`apps/web/src/lib/useFlowSteps.ts`)

```ts
const flow = useFlowSteps<Step>('issue', STEPS, initialStep);
flow.step;            // the current step, read from the history entry
flow.go('basket');    // forward: pushes an entry
flow.back('confirm'); // the on-screen back button
flow.finish('done');  // signed: closes the run
flow.restart();       // a fresh run (the "new form" button)
flow.replace('confirm');
```

- The step lives in the history entry's state (`location.state['flow:<name>']`), never in the URL, so a
  signature flow is never deep-linkable. Other state on the entry (a soldier handed over by another screen) is kept.
- `back(to)` is `history.back()` when the entry before belongs to the same run; after a reload or a resumed
  draft there is none, and it moves to `to` in place, so the button never throws the user out of the app.
- Each pass is a run. `finish` closes it (in memory and `sessionStorage`); landing on any entry of a closed run
  jumps to where the run began and starts a fresh one.
- Pages square themselves with the step they land on: back to the soldier search lets go of the soldier, and a
  step that needs a soldier the page no longer has (after a reload) restarts.
- A flow inside a dialog passes `{ fresh: true }`, so an entry left by an earlier opening is not resumed.

New multi-step flows must use this hook rather than a `useState` step.

## Drafts (`apps/web/src/lib/localDraft.ts`)

Per battalion and person, 24 hours, checked with zod on read. ניפוק keeps its own `issueDraft.ts`.
אפסנאות issue and the re-issue dialog keep a draft per soldier, tied to what he held when it was made
(the latest form / his open signatures), so a draft never undoes a later handover.

## Dialogs and the phone menu: `BackCloses` (`apps/web/src/lib/BackCloses.tsx`)

Every `Modal` renders `<BackCloses>` (when inside a router), and so does the phone menu in `Shell.tsx`.

- Opening pushes a history entry marked with the layer's id (`location.state.layers`), merged into the entry's
  live state so a flow's step underneath is kept (`lib/historyState.ts#liveState`: two effects of one render can
  both write the entry, and each must merge into what the other just wrote).
- Back pops it and the layer's `onClose` runs. For every `alertdialog` in the app `onClose` is the cancel, so back
  never confirms anything.
- Closed by its own button, the layer takes its entries back off history (including steps a flow inside it
  pushed), so the next back is not swallowed. It does not when the closing tap also navigated: popping would undo
  that navigation. Several layers closed in one tap pop once, to the lowest point.
- A rail link tapped in the open phone menu uses `replace`, so the screen takes the menu's own entry.
- Steps inside a dialog use `useFlowSteps(..., { fresh: true })` (the add-אפסון picker: soldier → items). Its
  signing step is a dialog on top, so back from it returns to the items, and storing closes everything.

## List/detail and tabs

- `useHistorySelection(key, initial)` (`lib/useHistorySelection.ts`), used by חתימות (soldier) and ערכות (item).
  On a narrow screen (below `lg`, where the detail replaces the list) picking a row pushes an entry, so back
  returns to the list with its search and filters, scrolled to where it was. On a wide screen picking replaces the
  entry. The "back to the list" button is the same back.
- `useUrlTab(param, values, fallback)` (`lib/useUrlTab.ts`): tabs and views inside a screen live in the address
  with `replace` (a reload keeps them; back ignores them). Used by the soldier's tabs on חתימות, the אפסון tabs,
  the מסכם today/history view and the אפסנאות summary's count/history view.

## Checklist for new screens

- Several steps → `useFlowSteps`, never a `useState` step.
- A dialog → `Modal` (it handles back); its `onClose` must be the harmless way out.
- List replaced by detail on a phone → `useHistorySelection`.
- Tabs → `useUrlTab`.
- Typed work that is not sent yet → a draft (`lib/localDraft.ts`); signatures never.
