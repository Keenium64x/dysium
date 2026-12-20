import { COMPONENTS, DENSITIES, PAGE_BASE, SPACE_STEPS, TEXT_ROLES, TEXT_STEPS } from "./visual-spec.mjs"
import { camelCase } from "./data-contract.mjs"

// =============================================================================
// region FLUTTER RENDERING OF THE VISUAL SPEC
// =============================================================================

// Renders the stack-free visual spec (visual-spec.mjs) as Dart, so a Flutter app
// gets the same text roles, fluid sizes and component parts as the web target:
//   DysiumMetrics   every spacing and font-size token at the current window width,
//                   computed exactly as the browser's clamp() does
//   DysiumTextRole  display, headline, title, body, label, caption
//   DysiumButton, DysiumCard, DysiumField, DysiumBadge   built from COMPONENTS

const num = (value) => Number.isInteger(value) ? `${value}.0` : `${Math.round(value * 10000) / 10000}`
const tokenName = (key) => { const name = camelCase(key.replace(/^-/, "minus-")); return /^[0-9]/.test(name) ? `s${name}` : name }
const colourField = (role) => camelCase(role)

const fluidEntries = (fixed, fluid) => Object.keys(fixed).map((key) => {
  const f = fluid[key]
  return f ? `    ${JSON.stringify(key)}: [${num(f.min)}, ${num(f.max)}, ${num(f.intercept)}, ${num(f.slope)}],` : `    ${JSON.stringify(key)}: [${num(fixed[key])}, ${num(fixed[key])}, ${num(fixed[key])}, 0.0],`
}).join("\n")

