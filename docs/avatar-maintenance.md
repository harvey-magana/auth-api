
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

## Controlled Execution (Development Only)

The maintenance CLI supports two modes:

- `--preflight`: Read-only orphan detection.
- `--execute`: Interactive, guarded deletion of eligible orphan avatars.

Destructive execution must never be scheduled or run unattended.

### Required Preparation

Before using `--execute`:

1. Stop every API instance and background job that can write avatars.
2. Confirm no other process uses the selected avatar directory.
3. Verify the intended local PostgreSQL server and database.
4. Create and verify a recoverable PostgreSQL backup.
5. Create and verify a separate avatar-directory backup.
6. Confirm that the backups represent a consistent offline snapshot.
7. Select an explicit absolute avatar directory.
8. Select a separate, absolute maintenance report directory.
9. Confirm the report directory has restrictive permissions
   and is outside the avatar directory.
10. Run `--preflight` and review the candidate count.

The CLI verifies the database name, but it does not
independently establish the PostgreSQL server identity.

### Execution Command

The following command is a template. Replace the example
paths with verified development paths.

    NODE_ENV=development DB_ENV=development \
    AVATAR_UPLOAD_DIR="/absolute/path/to/avatars" \
    AVATAR_REPORT_DIR="/absolute/path/to/reports" \
    node scripts/avatar-cleanup.js --execute

The operator must enter these exact confirmations:

1. OFFLINE
2. BACKUPS VERIFIED
3. DELETE ORPHAN AVATARS

These confirmations are operator attestations.
They are not independent checks of shutdown or backup integrity.

### Maintenance Report

The command creates a JSON Lines report in AVATAR_REPORT_DIR.

The report file is created with owner-only permissions (0600)
before destructive cleanup begins.

Report events include:

- START: Maintenance authorization and initial candidate count.
- COMPLETE: Cleanup finished without reported deletion failures.
- COMPLETE_WITH_FAILURES: Cleanup finished with reported failures.
- ERROR: Cleanup threw an error and error recording succeeded.

An interrupted process might leave only a START record.
Failure to create the report prevents cleanup from starting.

Review and retain the report after each maintenance operation.

### Operational Limitations

- Cleanup remains restricted to development environments.
- Only managed avatar filenames are eligible for deletion.
- Files must be at least 24 hours old.
- PostgreSQL maintenance locking protects database references.
- Filesystem deletion cannot be reversed by a database rollback.
- Filesystem races remain possible if other processes write avatars.
- Successful CLI execution does not replace backup verification.

Do not use this command for production maintenance.

## Current Availability

Read-only preflight and manually authorized development cleanup
are implemented.

Automatic cleanup and unattended destructive execution
remain disabled.

The implementation is undergoing final regression testing
and code review before the Phase 2 pull request.
