
// This creates a separate server-side record for each authenticated session
exports.up = async function (knex) {
  await knex.schema.createTable('auth_sessions', (table) => {
    table.string('id', 36).primary();

    table.integer('user_id')
      .notNullable()
      .references('id')
      .inTable('users')
      .onDelete('CASCADE');

    table.string('refresh_hash', 64).notNullable();
    table.bigInteger('expires_at').notNullable();
    table.bigInteger('revoked_at').nullable();

    table.index(['user_id']);
  });
};

exports.down = async function (knex) {
  await knex.schema.dropTableIfExists('auth_sessions');
};
