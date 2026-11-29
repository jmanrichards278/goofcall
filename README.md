# GoofCall 🤪

Video calls with goofy face filters, in the style of Google Meet. It installs as an app on Android and
iPhone, and runs for free on GitHub Pages with no server of its own.

- Pick a username. The app remembers you; tap your name in the top corner to sign out.
- **Call** someone by typing their username. Add more people during the call from the **People** panel.
- **Friends:** add people by username to see who's online and message them.
- **Chat** with everyone in a call using the chat button.
- **16 face filters**, including Santa, puppy, swamp ogre, unicorn and devil. Some react when you open your
  mouth or blink.
- **Notifications** for calls and messages, even when the app is closed, once the doorbell service below is set up.

## Install it as an app

- **Android (Chrome):** open the site and tap **📲 Install app**, or use Chrome's menu → **Install app**.
- **iPhone (Safari):** tap Share → **Add to Home Screen**. Notifications on iPhone need iOS 16.4 or newer,
  and only work in the Home Screen app.

## The doorbell service (notifications when the app is closed)

When someone you call isn't online, GoofCall asks a tiny free service to wake their phone up with a
notification. It also holds messages for friends who are offline, for up to 3 days. It runs on Cloudflare
Workers' free plan; no card needed.

1. Sign up at **dash.cloudflare.com**.
2. **Storage & Databases → KV → Create**: name it `goofcall`.
3. **Workers & Pages → Create → Create Worker**: name it `goofcall-push`, click **Deploy**.
4. Click **Edit code**, delete everything, paste in all of [`push-worker/worker.js`](push-worker/worker.js), then **Deploy**.
5. Go to the worker's **Settings → Bindings → Add → KV namespace**: variable name `GOOF`, namespace `goofcall`. Save / deploy.
6. Copy the worker's address (like `https://goofcall-push.yourname.workers.dev`) and put it in `config.js`:
   `export const PUSH_URL = 'https://goofcall-push.yourname.workers.dev';`

Then each person taps **🔔 Turn on** in the lobby once.

Usernames are first come, first served. The first device to sign in with a name owns its notifications
and mailbox.

## How it works

- [PeerJS](https://peerjs.com)'s free public service introduces browsers to each other. After that, audio,
  video and messages go directly between them (WebRTC).
- Face tracking uses Google's MediaPipe face landmarker from the jsDelivr CDN. The model is in `models/`.
- `sw.js` makes the site installable and shows push notifications.

## Files

- `index.html`, `style.css`: layout and look
- `app.js`: sign-in, friends, messages, invites, calls and notifications
- `filters.js`: face tracking and the filter drawings
- `config.js`: the doorbell service address
- `push-worker/worker.js`: the doorbell service (Cloudflare Worker)
