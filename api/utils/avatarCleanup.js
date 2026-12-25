
'use strict';

const fs = require('node:fs/promises');
const path = require('node:path');

const {
  AVATAR_DIR,
  avatarPath
} = require('./avatarStorage');

const {
  findOrphanedAvatars
} = require('./avatarReconciliation');

const {
  withExclusiveAvatarMaintenance
} = require('./avatarMaintenanceLock');

const MIN_AGE_MS = 24 * 60 * 60 * 1000;

function sameFile(a, b) {
  return a.dev === b.dev &&
    a.ino === b.ino &&
    a.size === b.size &&
    a.mtimeMs === b.mtimeMs &&
    a.ctimeMs === b.ctimeMs;
}

async function cleanupOrphanedAvatars({
  minAgeMs = MIN_AGE_MS,
  offlineConfirmed = false
} = {}) {
  if (offlineConfirmed !== true) {
    throw new Error(
      'Offline maintenance confirmation is required'
    );
  }

  // Restrict this initial implementation to development.
  if (
    process.env.NODE_ENV !== 'development' ||
    process.env.DB_ENV !== 'development'
  ) {
    throw new Error(
      'Avatar cleanup is currently development-only'
    );
  }

  // Require an explicitly selected storage directory.
  if (
    !process.env.AVATAR_UPLOAD_DIR ||
    !path.isAbsolute(process.env.AVATAR_UPLOAD_DIR) ||
    path.resolve(process.env.AVATAR_UPLOAD_DIR) !== AVATAR_DIR
  ) {
    throw new Error(
      'An explicit absolute AVATAR_UPLOAD_DIR is required'
    );
  }

  if (!Number.isSafeInteger(minAgeMs) || minAgeMs < MIN_AGE_MS) {
    throw new RangeError(
      'Minimum avatar age must be at least 24 hours'
    );
  }

    // Reject the filesystem root as an avatar directory.
  if (AVATAR_DIR === path.parse(AVATAR_DIR).root) {
    throw new Error(
      'Filesystem root cannot be used for avatar cleanup'
    );
  }

  // Inspect the directory without following its final symlink.
  const directoryStats = await fs.lstat(AVATAR_DIR);

  if (
    !directoryStats.isDirectory() ||
    directoryStats.isSymbolicLink()
  ) {
    throw new Error(
      'Avatar storage must be a real directory'
    );
  }

    // Reject directories writable by group or other users.
  if ((directoryStats.mode & 0o022) !== 0) {
    throw new Error(
      'Avatar storage directory permissions are unsafe'
    );
  }

  return withExclusiveAvatarMaintenance(async trx => {
    const result = await trx.raw(
      'SELECT current_database() AS name'
    );

    if (result.rows[0]?.name !== 'auth_api_db') {
      throw new Error('Unexpected maintenance database');
    }

    const candidates = await findOrphanedAvatars({
      transaction: trx,
      minAgeMs
    });

    const report = {
      scanned: candidates.length,
      deleted: [],
      skipped: [],
      failed: []
    };

    for (const name of candidates) {
      const filename = avatarPath(name);

      let before;

      try {
        before = await fs.lstat(filename);
      } catch (error) {
        if (error.code === 'ENOENT') {
          report.skipped.push({ name, reason: 'missing' });
        } else {
          report.failed.push({
            name,
            code: error.code || 'UNKNOWN'
          });
        }
        continue;
      }

      if (
        !before.isFile() ||
        before.mtimeMs > Date.now() - minAgeMs
      ) {
        report.skipped.push({ name, reason: 'changed' });
        continue;
      }

      // Recheck references under the exclusive table lock.
      const reference = await trx('users')
        .where('image_path', Buffer.from(name, 'utf8'))
        .first('id');

      if (reference) {
        report.skipped.push({ name, reason: 'referenced' });
        continue;
      }

      try {
        const after = await fs.lstat(filename);

        if (
          !after.isFile() ||
          after.mtimeMs > Date.now() - minAgeMs ||
          !sameFile(before, after)
        ) {
          report.skipped.push({
            name,
            reason: 'file metadata changed'
          });
          continue;
        }

        await fs.unlink(filename);
        report.deleted.push(name);
      } catch (error) {
        if (error.code === 'ENOENT') {
          report.skipped.push({ name, reason: 'missing' });
        } else {
          report.failed.push({
            name,
            code: error.code || 'UNKNOWN'
          });
        }
      }
    }

    return report;
  });
}

module.exports = {
  cleanupOrphanedAvatars
};