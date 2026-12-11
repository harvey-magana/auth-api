// revised code
const db = require('../db/dbConfig');

module.exports = {
  findPostComments
};

async function findPostComments(userId) {
  return db('comments as c')
    .join('posts as p', 'p.id', 'c.post_id')
    .select(
      'c.id',
      'c.body',
      'c.post_id',
      'c.user_id',
      'p.post_title',
      'p.post_body'
    )
    .where('c.user_id', userId)
    .orderBy('c.id');
}
