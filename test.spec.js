const server = require('./api/server');
const request = require('supertest');
const db = require('./api/db/dbConfig');
const bcryptjs = require('bcryptjs');
const Comments = require('./api/models/commentsModel');

const userPayload = {
	username: 'herman',
	email: 'herman@test.co',
	password: 'password1',
	confirm_password: 'password1'
};

const sharp = require('sharp');

const {
  avatarPath,
  storedAvatarName,
  removeAvatar
} = require('./api/utils/avatarStorage');

const fs = require('node:fs/promises');

async function getCsrfToken(agent) {
	const response = await agent.get('/api/csrf-token');

	if (response.status !== 200 || !response.body.csrfToken) {
		throw new Error(`CSRF token request failed: ${response.status} ${JSON.stringify(response.body)}`);
	}

	return response.body.csrfToken;
}

beforeAll(async () => {
	await db.migrate.latest();
	await db.seed.run();
});

afterAll(async () => {
	await db.migrate.rollback();
	await db.destroy();
});

describe('auth', () => {
	it('loads successfully', async () => {
		const agent = request.agent(server);
		const csrfToken = await getCsrfToken(agent);

		const response = await agent
			.post('/api/auth/register')
			.send(userPayload)
			.set('Accept', 'application/json')
			.set('Content-Type', 'application/json')
			.set('X-CSRF-Token', csrfToken);

		expect(response.status).toBe(201);
	});

	it('successfully logs in', async () => {
		const agent = request.agent(server);
		const csrfToken = await getCsrfToken(agent);

		const response = await agent
			.post('/api/auth/login')
			.set('Accept', 'application/json')
			.set('Content-Type', 'application/json')
			.set('X-CSRF-Token', csrfToken)
			.send({ username: userPayload.username, password: userPayload.password });

		expect(response.status).toBe(201);
		expect(response._body.data).toHaveProperty('token');
	});

	// recommended improvement: add a test for logout functionality
	it('prevents role escalation during registration', async () => {
		const agent = request.agent(server);
		const csrfToken = await getCsrfToken(agent);

		const response = await agent
			.post('/api/auth/register')
			.set('Accept', 'application/json')
			.set('X-CSRF-Token', csrfToken)
			.send({
			username: 'role_attack_probe',
			email: 'role_attack_probe@example.com',
			password: 'password123',
			confirm_password: 'password123',
			role: 'editor',
			image_path: '/tmp/untrusted-avatar.jpg'
			});

		expect(response.status).toBe(201);
		expect(response.body.role).toBe('reader');

		// Sensitive fields must never appear in the response.
		expect(response.body).not.toHaveProperty('password');
		expect(response.body).not.toHaveProperty('image_path');

		// Confirm the database stores the correct role.
		const savedUser = await db('users')
			.where({ username: 'role_attack_probe' })
			.first();

		expect(savedUser).toBeDefined();
		expect(savedUser.role).toBe('reader');
		expect(savedUser.image_path).toBeNull();
	});

});

describe('users', () => {
	it('retrieve users', async () => {
		const agent = request.agent(server);
		const csrfToken = await getCsrfToken(agent);

		const user = await agent
			.post('/api/auth/login')
			.set('Accept', 'application/json')
			.set('Content-Type', 'application/json')
			.set('X-CSRF-Token', csrfToken)
			.send({ username: userPayload.username, password: userPayload.password });

		const response = await agent
			.get('/api/users')
			.set('Content-Type', 'application/json')
			.set('Authorization', `Bearer ${user._body.data.token}`);

		expect(response.status).toBe(200);
		expect(response._body.data[0]).toHaveProperty('id');

		for (const user of response.body.data) {
			expect(user).not.toHaveProperty('password');
			expect(user).not.toHaveProperty('image_path');
		}
	});

	it('edit a user', async () => {
		const agent = request.agent(server);
		const csrfToken = await getCsrfToken(agent);

		const user = await agent
			.post('/api/auth/login')
			.set('Accept', 'application/json')
			.set('Content-Type', 'application/json')
			.set('X-CSRF-Token', csrfToken)
			.send({ username: userPayload.username, password: userPayload.password });

		const response = await agent
			.put(`/api/users/${user._body.data.id}`)
			.set('Content-Type', 'application/json')
			.set('Authorization', `Bearer ${user._body.data.token}`)
			.set('X-CSRF-Token', csrfToken)
			.send({ email: 'herman@yahoo.zz' });

		expect(response.status).toBe(201);
		// recommended improvements
		expect(response.body.data).not.toHaveProperty('password');
		expect(response.body.data).not.toHaveProperty('image_path');
	});

	// recommended improvement: jwt and 403
	it('does not expose sensitive fields in a user profile', async () => {
		const agent = request.agent(server);
		const csrfToken = await getCsrfToken(agent);

		const loginResponse = await agent
			.post('/api/auth/login')
			.set('X-CSRF-Token', csrfToken)
			.send({
			username: userPayload.username,
			password: userPayload.password
			});

		expect(loginResponse.status).toBe(201);

		const { id, token } = loginResponse.body.data;

		const response = await agent
			.get(`/api/users/${id}`)
			.set('Authorization', `Bearer ${token}`);

		expect(response.status).toBe(200);

		expect(response.body.data).toEqual(
			expect.objectContaining({
			id,
			username: userPayload.username,
			role: 'reader'
			})
		);

		expect(response.body.data).not.toHaveProperty('password');
		expect(response.body.data).not.toHaveProperty('image_path');
	});

});

describe('posts', () => {
	it('retrieve all posts', async () => {
		const agent = request.agent(server);
		const csrfToken = await getCsrfToken(agent);

		const user = await agent
			.post('/api/auth/login')
			.set('Accept', 'application/json')
			.set('Content-Type', 'application/json')
			.set('X-CSRF-Token', csrfToken)
			.send({ username: userPayload.username, password: userPayload.password });

		const response = await agent
			.get('/api/posts')
			.set('Content-Type', 'application/json')
			.set('Accept', 'application/json')
			.set('Authorization', `Bearer ${user._body.data.token}`);

		expect(response.status).toBe(200);
		expect(response._body[0]).toHaveProperty('post_title');
	});
});

describe('comments', () => {
	it('retrieve all comments', async () => {
		const agent = request.agent(server);
		const csrfToken = await getCsrfToken(agent);

		const user = await agent
			.post('/api/auth/login')
			.set('Accept', 'application/json')
			.set('Content-Type', 'application/json')
			.set('X-CSRF-Token', csrfToken)
			.send({ username: userPayload.username, password: userPayload.password });

		const response = await agent
			.get('/api/comments')
			.set('Content-Type', 'application/json')
			.set('Accept', 'application/json')
			.set('Authorization', `Bearer ${user._body.data.token}`);

		expect(response.status).toBe(200);
		expect(response._body[0]).toHaveProperty('body');
	});
});

// recommended improvement

