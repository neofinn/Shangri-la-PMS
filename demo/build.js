// Builds the online demo: one self-contained HTML page with the real web app
// (public/app.js + public/styles.css) running on the in-browser backend
// (demo/demo-api.js). No server needed.  Usage: npm run build:demo
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');
// Keep a literal "</script>" or "</style>" inside the sources from ending the inline block.
const safeScript = (s) => s.replace(/<\/script/gi, '<\\/script');
const safeStyle = (s) => s.replace(/<\/style/gi, '<\\/style');

const demoCss = `
.demo-bar { position: fixed; left: 12px; bottom: 12px; z-index: 70; display: flex; flex-wrap: wrap; align-items: center; gap: 6px;
  max-width: calc(100vw - 24px); background: #111827; color: #e5e7eb; padding: 8px 10px; border-radius: 10px;
  box-shadow: 0 10px 30px rgba(0,0,0,.25); font-size: 13px; }
.demo-bar b { color: #fbbf24; letter-spacing: .02em; }
.demo-bar button { font: inherit; font-size: 13px; color: #fff; background: #1f2937; border: 1px solid #374151; border-radius: 6px; padding: 5px 9px; cursor: pointer; min-height: 32px; }
.demo-bar button:hover { background: #374151; }
.demo-bar button small { color: #9ca3af; }
.demo-bar .demo-reset { color: #fca5a5; }
.demo-bar.min > :not(b):not(.demo-min) { display: none; }
.demo-hint { margin-top: 18px; padding-top: 14px; border-top: 1px solid var(--line); display: grid; gap: 8px; }
.demo-hint p { margin: 0; }
.demo-hint .btn { justify-content: center; }
@media (max-width: 600px) { .demo-bar .demo-note { display: none; } }
`;

const html = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Shangri-la PMS Demo</title>
<meta name="claude:search" content="A working demo of a project management system for a structural detailing and drafting office. Sign in as a manager or engineer to assign projects and tickets, move cards on a kanban board, write day-end notes and see the manager dashboard and daily reports. Works like a Jira-style ticket tracker with sample data kept in the browser.">
<style>
${safeStyle(read('public/styles.css'))}
${demoCss}
</style>
</head>
<body>
<div id="app"></div>
<div id="modal-root"></div>
<div id="toast"></div>
<script>
${safeScript(read('demo/demo-api.js'))}
</script>
<script>
${safeScript(read('public/app.js'))}
</script>
</body>
</html>
`;

const outDir = path.join(__dirname, 'dist');
fs.mkdirSync(outDir, { recursive: true });
fs.writeFileSync(path.join(outDir, 'index.html'), html);
console.log(`Demo written to demo/dist/index.html (${Math.round(html.length / 1024)} KB)`);
