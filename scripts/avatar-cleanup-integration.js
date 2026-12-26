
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
  throw new Error(
    'Integration test requires explicit development environment'
  );
}

async function main() {
  let db;
  let testDir;
  let fixtureUserId = null;

  try {
    testDir = await fs.mkdtemp(
      path.join(os.tmpdir(), 'auth-api-cleanup-test-')
    );

    // Must be set before loading avatar storage.
    process.env.AVATAR_UPLOAD_DIR = testDir;

    db = require('../api/db/dbConfig');

    const {
      AVATAR_DIR
    } = require('../api/utils/avatarStorage');

    const {
      cleanupOrphanedAvatars
    } = require('../api/utils/avatarCleanup');

    assert.equal(AVATAR_DIR, testDir);

    const database = await db.raw(
      'SELECT current_database() AS name'
    );

    assert.equal(database.rows[0].name, 'auth_api_db');

    function managedName() {
      return crypto.randomBytes(16).toString('hex') + '.jpg';
    }

    const oldName = managedName();
    const recentName = managedName();
    const referencedName = managedName();
    const linkName = managedName();
    const unmanagedName = 'unmanaged-image.jpg';

    const oldPath = path.join(testDir, oldName);
    const recentPath = path.join(testDir, recentName);
    const linkPath = path.join(testDir, linkName);
    const unmanagedPath = path.join(testDir, unmanagedName);
    const referencedPath = path.join(testDir, referencedName);

    await fs.writeFile(oldPath, 'old orphan fixture');
    await fs.writeFile(recentPath, 'recent fixture');
    await fs.writeFile(unmanagedPath, 'unmanaged fixture');
    await fs.writeFile(
      referencedPath,
      'referenced avatar fixture'
    );
    await fs.symlink(recentPath, linkPath);


    const oldDate = new Date(
      Date.now() - 48 * 60 * 60 * 1000
    );

    await fs.utimes(oldPath, oldDate, oldDate);
    await fs.utimes(referencedPath, oldDate, oldDate);

    const username =
      'avatar_fixture_' + crypto.randomBytes(8).toString('hex');

    const [fixtureUser] = await db('users')
      .insert({
        username,
        email: `${username}@example.invalid`,
        password: 'temporary-unusable-password',
        role: 'reader',
        image_path: Buffer.from(referencedName, 'utf8')
      })
      .returning('id');

    fixtureUserId = fixtureUser.id;

    // Verify that missing authorization blocks cleanup.
    await assert.rejects(
      cleanupOrphanedAvatars(),
      /Offline maintenance confirmation is required/
    );

    console.log('PASS: Offline confirmation required.');

    // All deletion targets are confined to testDir.
    const report = await cleanupOrphanedAvatars({
      offlineConfirmed: true
    });

    assert.equal(report.scanned, 1);
    assert.deepEqual(report.deleted, [oldName]);
    assert.deepEqual(report.skipped, []);
    assert.deepEqual(report.failed, []);

    await assert.rejects(
      fs.lstat(oldPath),
      error => error.code === 'ENOENT'
    );

    console.log('PASS: Old orphan removed.');
    assert.equal(
      (await fs.lstat(referencedPath)).isFile(),
      true
    );

    console.log('PASS: Referenced avatar preserved.');

    assert.equal((await fs.lstat(recentPath)).isFile(), true);
    assert.equal((await fs.lstat(linkPath)).isSymbolicLink(), true);
    assert.equal((await fs.lstat(unmanagedPath)).isFile(), true);

    console.log('PASS: Recent file preserved.');
    console.log('PASS: Symbolic link preserved.');
    console.log('PASS: Unmanaged file preserved.');

    const secondReport = await cleanupOrphanedAvatars({
      offlineConfirmed: true
    });

    assert.equal(secondReport.scanned, 0);
    assert.deepEqual(secondReport.deleted, []);

    console.log('PASS: Repeated cleanup is idempotent.');
    console.log('PASS: Isolated cleanup integration test.');
  } catch (error) {
    console.error('FAIL:', error);
    process.exitCode = 1;
  } finally {
    if (db) {
      try {
        if (fixtureUserId !== null) {
          await db('users')
            .where({ id: fixtureUserId })
            .del();

          console.log('Temporary database user removed.');
        }
      } catch (error) {
        console.error('Test user cleanup failed:', error);
        process.exitCode = 1;
      } finally {
        try {
          await db.destroy();
        } catch (error) {
          console.error('Database shutdown failed:', error);
          process.exitCode = 1;
        }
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
