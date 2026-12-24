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
    // WebView2 knows "modulepreload" itself, so Vite need not add its replacement for it.
    modulePreload: { polyfill: false },
    // One page per kind of window: the library, the capture overlay, the editor, the
    // scrolling capture control, the capture options panel, the delayed-capture countdown, the
    // message about a failure, the viewer for recordings, and the bar and outline shown while recording.
    rollupOptions: {
      input: {
        main: 'index.html',
        overlay: 'overlay.html',
        editor: 'editor.html',
        scrollControl: 'scroll-control.html',
        captureOptions: 'capture-options.html',
        captureCountdown: 'capture-countdown.html',
        notice: 'notice.html',
        viewer: 'viewer.html',
        recordControl: 'record-control.html',
        recordOutline: 'record-outline.html',
      },
    },
  },
});
