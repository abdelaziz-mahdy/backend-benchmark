// The storage tab's direct variant: plain REST routes on the same services
// and DAOs, without NanoRouter, box RPC or sessions.
foam.POM({
  name: 'direct',
  javaFiles: [
    { name: 'DirectServlet' }
  ]
});
