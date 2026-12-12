import 'package:material_ui/material_ui.dart';
import 'package:provider/provider.dart';

import '../models/plain.dart';
import '../screens/views/home_nav.dart';
import '../state/dashboard_state.dart';
import '../utils/theme_constants.dart';
import 'calm.dart';
import 'site_frame.dart';

/// The frameworks picked for Compare, in a bar at the bottom of the
/// results views: who is picked, Clear (with Undo) and Compare.
class CompareTray extends StatelessWidget {
  const CompareTray({super.key});

  @override
  Widget build(BuildContext context) {
    final state = context.watch<DashboardState>();
    final p = context.palette;
    final t = Txt(p);
    final names = [for (final k in state.compareKeys) state.nameOf(k)];
    final n = names.length;
    final ink = p.bg;
    return Semantics(
      container: true,
      label: 'Picked to compare',
      explicitChildNodes: true,
      child: SiteWidth(
        max: kResultsWidth,
        child: Container(
          padding: const EdgeInsets.fromLTRB(18, 10, 10, 10),
          decoration: BoxDecoration(
            color: p.text,
            borderRadius: const BorderRadius.vertical(top: Radius.circular(14)),
          ),
          child: Row(
            children: [
              Expanded(
                child: Text(
                  // Phones: the count; the names do not fit beside the
                  // buttons.
                  MediaQuery.sizeOf(context).width < 560
                      ? (n == 1 ? '1 picked. Pick one more.' : '$n picked')
                      : n == 1
                      ? '${capFirst(names.first)} picked. Pick one more to '
                            'compare.'
                      : 'Compare ${joinAnd(names)}',
                  maxLines: 2,
                  overflow: TextOverflow.ellipsis,
                  style: t.body.copyWith(color: ink, fontSize: 15.5),
                ),
              ),
              const SizedBox(width: 10),
              _TrayButton(
                label: 'Clear',
                onTap: () => _clear(context, state),
                filled: false,
              ),
              const SizedBox(width: 8),
              _TrayButton(
                label: 'Compare ($n)',
                onTap: () => HomeNav.of(context).go(HomeView.compare),
                filled: true,
              ),
            ],
          ),
        ),
      ),
    );
  }

  void _clear(BuildContext context, DashboardState state) {
    final picks = [...state.compareKeys];
    final parked = [...state.parkedCompare];
    final away = [...state.awayForRun];
    state.clearCompare();
    Messages.show(
      context,
      SnackBar(
        content: Text(
          'Cleared ${numberWord(picks.length)} '
          '${picks.length == 1 ? 'pick' : 'picks'} from compare.',
        ),
        behavior: SnackBarBehavior.floating,
        action: SnackBarAction(
          label: 'Undo',
          onPressed: () => state.undoClear(picks, parked, away),
        ),
      ),
    );
  }
}

class _TrayButton extends StatelessWidget {
  final String label;
  final VoidCallback onTap;
  final bool filled;

  const _TrayButton({
    required this.label,
    required this.onTap,
    required this.filled,
  });

  @override
  Widget build(BuildContext context) {
    final p = context.palette;
    final t = Txt(p);
    // On the dark bar: the accent fill keeps white text readable in light
    // mode; in dark mode the bar is light, so the fill is the dark accent.
    final fill = p.isDark ? const Color(0xFF0E6B5C) : p.accent;
    return Pressable(
      onTap: onTap,
      radius: 10,
      minHeight: 48,
      semanticLabel: label,
      builder: (context, hovered) => Container(
        constraints: const BoxConstraints(minHeight: 48),
        alignment: Alignment.center,
        padding: const EdgeInsets.symmetric(horizontal: 16),
        decoration: BoxDecoration(
          color: filled ? fill : (hovered ? p.muted : Colors.transparent),
          borderRadius: BorderRadius.circular(10),
          border: Border.all(color: filled ? fill : p.bg),
        ),
        child: ExcludeSemantics(
          child: Text(
            label,
            style: t.body.copyWith(
              fontSize: 15.5,
              height: 1.2,
              color: filled ? Colors.white : p.bg,
              fontWeight: filled ? FontWeight.w700 : FontWeight.w400,
            ),
          ),
        ),
      ),
    );
  }
}
