# GoofCall 🤪

Video calls with goofy face filters, in the style of Google Meet. It's a plain website with no server
of its own, so it runs for free on GitHub Pages.

- Pick a username when you arrive.
- Call someone by typing their username. They need to have the site open.
- They get a ringing invite with **Join** / **Decline**. You can add more people during the call from the **People** panel.
- Controls: mic, camera, face filters (👀 🐶 🤡 😎 🎩 🥳 👽 😈) and leave.
- 🐶 Puppy shows a tongue and 🥳 Party shoots confetti when you open your mouth.

## How it works

- [PeerJS](https://peerjs.com)'s free public service introduces browsers to each other. After that,
  audio, video and messages go directly between browsers (WebRTC).
- Face tracking uses Google's MediaPipe face landmarker, loaded from the jsDelivr CDN. The model is in `models/`.
- Usernames are first-come, first-served while someone is online. They aren't accounts or passwords.

## Files

- `index.html`, `style.css`: layout and look
- `app.js`: login, invites and calls
- `filters.js`: face tracking and the filter drawings
