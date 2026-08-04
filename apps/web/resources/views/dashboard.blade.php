<x-layouts.app :title="__('Dashboard')">
    <x-slot:header>
        <div class="flex flex-wrap items-center justify-between gap-4">
            <div>
                <h1 class="text-2xl font-semibold">{{ __('Dashboard') }}</h1>
                <p class="mt-1 text-sm text-stone-500">{{ __('SEO health across :organization.', ['organization' => $organization?->name]) }}</p>
            </div>
            <a href="{{ route('projects.create') }}" class="rounded-full bg-emerald-600 px-5 py-3 text-sm font-semibold text-white transition hover:bg-emerald-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600">{{ __('Add a site') }}</a>
        </div>
    </x-slot:header>

    <div class="grid gap-4 sm:grid-cols-3">
        @foreach ([
            ['label' => __('Projects'), 'value' => $projectCount],
            ['label' => __('Verified sites'), 'value' => $verifiedCount],
            ['label' => __('Plan'), 'value' => $planLabel],
        ] as $stat)
            <div class="rounded-3xl bg-white p-6 shadow-sm ring-1 ring-stone-200">
                <p class="text-sm text-stone-500">{{ $stat['label'] }}</p>
                <p class="mt-2 text-2xl font-semibold">{{ $stat['value'] }}</p>
            </div>
        @endforeach
    </div>

    <div class="mt-6 grid gap-6 lg:grid-cols-[1.3fr_1fr]">
        <section class="rounded-3xl bg-white shadow-sm ring-1 ring-stone-200" aria-labelledby="recent-projects">
            <div class="flex items-center justify-between border-b border-stone-200 px-6 py-4">
                <h2 id="recent-projects" class="text-lg font-semibold">{{ __('Recent projects') }}</h2>
                <a href="{{ route('projects.index') }}" class="text-sm font-semibold text-emerald-700 underline">{{ __('View all') }}</a>
            </div>
            @if ($projects->isEmpty())
                <div class="p-6">
                    <x-empty-state :title="__('No projects yet')" :description="__('Add the first site you want to monitor.')">
                        <a href="{{ route('projects.create') }}" class="rounded-full bg-emerald-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-emerald-700">{{ __('Add a site') }}</a>
                    </x-empty-state>
                </div>
            @else
                <ul class="divide-y divide-stone-200">
                    @foreach ($projects as $project)
                        <li class="flex items-center justify-between gap-4 px-6 py-4">
                            <div class="min-w-0">
                                <a href="{{ route('projects.show', $project) }}" class="font-medium hover:text-emerald-700">{{ $project->name }}</a>
                                <p class="truncate text-sm text-stone-500">{{ $project->site_url }}</p>
                            </div>
                            <x-badge :status="$project->is_verified ? 'verified' : 'pending'" />
                        </li>
                    @endforeach
                </ul>
            @endif
        </section>

        <section class="rounded-3xl bg-white shadow-sm ring-1 ring-stone-200" aria-labelledby="usage-heading">
            <div class="flex items-center justify-between border-b border-stone-200 px-6 py-4">
                <h2 id="usage-heading" class="text-lg font-semibold">{{ __('Usage') }}</h2>
                <a href="{{ route('usage') }}" class="text-sm font-semibold text-emerald-700 underline">{{ __('Details') }}</a>
            </div>
            <dl class="divide-y divide-stone-200">
                @foreach (array_slice($usage, 0, 5, true) as $key => $row)
                    <div class="flex items-center justify-between px-6 py-3 text-sm">
                        <dt class="text-stone-600">{{ Str::headline($key) }}</dt>
                        <dd class="font-medium">{{ $row['used'] }} / {{ $row['limit'] ?? __('unlimited') }}</dd>
                    </div>
                @endforeach
            </dl>
        </section>
    </div>

    @if ($recentActivity->isNotEmpty())
        <section class="mt-6 rounded-3xl bg-white shadow-sm ring-1 ring-stone-200" aria-labelledby="activity-heading">
            <div class="border-b border-stone-200 px-6 py-4">
                <h2 id="activity-heading" class="text-lg font-semibold">{{ __('Recent activity') }}</h2>
            </div>
            <ul class="divide-y divide-stone-200 text-sm">
                @foreach ($recentActivity as $entry)
                    <li class="flex flex-wrap items-center justify-between gap-2 px-6 py-3">
                        <span>{{ Str::headline($entry->action) }}</span>
                        <span class="text-stone-500">{{ $entry->user?->name ?? __('System') }} · {{ $entry->created_at->diffForHumans() }}</span>
                    </li>
                @endforeach
            </ul>
        </section>
    @endif
</x-layouts.app>
