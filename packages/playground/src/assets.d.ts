// Files imported for their URL, which the bundler copies beside the page.
declare module "*.bin" {
  const url: string;
  export default url;
}

declare module "*.txt" {
  const url: string;
  export default url;
}

declare module "*.wasm" {
  const url: string;
  export default url;
}

declare module "*.glb" {
  const url: string;
  export default url;
}

declare module "*.world" {
  const source: string;
  export default source;
}

declare module "*.sequence" {
  const source: string;
  export default source;
}
