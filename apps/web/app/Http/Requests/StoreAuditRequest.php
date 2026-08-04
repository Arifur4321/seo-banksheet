<?php

namespace App\Http\Requests;

use Illuminate\Foundation\Http\FormRequest;
use Illuminate\Validation\Rule;

/**
 * Shape validation for a saved audit.
 *
 * This is the first of two gates. It checks that everything required is present
 * and well-formed; `AuditPayloadValidator` then checks that nothing *else* is
 * present. Validation alone would not be enough, because Laravel ignores
 * unknown keys rather than rejecting them — and "ignored" is not the same as
 * "refused" when the guarantee is that page content never arrives.
 */
class StoreAuditRequest extends FormRequest
{
    public function authorize(): bool
    {
        return $this->user()?->organization_id !== null;
    }

    /** @return array<string, mixed> */
    public function rules(): array
    {
        $categories = ['metadata', 'content', 'technical', 'links', 'structured_data', 'performance'];
        $severities = ['critical', 'warning', 'opportunity', 'passed', 'informational'];
        $statuses = ['failed', 'passed', 'not_applicable', 'not_checked'];

        return [
            'url' => ['required', 'string', 'max:2048', 'url:http,https'],
            'analyzed_at' => ['required', 'date'],
            'schema_version' => ['required', 'string', 'max:16'],
            'ruleset_version' => ['required', 'string', 'max:16'],
            'scoring_version' => ['required', 'string', 'max:16'],

            'score' => ['required', 'array'],
            'score.overall' => ['required', 'integer', 'between:0,100'],
            'score.total_rules' => ['required', 'integer', 'between:0,1000'],

            'score.categories' => ['required', 'array', 'max:12'],
            'score.categories.*.category' => ['required', Rule::in($categories)],
            'score.categories.*.score' => ['required', 'integer', 'between:0,100'],
            'score.categories.*.passed' => ['required', 'integer', 'min:0'],
            'score.categories.*.failed' => ['required', 'integer', 'min:0'],
            'score.categories.*.not_applicable' => ['required', 'integer', 'min:0'],
            'score.categories.*.not_checked' => ['required', 'integer', 'min:0'],
            'score.categories.*.evaluated' => ['required', 'integer', 'min:0'],
            'score.categories.*.weight' => ['required', 'numeric', 'between:0,1'],
            'score.categories.*.applicable' => ['required', 'boolean'],

            'score.counts' => ['required', 'array'],
            'score.counts.*' => ['integer', 'min:0'],
            'score.status_counts' => ['required', 'array'],
            'score.status_counts.*' => ['integer', 'min:0'],

            // Bounded: the registry has fewer than 200 rules, and an unbounded
            // array here would be a cheap way to fill the database.
            'rules' => ['required', 'array', 'max:500'],
            'rules.*.id' => ['required', 'string', 'max:80', 'regex:/^[a-z][a-z0-9-]*(\.[a-z0-9-]+)+$/'],
            'rules.*.category' => ['required', Rule::in($categories)],
            'rules.*.severity' => ['required', Rule::in($severities)],
            'rules.*.status' => ['required', Rule::in($statuses)],

            'project_id' => ['sometimes', 'nullable', 'integer'],
        ];
    }

    /** @return array<string, string> */
    public function messages(): array
    {
        return [
            'rules.*.id.regex' => 'Rule ids must look like "meta.title.present".',
            'url.url' => 'Only http and https pages can be saved.',
        ];
    }
}
