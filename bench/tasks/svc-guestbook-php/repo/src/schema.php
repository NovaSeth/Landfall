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
}
