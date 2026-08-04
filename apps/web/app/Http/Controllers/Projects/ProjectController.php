<?php

namespace App\Http\Controllers\Projects;

use App\Http\Controllers\Controller;
use App\Http\Requests\StoreProjectRequest;
use App\Models\Project;
use App\Services\Projects\SiteVerificationService;
use App\Services\Seo\QuotaExceededException;
use App\Services\Seo\SeoUsageService;
use App\Services\Team\ActivityLogger;
use Illuminate\Contracts\View\View;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;

class ProjectController extends Controller
{
    public function __construct(
        private readonly SeoUsageService $usage,
        private readonly ActivityLogger $activity,
        private readonly SiteVerificationService $verification,
    ) {}

    public function index(Request $request): View
    {
        $this->authorize('viewAny', Project::class);

        $projects = Project::query()
            ->visibleTo($request->user())
            ->when($request->filled('q'), function ($query) use ($request): void {
                $term = '%'.$request->string('q')->toString().'%';
                $query->where(fn ($q) => $q->where('name', 'like', $term)->orWhere('host', 'like', $term));
            })
            ->when($request->input('status') === 'verified', fn ($q) => $q->where('is_verified', true))
            ->when($request->input('status') === 'unverified', fn ($q) => $q->where('is_verified', false))
            ->orderBy($request->input('sort') === 'name' ? 'name' : 'created_at', $request->input('sort') === 'name' ? 'asc' : 'desc')
            ->paginate(15)
            ->withQueryString();

        return view('projects.index', [
            'projects' => $projects,
            'q' => $request->string('q')->toString(),
            'status' => (string) $request->input('status', ''),
        ]);
    }

    public function create(): View
    {
        $this->authorize('create', Project::class);

        return view('projects.create');
    }

    public function store(StoreProjectRequest $request): RedirectResponse
    {
        $user = $request->user();
        $organization = $user->organization;

        try {
            $project = $this->usage->reserveResource(
                $organization,
                'projects',
                fn (): int => Project::where('organization_id', $organization->id)->count(),
                fn (): Project => Project::create([
                    'organization_id' => $organization->id,
                    'created_by_user_id' => $user->id,
                    'name' => $request->validated('name'),
                    'site_url' => $request->validated('site_url'),
                ]),
            );
        } catch (QuotaExceededException $exception) {
            return back()->withInput()->with('warning', $exception->getMessage());
        }

        $this->activity->log($user, 'project.created', $project, ['host' => $project->host]);

        return redirect()->route('projects.show', $project)->with('status', __('Project created.'));
    }

    public function show(Request $request, Project $project): View
    {
        $this->authorize('view', $project);

        return view('projects.show', [
            'project' => $project->load('verifications'),
            'availableMethods' => $this->verification->availableMethods(),
            'searchConsoleConfigured' => $this->verification->isAvailable('search_console'),
        ]);
    }

    public function edit(Project $project): View
    {
        $this->authorize('update', $project);

        return view('projects.edit', ['project' => $project]);
    }

    public function update(Request $request, Project $project): RedirectResponse
    {
        $this->authorize('update', $project);

        $data = $request->validate(['name' => ['required', 'string', 'max:255']]);

        // The site address is immutable: audits, crawls and verification are all
        // bound to it. A different site is a different project.
        $project->update($data);
        $this->activity->log($request->user(), 'project.updated', $project);

        return redirect()->route('projects.show', $project)->with('status', __('Project updated.'));
    }

    public function destroy(Request $request, Project $project): RedirectResponse
    {
        $this->authorize('delete', $project);

        $project->delete(); // soft delete — history stays queryable
        $this->activity->log($request->user(), 'project.archived', $project, ['host' => $project->host]);

        return redirect()->route('projects.index')->with('status', __('Project archived.'));
    }
}
