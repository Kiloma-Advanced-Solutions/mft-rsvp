import localFont from "next/font/local";

/*
  The board's two typefaces, served from this repository (M13 final review,
  R2.1). The organization's network has no internet access, and
  `next/font/google` downloads its files during `next build`, so a build there
  fails. These are the files that loader downloaded -- Google Fonts' web
  subsets, byte for byte. Their source and licences are in `./README.md`.

  Google serves a font as one file per script, each with a `unicode-range`, so
  the browser fetches the Hebrew file only for Hebrew text. `next/font/local`
  gives every file of one call the same range, so each subset is its own call,
  and all of a font's calls declare one family name, which the browser treats
  as one font, as it did Google's stylesheet.

  That family name must be the name of the font's last constant (`rubik`,
  `geistMono`): Next builds the `--font-rubik` and `--font-geist-mono` values
  from the constant's name, not from the declared family. Only that last call
  generates the metric-adjusted fallback face; the others set
  `adjustFontFallback: false`.

  Kept: Hebrew, Latin and Latin Extended for Rubik; Latin and Latin Extended
  for Geist Mono. Other scripts (Cyrillic, Arabic) fall through to the system
  fonts that follow in `app/styles/tokens.css`. The files are variable fonts,
  so `weight` is the axis range Google's stylesheet declared. Every argument is
  a literal because Next reads these calls at build time without running them.
*/

/* The interface font. Hebrew and Latin are preloaded, as before. */
const rubikHebrew = localFont({
  src: "./rubik/rubik-hebrew.woff2",
  weight: "300 900",
  display: "swap",
  adjustFontFallback: false,
  declarations: [
    { prop: "font-family", value: "rubik" },
    {
      prop: "unicode-range",
      value:
        "U+0307-0308, U+0590-05FF, U+200C-2010, U+20AA, U+25CC, U+FB1D-FB4F",
    },
  ],
  variable: "--font-rubik-hebrew",
});

const rubikLatinExt = localFont({
  src: "./rubik/rubik-latin-ext.woff2",
  weight: "300 900",
  display: "swap",
  preload: false,
  adjustFontFallback: false,
  declarations: [
    { prop: "font-family", value: "rubik" },
    {
      prop: "unicode-range",
      value:
        "U+0100-02BA, U+02BD-02C5, U+02C7-02CC, U+02CE-02D7, U+02DD-02FF, U+0304, U+0308, U+0329, U+1D00-1DBF, U+1E00-1E9F, U+1EF2-1EFF, U+2020, U+20A0-20AB, U+20AD-20C4, U+2113, U+2C60-2C7F, U+A720-A7FF",
    },
  ],
  variable: "--font-rubik-latin-ext",
});

const rubik = localFont({
  src: "./rubik/rubik-latin.woff2",
  weight: "300 900",
  display: "swap",
  declarations: [
    { prop: "font-family", value: "rubik" },
    {
      prop: "unicode-range",
      value:
        "U+0000-00FF, U+0131, U+0152-0153, U+02BB-02BC, U+02C6, U+02DA, U+02DC, U+0304, U+0308, U+0329, U+2000-206F, U+20AC, U+2122, U+2191, U+2193, U+2212, U+2215, U+FEFF, U+FFFD",
    },
  ],
  variable: "--font-rubik",
});

/* Monospaced text (`code`, `kbd`, `pre`). Latin is preloaded, as before. */
const geistMonoLatinExt = localFont({
  src: "./geist-mono/geist-mono-latin-ext.woff2",
  weight: "100 900",
  display: "swap",
  preload: false,
  adjustFontFallback: false,
  declarations: [
    { prop: "font-family", value: "geistMono" },
    {
      prop: "unicode-range",
      value:
        "U+0100-02BA, U+02BD-02C5, U+02C7-02CC, U+02CE-02D7, U+02DD-02FF, U+0304, U+0308, U+0329, U+1D00-1DBF, U+1E00-1E9F, U+1EF2-1EFF, U+2020, U+20A0-20AB, U+20AD-20C4, U+2113, U+2C60-2C7F, U+A720-A7FF",
    },
  ],
  variable: "--font-geist-mono-latin-ext",
});

const geistMono = localFont({
  src: "./geist-mono/geist-mono-latin.woff2",
  weight: "100 900",
  display: "swap",
  declarations: [
    { prop: "font-family", value: "geistMono" },
    {
      prop: "unicode-range",
      value:
        "U+0000-00FF, U+0131, U+0152-0153, U+02BB-02BC, U+02C6, U+02DA, U+02DC, U+0304, U+0308, U+0329, U+2000-206F, U+20AC, U+2122, U+2191, U+2193, U+2212, U+2215, U+FEFF, U+FFFD",
    },
  ],
  variable: "--font-geist-mono",
});

/**
 * The class names for `<html>`. Each one defines its call's CSS variable, and
 * referencing every call keeps its `@font-face` in the stylesheet; the tokens
 * read only `--font-rubik` and `--font-geist-mono`.
 */
export const FONT_VARIABLES = [
  rubikHebrew,
  rubikLatinExt,
  rubik,
  geistMonoLatinExt,
  geistMono,
]
  .map((font) => font.variable)
  .join(" ");
