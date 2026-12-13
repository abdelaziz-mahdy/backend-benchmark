foam.CLASS({
  package: 'bench.app',
  name: 'PostView',
  extends: 'bench.app.FeedPost',

  documentation: 'One post as getPost and createPost send it: the feed fields plus user_id.',

  properties: [
    { class: 'Int', name: 'user_id' }
  ]
});
