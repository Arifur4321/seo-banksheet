/**
 * Overall score, category breakdown and finding counts.
 *
 * The number is presented with its caveat attached rather than in isolation:
 * a bare "73/100" invites the reader to treat it as a ranking prediction, which
 * it is not and cannot be.
 */
import type { Score } from '@/audit/types/audit';
import { categoryLabel } from '@/audit/scoring/weights';
import { scoreBand } from '@/audit/scoring/score';

interface ScorePanelProps {
    readonly score: Score;
}

export function ScorePanel({ score }: ScorePanelProps): React.JSX.Element {
    const band = scoreBand(score.overall);

    return (
        <section className="card" aria-labelledby="score-heading">
            <h2 className="card__title" id="score-heading">
                Overall score
            </h2>

            <div className="score">
                <div
                    className={`score__dial score__dial--${band}`}
                    role="img"
                    aria-label={`Overall score ${score.overall} out of 100`}
                >
                    <span aria-hidden="true">{score.overall}</span>
                </div>

                <div className="score__meta">
                    <p className="muted">{score.explanation}</p>
                </div>
            </div>

            <p className="finding-counts muted" style={{ marginTop: '10px' }}>
                {score.counts.critical} critical · {score.counts.warning} warning ·{' '}
                {score.counts.opportunity} opportunity · {score.counts.passed} passed ·{' '}
                {score.statusCounts.not_checked} not checked · {score.statusCounts.not_applicable} not applicable ·{' '}
                {score.totalRules} checks run
            </p>

            <h3 className="finding__label">Category scores</h3>
            <ul className="categories">
                {score.categories.map((category) => (
                    <li className="category" key={category.category}>
                        <span>{categoryLabel(category.category)}</span>
                        {category.applicable ? (
                            <span className="category__value">{category.score}/100</span>
                        ) : (
                            <span className="category__value category__value--skipped">not scored</span>
                        )}
                        <div
                            className="category__meter"
                            role="img"
                            aria-label={category.summary}
                            title={category.summary}
                        >
                            <div
                                className="category__fill"
                                style={{ width: `${category.applicable ? category.score : 0}%` }}
                            />
                        </div>
                    </li>
                ))}
            </ul>

            <p className="muted" style={{ marginTop: '12px' }}>
                {score.caveat}
            </p>
        </section>
    );
}