describe('role administration', () => {
  it('enforces administrator-only role transitions', async () => {
    const password = 'password123';
    const hash = await bcryptjs.hash(password, 10);

    // Test-only privileged accounts. Public registration
    // must never be used to create administrators.
    await db('users').insert([
      {
        username: 'phase1_admin',
        email: 'phase1_admin@example.com',
        password: hash,
        role: 'admin'
      },
      {
        username: 'phase1_target',
        email: 'phase1_target@example.com',
        password: hash,
        role: 'reader'
      }
    ]);

    const admin = await db('users')
      .where({ username: 'phase1_admin' })
      .first();

    const target = await db('users')
      .where({ username: 'phase1_target' })
      .first();

    const adminAgent = request.agent(server);
    const targetAgent = request.agent(server);

    const adminCsrf = await getCsrfToken(adminAgent);
    const targetCsrf = await getCsrfToken(targetAgent);

    const adminLogin = await adminAgent
      .post('/api/auth/login')
      .set('X-CSRF-Token', adminCsrf)
      .send({ username: admin.username, password });

    const targetLogin = await targetAgent
      .post('/api/auth/login')
      .set('X-CSRF-Token', targetCsrf)
      .send({ username: target.username, password });

    expect(adminLogin.status).toBe(201);
    expect(targetLogin.status).toBe(201);

    const adminToken = adminLogin.body.data.token;
    const targetToken = targetLogin.body.data.token;

    const roleRequest = (agent, token, csrf, action, id) =>
      agent
        .put(`/api/users/${action}/${id}`)
        .set('Authorization', `Bearer ${token}`)
        .set('X-CSRF-Token', csrf);

    // Reader cannot promote themselves.
    const readerAttempt = await roleRequest(
      targetAgent, targetToken, targetCsrf,
      'upgrade', target.id
    );
    expect(readerAttempt.status).toBe(403);

    // Admin cannot modify their own role.
    const selfAttempt = await roleRequest(
      adminAgent, adminToken, adminCsrf,
      'downgrade', admin.id
    );
    expect(selfAttempt.status).toBe(403);

    // Invalid and nonexistent user IDs are rejected.
    const invalidId = await roleRequest(
      adminAgent, adminToken, adminCsrf,
      'upgrade', 'invalid'
    );
    expect(invalidId.status).toBe(400);

    const missingUser = await roleRequest(
      adminAgent, adminToken, adminCsrf,
      'upgrade', 99999999
    );
    expect(missingUser.status).toBe(404);

    // Request body cannot dictate the assigned role.
    const firstPromotion = await roleRequest(
      adminAgent, adminToken, adminCsrf,
      'upgrade', target.id
    ).send({ role: 'admin' });

    expect(firstPromotion.status).toBe(200);
    expect(firstPromotion.body.data.role).toBe('moderator');
    expect(firstPromotion.body.data).not.toHaveProperty('password');

    const secondPromotion = await roleRequest(
      adminAgent, adminToken, adminCsrf,
      'upgrade', target.id
    );
    expect(secondPromotion.status).toBe(200);
    expect(secondPromotion.body.data.role).toBe('editor');

    const maximumRole = await roleRequest(
      adminAgent, adminToken, adminCsrf,
      'upgrade', target.id
    );
    expect(maximumRole.status).toBe(409);

    // Downgrades work only through approved transitions.
    const firstDowngrade = await roleRequest(
      adminAgent, adminToken, adminCsrf,
      'downgrade', target.id
    );
    expect(firstDowngrade.status).toBe(200);
    expect(firstDowngrade.body.data.role).toBe('moderator');

    const secondDowngrade = await roleRequest(
      adminAgent, adminToken, adminCsrf,
      'downgrade', target.id
    );
    expect(secondDowngrade.status).toBe(200);
    expect(secondDowngrade.body.data.role).toBe('reader');

    // An old JWT must not preserve administrator privileges.
    await db('users')
      .where({ id: admin.id })
      .update({ role: 'reader' });

    const staleAdminToken = await roleRequest(
      adminAgent, adminToken, adminCsrf,
      'upgrade', target.id
    );

    expect(staleAdminToken.status).toBe(403);
  });
});

// new test case that tests the entire token lifecycle through Express
describe('token lifecycle', () => {
  it('verifies, rotates and revokes authentication tokens', async () => {
    const agent = request.agent(server);
    const csrfToken = await getCsrfToken(agent);

    const login = await agent
      .post('/api/auth/login')
      .set('X-CSRF-Token', csrfToken)
      .send({
        username: userPayload.username,
        password: userPayload.password
      });

    expect(login.status).toBe(201);

    const originalAccess = login.body.data.token;
    const originalRefresh = login.body.data.refreshToken;

    // A valid access token passes signature verification.
    const validCheck = await agent
      .get('/api/auth/check_token')
      .set('Authorization', `Bearer ${originalAccess}`);

    expect(validCheck.status).toBe(200);

    // A refresh token cannot authenticate API requests.
    const wrongPurpose = await agent
      .get('/api/users')
      .set('Authorization', `Bearer ${originalRefresh}`);

    expect(wrongPurpose.status).toBe(401);

    // Refreshing issues a replacement token pair.
    const refreshed = await agent
      .post('/api/auth/refresh_token')
      .set('X-CSRF-Token', csrfToken)
      .send({ refreshToken: originalRefresh });

    expect(refreshed.status).toBe(200);
    expect(refreshed.body.token).toBeDefined();
    expect(refreshed.body.refreshToken).toBeDefined();
    expect(refreshed.body.refreshToken).not.toBe(originalRefresh);

    // The old refresh token cannot be reused.
    const replay = await agent
      .post('/api/auth/refresh_token')
      .set('X-CSRF-Token', csrfToken)
      .send({ refreshToken: originalRefresh });

    expect(replay.status).toBe(401);

    // The replacement access token works.
    const activeAccess = await agent
      .get('/api/users')
      .set(
        'Authorization',
        `Bearer ${refreshed.body.token}`
      );

    expect(activeAccess.status).toBe(200);

    // Logout revokes the database-backed session.
    const logout = await agent
      .delete('/api/auth/logout')
      .set('X-CSRF-Token', csrfToken)
      .set(
        'Authorization',
        `Bearer ${refreshed.body.token}`
      );

    expect(logout.status).toBe(200);

    // The access token is now rejected.
    const revokedAccess = await agent
      .get('/api/users')
      .set(
        'Authorization',
        `Bearer ${refreshed.body.token}`
      );

    expect(revokedAccess.status).toBe(401);

    // Obtain a new CSRF token after destroying the session.
    const newCsrfToken = await getCsrfToken(agent);

    // The last refresh token is also rejected.
    const revokedRefresh = await agent
      .post('/api/auth/refresh_token')
      .set('X-CSRF-Token', newCsrfToken)
      .send({
        refreshToken: refreshed.body.refreshToken
      });

    expect(revokedRefresh.status).toBe(401);
  });
});

