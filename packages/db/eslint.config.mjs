import baseConfig from "../configs/src/eslint/base.mjs";

export default [
  {
    ignores: ["dist/**", "node_modules/**"],
  },
  ...baseConfig,
];