/** Dart appended to theme.dart: fluid metrics and text roles. */
export const renderFlutterTypeAndMetrics = (tokens) => {
  const weight = (w) => `FontWeight.w${w}`
  const family = (f) => f === "a" ? "DysiumFonts.display" : f === "b" ? "DysiumFonts.body" : "DysiumFonts.mono"
  const roleCases = Object.entries(TEXT_ROLES).map(([name, role]) => `      DysiumTextRole.${name} => TextStyle(
          fontFamily: ${family(role.family)},
          fontSize: partText(${JSON.stringify(role.size)}),
          height: ${num(tokens.lineHeight[role.lineHeight])},
          leadingDistribution: TextLeadingDistribution.even,
          fontWeight: ${weight(role.weight)},
          color: c.${colourField(role.color)},
        ),`).join("\n")
  return `
/// Text roles from the visual spec; the web target renders the same roles as \`.dy-role-NAME\` classes.
enum DysiumTextRole { ${Object.keys(TEXT_ROLES).join(", ")} }

/// Densities from the visual spec; the web target sets the same with \`data-density\`.
/// Compact moves text roles and component-internal spacing one token step down.
enum DysiumDensity { ${Object.keys(DENSITIES).join(", ")} }

/// Carries the density on the theme, so DysiumMetrics.of finds it.
@immutable
class DysiumDensityTheme extends ThemeExtension<DysiumDensityTheme> {
  const DysiumDensityTheme(this.density);
  final DysiumDensity density;

  @override
  DysiumDensityTheme copyWith({DysiumDensity? density}) => DysiumDensityTheme(density ?? this.density);

  @override
  DysiumDensityTheme lerp(ThemeExtension<DysiumDensityTheme>? other, double t) => other is DysiumDensityTheme && t >= 0.5 ? other : this;
}

/// Token sizes at the current window width. Fluid tokens follow the browser's
/// clamp(min, intercept + slope * width, max), so a Flutter window and a browser
/// window of the same width get the same spacing and type.
@immutable
class DysiumMetrics {
  const DysiumMetrics(this.width, {this.density = DysiumDensity.comfortable});

  /// Logical width of the window (or the viewport, in Flutter web).
  final double width;

  final DysiumDensity density;

  static DysiumMetrics of(BuildContext context) => DysiumMetrics(
        MediaQuery.maybeSizeOf(context)?.width ?? 1280,
        density: Theme.of(context).extension<DysiumDensityTheme>()?.density ?? DysiumDensity.comfortable,
      );

  static const Map<DysiumDensity, int> _steps = { ${Object.entries(DENSITIES).map(([name, d]) => `DysiumDensity.${name}: ${d.step}`).join(", ")} };
  static const List<String> _spaceSteps = [${SPACE_STEPS.map((t) => `'${t}'`).join(", ")}];
  static const List<String> _textSteps = [${TEXT_STEPS.map((t) => `'${t}'`).join(", ")}];

  static String _shift(List<String> steps, String token, int step) {
    final index = steps.indexOf(token);
    if (index < 0 || step == 0) return token;
    return steps[(index + step).clamp(0, steps.length - 1)];
  }

  static const Map<String, List<double>> _space = {
${fluidEntries(tokens.spacing, tokens.fluid?.spacing ?? {})}
  };

  static const Map<String, List<double>> _text = {
${fluidEntries(tokens.fontSize, tokens.fluid?.fontSize ?? {})}
  };

  double _resolve(Map<String, List<double>> scale, String token) {
    final f = scale[token];
    if (f == null) throw ArgumentError('Unknown token $token');
    return (f[2] + f[3] * width).clamp(f[0], f[1]).toDouble();
  }

  /// A spacing token ("3xs" … "3xl", "s-m") at this width. "0" is zero.
  double space(String token) => token == '0' ? 0 : _resolve(_space, token);

  /// A font-size token ("-2" … "5") at this width.
  double text(String token) => _resolve(_text, token);

  /// A component-internal spacing token, moved by the density (page spacing uses space).
  double part(String token) => space(_shift(_spaceSteps, token, _steps[density]!));

  /// A component or role font-size token, moved by the density.
  double partText(String token) => text(_shift(_textSteps, token, _steps[density]!));

  TextStyle role(DysiumTextRole role, DysiumColors c) => switch (role) {
${roleCases}
      };

  /// A strut that holds every line of an editable field at the role's line height,
  /// as CSS line-height does; an empty TextField otherwise measures without it.
  StrutStyle strut(DysiumTextRole role, DysiumColors c) {
    final style = this.role(role, c);
    return StrutStyle(fontFamily: style.fontFamily, fontSize: style.fontSize, height: style.height, leadingDistribution: TextLeadingDistribution.even, fontWeight: style.fontWeight, forceStrutHeight: true);
  }
}

/// The page base from the visual spec: canvas behind, body text by default.
class DysiumPage extends StatelessWidget {
  const DysiumPage({super.key, required this.child});
  final Widget child;

  @override
  Widget build(BuildContext context) {
    final c = DysiumColors.of(context);
    final m = DysiumMetrics.of(context);
    return ColoredBox(
      color: c.${colourField(PAGE_BASE.background)},
      child: DefaultTextStyle(style: m.role(DysiumTextRole.${PAGE_BASE.role}, c), child: child),
    );
  }
}

/// Text in a role: the Flutter counterpart of \`<p class="dy-role-…">\`.
class DysiumText extends StatelessWidget {
  const DysiumText(this.text, {super.key, this.role = DysiumTextRole.${PAGE_BASE.role}, this.color, this.maxLines, this.overflow});
  final String text;
  final DysiumTextRole role;
  final Color? color;
  final int? maxLines;
  final TextOverflow? overflow;

  @override
  Widget build(BuildContext context) {
    final style = DysiumMetrics.of(context).role(role, DysiumColors.of(context));
    return Text(text, maxLines: maxLines, overflow: overflow, style: color == null ? style : style.copyWith(color: color));
  }
}
`
}

const radius = (token) => `DysiumRadius.${tokenName(token)}`
const colour = (role) => role === "transparent" ? "Colors.transparent" : `c.${colourField(role)}`

/** Dart for the spec components, replacing the hand-written button, card and field. */
/**
 * ThemeData arguments that make plain Material widgets follow the visual spec, so a
 * screen written with FilledButton, OutlinedButton, TextField or Text(style: titleMedium)
 * matches the Dysium components beside it. Needs \`m\` (DysiumMetrics) and \`c\` in scope.
 * Material's styles are fixed per theme, so they take the designed (widest) size.
 */