// added to test

describe('post and comment ownership', () => {
  it('prevents forged authorship and cross-user mutations', async () => {
    const password = 'password123';
    const hash = await bcryptjs.hash(password, 10);

    await db('users').insert([
      {
        username: 'phase5_owner',
        email: 'phase5_owner@example.com',
        password: hash,
        role: 'reader'
      },
      {
        username: 'phase5_other',
        email: 'phase5_other@example.com',
        password: hash,
        role: 'reader'
      }
    ]);

    const owner = await db('users')
      .where({ username: 'phase5_owner' }).first();
    const other = await db('users')
      .where({ username: 'phase5_other' }).first();

    async function authenticate(username) {
      const agent = request.agent(server);
      const csrf = await getCsrfToken(agent);

      const login = await agent
        .post('/api/auth/login')
        .set('X-CSRF-Token', csrf)
        .send({ username, password });

      expect(login.status).toBe(201);

      return { agent, csrf, token: login.body.data.token };
    }

    const a = await authenticate(owner.username);
    const b = await authenticate(other.username);

    const post = await a.agent
      .post(`/api/posts/${owner.id}`)
      .set('Authorization', `Bearer ${a.token}`)
      .set('X-CSRF-Token', a.csrf)
      .send({
        post_title: 'Ownership test',
        post_body: 'Original content',
        user_id: other.id
      });

    expect(post.status).toBe(201);
    expect(post.body.post.user_id).toBe(owner.id);

    const postId = post.body.post.id;

    const forgedCreate = await b.agent
      .post(`/api/posts/${owner.id}`)
      .set('Authorization', `Bearer ${b.token}`)
      .set('X-CSRF-Token', b.csrf)
      .send({
        post_title: 'Forged post',
        post_body: 'Not allowed'
      });

    expect(forgedCreate.status).toBe(403);

    const forgedUpdate = await b.agent
      .put(`/api/posts/${postId}`)
      .set('Authorization', `Bearer ${b.token}`)
      .set('X-CSRF-Token', b.csrf)
      .send({
        post_title: 'Unauthorized',
        post_body: 'Changed content',
        user_id: other.id
      });

    expect(forgedUpdate.status).toBe(403);

    const forgedDelete = await b.agent
      .delete(`/api/posts/${postId}`)
      .set('Authorization', `Bearer ${b.token}`)
      .set('X-CSRF-Token', b.csrf)
      .send({ user_id: other.id });

    expect(forgedDelete.status).toBe(403);

    const comment = await a.agent
      .post(`/api/comments/${owner.id}`)
      .set('Authorization', `Bearer ${a.token}`)
      .set('X-CSRF-Token', a.csrf)
      .send({
        post_id: postId,
        body: 'Original comment',
        user_id: other.id
      });

    expect(comment.status).toBe(201);
    expect(comment.body.user_id).toBe(owner.id);

    const commentId = comment.body.id;

    const forgedCommentUpdate = await b.agent
      .put(`/api/comments/${commentId}`)
      .set('Authorization', `Bearer ${b.token}`)
      .set('X-CSRF-Token', b.csrf)
      .send({
        body: 'Unauthorized change',
        user_id: other.id
      });

    expect(forgedCommentUpdate.status).toBe(403);

    const forgedCommentDelete = await b.agent
      .delete(`/api/comments/${commentId}`)
      .set('Authorization', `Bearer ${b.token}`)
      .set('X-CSRF-Token', b.csrf)
      .send({ user_id: other.id });

    expect(forgedCommentDelete.status).toBe(403);

    const savedPost = await db('posts')
      .where({ id: postId }).first();

    const savedComment = await db('comments')
      .where({ id: commentId }).first();

    expect(savedPost.user_id).toBe(owner.id);
    expect(savedPost.post_title).toBe('Ownership test');
    expect(savedComment.user_id).toBe(owner.id);
    expect(savedComment.body).toBe('Original comment');
  });
});


describe('profile authorization', () => {
  it('enforces profile ownership and protects privileged accounts', async () => {
    const password = 'password123';
    const hash = await bcryptjs.hash(password, 10);

    await db('users').insert([
      {
        username: 'phase5b_reader',
        email: 'phase5b_reader@example.com',
        password: hash,
        role: 'reader'
      },
      {
        username: 'phase5b_other',
        email: 'phase5b_other@example.com',
        password: hash,
        role: 'reader'
      },
      {
        username: 'phase5b_editor',
        email: 'phase5b_editor@example.com',
        password: hash,
        role: 'editor'
      },
      {
        username: 'phase5b_admin',
        email: 'phase5b_admin@example.com',
        password: hash,
        role: 'admin'
      }
    ]);

    const getUser = username =>
      db('users').where({ username }).first();

    const reader = await getUser('phase5b_reader');
    const other = await getUser('phase5b_other');
    const admin = await getUser('phase5b_admin');

    async function authenticate(username) {
      const agent = request.agent(server);
      const csrf = await getCsrfToken(agent);

      const response = await agent
        .post('/api/auth/login')
        .set('X-CSRF-Token', csrf)
        .send({ username, password });

      expect(response.status).toBe(201);

      return {
        agent,
        csrf,
        token: response.body.data.token
      };
    }

    const readerAuth = await authenticate('phase5b_reader');
    const editorAuth = await authenticate('phase5b_editor');

    const send = (auth, method, url, body) => {
      let operation = auth.agent[method](url)
        .set('Authorization', `Bearer ${auth.token}`)
        .set('X-CSRF-Token', auth.csrf);

      if (body !== undefined) {
        operation = operation.send(body);
      }

      return operation;
    };

    // Reading one's own profile is allowed.
    const ownProfile = await send(
      readerAuth, 'get', `/api/users/${reader.id}`
    );
    expect(ownProfile.status).toBe(200);
    expect(ownProfile.body.data).not.toHaveProperty('password');

    // A reader cannot access another user's private profile.
    const otherProfile = await send(
      readerAuth, 'get', `/api/users/${other.id}`
    );
    expect(otherProfile.status).toBe(403);

    // A reader cannot modify another account.
    const crossUpdate = await send(
      readerAuth, 'put', `/api/users/${other.id}`,
      { email: 'forged@example.com' }
    );
    expect(crossUpdate.status).toBe(403);

    const crossDelete = await send(
      readerAuth, 'delete', `/api/users/${other.id}`
    );
    expect(crossDelete.status).toBe(403);

    // Protected fields cannot be changed through profile updates.
    const privilegeAttempt = await send(
      readerAuth, 'put', `/api/users/${reader.id}`,
      {
        email: 'phase5b_new@example.com',
        role: 'admin',
        image_path: '/tmp/forged.jpg'
      }
    );
    expect(privilegeAttempt.status).toBe(400);

    // An ordinary email update remains supported.
    const ownUpdate = await send(
      readerAuth, 'put', `/api/users/${reader.id}`,
      { email: 'phase5b_new@example.com' }
    );
    expect(ownUpdate.status).toBe(201);
    expect(ownUpdate.body.data).not.toHaveProperty('password');

    const savedReader = await db('users')
      .where({ id: reader.id }).first();

    expect(savedReader.email).toBe('phase5b_new@example.com');
    expect(savedReader.role).toBe('reader');
    expect(savedReader.image_path).toBeNull();

    // Malformed IDs and nonexistent users return explicit errors.
    const invalidId = await send(
      editorAuth, 'get', '/api/users/invalid'
    );
    expect(invalidId.status).toBe(400);

    const missingUser = await send(
      editorAuth, 'get', '/api/users/99999999'
    );
    expect(missingUser.status).toBe(404);

    // An editor may manage an ordinary user's email.
    const editorUpdate = await send(
      editorAuth, 'put', `/api/users/${other.id}`,
      { email: 'phase5b_edited@example.com' }
    );
    expect(editorUpdate.status).toBe(201);

    // Editor privileges do not extend to admin accounts.
    const adminUpdate = await send(
      editorAuth, 'put', `/api/users/${admin.id}`,
      { email: 'compromised@example.com' }
    );
    expect(adminUpdate.status).toBe(403);

    const adminDelete = await send(
      editorAuth, 'delete', `/api/users/${admin.id}`
    );
    expect(adminDelete.status).toBe(403);

    // added to replace previous editorDelete function
    const editorDelete = await send(
      editorAuth, 'delete', `/api/users/${other.id}`
    );

    expect(editorDelete.status).toBe(200);

    const deletedUser = await db('users')
      .where({ id: other.id }).first();

    expect(deletedUser).toBeUndefined();

    // The protected administrator remains unchanged.
    const savedAdmin = await db('users')
      .where({ id: admin.id }).first();

    expect(savedAdmin).toBeDefined();
    expect(savedAdmin.role).toBe('admin');
    expect(savedAdmin.email).toBe('phase5b_admin@example.com');
  });
});


