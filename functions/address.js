const LOCATION = 'https://maps.app.goo.gl/cTcp5f2nmafM7dwz8';

export function onRequest({request}) {
  if (!['GET', 'HEAD'].includes(request.method)) {
    return new Response('Method not allowed', {status: 405, headers: {Allow: 'GET, HEAD'}});
  }
  return new Response(null, {
    status: 302,
    headers: {Location: LOCATION, 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex, nofollow'},
  });
}
