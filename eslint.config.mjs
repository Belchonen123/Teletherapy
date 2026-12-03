import { dirname } from "path";
import { fileURLToPath } from "url";
import { FlatCompat } from "@eslint/eslintrc";

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

const compat = new FlatCompat({
  baseDirectory: __dirname,
});

const eslintConfig = [
  ...compat.extends("next/core-web-vitals", "next/typescript", "prettier"),
  {
    ignores: [
      "node_modules/**",
      ".next/**",
      "out/**",
      "build/**",
      ".claude/**",
      ".vercel/**",
      "_codex_backups/**",
      "_codex_exports/**",
      "dev-*.log",
      "dev-*.err.log",
      "dev-*.out.log",
      "next-*.log",
      "next-*.err.log",
      "next-*.out.log",
      "CODE_REVIEW*.md",
      "CODE_REVIEW*.diff",
      "EXTERNAL_CODE_REVIEW_SINGLE_FILE.md",
      "PROJECT_CODE.md",
      "convex/_generated/**",
      "next-env.d.ts",
    ],
  },
];

export default eslintConfig;