describe('related comment queries', () => {
  it('returns comments by author with correct post details', async () => {
    const author = await db('users')
      .where({ username: userPayload.username })
      .first();

    expect(author).toBeDefined();

    // Create a second post to distinguish post ownership
    // from comment authorship.
    await db('posts').insert({
      id: 910003,
      user_id: author.id,
      post_title: 'Related query fixture',
      post_body: 'Another post'
    });

    await db('comments').insert([
      {
        id: 910001,
        user_id: author.id,
        post_id: 200,
        body: 'Comment on the seeded post'
      },
      {
        id: 910002,
        user_id: 300,
        post_id: 910003,
        body: 'Seeded user comments on another post'
      }
    ]);

    const agent = request.agent(server);
    const csrfToken = await getCsrfToken(agent);

    const login = await agent
      .post('/api/auth/login')
      .set('X-CSRF-Token', csrfToken)
      .send({
        username: userPayload.username,
        password: userPayload.password
      });

    expect(login.status).toBe(201);

    const token = login.body.data.token;

    const ownComments = await agent
      .get(`/api/post_comment/${author.id}`)
      .set('Authorization', `Bearer ${token}`);

    expect(ownComments.status).toBe(200);
    expect(ownComments.body).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          id: 910001,
          user_id: author.id,
          post_id: 200,
          post_title: 'Node is awesome'
        })
      ])
    );

    expect(
      ownComments.body.some(comment => comment.id === 910002)
    ).toBe(false);

    // The seeded user authored comments on two posts,
    // including a post belonging to another user.
    const seededComments = await agent
      .get('/api/post_comment/300')
      .set('Authorization', `Bearer ${token}`);

    expect(seededComments.status).toBe(200);

    const ids = seededComments.body.map(comment => comment.id);

    expect(ids).toContain(100);
    expect(ids).toContain(910002);

    // Reject invalid identifiers.
    const invalid = await agent
      .get('/api/post_comment/invalid')
      .set('Authorization', `Bearer ${token}`);

    expect(invalid.status).toBe(400);

    // Authentication is mandatory.
    const unauthenticated = await request(server)
      .get('/api/post_comment/300');

    expect(unauthenticated.status).toBe(401);

    // Verify the corrected joined comment-detail query.
    const detail = await Comments.findCommentById(910001);

    expect(detail).toEqual(
      expect.objectContaining({
        id: 910001,
        user_id: author.id,
        post_id: 200,
        post: 'Node is awesome'
      })
    );
  });
});


describe('related user-post queries', () => {
  it('joins comments to their posts without leaking user data', async () => {
    const author = await db('users')
      .where({ username: userPayload.username })
      .first();

    expect(author).toBeDefined();

    await db('posts').insert([
      {
        id: 910010,
        user_id: author.id,
        post_title: 'Author post with comment',
        post_body: 'Post content'
      },
      {
        id: 910011,
        user_id: author.id,
        post_title: 'Author post without comment',
        post_body: 'Another post'
      },
      {
        id: 910012,
        user_id: 300,
        post_title: 'Another user post',
        post_body: 'Different author'
      }
    ]);

    await db('comments').insert([
      {
        id: 910013,
        post_id: 910010,
        user_id: 300,
        body: 'Comment from another user'
      },
      {
        id: 910014,
        post_id: 910012,
        user_id: author.id,
        body: 'Author comments on someone else post'
      }
    ]);

    const agent = request.agent(server);
    const csrf = await getCsrfToken(agent);

    const login = await agent
      .post('/api/auth/login')
      .set('X-CSRF-Token', csrf)
      .send({
        username: userPayload.username,
        password: userPayload.password
      });

    expect(login.status).toBe(201);

    const token = login.body.data.token;

    const response = await agent
      .get(`/api/user_post/${author.id}`)
      .set('Authorization', `Bearer ${token}`);

    expect(response.status).toBe(200);

    expect(response.body).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          id: 910010,
          user_id: author.id,
          comment_id: 910013,
          comment_author_id: 300,
          body: 'Comment from another user'
        }),
        expect.objectContaining({
          id: 910011,
          user_id: author.id,
          comment_id: null
        })
      ])
    );

    // A comment written by the author on someone else's
    // post must not cause that post to appear here.
    expect(
      response.body.some(row => row.id === 910012)
    ).toBe(false);

    // The query must not expose internal user fields.
    for (const row of response.body) {
      expect(row).not.toHaveProperty('image_path');
      expect(row).not.toHaveProperty('password');
      expect(row.user_id).toBe(author.id);
    }

    // Confirm the other user's post is associated with
    // the correct comment, regardless of comment author.
    const otherPosts = await agent
      .get('/api/user_post/300')
      .set('Authorization', `Bearer ${token}`);

    expect(otherPosts.status).toBe(200);

    expect(otherPosts.body).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          id: 910012,
          comment_id: 910014,
          comment_author_id: author.id
        })
      ])
    );

    const invalid = await agent
      .get('/api/user_post/invalid')
      .set('Authorization', `Bearer ${token}`);

    expect(invalid.status).toBe(400);

    const unauthenticated = await request(server)
      .get(`/api/user_post/${author.id}`);

    expect(unauthenticated.status).toBe(401);
  });
});


