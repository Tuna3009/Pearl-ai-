import dotenv from 'dotenv';
import express from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import {
  analyzeFp8HardforkWithGemini,
  chatWithPearlAgent,
  generateMinerBriefing,
  getGeminiPublicConfig,
  hasServerGeminiKey,
  streamChatWithPearlAgent,
  testGeminiApiKey,
} from './server/gemini.ts';

// Load .env.local first (local developer overrides, matching README.md), then .env
dotenv.config({ path: '.env.local' });
dotenv.config();
import { fetchGithubFeed, fetchPearlResearchLabsDeepDigest } from './server/githubService.ts';
import {
  fetchGateLiveTick,
  fetchLivePearlPrice,
  fetchMacroBtcXauTicker,
} from './server/marketService.ts';
import { fetchLivePearlXNews } from './server/newsService.ts';
import { fetchPerynMinerStats } from './server/perynService.ts';
import { fetchGpuRentalMarket } from './server/rentalService.ts';
import type {
  Fp8ForkForecast,
  GithubFeedResponse,
  PearlPriceSnapshot,
  PerynMinerSnapshot,
  XNewsFeedResponse,
} from './src/types/pearl.ts';
import { DEFAULT_PERYN_ADDRESS, formatApiErrorVi } from './src/utils/pearlLogic.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const distIndexPath = path.resolve(__dirname, 'dist', 'index.html');
const isProduction =
  process.env.NODE_ENV === 'production' ||
  (process.env.npm_lifecycle_event === 'start' && fs.existsSync(distIndexPath));

