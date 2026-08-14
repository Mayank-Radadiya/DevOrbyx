import baseConfig from "./src/eslint/base.mjs";

export default [
  {
    ignores: ["dist/**", "node_modules/**"],
  },
  ...baseConfig,
];