describe('comment foreign key integrity', () => {
  it('rejects orphaned comments and cascades post deletion', async () => {
    const postId = 920020;
    const commentId = 920021;

    await db('posts').insert({
      id: postId,
      user_id: 300,
      post_title: 'Foreign key test',
      post_body: 'Post with a comment'
    });

    await db('comments').insert({
      id: commentId,
      user_id: 300,
      post_id: postId,
      body: 'This comment belongs to the test post'
    });

    // The database must reject a nonexistent post.
    await expect(
      db('comments').insert({
        id: 920022,
        user_id: 300,
        post_id: 99999999,
        body: 'Orphaned comment attempt'
      })
    ).rejects.toThrow();

    // Deleting the parent should cascade to its comments.
    await db('posts')
      .where({ id: postId })
      .del();

    const deletedComment = await db('comments')
      .where({ id: commentId })
      .first();

    expect(deletedComment).toBeUndefined();
  });
});


describe('avatar upload security', () => {
  it('enforces ownership and validates image content', async () => {
    const user = await db('users')
      .where({ username: userPayload.username })
      .first();

    expect(user).toBeDefined();

    const agent = request.agent(server);
    const csrf = await getCsrfToken(agent);

    const login = await agent
      .post('/api/auth/login')
      .set('X-CSRF-Token', csrf)
      .send({
        username: userPayload.username,
        password: userPayload.password
      });

    expect(login.status).toBe(201);

    const token = login.body.data.token;

    const image = await sharp({
      create: {
        width: 8,
        height: 8,
        channels: 3,
        background: { r: 20, g: 80, b: 140 }
      }
    }).png().toBuffer();

    const upload = (id, data, name) => agent
      .put(`/api/users/${id}/upload`)
      .set('Authorization', `Bearer ${token}`)
      .set('X-CSRF-Token', csrf)
      .attach('avatar', data, name);

    let savedName = null;

    try {
      // Another user's avatar cannot be modified.
      const forbidden = await upload(300, image, 'avatar.png');
      expect(forbidden.status).toBe(403);

      // A disguised text file is not a valid image.
      const invalid = await upload(
        user.id,
        Buffer.from('This is not an image'),
        'fake.png'
      );

      expect(invalid.status).toBe(422);

      // Upload a real PNG; the server converts it to JPEG.
      const valid = await upload(user.id, image, 'avatar.png');

      expect(valid.status).toBe(200);
      expect(valid.body).not.toHaveProperty('image_path');

      const savedUser = await db('users')
        .where({ id: user.id })
        .first();

      savedName = storedAvatarName(savedUser.image_path);

      expect(savedName).toMatch(/^[a-f0-9]{32}\.jpg$/);

      const savedBytes = await fs.readFile(
        avatarPath(savedName)
      );

      const metadata = await sharp(savedBytes).metadata();

      expect(metadata.format).toBe('jpeg');
      expect(metadata.width).toBeLessThanOrEqual(256);
      expect(metadata.height).toBeLessThanOrEqual(256);

    } finally {
      // Restore the fixture and remove its test-only file.
      await db('users')
        .where({ id: user.id })
        .update({ image_path: null });

      if (savedName) {
        await removeAvatar(savedName);
      }
    }
  });
});

// This test validates successful retrieval, actual JPEG output, replacement, cleanup of
// old files, unauthorized deletion, and successful removal.
describe('avatar lifecycle', () => {
  it('retrieves, replaces and deletes managed avatars securely', async () => {
    const user = await db('users')
      .where({ username: userPayload.username })
      .first();

    expect(user).toBeDefined();

    const agent = request.agent(server);
    const csrf = await getCsrfToken(agent);

    const login = await agent
      .post('/api/auth/login')
      .set('X-CSRF-Token', csrf)
      .send({
        username: userPayload.username,
        password: userPayload.password
      });

    expect(login.status).toBe(201);

    const token = login.body.data.token;
    const savedNames = [];

    const headers = operation => operation
      .set('Authorization', `Bearer ${token}`)
      .set('X-CSRF-Token', csrf);

    const makeImage = (red, green, blue) =>
      sharp({
        create: {
          width: 16,
          height: 16,
          channels: 3,
          background: {
            r: red,
            g: green,
            b: blue
          }
        }
      }).png().toBuffer();

    try {
      const firstImage = await makeImage(200, 20, 20);
      const secondImage = await makeImage(20, 20, 200);

      const firstUpload = await headers(
        agent.put(`/api/users/${user.id}/upload`)
      ).attach('avatar', firstImage, 'first.png');

      expect(firstUpload.status).toBe(200);

      const firstRecord = await db('users')
        .where({ id: user.id })
        .first();

      const firstName = storedAvatarName(firstRecord.image_path);

      expect(firstName).toMatch(/^[a-f0-9]{32}\.jpg$/);
      savedNames.push(firstName);

      // The retrieval endpoint returns JPEG content.
      const retrieved = await headers(
        agent.get(`/api/users/${user.id}/upload`)
      );

      expect(retrieved.status).toBe(200);
      expect(retrieved.headers['content-type'])
        .toMatch(/^image\/jpeg/);
      expect(retrieved.headers['cache-control'])
        .toContain('no-store');

      expect(Buffer.isBuffer(retrieved.body)).toBe(true);

      const metadata = await sharp(retrieved.body).metadata();
      expect(metadata.format).toBe('jpeg');

      // Replace the first avatar with a different image.
      const replacement = await headers(
        agent.put(`/api/users/${user.id}/upload`)
      ).attach('avatar', secondImage, 'second.png');

      expect(replacement.status).toBe(200);

      const secondRecord = await db('users')
        .where({ id: user.id })
        .first();

      const secondName = storedAvatarName(secondRecord.image_path);

      expect(secondName).toMatch(/^[a-f0-9]{32}\.jpg$/);
      expect(secondName).not.toBe(firstName);

      savedNames.push(secondName);

      // The old managed file should no longer exist.
      await expect(
        fs.access(avatarPath(firstName))
      ).rejects.toMatchObject({ code: 'ENOENT' });

      // Other users cannot delete this user's avatar.
      const forbidden = await headers(
        agent.patch('/api/users/300/upload')
      );

      expect(forbidden.status).toBe(403);

      // Remove the replacement avatar.
      const deleted = await headers(
        agent.patch(`/api/users/${user.id}/upload`)
      );

      expect(deleted.status).toBe(200);

      const finalRecord = await db('users')
        .where({ id: user.id })
        .first();

      expect(finalRecord.image_path).toBeNull();

      await expect(
        fs.access(avatarPath(secondName))
      ).rejects.toMatchObject({ code: 'ENOENT' });

      const missing = await headers(
        agent.get(`/api/users/${user.id}/upload`)
      );

      expect(missing.status).toBe(404);

      // A legacy absolute path must never be served.
      const legacy = await headers(
        agent.get('/api/users/300/upload')
      );

      expect(legacy.status).toBe(404);

      const unauthenticated = await request(server)
        .get(`/api/users/${user.id}/upload`);

      expect(unauthenticated.status).toBe(401);
    } finally {
      await db('users')
        .where({ id: user.id })
        .update({ image_path: null });

      for (const name of savedNames) {
        await removeAvatar(name);
      }
    }
  });
});

