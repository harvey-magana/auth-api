const db = require('../db/dbConfig');

module.exports = {
	find,
	findById,
	findOne,
	add,
	update,
	updateRole,
	remove,
	addImage,
	findUserImage,
	removeImage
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

// new remove function with expectedRole
// expectedRole condition ensures an update or deletion cannot silently proceed if the
// target user's role changes between authorization and the database mutation.
async function remove(id, expectedRole) {
  let query = db('users').where({ id });

  if (expectedRole !== undefined) {
    query = query.where({ role: expectedRole });
  }

  const deletedCount = await query.del();

  return deletedCount === 1;
}

// new addImage function start

async function addImage({ id, image_path, expectedRole }) {
  const [updatedUser] = await db('users')
    .where({
      id,
      role: expectedRole
    })
    .whereNull('image_path')
    .update({
      image_path: Buffer.from(image_path, 'utf8')
    })
    .returning(publicUserColumns);

  return updatedUser;
}

// new addImage function end 

// old addImage function start 
async function addImage(changes) {
	const [userImg] = await db('users').where({id: changes.id}).update({image_path: changes.image_path}).returning(publicUserColumns);
	return userImg;
}
// old addImage function end

async function findUserImage(id) {
	return await db('users')
		.select('id', 'image_path')
		.where({id});
}

async function removeImage(id) {
	const [removeImg] = await db('users').where(id).update({ image_path: null }).returning(publicUserColumns);
	return removeImg;
}
