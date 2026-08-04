<x-layouts.app :title="__('Getting started')">
    <x-slot:header>
        <h1 class="text-2xl font-semibold">{{ __('Welcome to BankSheet SEO') }}</h1>
        <p class="mt-1 text-sm text-stone-500">{{ __('Three steps to your first audit.') }}</p>
    </x-slot:header>

    @php
        $steps = [
            ['done' => $emailVerified, 'title' => __('Verify your email'), 'body' => __('Unlocks projects, crawling and reporting.'), 'href' => route('verification.notice'), 'cta' => __('Verify now')],
            ['done' => $hasProject, 'title' => __('Add your first site'), 'body' => __('Point BankSheet SEO at a site you want to improve.'), 'href' => route('projects.create'), 'cta' => __('Add a site')],
            ['done' => $hasVerifiedProject, 'title' => __('Prove you control it'), 'body' => __('Verification unlocks scheduled crawls and Search Console.'), 'href' => route('projects.index'), 'cta' => __('Verify a site')],
        ];
    @endphp

    <ol class="space-y-4">
        @foreach ($steps as $i => $step)
            <li class="flex flex-wrap items-center gap-4 rounded-3xl bg-white p-6 shadow-sm ring-1 ring-stone-200">
                <span aria-hidden="true" class="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-sm font-bold {{ $step['done'] ? 'bg-emerald-600 text-white' : 'bg-stone-100 text-stone-600' }}">
                    {{ $step['done'] ? '✓' : $i + 1 }}
                </span>
                <div class="min-w-0 flex-1">
                    <h2 class="font-semibold">{{ $step['title'] }}</h2>
                    <p class="mt-0.5 text-sm text-stone-500">{{ $step['body'] }}</p>
                </div>
                @unless ($step['done'])
                    <a href="{{ $step['href'] }}" class="rounded-full bg-emerald-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-emerald-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600">{{ $step['cta'] }}</a>
                @else
                    <span class="text-sm font-semibold text-emerald-700">{{ __('Done') }}</span>
                @endunless
            </li>
        @endforeach
    </ol>

    @if ($emailVerified)
        <p class="mt-6"><a href="{{ route('dashboard') }}" class="font-semibold text-emerald-700 underline">{{ __('Go to the dashboard') }}</a></p>
    @endif
</x-layouts.app>
