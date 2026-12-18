import { access } from './_access.js'
import { failure, html, legal, signIn } from './_pages.js'
import shell from './_shell.js'

export async function GET(request) {
  const { status } = await access(request)
  if (status === 403 || status === 503) return failure(status)
  const url = new URL(request.url)
  const view = url.searchParams.get('view') || url.pathname.slice(1)
  if (view === 'terms' || view === 'privacy') return legal(view)
  return status === 200 ? html(shell) : signIn()
}
