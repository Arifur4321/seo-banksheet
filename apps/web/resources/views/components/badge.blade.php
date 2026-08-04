@props(['status'])
@php
    $classes = match ((string) $status) {
        'verified', 'accepted', 'active' => 'bg-emerald-100 text-emerald-800',
        'pending' => 'bg-amber-100 text-amber-800',
        'failed', 'revoked', 'expired' => 'bg-rose-100 text-rose-800',
        'owner' => 'bg-emerald-600 text-white',
        'admin' => 'bg-stone-800 text-white',
        default => 'bg-stone-100 text-stone-700',
    };
@endphp
<span {{ $attributes->merge(['class' => "inline-flex rounded-full px-2.5 py-1 text-xs font-semibold capitalize $classes"]) }}>
    {{ __(str_replace('_', ' ', (string) $status)) }}
</span>
