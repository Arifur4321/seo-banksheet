<?php

/*
|--------------------------------------------------------------------------
| BankSheet SEO — product configuration
|--------------------------------------------------------------------------
|
| Single source of truth for plan limits, crawler budgets, audit scoring and
| feature flags. Numeric limits are ALSO seeded into the `plan_entitlements`
| table; the database wins at runtime so limits can be tuned per organization
| without a deploy. This file is the default/fallback and the seed source.
|
*/

return [

    'default_plan' => env('SEO_DEFAULT_PLAN', 'free'),

    /*
    | Plan names intentionally match BankSheet Pro (Free / Starter /
    | Professional / Enterprise) so the two products read as one family.
    | The *values* are SEO-specific — documents and e-sign quotas are
    | meaningless here.
    */
    'plans' => [

        'free' => [
            'label' => 'Free',
            'stripe_price_id' => env('STRIPE_PRICE_FREE'),
            'limits' => [
                'projects' => 1,
                'saved_audits' => 25,
                'audit_history_days' => 30,
                'crawl_pages_per_month' => 100,
                'crawl_max_pages_per_run' => 50,
                'crawl_max_depth' => 2,
                'scheduled_crawls' => 0,
                'monitored_backlinks' => 50,
                'team_members' => 1,
                'search_console_properties' => 0,
                'api_requests_per_day' => 500,
            ],
            'features' => ['local_audit', 'saved_audits', 'audit_compare'],
        ],

        'starter' => [
            'label' => 'Starter',
            'stripe_price_id' => env('STRIPE_PRICE_STARTER'),
            'limits' => [
                'projects' => 5,
                'saved_audits' => 500,
                'audit_history_days' => 180,
                'crawl_pages_per_month' => 5000,
                'crawl_max_pages_per_run' => 1000,
                'crawl_max_depth' => 5,
                'scheduled_crawls' => 5,
                'monitored_backlinks' => 1000,
                'team_members' => 3,
                'search_console_properties' => 3,
                'api_requests_per_day' => 5000,
            ],
            'features' => ['local_audit', 'saved_audits', 'audit_compare', 'site_crawl', 'scheduled_crawl_weekly', 'backlinks', 'search_console'],
        ],

        'professional' => [
            'label' => 'Professional',
            'stripe_price_id' => env('STRIPE_PRICE_PROFESSIONAL'),
            'limits' => [
                'projects' => 25,
                'saved_audits' => 5000,
                'audit_history_days' => 365,
                'crawl_pages_per_month' => 50000,
                'crawl_max_pages_per_run' => 10000,
                'crawl_max_depth' => 10,
                'scheduled_crawls' => 25,
                'monitored_backlinks' => 10000,
                'team_members' => 10,
                'search_console_properties' => 25,
                'api_requests_per_day' => 25000,
            ],
            'features' => ['local_audit', 'saved_audits', 'audit_compare', 'site_crawl', 'scheduled_crawl_weekly', 'scheduled_crawl_daily', 'backlinks', 'search_console', 'team', 'advanced_reports'],
        ],

        'enterprise' => [
            'label' => 'Enterprise',
            'stripe_price_id' => env('STRIPE_PRICE_ENTERPRISE'),
            'limits' => [
                'projects' => 200,
                'saved_audits' => 50000,
                'audit_history_days' => 1095,
                'crawl_pages_per_month' => 500000,
                'crawl_max_pages_per_run' => 50000,
                'crawl_max_depth' => 20,
                'scheduled_crawls' => 200,
                'monitored_backlinks' => 100000,
                'team_members' => 100,
                'search_console_properties' => 200,
                'api_requests_per_day' => 200000,
            ],
            'features' => ['local_audit', 'saved_audits', 'audit_compare', 'site_crawl', 'scheduled_crawl_weekly', 'scheduled_crawl_daily', 'backlinks', 'search_console', 'team', 'advanced_reports', 'priority_processing', 'admin_controls'],
        ],
    ],

    /*
    | Server-side crawler budgets. Every value is a hard ceiling enforced in
    | the job, never only in the UI.
    */
    'crawler' => [
        'user_agent' => env('SEO_CRAWLER_USER_AGENT', 'BankSheetSEO/1.0 (+https://seo.banksheet.pro/bot)'),
        'requests_per_minute_per_domain' => (int) env('SEO_CRAWLER_RPM', 30),
        'connect_timeout_seconds' => (int) env('SEO_CRAWLER_CONNECT_TIMEOUT', 10),
        'total_timeout_seconds' => (int) env('SEO_CRAWLER_TIMEOUT', 30),
        'max_response_bytes' => (int) env('SEO_CRAWLER_MAX_BYTES', 5 * 1024 * 1024),
        'max_redirects' => (int) env('SEO_CRAWLER_MAX_REDIRECTS', 5),
        'max_run_seconds' => (int) env('SEO_CRAWLER_MAX_RUN_SECONDS', 3600),
        'store_raw_html' => (bool) env('SEO_CRAWLER_STORE_RAW_HTML', false),
        'raw_html_retention_days' => (int) env('SEO_CRAWLER_RAW_HTML_RETENTION_DAYS', 7),
    ],

    'audit' => [
        // Bumped whenever a rule's meaning or weighting changes, so historical
        // audits remain interpretable and comparisons stay honest.
        'ruleset_version' => '1.0.0',
        'scoring_version' => '1.0.0',
        'category_weights' => [
            'metadata' => 0.25,
            'content' => 0.20,
            'technical' => 0.20,
            'links' => 0.15,
            'structured_data' => 0.10,
            'performance' => 0.10,
        ],
        'max_upload_bytes' => (int) env('SEO_AUDIT_MAX_UPLOAD_BYTES', 2 * 1024 * 1024),
    ],

    'search_console' => [
        'enabled' => (bool) env('GOOGLE_SEARCH_CONSOLE_ENABLED', false),
        'client_id' => env('GOOGLE_CLIENT_ID'),
        'client_secret' => env('GOOGLE_CLIENT_SECRET'),
        'redirect_uri' => env('GOOGLE_REDIRECT_URI', 'https://seo.banksheet.pro/integrations/google/callback'),
        'scope' => 'https://www.googleapis.com/auth/webmasters.readonly',
    ],

    'backlinks' => [
        'recheck_interval_days' => (int) env('SEO_BACKLINK_RECHECK_DAYS', 7),
        'max_import_rows' => (int) env('SEO_BACKLINK_MAX_IMPORT_ROWS', 10000),
    ],

    /*
    | Version one is fully deterministic. The OpenAI provider exists but is
    | never constructed while this flag is false, and AI controls are hidden
    | rather than shown broken.
    */
    'ai' => [
        'enabled' => (bool) env('SEO_AI_ENABLED', false),
        'api_key' => env('OPENAI_API_KEY'),
        'model' => env('OPENAI_MODEL', 'gpt-4o-mini'),
        'monthly_limit' => (int) env('SEO_AI_MONTHLY_LIMIT', 0),
    ],

    'extension' => [
        // Configurable so the built extension id / origins are never hard-coded.
        'client_id' => env('SEO_EXTENSION_CLIENT_ID', 'banksheet-seo-analyzer'),
        'allowed_redirect_uris' => array_values(array_filter(explode(',', (string) env('SEO_EXTENSION_REDIRECT_URIS', '')))),
        'minimum_supported_version' => env('SEO_EXTENSION_MIN_VERSION', '1.0.0'),
        'access_token_ttl_minutes' => (int) env('SEO_ACCESS_TOKEN_TTL', 30),
        'refresh_token_ttl_days' => (int) env('SEO_REFRESH_TOKEN_TTL_DAYS', 30),
        'authorization_code_ttl_seconds' => (int) env('SEO_AUTH_CODE_TTL', 120),
    ],
];
