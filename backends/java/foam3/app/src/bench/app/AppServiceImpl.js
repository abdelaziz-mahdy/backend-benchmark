foam.CLASS({
  package: 'bench.app',
  name: 'AppServiceImpl',

  documentation: `Server side of AppService, on appUserDAO and postDAO
    (PostgresDAOs, or journalled MDAOs in the embedded variants). Bad input throws foam.lang.ValidationException, which
    reaches the client as an RPCErrorMessage; a missing post is null.`,

  implements: [
    'bench.app.AppService'
  ],

  javaImports: [
    'foam.dao.ArraySink',
    'foam.dao.DAO',
    'foam.lang.ValidationException',
    'java.time.format.DateTimeFormatter',
    'java.util.Date',
    'java.util.List',
    'static foam.mlang.MLang.DESC',
    'static foam.mlang.MLang.EQ',
    'static foam.mlang.MLang.THEN_BY'
  ],

  constants: [
    { name: 'MAX_LIMIT', type: 'long', value: 50 },
    { name: 'MAX_TITLE', type: 'int',  value: 200 },
    { name: 'MAX_BODY',  type: 'int',  value: 5000 }
  ],

  methods: [
    {
      name: 'userId',
      documentation: 'The logged-in user, put in the context by AppWebAgent.',
      type: 'Integer',
      args: 'Context x',
      javaCode: `return (Integer) x.get("benchUserId");`
    },
    {
      name: 'iso',
      type: 'String',
      args: 'Date d',
      javaCode: `return DateTimeFormatter.ISO_INSTANT.format(d.toInstant());`
    },
    {
      name: 'view',
      type: 'bench.app.PostView',
      args: 'bench.app.Post p',
      javaCode: `
        PostView v = new PostView();
        v.setId(p.getId());
        v.setUser_id(p.getUser_id());
        v.setTitle(p.getTitle());
        v.setBody(p.getBody());
        v.setCreated_at(iso(p.getCreated_at()));
        return v;
      `
    },
    {
      name: 'feed',
      javaCode: `
        if ( limit < 1 || limit > MAX_LIMIT ) throw new ValidationException("limit must be 1-" + MAX_LIMIT);
        int uid = userId(x);
        App_user user = (App_user) ((DAO) x.get("appUserDAO")).find(uid);
        if ( user == null ) throw new ValidationException("unknown user");

        List rows = ((ArraySink) ((DAO) x.get("postDAO"))
          .where(EQ(Post.USER_ID, uid))
          .orderBy(THEN_BY(DESC(Post.CREATED_AT), DESC(Post.ID)))
          .limit(limit)
          .select(new ArraySink())).getArray();

        FeedPost[] posts = new FeedPost[rows.size()];
        for ( int i = 0 ; i < posts.length ; i++ ) {
          Post p = (Post) rows.get(i);
          FeedPost f = new FeedPost();
          f.setId(p.getId());
          f.setTitle(p.getTitle());
          f.setBody(p.getBody());
          f.setCreated_at(iso(p.getCreated_at()));
          posts[i] = f;
        }

        Feed feed = new Feed();
        feed.setUser(user);
        feed.setPosts(posts);
        feed.setCount(posts.length);
        return feed;
      `
    },
    {
      name: 'getPost',
      javaCode: `
        Post p = (Post) ((DAO) x.get("postDAO")).find(id);
        return p == null ? null : view(p);
      `
    },
    {
      name: 'createPost',
      javaCode: `
        String title = post == null ? null : post.getTitle();
        String body  = post == null ? null : post.getBody();
        if ( title == null || title.length() < 1 || title.length() > MAX_TITLE )
          throw new ValidationException("title must be 1-" + MAX_TITLE + " characters");
        if ( body == null || body.length() < 1 || body.length() > MAX_BODY )
          throw new ValidationException("body must be 1-" + MAX_BODY + " characters");

        Post p = new Post();
        p.setUser_id(userId(x));
        p.setTitle(title);
        p.setBody(body);
        p.setCreated_at(new Date());
        // SequenceNumberDAO assigns the id. PostgresDAO logs SQL errors and
        // returns null; make that an RPC error.
        Post created = (Post) ((DAO) x.get("postDAO")).put(p);
        if ( created == null ) throw new RuntimeException("createPost failed");
        return view(created);
      `
    }
  ]
});
