<x-layouts.app :title="$project->name">
    <x-slot:header>
        <div class="flex flex-wrap items-start justify-between gap-4">
            <div class="min-w-0">
                <h1 class="text-2xl font-semibold">{{ $project->name }}</h1>
                <p class="mt-1 truncate text-sm text-stone-500">{{ $project->site_url }}</p>
            </div>
            <div class="flex flex-wrap items-center gap-3">
                <x-badge :status="$project->is_verified ? 'verified' : 'pending'" />
                @can('update', $project)
                    <a href="{{ route('projects.edit', $project) }}" class="rounded-full border border-stone-300 px-4 py-2 text-sm font-semibold text-stone-700 hover:bg-stone-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600">{{ __('Edit') }}</a>
                @endcan
                @can('delete', $project)
                    <form method="POST" action="{{ route('projects.destroy', $project) }}"
                          onsubmit="return confirm('{{ __('Archive this project? Its history is kept.') }}');">
                        @csrf @method('DELETE')
                        <button type="submit" class="rounded-full border border-rose-300 px-4 py-2 text-sm font-semibold text-rose-700 hover:bg-rose-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-rose-600">{{ __('Archive') }}</button>
                    </form>
                @endcan
            </div>
        </div>
    </x-slot:header>

    <section class="rounded-3xl bg-white shadow-sm ring-1 ring-stone-200" aria-labelledby="verification-heading">
        <div class="border-b border-stone-200 px-6 py-4">
            <h2 id="verification-heading" class="text-lg font-semibold">{{ __('Ownership verification') }}</h2>
            <p class="mt-1 text-sm text-stone-500">
                {{ __('Instant audits work on any page you open. Verification unlocks scheduled crawling, Search Console and long-term monitoring.') }}
            </p>
        </div>

        <div class="space-y-4 p-6">
            @forelse ($project->verifications as $verification)
                <article class="rounded-2xl border border-stone-200 p-5">
                    <div class="flex flex-wrap items-center justify-between gap-3">
                        <h3 class="font-semibold">{{ Str::headline($verification->method) }}</h3>
                        <x-badge :status="$verification->status" />
                    </div>
                    <dl class="mt-4 space-y-2 text-sm">
                        <div>
                            <dt class="text-stone-500">{{ __('Publish this value') }}</dt>
                            <dd class="mt-1 break-all rounded-xl bg-stone-100 px-4 py-3 font-mono text-xs">{{ $verification->expectedValue() }}</dd>
                        </div>
                        <div>
                            <dt class="text-stone-500">{{ __('Where') }}</dt>
                            <dd class="mt-1 break-all text-stone-700">{{ $verification->expectedLocation() }}</dd>
                        </div>
                    </dl>
                    @if ($verification->last_error)
                        <p class="mt-3 rounded-xl bg-amber-50 px-4 py-2 text-sm text-amber-900">{{ $verification->last_error }}</p>
                    @endif
                    @if ($verification->status !== 'verified')
                        <form method="POST" action="{{ route('projects.verifications.check', [$project, $verification]) }}" class="mt-4">
                            @csrf
                            <button type="submit" class="rounded-full bg-emerald-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-emerald-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600">{{ __('Run verification check') }}</button>
                        </form>
                    @endif
                </article>
            @empty
                <p class="text-sm text-stone-500">{{ __('No verification started yet. Choose a method below.') }}</p>
            @endforelse

            <form method="POST" action="{{ route('projects.verifications.store', $project) }}" class="flex flex-wrap items-end gap-3 border-t border-stone-200 pt-5">
                @csrf
                <div>
                    <label for="method" class="block text-sm font-medium text-stone-700">{{ __('Verification method') }}</label>
                    <select id="method" name="method" class="mt-2 rounded-xl border-stone-300 shadow-sm focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/40">
                        @foreach ($availableMethods as $method)
                            <option value="{{ $method }}">{{ Str::headline($method) }}</option>
                        @endforeach
                    </select>
                </div>
                <button type="submit" class="rounded-full border border-stone-300 px-5 py-2.5 text-sm font-semibold text-stone-700 hover:bg-stone-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600">{{ __('Start verification') }}</button>
            </form>

            @unless ($searchConsoleConfigured)
                <p class="text-xs text-stone-500">
                    {{ __('Google Search Console verification appears here once Google credentials are configured on the server.') }}
                </p>
            @endunless
        </div>
    </section>
</x-layouts.app>
