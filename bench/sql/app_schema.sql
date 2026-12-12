-- Data for the app_mix scenario. compose.yaml mounts this file into the db
-- service's /docker-entrypoint-initdb.d/, so Postgres runs it once on first
-- start, before it accepts TCP connections and before any backend boots.
-- The counts must match bench/benchlib/appdata.py (USERS, POSTS_PER_USER).

CREATE TABLE app_user (
  id    integer PRIMARY KEY,
  name  text NOT NULL,
  email text NOT NULL,
  bio   text NOT NULL
);

CREATE TABLE post (
  id         bigserial PRIMARY KEY,
  user_id    integer NOT NULL REFERENCES app_user(id),
  title      text NOT NULL,
  body       text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX post_user_newest ON post (user_id, created_at DESC, id DESC);

-- 1,000 users.
INSERT INTO app_user (id, name, email, bio)
SELECT n,
       'User ' || n,
       'user' || n || '@example.com',
       'Writes about backends, databases and the occasional benchmark. '
         || 'Has opinions on connection pools. User number ' || n || '.'
FROM generate_series(1, 1000) AS n;

-- 50 posts per user, 50,000 in all. Post i belongs to user ((i - 1) % 1000) + 1,
-- so every user's posts are spread over the whole range, 10 minutes apart and
-- ending at 2026-01-01 (about a year), so posts the load creates are the
-- newest. Bodies are about 300 characters, so a 20-post feed is about 8 KB
-- of JSON.
INSERT INTO post (id, user_id, title, body, created_at)
SELECT i,
       ((i - 1) % 1000) + 1,
       'Post number ' || i,
       'Post ' || i || ': this is a seeded post body, long enough that a feed of twenty '
         || 'of them weighs about as much as a real social feed reply. It carries no '
         || 'meaning; its only job is to make the JSON encoder and the network do the '
         || 'work a real reply would ask of them, the same for every backend tested.',
       timestamptz '2026-01-01 00:00:00+00' - (50000 - i) * interval '10 minutes'
FROM generate_series(1, 50000) AS i;

-- New posts from the load continue after the seeded ids.
SELECT setval('post_id_seq', 50000);

-- Statistics and the visibility map now, so autovacuum does not start on the
-- fresh rows in the middle of a load step.
VACUUM ANALYZE app_user;
VACUUM ANALYZE post;
