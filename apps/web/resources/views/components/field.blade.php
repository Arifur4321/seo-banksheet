@props(['name', 'label', 'type' => 'text', 'value' => null, 'required' => false, 'hint' => null, 'autocomplete' => null, 'placeholder' => null])
<div>
    <label for="{{ $name }}" class="block text-sm font-medium text-stone-700">
        {{ $label }}@if ($required)<span class="text-rose-600" aria-hidden="true">*</span>@endif
    </label>
    <input id="{{ $name }}" name="{{ $name }}" type="{{ $type }}"
           value="{{ old($name, $value) }}"
           @if ($required) required aria-required="true" @endif
           @if ($autocomplete) autocomplete="{{ $autocomplete }}" @endif
           @if ($placeholder) placeholder="{{ $placeholder }}" @endif
           @error($name) aria-invalid="true" aria-describedby="{{ $name }}-error" @enderror
           class="mt-2 block w-full rounded-xl border-stone-300 shadow-sm focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/40 @error($name) border-rose-400 @enderror">
    @if ($hint)<p class="mt-1.5 text-xs text-stone-500">{{ $hint }}</p>@endif
    @error($name)<p id="{{ $name }}-error" class="mt-1.5 text-xs font-medium text-rose-600">{{ $message }}</p>@enderror
</div>
