
/*
 * Correction #6:
 * Enforce the relationship between comments and posts.
 */

exports.up = async function (knex) {
  // Check existing records before adding the constraint.
  const orphan = await knex('comments as c')
    .leftJoin('posts as p', 'c.post_id', 'p.id')
    .whereNotNull('c.post_id')
    .whereNull('p.id')
    .first('c.id');

  if (orphan) {
    throw new Error(
      'Cannot add post foreign key: orphaned comments exist'
    );
  }

  await knex.schema.alterTable('comments', (table) => {
    table
      .foreign('post_id', 'comments_post_id_foreign')
      .references('id')
      .inTable('posts')
      .onDelete('CASCADE');
  });
};

exports.down = async function (knex) {
  await knex.schema.alterTable('comments', (table) => {
    table.dropForeign(
      'post_id',
      'comments_post_id_foreign'
    );
  });
};

// SQLite may need to rebuild a table when altering
// foreign-key constraints. Avoid wrapping this
// migration in an outer migration transaction.
exports.config = {
  transaction: false
};
