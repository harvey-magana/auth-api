// revised, The key difference is that update and delete operations retrieve the stored 
// post owner before evaluating permissions.
const Posts = require('../models/postsModel');
const { roles } = require('../utils/roles');

function parseId(value) {
  const text = String(value);
  if (!/^[1-9]\d*$/.test(text)) return null;

  const id = Number(text);
  return Number.isSafeInteger(id) ? id : null;
}

function permitted(user, action, ownerId) {
  if (!['reader', 'moderator', 'editor', 'admin']
    .includes(user?.role)) return false;

  const grants = roles.can(user.role);
  const isOwner = Number(user.id) === Number(ownerId);

  return (
    (isOwner && grants[`${action}Own`]('post').granted) ||
    grants[`${action}Any`]('post').granted
  );
}

exports.getAllPosts = async (req, res, next) => {
  try {
    const posts = await Posts.find();
    return res.status(200).json(posts);
  } catch (error) {
    return next(error);
  }
};

exports.getPostById = async (req, res, next) => {
  try {
    const id = parseId(req.params.id);

    if (!id) {
      return res.status(400).json({ message: 'Invalid post ID' });
    }

    const post = await Posts.findById(id);

    if (!post) {
      return res.status(404).json({ message: 'Post not found' });
    }

    if (!permitted(req.user, 'read', post.user_id)) {
      return res.status(403).json({ message: 'Forbidden' });
    }

    return res.status(200).json(post);
  } catch (error) {
    return next(error);
  }
};

exports.createPost = async (req, res, next) => {
  try {
    const authorId = parseId(req.params.id);

    if (!authorId) {
      return res.status(400).json({ message: 'Invalid user ID' });
    }

    if (authorId !== Number(req.user.id)) {
      return res.status(403).json({
        message: 'Cannot create a post for another user'
      });
    }

    if (!permitted(req.user, 'create', authorId)) {
      return res.status(403).json({ message: 'Forbidden' });
    }

    const post = await Posts.add({
      user_id: Number(req.user.id),
      post_title: req.body.post_title,
      post_body: req.body.post_body
    });

    return res.status(201).json({
      message: `Post added by ${req.user.id}`,
      post
    });
  } catch (error) {
    return next(error);
  }
};

exports.editPost = async (req, res, next) => {
  try {
    const id = parseId(req.params.id);

    if (!id) {
      return res.status(400).json({ message: 'Invalid post ID' });
    }

    const existingPost = await Posts.findById(id);

    if (!existingPost) {
      return res.status(404).json({ message: 'Post not found' });
    }

    if (!permitted(req.user, 'update', existingPost.user_id)) {
      return res.status(403).json({ message: 'Forbidden' });
    }

    // Only content fields may be modified.
    const changes = {};

    if (typeof req.body.post_title === 'string') {
      changes.post_title = req.body.post_title;
    }

    if (typeof req.body.post_body === 'string') {
      changes.post_body = req.body.post_body;
    }

    if (!Object.keys(changes).length) {
      return res.status(400).json({
        message: 'No valid post fields supplied'
      });
    }

    const updated = await Posts.update(id, changes);

    if (!updated.length) {
      return res.status(404).json({ message: 'Post not found' });
    }

    return res.status(200).json({
      message: `Post ${id} has been updated`,
      post: updated[0].post_title
    });
  } catch (error) {
    return next(error);
  }
};

exports.deletePost = async (req, res, next) => {
  try {
    const id = parseId(req.params.id);

    if (!id) {
      return res.status(400).json({ message: 'Invalid post ID' });
    }

    const existingPost = await Posts.findById(id);

    if (!existingPost) {
      return res.status(404).json({ message: 'Post not found' });
    }

    if (!permitted(req.user, 'delete', existingPost.user_id)) {
      return res.status(403).json({ message: 'Forbidden' });
    }

    const deleted = await Posts.remove(id);

    if (!deleted) {
      return res.status(404).json({ message: 'Post not found' });
    }

    return res.status(200).json({
      message: 'Post deleted successfully',
      post: id
    });
  } catch (error) {
    return next(error);
  }
};
