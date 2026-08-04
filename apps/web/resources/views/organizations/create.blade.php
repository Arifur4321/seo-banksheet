<x-layouts.guest :title="__('Create a workspace')">
    <h1 class="text-xl font-semibold">{{ __('Create a workspace') }}</h1>
    <p class="mt-2 text-sm text-stone-600">{{ __('You are not part of an organization yet. Create one to continue, or ask a teammate to invite you.') }}</p>

    <form method="POST" action="{{ route('organizations.store') }}" class="mt-6 space-y-4">
        @csrf
        <x-field name="name" :label="__('Workspace name')" required />
        <button type="submit" class="w-full rounded-full bg-emerald-600 px-5 py-3 text-sm font-semibold text-white hover:bg-emerald-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600">{{ __('Create workspace') }}</button>
    </form>

    <form method="POST" action="{{ route('logout') }}" class="mt-4">@csrf
        <button type="submit" class="text-sm font-semibold text-stone-600 underline">{{ __('Sign out') }}</button>
    </form>
</x-layouts.guest>
