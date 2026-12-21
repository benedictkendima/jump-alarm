# 🦘 JumpAlarm

An alarm that won't stop ringing until you jump. It uses your camera and pose detection to count your jumps, right in the browser.

## Features
- ⏰ Set a wake-up time
- 🔔 Built-in alarm sounds (Classic, Siren, Digital, Chime) or upload your own
- 🔊 Volume control and preview
- 🦘 Choose 5, 10, 20 or 30 jumps
- 🎯 Easy / Normal / Hard sensitivity
- 📷 Live camera view with pose skeleton
- 💾 Settings saved in the browser

## Tech
- HTML, CSS, vanilla JavaScript (ES modules)
- [MediaPipe Pose Landmarker](https://developers.google.com/mediapipe/solutions/vision/pose_landmarker) for jump detection
- Web Audio API for sounds

## Project structure
```
jump-alarm/
├── index.html
├── css/
│   └── style.css
└── js/
    ├── app.js        # UI and alarm flow
    ├── detector.js   # pose model + jump counting
    ├── sounds.js     # alarm sounds
    └── storage.js    # saved settings and uploaded sound
```

## Run locally
```bash
git clone https://github.com/benedictkendima/jump-alarm.git
cd jump-alarm
python -m http.server 8000
```
Open http://localhost:8000 and press **Test now**.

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
