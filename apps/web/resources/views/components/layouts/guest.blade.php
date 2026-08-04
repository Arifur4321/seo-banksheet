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
    <div class="flex min-h-full flex-col items-center justify-center px-4 py-12">
        <a href="{{ route('home') }}" class="mb-8 flex items-center gap-2 rounded-lg focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600">
            <span class="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-600 text-sm font-bold text-white">BS</span>
            <span class="text-lg font-semibold">{{ __('BankSheet SEO') }}</span>
        </a>
        <main id="main" class="w-full max-w-md rounded-3xl bg-white p-8 shadow-sm ring-1 ring-stone-200">
            <x-alerts />
            {{ $slot }}
        </main>
        <p class="mt-8 text-xs text-stone-500">{{ __('Part of the BankSheet Pro family.') }}</p>
    </div>
</body>
</html>
