// eslint-plugin-jsx-a11y ships no types; this is the part of it the lint config uses.
declare module "eslint-plugin-jsx-a11y" {
  import type { Linter } from "eslint";

  const plugin: { readonly flatConfigs: { readonly strict: Linter.Config } };
  export default plugin;
}
