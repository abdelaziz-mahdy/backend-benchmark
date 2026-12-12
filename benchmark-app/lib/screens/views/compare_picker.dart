import 'package:material_ui/material_ui.dart';

import '../../models/plain.dart';
import '../../models/results.dart';
import '../../state/dashboard_state.dart';
import '../../utils/colors.dart';
import '../../utils/theme_constants.dart';
import '../../widgets/calm.dart';
import 'ranking.dart' show aboutLine;

/// Frameworks grouped by language (languages by name, frameworks by name
/// in each), for pickers that show the hierarchy.
List<(String, List<BackendResult>)> byLanguage(List<BackendResult> all) {
  final groups = <String, List<BackendResult>>{};
  for (final b in all) {
    (groups[b.language] ??= []).add(b);
  }
  final langs = groups.keys.toList()
    ..sort((a, c) => languageLabel(a).compareTo(languageLabel(c)));
  return [
    for (final l in langs)
      (l, groups[l]!..sort((a, c) => a.name.compareTo(c.name))),
  ];
}

/// "Compare with…": pick a framework to put next to [from]; both go into
/// Compare (keeping any picks already there) and Compare opens.
Future<void> showComparePicker(
  BuildContext context,
  DashboardState state,
  BackendResult from,
) => showDialog<void>(
  context: context,
  builder: (context) => _ComparePicker(state: state, from: from),
);

class _ComparePicker extends StatefulWidget {
  final DashboardState state;
  final BackendResult from;

  const _ComparePicker({required this.state, required this.from});

  @override
  State<_ComparePicker> createState() => _ComparePickerState();
}

class _ComparePickerState extends State<_ComparePicker> {
  String _query = '';

  @override
  Widget build(BuildContext context) {
    final p = context.palette;
    final t = Txt(p);
    final state = widget.state;
    final from = widget.from;
    final others = [
      for (final b in state.run?.backends ?? const <BackendResult>[])
        if (b.key != from.key && b.matches(_query)) b,
    ];
    final full = !state.canCompareWith([from.key, '__any__']);
    final size = MediaQuery.sizeOf(context);
    return Dialog(
      backgroundColor: p.surface,
      insetPadding: const EdgeInsets.all(16),
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.circular(kRadius),
      ),
      child: ConstrainedBox(
        constraints: BoxConstraints(
          maxWidth: 480,
          maxHeight: size.height < 640 ? size.height - 32 : 600,
        ),
        child: Padding(
          padding: const EdgeInsets.fromLTRB(20, 18, 20, 12),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Semantics(
                header: true,
                child: Text('Compare ${from.name} with…', style: t.h3),
              ),
              const SizedBox(height: 12),
              if (full) ...[
                Text(
                  'Compare already holds '
                  '${numberWord(DashboardState.maxCompare)}. Open it to '
                  'remove one first.',
                  style: t.smallText,
                ),
                const SizedBox(height: 8),
              ],
              TextField(
                autofocus: true,
                onChanged: (v) => setState(() => _query = v),
                style: t.body,
                decoration: InputDecoration(
                  hintText: 'Name or language',
                  hintStyle: t.muted,
                  prefixIcon: Icon(Icons.search, color: p.muted),
                  isDense: true,
                  border: OutlineInputBorder(
                    borderRadius: BorderRadius.circular(10),
                  ),
                ),
              ),
              const SizedBox(height: 8),
              Flexible(
                child: others.isEmpty
                    ? Padding(
                        padding: const EdgeInsets.symmetric(vertical: 16),
                        child: Text(
                          'No framework matches "${_query.trim()}".',
                          style: t.body,
                        ),
                      )
                    : ListView(
                        shrinkWrap: true,
                        children: [
                          for (final (lang, group) in byLanguage(others)) ...[
                            Padding(
                              padding: const EdgeInsets.only(
                                top: 10,
                                bottom: 2,
                              ),
                              child: Text(
                                languageLabel(lang),
                                style: t.small.copyWith(
                                  fontWeight: FontWeight.w700,
                                ),
                              ),
                            ),
                            for (final b in group)
                              _Choice(
                                backend: b,
                                picked: state.compareKeys.contains(b.key),
                                onTap: !state.canCompareWith([from.key, b.key])
                                    ? null
                                    : () {
                                        Navigator.of(context).pop();
                                        state.compareWith(from.key, b.key);
                                      },
                              ),
                          ],
                        ],
                      ),
              ),
              const SizedBox(height: 10),
              Row(
                children: [
                  CalmButton(
                    label: 'Cancel',
                    onTap: () => Navigator.of(context).pop(),
                  ),
                  const Spacer(),
                  if (full)
                    CalmButton(
                      label: 'Open compare',
                      filled: true,
                      onTap: () {
                        Navigator.of(context).pop();
                        state.setView(HomeView.compare);
                      },
                    ),
                ],
              ),
            ],
          ),
        ),
      ),
    );
  }
}

class _Choice extends StatelessWidget {
  final BackendResult backend;
  final bool picked;
  final VoidCallback? onTap;

  const _Choice({
    required this.backend,
    required this.picked,
    required this.onTap,
  });

  @override
  Widget build(BuildContext context) {
    final p = context.palette;
    final t = Txt(p);
    final b = backend;
    return Pressable(
      onTap: onTap,
      radius: 8,
      minHeight: 48,
      semanticLabel:
          'Compare with ${b.name}${picked ? ', already in compare' : ''}',
      builder: (context, hovered) => Container(
        padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 6),
        decoration: BoxDecoration(
          color: hovered ? p.bg : Colors.transparent,
          borderRadius: BorderRadius.circular(8),
        ),
        child: ExcludeSemantics(
          child: Row(
            children: [
              LangBadge.of(b.key, b.language),
              const SizedBox(width: 10),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      b.name,
                      style: t.body.copyWith(
                        fontSize: 16,
                        height: 1.25,
                        color: onTap == null ? p.muted : p.text,
                      ),
                    ),
                    Text(
                      aboutLine(b),
                      style: t.small.copyWith(fontSize: 13.5, height: 1.3),
                    ),
                  ],
                ),
              ),
              if (picked) Icon(Icons.check, size: 18, color: p.accent),
            ],
          ),
        ),
      ),
    );
  }
}
