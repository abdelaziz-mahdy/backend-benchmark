// Plain names of the kinds of work (test scenarios). No imports, so any
// model file can use it without an import cycle.

/// A kind of work, in plain words.
class TestInfo {
  final String id;

  /// "Reading and saving to the database".
  final String title;

  /// "Read + save": table headings and tabs.
  final String short;

  /// One line on what the requests do.
  final String what;

  const TestInfo(this.id, this.title, this.short, this.what);

  /// [what] for a framework that keeps its data in its own store instead
  /// of a database ([noDatabase]): "Every request reads data from its own
  /// store."
  String whatFor({required bool noDatabase}) =>
      noDatabase ? what.replaceAll('the database', 'its own store') : what;

  /// The title inside a sentence: "only reading from the database".
  String get inSentence => title[0].toLowerCase() + title.substring(1);
}

/// Display order: the closest to a real app first.
const kTestOrder = [
  'db_mixed',
  'app_mix',
  'db_read',
  'db_write',
  'no_db',
  'db_test',
  'no_db_test',
];

TestInfo testInfo(String id) => switch (id) {
  'app_mix' => const TestInfo(
    'app_mix',
    'Real app: logged-in users',
    'Real app',
    'Logged-in users load a feed, open posts and write new ones. Every '
        'request checks a login token, and a feed reads the database twice '
        'and sends back about 8 KB.',
  ),
  'db_mixed' => const TestInfo(
    'db_mixed',
    'Reading and saving to the database',
    'Read + save',
    '8 in 10 requests read from the database and 2 in 10 save new data '
        'to it, like a typical app.',
  ),
  'db_read' => const TestInfo(
    'db_read',
    'Only reading from the database',
    'Read only',
    'Every request reads data from the database.',
  ),
  'db_write' => const TestInfo(
    'db_write',
    'Only saving to the database',
    'Save only',
    'Every request saves new data to the database.',
  ),
  'no_db' => const TestInfo(
    'no_db',
    'No database',
    'No database',
    "Every request gets a tiny fixed reply, with no database. This shows "
        "the framework's own speed.",
  ),
  'db_test' => const TestInfo(
    'db_test',
    'Reading and saving',
    'Read + save',
    'The old test: requests listed every row or saved a new one.',
  ),
  'no_db_test' => const TestInfo(
    'no_db_test',
    'No database',
    'No database',
    'The old test: the server sent back a small fixed reply.',
  ),
  _ => TestInfo(id, id, id, ''),
};

/// v1 runs used different tests; this is the closest match.
String legacyScenario(String scenario) =>
    scenario.startsWith('no_db') ? 'no_db_test' : 'db_test';

/// The current test closest to a v1 one (a v1 run may be loaded while
/// History shows current runs).
String currentScenario(String scenario) => switch (scenario) {
  'no_db_test' => 'no_db',
  'db_test' => 'db_mixed',
  _ => scenario,
};
