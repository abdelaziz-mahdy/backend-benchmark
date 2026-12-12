import 'package:material_ui/material_ui.dart';
import 'package:url_launcher/link.dart';

import '../models/results.dart';
import '../utils/theme_constants.dart';
import 'calm.dart';

/// Below this width the feature lists stack each note under its name.
const _kStack = 620.0;

/// What a framework does for you: features used on every request here,
/// those built in but left off, and (in one line) those it lacks. Each
/// with its note and a link to the framework's docs.
class FeaturesTable extends StatelessWidget {
  final BackendResult backend;

  const FeaturesTable({super.key, required this.backend});

  @override
  Widget build(BuildContext context) {
    final t = Txt.of(context);
    final f = backend.features;
    if (f.isEmpty) {
      return Text('Not recorded for this framework yet.', style: t.small);
    }
    List<String> keys(FeatureStatus s) => [
      for (final k in kFeatureOrder)
        if (f[k]?.status == s) k,
    ];
    final used = [
      for (final k in keys(FeatureStatus.used))
        if (f[k]!.scope.isEmpty) k,
    ];
    final scoped = [
      for (final k in keys(FeatureStatus.used))
        if (f[k]!.scope.isNotEmpty) k,
    ];
    final builtIn = keys(FeatureStatus.builtIn);
    final none = keys(FeatureStatus.none);
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        if (used.isNotEmpty)
          _Group(title: 'Used on every request here', keys: used, features: f),
        if (scoped.isNotEmpty)
          _Group(
            title: 'Used in the real-app test only',
            keys: scoped,
            features: f,
          ),
        if (builtIn.isNotEmpty)
          _Group(
            title: 'Built in, left off in this app',
            keys: builtIn,
            features: f,
          ),
        if (none.isNotEmpty) ...[
          const SizedBox(height: 14),
          Text(
            'Not included',
            style: t.body.copyWith(fontSize: 15.5, fontWeight: FontWeight.w700),
          ),
          const SizedBox(height: 2),
          Text(none.map(featureName).join(', '), style: t.small),
        ],
      ],
    );
  }
}

class _Group extends StatelessWidget {
  final String title;
  final List<String> keys;
  final Map<String, Feature> features;

  const _Group({
    required this.title,
    required this.keys,
    required this.features,
  });

  @override
  Widget build(BuildContext context) {
    final p = context.palette;
    final t = Txt(p);
    return Padding(
      padding: const EdgeInsets.only(top: 14),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Semantics(
            header: true,
            child: Text(
              title,
              style: t.body.copyWith(
                fontSize: 15.5,
                fontWeight: FontWeight.w700,
              ),
            ),
          ),
          const SizedBox(height: 4),
          LayoutBuilder(
            builder: (context, c) {
              final stack = c.maxWidth < _kStack;
              return Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  for (final k in keys)
                    Container(
                      decoration: BoxDecoration(
                        border: Border(top: BorderSide(color: p.line)),
                      ),
                      padding: const EdgeInsets.symmetric(vertical: 4),
                      child: stack
                          ? Column(
                              crossAxisAlignment: CrossAxisAlignment.start,
                              children: [
                                Row(
                                  children: [
                                    Expanded(child: _Name(k)),
                                    ?_docs(features[k]!, k),
                                  ],
                                ),
                                if (features[k]!.note != null)
                                  Padding(
                                    padding: const EdgeInsets.only(bottom: 6),
                                    child: Text(
                                      features[k]!.note!,
                                      style: t.small,
                                    ),
                                  ),
                              ],
                            )
                          : Row(
                              children: [
                                SizedBox(width: 220, child: _Name(k)),
                                Expanded(
                                  child: Text(
                                    features[k]!.note ?? '',
                                    style: t.small,
                                  ),
                                ),
                                SizedBox(
                                  width: 70,
                                  child: Align(
                                    alignment: Alignment.centerRight,
                                    child: _docs(features[k]!, k),
                                  ),
                                ),
                              ],
                            ),
                    ),
                ],
              );
            },
          ),
        ],
      ),
    );
  }

  Widget? _docs(Feature f, String key) => f.source == null
      ? null
      : DocsLink(url: f.source!, what: featureName(key));
}

class _Name extends StatelessWidget {
  final String keyName;

  const _Name(this.keyName);

  @override
  Widget build(BuildContext context) => Padding(
    padding: const EdgeInsets.symmetric(vertical: 8),
    child: Text(
      featureName(keyName),
      style: Txt.of(
        context,
      ).body.copyWith(fontSize: 15.5, fontWeight: FontWeight.w500),
    ),
  );
}

