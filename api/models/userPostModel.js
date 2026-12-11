
const db = require('../db/dbConfig');

module.exports = {
  findPostByUserId
};

async function findPostByUserId(userId) {
  return db('posts as p')
    .leftJoin('comments as c', 'p.id', 'c.post_id')
    .select(
      'p.id as id',
      'p.id as post_id',
      'p.user_id as user_id',
      'p.post_title',
      'p.post_body',
      'c.id as comment_id',
      'c.user_id as comment_author_id',
      'c.body as body'
    )
    .where('p.user_id', userId)
    .orderBy('p.id')
    .orderBy('c.id')
    .limit(10);
}
