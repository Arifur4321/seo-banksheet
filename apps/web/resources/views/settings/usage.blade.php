<x-layouts.app :title="__('Usage and plan')">
    <x-slot:header>
        <div class="flex flex-wrap items-center justify-between gap-4">
            <div>
                <h1 class="text-2xl font-semibold">{{ __('Usage and plan') }}</h1>
                <p class="mt-1 text-sm text-stone-500">{{ __('Current period resets on the first of each month.') }}</p>
            </div>
            <span class="rounded-full bg-emerald-50 px-4 py-2 text-sm font-semibold text-emerald-800">{{ $planLabel }}</span>
        </div>
    </x-slot:header>

    <section class="rounded-3xl bg-white shadow-sm ring-1 ring-stone-200" aria-labelledby="limits-heading">
        <div class="border-b border-stone-200 px-6 py-4">
            <h2 id="limits-heading" class="text-lg font-semibold">{{ __('Your limits') }}</h2>
        </div>
        <table class="min-w-full divide-y divide-stone-200 text-sm">
            <caption class="sr-only">{{ __('Plan limits and current usage') }}</caption>
            <thead class="bg-stone-50 text-left text-stone-500">
                <tr>
                    <th scope="col" class="px-6 py-3 font-medium">{{ __('Capability') }}</th>
                    <th scope="col" class="px-6 py-3 font-medium">{{ __('Used') }}</th>
                    <th scope="col" class="px-6 py-3 font-medium">{{ __('Limit') }}</th>
                    <th scope="col" class="px-6 py-3 font-medium">{{ __('Remaining') }}</th>
                </tr>
            </thead>
            <tbody class="divide-y divide-stone-200">
                @foreach ($usage as $key => $row)
                    <tr>
                        <th scope="row" class="px-6 py-4 text-left font-medium">{{ Str::headline($key) }}</th>
                        <td class="px-6 py-4 text-stone-600">{{ $row['used'] }}</td>
                        <td class="px-6 py-4 text-stone-600">{{ $row['limit'] ?? __('Unlimited') }}</td>
                        <td class="px-6 py-4 text-stone-600">{{ $row['remaining'] ?? __('Unlimited') }}</td>
                    </tr>
                @endforeach
            </tbody>
        </table>
    </section>

    <section class="mt-6 rounded-3xl bg-white p-6 shadow-sm ring-1 ring-stone-200" aria-labelledby="features-heading">
        <h2 id="features-heading" class="text-lg font-semibold">{{ __('Included in :plan', ['plan' => $planLabel]) }}</h2>
        <ul class="mt-4 flex flex-wrap gap-2">
            @foreach ($features as $feature)
                <li class="rounded-full bg-stone-100 px-3 py-1 text-xs font-medium text-stone-700">{{ Str::headline($feature) }}</li>
            @endforeach
        </ul>
        <p class="mt-5 text-sm text-stone-500">
            {{ __('Plans and billing are configured server-side. Upgrades become available once Stripe is connected.') }}
        </p>
    </section>
</x-layouts.app>
