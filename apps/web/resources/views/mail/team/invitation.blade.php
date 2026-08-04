<x-mail::message>
# {{ __('You have been invited') }}

{{ __(':inviter invited you to join **:organization** on BankSheet SEO as :role.', [
    'inviter' => $inviterName,
    'organization' => $organizationName,
    'role' => $roleLabel,
]) }}

<x-mail::button :url="$acceptUrl">
{{ __('Accept invitation') }}
</x-mail::button>

@isset($expiresAt)
{{ __('This link can be used once and expires on :date.', ['date' => $expiresAt->format('d/m/Y H:i')]) }}
@endisset

{{ __('If you were not expecting this invitation you can ignore this email.') }}

{{ __('Thanks,') }}<br>
{{ config('app.name') }}
</x-mail::message>
