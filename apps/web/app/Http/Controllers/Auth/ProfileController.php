<?php

namespace App\Http\Controllers\Auth;

use App\Enums\Role;
use App\Http\Controllers\Controller;
use App\Services\Team\ActivityLogger;
use Illuminate\Contracts\View\View;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Illuminate\Validation\Rules\Password;
use Illuminate\Validation\ValidationException;

class ProfileController extends Controller
{
    public function __construct(private readonly ActivityLogger $activity) {}

    public function edit(Request $request): View
    {
        return view('settings.profile', ['user' => $request->user()]);
    }

    public function update(Request $request): RedirectResponse
    {
        $user = $request->user();

        $data = $request->validate([
            'name' => ['required', 'string', 'max:255'],
            'email' => ['required', 'string', 'lowercase', 'email', 'max:255', 'unique:users,email,'.$user->id],
        ]);

        $user->fill($data);

        // Changing the address invalidates the proof that it was reachable.
        if ($user->isDirty('email')) {
            $user->email_verified_at = null;
        }

        $user->save();
        $this->activity->log($user, 'profile.updated');

        return back()->with('status', __('Profile updated.'));
    }

    public function updatePassword(Request $request): RedirectResponse
    {
        $data = $request->validate([
            'current_password' => ['required', 'current_password'],
            'password' => ['required', 'confirmed', Password::defaults()],
        ]);

        $request->user()->update(['password' => Hash::make($data['password'])]);
        $this->activity->log($request->user(), 'profile.password_updated');

        return back()->with('status', __('Password updated.'));
    }

    /**
     * Deleting the last Owner would orphan the organization and everything in
     * it, so that path is refused with a clear explanation rather than a
     * cascade nobody asked for.
     */
    public function destroy(Request $request): RedirectResponse
    {
        $request->validate(['password' => ['required', 'current_password']]);

        $user = $request->user();
        $organization = $user->organization;

        if ($organization !== null && $user->role === Role::Owner) {
            $otherOwners = $organization->users()->where('role', Role::Owner->value)->whereKeyNot($user->id)->count();

            if ($otherOwners === 0 && $organization->users()->count() > 1) {
                throw ValidationException::withMessages([
                    'password' => __('Transfer ownership to another member before deleting your account.'),
                ]);
            }
        }

        DB::transaction(function () use ($user, $organization): void {
            $this->activity->log($user, 'account.deleted');

            // A sole Owner takes the (now empty) organization with them.
            $soleMember = $organization !== null && $organization->users()->count() === 1;

            Auth::logout();
            $user->delete();

            if ($soleMember && $organization !== null) {
                $organization->delete();
            }
        });

        $request->session()->invalidate();
        $request->session()->regenerateToken();

        return redirect()->route('home')->with('status', __('Your account has been deleted.'));
    }
}
