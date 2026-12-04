import { HOSTS } from './config';

/**
 * Viewer-request CloudFront Function. One bucket serves three hosts, each from its own key prefix
 * (`apex/`, `invite/`, `witness/`). The function:
 *  - prefixes the URI with the prefix of the Host header (unknown host, e.g. the raw *.cloudfront.net name: 404);
 *  - maps `/` and `/dir/` to `.../index.html`, and extensionless paths (`/help`, `/invite`) to `<path>/index.html`;
 *  - leaves `/.well-known/<name>` alone apart from the prefix, so the extensionless
 *    `apple-app-site-association` is a plain object GET (no redirect, 200);
 *  - leaves `/_errors/*` untouched (shared error page).
 * Nothing here issues a redirect.
 */
export const REWRITE_FUNCTION_CODE = `function handler(event) {
  var request = event.request;
  var hosts = ${JSON.stringify(Object.fromEntries(Object.entries(HOSTS).map(([k, v]) => [v, k])))};
  var host = (request.headers.host && request.headers.host.value || '').toLowerCase();
  var uri = request.uri;
  if (uri.indexOf('/_errors/') === 0) {
    return request;
  }
  var prefix = hosts[host];
  if (!prefix) {
    return { statusCode: 404, statusDescription: 'Not Found' };
  }
  if (uri.charAt(uri.length - 1) === '/') {
    uri = uri + 'index.html';
  } else if (uri.indexOf('/.well-known/') !== 0 && uri.indexOf('.', uri.lastIndexOf('/')) === -1) {
    uri = uri + '/index.html';
  }
  request.uri = '/' + prefix + uri;
  return request;
}`;
