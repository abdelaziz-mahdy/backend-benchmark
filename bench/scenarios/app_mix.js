import { stepOptions, zipfUser, feed, postOne, createPost } from './lib.js';

export const options = stepOptions();

// A logged-in user's requests, as benchlib/targets.py draws them: 60% feed,
// 25% post by id, 15% new post; each request is a Zipf-drawn user's.
export default function () {
  const user = zipfUser();
  const r = Math.random();
  if (r < 0.6) {
    feed(user);
  } else if (r < 0.85) {
    postOne(user);
  } else {
    createPost(user);
  }
}
