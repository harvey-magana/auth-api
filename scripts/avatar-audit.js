
'use strict';

require('dotenv').config();

const db = require('../api/db/dbConfig');

const {
  findOrphanedAvatars
} = require('../api/utils/avatarReconciliation');

const {
  AVATAR_DIR
} = require('../api/utils/avatarStorage');

async function main() {
  if (
    process.argv.length !== 3 ||
    process.argv[2] !== '--dry-run'
  ) {
    throw new Error(
      'Usage: node scripts/avatar-audit.js --dry-run'
    );
  }

  console.log('Avatar maintenance audit');
  console.log('Mode: DRY RUN - NO FILES WILL BE DELETED');
  console.log(`Storage directory: ${AVATAR_DIR}`);
  console.log(
    `Environment: ${process.env.DB_ENV || process.env.NODE_ENV || 'unspecified'}`
  );

  const candidates = await findOrphanedAvatars({
    minAgeMs: 24 * 60 * 60 * 1000
  });

  console.log(
    `Orphan candidates: ${candidates.length}`
  );

  for (const name of candidates) {
    console.log(`  ${name}`);
  }

  console.log(
    'Audit complete. No files were modified.'
  );
}

main()
  .catch(error => {
    console.error('Avatar audit failed:', error);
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
