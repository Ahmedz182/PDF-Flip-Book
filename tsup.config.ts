import { defineConfig } from 'tsup';

export default defineConfig({
  entry: {
    index: 'src/index.ts',
    'web-component': 'src/web-component.ts',
    'adapters/react': 'src/adapters/react.tsx',
    'adapters/vue': 'src/adapters/vue.ts',
  },
  format: ['esm', 'cjs'],
  dts: true,
  sourcemap: true,
  clean: true,
  treeshake: true,
  splitting: true,
  external: ['react', 'react-dom', 'vue', 'pdfjs-dist'],
  target: 'es2022',
});