// Guard against transient upstream socket drops or unhandled rejections crashing the Express process
process.on('unhandledRejection', (reason) => {
  console.error('[PearlPulse] Unhandled promise rejection (kept alive):', reason);
});
process.on('uncaughtException', (err) => {
  console.error('[PearlPulse] Uncaught exception (kept alive):', err);
});

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '512kb' }));
  app.use('/api', (_req, res, next) => {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    next();
  });

  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      hasGeminiKey: hasServerGeminiKey(),
      timestamp: new Date().toISOString(),
    });
  });

  app.get('/api/agent/config', (_req, res) => {
    res.json(getGeminiPublicConfig());
  });

  app.post('/api/agent/test-key', async (req, res) => {
    try {
      const customApiKey = req.header('x-gemini-api-key') || undefined;
      const result = await testGeminiApiKey(customApiKey);
      res.json(result);
    } catch (err) {
      res.status(400).json({
        ok: false,
        error: formatApiErrorVi(err, 'Không thể kết nối tới Google Gemini API bằng khóa này.'),
      });
    }
  });

  // Fast single-round-trip bootstrap for primary above-the-fold dashboard feeds
  app.get('/api/bootstrap', async (req, res) => {
    const addressParam =
      typeof req.query.address === 'string' && req.query.address.trim()
        ? req.query.address.trim()
        : DEFAULT_PERYN_ADDRESS;
    const reposParam = typeof req.query.repos === 'string' ? req.query.repos : '';
    const slugs = reposParam
      ? reposParam
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean)
      : [];

    const [perynRes, priceRes, githubRes, rentalRes, macroRes] = await Promise.allSettled([
      fetchPerynMinerStats(addressParam, false),
      fetchLivePearlPrice(false),
      fetchGithubFeed(slugs, false),
      fetchGpuRentalMarket(4, false),
      fetchMacroBtcXauTicker(false),
    ]);

    res.json({
      peryn: perynRes.status === 'fulfilled' ? perynRes.value : null,
      perynError:
        perynRes.status === 'rejected'
          ? formatApiErrorVi(perynRes.reason, 'Pool Peryn đang tạm bận, hệ thống sẽ tự thử lại.')
          : null,
      price: priceRes.status === 'fulfilled' ? priceRes.value : null,
      priceError:
        priceRes.status === 'rejected'
          ? formatApiErrorVi(priceRes.reason, 'Không thể tải giá PEARL từ Gate.io.')
          : null,
      github: githubRes.status === 'fulfilled' ? githubRes.value : null,
      githubError:
        githubRes.status === 'rejected'
          ? formatApiErrorVi(githubRes.reason, 'Không thể tải dữ liệu GitHub.')
          : null,
      rental: rentalRes.status === 'fulfilled' ? rentalRes.value : null,
      rentalError:
        rentalRes.status === 'rejected'
          ? formatApiErrorVi(rentalRes.reason, 'Không thể tải giá thuê GPU.')
          : null,
      macro: macroRes.status === 'fulfilled' ? macroRes.value : null,
      macroError:
        macroRes.status === 'rejected'
          ? formatApiErrorVi(macroRes.reason, 'Không thể tải giá BTC và XAU/USD.')
          : null,
    });
  });

  // Unified lightweight live tick endpoint (PRL + BTC + XAU in 1 single round-trip)
  app.get('/api/live-ticks', async (_req, res) => {
    const [priceRes, macroRes] = await Promise.allSettled([
      fetchGateLiveTick(),
      fetchMacroBtcXauTicker(false),
    ]);
    res.json({
      price: priceRes.status === 'fulfilled' ? priceRes.value : null,
      macro: macroRes.status === 'fulfilled' ? macroRes.value : null,
    });
  });

  // Live BTC/USD and Spot Gold XAU/USD ticker for the sticky top bar
  app.get('/api/macro-ticker', async (req, res) => {
    try {
      const force = req.query.force === '1';
      const data = await fetchMacroBtcXauTicker(force);
      res.json(data);
    } catch (err) {
      res.status(502).json({
        error: formatApiErrorVi(err, 'Không thể cập nhật giá BTC/USD và XAU/USD lúc này.'),
      });
    }
  });

  // Live Peryn mining pool stats for the miner's Pearl address
  app.get('/api/peryn', async (req, res) => {
    try {
      const addressParam =
        typeof req.query.address === 'string' && req.query.address.trim()
          ? req.query.address.trim()
          : DEFAULT_PERYN_ADDRESS;
      const force = req.query.force === '1';
      const data = await fetchPerynMinerStats(addressParam, force);
      res.json(data);
    } catch (err) {
      const msg = formatApiErrorVi(err, 'Không thể tải dữ liệu đào từ Peryn.');
      const statusCode = msg.includes('không hợp lệ') ? 400 : 503;
      res.status(statusCode).json({ error: msg });
    }
  });

  // Deep GitHub pearl-research-labs analysis & FP8 Hardfork timeline forecast
  app.get('/api/fp8-forecast', async (req, res) => {
    try {
      const force = req.query.force === '1';
      const heightParam =
        typeof req.query.mainnetHeight === 'string' ? Number(req.query.mainnetHeight) : null;
      const mainnetHeight =
        heightParam && Number.isFinite(heightParam) && heightParam > 0 ? heightParam : null;
      const customApiKey = req.header('x-gemini-api-key') || undefined;
      const digest = await fetchPearlResearchLabsDeepDigest();
      const forecast = await analyzeFp8HardforkWithGemini(
        digest,
        mainnetHeight,
        force,
        customApiKey
      );
      res.json(forecast);
    } catch (err) {
      console.error('[fp8-forecast] Failed:', err);
      res.status(502).json({
        error: formatApiErrorVi(err, 'Không thể phân tích lịch hardfork FP8 lúc này.'),
      });
    }
  });

  // Live GitHub repositories, releases & commits for Pearl ecosystem
  app.get('/api/github', async (req, res) => {
    try {
      const reposParam = typeof req.query.repos === 'string' ? req.query.repos : '';
      const force = req.query.force === '1';
      const slugs = reposParam
        ? reposParam
            .split(',')
            .map((s) => s.trim())
            .filter(Boolean)
        : [];
      const data = await fetchGithubFeed(slugs, force);
      res.json(data);
    } catch (err) {
      res.status(500).json({
        error: formatApiErrorVi(err, 'Không thể tải dữ liệu GitHub lúc này.'),
      });
    }
  });

  // Live Pearl (PRL) market price & 24h chart from Gate.io Spot (PEARL_USDT) + P2P USDT/VND
  app.get('/api/price', async (req, res) => {
    try {
      const force = req.query.force === '1';
      const data = await fetchLivePearlPrice(force);
      res.json(data);
    } catch (err) {
      res.status(502).json({
        error: formatApiErrorVi(err, 'Không thể lấy giá Pearl (PEARL_USDT) từ sàn Gate.io.'),
      });
    }
  });

  // Ultra-fast live tick from Gate.io Spot (PEARL_USDT) + live P2P USDT/VND (polled every 5s)
  app.get('/api/price/tick', async (_req, res) => {
    try {
      const data = await fetchGateLiveTick();
      res.json(data);
    } catch (err) {
      res.status(502).json({
        error: formatApiErrorVi(err, 'Không thể cập nhật nhịp giá trực tiếp từ sàn Gate.io.'),
      });
    }
  });

  // Live GPU AI rental market rates for 4x RTX 5070 Ti from Clore.ai & Vast.ai
  app.get('/api/gpu-rental', async (req, res) => {
    try {
      const countParam =
        typeof req.query.gpuCount === 'string' ? Number(req.query.gpuCount) : 4;
      const force = req.query.force === '1';
      const data = await fetchGpuRentalMarket(countParam, force);
      res.json(data);
    } catch (err) {
      res.status(502).json({
        error: formatApiErrorVi(err, 'Không thể tải giá cho thuê GPU từ Clore.ai và Vast.ai.'),
      });
    }
  });

  // Live X (@prlnet) & Pearl community news via RSS + Gemini Vietnamese intelligence
  app.get('/api/x-news', async (req, res) => {
    try {
      const force = req.query.force === '1';
      const data = await fetchLivePearlXNews(force);
      res.json(data);
    } catch (err) {
      res.status(502).json({
        error: formatApiErrorVi(err, 'Không thể quét tin tức X về Pearl lúc này.'),
      });
    }
  });

  // Automated AI Agent Miner Briefing synthesizing GitHub + Price + X News + Peryn + FP8
  app.post('/api/agent/brief', async (req, res) => {
    try {
      const body = (req.body || {}) as {
        github?: GithubFeedResponse | null;
        price?: PearlPriceSnapshot | null;
        news?: XNewsFeedResponse | null;
        peryn?: PerynMinerSnapshot | null;
        fp8?: Fp8ForkForecast | null;
        force?: boolean;
      };
      const customApiKey = req.header('x-gemini-api-key') || undefined;
      const briefing = await generateMinerBriefing(
        body.github ?? null,
        body.price ?? null,
        body.news ?? null,
        Boolean(body.force),
        body.peryn ?? null,
        body.fp8 ?? null,
        customApiKey
      );
      res.json(briefing);
    } catch (err) {
      res.status(502).json({
        error: formatApiErrorVi(err, 'Không thể tạo bản tóm tắt từ AI Agent lúc này.'),
      });
    }
  });

  // Streaming AI Agent Chat (SSE) grounded on live Peryn + Gate.io + GitHub + Rental + X data
  app.post('/api/agent/chat/stream', async (req, res) => {
    const body = (req.body || {}) as {
      message?: unknown;
      history?: Array<{ role: 'user' | 'assistant'; content: string }>;
      contextSummary?: unknown;
      model?: unknown;
    };

    if (typeof body.message !== 'string' || !body.message.trim()) {
      res.status(400).json({ error: 'Vui lòng nhập câu hỏi cho AI Agent.' });
      return;
    }

    const history = Array.isArray(body.history) ? body.history : [];
    const contextSummary =
      typeof body.contextSummary === 'string' ? body.contextSummary : '';
    const model = typeof body.model === 'string' ? body.model : undefined;
    const customApiKey = req.header('x-gemini-api-key') || undefined;

    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders?.();

    const abortController = new AbortController();
    res.on('close', () => {
      if (!res.writableEnded) {
        abortController.abort();
      }
    });

    const writeEvent = (event: string, payload: unknown) => {
      if (res.writableEnded || abortController.signal.aborted) return;
      res.write(`event: ${event}\ndata: ${JSON.stringify(payload)}\n\n`);
    };

    try {
      const result = await streamChatWithPearlAgent(
        body.message.trim(),
        history,
        contextSummary,
        {
          apiKey: customApiKey,
          model,
          signal: abortController.signal,
          onChunk: (delta) => writeEvent('chunk', { text: delta }),
        }
      );

      if (!abortController.signal.aborted && !res.writableEnded) {
        writeEvent('done', {
          modelUsed: result.modelUsed,
          sources: result.sources,
          aborted: result.aborted,
        });
      }
    } catch (err) {
      console.error('[agent-chat-stream] Failed:', err);
      writeEvent('error', {
        error: formatApiErrorVi(err, 'AI Agent gặp sự cố khi xử lý câu hỏi.'),
      });
    } finally {
      if (!res.writableEnded) {
        res.end();
      }
    }
  });

  // Non-streaming AI Agent Chat endpoint (compatibility fallback)
  app.post('/api/agent/chat', async (req, res) => {
    try {
      const body = (req.body || {}) as {
        message?: unknown;
        history?: Array<{ role: 'user' | 'assistant'; content: string }>;
        contextSummary?: unknown;
        model?: unknown;
      };

      if (typeof body.message !== 'string' || !body.message.trim()) {
        res.status(400).json({ error: 'Vui lòng nhập câu hỏi cho AI Agent.' });
        return;
      }

      const history = Array.isArray(body.history) ? body.history : [];
      const contextSummary =
        typeof body.contextSummary === 'string' ? body.contextSummary : '';
      const model = typeof body.model === 'string' ? body.model : undefined;
      const customApiKey = req.header('x-gemini-api-key') || undefined;

      const result = await chatWithPearlAgent(body.message.trim(), history, contextSummary, {
        apiKey: customApiKey,
        model,
      });
      res.json(result);
    } catch (err) {
      console.error('[agent-chat] Failed:', err);
      res.status(502).json({
        error: formatApiErrorVi(err, 'AI Agent gặp sự cố khi xử lý câu hỏi.'),
      });
    }
  });

  // Never fall through unknown /api/* requests to HTML SPA fallback
  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'Không tìm thấy API yêu cầu.' });
  });

  let closeViteServer: (() => Promise<void>) | null = null;
  let warmViteInBackground: (() => void) | null = null;

  if (!isProduction) {
    // Initialize Vite asynchronously AFTER port 3000 is already listening so Cloud Run / Nginx
    // readiness checks pass in milliseconds and never stick on "Please wait while your application starts..."
    let viteMiddleware: express.RequestHandler | null = null;
    let viteInitPromise: Promise<express.RequestHandler> | null = null;

    const getViteMiddleware = (): Promise<express.RequestHandler> => {
      if (viteMiddleware) return Promise.resolve(viteMiddleware);
      if (!viteInitPromise) {
        viteInitPromise = import('vite')
          .then(({ createServer: createViteServer }) =>
            createViteServer({
              server: {
                middlewareMode: true,
                // Disable Vite's standalone HMR/WebSocket server (port 24678) so restarts never collide
                hmr: false,
                ws: false,
                watch: process.env.DISABLE_HMR === 'true' ? null : {},
              },
              appType: 'spa',
            })
          )
          .then((vite) => {
            viteMiddleware = vite.middlewares as unknown as express.RequestHandler;
            closeViteServer = () => vite.close();
            return viteMiddleware;
          })
          .catch((err) => {
            viteInitPromise = null;
            throw err;
          });
      }
      return viteInitPromise;
    };

    warmViteInBackground = () => {
      void getViteMiddleware().catch((err) => {
        console.error('[PearlPulse] Vite background init error (will retry on request):', err);
      });
    };

    app.use((req, res, next) => {
      if (viteMiddleware) {
        viteMiddleware(req, res, next);
        return;
      }
      getViteMiddleware()
        .then((mw) => mw(req, res, next))
        .catch(next);
    });
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(
      express.static(distDir, {
        setHeaders: (res, filePath) => {
          if (filePath.endsWith('.html') || filePath.endsWith('sw.js')) {
            res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
          }
        },
      })
    );
    app.get('*', (req, res) => {
      // Missing hashed JS/CSS/image assets must return 404, NEVER index.html (prevents MIME-type module crashes)
      if (
        req.path.startsWith('/assets/') ||
        /\.(?:js|mjs|css|map|png|jpg|jpeg|svg|ico|webp|woff|woff2|json|txt)$/i.test(req.path)
      ) {
        res.status(404).end();
        return;
      }
      const indexFile = path.join(distDir, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
        res.sendFile(indexFile);
      } else {
        res.status(404).send('Build output not found.');
      }
    });
  }

  // Global Express error middleware so unexpected route exceptions never drop connections
  app.use(
    (
      err: unknown,
      _req: express.Request,
      res: express.Response,
      _next: express.NextFunction
    ) => {
      console.error('[PearlPulse] Express route error:', err);
      if (!res.headersSent) {
        res.status(500).json({
          error: 'Máy chủ tạm thời gặp sự cố. Vui lòng thử lại sau ít giây.',
        });
      }
    }
  );

  const server = app.listen(PORT, '0.0.0.0', () => {
    console.log(`Pearl Pulse server listening on http://localhost:${PORT}`);
    // Start warming Vite immediately on the next tick after port 3000 is open
    if (warmViteInBackground) {
      setImmediate(warmViteInBackground);
    }
    // Defer lightweight telemetry warm-up slightly so initial HTTP/Vite startup gets 100% CPU priority
    setTimeout(() => {
      void Promise.allSettled([
        fetchLivePearlPrice(false),
        fetchMacroBtcXauTicker(false),
        fetchPerynMinerStats(DEFAULT_PERYN_ADDRESS, false),
      ]);
    }, 1500).unref();
  });

  // Match Cloud Run / Render / Nginx keep-alive window & allow long SSE AI chat streams
  server.keepAliveTimeout = 65_000;
  server.headersTimeout = 66_000;
  server.requestTimeout = 120_000;

  const gracefulShutdown = (signal: string) => {
    console.log(`[PearlPulse] Received ${signal}, draining active connections...`);
    const finish = () => {
      if (closeViteServer) {
        void closeViteServer().finally(() => process.exit(0));
      } else {
        process.exit(0);
      }
    };
    server.close(finish);
    setTimeout(() => process.exit(0), 5000).unref();
  };
  process.once('SIGTERM', () => gracefulShutdown('SIGTERM'));
  process.once('SIGINT', () => gracefulShutdown('SIGINT'));
}

startServer().catch((err) => {
  console.error('Failed to start Pearl Pulse server:', err);
  process.exit(1);
});
