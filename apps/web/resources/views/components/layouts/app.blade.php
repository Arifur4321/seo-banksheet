@php
    $user = auth()->user();
    $nav = [
        ['route' => 'dashboard', 'label' => __('Dashboard')],
        ['route' => 'projects.index', 'label' => __('Projects')],
        ['route' => 'team.index', 'label' => __('Team')],
        ['route' => 'usage', 'label' => __('Usage & plan')],
    ];
@endphp
<!doctype html>
<html lang="{{ str_replace('_', '-', app()->getLocale()) }}" class="h-full">
<head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <meta name="csrf-token" content="{{ csrf_token() }}">
    <meta name="robots" content="noindex, nofollow">
    <title>{{ $title ?? __('BankSheet SEO') }}</title>
    @vite(['resources/css/app.css'])
</head>
<body class="h-full bg-stone-100 text-stone-900 antialiased">
<a href="#main" class="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-4 focus:z-50 focus:rounded-full focus:bg-emerald-600 focus:px-4 focus:py-2 focus:text-white">{{ __('Skip to content') }}</a>

<div class="min-h-full">
    <header class="border-b border-stone-200 bg-white">
        <div class="mx-auto flex max-w-7xl flex-wrap items-center gap-4 px-4 py-3 sm:px-6">
            <a href="{{ route('dashboard') }}" class="flex items-center gap-2 rounded-lg focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600">
                <span class="flex h-8 w-8 items-center justify-center rounded-lg bg-emerald-600 text-xs font-bold text-white">BS</span>
                <span class="font-semibold">{{ __('BankSheet SEO') }}</span>
            </a>

            <nav aria-label="{{ __('Main') }}" class="order-3 -mx-1 w-full overflow-x-auto sm:order-none sm:w-auto">
                <ul class="flex items-center gap-1">
                    @foreach ($nav as $item)
                        @php $active = request()->routeIs($item['route']) || request()->routeIs(str_replace('.index', '.*', $item['route'])); @endphp
                        <li>
                            <a href="{{ route($item['route']) }}"
                               @if ($active) aria-current="page" @endif
                               class="block whitespace-nowrap rounded-full px-3 py-2 text-sm font-medium focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 {{ $active ? 'bg-emerald-50 text-emerald-800' : 'text-stone-600 hover:bg-stone-100' }}">
                                {{ $item['label'] }}
                            </a>
                        </li>
                    @endforeach
                </ul>
            </nav>

            <div class="ml-auto flex items-center gap-3">
                <span class="hidden text-sm text-stone-500 sm:inline">{{ $user?->organization?->name }}</span>
                <a href="{{ route('profile.edit') }}" class="rounded-full px-3 py-2 text-sm font-medium text-stone-600 hover:bg-stone-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600">{{ __('Settings') }}</a>
                <form method="POST" action="{{ route('logout') }}">
                    @csrf
                    <button type="submit" class="rounded-full border border-stone-300 px-3 py-2 text-sm font-semibold text-stone-700 hover:bg-stone-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600">{{ __('Sign out') }}</button>
                </form>
            </div>
        </div>
    </header>

    <main id="main" class="mx-auto max-w-7xl px-4 py-8 sm:px-6">
        @isset($header)
            <div class="mb-6">{{ $header }}</div>
        @endisset
        <x-alerts />
        {{ $slot }}
    </main>
</div>
</body>
</html>
