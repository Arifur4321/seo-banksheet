@props(['title', 'description' => null])
<div class="rounded-3xl border border-dashed border-stone-300 bg-white px-6 py-14 text-center">
    <h3 class="text-base font-semibold text-stone-900">{{ $title }}</h3>
    @if ($description)<p class="mx-auto mt-2 max-w-md text-sm text-stone-500">{{ $description }}</p>@endif
    @if (trim($slot) !== '')<div class="mt-6">{{ $slot }}</div>@endif
</div>
