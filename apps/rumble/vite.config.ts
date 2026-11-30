import { defineConfig } from 'vite';

export default defineConfig({
  // MultiGames publishes from a single flat folder: index.html plus root-level assets.
  base: './',
  build: {
    rollupOptions: {
      output: {
        entryFileNames: '[name]-[hash].js',
        chunkFileNames: '[name]-[hash].js',
        assetFileNames: '[name]-[hash][extname]',
      },
    },
  },
});
