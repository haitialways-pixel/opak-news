interface KV {
  put(key: string, value: ArrayBuffer, options: {
    expiration: number;
    metadata: { expiresAt: number };
  }): Promise<void>;
  getWithMetadata(key: string, type: "arrayBuffer"): Promise<{
    value: ArrayBuffer | null;
    metadata: { expiresAt?: number } | null;
  }>;
}

interface Env {
  ASSETS: { fetch(request: Request): Promise<Response> };
  TIKTOK_SLIDES?: KV;
  OPAK_SLIDES_UPLOAD_SECRET?: string;
}

const UPLOAD_PATH = "/api/tiktok-slides/upload";
const TTL_SECONDS = 24 * 60 * 60;
const MAX_IMAGES = 35;
const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
const MAX_BODY_BYTES = 20 * 1024 * 1024;

class UploadError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

function json(data: unknown, status = 200, extra: Record<string, string> = {}): Response {
  return Response.json(data, {
    status,
    headers: {
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
      ...extra,
    },
  });
}

async function authorized(request: Request, secret: string): Promise<boolean> {
  const header = request.headers.get("Authorization") ?? "";
  const match = /^Bearer (.+)$/i.exec(header);
  if (!match) return false;
  const encoder = new TextEncoder();
  const [given, expected] = await Promise.all([
    crypto.subtle.digest("SHA-256", encoder.encode(match[1])),
    crypto.subtle.digest("SHA-256", encoder.encode(secret)),
  ]);
  const a = new Uint8Array(given);
  const b = new Uint8Array(expected);
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i];
  return diff === 0;
}

async function readBody(request: Request): Promise<Uint8Array<ArrayBuffer>> {
  const length = Number(request.headers.get("Content-Length") ?? "0");
  if (length > MAX_BODY_BYTES) throw new UploadError(413, "Upload is too large.");
  if (!request.body) throw new UploadError(400, "Upload body is empty.");
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > MAX_BODY_BYTES) {
      await reader.cancel();
      throw new UploadError(413, "Upload is too large.");
    }
    chunks.push(value);
  }
  const body = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    body.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return body;
}

async function upload(request: Request, env: Env): Promise<Response> {
  if (request.method !== "POST") {
    return json({ error: "Method not allowed." }, 405, { Allow: "POST" });
  }
  const secret = env.OPAK_SLIDES_UPLOAD_SECRET;
  if (!secret || !env.TIKTOK_SLIDES) {
    return json({ error: "Slide uploads are not configured." }, 503);
  }
  if (!(await authorized(request, secret))) {
    return json({ error: "Unauthorized." }, 401, { "WWW-Authenticate": "Bearer" });
  }

  try {
    const contentType = request.headers.get("Content-Type") ?? "";
    const mediaType = contentType.split(";")[0].trim().toLowerCase();
    if (mediaType !== "multipart/form-data" && mediaType !== "image/jpeg") {
      throw new UploadError(415, "Send multipart/form-data with images fields, or a single image/jpeg.");
    }
    const body = await readBody(request);
    let blobs: Blob[];
    if (mediaType === "image/jpeg") {
      blobs = [new Blob([body], { type: "image/jpeg" })];
    } else {
      let form: FormData;
      try {
        form = await new Response(body, { headers: { "Content-Type": contentType } }).formData();
      } catch {
        throw new UploadError(400, "Invalid multipart form.");
      }
      blobs = [];
      for (const [name, value] of form.entries()) {
        if (name !== "images" || typeof value === "string") {
          throw new UploadError(400, "Use only file fields named images.");
        }
        blobs.push(value);
      }
    }
    if (blobs.length < 1 || blobs.length > MAX_IMAGES) {
      throw new UploadError(400, "Upload between 1 and 35 JPEG images.");
    }

    // Validate every image before writing any of them.
    const images: ArrayBuffer[] = [];
    for (const blob of blobs) {
      if (blob.size > MAX_IMAGE_BYTES) throw new UploadError(413, "Each image must be 5 MiB or smaller.");
      const data = await blob.arrayBuffer();
      const bytes = new Uint8Array(data);
      if (
        bytes.length < 4 ||
        bytes[0] !== 0xff || bytes[1] !== 0xd8 || bytes[2] !== 0xff
      ) {
        throw new UploadError(415, "Every image must be a JPEG.");
      }
      images.push(data);
    }

    const random = crypto.getRandomValues(new Uint8Array(32));
    const token = Array.from(random, (b) => b.toString(16).padStart(2, "0")).join("");
    const expiration = Math.floor(Date.now() / 1000) + TTL_SECONDS;
    const kv = env.TIKTOK_SLIDES;
    const keys = images.map((_, i) => `tiktok-slides/${token}/${i + 1}.jpg`);

    try {
      for (let start = 0; start < images.length; start += 6) {
        const results = await Promise.allSettled(
          images.slice(start, start + 6).map((data, j) =>
            kv.put(keys[start + j], data, {
              expiration,
              metadata: { expiresAt: expiration * 1000 },
            }),
          ),
        );
        if (results.some((r) => r.status === "rejected")) throw new Error("KV write failed.");
      }
    } catch {
      // No URLs are returned. Any images already written expire automatically after 24 hours.
      return json({ error: "Could not store the slides. Please try again." }, 502);
    }

    return json({
      token,
      urls: images.map((_, i) => `https://opaknews.com/tiktok-slides/${token}/${i + 1}.jpg`),
      expiresAt: new Date(expiration * 1000).toISOString(),
    }, 201);
  } catch (error) {
    if (error instanceof UploadError) return json({ error: error.message }, error.status);
    return json({ error: "Could not process the upload." }, 500);
  }
}

async function serveSlide(request: Request, env: Env, pathname: string): Promise<Response> {
  const headers = {
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
    "X-Robots-Tag": "noindex, nofollow",
  };
  if (request.method !== "GET" && request.method !== "HEAD") {
    return new Response("Method not allowed.", { status: 405, headers: { ...headers, Allow: "GET, HEAD" } });
  }
  const notFound = () => new Response(request.method === "HEAD" ? null : "Not found.", { status: 404, headers });
  const match = /^\/tiktok-slides\/([a-f0-9]{64})\/([1-9]|[12][0-9]|3[0-5])\.jpg$/.exec(pathname);
  if (!match || !env.TIKTOK_SLIDES) return notFound();

  const { value, metadata } = await env.TIKTOK_SLIDES.getWithMetadata(
    `tiktok-slides/${match[1]}/${match[2]}.jpg`,
    "arrayBuffer",
  );
  if (!value || !metadata?.expiresAt || Date.now() >= metadata.expiresAt) return notFound();

  return new Response(request.method === "HEAD" ? null : value, {
    status: 200,
    headers: {
      ...headers,
      "Content-Type": "image/jpeg",
      "Content-Length": String(value.byteLength),
      "Access-Control-Allow-Origin": "*",
      "Cross-Origin-Resource-Policy": "cross-origin",
    },
  });
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const { pathname } = new URL(request.url);
    if (pathname === UPLOAD_PATH) return upload(request, env);
    if (pathname === "/tiktok-slides" || pathname.startsWith("/tiktok-slides/")) {
      try {
        return await serveSlide(request, env, pathname);
      } catch {
        return new Response(request.method === "HEAD" ? null : "Slide temporarily unavailable.", {
          status: 503,
          headers: { "Cache-Control": "no-store" },
        });
      }
    }
    if (pathname === "/api" || pathname.startsWith("/api/")) {
      return json({ error: "Not found." }, 404);
    }
    return env.ASSETS.fetch(request);
  },
};
