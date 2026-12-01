# Fonts

The board's typefaces, committed so that `next build` needs no internet access
(M13 final review, R2.1). `fonts.ts` loads them with `next/font/local`.

Each `.woff2` is a Google Fonts web subset, unmodified: the file
`fonts.googleapis.com/css2` pointed to on 2026-11-30, and byte-identical to the
file `next/font/google` downloaded for the previous builds. Each is a variable
font carrying the whole weight axis.

| File | Family | Subset | Google Fonts source | SHA-256 |
| --- | --- | --- | --- | --- |
| `rubik/rubik-hebrew.woff2` | Rubik (v31) | hebrew | `fonts.gstatic.com/s/rubik/v31/iJWKBXyIfDnIV7nDrXyw023e1Ik.woff2` | `e59af50ac91644907bc91d5a94bfa3be3ec32eac618fa4f841862507b21586ae` |
| `rubik/rubik-latin.woff2` | Rubik (v31) | latin | `fonts.gstatic.com/s/rubik/v31/iJWKBXyIfDnIV7nBrXyw023e.woff2` | `99ec7ccb40cf143f977c893649deece6cc2dcc7c0ff82ebf84b6584090f207ea` |
| `rubik/rubik-latin-ext.woff2` | Rubik (v31) | latin-ext | `fonts.gstatic.com/s/rubik/v31/iJWKBXyIfDnIV7nPrXyw023e1Ik.woff2` | `b11446f4d0b897435488492cdc6cd612f33748e2b010ac79eff74ea861cf8970` |
| `geist-mono/geist-mono-latin.woff2` | Geist Mono (v6) | latin | `fonts.gstatic.com/s/geistmono/v6/or3nQ6H-1_WfwkMZI_qYFrcdmhHkjko.woff2` | `5f3d6ad60f29d6cb708414ec6887163d63bf197377ef5417d2483ff31ace6c3b` |
| `geist-mono/geist-mono-latin-ext.woff2` | Geist Mono (v6) | latin-ext | `fonts.gstatic.com/s/geistmono/v6/or3nQ6H-1_WfwkMZI_qYFrkdmhHkjkotbA.woff2` | `745994b5cd950ec201b66526375f057d540847cccfc70f4f24f5f571d26d3923` |

## Licences

Both families are licensed under the SIL Open Font License 1.1, which allows
bundling them with software and redistributing them. Neither declares a
Reserved Font Name. The licence travels with the files:

- `rubik/OFL.txt` -- Copyright 2015 The Rubik Project Authors
  (<https://github.com/googlefonts/rubik>).
- `geist-mono/OFL.txt` -- Copyright 2024 The Geist Project Authors
  (<https://github.com/vercel/geist-font>).

Both `OFL.txt` files are copied unchanged from the `google/fonts` repository
(`ofl/rubik/OFL.txt`, `ofl/geistmono/OFL.txt`).

## Changing them

To add a weight, nothing is needed: the axis is already whole. To add a script,
download that subset's file from the same stylesheet and add a call in
`fonts.ts` with the subset's `unicode-range` copied from it. Record the file
here.
