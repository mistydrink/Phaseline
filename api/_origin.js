import { reply } from './_store.js'

export function foreign(request) {
  const app = URL.parse(process.env.DISCORD_REDIRECT_URI || '')?.origin
  if (!app || app === 'null' || request.headers.get('origin') !== app) return reply({ error: 'denied' }, 403)
}
