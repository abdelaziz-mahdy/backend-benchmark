foam.CLASS({
  package: 'bench.app',
  name: 'Feed',

  documentation: "The reply of AppService.feed: the user and their newest posts.",

  properties: [
    { class: 'FObjectProperty',      of: 'bench.app.App_user', name: 'user' },
    { class: 'FObjectArray',         of: 'bench.app.FeedPost', name: 'posts' },
    { class: 'Int',                  name: 'count' }
  ]
});
