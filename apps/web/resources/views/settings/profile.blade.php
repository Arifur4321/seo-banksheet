<x-layouts.app :title="__('Profile settings')">
    <x-slot:header>
        <h1 class="text-2xl font-semibold">{{ __('Settings') }}</h1>
        <p class="mt-1 text-sm text-stone-500">{{ __('Your account and security.') }}</p>
    </x-slot:header>

    <div class="grid max-w-3xl gap-6">
        <section class="rounded-3xl bg-white p-6 shadow-sm ring-1 ring-stone-200" aria-labelledby="profile-heading">
            <h2 id="profile-heading" class="text-lg font-semibold">{{ __('Profile') }}</h2>
            <form method="POST" action="{{ route('profile.update') }}" class="mt-5 space-y-4">
                @csrf @method('PATCH')
                <x-field name="name" :label="__('Name')" :value="$user->name" required autocomplete="name" />
                <x-field name="email" type="email" :label="__('Email')" :value="$user->email" required autocomplete="email"
                         :hint="__('Changing this requires verifying the new address again.')" />
                @unless ($user->hasVerifiedEmail())
                    <p class="rounded-xl bg-amber-50 px-4 py-3 text-sm text-amber-900">{{ __('This address is not verified yet.') }}</p>
                @endunless
                <button type="submit" class="rounded-full bg-emerald-600 px-5 py-3 text-sm font-semibold text-white hover:bg-emerald-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600">{{ __('Save profile') }}</button>
            </form>
        </section>

        <section class="rounded-3xl bg-white p-6 shadow-sm ring-1 ring-stone-200" aria-labelledby="password-heading">
            <h2 id="password-heading" class="text-lg font-semibold">{{ __('Password') }}</h2>
            <form method="POST" action="{{ route('password.change') }}" class="mt-5 space-y-4">
                @csrf @method('PUT')
                <x-field name="current_password" type="password" :label="__('Current password')" required autocomplete="current-password" />
                <x-field name="password" type="password" :label="__('New password')" required autocomplete="new-password" />
                <x-field name="password_confirmation" type="password" :label="__('Confirm new password')" required autocomplete="new-password" />
                <button type="submit" class="rounded-full bg-emerald-600 px-5 py-3 text-sm font-semibold text-white hover:bg-emerald-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600">{{ __('Update password') }}</button>
            </form>
        </section>

        <section class="rounded-3xl border border-rose-200 bg-white p-6 shadow-sm" aria-labelledby="delete-heading">
            <h2 id="delete-heading" class="text-lg font-semibold text-rose-800">{{ __('Delete account') }}</h2>
            <p class="mt-1 text-sm text-stone-600">
                {{ __('This permanently removes your account. If you are the only member, your organization and its projects go with it. This cannot be undone.') }}
            </p>
            <form method="POST" action="{{ route('profile.destroy') }}" class="mt-5 space-y-4"
                  onsubmit="return confirm('{{ __('Permanently delete your account?') }}');">
                @csrf @method('DELETE')
                <x-field name="password" type="password" :label="__('Confirm with your password')" required autocomplete="current-password" />
                <button type="submit" class="rounded-full bg-rose-600 px-5 py-3 text-sm font-semibold text-white hover:bg-rose-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-rose-600">{{ __('Delete my account') }}</button>
            </form>
        </section>
    </div>
</x-layouts.app>
