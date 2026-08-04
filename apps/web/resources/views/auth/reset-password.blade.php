<x-layouts.guest :title="__('Choose a new password')">
    <h1 class="text-xl font-semibold">{{ __('Choose a new password') }}</h1>

    <form method="POST" action="{{ route('password.update') }}" class="mt-6 space-y-4">
        @csrf
        <input type="hidden" name="token" value="{{ $token }}">
        <x-field name="email" type="email" :label="__('Email')" :value="$email" required autocomplete="email" />
        <x-field name="password" type="password" :label="__('New password')" required autocomplete="new-password" />
        <x-field name="password_confirmation" type="password" :label="__('Confirm new password')" required autocomplete="new-password" />
        <button type="submit" class="w-full rounded-full bg-emerald-600 px-5 py-3 text-sm font-semibold text-white transition hover:bg-emerald-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600">
            {{ __('Reset password') }}
        </button>
    </form>
</x-layouts.guest>
