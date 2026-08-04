/**
 * The findings list: severity filters, category navigation, search, and one
 * expandable card per finding.
 *
 * Every value rendered here is page-derived and therefore untrusted. It is
 * rendered as text through JSX only — `dangerouslySetInnerHTML` appears nowhere
 * in this codebase — so a page whose title is `<img src=x onerror=alert(1)>`
 * displays those characters and cannot execute.
 */
import { useMemo, useState } from 'react';
import type { AuditFinding, CategoryId, Severity } from '@/audit/types/audit';
import { categoryLabel, severityLabel } from '@/audit/scoring/weights';
import { CATEGORY_ORDER } from '@/audit/scoring/score';

export type SeverityFilter = Severity | 'all';

interface FindingListProps {
    readonly findings: readonly AuditFinding[];
    readonly onCopy: (finding: AuditFinding) => void;
    readonly copiedRuleId: string | null;
}

const SEVERITY_FILTERS: readonly { readonly value: SeverityFilter; readonly label: string }[] = [
    { value: 'all', label: 'All' },
    { value: 'critical', label: 'Critical' },
    { value: 'warning', label: 'Warning' },
    { value: 'opportunity', label: 'Opportunity' },
    { value: 'passed', label: 'Passed' },
    { value: 'informational', label: 'Informational' },
];

function matchesSearch(finding: AuditFinding, term: string): boolean {
    if (term === '') {
        return true;
    }

    const haystack = [
        finding.ruleId,
        finding.summary,
        finding.explanation,
        finding.recommendation?.summary ?? '',
        ...finding.evidence.map((item) => `${item.label} ${item.value}`),
    ]
        .join(' ')
        .toLowerCase();

    return haystack.includes(term.toLowerCase());
}

export function FindingList({ findings, onCopy, copiedRuleId }: FindingListProps): React.JSX.Element {
    const [severity, setSeverity] = useState<SeverityFilter>('all');
    const [category, setCategory] = useState<CategoryId | 'all'>('all');
    const [search, setSearch] = useState('');

    const visible = useMemo(
        () =>
            findings.filter(
                (finding) =>
                    (severity === 'all' || finding.severity === severity) &&
                    (category === 'all' || finding.category === category) &&
                    matchesSearch(finding, search.trim()),
            ),
        [findings, severity, category, search],
    );

    const severityCount = (value: SeverityFilter): number =>
        value === 'all' ? findings.length : findings.filter((finding) => finding.severity === value).length;

    const categoryCount = (value: CategoryId): number =>
        findings.filter((finding) => finding.category === value).length;

    return (
        <section className="card" aria-labelledby="findings-heading">
            <h2 className="card__title" id="findings-heading">
                Findings
            </h2>

            <fieldset style={{ border: 0, padding: 0, margin: '0 0 10px' }}>
                <legend className="finding__label" style={{ padding: 0 }}>
                    Filter by severity
                </legend>
                <ul className="chips">
                    {SEVERITY_FILTERS.map((filter) => (
                        <li key={filter.value}>
                            <button
                                type="button"
                                className={`chip chip--${filter.value}`}
                                aria-pressed={severity === filter.value}
                                onClick={() => setSeverity(filter.value)}
                            >
                                {filter.label} ({severityCount(filter.value)})
                            </button>
                        </li>
                    ))}
                </ul>
            </fieldset>

            <fieldset style={{ border: 0, padding: 0, margin: '0 0 10px' }}>
                <legend className="finding__label" style={{ padding: 0 }}>
                    Filter by category
                </legend>
                <ul className="chips">
                    <li>
                        <button
                            type="button"
                            className="chip"
                            aria-pressed={category === 'all'}
                            onClick={() => setCategory('all')}
                        >
                            All ({findings.length})
                        </button>
                    </li>
                    {CATEGORY_ORDER.filter((value) => categoryCount(value) > 0).map((value) => (
                        <li key={value}>
                            <button
                                type="button"
                                className="chip"
                                aria-pressed={category === value}
                                onClick={() => setCategory(value)}
                            >
                                {categoryLabel(value)} ({categoryCount(value)})
                            </button>
                        </li>
                    ))}
                </ul>
            </fieldset>

            <label className="finding__label" htmlFor="finding-search">
                Search findings
            </label>
            <input
                id="finding-search"
                className="search"
                type="search"
                value={search}
                placeholder="Search rules, evidence and fixes"
                onChange={(event) => setSearch(event.target.value)}
            />

            <p className="status-line" role="status" style={{ margin: '10px 0' }}>
                Showing {visible.length} of {findings.length} checks
            </p>

            {visible.length === 0 ? (
                <p className="muted">
                    No check matches these filters. Clear the search box or choose a different severity.
                </p>
            ) : (
                <div className="findings">
                    {visible.map((finding) => (
                        <details className={`finding finding--${finding.severity}`} key={finding.ruleId}>
                            <summary className="finding__summary">
                                <span className={`badge badge--${finding.severity}`}>
                                    {finding.status === 'not_checked'
                                        ? 'Not checked'
                                        : finding.status === 'not_applicable'
                                          ? 'N/A'
                                          : severityLabel(finding.severity)}
                                </span>
                                <span>{finding.summary}</span>
                            </summary>

                            <div className="finding__body">
                                <p>{finding.explanation}</p>

                                {finding.evidence.length > 0 && (
                                    <>
                                        <h3 className="finding__label">Evidence from this page</h3>
                                        <div className="evidence">
                                            {finding.evidence.map((item, index) => (
                                                <div className="evidence__row" key={`${finding.ruleId}-ev-${index}`}>
                                                    <p className="evidence__key">{item.label || '—'}</p>
                                                    <p className="evidence__value">{item.value}</p>
                                                </div>
                                            ))}
                                        </div>
                                    </>
                                )}

                                {finding.recommendation && (
                                    <>
                                        <h3 className="finding__label">Recommended fix</h3>
                                        <div className="fix">
                                            <p>{finding.recommendation.summary}</p>
                                            {finding.recommendation.detail && <p>{finding.recommendation.detail}</p>}
                                            {finding.recommendation.reference && (
                                                <p>
                                                    <a
                                                        href={finding.recommendation.reference}
                                                        target="_blank"
                                                        rel="noopener noreferrer"
                                                    >
                                                        Documentation
                                                    </a>
                                                </p>
                                            )}
                                            <button
                                                type="button"
                                                className="button button--secondary button--small"
                                                onClick={() => onCopy(finding)}
                                            >
                                                {copiedRuleId === finding.ruleId ? 'Copied' : 'Copy recommendation'}
                                            </button>
                                        </div>
                                    </>
                                )}

                                <p className="rule-id" style={{ marginTop: '10px' }}>
                                    {finding.ruleId} · {categoryLabel(finding.category)} · status: {finding.status} ·
                                    score impact: −{finding.scoreImpact}
                                </p>
                            </div>
                        </details>
                    ))}
                </div>
            )}
        </section>
    );
}
