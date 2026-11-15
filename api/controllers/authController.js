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

// new register function end
// to be replaced
exports.login = async (req, res, next) => {
	try {
		const { username, password } = req.body;

		const user = await Users.findOne({ username: username });
		
		if(!user) {
			return res.status(404).json({
				message: 'User not found.'
			});
		}
		
		if (user && bcryptjs.compareSync(password, user[0].password)) {
			let sessionData = req.session;
			if(!req.session.isLoggedIn) {
				req.session.isLoggedIn = true;
				req.session.user = user;
				req.session.verified = null;
			}
			req.session = sessionData;

			const accessToken = generateAccessToken(user[0]);
			const refreshToken = generateRefreshToken(user[0]);

			const response = {
				id: user[0].id,
				loggedIn: sessionData.isLoggedIn,
				username: user[0].username,
				role: user[0].role,
				token: accessToken,
				refreshToken: refreshToken
			};

			tokenList[refreshToken] = response;
			
			res.status(201).json({ data: response });

		} else {
			res.status(401).json({
				message: 'Invalid password.'
			});
		}

	} catch (error) {
		next(error.message);
	}
};
// to be replaced 
exports.refresh = async (req, res, next) => {
	try {
		const postData = req.body;
		
		if ((postData.refreshToken) && (postData.refreshToken in tokenList)) {
			const user = {
				username: postData.username,
				email: postData.email
			};

			const token = jwt.sign(user, process.env.ACCESS_TOKEN_SECRET, { expiresIn: '5h' });
			const response = {
				token: token
			};

			tokenList[postData.refreshToken].token = token; 
			res.status(201).json(response);
		}

		next();
	} catch (error) {
		res.status(500).json(error.message);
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