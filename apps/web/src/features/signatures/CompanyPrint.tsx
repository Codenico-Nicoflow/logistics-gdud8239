import { Panel, Spinner } from '../../components/ui';
import { he } from '../../i18n/he';
import { useIssueFormsCompanySummaryQuery } from '../../lib/api';

const t = he.documents.companyPrint;

/**
 * The company's whole stack of 1008s as one printable document (one form per page): for the printed file the company
 * keeps. Follows the company chosen in the filter above it, and says how many forms it holds before it is opened.
 */
export function CompanyPrint({ company }: { company: string }) {
  const summary = useIssueFormsCompanySummaryQuery(company, { skip: company === '' });
  if (company === '') return <p className="px-1 text-meta text-graphite">{t.hint}</p>;
  const data = summary.data;
  return (
    <Panel>
      <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
        {summary.isLoading || !data ? (
          <Spinner />
        ) : (
          <>
            <div className="min-w-0 space-y-0.5">
              <p className="font-semibold">{data.forms > 0 ? t.count(data.forms) : t.none}</p>
              {data.forms > 0 && <p className="text-meta text-graphite">{t.latestNote}</p>}
              {data.withoutForm > 0 && <p className="text-meta text-brass">{t.withoutForm(data.withoutForm)}</p>}
            </div>
            {data.forms > 0 && (
              <a
                href={`/api/issue-forms/company-print?company=${encodeURIComponent(company)}`}
                target="_blank"
                rel="noreferrer"
                className="inline-flex min-h-11 items-center rounded-ctl bg-field px-4 text-body font-semibold text-white transition-colors hover:bg-field-bright"
              >
                {t.action}
              </a>
            )}
          </>
        )}
      </div>
    </Panel>
  );
}
