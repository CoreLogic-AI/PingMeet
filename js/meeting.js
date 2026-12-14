const videoGrid = document.getElementById("videoGrid");
const statusText = document.getElementById("connectionStatus");

const micButton = document.getElementById("micButton");
const cameraButton = document.getElementById("cameraButton");
const screenButton = document.getElementById("screenButton");
const leaveButton = document.getElementById("leaveButton");

let localStream = null;
let screenStream = null;
let cameraEnabled = true;
let microphoneEnabled = true;

// Create the local video tile
const videoCard = document.createElement("div");
videoCard.style.cssText = `
  position: relative;
  background: #202130;
  border-radius: 14px;
  overflow: hidden;
  min-height: 250px;
`;

const localVideo = document.createElement("video");
localVideo.autoplay = true;
localVideo.playsInline = true;
localVideo.muted = true;
localVideo.style.cssText = `
  width: 100%;
  height: 100%;
  min-height: 250px;
  object-fit: contain;
`;

const nameLabel = document.createElement("div");
nameLabel.textContent = "You";
nameLabel.style.cssText = `
  position: absolute;
  bottom: 12px;
  left: 12px;
  background: #0009;
  padding: 7px 12px;
  border-radius: 8px;
`;

videoCard.append(localVideo, nameLabel);
videoGrid.appendChild(videoCard);

// Update connection status
function updateStatus(message) {
  statusText.textContent = message;
}

// Request camera and microphone
async function startCamera() {
  updateStatus("Requesting camera and microphone...");

  const qualityOptions = [
    {
      video: {
        width: { ideal: 3840 },
        height: { ideal: 2160 },
        frameRate: { ideal: 60, max: 60 }
      },
      audio: {
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true
      }
    },
    {
      video: {
        width: { ideal: 1920 },
        height: { ideal: 1080 },
        frameRate: { ideal: 30 }
      },
      audio: true
    },
    {
      video: true,
      audio: true
    }
  ];

  for (const constraints of qualityOptions) {
    try {
      localStream = await navigator.mediaDevices.getUserMedia(constraints);
      break;
    } catch (error) {
      console.warn("Camera quality attempt failed:", error);
    }
  }

  if (!localStream) {
    updateStatus("Camera or microphone unavailable");
    alert("Could not access your camera or microphone. Check browser permissions.");
    return;
  }

  localVideo.srcObject = localStream;

  const videoTrack = localStream.getVideoTracks()[0];

  if (videoTrack) {
    const settings = videoTrack.getSettings();
    console.log("Camera resolution:", settings.width, "x", settings.height);
    console.log("Camera frame rate:", settings.frameRate);
  }

  updateStatus("Camera and microphone ready");
}

// Microphone button
micButton.addEventListener("click", () => {
  if (!localStream) return;

  microphoneEnabled = !microphoneEnabled;

  localStream.getAudioTracks().forEach(track => {
    track.enabled = microphoneEnabled;
  });

  micButton.textContent = microphoneEnabled
    ? "🎙️ Microphone"
    : "🔇 Microphone Off";
});

// Camera button
cameraButton.addEventListener("click", () => {
  if (!localStream) return;

  cameraEnabled = !cameraEnabled;

  localStream.getVideoTracks().forEach(track => {
    track.enabled = cameraEnabled;
  });

  cameraButton.textContent = cameraEnabled
    ? "📷 Camera"
    : "🚫 Camera Off";
});

// Screen sharing preview
screenButton.addEventListener("click", async () => {
  try {
    if (screenStream) {
      screenStream.getTracks().forEach(track => track.stop());
      screenStream = null;
      localVideo.srcObject = localStream;
      screenButton.textContent = "🖥️ Share Screen";
      return;
    }

    screenStream = await navigator.mediaDevices.getDisplayMedia({
      video: true,
      audio: false
    });

    localVideo.srcObject = screenStream;
    screenButton.textContent = "⏹️ Stop Sharing";

    screenStream.getVideoTracks()[0].addEventListener("ended", () => {
      screenStream = null;
      localVideo.srcObject = localStream;
      screenButton.textContent = "🖥️ Share Screen";
    });

  } catch (error) {
    console.error("Screen sharing error:", error);
  }
});

// Leave meeting / stop local devices
leaveButton.addEventListener("click", () => {
  if (screenStream) {
    screenStream.getTracks().forEach(track => track.stop());
  }

  if (localStream) {
    localStream.getTracks().forEach(track => track.stop());
  }

  localVideo.srcObject = null;
  videoCard.remove();

  updateStatus("You have left the meeting");

  micButton.disabled = true;
  cameraButton.disabled = true;
  screenButton.disabled = true;
  leaveButton.disabled = true;
});

// Start everything
if (!navigator.mediaDevices?.getUserMedia) {
  updateStatus("Camera requires HTTPS or localhost");
} else {
  startCamera();
}