// This test creates a temporary user, uploads a valid avatar, deletes the account, and
// confirms both the database record and managed image file are gone.
describe('avatar cleanup on account deletion', () => {
  it('removes the managed avatar when an account is deleted', async () => {
    const password = 'password123';
    const hash = await bcryptjs.hash(password, 10);

    await db('users').insert({
      username: 'phase7_delete',
      email: 'phase7_delete@example.com',
      password: hash,
      role: 'reader'
    });

    const user = await db('users')
      .where({ username: 'phase7_delete' })
      .first();

    const agent = request.agent(server);
    let savedName = null;

    try {
      const csrf = await getCsrfToken(agent);

      const login = await agent
        .post('/api/auth/login')
        .set('X-CSRF-Token', csrf)
        .send({ username: user.username, password });

      expect(login.status).toBe(201);

      const token = login.body.data.token;

      const image = await sharp({
        create: {
          width: 12,
          height: 12,
          channels: 3,
          background: { r: 80, g: 120, b: 180 }
        }
      }).png().toBuffer();

      const upload = await agent
        .put(`/api/users/${user.id}/upload`)
        .set('Authorization', `Bearer ${token}`)
        .set('X-CSRF-Token', csrf)
        .attach('avatar', image, 'avatar.png');

      expect(upload.status).toBe(200);

      const savedUser = await db('users')
        .where({ id: user.id })
        .first();

      savedName = storedAvatarName(savedUser.image_path);

      expect(savedName).toMatch(/^[a-f0-9]{32}\.jpg$/);

      await fs.access(avatarPath(savedName));

      const deletion = await agent
        .delete(`/api/users/${user.id}`)
        .set('Authorization', `Bearer ${token}`)
        .set('X-CSRF-Token', csrf);

      expect(deletion.status).toBe(200);
      expect(deletion.body.cleanupPending).toBeUndefined();

      const deletedUser = await db('users')
        .where({ id: user.id })
        .first();

      expect(deletedUser).toBeUndefined();

      await expect(
        fs.access(avatarPath(savedName))
      ).rejects.toMatchObject({ code: 'ENOENT' });
    } finally {
      await db('users')
        .where({ id: user.id })
        .del();

      if (savedName) {
        await removeAvatar(savedName);
      }
    }
  });
});

// These tests check authentication failures, invalid access tokens, missing CSRF
// protection, malformed resource identifiers, and rejected privilege modifications.
describe('security negative-path validation', () => {

  async function authenticate() {
    const agent = request.agent(server);
    const csrf = await getCsrfToken(agent);

    const login = await agent
      .post('/api/auth/login')
      .set('X-CSRF-Token', csrf)
      .send({
        username: userPayload.username,
        password: userPayload.password
      });

    expect(login.status).toBe(201);

    return {
      agent,
      csrf,
      token: login.body.data.token,
      userId: login.body.data.id
    };
  }

  it('rejects invalid registration, credentials and missing CSRF tokens', async () => {
    const agent = request.agent(server);
    const csrf = await getCsrfToken(agent);

    // Registration validation must reject malformed data.
    const invalidRegistration = await agent
      .post('/api/auth/register')
      .set('X-CSRF-Token', csrf)
      .send({
        username: 'ab',
        email: 'not-an-email',
        password: 'short',
        confirm_password: 'different'
      });

    expect(invalidRegistration.status).toBe(400);

    // Correctly formatted but incorrect credentials
    // must not authenticate the caller.
    const invalidLogin = await agent
      .post('/api/auth/login')
      .set('X-CSRF-Token', csrf)
      .send({
        username: userPayload.username,
        password: 'wrongpassword1'
      });

    expect(invalidLogin.status).toBe(401);
    expect(invalidLogin.body).not.toHaveProperty('token');

    // A state-changing request without CSRF protection
    // must be rejected.
    const missingCsrf = await agent
      .post('/api/auth/login')
      .send({
        username: userPayload.username,
        password: userPayload.password
      });

    expect(missingCsrf.status).toBe(403);
  });

  it('rejects requests without valid access tokens', async () => {
    const missingToken = await request(server)
      .get('/api/users');

    expect(missingToken.status).toBe(401);

    const malformedToken = await request(server)
      .get('/api/users')
      .set('Authorization', 'Bearer not-a-valid-jwt');

    expect(malformedToken.status).toBe(401);

    const unsupportedAuthorization = await request(server)
      .get('/api/users')
      .set('Authorization', 'Basic invalid-credentials');

    expect(unsupportedAuthorization.status).toBe(401);
  });

  it('rejects invalid resource fields and malformed identifiers', async () => {
    const { agent, csrf, token, userId } =
      await authenticate();

    const authenticated = operation =>
      operation.set('Authorization', `Bearer ${token}`);

    // Route parameters must contain valid identifiers.
    const invalidPostId = await authenticated(
      agent.get('/api/posts/not-a-number')
    );

    expect(invalidPostId.status).toBe(400);

    const invalidCommentId = await authenticated(
      agent.get('/api/comments/not-a-number')
    );

    expect(invalidCommentId.status).toBe(400);

    // Empty post titles must fail validation.
    const invalidPost = await authenticated(
      agent.post(`/api/posts/${userId}`)
    )
      .set('X-CSRF-Token', csrf)
      .send({
        post_title: '',
        post_body: 'This must not be created'
      });

    expect(invalidPost.status).toBe(400);

    // Oversized comments must fail validation.
    const invalidComment = await authenticated(
      agent.post(`/api/comments/${userId}`)
    )
      .set('X-CSRF-Token', csrf)
      .send({
        post_id: 200,
        body: 'x'.repeat(256)
      });

    expect(invalidComment.status).toBe(400);

    // Profile updates must reject additional fields
    // that attempt to modify privileges.
    const invalidProfile = await authenticated(
      agent.put(`/api/users/${userId}`)
    )
      .set('X-CSRF-Token', csrf)
      .send({
        email: 'modified@example.com',
        role: 'admin'
      });

    expect(invalidProfile.status).toBe(400);

    // Confirm privilege escalation did not occur.
    const savedUser = await db('users')
      .where({ id: userId })
      .first();

    expect(savedUser.role).toBe('reader');
  });
});