export const renderFlutterMaterialTheme = () => {
  const { button, field } = COMPONENTS
  const v = button.variants
  // Material text style -> spec role. Title styles below titleLarge are labels in the spec.
  const textMap = { displayLarge: "display", displayMedium: "display", displaySmall: "display", headlineLarge: "headline", headlineMedium: "headline", headlineSmall: "headline", titleLarge: "title", titleMedium: "label", titleSmall: "label", bodyLarge: "body", bodyMedium: "body", bodySmall: "caption", labelLarge: "label", labelMedium: "label", labelSmall: "caption" }
  const buttonTheme = (name, styleFrom, variant, border = true) => `      ${name}: ${name.replace(/^./, (l) => l.toUpperCase()).replace("Theme", "ThemeData")}(style: _button(${styleFrom}, m, c, ${colour(variant.background)}, ${colour(variant.foreground)}, ${border ? colour(variant.border) : "Colors.transparent"})),`
  return `      textTheme: TextTheme(
${Object.entries(textMap).map(([style, role]) => `        ${style}: m.role(DysiumTextRole.${role}, c),`).join("\n")}
      ),
${buttonTheme("filledButtonTheme", "FilledButton.styleFrom", v.primary)}
${buttonTheme("elevatedButtonTheme", "ElevatedButton.styleFrom", v.primary)}
${buttonTheme("outlinedButtonTheme", "OutlinedButton.styleFrom", v.ghost)}
${buttonTheme("textButtonTheme", "TextButton.styleFrom", v.ghost, false)}
      inputDecorationTheme: InputDecorationTheme(
        isDense: true,
        filled: true,
        fillColor: ${colour(field.input.background)},
        contentPadding: EdgeInsets.symmetric(horizontal: m.part(${JSON.stringify(field.input.paddingInline)}) + ${num(field.input.borderWidth)}, vertical: m.part(${JSON.stringify(field.input.paddingBlock)}) + ${num(field.input.borderWidth)}),
        helperStyle: m.role(DysiumTextRole.${field.help.text}, c).copyWith(color: ${colour(field.help.color)}),
        errorStyle: m.role(DysiumTextRole.${field.error.text}, c).copyWith(color: ${colour(field.error.color)}),
        labelStyle: m.role(DysiumTextRole.${field.label}, c),
        border: OutlineInputBorder(borderRadius: BorderRadius.circular(${radius(field.input.radius)}), borderSide: BorderSide(color: ${colour(field.input.border)}, width: ${num(field.input.borderWidth)})),
        enabledBorder: OutlineInputBorder(borderRadius: BorderRadius.circular(${radius(field.input.radius)}), borderSide: BorderSide(color: ${colour(field.input.border)}, width: ${num(field.input.borderWidth)})),
        focusedBorder: OutlineInputBorder(borderRadius: BorderRadius.circular(${radius(field.input.radius)}), borderSide: BorderSide(color: ${colour(field.focus.outline)}, width: ${num(field.focus.width)})),
        errorBorder: OutlineInputBorder(borderRadius: BorderRadius.circular(${radius(field.input.radius)}), borderSide: BorderSide(color: ${colour(field.error.color)}, width: ${num(field.input.borderWidth)})),
        focusedErrorBorder: OutlineInputBorder(borderRadius: BorderRadius.circular(${radius(field.input.radius)}), borderSide: BorderSide(color: ${colour(field.error.color)}, width: ${num(field.focus.width)})),
      ),`
}

/** The static helper the theme's button themes call; disabled is the spec's opacity on both colours. */
export const renderFlutterButtonHelper = (tokens) => {
  const { button } = COMPONENTS
  return `  static ButtonStyle _button(ButtonStyle Function({Color? backgroundColor, Color? foregroundColor, Color? disabledBackgroundColor, Color? disabledForegroundColor, TextStyle? textStyle, EdgeInsetsGeometry? padding, Size? minimumSize, MaterialTapTargetSize? tapTargetSize, VisualDensity? visualDensity, OutlinedBorder? shape, BorderSide? side, double? elevation}) styleFrom, DysiumMetrics m, DysiumColors c, Color background, Color foreground, Color border) => styleFrom(
        backgroundColor: background,
        foregroundColor: foreground,
        disabledBackgroundColor: background.withValues(alpha: background.a * ${button.disabledOpacity}),
        disabledForegroundColor: foreground.withValues(alpha: foreground.a * ${button.disabledOpacity}),
        // Controls share one height: the button takes the control line height (visual spec CONTROL).
        textStyle: m.role(DysiumTextRole.${button.text}, c).copyWith(color: foreground, height: ${num(tokens.lineHeight[button.lineHeight])}),
        // Flutter draws a shape's border inside its box; CSS adds it outside the padding.
        padding: EdgeInsets.symmetric(horizontal: m.part(${JSON.stringify(button.paddingInline)}) + ${num(button.borderWidth)}, vertical: m.part(${JSON.stringify(button.paddingBlock)}) + ${num(button.borderWidth)}),
        minimumSize: Size.zero,
        tapTargetSize: MaterialTapTargetSize.shrinkWrap,
        visualDensity: VisualDensity.standard,
        elevation: 0,
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(${radius(button.radius)})),
        side: BorderSide(color: border, width: ${num(button.borderWidth)}),
      );`
}

