# 🦘 JumpAlarm

An alarm that won't stop ringing until you jump. It uses your camera and pose detection to count your jumps, right in the browser.

## Features
- ⏰ Set a wake-up time and pick repeat days (Mo–Su)
- 🎬 One fixed alarm sound (`sounds/wake-up-clip.mp3`)
- 🚫 No stop or snooze button: the only way to stop it is 10 jumps
- 📷 Live camera view with pose skeleton
- 💾 Time and days saved in the browser

## Tech
- HTML, CSS, vanilla JavaScript (ES modules)
- [MediaPipe Pose Landmarker](https://developers.google.com/mediapipe/solutions/vision/pose_landmarker) for jump detection
- Web Audio API for the alarm sound

## Project structure
```
jump-alarm/
├── index.html
├── css/
│   └── style.css
├── js/
    ├── app.js        # UI and alarm flow
    ├── detector.js   # pose model + jump counting
    ├── sounds.js     # plays the alarm clip
    └── storage.js    # saved time and days
└── sounds/
    └── wake-up-clip.mp3
```

## Run locally
```bash
git clone https://github.com/benedictkendima/jump-alarm.git
cd jump-alarm
python -m http.server 8000
```
Open http://localhost:8000, set the alarm a minute ahead and press **Confirm**.

> The camera only works on `localhost` or HTTPS.

## How jump detection works
The app tracks your shoulders and hips. When your hips rise above your normal standing height by a share of your torso length (set by the sensitivity), you're "in the air". When they come back down, that counts as one jump.

## Limitations
- The tab must stay open with the screen on for the alarm to ring.
- Stand where the camera can see you from shoulders to hips.

## Roadmap
- [ ] PWA (installable)
- [ ] Android app with Capacitor and native alarms
- [ ] Multiple alarms
- [ ] Streaks and wake-up history

## License
MIT
