import { defineConfig } from 'vite';

export default defineConfig({
  clearScreen: false,
  server: {
    port: 1420,
    strictPort: true,
    host: 'localhost',
    // Agent worktrees live under .claude/; their builds must not reload the running app.
    watch: { ignored: ['**/.claude/**', '**/.operator/**', '**/src-tauri/**'] },
  },
  build: {
    // One page per kind of window: the library, the capture overlay, the editor, and the
    // scrolling capture control.
    rollupOptions: {
      input: {
        main: 'index.html',
        overlay: 'overlay.html',
        editor: 'editor.html',
        scrollControl: 'scroll-control.html',
      },
    },
  },
});
