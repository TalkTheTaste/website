// Defense in depth for old Pages configurations that still publish the repo root.
export async function onRequest(context) {
  let pathname;
  try { pathname = decodeURIComponent(new URL(context.request.url).pathname); } catch { return new Response('Not found', { status: 404 }); }
  const privatePath = /(?:^|\/)\./.test(pathname) || /^\/(?:data|content|lib|functions|scripts|tests|reports|node_modules)(?:\/|$)/i.test(pathname) ||
    /^\/(?:server\.js|package(?:-lock)?\.json|wrangler\.toml|(?:console|stderr)\.log|.*\.md)$/i.test(pathname);
  if (privatePath) return new Response('Not found', { status: 404, headers: { 'Cache-Control': 'no-store' } });
  const response=await context.next();
  if(new URL(context.request.url).protocol!=='https:')return response;
  const headers=new Headers(response.headers);
  if(!headers.has('Strict-Transport-Security'))headers.set('Strict-Transport-Security','max-age=86400');
  return new Response(response.body,{status:response.status,statusText:response.statusText,headers});
}
