'use strict';

const db = require('../db/dbConfig');

/**
 * Run an avatar maintenance operation while holding
 * an exclusive lock on the users table.
 *
 * PostgreSQL only. The operation must complete before
 * the transaction releases its lock.
 */
async function withExclusiveAvatarMaintenance(operation) {
  if (typeof operation !== 'function') {
    throw new TypeError(
      'A maintenance operation function is required'
    );
  }

  if (db.client.config.client !== 'postgresql') {
    throw new Error(
      'Exclusive avatar maintenance requires PostgreSQL'
    );
  }

  return db.transaction(async trx => {
    // Fail rather than wait for another active transaction.
    await trx.raw(
      'LOCK TABLE users IN ACCESS EXCLUSIVE MODE NOWAIT'
    );

    return operation(trx);
  });
}

module.exports = {
  withExclusiveAvatarMaintenance
};
