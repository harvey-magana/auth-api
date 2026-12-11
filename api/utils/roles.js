
const AccessControl = require('accesscontrol');
const ac = new AccessControl();

exports.roles = (() => {
  ac.grant('reader')
    .createOwn('post')
    .readAny('post')
    .updateOwn('post')
    .deleteOwn('post')
    .createOwn('comment')
    .readAny('comment')
    .updateOwn('comment')
    .deleteOwn('comment')
    .readOwn('profile', ['*'])
    .updateOwn('profile')
    .deleteOwn('profile')
    // Avatar permissions will be reviewed in Correction #7.
    .readAny('avatar')
    .updateOwn('avatar')
    .deleteOwn('avatar');

  ac.grant('moderator')
    .extend('reader')
    .readAny('profile');

  ac.grant('editor')
    .extend('moderator')
    .updateAny('post')
    .deleteAny('post')
    .updateAny('comment')
    .deleteAny('comment')
    .updateAny('profile')
    .deleteAny('profile');

  ac.grant('admin')
    .extend('editor');

  return ac;
})();
