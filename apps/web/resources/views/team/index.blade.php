@php $actor = auth()->user(); @endphp
<x-layouts.app :title="__('Team')">
    <x-slot:header>
        <div class="flex flex-wrap items-center justify-between gap-4">
            <div>
                <h1 class="text-2xl font-semibold">{{ __('Team') }}</h1>
                <p class="mt-1 text-sm text-stone-500">{{ $organization->name }}</p>
            </div>
            <span class="rounded-full bg-stone-100 px-4 py-2 text-sm font-medium text-stone-700">
                {{ __(':used / :limit seats used', ['used' => $seatsUsed, 'limit' => $seatLimit ?? __('unlimited')]) }}
            </span>
        </div>
    </x-slot:header>

    <div class="grid gap-6 xl:grid-cols-[0.9fr_1.1fr]">
        @can('manageMembers', $organization)
            <section class="rounded-3xl bg-white p-6 shadow-sm ring-1 ring-stone-200" aria-labelledby="invite-heading">
                <h2 id="invite-heading" class="text-lg font-semibold">{{ __('Invite a teammate') }}</h2>
                <p class="mt-1 text-sm text-stone-500">{{ __('They receive a secure single-use link that expires in 14 days.') }}</p>

                @if ($invitableRoles === [])
                    <p class="mt-4 text-sm text-stone-500">{{ __('Your role cannot invite new members.') }}</p>
                @else
                    <form method="POST" action="{{ route('team.invite') }}" class="mt-5 space-y-4">
                        @csrf
                        <x-field name="email" type="email" :label="__('Email')" required />
                        <div>
                            <label for="role" class="block text-sm font-medium text-stone-700">{{ __('Role') }}</label>
                            <select id="role" name="role" class="mt-2 block w-full rounded-xl border-stone-300 shadow-sm focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/40">
                                @foreach ($invitableRoles as $role)
                                    <option value="{{ $role->value }}">{{ $role->label() }}</option>
                                @endforeach
                            </select>
                        </div>
                        <button type="submit" class="rounded-full bg-emerald-600 px-5 py-3 text-sm font-semibold text-white hover:bg-emerald-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600">{{ __('Send invitation') }}</button>
                    </form>
                @endif
            </section>
        @endcan

        <section class="rounded-3xl bg-white shadow-sm ring-1 ring-stone-200" aria-labelledby="members-heading">
            <div class="border-b border-stone-200 px-6 py-4">
                <h2 id="members-heading" class="text-lg font-semibold">{{ __('Members') }}</h2>
            </div>
            <table class="min-w-full divide-y divide-stone-200 text-sm">
                <caption class="sr-only">{{ __('Organization members') }}</caption>
                <thead class="bg-stone-50 text-left text-stone-500">
                    <tr>
                        <th scope="col" class="px-6 py-3 font-medium">{{ __('Name') }}</th>
                        <th scope="col" class="px-6 py-3 font-medium">{{ __('Role') }}</th>
                        <th scope="col" class="px-6 py-3"><span class="sr-only">{{ __('Actions') }}</span></th>
                    </tr>
                </thead>
                <tbody class="divide-y divide-stone-200">
                    @foreach ($members as $member)
                        <tr>
                            <td class="px-6 py-4">
                                <span class="font-medium">{{ $member->name }}</span>
                                <span class="block text-stone-500">{{ $member->email }}</span>
                            </td>
                            <td class="px-6 py-4"><x-badge :status="$member->role->value" /></td>
                            <td class="px-6 py-4">
                                <div class="flex flex-wrap items-center justify-end gap-2">
                                    @can('changeRole', $member)
                                        <form method="POST" action="{{ route('team.member.role', $member) }}" class="flex items-center gap-1">
                                            @csrf @method('PATCH')
                                            <label for="role-{{ $member->id }}" class="sr-only">{{ __('Role for :name', ['name' => $member->name]) }}</label>
                                            <select id="role-{{ $member->id }}" name="role" class="rounded-lg border-stone-300 text-xs focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/40">
                                                <option value="member" @selected($member->role->value === 'member')>{{ __('Member') }}</option>
                                                <option value="admin" @selected($member->role->value === 'admin')>{{ __('Admin') }}</option>
                                            </select>
                                            <button type="submit" class="rounded-full border border-stone-300 px-3 py-1 text-xs font-semibold hover:bg-stone-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600">{{ __('Save') }}</button>
                                        </form>
                                    @endcan
                                    @can('removeMember', $member)
                                        <form method="POST" action="{{ route('team.member.remove', $member) }}"
                                              onsubmit="return confirm('{{ __('Remove this member?') }}');">
                                            @csrf @method('DELETE')
                                            <button type="submit" class="rounded-full border border-rose-300 px-3 py-1 text-xs font-semibold text-rose-700 hover:bg-rose-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-rose-600">{{ __('Remove') }}</button>
                                        </form>
                                    @endcan
                                </div>
                            </td>
                        </tr>
                    @endforeach
                </tbody>
            </table>
            <div class="border-t border-stone-200 px-6 py-4">{{ $members->links() }}</div>
        </section>
    </div>

    <section class="mt-6 rounded-3xl bg-white shadow-sm ring-1 ring-stone-200" aria-labelledby="invitations-heading">
        <div class="border-b border-stone-200 px-6 py-4">
            <h2 id="invitations-heading" class="text-lg font-semibold">{{ __('Invitations') }}</h2>
        </div>
        @if ($invitations->isEmpty())
            <div class="p-6"><x-empty-state :title="__('No invitations yet')" :description="__('Invited teammates appear here until they accept.')" /></div>
        @else
            <table class="min-w-full divide-y divide-stone-200 text-sm">
                <caption class="sr-only">{{ __('Pending and past invitations') }}</caption>
                <thead class="bg-stone-50 text-left text-stone-500">
                    <tr>
                        <th scope="col" class="px-6 py-3 font-medium">{{ __('Email') }}</th>
                        <th scope="col" class="px-6 py-3 font-medium">{{ __('Role') }}</th>
                        <th scope="col" class="px-6 py-3 font-medium">{{ __('Status') }}</th>
                        <th scope="col" class="px-6 py-3 font-medium">{{ __('Expires') }}</th>
                        <th scope="col" class="px-6 py-3"><span class="sr-only">{{ __('Actions') }}</span></th>
                    </tr>
                </thead>
                <tbody class="divide-y divide-stone-200">
                    @foreach ($invitations as $invitation)
                        <tr>
                            <td class="px-6 py-4">{{ $invitation->email }}</td>
                            <td class="px-6 py-4">{{ $invitation->role->label() }}</td>
                            <td class="px-6 py-4"><x-badge :status="$invitation->status" /></td>
                            <td class="px-6 py-4 text-stone-600">{{ $invitation->expires_at?->format('d/m/Y') ?? '—' }}</td>
                            <td class="px-6 py-4">
                                @if ($invitation->status === 'pending')
                                    @can('manageMembers', $organization)
                                        <div class="flex flex-wrap justify-end gap-2">
                                            <form method="POST" action="{{ route('team.invite.resend', $invitation) }}">@csrf
                                                <button type="submit" class="rounded-full border border-stone-300 px-3 py-1 text-xs font-semibold hover:bg-stone-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600">{{ __('Resend') }}</button>
                                            </form>
                                            <form method="POST" action="{{ route('team.invite.revoke', $invitation) }}">@csrf @method('PATCH')
                                                <button type="submit" class="rounded-full border border-rose-300 px-3 py-1 text-xs font-semibold text-rose-700 hover:bg-rose-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-rose-600">{{ __('Revoke') }}</button>
                                            </form>
                                        </div>
                                    @endcan
                                @endif
                            </td>
                        </tr>
                    @endforeach
                </tbody>
            </table>
            <div class="border-t border-stone-200 px-6 py-4">{{ $invitations->links() }}</div>
        @endif
    </section>
</x-layouts.app>
