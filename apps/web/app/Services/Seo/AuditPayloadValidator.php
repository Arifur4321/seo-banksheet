<?php

namespace App\Services\Seo;

use InvalidArgumentException;

/**
 * The server-side half of the "no page content is uploaded" promise.
 *
 * The extension is built to send scores and rule outcomes only. This class
 * assumes that is not enough, because a promise enforced only on the client is
 * enforced by whoever controls the client — and the client is a downloadable
 * file on someone else's computer.
 *
 * So the rule here is an **allow-list**: every key in the payload, at every
 * depth, must appear below. An unknown key is refused rather than ignored,
 * which means a future extension that started uploading evidence would get a
 * loud 422 instead of quietly succeeding. Ignoring unknown keys would have been
 * easier and would have made the guarantee worthless.
 */
class AuditPayloadValidator
{
    /** @var array<string, array<int, string>> */
    private const ALLOWED = [
        '' => ['url', 'analyzed_at', 'schema_version', 'ruleset_version', 'scoring_version', 'score', 'rules', 'project_id'],
        'score' => ['overall', 'categories', 'counts', 'status_counts', 'total_rules'],
        'score.categories.*' => ['category', 'score', 'passed', 'failed', 'not_applicable', 'not_checked', 'evaluated', 'weight', 'applicable'],
        'score.counts' => ['critical', 'warning', 'opportunity', 'passed', 'informational'],
        'score.status_counts' => ['failed', 'passed', 'not_applicable', 'not_checked'],
        'rules.*' => ['id', 'category', 'severity', 'status'],
    ];

    /**
     * Walk the payload and reject anything outside the allow-list.
     *
     * @param  array<mixed>  $payload
     *
     * @throws InvalidArgumentException naming the first offending path
     */
    public function assertMinimal(array $payload): void
    {
        $this->walk($payload, '');
    }

    /** @param  array<mixed>  $node */
    private function walk(array $node, string $path): void
    {
        $allowed = self::ALLOWED[$path] ?? null;

        if ($allowed === null) {
            // A container we do not describe cannot be validated, so it cannot
            // be accepted. Reaching here means the allow-list needs a
            // deliberate edit — which is exactly the review moment we want.
            throw new InvalidArgumentException(sprintf('Unexpected nested data at "%s".', $path === '' ? 'root' : $path));
        }

        foreach ($node as $key => $value) {
            if (is_int($key)) {
                throw new InvalidArgumentException(sprintf('Unexpected list at "%s".', $path === '' ? 'root' : $path));
            }

            if (! in_array($key, $allowed, true)) {
                throw new InvalidArgumentException(sprintf(
                    'Field "%s" is not permitted. Saved audits carry scores and rule outcomes only — never page content.',
                    $path === '' ? $key : $path.'.'.$key,
                ));
            }

            $childPath = $path === '' ? $key : $path.'.'.$key;

            if (! is_array($value)) {
                continue;
            }

            // A list: validate each element against the "<path>.*" shape.
            if (array_is_list($value)) {
                foreach ($value as $index => $item) {
                    if (is_array($item)) {
                        $this->walk($item, $childPath.'.*');
                    } elseif (! is_scalar($item) && $item !== null) {
                        throw new InvalidArgumentException(sprintf('Unexpected value at "%s.%d".', $childPath, $index));
                    }
                }

                continue;
            }

            $this->walk($value, $childPath);
        }
    }

    /**
     * Keys that would carry page content, listed for the error message and for
     * the test that proves each one is refused. Not used for matching — the
     * allow-list above already refuses everything not named there — but kept so
     * the intent is greppable and testable.
     *
     * @return array<int, string>
     */
    public static function forbiddenExamples(): array
    {
        return [
            'evidence', 'explanation', 'recommendation', 'summary', 'raw', 'html',
            'text', 'anchorText', 'title', 'description', 'content', 'snippet',
            'links', 'images', 'structuredData', 'performance', 'findings',
        ];
    }
}
