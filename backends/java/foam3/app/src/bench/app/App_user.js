foam.CLASS({
  package: 'bench.app',
  name: 'App_user',

  documentation: `A user of the real-app test, read by appUserDAO (a
    PostgresDAO). PostgresDAO names the table after the class
    (getSimpleName().toLowerCase()), hence App_user for the "app_user" table
    that bench/sql/app_schema.sql creates. Properties are in the table's
    column order: PostgresDAO reads "select *" by position.`,

  properties: [
    { class: 'Int',    name: 'id',    sqlType: 'INTEGER' },
    { class: 'String', name: 'name',  sqlType: 'TEXT' },
    // Stored, never sent: the feed's user is {id, name, bio}.
    { class: 'String', name: 'email', sqlType: 'TEXT', networkTransient: true },
    { class: 'String', name: 'bio',   sqlType: 'TEXT' }
  ]
});
