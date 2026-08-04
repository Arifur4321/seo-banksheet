<?php

use Illuminate\Support\Facades\Schedule;

/*
| Scheduler. Every entry uses withoutOverlapping() so a slow run can never
| stack on top of itself, matching the BankSheet convention.
| Slices 4–6 register crawl, backlink and Search Console jobs here.
*/

// Placeholder-free: prune expired invitations so the seat they reserve is freed.
Schedule::command('seo:prune-invitations')->dailyAt('02:30')->withoutOverlapping();
