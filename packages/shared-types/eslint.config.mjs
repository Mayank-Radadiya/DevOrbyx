import baseConfig from "@devorbyx/configs/eslint/base";

export default [
  {
    ignores: ["dist/**", "node_modules/**"],
  },
  ...baseConfig,
];
