
'use strict';

const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');

require('dotenv').config();

if (
  process.env.NODE_ENV !== 'development' ||
  process.env.DB_ENV !== 'development'
) {
  throw new Error('Explicit development environment required');
}

async function main() {
  let db;
  let testDir;

  const originalLstat = fs.lstat;
  const originalUnlink = fs.unlink;

  try {
    testDir = await fs.mkdtemp(
      path.join(os.tmpdir(), 'auth-api-cleanup-failures-')
    );

    // Use only our isolated temporary directory.
    process.env.AVATAR_UPLOAD_DIR = testDir;

    db = require('../api/db/dbConfig');

    const { AVATAR_DIR } = require('../api/utils/avatarStorage');

    const {
      cleanupOrphanedAvatars
    } = require('../api/utils/avatarCleanup');

    assert.equal(AVATAR_DIR, testDir);

    const database = await db.raw(
      'SELECT current_database() AS name'
    );

    assert.equal(database.rows[0].name, 'auth_api_db');

    function newFixture() {
      const name = crypto.randomBytes(16).toString('hex') + '.jpg';

      return {
        name,
        filename: path.join(testDir, name)
      };
    }

    async function createOldFixture(fixture) {
      await fs.writeFile(
        fixture.filename,
        'temporary test fixture'
      );

      const date = new Date(
        Date.now() - 48 * 60 * 60 * 1000
      );

      await fs.utimes(fixture.filename, date, date);
    }

    // TEST 1:
    // Verify that a modified file is not deleted.

    const changed = newFixture();
    await createOldFixture(changed);

    let inspections = 0;

    fs.lstat = async (...args) => {
      if (args[0] === changed.filename) {
        inspections += 1;

        if (inspections === 3) {
          const updatedDate = new Date(
            Date.now() - 47 * 60 * 60 * 1000
          );

          await fs.utimes(
            changed.filename,
            updatedDate,
            updatedDate
          );
        }
      }

      return originalLstat(...args);
    };

    let report;

    try {
      report = await cleanupOrphanedAvatars({
        offlineConfirmed: true
      });
    } finally {
      fs.lstat = originalLstat;
    }

    assert.equal(inspections, 3);
    assert.equal(report.scanned, 1);
    assert.deepEqual(report.deleted, []);

    assert.deepEqual(report.skipped, [
      {
        name: changed.name,
        reason: 'file metadata changed'
      }
    ]);

    assert.equal(
      (await fs.lstat(changed.filename)).isFile(),
      true
    );

    console.log('PASS: Changed file skipped and preserved.');

    // Remove only our temporary fixture.
    await fs.unlink(changed.filename);

    // TEST 2:
    // Verify that a failed deletion is reported.

    const blocked = newFixture();
    await createOldFixture(blocked);

    fs.unlink = async (filename, ...args) => {
      if (filename === blocked.filename) {
        const error = new Error(
          'Simulated deletion failure'
        );

        error.code = 'EACCES';
        throw error;
      }

      return originalUnlink(filename, ...args);
    };

    try {
      report = await cleanupOrphanedAvatars({
        offlineConfirmed: true
      });
    } finally {
      fs.unlink = originalUnlink;
    }

    assert.equal(report.scanned, 1);
    assert.deepEqual(report.deleted, []);

    assert.deepEqual(report.failed, [
      {
        name: blocked.name,
        code: 'EACCES'
      }
    ]);

    assert.equal(
      (await fs.lstat(blocked.filename)).isFile(),
      true
    );

    console.log(
      'PASS: Deletion failure reported and file preserved.'
    );

    console.log(
      'PASS: Isolated failure-path tests completed.'
    );

  } catch (error) {
    console.error('FAIL:', error);
    process.exitCode = 1;

  } finally {
    fs.lstat = originalLstat;
    fs.unlink = originalUnlink;

    if (db) {
      try {
        await db.destroy();
      } catch (error) {
        console.error('Database shutdown failed:', error);
        process.exitCode = 1;
      }
    }

    if (testDir) {
      try {
        await fs.rm(testDir, {
          recursive: true,
          force: true
        });
      } catch (error) {
        console.error('Test directory cleanup failed:', error);
        process.exitCode = 1;
      }
    }
  }
}

main();