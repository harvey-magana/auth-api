'use strict';

const assert = require('node:assert/strict');

require('dotenv').config();

// Never run this test against production.
if (
  process.env.NODE_ENV !== 'development' ||
  process.env.DB_ENV !== 'development'
) {
  throw new Error(
    'This test requires NODE_ENV=development and DB_ENV=development'
  );
}

const db = require('../api/db/dbConfig');

const {
  withExclusiveAvatarMaintenance
} = require('../api/utils/avatarMaintenanceLock');

async function main() {
  const database = await db.raw(
    'SELECT current_database() AS name'
  );

  assert.equal(
    database.rows[0].name,
    'auth_api_db',
    'Unexpected database target'
  );

  // Test 1: Basic exclusive-lock acquisition.
  await withExclusiveAvatarMaintenance(async trx => {
    const result = await trx('users')
      .count('* as total')
      .first();

    assert.ok(Number(result.total) >= 0);
  });

  console.log('PASS: Exclusive lock acquired.');

  // Test 2: Conflicting transaction rejects maintenance.
  let operationExecuted = false;

  await db.transaction(async readerTrx => {
    await readerTrx.raw(
      'LOCK TABLE users IN ACCESS SHARE MODE'
    );

    await assert.rejects(
      withExclusiveAvatarMaintenance(async () => {
        operationExecuted = true;
      }),
      error => error.code === '55P03'
    );

    assert.equal(operationExecuted, false);
  });

  console.log('PASS: Lock contention rejected.');

  // Test 3: A failing callback rolls back its transaction.
  await assert.rejects(
    withExclusiveAvatarMaintenance(async () => {
      throw new Error('Intentional maintenance failure');
    }),
    /Intentional maintenance failure/
  );

  console.log('PASS: Callback failure handled.');

  // Test 4: Lock is available again after failure.
  await withExclusiveAvatarMaintenance(async trx => {
    await trx('users').count('* as total').first();
  });

  console.log('PASS: Lock reacquired after rollback.');
  console.log('No database records or files were modified.');
}

main()
  .catch(error => {
    console.error('FAIL: PostgreSQL integration test:', error);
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
