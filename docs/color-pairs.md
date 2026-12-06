# Theme color pairs

Version 1. The Toolkit reference palette provides hue families for light and dark
interfaces. Each family specifies an sRGB foreground (`.fg`) and background (`.bg`).
Applications assign their own role names to families and resolve both colors together
for the active theme. For example, `red.fg` is dark red on pale `red.bg` in the light
theme, and light red on deep `red.bg` in the dark theme.

The [Toolkit theme contract](toolkit.md#the-host-contract) lets the host provide resolved
colors for interface controls and outlines. Saved drawings and their exports retain
their authored paints.

Hosts can import the pairs as `colorPairs[scheme][family]` from `@canvas-ir/toolkit/theme`.
The Toolkit tests compare the exported pairs with this table and check their contrast.

## Reference colors

Each ratio compares the foreground with the background shown in the same cell.

| Family      | CIELCh target hue / foreground chroma | Light foreground / fill        | Dark foreground / fill         |
| ----------- | ------------------------------------: | ------------------------------ | ------------------------------ |
| `red`       |                              25° / 48 | `#A63F45` / `#FFECEB` (5.40:1) | `#FFA9A7` / `#513332` (6.14:1) |
| `coral`     |                              45° / 47 | `#9C4A2E` / `#FFEDE6` (5.39:1) | `#FFAB8D` / `#4E352C` (6.13:1) |
| `orange`    |                              59° / 48 | `#92521D` / `#FEEDE2` (5.35:1) | `#FCAE75` / `#4B3728` (6.10:1) |
| `amber`     |                              75° / 43 | `#815B1A` / `#FBEFE0` (5.38:1) | `#E6B873` / `#463925` (6.13:1) |
| `yellow`    |                              99° / 42 | `#676517` / `#F3F1DF` (5.35:1) | `#C9C372` / `#3E3C25` (6.14:1) |
| `olive`     |                             118° / 36 | `#546A2B` / `#EDF3E1` (5.33:1) | `#B2C984` / `#363E27` (6.18:1) |
| `green`     |                             139° / 43 | `#2F7031` / `#E7F4E5` (5.30:1) | `#8ED18A` / `#2D402C` (6.19:1) |
| `mint`      |                             160° / 39 | `#00724B` / `#E1F6EA` (5.29:1) | `#77D3A6` / `#254133` (6.19:1) |
| `teal`      |                             184° / 39 | `#007066` / `#DDF6F1` (5.28:1) | `#59D5C4` / `#1D423C` (6.19:1) |
| `cyan`      |                             220° / 40 | `#006E81` / `#DEF5FB` (5.23:1) | `#4DD2EF` / `#1C4149` (6.19:1) |
| `blue`      |                             265° / 40 | `#2867A5` / `#EAF1FF` (5.18:1) | `#9CC4FF` / `#2E3D52` (6.17:1) |
| `indigo`    |                             280° / 49 | `#4061B3` / `#EEF0FF` (5.18:1) | `#B1BFFF` / `#363B52` (6.18:1) |
| `violet`    |                             295° / 54 | `#6258B5` / `#F2EFFF` (5.18:1) | `#C6B9FF` / `#3D3950` (6.20:1) |
| `plum`      |                             318° / 43 | `#844F93` / `#FAEDFC` (5.28:1) | `#E8ACF7` / `#47364B` (6.15:1) |
| `pink`      |                             340° / 45 | `#9A437E` / `#FFEBF7` (5.31:1) | `#FFA4DE` / `#4D3343` (6.21:1) |
| `raspberry` |                             358° / 47 | `#A53C68` / `#FFECF1` (5.37:1) | `#FFA7C5` / `#50333D` (6.16:1) |

## Color construction and contrast

CIELAB uses a D50 reference white. The cylindrical CIELCh coordinates give each pair a
target hue. Foreground and background lightness targets are 42 and 95 in the light
theme and 78 and 25 in the dark theme. Background chroma starts at 9 and 15,
respectively. The table gives the target foreground chroma for each family.

Convert to sRGB using D50-to-D65 chromatic adaptation. For samples outside sRGB, reduce
chroma at the target lightness and hue until they fit, then round to eight bits per
channel. The HEX values in the table are the reference values.

Use the WCAG relative-luminance contrast formula on the actual rendered pair. For
normal-size text use at least 4.5:1. For visual information needed to identify controls
or their states use at least 3:1 against adjacent colors. Check the actual surface
whenever a host uses a different background or mixes a tint, and check composited
colors when using opacity. Compare unrounded ratios to the thresholds. Pair any state
conveyed by color with a visible cue such as a label, icon or outline.

References are [CSS Color 4, CIELAB and CIELCh](https://www.w3.org/TR/css-color-4/#lab-colors),
[WCAG text contrast](https://www.w3.org/TR/WCAG22/#contrast-minimum),
[WCAG non-text contrast](https://www.w3.org/TR/WCAG22/#non-text-contrast) and
[WCAG use of color](https://www.w3.org/TR/WCAG22/#use-of-color).
