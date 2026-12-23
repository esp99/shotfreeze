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
    // One page per kind of window: the library, the capture overlay, the editor, the
    // scrolling capture control, the capture options panel, the delayed-capture countdown, and the
    // viewer for recordings.
    rollupOptions: {
      input: {
        main: 'index.html',
        overlay: 'overlay.html',
        editor: 'editor.html',
        scrollControl: 'scroll-control.html',
        captureOptions: 'capture-options.html',
        captureCountdown: 'capture-countdown.html',
        viewer: 'viewer.html',
      },
    },
  },
});
