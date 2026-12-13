const db = require('../db/dbConfig');

module.exports = {
	find,
	findById,
	findOne,
	add,
	update,
	updateRole,
	remove,
	findUserImage,
	swapAvatar
};

async function find() {
	return await db('users').select('id', 'username', 'email', 'role').orderBy('id');
}

// recommended to use this function to avoid exposing sensitive data like password and image_path
const publicUserColumns = ['id', 'username', 'email', 'role'];

// new findById start
async function findById(id) {
  return await db('users')
    .select(...publicUserColumns, 'image_path')
    .where({ id });
}

function findOne(filter) {
	return db('users').select('id', 'username', 'password', 'role').where(filter);
}

async function add(userData) {
	const [ids] = await db('users').insert({
		username: userData['username'],
		email: userData['email'],
		password: userData['password'],
		role: userData['role'],
		image_path: userData['image_path'] }).returning(publicUserColumns);
	return ids;
}

// new update function with expectedRole
// expectedRole condition ensures an update or deletion cannot silently proceed if the
// target user's role changes between authorization and the database mutation.
async function update(id, changes, expectedRole) {
  let query = db('users').where({ id });

  if (expectedRole !== undefined) {
    query = query.where({ role: expectedRole });
  }

  const [updatedUser] = await query
    .update(changes)
    .returning(publicUserColumns);

  return updatedUser;
}

// new updateRole start
async function updateRole(id, expectedRole, newRole) {
  const [updatedUser] = await db('users')
    .where({
      id,
      role: expectedRole
    })
    .update({
      role: newRole
    })
    .returning(publicUserColumns);

  return updatedUser;
}

// new remove function with expectedRole and expectedImage
// This modification requires the database to verify three conditions before deleting the
// account: the user ID, the expected role, and the expected avatar reference.
async function remove(id, expectedRole, expectedImage) {
  if (expectedRole === undefined || expectedImage === undefined) {
    throw new TypeError(
      'Account deletion requires role and avatar snapshot'
    );
  }

  let query = db('users').where({
    id,
    role: expectedRole
  });

  // Require the avatar reference to match the
  // snapshot used when deletion was authorized.
  if (expectedImage === null) {
    query = query.whereNull('image_path');
  } else {
    query = query.where('image_path', expectedImage);
  }

  const deletedCount = await query.del();

  return deletedCount === 1;
}


// new swapAvatar function

async function swapAvatar({
  id,
  expectedRole,
  expectedImage,
  newName
}) {
  let query = db('users').where({
    id,
    role: expectedRole
  });

  // Compare the stored image value as well as the role.
  // This prevents simultaneous requests from silently
  // overwriting one another.
  if (expectedImage == null) {
    query = query.whereNull('image_path');
  } else {
    query = query.where('image_path', expectedImage);
  }

  const count = await query.update({
    image_path: newName == null
      ? null
      : Buffer.from(newName, 'utf8')
  });

  return count === 1;
}

async function findUserImage(id) {
	return await db('users')
		.select('id', 'image_path')
		.where({id});
}
