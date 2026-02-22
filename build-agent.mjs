// build-agent.mjs
// Bundles agent.ts + local src/ modules into a single JS file, then packages it as a Windows .exe
import { build } from 'esbuild';
import { execSync } from 'child_process';
import fs from 'fs';
import path from 'path';

const outDir = './dist';
const bundleFile = `${outDir}/agent.bundle.js`;

console.log('========================================');
console.log('🐉 Ryujin Agent Build System');
console.log('========================================');

// 1. Bundle TypeScript -> Single JS with esbuild
console.log('\n[1/2] 📦 Bundling TypeScript with esbuild...');

if (!fs.existsSync(outDir)) fs.mkdirSync(outDir);

await build({
    entryPoints: ['./agent.ts'],
    bundle: true,
    platform: 'node',
    target: 'node18',
    outfile: bundleFile,
    format: 'cjs',
    external: [
        // Native modules that pkg handles separately
        'better-sqlite3',
        'archiver',
        'pdfkit',
        'node-webcam',
    ],
    define: {
        'process.env.NODE_ENV': '"production"',
    },
    logLevel: 'info',
});

console.log(`\n✅ Bundle created: ${bundleFile}`);

// 2. Package .js -> .exe with pkg
console.log('\n[2/2] 🔨 Compiling to Windows .exe with pkg...');

execSync(
    `npx pkg ${bundleFile} --target node18-win-x64 --output ./dist/RyujinAgent.exe --compress GZip`,
    { stdio: 'inherit' }
);

console.log('\n========================================');
console.log('✅ Build Complete!');
console.log('📁 Output: ./dist/RyujinAgent.exe');
console.log('\nDistribute to users:');
console.log('  1. RyujinAgent.exe');
console.log('  2. .env.local.template (renamed to .env.local)');
console.log('========================================\n');
