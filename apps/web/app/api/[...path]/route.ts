import { NextResponse } from 'next/server';

const primary = process.env.API_ORIGIN || 'http://127.0.0.1:4000';
const candidates = Array.from(
  new Set([primary, 'http://127.0.0.1:4000', 'http://127.0.0.1:4100'])
);

function isRetryableNetworkError(error: unknown) {
  if (!(error instanceof Error)) return false;
  const message = error.message.toLowerCase();
  return (
    message.includes('econnrefused') ||
    message.includes('fetch failed') ||
    message.includes('networkerror') ||
    message.includes('failed to fetch')
  );
}

function forwardHeaders(request: Request) {
  const headers = new Headers(request.headers);
  headers.delete('host');
  headers.delete('content-length');
  headers.delete('connection');
  return headers;
}

async function proxy(request: Request, path: string[]) {
  const query = new URL(request.url).search;
  const targetPath = `/api/${path.join('/')}${query}`;
  const method = request.method.toUpperCase();
  const hasBody = !['GET', 'HEAD'].includes(method);
  const payload = hasBody ? await request.arrayBuffer() : undefined;
  const headers = forwardHeaders(request);
  let lastError: unknown = null;

  for (const origin of candidates) {
    try {
      const upstream = await fetch(`${origin}${targetPath}`, {
        method,
        headers,
        body: payload,
        redirect: 'manual',
      });
      return new NextResponse(upstream.body, {
        status: upstream.status,
        headers: upstream.headers,
      });
    } catch (error) {
      lastError = error;
      if (!isRetryableNetworkError(error)) break;
    }
  }

  const message =
    lastError instanceof Error
      ? lastError.message
      : 'Backend service is unavailable.';
  return NextResponse.json(
    { message: `Service unavailable. Check that the API is running. (${message})` },
    { status: 503 }
  );
}

type RouteContext = { params: Promise<{ path: string[] }> };

export async function GET(request: Request, context: RouteContext) {
  const { path } = await context.params;
  return proxy(request, path);
}
export async function POST(request: Request, context: RouteContext) {
  const { path } = await context.params;
  return proxy(request, path);
}
export async function PUT(request: Request, context: RouteContext) {
  const { path } = await context.params;
  return proxy(request, path);
}
export async function PATCH(request: Request, context: RouteContext) {
  const { path } = await context.params;
  return proxy(request, path);
}
export async function DELETE(request: Request, context: RouteContext) {
  const { path } = await context.params;
  return proxy(request, path);
}
export async function OPTIONS(request: Request, context: RouteContext) {
  const { path } = await context.params;
  return proxy(request, path);
}
