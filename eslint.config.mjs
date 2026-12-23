import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

/** See "The application may not import the database administration tooling". */
const DATABASE_TOOLING = {
  group: ["**/seed.mts", "**/migrate.mts", "./seed.mts", "./migrate.mts"],
  message:
    "Database administration tooling is CLI-only: run it with " +
    "`npm run db:migrate` / `db:seed` / `db:reset`. Application " +
    "code goes through lib/db.ts.",
};

/** See "Navigation goes through the wrappers that add the public prefix". */
const UNPREFIXED_NAVIGATION = [
  {
    name: "next/link",
    message: "Next.js does not know the public prefix: use AppLink from components/ui.",
  },
  {
    name: "next/form",
    message: "Next.js does not know the public prefix, and nothing here adds it to a form's action.",
  },
  {
    name: "next/navigation",
    importNames: ["useRouter", "usePathname", "redirect", "permanentRedirect"],
    message:
      "Next.js does not know the public prefix: use useAppRouter / useAppPathname " +
      "from lib/navigation.ts, or redirectTo from lib/redirectTo.ts.",
  },
];

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
    // Claude Code worktrees, which live inside the repository at
    // `.claude/worktrees/<name>/`. Each is a separate checkout of this same
    // repository, with its own `.next/` build output and its own commit, so
    // linting them makes this checkout's result depend on the working state of
    // other branches -- and reports every source file two or three times over.
    //
    // ESLint has to be told: it does not read `.gitignore`, and it does not
    // skip dot-directories the way `tsc` does. The patterns above cannot cover
    // it either, because a flat-config `ignores` pattern containing a slash is
    // anchored to the config's base path -- `.next/**` matches `<root>/.next`
    // and nothing nested deeper.
    ".claude/worktrees/**",
  ]),

  /**
   * The application may not import the database administration tooling.
   *
   * `lib/data/migrate.mts` and `lib/data/seed.mts` are CLIs run by npm scripts.
   * Between them they issue DDL and delete every row this application owns, and
   * their safeguards -- `NODE_ENV`, an opt-in supplied at the moment of the
   * command -- are guards a request cannot reproduce. Nothing served over HTTP
   * has any business reaching them.
   *
   * Today nothing does. This rule is what keeps that true: the boundary was a
   * convention, and a convention is checked by whoever happens to notice.
   *
   * What it catches is static `import` and `export ... from`. A dynamic
   * `import()` is not seen by this rule, so it is not a sealed boundary -- but
   * the accidental version of this mistake is a plain import at the top of a
   * file, and that is the one it stops.
   *
   * Deliberately narrow. It names the two `.mts` CLIs and nothing else --
   * `lib/data/*.ts` is the application's own data-access layer, which
   * `lib/db.ts` must keep importing. The restriction is also scoped to the
   * application's `.ts`/`.tsx` files, so the CLIs themselves are unaffected.
   */
  {
    files: [
      "app/**/*.{ts,tsx}",
      "components/**/*.{ts,tsx}",
      "lib/**/*.{ts,tsx}",
    ],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          paths: UNPREFIXED_NAVIGATION,
          patterns: [DATABASE_TOOLING],
        },
      ],
    },
  },

  /**
   * Navigation goes through the wrappers that add the public prefix.
   *
   * There is no `basePath` in `next.config.ts` (`lib/basePath.ts` says why), so
   * Next's own link, router, pathname and page redirect would lead out of the
   * application in the organization -- and work perfectly on a developer's
   * machine, where there is no prefix. The rule above refuses them everywhere;
   * these three files are the wrappers, and may use what they wrap. ESLint
   * replaces a rule's options rather than merging them, so the database
   * restriction is repeated here.
   */
  {
    files: ["components/ui/AppLink.tsx", "lib/navigation.ts", "lib/redirectTo.ts"],
    rules: {
      "no-restricted-imports": ["error", { patterns: [DATABASE_TOOLING] }],
    },
  },

  /** The same mistake in plain HTML: `<a href="/…">`. A link to another site is fine. */
  {
    files: ["app/**/*.tsx", "components/**/*.tsx"],
    rules: {
      "no-restricted-syntax": [
        "error",
        // `\u002F` is `/`, which would end the pattern in a selector.
        ...["Literal[value=/^\\u002F(?!\\u002F)/]", "JSXExpressionContainer > Literal[value=/^\\u002F(?!\\u002F)/]", "JSXExpressionContainer > TemplateLiteral > TemplateElement:first-child[value.raw=/^\\u002F(?!\\u002F)/]"].map(
          (value) => ({
            selector: `JSXOpeningElement[name.name="a"] > JSXAttribute[name.name="href"] > ${value}`,
            message: "This leaves out the public prefix: use AppLink from components/ui.",
          }),
        ),
      ],
    },
  },

  /**
   * Email templates are email HTML, not pages.
   *
   * `no-img-element` steers pages towards `next/image`, which renders lazy,
   * optimised markup served by this application -- none of which survives into
   * a message read in Outlook. An email image is a plain `<img>` whose `src` is
   * a `data:` URI from `emails/images/`, which is the organization's
   * convention. Scoped to `emails/` so the rule still holds for the app.
   */
  {
    files: ["emails/**/*.{ts,tsx}"],
    rules: {
      "@next/next/no-img-element": "off",
    },
  },
]);

export default eslintConfig;
