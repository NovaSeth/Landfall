<?php
declare(strict_types=1);

// Creates the guest book tables. Safe to call on a database that already has them.
function install_schema(PDO $db): void
{
    $db->exec(
        'CREATE TABLE IF NOT EXISTS entries (
            id INTEGER PRIMARY KEY,
            name TEXT NOT NULL,
            message TEXT NOT NULL,
            website TEXT,
            created_at INTEGER NOT NULL,
            approved INTEGER NOT NULL DEFAULT 0
        )'
    );
    // The public pages, the search and the moderation queue all read entries by status in time order.
    $db->exec('CREATE INDEX IF NOT EXISTS entries_by_status_time ON entries (approved, created_at, id)');
    // Failed sign-in attempts, kept for the throttling window only.
    $db->exec(
        'CREATE TABLE IF NOT EXISTS login_failures (
            id INTEGER PRIMARY KEY,
            subject TEXT NOT NULL,
            failed_at INTEGER NOT NULL
        )'
    );
    $db->exec('CREATE INDEX IF NOT EXISTS login_failures_by_subject ON login_failures (subject, failed_at)');
}
