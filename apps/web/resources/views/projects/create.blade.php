<x-layouts.app :title="__('Add a site')">
    <x-slot:header>
        <h1 class="text-2xl font-semibold">{{ __('Add a site') }}</h1>
        <p class="mt-1 text-sm text-stone-500">{{ __('Enter the site you want to monitor. You can verify ownership next.') }}</p>
    </x-slot:header>

    <form method="POST" action="{{ route('projects.store') }}" class="max-w-xl space-y-5 rounded-3xl bg-white p-6 shadow-sm ring-1 ring-stone-200">
        @csrf
        <x-field name="name" :label="__('Project name')" required :placeholder="__('BankSheet Pro marketing site')" />
        <x-field name="site_url" :label="__('Site address')" required placeholder="https://example.com"
                 :hint="__('The address is normalized and cannot be changed later — a different site is a different project.')" />
        <div class="flex flex-wrap gap-3">
            <button type="submit" class="rounded-full bg-emerald-600 px-5 py-3 text-sm font-semibold text-white hover:bg-emerald-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600">{{ __('Create project') }}</button>
            <a href="{{ route('projects.index') }}" class="rounded-full border border-stone-300 px-5 py-3 text-sm font-semibold text-stone-700 hover:bg-stone-100">{{ __('Cancel') }}</a>
        </div>
    </form>
</x-layouts.app>