describe('authorized post and comment operations', () => {
  async function authenticate(username, password) {
    const agent = request.agent(server);
    const csrf = await getCsrfToken(agent);

    const login = await agent
      .post('/api/auth/login')
      .set('X-CSRF-Token', csrf)
      .send({ username, password });

    expect(login.status).toBe(201);

    return {
      agent,
      csrf,
      token: login.body.data.token,
      userId: login.body.data.id
    };
  }

  it('allows an owner to update and delete their own content', async () => {
    const actor = await authenticate(
      userPayload.username,
      userPayload.password
    );

    let postId;

    const secure = operation => operation
      .set('Authorization', `Bearer ${actor.token}`)
      .set('X-CSRF-Token', actor.csrf);

    try {
      const createdPost = await secure(
        actor.agent.post(`/api/posts/${actor.userId}`)
      ).send({
        post_title: 'Phase 8 original post',
        post_body: 'Original content'
      });

      expect(createdPost.status).toBe(201);
      postId = createdPost.body.post.id;

      const createdComment = await secure(
        actor.agent.post(`/api/comments/${actor.userId}`)
      ).send({
        post_id: postId,
        body: 'Original comment'
      });

      expect(createdComment.status).toBe(201);

      const commentId = createdComment.body.id;

      const updatedPost = await secure(
        actor.agent.put(`/api/posts/${postId}`)
      ).send({
        post_title: 'Phase 8 updated post',
        post_body: 'Updated content'
      });

      expect(updatedPost.status).toBe(200);

      const savedPost = await db('posts')
        .where({ id: postId })
        .first();

      expect(savedPost.post_title).toBe('Phase 8 updated post');
      expect(savedPost.user_id).toBe(actor.userId);

      const updatedComment = await secure(
        actor.agent.put(`/api/comments/${commentId}`)
      ).send({
        body: 'Updated comment'
      });

      expect(updatedComment.status).toBe(200);

      const savedComment = await db('comments')
        .where({ id: commentId })
        .first();

      expect(savedComment.body).toBe('Updated comment');
      expect(savedComment.user_id).toBe(actor.userId);

      const deletedComment = await secure(
        actor.agent.delete(`/api/comments/${commentId}`)
      );

      expect(deletedComment.status).toBe(200);

      expect(
        await db('comments').where({ id: commentId }).first()
      ).toBeUndefined();

      const deletedPost = await secure(
        actor.agent.delete(`/api/posts/${postId}`)
      );

      expect(deletedPost.status).toBe(200);

      expect(
        await db('posts').where({ id: postId }).first()
      ).toBeUndefined();
    } finally {
      if (postId) {
        await db('posts').where({ id: postId }).del();
      }
    }
  });

  it('allows an editor to moderate another user content', async () => {
    const password = 'password123';
    const hash = await bcryptjs.hash(password, 10);

    const fixtureUsers = [
      'phase8_editor',
      'phase8_target'
    ];

    try {
      await db('users').insert([
        {
          username: 'phase8_editor',
          email: 'phase8_editor@example.com',
          password: hash,
          role: 'editor'
        },
        {
          username: 'phase8_target',
          email: 'phase8_target@example.com',
          password: hash,
          role: 'reader'
        }
      ]);

      const target = await db('users')
        .where({ username: 'phase8_target' })
        .first();

      await db('posts').insert({
        user_id: target.id,
        post_title: 'Moderation target',
        post_body: 'Original post body'
      });

      const post = await db('posts')
        .where({
          user_id: target.id,
          post_title: 'Moderation target'
        })
        .first();

      await db('comments').insert({
        user_id: target.id,
        post_id: post.id,
        body: 'Moderation target comment'
      });

      const comment = await db('comments')
        .where({
          post_id: post.id,
          user_id: target.id
        })
        .first();

      const editor = await authenticate(
        'phase8_editor',
        password
      );

      const secure = operation => operation
        .set('Authorization', `Bearer ${editor.token}`)
        .set('X-CSRF-Token', editor.csrf);

      const postUpdate = await secure(
        editor.agent.put(`/api/posts/${post.id}`)
      ).send({
        post_title: 'Moderated post',
        post_body: 'Reviewed by editor'
      });

      expect(postUpdate.status).toBe(200);

      const commentUpdate = await secure(
        editor.agent.put(`/api/comments/${comment.id}`)
      ).send({
        body: 'Moderated comment'
      });

      expect(commentUpdate.status).toBe(200);

      const savedPost = await db('posts')
        .where({ id: post.id }).first();

      const savedComment = await db('comments')
        .where({ id: comment.id }).first();

      expect(savedPost.post_title).toBe('Moderated post');
      expect(savedPost.user_id).toBe(target.id);
      expect(savedComment.body).toBe('Moderated comment');
      expect(savedComment.user_id).toBe(target.id);

      const commentDelete = await secure(
        editor.agent.delete(`/api/comments/${comment.id}`)
      );

      expect(commentDelete.status).toBe(200);

      const postDelete = await secure(
        editor.agent.delete(`/api/posts/${post.id}`)
      );

      expect(postDelete.status).toBe(200);

      expect(
        await db('comments').where({ id: comment.id }).first()
      ).toBeUndefined();

      expect(
        await db('posts').where({ id: post.id }).first()
      ).toBeUndefined();
    } finally {
      // Foreign-key cascades clean up remaining fixtures.
      await db('users')
        .whereIn('username', fixtureUsers)
        .del();
    }
  });
});


// This test verifies three outcomes: the API accepts the authorized deletion, the database
// removes both records, and the deleted comment can no longer be retrieved.
describe('API post deletion cascade', () => {
  it('deletes associated comments when the owner deletes a post', async () => {
    const agent = request.agent(server);
    const csrf = await getCsrfToken(agent);

    const login = await agent
      .post('/api/auth/login')
      .set('X-CSRF-Token', csrf)
      .send({
        username: userPayload.username,
        password: userPayload.password
      });

    expect(login.status).toBe(201);

    const { id: userId, token } = login.body.data;

    const authorized = operation => operation
      .set('Authorization', `Bearer ${token}`)
      .set('X-CSRF-Token', csrf);

    let postId;

    try {
      const createdPost = await authorized(
        agent.post(`/api/posts/${userId}`)
      ).send({
        post_title: 'Cascade verification',
        post_body: 'Testing API deletion'
      });

      expect(createdPost.status).toBe(201);
      postId = createdPost.body.post.id;

      const createdComment = await authorized(
        agent.post(`/api/comments/${userId}`)
      ).send({
        post_id: postId,
        body: 'This comment should cascade'
      });

      expect(createdComment.status).toBe(201);

      const commentId = createdComment.body.id;

      const deleted = await authorized(
        agent.delete(`/api/posts/${postId}`)
      );

      expect(deleted.status).toBe(200);

      const remainingPost = await db('posts')
        .where({ id: postId })
        .first();

      const remainingComment = await db('comments')
        .where({ id: commentId })
        .first();

      expect(remainingPost).toBeUndefined();
      expect(remainingComment).toBeUndefined();

      // The deleted comment must also be inaccessible
      // through the API.
      const missingComment = await authorized(
        agent.get(`/api/comments/${commentId}`)
      );

      expect(missingComment.status).toBe(404);
    } finally {
      if (postId) {
        await db('posts').where({ id: postId }).del();
      }
    }
  });
});

