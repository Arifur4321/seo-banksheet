<x-layouts.app :title="__('Edit project')">
    <x-slot:header>
        <h1 class="text-2xl font-semibold">{{ __('Edit project') }}</h1>
    </x-slot:header>

    <form method="POST" action="{{ route('projects.update', $project) }}" class="max-w-xl space-y-5 rounded-3xl bg-white p-6 shadow-sm ring-1 ring-stone-200">
        @csrf @method('PATCH')
        <x-field name="name" :label="__('Project name')" :value="$project->name" required />
        <div>
            <span class="block text-sm font-medium text-stone-700">{{ __('Site address') }}</span>
            <p class="mt-2 rounded-xl bg-stone-100 px-4 py-3 text-sm text-stone-600">{{ $project->site_url }}</p>
            <p class="mt-1.5 text-xs text-stone-500">{{ __('Immutable: audits, crawls and verification are bound to this address.') }}</p>
        </div>
        <div class="flex flex-wrap gap-3">
            <button type="submit" class="rounded-full bg-emerald-600 px-5 py-3 text-sm font-semibold text-white hover:bg-emerald-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600">{{ __('Save changes') }}</button>
            <a href="{{ route('projects.show', $project) }}" class="rounded-full border border-stone-300 px-5 py-3 text-sm font-semibold text-stone-700 hover:bg-stone-100">{{ __('Cancel') }}</a>
        </div>
    </form>
</x-layouts.app>
