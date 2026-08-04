<x-layouts.guest :title="__('Create your BankSheet SEO account')">
    <h1 class="text-xl font-semibold">{{ __('Create your account') }}</h1>
    <p class="mt-1 text-sm text-stone-500">{{ __('Free plan, no card required.') }}</p>

    <form method="POST" action="{{ route('register') }}" class="mt-6 space-y-4">
        @csrf
        <x-field name="name" :label="__('Your name')" required autocomplete="name" />
        <x-field name="email" type="email" :label="__('Email')" required autocomplete="email" />
        <x-field name="organization_name" :label="__('Workspace name')" :hint="__('Optional. Defaults to your name.')" />
        <x-field name="password" type="password" :label="__('Password')" required autocomplete="new-password" />
        <x-field name="password_confirmation" type="password" :label="__('Confirm password')" required autocomplete="new-password" />

        <button type="submit" class="w-full rounded-full bg-emerald-600 px-5 py-3 text-sm font-semibold text-white transition hover:bg-emerald-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 focus-visible:ring-offset-2">
            {{ __('Create account') }}
        </button>
    </form>

    <p class="mt-6 text-sm text-stone-600">
        {{ __('Already have an account?') }}
        <a href="{{ route('login') }}" class="font-semibold text-emerald-700 underline focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600">{{ __('Sign in') }}</a>
    </p>
</x-layouts.guest>
