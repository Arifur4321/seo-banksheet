<x-layouts.guest :title="__('Authorize BankSheet SEO Analyzer')">
    <div class="space-y-6">
        <div class="space-y-2">
            <h1 class="text-xl font-semibold text-stone-900">
                {{ __('Connect :client', ['client' => $client->name]) }}
            </h1>
            <p class="text-sm text-stone-600">
                {{ __('Signed in as :email', ['email' => auth()->user()->email]) }}@if ($organization)
                    · {{ $organization->name }}
                @endif
            </p>
        </div>

        <div class="rounded-2xl bg-stone-50 p-4 ring-1 ring-stone-200">
            <h2 class="text-sm font-semibold text-stone-900">{{ __('This will allow it to:') }}</h2>
            <ul class="mt-3 space-y-3">
                @foreach ($scopes as $scope)
                    <li class="flex gap-3">
                        <span aria-hidden="true" class="mt-1 h-2 w-2 shrink-0 rounded-full bg-emerald-600"></span>
                        <span>
                            <span class="block text-sm font-medium text-stone-900">{{ $scope['label'] }}</span>
                            @if ($scope['detail'])
                                <span class="block text-xs text-stone-600">{{ $scope['detail'] }}</span>
                            @endif
                        </span>
                    </li>
                @endforeach
            </ul>
        </div>

        <div class="rounded-2xl bg-emerald-50 p-4 text-xs text-emerald-900 ring-1 ring-emerald-100">
            <p class="font-semibold">{{ __('Your page content stays on your machine.') }}</p>
            <p class="mt-1">
                {{ __('Saving an audit uploads its scores and which checks passed or failed. Titles, text, links and other page content are never sent — the server refuses them.') }}
            </p>
        </div>

        <form method="POST" action="{{ route('oauth.authorize.approve') }}" class="space-y-3">
            @csrf

            {{-- Carried through the POST so the code is bound to exactly the
                 parameters that were validated when this page was rendered. --}}
            <input type="hidden" name="client_id" value="{{ $query['client_id'] ?? '' }}">
            <input type="hidden" name="redirect_uri" value="{{ $query['redirect_uri'] ?? '' }}">
            <input type="hidden" name="state" value="{{ $query['state'] ?? '' }}">
            <input type="hidden" name="scope" value="{{ $query['scope'] ?? '' }}">
            <input type="hidden" name="code_challenge" value="{{ $query['code_challenge'] ?? '' }}">
            <input type="hidden" name="code_challenge_method" value="{{ $query['code_challenge_method'] ?? '' }}">

            <button type="submit" name="action" value="approve"
                    class="w-full rounded-lg bg-emerald-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-emerald-800 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-700">
                {{ __('Allow access') }}
            </button>

            <button type="submit" name="action" value="deny"
                    class="w-full rounded-lg border border-stone-300 bg-white px-4 py-2.5 text-sm font-semibold text-stone-800 hover:bg-stone-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-700">
                {{ __('Not now') }}
            </button>
        </form>

        <p class="text-xs text-stone-500">
            {{ __('You can disconnect at any time from your profile settings, or by removing the extension.') }}
        </p>
    </div>
</x-layouts.guest>
