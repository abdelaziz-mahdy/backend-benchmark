import 'package:material_ui/material_ui.dart';
import 'package:provider/provider.dart';
import 'package:url_launcher/link.dart';
import 'package:url_launcher/url_launcher.dart';

import '../models/plain.dart';
import '../state/dashboard_state.dart';
import '../utils/theme_constants.dart';
import 'calm.dart';

const kRepoUrl = 'https://github.com/abdelaziz-mahdy/backend-benchmark';
const kAddFrameworkUrl = '$kRepoUrl/blob/main/Contribution.md';

/// The widest the site's frame and content get on a big screen.
const kSiteWidth = kHomeWidth;

/// Centres [child] at the site width with the side gutters.
class SiteWidth extends StatelessWidget {
  final Widget child;
  final double max;

  const SiteWidth({super.key, required this.child, this.max = kSiteWidth});

  @override
  Widget build(BuildContext context) => Padding(
    padding: const EdgeInsets.symmetric(horizontal: 20),
    child: Center(
      child: ConstrainedBox(
        constraints: BoxConstraints(maxWidth: max),
        child: child,
      ),
    ),
  );
}

/// The bar at the top of every page: the wordmark (home), the four pages
/// and a link to the code.
class SiteHeader extends StatelessWidget {
  const SiteHeader({super.key});

  @override
  Widget build(BuildContext context) {
    final state = context.watch<DashboardState>();
    final p = context.palette;
    final t = Txt(p);
    return Container(
      decoration: BoxDecoration(
        color: p.surface,
        border: Border(bottom: BorderSide(color: p.line)),
      ),
      child: SiteWidth(
        max: kResultsWidth,
        child: LayoutBuilder(
          builder: (context, c) {
            // Phones show the mark alone, so the two links keep words; at
            // very large text sizes the mark shrinks rather than overflow.
            final tiny = c.maxWidth < 420;
            return SizedBox(
              height: 60,
              child: Row(
                children: [
                  Expanded(
                    child: Align(
                      alignment: Alignment.centerLeft,
                      child: Pressable(
                        onTap: state.goHome,
                        radius: 8,
                        semanticLabel: "Backend Bench, home: who's fastest",
                        builder: (context, hovered) => tiny
                            ? const FittedBox(
                                fit: BoxFit.scaleDown,
                                child: _Mark(),
                              )
                            : Row(
                                mainAxisSize: MainAxisSize.min,
                                children: [
                                  const _Mark(),
                                  if (!tiny) const SizedBox(width: 10),
                                  if (!tiny)
                                    Flexible(
                                      child: Text(
                                        'Backend Bench',
                                        maxLines: 1,
                                        overflow: TextOverflow.fade,
                                        softWrap: false,
                                        style: t.body.copyWith(
                                          fontSize: 17,
                                          fontWeight: FontWeight.w700,
                                          letterSpacing: -0.2,
                                        ),
                                      ),
                                    ),
                                ],
                              ),
                      ),
                    ),
                  ),
                  _NavLink(
                    label: 'How we test',
                    icon: Icons.science_outlined,
                    on: state.page == DashboardPage.method,
                    onTap: () => state.setPage(DashboardPage.method),
                  ),
                  const SizedBox(width: 6),
                  const MoreMenu(),
                ],
              ),
            );
          },
        ),
      ),
    );
  }
}

/// "More": the pages most visitors never need (every number, history,
/// what the benchmark changed elsewhere) and the project links.
class MoreMenu extends StatelessWidget {
  const MoreMenu({super.key});

  @override
  Widget build(BuildContext context) {
    final state = context.watch<DashboardState>();
    final p = context.palette;
    final t = Txt(p);
    PopupMenuItem<VoidCallback> item(
      String label,
      IconData icon,
      VoidCallback go, {
      bool on = false,
      bool external = false,
    }) => PopupMenuItem<VoidCallback>(
      value: go,
      height: 48,
      child: Row(
        children: [
          Icon(icon, size: 19, color: on ? p.accent : p.muted),
          const SizedBox(width: 12),
          Expanded(
            child: Text(
              label,
              style: t.body.copyWith(
                fontSize: 15.5,
                fontWeight: on ? FontWeight.w700 : FontWeight.w400,
              ),
            ),
          ),
          if (external) Icon(Icons.open_in_new, size: 16, color: p.muted),
        ],
      ),
    );
    final home = state.page == DashboardPage.home;
    return PopupMenuButton<VoidCallback>(
      tooltip: 'More pages and links',
      position: PopupMenuPosition.under,
      onSelected: (go) => go(),
      itemBuilder: (context) => [
        item(
          'All results',
          Icons.table_rows_outlined,
          () => state.setView(HomeView.all),
          on: home && state.view == HomeView.all,
        ),
        item(
          'History',
          Icons.history,
          () => state.setPage(DashboardPage.history),
          on: state.page == DashboardPage.history,
        ),
        item(
          'Contributions',
          Icons.handshake_outlined,
          () => state.setPage(DashboardPage.contributions),
          on: state.page == DashboardPage.contributions,
        ),
        const PopupMenuDivider(),
        item(
          'Code on GitHub',
          Icons.code,
          () => launchUrl(Uri.parse(kRepoUrl), webOnlyWindowName: '_blank'),
          external: true,
        ),
        item(
          'Add your framework',
          Icons.add_circle_outline,
          () => launchUrl(
            Uri.parse(kAddFrameworkUrl),
            webOnlyWindowName: '_blank',
          ),
          external: true,
        ),
      ],
      child: Container(
        height: 44,
        padding: const EdgeInsets.symmetric(horizontal: 12),
        decoration: BoxDecoration(
          border: Border.all(color: p.line),
          borderRadius: BorderRadius.circular(8),
        ),
        child: Row(
          mainAxisSize: MainAxisSize.min,
          children: [
            Icon(Icons.menu, size: 19, color: p.text),
            const SizedBox(width: 6),
            Text('More', style: t.body.copyWith(fontSize: 15)),
          ],
        ),
      ),
    );
  }
}

