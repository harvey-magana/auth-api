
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

async function main() {
  if (
    process.argv.length !== 3 ||
    process.argv[2] !== '--preflight'
  ) {
    throw new Error(
      'Usage: node scripts/avatar-cleanup.js --preflight'
    );
  }

  if (
    process.env.NODE_ENV !== 'development' ||
    process.env.DB_ENV !== 'development'
  ) {
    throw new Error(
      'Maintenance preflight requires development environment'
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

  console.log('Avatar cleanup maintenance preflight');
  console.log('Mode: READ ONLY');
  console.log('Database: auth_api_db');
  console.log(`Avatar directory: ${AVATAR_DIR}`);
  console.log(`Orphan candidates: ${candidates.length}`);
  console.log('No files or database records were modified.');
  console.log('API shutdown has NOT been verified.');
}

main()
  .catch(error => {
    console.error('Maintenance preflight failed:', error);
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
