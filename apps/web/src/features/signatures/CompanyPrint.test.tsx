// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { Provider } from 'react-redux';
import { store } from '../../app/store';
import { he } from '../../i18n/he';
import { resetApi, respond } from '../../test/mockApi';
import { CompanyPrint } from './CompanyPrint';

const t = he.documents.companyPrint;

beforeEach(resetApi);
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function show(company: string, summary: object): void {
  respond({ '/api/issue-forms/company-print/summary': { status: 200, body: summary } });
  render(
    <Provider store={store}>
      <CompanyPrint company={company} />
    </Provider>,
  );
}

describe('print a company\'s 1008s', () => {
  it('asks for a company first', () => {
    show('', { soldiers: 0, forms: 0, withoutForm: 0 });
    expect(screen.getByText(t.hint)).toBeTruthy();
    expect(screen.queryByRole('link')).toBeNull();
  });

  it('says how many forms, notes who is left out, and links to the document of that company', async () => {
    show('A', { soldiers: 5, forms: 4, withoutForm: 1 });
    expect(await screen.findByText(t.count(4))).toBeTruthy();
    expect(screen.getByText(t.withoutForm(1))).toBeTruthy();
    expect(screen.getByRole('link', { name: t.action }).getAttribute('href')).toBe('/api/issue-forms/company-print?company=A');
  });

  it('offers nothing to print when the company has no forms', async () => {
    show('A', { soldiers: 0, forms: 0, withoutForm: 0 });
    expect(await screen.findByText(t.none)).toBeTruthy();
    expect(screen.queryByRole('link')).toBeNull();
  });
});
