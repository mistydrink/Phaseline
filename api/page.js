import { access, cookie, sessionName } from './_access.js'
import { failure, html, legal, signIn } from './_pages.js'
import shell from './_shell.js'

function sessionResponse(response, status) {
  // Do not destroy a valid session during a temporary database outage.
  if (status === 401 || status === 403) {
    response.headers.append('set-cookie', cookie(sessionName, '', 0))
  }
  response.headers.set('vary', 'Cookie')
  return response
}

export async function GET(request) {
  const { status } = await access(request)
  const url = new URL(request.url)
  const view = url.searchParams.get('view') || url.pathname.slice(1)

  if (view === 'session') {
    return sessionResponse(new Response(null, {
      status: status === 200 ? 204 : status,
      headers: { 'cache-control': 'private, no-store' }
    }), status)
  }

  if (status === 403 || status === 503) return sessionResponse(failure(status), status)
  if (view === 'terms' || view === 'privacy') return sessionResponse(legal(view), status)
  return sessionResponse(status === 200 ? html(shell) : signIn(), status)
}
