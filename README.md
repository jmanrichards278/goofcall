# GoofCall 🤪

Video calls with goofy face filters, in the style of Google Meet.

- Pick a username when you arrive. Nobody else online can use the same one.
- Call someone by typing their username or clicking **Call** next to them in the "Online now" list.
- They get a ringing invite with **Join** / **Decline**. You can add more people during the call from the **People** panel.
- Controls: mic, camera, face filters (👀 🐶 🤡 😎 🎩 🥳 👽 😈) and leave.
- 🐶 Puppy shows a tongue and 🥳 Party shoots confetti when you open your mouth.

## Run it

```bash
npm install     # also downloads the face-tracking model (about 3.7 MB)
npm start       # http://localhost:3000
```

## Calling people on other devices

Browsers only allow the camera and mic on `https://` pages (or `localhost`).
To call friends on other computers or phones, host it somewhere with HTTPS that supports
WebSockets, such as Render, Railway or Fly.io. Use `npm start` as the start command; the app reads `PORT` from the environment.

Audio and video go straight between browsers (WebRTC), using Google's free STUN server
to connect. On some strict networks (some offices, schools or mobile carriers) a direct connection
isn't possible, and you would need to add a TURN server to `ICE` in `public/app.js`.

## Files

- `server.js`: serves the site, tracks who's online, and passes invites and connection messages between browsers
- `public/app.js`: lobby, invites and calls
- `public/filters.js`: face tracking (MediaPipe) and the filter drawings
- `public/style.css`, `public/index.html`: layout and look
