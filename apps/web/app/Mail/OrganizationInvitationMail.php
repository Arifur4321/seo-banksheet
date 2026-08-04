<?php

namespace App\Mail;

use Illuminate\Bus\Queueable;
use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Mail\Mailable;
use Illuminate\Mail\Mailables\Content;
use Illuminate\Mail\Mailables\Envelope;
use Illuminate\Queue\SerializesModels;
use Illuminate\Support\Carbon;

class OrganizationInvitationMail extends Mailable implements ShouldQueue
{
    use Queueable, SerializesModels;

    public function __construct(
        public string $organizationName,
        public string $inviterName,
        public string $roleLabel,
        public string $acceptUrl,
        public ?Carbon $expiresAt,
    ) {}

    public function envelope(): Envelope
    {
        return new Envelope(subject: __('You have been invited to :organization on BankSheet SEO', [
            'organization' => $this->organizationName,
        ]));
    }

    public function content(): Content
    {
        return new Content(markdown: 'mail.team.invitation');
    }
}
