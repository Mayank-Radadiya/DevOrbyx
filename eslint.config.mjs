import baseConfig from "./packages/configs/src/eslint/base.mjs";
import nextConfig from "./packages/configs/src/eslint/next.mjs";

export default [
  {
    ignores: [
      "**/dist/**",
      "**/.next/**",
      "**/node_modules/**",
      "**/.turbo/**",
      "**/.venv/**",
      "**/coverage/**",
    ],
  },
  ...baseConfig,
  {
    files: ["apps/web/**/*.{ts,tsx,js,jsx}"],
    ...nextConfig.find((c) => c.plugins && c.plugins["@next/next"]),
  },
];
