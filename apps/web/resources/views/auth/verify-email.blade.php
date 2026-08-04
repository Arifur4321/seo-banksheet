<x-layouts.guest :title="__('Verify your email')">
    <h1 class="text-xl font-semibold">{{ __('Verify your email') }}</h1>
    <p class="mt-2 text-sm text-stone-600">
        {{ __('We sent a verification link to :email. Open it to unlock projects, crawling and reporting.', ['email' => auth()->user()->email]) }}
    </p>

    <form method="POST" action="{{ route('verification.send') }}" class="mt-6">
        @csrf
        <button type="submit" class="w-full rounded-full bg-emerald-600 px-5 py-3 text-sm font-semibold text-white transition hover:bg-emerald-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600">
            {{ __('Resend verification email') }}
        </button>
    </form>

    <div class="mt-4 flex justify-between text-sm">
        <a href="{{ route('profile.edit') }}" class="font-semibold text-emerald-700 underline">{{ __('Wrong address? Change it') }}</a>
        <form method="POST" action="{{ route('logout') }}">@csrf
            <button type="submit" class="font-semibold text-stone-600 underline">{{ __('Sign out') }}</button>
        </form>
    </div>
</x-layouts.guest>
