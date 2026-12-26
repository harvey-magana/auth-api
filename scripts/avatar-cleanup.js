
'use strict';

require('dotenv').config();

const fs = require('node:fs/promises');
const path = require('node:path');

const db = require('../api/db/dbConfig');

const {
  AVATAR_DIR
} = require('../api/utils/avatarStorage');

const {
  findOrphanedAvatars
} = require('../api/utils/avatarReconciliation');

const {
  cleanupOrphanedAvatars
} = require('../api/utils/avatarCleanup');

const {
  requireInteractiveAvatarCleanupAuthorization
} = require('../api/utils/avatarMaintenanceAuthorization');

const {
  createAvatarMaintenanceReport
} = require('../api/utils/avatarMaintenanceReport');

async function main() {
  const mode = process.argv[2];

  if (
    process.argv.length !== 3 ||
    (mode !== '--preflight' && mode !== '--execute')
  ) {
    throw new Error(
      'Usage: node scripts/avatar-cleanup.js ' +
      '--preflight | --execute'
    );
  }

  // Reject unattended destructive execution.
  if (
    mode === '--execute' &&
    (!process.stdin.isTTY || !process.stdout.isTTY)
  ) {
    throw new Error(
      'Destructive cleanup requires an interactive terminal'
    );
  }

  if (
    process.env.NODE_ENV !== 'development' ||
    process.env.DB_ENV !== 'development'
  ) {
    throw new Error(
      'Maintenance requires development environment'
    );
  }

  if (
    !process.env.AVATAR_UPLOAD_DIR ||
    !path.isAbsolute(process.env.AVATAR_UPLOAD_DIR) ||
    path.resolve(process.env.AVATAR_UPLOAD_DIR) !== AVATAR_DIR
  ) {
    throw new Error(
      'An explicit absolute AVATAR_UPLOAD_DIR is required'
    );
  }

  if (AVATAR_DIR === path.parse(AVATAR_DIR).root) {
    throw new Error(
      'Filesystem root cannot be used'
    );
  }

  const stats = await fs.lstat(AVATAR_DIR);

  if (!stats.isDirectory() || stats.isSymbolicLink()) {
    throw new Error(
      'Avatar storage must be a real directory'
    );
  }

  if ((stats.mode & 0o022) !== 0) {
    throw new Error(
      'Avatar storage directory permissions are unsafe'
    );
  }

  const result = await db.raw(
    'SELECT current_database() AS name'
  );

  if (result.rows[0]?.name !== 'auth_api_db') {
    throw new Error(
      'Unexpected maintenance database'
    );
  }

  const candidates = await findOrphanedAvatars({
    minAgeMs: 24 * 60 * 60 * 1000
  });

  console.log('Avatar cleanup maintenance');
  console.log('Database: auth_api_db');
  console.log(`Avatar directory: ${AVATAR_DIR}`);
  console.log(`Orphan candidates: ${candidates.length}`);

  if (mode === '--preflight') {
    console.log('Mode: READ ONLY');
    console.log('No files or database records were modified.');
    console.log('API shutdown has NOT been verified.');
    return;
  }

  // Destructive execution requires a separate report directory.
  const reportDir = process.env.AVATAR_REPORT_DIR;

  if (!reportDir || !path.isAbsolute(reportDir)) {
    throw new Error(
      'An explicit absolute AVATAR_REPORT_DIR is required'
    );
  }

  console.log('Mode: DESTRUCTIVE EXECUTION REQUESTED');
  console.log(
    'API shutdown and backup integrity cannot be ' +
    'independently verified by this command.'
  );

  // These confirmations are operator attestations.
  await requireInteractiveAvatarCleanupAuthorization();

  // A report must be successfully created before cleanup.
  const journal = await createAvatarMaintenanceReport({
    reportDir,
    avatarDir: AVATAR_DIR
  });

  console.log(`Maintenance report: ${journal.filename}`);

  try {
    // This record must be persisted before deletion begins.
    await journal.record('START', {
      database: 'auth_api_db',
      avatarDirectory: AVATAR_DIR,
      preflightCandidates: candidates.length,
      authorization: 'operator-confirmed'
    });

    let cleanupResult;

    try {
      cleanupResult = await cleanupOrphanedAvatars({
        offlineConfirmed: true
      });
    } catch (error) {
      // Attempt to preserve an error record.
      try {
        await journal.record('ERROR', {
          message: error.message,
          code: error.code || null
        });
      } catch (reportError) {
        console.error(
          'Failed to record maintenance error:',
          reportError
        );
        process.exitCode = 1;
      }

      throw error;
    }

    const audit = {
      timestamp: new Date().toISOString(),
      database: 'auth_api_db',
      avatarDirectory: AVATAR_DIR,
      ...cleanupResult
    };

    const event = cleanupResult.failed.length > 0
      ? 'COMPLETE_WITH_FAILURES'
      : 'COMPLETE';

    // Persist results before reporting success.
    await journal.record(event, audit);

    console.log('Avatar cleanup result:');
    console.log(JSON.stringify(audit, null, 2));

    if (cleanupResult.failed.length > 0) {
      process.exitCode = 1;
    }
  } finally {
    await journal.close();
  }
}

main()
  .catch(error => {
    console.error('Maintenance command failed:', error);
    process.exitCode = 1;
  })
  .finally(async () => {
    try {
      await db.destroy();
    } catch (error) {
      console.error('Database shutdown failed:', error);
      process.exitCode = 1;
    }
  });