foam.INTERFACE({
  package: 'bench.app',
  name: 'AppService',

  documentation: `The real-app test's three operations as a FOAM service,
    called with box RPC like NoteService (POST /service/appService).
    AppWebAgent checks the login token before any of them runs and puts the
    user id in the context under "benchUserId".`,

  skeleton: true,

  methods: [
    {
      name: 'feed',
      documentation: 'The user and their limit (1-50) newest posts.',
      async: true,
      type: 'bench.app.Feed',
      args: 'Context x, Long limit'
    },
    {
      name: 'getPost',
      documentation: 'The post with this id, or null.',
      async: true,
      type: 'bench.app.PostView',
      args: 'Context x, Long id'
    },
    {
      name: 'createPost',
      documentation: 'Store a post by the logged-in user; only title and body are read.',
      async: true,
      type: 'bench.app.PostView',
      args: 'Context x, bench.app.Post post'
    }
  ]
});
