<?php

return [

    /*
    |--------------------------------------------------------------------------
    | Third Party Services
    |--------------------------------------------------------------------------
    |
    | This file is for storing the credentials for third party services such
    | as Mailgun, Postmark, AWS and more. This file provides the de facto
    | location for this type of information, allowing packages to have
    | a conventional file to locate the various service credentials.
    |
    */

    'postmark' => [
        'key' => env('POSTMARK_API_KEY'),
    ],

    'resend' => [
        'key' => env('RESEND_API_KEY'),
    ],

    'ses' => [
        'key' => env('AWS_ACCESS_KEY_ID'),
        'secret' => env('AWS_SECRET_ACCESS_KEY'),
        'region' => env('AWS_DEFAULT_REGION', 'us-east-1'),
    ],

    'google' => [
        'client_id' => env('GOOGLE_CLIENT_ID'),
        'client_secret' => env('GOOGLE_CLIENT_SECRET'),
        'redirect' => env('GOOGLE_REDIRECT_URI'),
    ],

    'slack' => [
        'notifications' => [
            'bot_user_oauth_token' => env('SLACK_BOT_USER_OAUTH_TOKEN'),
            'channel' => env('SLACK_BOT_USER_DEFAULT_CHANNEL'),
        ],
    ],

    'ocr' => [
        'driver' => env('OCR_DRIVER', 'auto'),
        'api_key' => env('OCR_API_KEY'),
        'endpoint' => env('OCR_ENDPOINT'),
        'model' => env('OCR_MODEL', 'prebuilt-layout'),
        'api_version' => env('OCR_API_VERSION', '2024-11-30'),
        'tesseract' => [
            'binary' => env('OCR_TESSERACT_BINARY', 'tesseract'),
            'pdftoppm_binary' => env('OCR_PDFTOPPM_BINARY', 'pdftoppm'),
            'pdfinfo_binary' => env('OCR_PDFINFO_BINARY', 'pdfinfo'),
            'language' => env('OCR_TESSERACT_LANG', 'ita+eng'),
            'dpi' => (int) env('OCR_TESSERACT_DPI', 300),
            'psm' => (int) env('OCR_TESSERACT_PSM', 6),
            'max_pages' => (int) env('OCR_TESSERACT_MAX_PAGES', 50),
            'timeout' => (int) env('OCR_TESSERACT_TIMEOUT', 120),
            'render_timeout' => (int) env('OCR_TESSERACT_RENDER_TIMEOUT', 120),
        ],
    ],

    'stripe' => [
        'key' => env('STRIPE_KEY', 'pk_test_banksheet_dummy'),
        'secret' => env('STRIPE_SECRET', 'sk_test_banksheet_dummy'),
        'webhook_secret' => env('STRIPE_WEBHOOK_SECRET', 'whsec_banksheet_dummy'),
    ],

    'twilio' => [
        'sid' => env('TWILIO_SID', 'AC_banksheet_dummy'),
        'token' => env('TWILIO_TOKEN', 'banksheet_dummy'),
        'from' => env('TWILIO_FROM', '+390000000000'),
    ],

    'esign' => [
        'driver' => env('ESIGN_DRIVER', 'internal'),
        'api_key' => env('ESIGN_API_KEY', 'banksheet-esign-dummy'),
        'client_id' => env('ESIGN_CLIENT_ID'),
        'base_url' => env('ESIGN_BASE_URL', 'https://api.hellosign.com/v3'),
        'callback_url' => env('ESIGN_CALLBACK_URL'),
        'webhook_secret' => env('ESIGN_WEBHOOK_SECRET', 'banksheet-esign-webhook'),
    ],

];
