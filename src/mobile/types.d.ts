declare module '*?wrapped' {
  const run: (globals: Record<string, any>) => any;
  export default run;
}
declare module '*.wasm?url' {
  const url: string;
  export default url;
}
declare module 'tesseract.js/dist/tesseract.esm.min.js';
declare module 'libheif-js/libheif-wasm/libheif-bundle.mjs';
