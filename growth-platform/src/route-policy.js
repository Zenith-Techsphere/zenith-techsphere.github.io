export function isPublicLeadCaptureRoute(method, pathname) {
  return method === 'POST' && pathname === '/api/v1/public/leads';
}
