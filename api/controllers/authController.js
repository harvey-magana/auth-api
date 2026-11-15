require('dotenv').config();
const Users = require('../models/usersModel');
const bcryptjs = require('bcryptjs');
const { generateAccessToken, generateRefreshToken } = require('../utils/utils.tokens');
const crypto = require('crypto');
const AuthSessions = require('../models/authSessionsModel');

const {
  generateAccessToken,
  generateRefreshToken,
  verifyRefreshToken
} = require('../utils/utils.tokens');

const REFRESH_TTL_MS = 24 * 60 * 60 * 1000;

// new register function start

exports.register = async (req, res, next) => {
  try {
    const { username, email, password } = req.body;

    const existingUser = await Users.findOne({ username }).first();

    if (existingUser) {
      return res.status(400).json({
        message: 'Username taken...'
      });
    }

    const salt = await bcryptjs.genSalt(10);
    const hashpassword = await bcryptjs.hash(password, salt);

    const newUser = await Users.add({
      username,
      email,
      password: hashpassword,
      role: 'reader'
    });

    return res.status(201).json({
      id: newUser.id,
      username: newUser.username,
      email: newUser.email,
      role: newUser.role
    });
  } catch (error) {
    return next(error);
  }
};

// updated login function 
exports.login = async (req, res, next) => {
  try {
    const { username, password } = req.body;

    const user = await Users.findOne({ username }).first();

    if (!user || !(await bcryptjs.compare(password, user.password))) {
      return res.status(401).json({
        message: 'Invalid username or password.'
      });
    }

    const sessionId = crypto.randomUUID();
    const token = generateAccessToken(user, sessionId);
    const refreshToken = generateRefreshToken(user, sessionId);

    await AuthSessions.create({
      id: sessionId,
      userId: user.id,
      refreshToken,
      expiresAt: Date.now() + REFRESH_TTL_MS
    });

    req.session.isLoggedIn = true;
    req.session.user = {
      id: user.id,
      username: user.username,
      role: user.role
    };
    req.session.verified = null;

    return res.status(201).json({
      data: {
        id: user.id,
        loggedIn: true,
        username: user.username,
        role: user.role,
        token,
        refreshToken
      }
    });
  } catch (error) {
    return next(error);
  }
};

// updated refreshtoken function
exports.refresh = async (req, res, next) => {
  const refreshToken = req.body?.refreshToken;

  if (typeof refreshToken !== 'string' || !refreshToken) {
    return res.status(401).json({
      message: 'Valid refresh token required'
    });
  }

  let decoded;

  try {
    decoded = verifyRefreshToken(refreshToken);
  } catch (error) {
    return res.status(401).json({
      message: 'Invalid or expired refresh token'
    });
  }

  try {
    const [user] = await Users.findById(decoded.id);

    if (!user) {
      return res.status(401).json({
        message: 'Refresh token is no longer valid'
      });
    }

    const newRefreshToken = generateRefreshToken(
      user,
      decoded.sid
    );

    const rotated = await AuthSessions.rotate({
      id: decoded.sid,
      userId: decoded.id,
      oldRefreshToken: refreshToken,
      newRefreshToken,
      expiresAt: Date.now() + REFRESH_TTL_MS
    });

    if (!rotated) {
      return res.status(401).json({
        message: 'Refresh token has expired, been revoked or already used'
      });
    }

    const token = generateAccessToken(user, decoded.sid);

    return res.status(200).json({
      token,
      refreshToken: newRefreshToken
    });
  } catch (error) {
    return next(error);
  }
};

// to be replaced 
exports.checkToken = async (req, res, next) => {
	const token = req.headers['authorization'].split(' ')[1];
	try {
		if (token) {
			const decoded = await jwt_decode(token);

			if ((decoded.exp * 1000) < Date.now()) {
				res.status(200).json({
					token_expiration: decoded.exp, 
					token_issue: decoded.iat
				});
				next();
			} else {
				res.status(200).json({
					message: 'Token still valid'
				});
			}
		}
	} catch (error) {
		return next();
	}
};
// to be replaced 
exports.logout = async (req, res, next) => {
	let sessionData = req.session;
	try {
		if(req.session) {
			req.session.isLoggedIn = false;
			req.session.user = null;

			sessionData.destroy(err => {
				if (err) {
					res.status(400).json({
						message: 'Unable to log out.'
					});
				}
				res.status(200).send('Logout successful');
			});
		} else {
			res.end();
		}
	} catch (error) {
		next(error.message);
	}
};