foam.CLASS({
  package: 'bench.app',
  name: 'Post',

  documentation: `A post as stored by postDAO (a PostgresDAO on table "post").
    Properties are in the table's column order. Also the argument of
    AppService.createPost, which uses only title and body.`,

  properties: [
    { class: 'Long',     name: 'id',         sqlType: 'BIGINT' },
    { class: 'Int',      name: 'user_id',    sqlType: 'INTEGER' },
    { class: 'String',   name: 'title',      sqlType: 'TEXT' },
    { class: 'String',   name: 'body',       sqlType: 'TEXT' },
    { class: 'DateTime', name: 'created_at', sqlType: 'TIMESTAMPTZ' }
  ]
});
