// this file has been rewritten with two new functions: 
// First, an access token will be valid for 15 minutes
// Second, every protected request now checks the current database role and authentication-session status.
require('dotenv').config();

const crypto = require('crypto');
const jwt = require('jsonwebtoken');
const fs = require('fs');
const path = require('path');

const Users = require('../models/usersModel');
const AuthSessions = require('../models/authSessionsModel');

const privateKey = fs.readFileSync(
  path.join(__dirname, 'keys', 'rsa.key'),
  'utf8'
);

const publicKey = fs.readFileSync(
  path.join(__dirname, 'keys', 'rsa.key.pub'),
  'utf8'
);

const ISSUER = 'auth-api';

function generateAccessToken(user, sessionId) {
  return jwt.sign(
    {
      id: user.id,
      username: user.username,
      role: user.role,
      token_use: 'access',
      sid: sessionId
    },
    privateKey,
    {
      algorithm: 'RS256',
      expiresIn: '15m',
      issuer: ISSUER,
      audience: 'auth-api-access',
      jwtid: crypto.randomUUID()
    }
  );
}

function generateRefreshToken(user, sessionId) {
  return jwt.sign(
    {
      id: user.id,
      token_use: 'refresh',
      sid: sessionId
    },
    privateKey,
    {
      algorithm: 'RS256',
      expiresIn: '1d',
      issuer: ISSUER,
      audience: 'auth-api-refresh',
      jwtid: crypto.randomUUID()
    }
  );
}

function verifyTypedToken(token, purpose) {
  const decoded = jwt.verify(token, publicKey, {
    algorithms: ['RS256'],
    issuer: ISSUER,
    audience: `auth-api-${purpose}`
  });

  if (
    decoded.token_use !== purpose ||
    !Number.isSafeInteger(decoded.id) ||
    decoded.id < 1 ||
    typeof decoded.sid !== 'string' ||
    !decoded.sid
  ) {
    throw new Error('Invalid token claims');
  }

  return decoded;
}

function verifyAccessToken(token) {
  return verifyTypedToken(token, 'access');
}

function verifyRefreshToken(token) {
  return verifyTypedToken(token, 'refresh');
}

async function verifyToken(req, res, next) {
  const match = /^Bearer ([^\s]+)$/i.exec(
    req.headers.authorization || ''
  );

  if (!match) {
    return res.status(401).json({
      message: 'Valid Bearer token required'
    });
  }

  let decoded;

  try {
    decoded = verifyAccessToken(match[1]);
  } catch (error) {
    return res.status(401).json({
      message: 'Invalid or expired access token'
    });
  }

  try {
    const session = await AuthSessions.findActive(
      decoded.sid,
      decoded.id
    );

    if (!session) {
      return res.status(401).json({
        message: 'Authentication session expired or revoked'
      });
    }

    const [user] = await Users.findById(decoded.id);

    if (!user) {
      return res.status(401).json({
        message: 'User no longer exists'
      });
    }

    // Use the current database role, not a stale JWT role.
    req.user = {
      ...decoded,
      id: user.id,
      username: user.username,
      role: user.role
    };

    if (req.session) {
      req.session.verified = req.user;
    }

    return next();
  } catch (error) {
    return next(error);
  }
}

module.exports = {
  generateAccessToken,
  generateRefreshToken,
  verifyAccessToken,
  verifyRefreshToken,
  verifyToken
};
