@if (session('status'))
    <div role="status" class="mb-5 rounded-2xl border border-emerald-200 bg-emerald-50 px-5 py-3 text-sm text-emerald-900">
        {{ session('status') }}
    </div>
@endif
@if (session('warning'))
    <div role="alert" class="mb-5 rounded-2xl border border-amber-200 bg-amber-50 px-5 py-3 text-sm text-amber-900">
        {{ session('warning') }}
    </div>
@endif
@if ($errors->any())
    <div role="alert" class="mb-5 rounded-2xl border border-rose-200 bg-rose-50 px-5 py-3 text-sm text-rose-900">
        <p class="font-semibold">{{ __('Please fix the following:') }}</p>
        <ul class="mt-2 list-inside list-disc space-y-1">
            @foreach ($errors->all() as $error)<li>{{ $error }}</li>@endforeach
        </ul>
    </div>
@endif
