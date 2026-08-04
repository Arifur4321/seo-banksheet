<x-layouts.guest :title="__('Sign in to BankSheet SEO')">
    <h1 class="text-xl font-semibold">{{ __('Sign in') }}</h1>

    <form method="POST" action="{{ route('login') }}" class="mt-6 space-y-4">
        @csrf
        <x-field name="email" type="email" :label="__('Email')" required autocomplete="email" />
        <x-field name="password" type="password" :label="__('Password')" required autocomplete="current-password" />

        <label class="flex items-center gap-2 text-sm text-stone-600">
            <input type="checkbox" name="remember" value="1" class="rounded border-stone-300 text-emerald-600 focus:ring-emerald-500">
            {{ __('Remember me') }}
        </label>

        <button type="submit" class="w-full rounded-full bg-emerald-600 px-5 py-3 text-sm font-semibold text-white transition hover:bg-emerald-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 focus-visible:ring-offset-2">
            {{ __('Sign in') }}
        </button>
    </form>

    <div class="mt-6 flex flex-wrap justify-between gap-3 text-sm text-stone-600">
        <a href="{{ route('password.request') }}" class="font-semibold text-emerald-700 underline">{{ __('Forgot password?') }}</a>
        <a href="{{ route('register') }}" class="font-semibold text-emerald-700 underline">{{ __('Create an account') }}</a>
    </div>
</x-layouts.guest>