export const renderFlutterSpecComponents = (tokens) => {
  const { button, card, field, badge } = COMPONENTS
  const variantCases = Object.entries(button.variants).map(([name, v]) => `      DysiumButtonVariant.${name} => (${colour(v.background)}, ${colour(v.foreground)}, ${colour(v.border)}),`).join("\n")
  const toneCases = Object.entries(badge.tones).map(([name, role]) => `      DysiumBadgeTone.${name} => c.${colourField(role)},`).join("\n")
  return `
enum DysiumButtonVariant { ${Object.keys(button.variants).join(", ")} }

/// Button contract (visual spec "button"): idle, disabled, loading; variants ${Object.keys(button.variants).join(", ")}.
class DysiumButton extends StatelessWidget {
  const DysiumButton({super.key, required this.label, this.onPressed, this.variant = DysiumButtonVariant.primary, this.loading = false, this.icon});

  final String label;
  final VoidCallback? onPressed;
  final DysiumButtonVariant variant;
  final bool loading;
  final IconData? icon;

  @override
  Widget build(BuildContext context) {
    final c = DysiumColors.of(context);
    final m = DysiumMetrics.of(context);
    final (Color background, Color foreground, Color border) = switch (variant) {
${variantCases}
    };
    final enabled = onPressed != null && !loading;
    // Controls share one height: the button takes the control line height (visual spec CONTROL).
    final text = m.role(DysiumTextRole.${button.text}, c).copyWith(color: foreground, height: ${num(tokens.lineHeight[button.lineHeight])});
    return Opacity(
      opacity: enabled ? 1 : ${button.disabledOpacity},
      child: TextButton(
        onPressed: enabled ? onPressed : null,
        style: TextButton.styleFrom(
          backgroundColor: background,
          foregroundColor: foreground,
          disabledBackgroundColor: background,
          disabledForegroundColor: foreground,
          textStyle: text,
          // Flutter draws a shape's border inside its box; CSS adds it outside the padding.
          padding: EdgeInsets.symmetric(horizontal: m.part(${JSON.stringify(button.paddingInline)}) + ${num(button.borderWidth)}, vertical: m.part(${JSON.stringify(button.paddingBlock)}) + ${num(button.borderWidth)}),
          minimumSize: Size.zero,
          tapTargetSize: MaterialTapTargetSize.shrinkWrap,
          visualDensity: VisualDensity.standard,
          splashFactory: NoSplash.splashFactory,
          shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(${radius(button.radius)})),
          // side, not shape.side: a theme's button side would override the shape's.
          side: BorderSide(color: border, width: ${num(button.borderWidth)}),
        ),
        child: Row(mainAxisSize: MainAxisSize.min, children: [
          if (loading) SizedBox.square(dimension: m.partText(${JSON.stringify(TEXT_ROLES[button.text].size)}), child: CircularProgressIndicator(strokeWidth: 2, color: foreground))
          else if (icon != null) Icon(icon, size: m.partText(${JSON.stringify(TEXT_ROLES[button.text].size)}), color: foreground),
          if (loading || icon != null) SizedBox(width: m.part(${JSON.stringify(button.gap)})),
          Text(label, style: text),
        ]),
      ),
    );
  }
}

/// Card contract (visual spec "card"): a bounded surface with optional title and action.
class DysiumCard extends StatelessWidget {
  const DysiumCard({super.key, required this.child, this.title, this.action, this.onTap});

  final Widget child;
  final String? title;
  final Widget? action;
  final VoidCallback? onTap;

  @override
  Widget build(BuildContext context) {
    final c = DysiumColors.of(context);
    final m = DysiumMetrics.of(context);
    final shape = RoundedRectangleBorder(borderRadius: BorderRadius.circular(${radius(card.radius)}), side: BorderSide(color: ${colour(card.border)}, width: ${num(card.borderWidth)}));
    return Material(
      color: ${colour(card.background)},
      shape: shape,
      clipBehavior: Clip.antiAlias,
      child: InkWell(
        onTap: onTap,
        splashFactory: NoSplash.splashFactory,
        child: Padding(
          padding: EdgeInsets.all(m.part(${JSON.stringify(card.padding)}) + ${num(card.borderWidth)}),
          child: DefaultTextStyle(
            style: m.role(DysiumTextRole.${card.text}, c).copyWith(color: ${colour(card.foreground)}),
            child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, mainAxisSize: MainAxisSize.min, children: [
              if (title != null || action != null)
                Padding(
                  padding: EdgeInsets.only(bottom: m.part(${JSON.stringify(card.headerGap)})),
                  child: Row(children: [
                    if (title != null) Expanded(child: Text(title!, style: m.role(DysiumTextRole.${card.title}, c))),
                    if (action != null) ...[SizedBox(width: m.part(${JSON.stringify(card.headerGap)})), action!],
                  ]),
                ),
              child,
            ]),
          ),
        ),
      ),
    );
  }
}

/// Field contract (visual spec "field"): labelled text input with help and error states.
///
/// The control's box is drawn here as CSS draws it: border, then padding, then a line
/// box of the body role's line height; the focus ring sits outside the box at the spec's
/// offset and moves nothing. Material's input decoration is not used because its box
/// differs by engine (CanvasKit measures an empty field without the strut).
class DysiumField extends StatefulWidget {
  const DysiumField({super.key, required this.label, this.controller, this.help, this.error, this.obscure = false, this.onChanged, this.keyboardType, this.maxLines = 1, this.readOnly = false});

  final String label;
  final TextEditingController? controller;
  final String? help;
  final String? error;
  final bool obscure;
  final ValueChanged<String>? onChanged;
  final TextInputType? keyboardType;
  final int? maxLines;
  final bool readOnly;

  @override
  State<DysiumField> createState() => _DysiumFieldState();
}

class _DysiumFieldState extends State<DysiumField> {
  final FocusNode _focus = FocusNode();

  @override
  void initState() {
    super.initState();
    _focus.addListener(_focusChanged);
  }

  void _focusChanged() {
    setState(() {});
  }

  @override
  void dispose() {
    _focus.removeListener(_focusChanged);
    _focus.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final c = DysiumColors.of(context);
    final m = DysiumMetrics.of(context);
    final note = widget.error ?? widget.help;
    final inputStyle = m.role(DysiumTextRole.${field.input.text}, c).copyWith(color: ${colour(field.input.foreground)}, height: ${num(tokens.lineHeight[field.input.lineHeight])});
    final line = inputStyle.fontSize! * inputStyle.height!;
    const borderWidth = ${num(field.input.borderWidth)};
    const ringWidth = ${num(field.focus.width)};
    const ringOffset = ${num(field.focus.offset)};
    final radius = ${radius(field.input.radius)};
    final box = Container(
      // Container adds the border to the padding, as CSS box-sizing does.
      constraints: BoxConstraints(minHeight: line + 2 * (m.part(${JSON.stringify(field.input.paddingBlock)}) + borderWidth)),
      padding: EdgeInsets.symmetric(horizontal: m.part(${JSON.stringify(field.input.paddingInline)}), vertical: m.part(${JSON.stringify(field.input.paddingBlock)})),
      alignment: AlignmentDirectional.centerStart,
      decoration: BoxDecoration(
        color: ${colour(field.input.background)},
        borderRadius: BorderRadius.circular(radius),
        border: Border.all(color: widget.error == null ? ${colour(field.input.border)} : ${colour(field.error.color)}, width: borderWidth),
      ),
      child: TextField(
        controller: widget.controller,
        focusNode: _focus,
        obscureText: widget.obscure,
        onChanged: widget.onChanged,
        keyboardType: widget.keyboardType,
        maxLines: widget.maxLines,
        readOnly: widget.readOnly,
        style: inputStyle,
        strutStyle: m.strut(DysiumTextRole.${field.input.text}, c),
        cursorColor: ${colour(field.focus.outline)},
        // Every inherited decoration is off: the app theme's input borders and fill must not draw a second box.
        decoration: const InputDecoration(isCollapsed: true, isDense: true, contentPadding: EdgeInsets.zero, filled: false, border: InputBorder.none, enabledBorder: InputBorder.none, focusedBorder: InputBorder.none, errorBorder: InputBorder.none, focusedErrorBorder: InputBorder.none, disabledBorder: InputBorder.none),
      ),
    );
    return Column(crossAxisAlignment: CrossAxisAlignment.stretch, mainAxisSize: MainAxisSize.min, children: [
      Text(widget.label, style: m.role(DysiumTextRole.${field.label}, c)),
      SizedBox(height: m.part(${JSON.stringify(field.gap)})),
      Semantics(
        label: widget.label,
        child: Stack(clipBehavior: Clip.none, children: [
          box,
          if (_focus.hasFocus)
            Positioned(
              left: -(ringOffset + ringWidth),
              top: -(ringOffset + ringWidth),
              right: -(ringOffset + ringWidth),
              bottom: -(ringOffset + ringWidth),
              child: IgnorePointer(
                child: DecoratedBox(
                  decoration: BoxDecoration(
                    borderRadius: BorderRadius.circular(radius == 0 ? 0 : radius + ringOffset + ringWidth),
                    border: Border.all(color: ${colour(field.focus.outline)}, width: ringWidth),
                  ),
                ),
              ),
            ),
        ]),
      ),
      if (note != null) ...[
        SizedBox(height: m.part(${JSON.stringify(field.gap)})),
        Text(note, style: m.role(DysiumTextRole.${field.help.text}, c).copyWith(color: widget.error != null ? ${colour(field.error.color)} : ${colour(field.help.color)})),
      ],
    ]);
  }
}

enum DysiumBadgeTone { ${Object.keys(badge.tones).join(", ")} }

/// Badge contract (visual spec "badge"): a tone at ${badge.fillMix * 100}% behind and ${badge.borderMix * 100}% around, as the web's color-mix.
class DysiumBadge extends StatelessWidget {
  const DysiumBadge({super.key, required this.label, this.tone = DysiumBadgeTone.neutral, this.icon});

  final String label;
  final DysiumBadgeTone tone;
  final IconData? icon;

  static Color toneColor(DysiumColors c, DysiumBadgeTone tone) => switch (tone) {
${toneCases}
      };

  @override
  Widget build(BuildContext context) {
    final c = DysiumColors.of(context);
    final m = DysiumMetrics.of(context);
    final colour = toneColor(c, tone);
    final text = m.role(DysiumTextRole.${badge.text}, c).copyWith(fontSize: m.partText(${JSON.stringify(badge.size)}), color: colour);
    return Semantics(
      label: label,
      excludeSemantics: true,
      child: Container(
        padding: EdgeInsets.symmetric(horizontal: m.part(${JSON.stringify(badge.paddingInline)}), vertical: m.part(${JSON.stringify(badge.paddingBlock)})),
        decoration: BoxDecoration(
          color: colour.withValues(alpha: colour.a * ${badge.fillMix}),
          border: Border.all(color: colour.withValues(alpha: colour.a * ${badge.borderMix}), width: ${num(badge.borderWidth)}),
          borderRadius: BorderRadius.circular(${radius(badge.radius)}),
        ),
        child: Row(mainAxisSize: MainAxisSize.min, children: [
          if (icon != null) ...[Icon(icon, size: m.partText(${JSON.stringify(badge.size)}), color: colour), SizedBox(width: m.part(${JSON.stringify(badge.gap)}))],
          Flexible(child: Text(label, maxLines: 1, softWrap: false, overflow: TextOverflow.ellipsis, style: text)),
        ]),
      ),
    );
  }
}
`
}

// endregion FLUTTER RENDERING OF THE VISUAL SPEC
