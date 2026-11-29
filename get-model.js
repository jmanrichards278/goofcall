// Downloads the face-tracking model the filters need (runs automatically on npm install).
const fs = require('fs');
const path = require('path');
const dest = path.join(__dirname, 'public', 'models', 'face_landmarker.task');
const URL = 'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task';
if (fs.existsSync(dest)) process.exit(0);
fs.mkdirSync(path.dirname(dest), { recursive: true });
fetch(URL)
  .then(r => { if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.arrayBuffer(); })
  .then(buf => { fs.writeFileSync(dest, Buffer.from(buf)); console.log('Downloaded face model'); })
  .catch(err => console.warn('Could not download the face model, filters will not work:', err.message));
