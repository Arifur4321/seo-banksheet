<x-layouts.guest :title="$title">
    <div class="space-y-4">
        <h1 class="text-xl font-semibold text-stone-900">{{ $title }}</h1>

        <p class="text-sm text-stone-600">{{ $message }}</p>

        <p class="text-sm text-stone-600">
            Nothing has been shared with the application making this request.
        </p>

        @isset($redirectUri)
            <a href="{{ $redirectUri }}"
               class="inline-flex items-center justify-center rounded-lg border border-stone-300 px-4 py-2 text-sm font-semibold text-stone-800 hover:bg-stone-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-700">
                Return to the application
            </a>
        @endisset

        <p class="text-sm">
            <a href="{{ route('dashboard') }}" class="font-semibold text-emerald-700 hover:text-emerald-800">
                Go to your dashboard
            </a>
        </p>
    </div>
</x-layouts.guest>
