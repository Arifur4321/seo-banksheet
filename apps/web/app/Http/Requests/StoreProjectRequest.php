<?php

namespace App\Http\Requests;

use App\Models\Project;
use App\Support\Url;
use Illuminate\Foundation\Http\FormRequest;
use Illuminate\Validation\Rule;

class StoreProjectRequest extends FormRequest
{
    public function authorize(): bool
    {
        return $this->user()?->can('create', Project::class) ?? false;
    }

    protected function prepareForValidation(): void
    {
        // Validate the normalized value so "BankSheet.PRO/" and
        // "https://banksheet.pro" cannot both be stored as separate projects.
        $normalized = Url::normalizeOrigin((string) $this->input('site_url'));

        $this->merge([
            'site_url' => $normalized,
            'host' => Url::host($normalized) ?? '',
        ]);
    }

    public function rules(): array
    {
        return [
            'name' => ['required', 'string', 'max:255'],
            'site_url' => ['required', 'string', 'max:512', 'url:http,https'],
            'host' => [
                'required', 'string', 'max:255',
                Rule::unique('projects', 'host')
                    ->where('organization_id', $this->user()->organization_id)
                    ->whereNull('deleted_at'),
            ],
        ];
    }

    /** The unique rule fires on `host`; explain it in terms of the site. */
    public function messages(): array
    {
        return [
            'host.unique' => __('That site is already a project in this organization.'),
            'host.required' => __('Enter a full site address, for example https://example.com'),
            'site_url.url' => __('Enter a full site address, for example https://example.com'),
        ];
    }

    /** Surface host errors on the field the user actually typed into. */
    public function attributes(): array
    {
        return ['host' => __('site address')];
    }
}
