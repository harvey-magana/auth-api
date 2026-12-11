const db = require('../db/dbConfig');

module.exports = {
	find,
	findOne,
	findById,
	add,
	update,
	remove,
	findCommentById
};

function find() {
	return db('comments')
		.select('id', 'body', 'user_id', 'post_id').orderBy('id');
}

async function findOne(filter) {
	return db('comments').where(filter).orderBy('id');
}

async function findById(id) {
	const [comments] = await db('comments').where({ id });
	return comments;
}

async function add(filter) {
	const [ids] = await db('comments').insert(filter).returning('*');
	return ids;
}

async function update(id, changes) {
	const comment = await db('comments').where({id}).update(changes).returning('*');
	return comment;
}

// improved remove function to return true if deleted, false if not
async function remove(id) {
  const deletedCount = await db('comments')
    .where({ id })
    .del();

  return deletedCount === 1;
}

// revised function
async function findCommentById(id) {
  return db('comments as c')
    .leftJoin('posts as p', 'p.id', 'c.post_id')
    .select(
      'c.id',
      'c.body',
      'c.user_id',
      'c.post_id',
      'p.post_title as post'
    )
    .where('c.id', id)
    .first();
}
