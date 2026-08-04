<x-layouts.guest :title="__('Team invitation')">
    @if ($state === 'invalid')
        <h1 class="text-xl font-semibold">{{ __('This invitation is no longer valid') }}</h1>
        <p class="mt-2 text-sm text-stone-600">{{ __('It may have expired, been revoked, or already been used. Ask for a new one.') }}</p>
        <a href="{{ route('login') }}" class="mt-6 inline-block font-semibold text-emerald-700 underline">{{ __('Go to sign in') }}</a>

    @elseif ($state === 'already_member')
        <h1 class="text-xl font-semibold">{{ __('You are already a member') }}</h1>
        <a href="{{ route('dashboard') }}" class="mt-6 inline-block font-semibold text-emerald-700 underline">{{ __('Go to the dashboard') }}</a>

    @elseif ($state === 'mismatch')
        <h1 class="text-xl font-semibold">{{ __('Different email address') }}</h1>
        <p class="mt-2 text-sm text-stone-600">{{ __('This invitation was sent to :email. Sign in with that address to accept it.', ['email' => $email]) }}</p>

    @elseif ($state === 'guest')
        <h1 class="text-xl font-semibold">{{ __('Join :organization', ['organization' => $organizationName]) }}</h1>
        <p class="mt-2 text-sm text-stone-600">{{ __('You were invited as :role. Create your account to accept.', ['role' => $roleLabel]) }}</p>

        <form method="POST" action="{{ route('invitations.register', ['token' => $token]) }}" class="mt-6 space-y-4">
            @csrf
            <div>
                <span class="block text-sm font-medium text-stone-700">{{ __('Email') }}</span>
                <p class="mt-2 rounded-xl bg-stone-100 px-4 py-3 text-sm text-stone-600">{{ $email }}</p>
            </div>
            <x-field name="name" :label="__('Your name')" required autocomplete="name" />
            <x-field name="password" type="password" :label="__('Password')" required autocomplete="new-password" />
            <x-field name="password_confirmation" type="password" :label="__('Confirm password')" required autocomplete="new-password" />
            <button type="submit" class="w-full rounded-full bg-emerald-600 px-5 py-3 text-sm font-semibold text-white hover:bg-emerald-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600">{{ __('Accept and create account') }}</button>
        </form>

        <p class="mt-4 text-sm text-stone-600">
            {{ __('Already have an account?') }}
            <a href="{{ route('login') }}" class="font-semibold text-emerald-700 underline">{{ __('Sign in first') }}</a>
        </p>

    @else
        <h1 class="text-xl font-semibold">{{ __('Join :organization', ['organization' => $organizationName]) }}</h1>
        <p class="mt-2 text-sm text-stone-600">{{ __('You were invited as :role.', ['role' => $roleLabel]) }}</p>
        <form method="POST" action="{{ route('invitations.accept', ['token' => $token]) }}" class="mt-6">
            @csrf
            <button type="submit" class="w-full rounded-full bg-emerald-600 px-5 py-3 text-sm font-semibold text-white hover:bg-emerald-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600">{{ __('Accept invitation') }}</button>
        </form>
    @endif
</x-layouts.guest>
