foam.CLASS({
  package: 'bench.app',
  name: 'AppWebAgent',

  documentation: `POST /service/appService: checks the login token, then
    serves AppService with FOAM's box RPC exactly as NanoRouter serves a
    "serve: true" service (ServiceWebAgent around a KeepAliveServerBox around
    the skeleton). The token is an HS256 JWT in the Authorization header,
    checked on every request with jose4j, the JWT library FOAM itself ships;
    a missing or bad token gets 401 before any RPC is read. The user id from
    "sub" goes into the request context as "benchUserId".`,

  implements: [
    'foam.core.http.WebAgent',
    // CSpecFactory gives the service its context (setX) when it builds it.
    'foam.lang.ContextAware'
  ],

  javaImports: [
    'foam.box.Box',
    'foam.box.KeepAliveServerBox',
    'foam.core.http.ServiceWebAgent',
    'foam.lang.X',
    'jakarta.servlet.http.HttpServletRequest',
    'jakarta.servlet.http.HttpServletResponse',
    'java.nio.charset.StandardCharsets',
    'org.jose4j.jwa.AlgorithmConstraints',
    'org.jose4j.jws.AlgorithmIdentifiers',
    'org.jose4j.jwt.consumer.JwtConsumer',
    'org.jose4j.jwt.consumer.JwtConsumerBuilder',
    'org.jose4j.keys.HmacKey'
  ],

  javaCode: `
    // JwtConsumer is immutable and thread-safe; it checks every token anew.
    protected volatile JwtConsumer      consumer_;
    protected volatile ServiceWebAgent  service_;

    protected synchronized void init() {
      if ( service_ != null ) return;
      String secret = System.getenv("JWT_SECRET");
      consumer_ = new JwtConsumerBuilder()
        .setRequireExpirationTime()
        .setRequireSubject()
        .setVerificationKey(new HmacKey(secret.getBytes(StandardCharsets.UTF_8)))
        .setJwsAlgorithmConstraints(AlgorithmConstraints.ConstraintType.PERMIT, AlgorithmIdentifiers.HMAC_SHA256)
        .build();

      // NanoRouter.createWebAgent for a served CSpec, with this service's
      // context. (Not XLocator.get(): that is a per-thread proxy NanoRouter
      // clears after each request.)
      X x = getX();
      AppServiceSkeleton skeleton = new AppServiceSkeleton();
      skeleton.setX(x);
      skeleton.setServiceName("appService");
      skeleton.setDelegateFactory(x.getFactory(x, "appServiceImpl"));
      service_ = new ServiceWebAgent(new KeepAliveServerBox((Box) skeleton), false);
    }
  `,

  methods: [
    {
      name: 'execute',
      args: 'Context x',
      javaCode: `
        if ( service_ == null ) init();
        HttpServletRequest  req  = x.get(HttpServletRequest.class);
        HttpServletResponse resp = x.get(HttpServletResponse.class);

        String header = req.getHeader("Authorization");
        int userId;
        try {
          if ( header == null || ! header.startsWith("Bearer ") ) throw new IllegalArgumentException("no token");
          userId = Integer.parseInt(consumer_.processToClaims(header.substring(7)).getSubject());
        } catch ( Exception e ) {
          resp.setStatus(HttpServletResponse.SC_UNAUTHORIZED);
          return;
        }

        service_.execute(x.put("benchUserId", userId));
      `
    }
  ]
});
