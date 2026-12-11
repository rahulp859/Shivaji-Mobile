import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { extractModelsWithGeminiVision } from './server/geminiBoxOcr.ts';
import { generateMarketingOfferWithGemini } from './server/geminiMarketing.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DIST_DIR = path.resolve(__dirname, 'dist');
const PORT = Number(process.env.PORT || 3000);

const MIME_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.wasm': 'application/wasm',
  '.gz': 'application/gzip',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2'
};

function readJsonBody(req: http.IncomingMessage, maxBytes: number): Promise<any> {
  return new Promise((resolve, reject) => {
    let total = 0;
    const chunks: Buffer[] = [];
    req.on('data', (chunk: Buffer) => {
      total += chunk.length;
      if (total > maxBytes) {
        reject(Object.assign(new Error('Payload too large'), { statusCode: 413 }));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      try {
        const raw = Buffer.concat(chunks).toString('utf8');
        resolve(raw ? JSON.parse(raw) : {});
      } catch {
        reject(Object.assign(new Error('Invalid JSON payload'), { statusCode: 400 }));
      }
    });
    req.on('error', reject);
  });
}

function sendJson(res: http.ServerResponse, statusCode: number, data: unknown) {
  const payload = JSON.stringify(data);
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store'
  });
  res.end(payload);
}

const server = http.createServer(async (req, res) => {
  const reqUrl = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
  const pathname = decodeURIComponent(reqUrl.pathname);

  // Server-side Gemini Vision Box OCR API
  if (pathname === '/api/ocr-box') {
    if (req.method === 'OPTIONS') {
      res.writeHead(204);
      res.end();
      return;
    }
    if (req.method !== 'POST') {
      sendJson(res, 405, { error: 'Method Not Allowed', code: 'METHOD_NOT_ALLOWED' });
      return;
    }
    try {
      const body = await readJsonBody(req, 10 * 1024 * 1024);
      const result = await extractModelsWithGeminiVision(
        {
          imageBase64: body?.imageBase64,
          mimeType: body?.mimeType
        },
        process.env.GEMINI_API_KEY
      );
      sendJson(res, 200, {
        text: result.text,
        model: result.model,
        source: 'gemini'
      });
    } catch (err: any) {
      const status = Number(err?.statusCode || err?.status) || 500;
      sendJson(res, status >= 400 && status < 600 ? status : 500, {
        error: err?.message || 'Gemini Vision OCR request failed.',
        code: err?.code || 'GEMINI_OCR_ERROR'
      });
    }
    return;
  }

  if (pathname === '/api/marketing-offer') {
    if (req.method === 'OPTIONS') {
      res.writeHead(204);
      res.end();
      return;
    }
    if (req.method !== 'POST') {
      sendJson(res, 405, { error: 'Method Not Allowed', code: 'METHOD_NOT_ALLOWED' });
      return;
    }
    try {
      const body = await readJsonBody(req, 1 * 1024 * 1024);
      const result = await generateMarketingOfferWithGemini(
        {
          offerIdea: body?.offerIdea,
          shopName: body?.shopName,
          address: body?.address,
          phone: body?.phone,
          instagramHandle: body?.instagramHandle
        },
        process.env.GEMINI_API_KEY
      );
      sendJson(res, 200, result);
    } catch (err: any) {
      const status = Number(err?.statusCode || err?.status) || 500;
      sendJson(res, status >= 400 && status < 600 ? status : 500, {
        error: err?.message || 'AI offer generation failed.',
        code: err?.code || 'GEMINI_MARKETING_ERROR'
      });
    }
    return;
  }

  // Static file serving from dist/ with SPA fallback
  const safePath = path.normalize(pathname).replace(/^(\.\.[/\\])+/, '');
  let filePath = path.join(DIST_DIR, safePath === '/' ? 'index.html' : safePath);

  if (!filePath.startsWith(DIST_DIR)) {
    res.writeHead(403);
    res.end('Forbidden');
    return;
  }

  if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
    // Do not fall back to index.html for missing static assets or API paths
    if (pathname.startsWith('/api/') || pathname.startsWith('/assets/') || pathname.startsWith('/tesseract/')) {
      res.writeHead(404);
      res.end('Not Found');
      return;
    }
    filePath = path.join(DIST_DIR, 'index.html');
  }

  const ext = path.extname(filePath).toLowerCase();
  const contentType = MIME_TYPES[ext] || 'application/octet-stream';
  const isImmutable = pathname.startsWith('/assets/') || pathname.startsWith('/tesseract/');

  res.writeHead(200, {
    'Content-Type': contentType,
    'Cache-Control': isImmutable ? 'public, max-age=31536000, immutable' : 'no-cache, no-store, must-revalidate'
  });
  fs.createReadStream(filePath).pipe(res);
});

server.listen(PORT, '0.0.0.0', () => {
  console.log(`Shivaji Mobile server listening on http://0.0.0.0:${PORT}`);
});
