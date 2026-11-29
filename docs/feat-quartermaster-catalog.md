# אפסנאות, step 2: catalog, stock, קליטה and גריעה

Builds on step 1 (`docs/feat-quartermaster-flags-module.md`). Adds אפסנאות's own tables and the first screen: the
catalog with its stock. Nothing is issued to a soldier yet (step 3).

## Data

Two tables, kept apart from the armory's `items` and `movements` on purpose. Both have `battalion_id` with the usual
default, foreign key and row-level-security policy.

- `qm_items`: `name` (unique per battalion), `unit_of_measure`, `show_in_grid` (whether the item gets a column in the
  soldiers-by-equipment grid; a table or a kettle does not), `stock_qty`, `is_active`. Items are deactivated, never deleted.
- `qm_movements`: append-only, enforced by a trigger like `movements`. Kinds `OPENING`, `INTAKE`, `WRITE_OFF`, each
  with a quantity, an optional reason, and snapshots of the item's name and the actor's name.
  Database checks: quantity > 0, and a write-off always has a reason.

## מצבה is derived, never typed

`stock_qty` is recalculated from the movements by `syncStockQty` inside the transaction that writes one (the same
idea as `syncAuthorizedQty` in the armory), and `stockFrom` is the single place the arithmetic lives. A write-off
locks the item row first, so two clerks cannot both pass the "enough in stock" check, and it can never take the stock
below zero (a database check backs this). A test confirms `stock_qty` equals the sum of the history.

## API (`/quartermaster`)

Gated three ways, each doing one job: `@RequireModule('quartermaster')` (the battalion has it on),
`@RequireDomain('quartermaster')` (this logistics user was given it), and `@Roles`. `@Roles` rather than the permission
matrix on purpose: access here is the account's own flags, not an editable role table.

| Route | Who |
|---|---|
| `GET items`, `GET movements` | admin, logistics with אפסנאות |
| `POST items`, `PATCH items/:id` | admin |
| `POST items/:id/intake`, `POST items/:id/write-off` | admin, logistics with אפסנאות |

## Screen

A new rail entry **אפסנאות** (only for those who have it, and only while the module is on) with one tab for now,
**קטלוג ומלאי**. A card per item on a phone and a table on a desk, drawn from the same pieces. Search by name;
admin also adds, edits and shows deactivated items. קליטה, גריעה (reason required, cannot exceed the stock) and a
per-item history open as dialogs. A changed stock figure pops once and rows rise in one after another; both respect
reduced motion. A guide topic covers the screen.

## Not here

Holdings, ניפוק and the signed form (step 3), the soldiers grid and רס"פים (step 4), ספירה (step 5), the Excel
import (step 6), the armory hooks (step 7).