// Phase 2: Account deletion must reject a stale avatar snapshot.
describe('avatar deletion concurrency', () => {
  it('rejects stale account deletion after avatar replacement', async () => {
    const Users = require('./api/models/usersModel');

    const username = 'phase2_avatar_race';
    const originalName = 'a'.repeat(32) + '.jpg';
    const replacementName = 'b'.repeat(32) + '.jpg';

    await db('users').insert({
      username,
      email: 'phase2_avatar_race@example.com',
      password: await bcryptjs.hash('password123', 10),
      role: 'reader',
      image_path: Buffer.from(originalName, 'utf8')
    });

    try {
      // Account deletion reads this initial snapshot.
      const originalUser = await db('users')
        .where({ username })
        .first();

      expect(storedAvatarName(originalUser.image_path))
        .toBe(originalName);

      // Simulate a concurrent successful avatar replacement.
      const replaced = await Users.swapAvatar({
        id: originalUser.id,
        expectedRole: originalUser.role,
        expectedImage: originalUser.image_path,
        newName: replacementName
      });

      expect(replaced).toBe(true);

      // The deletion is based on the now-stale snapshot.
      const deleted = await Users.remove(
        originalUser.id,
        originalUser.role,
        originalUser.image_path
      );

      // The account must NOT be deleted.
      expect(deleted).toBe(false);

      const remainingUser = await db('users')
        .where({ id: originalUser.id })
        .first();

      expect(remainingUser).toBeDefined();
      expect(storedAvatarName(remainingUser.image_path))
        .toBe(replacementName);

    } finally {
      // Restore the test database, even when assertions fail.
      await db('users')
        .where({ username })
        .del();
    }
  });
});


// Phase 2: Detect unreferenced managed avatars without deleting files.
describe('orphan avatar detection', () => {
  it('reports old orphan candidates while protecting active and recent files', async () => {
    const crypto = require('node:crypto');
    const path = require('node:path');
    const {
      AVATAR_DIR
    } = require('./api/utils/avatarStorage');

    const {
      findOrphanedAvatars
    } = require('./api/utils/avatarReconciliation');

    const makeName = () =>
      crypto.randomBytes(16).toString('hex') + '.jpg';

    const activeName = makeName();
    const orphanName = makeName();
    const recentName = makeName();
    const unmanagedName = 'unmanaged-avatar.txt';
    const username = 'phase2_orphan_probe';

    const managedNames = [
      activeName,
      orphanName,
      recentName
    ];

    await fs.mkdir(AVATAR_DIR, { recursive: true });

    try {
      for (const name of managedNames) {
        await fs.writeFile(
          avatarPath(name),
          Buffer.from('test-image-data'),
          { flag: 'wx' }
        );
      }

      await fs.writeFile(
        path.join(AVATAR_DIR, unmanagedName),
        'not a managed avatar'
      );

      // Simulate files created 48 hours ago.
      const oldDate = new Date(
        Date.now() - 48 * 60 * 60 * 1000
      );

      await fs.utimes(
        avatarPath(activeName),
        oldDate,
        oldDate
      );

      await fs.utimes(
        avatarPath(orphanName),
        oldDate,
        oldDate
      );

      // Keep one avatar referenced by an existing account.
      await db('users').insert({
        username,
        email: 'phase2_orphan_probe@example.com',
        password: await bcryptjs.hash('password123', 10),
        role: 'reader',
        image_path: Buffer.from(activeName, 'utf8')
      });

      const candidates = await findOrphanedAvatars({
        minAgeMs: 24 * 60 * 60 * 1000
      });

      expect(candidates).toContain(orphanName);
      expect(candidates).not.toContain(activeName);
      expect(candidates).not.toContain(recentName);
      expect(candidates).not.toContain(unmanagedName);

      // Detection must not delete the orphan candidate.
      await fs.access(avatarPath(orphanName));

    } finally {
      await db('users')
        .where({ username })
        .del();

      for (const name of managedNames) {
        await removeAvatar(name);
      }

      await fs.rm(
        path.join(AVATAR_DIR, unmanagedName),
        { force: true }
      );
    }
  });
});


describe('avatar maintenance lock', () => {
  const {
    withExclusiveAvatarMaintenance
  } = require('./api/utils/avatarMaintenanceLock');

  it('requires a maintenance operation function', async () => {
    await expect(
      withExclusiveAvatarMaintenance()
    ).rejects.toThrow(
      'A maintenance operation function is required'
    );
  });

  it('rejects SQLite maintenance without executing the operation', async () => {
    let operationExecuted = false;

    await expect(
      withExclusiveAvatarMaintenance(async () => {
        operationExecuted = true;
      })
    ).rejects.toThrow(
      'Exclusive avatar maintenance requires PostgreSQL'
    );

    expect(operationExecuted).toBe(false);
  });
});

// This test verifies transaction selection without requiring PostgreSQL or deleting any files.
describe('orphan reconciliation transaction support', () => {
  it('reads avatar references through the supplied transaction', async () => {
    const fs = require('node:fs/promises');

    const {
      AVATAR_DIR
    } = require('./api/utils/avatarStorage');

    const {
      findOrphanedAvatars
    } = require('./api/utils/avatarReconciliation');

    // Ensure the scanner reaches its database query.
    await fs.mkdir(AVATAR_DIR, { recursive: true });

    let referenceQueryExecuted = false;

    // A transaction-shaped test double lets us verify
    // which database connection the scanner uses.
    const transaction = table => {
      expect(table).toBe('users');

      return {
        select: async column => {
          expect(column).toBe('image_path');
          referenceQueryExecuted = true;
          return [];
        }
      };
    };

    const candidates = await findOrphanedAvatars({
      transaction
    });

    expect(referenceQueryExecuted).toBe(true);
    expect(Array.isArray(candidates)).toBe(true);
  });
});


describe('avatar cleanup safety', () => {
  const {
    cleanupOrphanedAvatars
  } = require('./api/utils/avatarCleanup');

  it('requires explicit offline maintenance confirmation', async () => {
    await expect(
      cleanupOrphanedAvatars()
    ).rejects.toThrow(
      'Offline maintenance confirmation is required'
    );

    // A string must not be accepted as confirmation.
    await expect(
      cleanupOrphanedAvatars({
        offlineConfirmed: 'true'
      })
    ).rejects.toThrow(
      'Offline maintenance confirmation is required'
    );
  });

  it('rejects destructive cleanup in the SQLite test environment', async () => {
    await expect(
      cleanupOrphanedAvatars({
        offlineConfirmed: true
      })
    ).rejects.toThrow(
      'Avatar cleanup is currently development-only'
    );
  });
});