/// The site mark: a speedometer on the accent colour.
class _Mark extends StatelessWidget {
  const _Mark();

  @override
  Widget build(BuildContext context) {
    final p = context.palette;
    return Container(
      width: 32,
      height: 32,
      decoration: BoxDecoration(
        color: p.accent,
        borderRadius: BorderRadius.circular(9),
      ),
      child: Icon(Icons.speed, size: 21, color: p.accentInk),
    );
  }
}

class _NavLink extends StatelessWidget {
  final String label;
  final IconData icon;
  final bool on;
  final VoidCallback onTap;

  const _NavLink({
    required this.label,
    required this.icon,
    required this.on,
    required this.onTap,
  });

  @override
  Widget build(BuildContext context) {
    final p = context.palette;
    final t = Txt(p);
    return Pressable(
      onTap: onTap,
      radius: 8,
      selected: on,
      semanticLabel: label,
      minWidth: 48,
      minHeight: 44,
      builder: (context, hovered) => Container(
        height: 44,
        padding: const EdgeInsets.symmetric(horizontal: 10),
        decoration: BoxDecoration(
          color: on
              ? p.accentSoft
              : hovered
              ? p.bg
              : Colors.transparent,
          borderRadius: BorderRadius.circular(8),
        ),
        child: Row(
          mainAxisSize: MainAxisSize.min,
          children: [
            Icon(icon, size: 19, color: on ? p.accent : p.muted),
            const SizedBox(width: 6),
            Text(
              label,
              style: t.body.copyWith(
                fontSize: 15,
                color: p.text,
                fontWeight: on ? FontWeight.w700 : FontWeight.w400,
              ),
            ),
          ],
        ),
      ),
    );
  }
}

/// The footer of every page: what the site is, its pages, the code, and how
/// to add a framework.
class SiteFooter extends StatelessWidget {
  const SiteFooter({super.key});

  @override
  Widget build(BuildContext context) {
    final state = context.watch<DashboardState>();
    final p = context.palette;
    final t = Txt(p);
    Widget col(String title, List<Widget> items) => Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Text(
          title,
          style: t.small.copyWith(
            fontSize: 13,
            fontWeight: FontWeight.w700,
            letterSpacing: 0.6,
          ),
        ),
        const SizedBox(height: 8),
        ...items.map(
          (w) => Padding(padding: const EdgeInsets.only(bottom: 6), child: w),
        ),
      ],
    );
    return Container(
      margin: const EdgeInsets.only(top: 56),
      decoration: BoxDecoration(
        color: p.surface,
        border: Border(top: BorderSide(color: p.line)),
      ),
      padding: const EdgeInsets.symmetric(vertical: 32),
      child: SiteWidth(
        max: kResultsWidth,
        child: SizedBox(
          width: double.infinity,
          child: Wrap(
            spacing: 56,
            runSpacing: 28,
            children: [
              SizedBox(
                width: 320,
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Row(
                      children: [
                        const _Mark(),
                        const SizedBox(width: 10),
                        Text(
                          'Backend Bench',
                          style: t.body.copyWith(
                            fontSize: 17,
                            fontWeight: FontWeight.w700,
                          ),
                        ),
                      ],
                    ),
                    const SizedBox(height: 10),
                    Text(
                      'The same small app, built in many backend frameworks '
                      'and tested the same way. Open source; every result is '
                      'kept as history.',
                      style: t.small.copyWith(fontSize: 14),
                    ),
                    const SizedBox(height: 8),
                    Text(kFootLine, style: t.small.copyWith(fontSize: 14)),
                  ],
                ),
              ),
              col('PAGES', [
                TextLink(
                  label: 'Results',
                  onTap: () => state.setPage(DashboardPage.home),
                ),
                TextLink(
                  label: 'History',
                  onTap: () => state.setPage(DashboardPage.history),
                ),
                TextLink(
                  label: 'Method',
                  onTap: () => state.setPage(DashboardPage.method),
                ),
                TextLink(
                  label: 'Contributions',
                  onTap: () => state.setPage(DashboardPage.contributions),
                ),
              ]),
              col('PROJECT', [
                _FooterUrl(url: kRepoUrl, label: 'GitHub'),
                _FooterUrl(url: kAddFrameworkUrl, label: 'Add your framework'),
              ]),
            ],
          ),
        ),
      ),
    );
  }
}

class _FooterUrl extends StatelessWidget {
  final String url;
  final String label;

  const _FooterUrl({required this.url, required this.label});

  @override
  Widget build(BuildContext context) => Link(
    uri: Uri.parse(url),
    target: LinkTarget.blank,
    builder: (context, follow) =>
        TextLink(label: label, onTap: () => follow?.call()),
  );
}
