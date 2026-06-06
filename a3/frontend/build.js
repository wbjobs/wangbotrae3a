const esbuild = require('esbuild');
const path = require('path');
const fs = require('fs');

const outDir = path.join(__dirname, 'dist');
if (!fs.existsSync(outDir)) fs.mkdirSync(outDir, { recursive: true });

esbuild.build({
  entryPoints: [path.join(__dirname, 'src', 'app.js')],
  bundle: true,
  outfile: path.join(outDir, 'bundle.js'),
  format: 'iife',
  target: ['es2020'],
  platform: 'browser',
  define: {
    'process.env.NODE_ENV': '"production"'
  }
}).then(() => {
  fs.copyFileSync(
    path.join(__dirname, 'src', 'index.html'),
    path.join(outDir, 'index.html')
  );
  fs.copyFileSync(
    path.join(__dirname, 'src', 'style.css'),
    path.join(outDir, 'style.css')
  );
  console.log('Build complete!');
}).catch((err) => {
  console.error('Build failed:', err);
  process.exit(1);
});
