// Only the separately packaged web server opts into a fixed public origin.
// Never derive that origin from a request or from X-Forwarded-Host.
export function trustedOrigin({ headers, socket }, publicHost) {
  if (publicHost) {
    if (headers.host !== publicHost || headers['x-forwarded-proto'] !== 'https') return null;
    return 'https://' + publicHost;
  }
  if (!/^(localhost|127\.0\.0\.1|\[::1\])(:\d{1,5})?$/i.test(headers.host)
      || !['127.0.0.1', '::ffff:127.0.0.1', '::1'].includes(socket.remoteAddress)) return null;
  return (socket.encrypted ? 'https://' : 'http://') + headers.host;
}
