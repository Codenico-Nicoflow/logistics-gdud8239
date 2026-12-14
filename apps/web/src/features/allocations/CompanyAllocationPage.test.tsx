// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { Provider } from 'react-redux';
import { store } from '../../app/store';
import { he } from '../../i18n/he';
import { calls, resetApi, respond } from '../../test/mockApi';
import { CompanyAllocationPage } from './CompanyAllocationPage';

beforeEach(resetApi);
afterEach(cleanup);

describe('CompanyAllocationPage (admin)', () => {
  it('opens on the first company, with no "all companies" choice that would leave the grid blank', async () => {
    respond({
      '/api/companies': {
        status: 200,
        body: [
          { id: 'c1', code: 'A', name: 'פלוגה א', sortOrder: 1, isActive: true },
          { id: 'c2', code: 'B', name: 'פלוגה ב', sortOrder: 2, isActive: true },
        ],
      },
      '/api/service-periods': {
        status: 200,
        body: [{ id: 'p1', name: 'תעסוקה', startsAt: '2026-12-01T00:00:00Z', endsAt: '2026-12-31T00:00:00Z', status: 'ACTIVE' }],
      },
    });
    render(
      <Provider store={store}>
        <CompanyAllocationPage isAdmin />
      </Provider>,
    );
    const picker = (await screen.findByLabelText(he.servicePeriods.chooseCompany)) as HTMLSelectElement;
    expect([...picker.options].map((o) => o.value)).toEqual(['A', 'B']);
    expect(picker.value).toBe('A');
    expect(screen.queryByText(he.servicePeriods.chooseCompanyHint)).toBeNull();
    await waitFor(() => expect(calls.map((c) => c.path).join('\n')).toContain('/api/service-periods/p1/soldier-allocations'));
  });
});
