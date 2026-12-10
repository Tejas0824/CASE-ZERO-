import type { IncomingMessage, Server as HttpServer } from 'node:http';
import { GoogleGenAI, Modality, type LiveServerMessage } from '@google/genai';
import { WebSocket, WebSocketServer } from 'ws';
import { getAllCases } from '../db/repository.ts';

const ALLOWED_VOICES = new Set(['Zephyr', 'Puck', 'Charon', 'Kore', 'Fenrir']);

// Dedicated module-scope Live API client configured with apiVersion: "v1beta"
// (SDK 3.x defaults to v1, which does not serve BidiGenerateContent).
let cachedLiveAi: GoogleGenAI | null = null;
let cachedKey: string | undefined;

function getLiveAiClient(): GoogleGenAI {
  const apiKey = process.env['GEMINI_API_KEY'];
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    throw new Error(
      'GEMINI_API_KEY is not configured on the server. Add it in Settings > Secrets to activate ORION Live Voice.',
    );
  }
  if (!cachedLiveAi || cachedKey !== apiKey) {
    cachedKey = apiKey;
    cachedLiveAi = new GoogleGenAI({
      apiKey,
      apiVersion: 'v1beta',
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });
  }
  return cachedLiveAi;
}

async function buildLiveCaseBriefing(): Promise<string> {
  try {
    const cases = await getAllCases(null);
    const compact = cases.slice(0, 18).map((c) => ({
      code: c.caseCode,
      type: c.reportType,
      item: c.itemName,
      category: c.category,
      color: c.color,
      location: c.generalLocation,
      status: c.status,
    }));
    return JSON.stringify(compact);
  } catch {
    return '[]';
  }
}

function sendJson(ws: WebSocket, payload: Record<string, unknown>) {
  if (ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(payload));
  }
}

export function attachOrionLiveWebSocket(server: HttpServer) {
  const wss = new WebSocketServer({ noServer: true });

  server.on('upgrade', (request: IncomingMessage, socket, head) => {
    const rawUrl = request.url || '/';
    let pathname = '/';
    try {
      pathname = new URL(rawUrl, 'http://localhost').pathname;
    } catch {
      pathname = rawUrl.split('?')[0] || '/';
    }

    if (pathname !== '/api/orion/live') {
      return;
    }

    wss.handleUpgrade(request, socket, head, (ws) => {
      wss.emit('connection', ws, request);
    });
  });

  wss.on('connection', async (clientWs: WebSocket, request: IncomingMessage) => {
    let voiceName = 'Zephyr';
    try {
      const parsedUrl = new URL(request.url || '/api/orion/live', 'http://localhost');
      const requested = parsedUrl.searchParams.get('voice') || 'Zephyr';
      if (ALLOWED_VOICES.has(requested)) {
        voiceName = requested;
      }
    } catch {
      voiceName = 'Zephyr';
    }

    let closed = false;
    let session: Awaited<ReturnType<GoogleGenAI['live']['connect']>> | null = null;

    const cleanup = () => {
      if (closed) return;
      closed = true;
      if (session) {
        try {
          session.close();
        } catch {
          // ignore close errors during teardown
        }
        session = null;
      }
    };

    clientWs.on('close', cleanup);
    clientWs.on('error', cleanup);

    try {
      const liveAi = getLiveAiClient();
      const caseCatalog = await buildLiveCaseBriefing();

      const systemInstruction = `You are ORION, the calm, razor-sharp AI Investigation Partner of CASE ZERO: The Lost World.
You are speaking in a real-time voice conversation with an investigator. Keep spoken replies natural, concise (2-4 sentences unless asked for detail), warm, and genuinely helpful.
Never invent fake case codes or reveal private verification secrets. Reference only real cases from the live public catalog below:
${caseCatalog}
Guide the investigator on matching lost and found items, next verification steps, or campus search locations.`;

      session = await liveAi.live.connect({
        model: 'gemini-4-live',
        config: {
          responseModalities: [Modality.AUDIO],
          inputAudioTranscription: {},
          outputAudioTranscription: {},
          speechConfig: {
            voiceConfig: {
              prebuiltVoiceConfig: {
                voiceName,
              },
            },
          },
          systemInstruction,
        },
        callbacks: {
          onopen: () => {
            sendJson(clientWs, { type: 'ready', voiceName });
          },
          onmessage: (message: LiveServerMessage) => {
            if (closed) return;
            const content = message.serverContent;

            if (content?.inputTranscription?.text) {
              sendJson(clientWs, {
                type: 'inputTranscript',
                text: content.inputTranscription.text,
              });
            }

            if (content?.outputTranscription?.text) {
              sendJson(clientWs, {
                type: 'outputTranscript',
                text: content.outputTranscription.text,
              });
            }

            for (const part of content?.modelTurn?.parts ?? []) {
              if (part.inlineData?.data) {
                sendJson(clientWs, {
                  type: 'audio',
                  audio: part.inlineData.data,
                });
              }
            }

            if (content?.interrupted) {
              sendJson(clientWs, { type: 'interrupted', interrupted: true });
            }

            if (content?.turnComplete) {
              sendJson(clientWs, { type: 'turnComplete' });
            }
          },
          onerror: (err: unknown) => {
            const msg =
              err instanceof Error
                ? err.message
                : typeof err === 'object' && err !== null && 'message' in err
                  ? String((err as { message: unknown }).message)
                  : 'ORION Live voice session encountered an upstream error.';
            sendJson(clientWs, { type: 'error', message: msg });
          },
          onclose: () => {
            if (!closed) {
              sendJson(clientWs, { type: 'closed' });
              try {
                clientWs.close();
              } catch {
                // ignore
              }
            }
          },
        },
      });

      if (closed && session) {
        session.close();
        session = null;
        return;
      }

      sendJson(clientWs, { type: 'ready', voiceName });

      clientWs.on('message', (raw) => {
        if (closed || !session) return;
        try {
          const parsed = JSON.parse(raw.toString()) as { audio?: string; text?: string };
          if (typeof parsed.audio === 'string' && parsed.audio.length > 0) {
            session.sendRealtimeInput({
              audio: {
                data: parsed.audio,
                mimeType: 'audio/pcm;rate=16000',
              },
            });
          } else if (typeof parsed.text === 'string' && parsed.text.trim().length > 0) {
            session.sendRealtimeInput({
              text: parsed.text.trim().slice(0, 600),
            });
          }
        } catch {
          // Ignore malformed frames
        }
      });
    } catch (error) {
      const message =
        error instanceof Error
          ? error.message
          : 'Unable to establish ORION Live voice session.';
      sendJson(clientWs, { type: 'error', message });
      try {
        clientWs.close();
      } catch {
        // ignore
      }
      cleanup();
    }
  });
}
