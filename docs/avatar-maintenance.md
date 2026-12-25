
# Avatar Maintenance Procedure

## Scope

This procedure applies only to development environments.

The avatar maintenance system consists of:

- Read-only orphan detection
- Read-only maintenance preflight
- PostgreSQL exclusive maintenance locking
- Guarded orphan avatar cleanup

Destructive cleanup must not run automatically.

## Preconditions

Before destructive maintenance:

1. Stop all API processes and background jobs capable of writing avatars.
2. Confirm that no other application instance uses the avatar directory.
3. Verify the PostgreSQL server identity and database name.
4. Verify NODE_ENV=development and DB_ENV=development.
5. Verify the explicitly selected absolute AVATAR_UPLOAD_DIR.
6. Confirm the storage directory is not a symbolic link and
   has restrictive permissions.
7. Create and verify a recoverable database backup.
8. Create and verify a separate backup of the avatar directory.
9. Record the maintenance operator, timestamp, and Git commit.

The database and avatar backups should represent a consistent
offline snapshot.

## Read-Only Preflight

With the correct development database selected, execute:

    NODE_ENV=development DB_ENV=development \
    AVATAR_UPLOAD_DIR="/absolute/path/to/avatar-directory" \
    node scripts/avatar-cleanup.js --preflight

Review the database, directory, and orphan candidate count.

Preflight does not verify that API processes are stopped.

## Deletion Safeguards

Destructive cleanup must require:

- Explicit operator authorization
- Confirmed offline maintenance
- Development-only environment
- Expected database and storage directory
- Minimum file age of 24 hours
- Exclusive PostgreSQL maintenance lock
- Database reference verification
- File metadata revalidation
- A report of deleted, skipped, and failed files

The database transaction cannot reverse filesystem deletions.

The maintenance command must not permit unattended execution.

## Failure Response

If maintenance reports unexpected results:

1. Do not repeat destructive cleanup automatically.
2. Keep avatar-writing processes stopped.
3. Preserve the maintenance output and error details.
4. Inspect the database references and affected files.
5. Restore from verified backups if necessary.
6. Resume API processes only after verification.

## Maintenance Completion

Record:

- Date and operator
- Git commit
- Database server and database name
- Avatar directory
- Backup locations and verification results
- Candidate count
- Deleted, skipped, and failed file counts
- Final verification outcome

## Current Availability

The command-line interface currently supports only --preflight.

Destructive CLI execution remains disabled until implementation,
integration testing, and operational review are completed.
