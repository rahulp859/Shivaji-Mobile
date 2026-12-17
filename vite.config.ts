import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { transform as lightningTransform } from 'lightningcss';
import type { IncomingMessage, ServerResponse } from 'node:http';
import path from 'path';
import { defineConfig, loadEnv, type Plugin } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';
import { extractModelsWithGeminiVision } from './server/geminiBoxOcr';
import { generateMarketingOfferWithGemini } from './server/geminiMarketing';

/**
 * Legacy Android / Vivo / Oppo / MIUI WebView CSS Compatibility Plugin
 * --------------------------------------------------------------------
 * Tailwind CSS v4 emits modern CSS features (`oklch()`, `color-mix()`,
 * `@layer`, `@supports (color: color-mix(...))`, and `@property` fallbacks)
 * that older Android WebViews (Chrome 80–110, MIUI/Vivo/Oppo browsers) and
 * Safari 13 drop or misrender. This post-processor compiles the final CSS
 * bundle down to 100% standard hex/rgb/rgba colors and unlayered cascade rules.
 */
function parseCssColorToRgb(raw: string): [number, number, number] | null {
  const val = raw.trim().toLowerCase();
  if (val === 'white' || val === '#fff' || val === '#ffffff') return [255, 255, 255];
  if (val === 'black' || val === '#000' || val === '#000000') return [0, 0, 0];

  const hex3 = /^#([0-9a-f]{3})$/i.exec(val);
  if (hex3) {
    const h = hex3[1];
    return [parseInt(h[0] + h[0], 16), parseInt(h[1] + h[1], 16), parseInt(h[2] + h[2], 16)];
  }
  const hex6 = /^#([0-9a-f]{6})$/i.exec(val);
  if (hex6) {
    const h = hex6[1];
    return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
  }
  const rgb = /^rgba?\(\s*([\d.]+)\s*[,\s]\s*([\d.]+)\s*[,\s]\s*([\d.]+)/i.exec(val);
  if (rgb) {
    return [Math.round(Number(rgb[1])), Math.round(Number(rgb[2])), Math.round(Number(rgb[3]))];
  }
  return null;
}

function unwrapAtRuleBlocks(css: string, headerRegex: RegExp): string {
  let result = css;
  let safety = 0;
  while (safety < 2000) {
    safety++;
    headerRegex.lastIndex = 0;
    const match = headerRegex.exec(result);
    if (!match) break;

    const startIdx = match.index;
    const openBraceIdx = result.indexOf('{', startIdx);
    if (openBraceIdx === -1) break;

    let depth = 0;
    let closeBraceIdx = -1;
    for (let i = openBraceIdx; i < result.length; i++) {
      const ch = result[i];
      if (ch === '{') depth++;
      else if (ch === '}') {
        depth--;
        if (depth === 0) {
          closeBraceIdx = i;
          break;
        }
      }
    }
    if (closeBraceIdx === -1) break;

    const inner = result.slice(openBraceIdx + 1, closeBraceIdx);
    result = result.slice(0, startIdx) + inner + result.slice(closeBraceIdx + 1);
  }
  return result;
}

function removeAtRuleBlocks(css: string, headerRegex: RegExp): string {
  let result = css;
  let safety = 0;
  while (safety < 500) {
    safety++;
    headerRegex.lastIndex = 0;
    const match = headerRegex.exec(result);
    if (!match) break;

    const startIdx = match.index;
    const openBraceIdx = result.indexOf('{', startIdx);
    if (openBraceIdx === -1) break;

    let depth = 0;
    let closeBraceIdx = -1;
    for (let i = openBraceIdx; i < result.length; i++) {
      const ch = result[i];
      if (ch === '{') depth++;
      else if (ch === '}') {
        depth--;
        if (depth === 0) {
          closeBraceIdx = i;
          break;
        }
      }
    }
    if (closeBraceIdx === -1) break;

    result = result.slice(0, startIdx) + result.slice(closeBraceIdx + 1);
  }
  return result;
}

function compileLegacySafeCss(cssCode: string, filename: string): string {
  const targets = {
    chrome: 80 << 16,
    safari: 13 << 16,
    android: 80 << 16
  };

  // Pass 1: Downlevel oklch(), modern media query ranges, nesting, logical properties
  const pass1 = lightningTransform({
    filename,
    code: Buffer.from(cssCode),
    minify: false,
    targets,
    errorRecovery: true
  });
  let css = pass1.code.toString();

  // Collect resolved CSS custom color variables (--color-*, --theme-*) into RGB map
  const colorVars = new Map<string, [number, number, number]>();
  const varRegex = /(--(?:color|theme)-[a-z0-9-]+)\s*:\s*([^;}\n]+)[;}]/gi;
  let varMatch: RegExpExecArray | null;
  while ((varMatch = varRegex.exec(css)) !== null) {
    const parsed = parseCssColorToRgb(varMatch[2]);
    if (parsed) {
      colorVars.set(varMatch[1], parsed);
    }
  }

  // Remove wide-gamut display-p3 / lab() override blocks so sRGB hex/rgb always applies
  css = removeAtRuleBlocks(
    css,
    /@supports\s*\(\s*color\s*:\s*(?:color\(display-p3[^)]*\)|lab\([^)]*\))\s*\)\s*\{/gi
  );

  // Convert color-mix(in oklab|srgb, <color|var> <pct>%, transparent) -> rgba(r, g, b, alpha)
  css = css.replace(
    /color-mix\(\s*in\s+(?:oklab|srgb|lab|hsl)\s*,\s*(var\((--[a-z0-9-]+)\)|#[0-9a-f]{3,6}|rgba?\([^)]+\)|white|black)\s+([\d.]+)%\s*,\s*transparent\s*\)/gi,
    (fullMatch, colorToken: string, varName: string | undefined, pctStr: string) => {
      const rgb = varName ? colorVars.get(varName) : parseCssColorToRgb(colorToken);
      if (!rgb) return fullMatch;
      const alpha = Math.max(0, Math.min(1, Number(pctStr) / 100));
      const cleanAlpha = Number(alpha.toFixed(4));
      return `rgba(${rgb[0]}, ${rgb[1]}, ${rgb[2]}, ${cleanAlpha})`;
    }
  );

  // Also handle reversed argument order: color-mix(in ..., transparent, <color> <pct>%)
  css = css.replace(
    /color-mix\(\s*in\s+(?:oklab|srgb|lab|hsl)\s*,\s*transparent\s*,\s*(var\((--[a-z0-9-]+)\)|#[0-9a-f]{3,6}|rgba?\([^)]+\)|white|black)\s+([\d.]+)%\s*\)/gi,
    (fullMatch, colorToken: string, varName: string | undefined, pctStr: string) => {
      const rgb = varName ? colorVars.get(varName) : parseCssColorToRgb(colorToken);
      if (!rgb) return fullMatch;
      const alpha = Math.max(0, Math.min(1, Number(pctStr) / 100));
      const cleanAlpha = Number(alpha.toFixed(4));
      return `rgba(${rgb[0]}, ${rgb[1]}, ${rgb[2]}, ${cleanAlpha})`;
    }
  );

  // Simplify Tailwind v4 --tw-shadow-color color-mix(..., var(--tw-shadow-alpha), transparent) -> direct color
  css = css.replace(
    /color-mix\(\s*in\s+oklab\s*,\s*(rgba?\([^)]+\)|#[0-9a-f]{3,8}|var\(--[a-z0-9-]+\))\s+var\(--tw-shadow-alpha\)\s*,\s*transparent\s*\)/gi,
    '$1'
  );

  // Drop any remaining display-p3 / lab() declarations inside shadow color-mix
  css = css.replace(
    /--tw-shadow-color\s*:\s*color-mix\(\s*in\s+oklab\s*,\s*(?:color\([^)]+\)|lab\([^)]+\))\s+var\(--tw-shadow-alpha\)\s*,\s*transparent\s*\)\s*;?/gi,
    ''
  );

  // Replace placeholder currentcolor color-mix with widely supported opacity fallback
  css = css.replace(/color\s*:\s*color-mix\(\s*in\s+oklab\s*,\s*currentcolor\s+50%\s*,\s*transparent\s*\)/gi, 'opacity: 0.55');

  // Unwrap @supports (color: color-mix(...)) blocks now that inner colors are standard rgba()
  css = unwrapAtRuleBlocks(css, /@supports\s*\(\s*color\s*:\s*color-mix\([^)]+\)\s*\)\s*\{/gi);

  // Unwrap Tailwind v4's @property fallback @supports guard so Chrome 80-84 & Safari 13 initialize --tw-* defaults
  css = unwrapAtRuleBlocks(css, /@supports\s*\(\(\(-webkit-hyphens:\s*none\)\)[\s\S]*?rgb\(from red r g b\)\)\)\)\s*\{/gi);
  css = css.replace(/\*\s*,\s*:before\s*,\s*:after\s*,\s*::backdrop\s*\{/g, '*, :before, :after {');

  // Remove empty layer order declarations (@layer properties, theme, base, components, utilities;)
  css = css.replace(/@layer\s+[a-z0-9_,\s-]+;/gi, '');

  // Flatten @layer blocks in their existing cascade order (properties -> theme -> base -> components -> utilities)
  css = unwrapAtRuleBlocks(css, /@layer\s+[a-z0-9_-]+\s*\{/gi);

  // Pass 2: Final minify & target downleveling for Chrome 80 / Safari 13 / Android 80
  const pass2 = lightningTransform({
    filename,
    code: Buffer.from(css),
    minify: true,
    targets,
    errorRecovery: true
  });
  return pass2.code.toString();
}

function legacyCssCompatPlugin(): Plugin {
  return {
    name: 'shivaji-legacy-css-compat',
    enforce: 'post',
    generateBundle(_options, bundle) {
      for (const [fileName, asset] of Object.entries(bundle)) {
        if (asset.type === 'asset' && fileName.endsWith('.css')) {
          const raw = typeof asset.source === 'string' ? asset.source : Buffer.from(asset.source).toString('utf8');
          asset.source = compileLegacySafeCss(raw, fileName);
        }
      }
    }
  };
}

function geminiBoxOcrMiddlewarePlugin(mode: string): Plugin {
  const mountHandler = (
    middlewares: { use: (fn: (req: IncomingMessage, res: ServerResponse, next: () => void) => void) => void }
  ) => {
    middlewares.use(async (req, res, next) => {
      const urlPath = (req.url || '').split('?')[0];
      if (urlPath !== '/api/ocr-box' && urlPath !== '/api/marketing-offer') {
        next();
        return;
      }

      if (req.method === 'OPTIONS') {
        res.statusCode = 204;
        res.end();
        return;
      }

      if (req.method !== 'POST') {
        res.statusCode = 405;
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        res.end(JSON.stringify({ error: 'Method Not Allowed', code: 'METHOD_NOT_ALLOWED' }));
        return;
      }

      try {
        const chunks: Buffer[] = [];
        let total = 0;
        const MAX_BODY_BYTES = 10 * 1024 * 1024;
        await new Promise<void>((resolve, reject) => {
          req.on('data', (chunk: Buffer) => {
            total += chunk.length;
            if (total > MAX_BODY_BYTES) {
              reject(Object.assign(new Error('Payload too large'), { statusCode: 413 }));
              req.destroy();
              return;
            }
            chunks.push(chunk);
          });
          req.on('end', () => resolve());
          req.on('error', reject);
        });

        const rawBody = Buffer.concat(chunks).toString('utf8');
        const body = rawBody ? JSON.parse(rawBody) : {};
        const env = loadEnv(mode, process.cwd(), '');
        const apiKey = process.env.GEMINI_API_KEY || env.GEMINI_API_KEY;

        if (urlPath === '/api/marketing-offer') {
          const result = await generateMarketingOfferWithGemini(
            {
              offerIdea: body?.offerIdea,
              shopName: body?.shopName,
              address: body?.address,
              phone: body?.phone,
              instagramHandle: body?.instagramHandle
            },
            apiKey
          );
          res.statusCode = 200;
          res.setHeader('Content-Type', 'application/json; charset=utf-8');
          res.setHeader('Cache-Control', 'no-store');
          res.end(JSON.stringify(result));
          return;
        }

        const result = await extractModelsWithGeminiVision(
          {
            imageBase64: body?.imageBase64,
            mimeType: body?.mimeType
          },
          apiKey
        );

        res.statusCode = 200;
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        res.setHeader('Cache-Control', 'no-store');
        res.end(JSON.stringify({ text: result.text, model: result.model, source: 'gemini' }));
      } catch (err: any) {
        const status = Number(err?.statusCode || err?.status) || 500;
        res.statusCode = status >= 400 && status < 600 ? status : 500;
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        res.end(
          JSON.stringify({
            error: err?.message || 'Gemini API request failed.',
            code: err?.code || 'GEMINI_API_ERROR'
          })
        );
      }
    });
  };

  return {
    name: 'shivaji-gemini-box-ocr-api',
    configureServer(server) {
      mountHandler(server.middlewares);
    },
    configurePreviewServer(server) {
      mountHandler(server.middlewares);
    }
  };
}

function disableHmrSafeClientPlugin(): Plugin {
  return {
    name: 'shivaji-disable-hmr-safe-client',
    apply: 'serve',
    transform(code, id) {
      if (process.env.DISABLE_HMR !== 'true') return null;
      if (!id.replace(/\\/g, '/').endsWith('/vite/dist/client/client.mjs')) return null;
      if (!code.includes('ws.send(JSON.stringify(data))')) return null;
      return {
        code: code.replace(
          'ws.send(JSON.stringify(data));',
          'if (ws && ws.readyState === 1) ws.send(JSON.stringify(data));'
        ),
        map: null
      };
    }
  };
}

export default defineConfig(({ mode }) => {
  return {
    base: './', // Relative asset path for Electron file://, Capacitor APK, and Vercel builds
    plugins: [
      disableHmrSafeClientPlugin(),
      react(),
      tailwindcss(),
      geminiBoxOcrMiddlewarePlugin(mode),
      legacyCssCompatPlugin(),
      VitePWA({
        registerType: 'autoUpdate',
        includeAssets: ['favicon.png', 'apple-touch-icon.png', 'logo.png'],
        manifest: {
          id: '/',
          name: 'Shivaji Mobile Stock Manager & POS',
          short_name: 'Shivaji POS',
          description:
            'Offline-ready mobile shop POS, inventory, Khata Book, Daily Galla, Repair Job Cards, and FRP register.',
          theme_color: '#18181B',
          background_color: '#18181B',
          display: 'standalone',
          orientation: 'portrait-primary',
          scope: '/',
          start_url: '/',
          categories: ['business', 'finance', 'productivity'],
          icons: [
            {
              src: './pwa-192x192.png',
              sizes: '192x192',
              type: 'image/png',
              purpose: 'any'
            },
            {
              src: './pwa-512x512.png',
              sizes: '512x512',
              type: 'image/png',
              purpose: 'any'
            },
            {
              src: './pwa-maskable-512x512.png',
              sizes: '512x512',
              type: 'image/png',
              purpose: 'maskable'
            }
          ]
        },
        workbox: {
          globPatterns: ['**/*.{js,css,html,ico,png,svg,woff,woff2,wasm,gz}'],
          maximumFileSizeToCacheInBytes: 6 * 1024 * 1024,
          cleanupOutdatedCaches: true,
          skipWaiting: true,
          clientsClaim: true,
          navigateFallback: 'index.html',
          navigateFallbackDenylist: [
            /^\/api\//,
            /^\/assets\//,
            /^\/tesseract\//,
            /^\/manifest\.webmanifest$/,
            /^\/sw\.js$/,
            /^\/workbox-/,
            /\.[^/?]+$/
          ],
          runtimeCaching: [
            {
              urlPattern: /^https:\/\/fonts\.googleapis\.com\/.*/i,
              handler: 'CacheFirst',
              options: {
                cacheName: 'google-fonts-stylesheets',
                expiration: { maxEntries: 10, maxAgeSeconds: 60 * 60 * 24 * 365 },
                cacheableResponse: { statuses: [0, 200] }
              }
            },
            {
              urlPattern: /^https:\/\/fonts\.gstatic\.com\/.*/i,
              handler: 'CacheFirst',
              options: {
                cacheName: 'google-fonts-webfonts',
                expiration: { maxEntries: 20, maxAgeSeconds: 60 * 60 * 24 * 365 },
                cacheableResponse: { statuses: [0, 200] }
              }
            },
            {
              urlPattern: /\.(?:png|jpg|jpeg|svg|webp|ico)$/i,
              handler: 'StaleWhileRevalidate',
              options: {
                cacheName: 'static-images-cache',
                expiration: { maxEntries: 60, maxAgeSeconds: 60 * 60 * 24 * 30 },
                cacheableResponse: { statuses: [0, 200] }
              }
            }
          ]
        },
        devOptions: {
          enabled: false
        }
      })
    ],
    resolve: {
      alias: {
        '@': path.resolve(__dirname, '.'),
      },
    },
    build: {
      outDir: 'dist',
      assetsDir: 'assets',
      sourcemap: false,
      target: ['es2015', 'chrome80', 'safari13'],
      cssTarget: ['chrome80', 'safari13'],
      rollupOptions: {
        output: {
          entryFileNames: 'assets/[name]-[hash].js',
          chunkFileNames: 'assets/[name]-[hash].js',
          assetFileNames: 'assets/[name]-[hash][extname]',
          manualChunks(id) {
            if (!id.includes('node_modules')) return;
            if (id.includes('tesseract.js')) return 'vendor-ocr';
            if (id.includes('firebase')) return 'vendor-firebase';
            if (id.includes('sql.js')) return 'vendor-sqlite';
            if (id.includes('html-to-image')) return 'vendor-html-to-image';
            if (id.includes('html2canvas')) return 'vendor-html2canvas';
            if (id.includes('framer-motion') || id.includes('/motion/')) return 'vendor-motion';
            if (id.includes('qrcode')) return 'vendor-qr';
            if (id.includes('crypto-js')) return 'vendor-crypto';
            if (id.includes('lucide-react')) return 'vendor-icons';
            if (id.includes('react')) return 'vendor-react';
          }
        }
      }
    },
    server: {
      allowedHosts: true as const,
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify—file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
