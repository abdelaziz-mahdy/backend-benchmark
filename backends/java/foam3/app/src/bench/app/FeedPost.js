foam.CLASS({
  package: 'bench.app',
  name: 'FeedPost',

  documentation: `A post as the feed sends it. created_at is an ISO 8601 UTC
    string: FOAM's JSON writes a Date as {"class":"__Timestamp__",...}, and
    the contract asks for a plain timestamp.`,

  properties: [
    { class: 'Long',   name: 'id' },
    { class: 'String', name: 'title' },
    { class: 'String', name: 'body' },
    { class: 'String', name: 'created_at' }
  ]
});
