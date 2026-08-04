<x-layouts.app :title="__('Projects')">
    <x-slot:header>
        <div class="flex flex-wrap items-center justify-between gap-4">
            <div>
                <h1 class="text-2xl font-semibold">{{ __('Projects') }}</h1>
                <p class="mt-1 text-sm text-stone-500">{{ __('Sites you monitor.') }}</p>
            </div>
            <a href="{{ route('projects.create') }}" class="rounded-full bg-emerald-600 px-5 py-3 text-sm font-semibold text-white hover:bg-emerald-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600">{{ __('Add a site') }}</a>
        </div>
    </x-slot:header>

    <form method="GET" action="{{ route('projects.index') }}" class="mb-5 flex flex-wrap items-end gap-3" role="search">
        <div class="min-w-56 flex-1">
            <label for="q" class="block text-sm font-medium text-stone-700">{{ __('Search') }}</label>
            <input id="q" name="q" type="search" value="{{ $q }}" placeholder="{{ __('Name or domain') }}"
                   class="mt-2 block w-full rounded-xl border-stone-300 shadow-sm focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/40">
        </div>
        <div>
            <label for="status" class="block text-sm font-medium text-stone-700">{{ __('Status') }}</label>
            <select id="status" name="status" class="mt-2 rounded-xl border-stone-300 shadow-sm focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/40">
                <option value="">{{ __('All') }}</option>
                <option value="verified" @selected($status === 'verified')>{{ __('Verified') }}</option>
                <option value="unverified" @selected($status === 'unverified')>{{ __('Unverified') }}</option>
            </select>
        </div>
        <button type="submit" class="rounded-full border border-stone-300 px-5 py-2.5 text-sm font-semibold text-stone-700 hover:bg-stone-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600">{{ __('Apply') }}</button>
        @if ($q !== '' || $status !== '')
            <a href="{{ route('projects.index') }}" class="text-sm font-semibold text-stone-600 underline">{{ __('Clear') }}</a>
        @endif
    </form>

    @if ($projects->isEmpty())
        <x-empty-state :title="__('No projects found')" :description="__('Adjust your filters, or add the first site you want to monitor.')">
            <a href="{{ route('projects.create') }}" class="rounded-full bg-emerald-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-emerald-700">{{ __('Add a site') }}</a>
        </x-empty-state>
    @else
        <div class="overflow-hidden rounded-3xl bg-white shadow-sm ring-1 ring-stone-200">
            <table class="min-w-full divide-y divide-stone-200 text-sm">
                <caption class="sr-only">{{ __('Projects in this organization') }}</caption>
                <thead class="bg-stone-50 text-left text-stone-500">
                    <tr>
                        <th scope="col" class="px-6 py-3 font-medium">{{ __('Name') }}</th>
                        <th scope="col" class="px-6 py-3 font-medium">{{ __('Site') }}</th>
                        <th scope="col" class="px-6 py-3 font-medium">{{ __('Status') }}</th>
                        <th scope="col" class="px-6 py-3 font-medium">{{ __('Added') }}</th>
                        <th scope="col" class="px-6 py-3"><span class="sr-only">{{ __('Actions') }}</span></th>
                    </tr>
                </thead>
                <tbody class="divide-y divide-stone-200">
                    @foreach ($projects as $project)
                        <tr>
                            <td class="px-6 py-4 font-medium">{{ $project->name }}</td>
                            <td class="px-6 py-4 text-stone-600">{{ $project->site_url }}</td>
                            <td class="px-6 py-4"><x-badge :status="$project->is_verified ? 'verified' : 'pending'" /></td>
                            <td class="px-6 py-4 text-stone-600">{{ $project->created_at->format('d/m/Y') }}</td>
                            <td class="px-6 py-4 text-right">
                                <a href="{{ route('projects.show', $project) }}" class="rounded-full border border-stone-300 px-4 py-2 text-xs font-semibold text-stone-700 hover:bg-stone-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600">{{ __('Open') }}</a>
                            </td>
                        </tr>
                    @endforeach
                </tbody>
            </table>
            <div class="border-t border-stone-200 px-6 py-4">{{ $projects->links() }}</div>
        </div>
    @endif
</x-layouts.app>