/// "Docs": the framework's own page for a feature, in a new tab.
class DocsLink extends StatelessWidget {
  final String url;
  final String what;

  const DocsLink({super.key, required this.url, required this.what});

  @override
  Widget build(BuildContext context) {
    final uri = Uri.tryParse(url);
    if (uri == null) return const SizedBox.shrink();
    return Link(
      uri: uri,
      target: LinkTarget.blank,
      builder: (context, follow) => Semantics(
        link: true,
        label: 'Docs for $what',
        child: ExcludeSemantics(
          child: TextLink(label: 'Docs', onTap: () => follow?.call()),
        ),
      ),
    );
  }
}

/// Features side by side for Compare: one row per feature any of them
/// has, one column per framework. Rows none of them has are named in one
/// line under the table.
class FeaturesSideBySide extends StatelessWidget {
  final List<BackendResult> backends;

  const FeaturesSideBySide({super.key, required this.backends});

  @override
  Widget build(BuildContext context) {
    final p = context.palette;
    final t = Txt(p);
    if (backends.every((b) => b.features.isEmpty)) {
      return Text('Not recorded for these frameworks yet.', style: t.small);
    }
    FeatureStatus of(BackendResult b, String k) =>
        b.features[k]?.status ?? FeatureStatus.none;
    final rows = [
      for (final k in kFeatureOrder)
        if (backends.any((b) => of(b, k) != FeatureStatus.none)) k,
    ];
    final nobody = [
      for (final k in kFeatureOrder)
        if (!rows.contains(k)) k,
    ];
    Widget cell(BackendResult b, String k) {
      final s = of(b, k);
      final note = b.features[k]?.note;
      final child = switch (s) {
        FeatureStatus.used => Row(
          mainAxisSize: MainAxisSize.min,
          children: [
            Icon(Icons.check_circle, size: 16, color: p.accent),
            const SizedBox(width: 5),
            Flexible(
              child: Text(
                (b.features[k]?.scope.isNotEmpty ?? false)
                    ? 'Real-app test'
                    : 'Used',
                style: t.body.copyWith(
                  fontSize: 15,
                  color: p.accent,
                  fontWeight: FontWeight.w700,
                ),
              ),
            ),
          ],
        ),
        FeatureStatus.builtIn => Row(
          mainAxisSize: MainAxisSize.min,
          children: [
            Icon(Icons.radio_button_unchecked, size: 16, color: p.muted),
            const SizedBox(width: 5),
            Flexible(
              child: Text('Built in', style: t.body.copyWith(fontSize: 15)),
            ),
          ],
        ),
        FeatureStatus.none => Text(
          '—',
          style: t.body.copyWith(fontSize: 15, color: p.muted),
        ),
      };
      return Semantics(
        label: '${b.name}: ${s.label}',
        child: ExcludeSemantics(
          child: note == null ? child : Tooltip(message: note, child: child),
        ),
      );
    }

    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Table(
          columnWidths: {
            0: const FlexColumnWidth(1.3),
            for (var i = 1; i <= backends.length; i++)
              i: const FlexColumnWidth(),
          },
          defaultVerticalAlignment: TableCellVerticalAlignment.middle,
          children: [
            TableRow(
              decoration: BoxDecoration(
                border: Border(bottom: BorderSide(color: p.line)),
              ),
              children: [
                const SizedBox(height: 36),
                for (final b in backends)
                  Padding(
                    padding: const EdgeInsets.symmetric(horizontal: 4),
                    child: Text(
                      b.name,
                      style: t.small.copyWith(
                        fontSize: 13.5,
                        fontWeight: FontWeight.w700,
                      ),
                    ),
                  ),
              ],
            ),
            for (final k in rows)
              TableRow(
                decoration: BoxDecoration(
                  border: Border(bottom: BorderSide(color: p.line)),
                ),
                children: [
                  Padding(
                    padding: const EdgeInsets.symmetric(vertical: 10),
                    child: Text(
                      featureName(k),
                      style: t.small.copyWith(color: p.text),
                    ),
                  ),
                  for (final b in backends)
                    Padding(
                      padding: const EdgeInsets.symmetric(horizontal: 4),
                      child: cell(b, k),
                    ),
                ],
              ),
          ],
        ),
        if (nobody.isNotEmpty) ...[
          const SizedBox(height: 8),
          Text(
            'None of them includes: '
            '${nobody.map(featureWord).join(', ')}.',
            style: t.small,
          ),
        ],
        const SizedBox(height: 6),
        Text(
          'Used: runs on every request here. Real-app test: runs only in '
          'that test. Built in: the framework has it, this app leaves it off.',
          style: t.small.copyWith(fontSize: 13.5),
        ),
      ],
    );
  }
}
