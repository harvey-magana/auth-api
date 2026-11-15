
// The rotate() operation uses a conditional database update. Only one request can successfully 
// replace a particular refresh token, preventing concurrent requests from reusing the same token successfully.
const crypto = require('crypto');
const db = require('../db/dbConfig');

function hashToken(token) {
  return crypto
    .createHash('sha256')
    .update(token)
    .digest('hex');
}

async function create({ id, userId, refreshToken, expiresAt }) {
  await db('auth_sessions').insert({
    id,
    user_id: userId,
    refresh_hash: hashToken(refreshToken),
    expires_at: expiresAt
  });
}

function findActive(id, userId) {
  return db('auth_sessions')
    .where({ id, user_id: userId })
    .whereNull('revoked_at')
    .where('expires_at', '>', Date.now())
    .first();
}

async function rotate({
  id,
  userId,
  oldRefreshToken,
  newRefreshToken,
  expiresAt
}) {
  const updated = await db('auth_sessions')
    .where({
      id,
      user_id: userId,
      refresh_hash: hashToken(oldRefreshToken)
    })
    .whereNull('revoked_at')
    .where('expires_at', '>', Date.now())
    .update({
      refresh_hash: hashToken(newRefreshToken),
      expires_at: expiresAt
    });

  return updated === 1;
}

async function revoke(id, userId) {
  return db('auth_sessions')
    .where({ id, user_id: userId })
    .whereNull('revoked_at')
    .update({ revoked_at: Date.now() });
}

module.exports = {
  create,
  findActive,
  rotate,
  revoke
};
