<x-layouts.guest :title="__('Reset your password')">
    <h1 class="text-xl font-semibold">{{ __('Reset your password') }}</h1>
    <p class="mt-2 text-sm text-stone-600">{{ __('Enter your email and we will send a reset link.') }}</p>

    <form method="POST" action="{{ route('password.email') }}" class="mt-6 space-y-4">
        @csrf
        <x-field name="email" type="email" :label="__('Email')" required autocomplete="email" />
        <button type="submit" class="w-full rounded-full bg-emerald-600 px-5 py-3 text-sm font-semibold text-white transition hover:bg-emerald-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600">
            {{ __('Email reset link') }}
        </button>
    </form>

    <p class="mt-6 text-sm"><a href="{{ route('login') }}" class="font-semibold text-emerald-700 underline">{{ __('Back to sign in') }}</a></p>
</x-layouts.guest>
