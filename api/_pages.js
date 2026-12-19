const brand = `<div class="brand"><svg class="mark" aria-hidden="true" viewBox="0 0 32 24"><path d="M2 21C15 21 15 3 30 3"/></svg>Phaseline</div>`

export function html(body, status = 200) {
  return new Response(body, { status, headers: {
    'content-type': 'text/html; charset=utf-8',
    'cache-control': 'private, no-store',
    'referrer-policy': 'no-referrer',
    'x-frame-options': 'DENY'
  } })
}

function page(title, body, status) {
  return html(`<!doctype html>
<html lang="en"><head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title} | Phaseline</title>
<link rel="icon" href="data:,">
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=IBM+Plex+Sans:wght@400;500;600&amp;display=swap">
<link rel="stylesheet" href="/css/access.css">
</head><body>${body}</body></html>`, status)
}

function panel(title, content, status) {
  return page(title, `<main class="entry"><section class="panel">${brand}<h1>${title}</h1>${content}</section></main>`, status)
}

export function failure(status) {
  if (status === 403) return panel('You have been barred for using Phaseline.', '<p>DM misty_drink on Discord to appeal.</p>', status)
  return panel(status === 400 ? 'Sign-in expired or invalid' : 'Sign-in unavailable', '<a class="back" href="/">Try again</a>', status)
}

export const signIn = () => {
  const response = panel('Sign in with Discord', `
<p>We collect your IP address for security purposes. Read our <a href="/terms">Terms of Service</a> and <a href="/privacy">Privacy Policy</a>.</p>
<form method="post" action="/api/login"><input type="hidden" name="next"><button class="primary">Continue with Discord</button></form>
<script>
const form = document.forms[0]
form.addEventListener('submit', () => {
  form.elements.next.value = '/' + location.hash
  form.querySelector('button').disabled = true
})
addEventListener('pageshow', () => { form.querySelector('button').disabled = false })
for (const link of document.links) link.hash = location.hash
</script>`)
  response.headers.set('referrer-policy', 'same-origin')
  return response
}

const documents = {
  terms: ['Terms of Service', `
<h2>Using Phaseline</h2>
<p>[Legal entity] provides Phaseline for planning and sharing boards. By signing in you agree to these terms. Keep your Discord account secure and share edit links only with people you trust.</p>
<h2>Your boards</h2>
<p>Only upload material you have permission to use. Anyone with an edit link can change the shared board. Export a copy of work you want to keep.</p>
<h2>Access restrictions</h2>
<p>Do not disrupt the service, interfere with other people&rsquo;s boards or bypass access restrictions. We may restrict access by IP address or Discord ID.</p>
<h2>Questions and appeals</h2>
<p>DM misty_drink on Discord about these terms or to appeal a restriction.</p>`],
  privacy: ['Privacy Policy', `
<h2>Discord sign-in</h2>
<p>[Legal entity] stores your Discord ID, username, display name, avatar identifier and sign-in times to identify your account. Sign-in times are your first, previous and most recent sign-in and how many times you have signed in. We use Discord&rsquo;s identify permission and discard the access token after retrieving your profile.</p>
<h2>Sign-in notifications</h2>
<p>Every successful sign-in sends an administrative notification to a Discord channel. It contains your Discord username, Discord ID, avatar and sign-in times. Anyone with access to that channel can read these notifications.</p>
<h2>Account settings</h2>
<p>We store the Phaseline display name you choose and your preferences: starting board type, interface, shortcut hints and reduced motion. A copy is kept in your browser.</p>
<h2>Security and access</h2>
<p>We use your IP address to limit requests and check access. We store IP addresses and Discord IDs for bans. A browser cookie links you to your session for up to seven days. For each session we keep its start and expiry time and a coarse device label made of the browser and operating system names, never the full browser details.</p>
<h2>Boards and imports</h2>
<p>Local boards stay in your browser. Sharing sends board content and chat to the service. Miro imports read the board and its images to prepare your preview. We do not save manually entered tokens. If you connect Miro, we store encrypted credentials on the server for up to 60 days after authorization or refresh. Disconnect in the Miro import dialog or delete your account to remove them. You can also revoke access in Miro.</p>
<h2>Retention and deletion</h2>
<p>We keep account and ban records for [retention period]. You can delete your account from Account Settings. Deleting removes your profile, preferences and sessions and signs you out everywhere. Ban records are kept after deletion so restrictions still apply. To appeal a ban, DM misty_drink on Discord.</p>`]
}

export function legal(view) {
  const [title, article] = documents[view]
  const links = Object.entries(documents).map(([key, [name]]) =>
    `<a href="/${key}"${key === view ? ' aria-current="page"' : ''}>${name}</a>`).join('')
  return page(title, `<header>${brand}<a class="back" href="/"><svg aria-hidden="true" viewBox="0 0 24 24"><path d="M20 12H4m7-7-7 7 7 7"/></svg>Back to boards</a></header>
<main class="document"><nav aria-label="Legal">${links}</nav><article><h1>${title}</h1>${article}</article></main>
<script>for (const link of document.links) link.hash = location.hash</script>`)
}
