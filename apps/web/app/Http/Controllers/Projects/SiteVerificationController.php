<?php

namespace App\Http\Controllers\Projects;

use App\Http\Controllers\Controller;
use App\Models\Project;
use App\Models\SiteVerification;
use App\Services\Projects\SiteVerificationService;
use DomainException;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Log;
use Illuminate\Validation\Rule;
use Throwable;

class SiteVerificationController extends Controller
{
    public function __construct(private readonly SiteVerificationService $verification) {}

    public function store(Request $request, Project $project): RedirectResponse
    {
        $this->authorize('verify', $project);

        $data = $request->validate([
            'method' => ['required', 'string', Rule::in(SiteVerification::METHODS)],
        ]);

        try {
            $this->verification->start($project, $data['method']);
        } catch (DomainException $exception) {
            return back()->with('warning', $exception->getMessage());
        }

        return back()->with('status', __('Verification started. Follow the instructions, then run the check.'));
    }

    public function check(Request $request, Project $project, SiteVerification $verification): RedirectResponse
    {
        $this->authorize('verify', $project);
        // Route-model binding is not scoped by default; confirm the child
        // really belongs to the project the policy just authorized.
        abort_unless($verification->project_id === $project->id, 404);

        try {
            $passed = $this->verification->check($verification, $request->user());
        } catch (Throwable $throwable) {
            Log::error('Site verification check failed unexpectedly.', [
                'project_id' => $project->id,
                'exception' => $throwable::class,
                'message' => $throwable->getMessage(),
            ]);

            return back()->with('warning', __('The verification check could not be completed. Please try again shortly.'));
        }

        return back()->with(
            $passed ? 'status' : 'warning',
            $passed
                ? __('Ownership verified. Crawling and monitoring are now available for this site.')
                : ($verification->fresh()->last_error ?? __('Verification did not pass yet.')),
        );
    }
}
