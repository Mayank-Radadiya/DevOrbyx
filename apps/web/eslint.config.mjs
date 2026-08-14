import nextConfig from "@devorbyx/configs/eslint/next";

export default [
  {
    ignores: [".next/**", "dist/**", "node_modules/**"],
  },
  ...nextConfig,
];
