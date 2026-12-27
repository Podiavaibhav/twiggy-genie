import type { FastifyInstance } from "fastify";
import { transcribeBodySchema } from "@twiggy/contracts";
import { AppError } from "@twiggy/commerce";
import { ok } from "../lib/http";
import { authPreHandler } from "../middleware/auth";
import { getServerEnv } from "../env";

export async function registerVoiceRoutes(app: FastifyInstance): Promise<void> {
  app.get("/api/voice/status", { preHandler: authPreHandler() }, async () => {
    const env = getServerEnv();
    return ok({
      configured: env.deepgramApiKey.length > 0,
      provider: env.deepgramApiKey.length > 0 ? "deepgram" : null,
      model: env.deepgramModel,
    });
  });

  app.post(
    "/api/voice/transcribe",
    {
      preHandler: authPreHandler(),
      bodyLimit: 9 * 1024 * 1024,
      config: { rateLimit: { max: 20, timeWindow: "1 minute" } },
    },
    async (request) => {
      const env = getServerEnv();
      if (!env.deepgramApiKey) {
        throw new AppError(
          "INTERNAL_ERROR",
          "Voice input is not set up yet. Add DEEPGRAM_API_KEY to the API environment and restart the server. You can still type your message.",
          undefined,
          503,
        );
      }

      const input = transcribeBodySchema.parse(request.body);
      const base64 = input.audioBase64.includes(",")
        ? input.audioBase64.slice(input.audioBase64.indexOf(",") + 1)
        : input.audioBase64;
      const audio = Buffer.from(base64, "base64");
      if (audio.length === 0) {
        throw new AppError("INVALID_INPUT", "The voice recording was empty. Please try again.");
      }
      if (audio.length > 7 * 1024 * 1024) {
        throw new AppError("INVALID_INPUT", "That recording is too long. Keep it under 60 seconds.");
      }

      // language=multi transcribes English, Hindi and Hinglish code-switching.
      const url =
        `https://api.deepgram.com/v1/listen?model=${encodeURIComponent(env.deepgramModel)}` +
        "&language=multi&smart_format=true&punctuate=true";
      let upstream: Response;
      try {
        upstream = await fetch(url, {
          method: "POST",
          headers: {
            Authorization: `Token ${env.deepgramApiKey}`,
            "Content-Type": input.mimeType,
          },
          body: new Uint8Array(audio),
          signal: AbortSignal.timeout(25_000),
        });
      } catch (err) {
        request.log.warn({ err: err instanceof Error ? err.message : String(err) }, "deepgram unreachable");
        throw new AppError(
          "INTERNAL_ERROR",
          "Could not reach the voice service. Please try again or type your message.",
          undefined,
          502,
        );
      }

      if (!upstream.ok) {
        request.log.warn({ status: upstream.status }, "deepgram transcription failed");
        throw new AppError(
          "INTERNAL_ERROR",
          "Voice transcription failed. Please try again or type your message.",
          undefined,
          502,
        );
      }

      const payload = (await upstream.json().catch(() => null)) as {
        results?: {
          channels?: Array<{ alternatives?: Array<{ transcript?: string }> }>;
        };
      } | null;
      const transcript = (payload?.results?.channels?.[0]?.alternatives?.[0]?.transcript ?? "").trim();
      return ok({ transcript });
    },
  );
}
