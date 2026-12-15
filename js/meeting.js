
import { supabase } from "./supabase.js";

// ========================================
// 1. ELEMENTS
// ========================================

const $ = (id) => document.getElementById(id);

const video = $("localVideo");
const cameraPlaceholder = $("cameraPlaceholder");

const micButton = $("micButton");
const cameraButton = $("cameraButton");

const askToJoinButton = $("askToJoinButton");
const cancelJoinButton = $("cancelJoinButton");

const meetingTitle = $("meetingTitle");
const meetingCode = $("meetingCode");

const profileName = $("profileName");
const profileEmail = $("profileEmail");
const profileAvatar = $("profileAvatar");
const userAvatar = $("userAvatar");

const micStatus = $("micStatus");
const cameraStatus = $("cameraStatus");

const deviceStatus = $("deviceStatus");
const videoQuality = $("videoQuality");
const joinNotice = $("joinNotice");

const microphoneSelect = $("microphoneSelect");
const speakerSelect = $("speakerSelect");
const cameraSelect = $("cameraSelect");

// ========================================
// 2. URL AND VARIABLES
// ========================================

const params = new URLSearchParams(location.search);

const meetingReference = params.get("id");
const suppliedCode = params.get("code");

let currentUser = null;
let meeting = null;

let localStream = null;

let microphoneEnabled = true;
let cameraEnabled = true;

let isSubmitting = false;
let isInitializing = false;

// ========================================
// 3. HELPERS
// ========================================

function setNotice(message, isError = false) {
  if (!joinNotice) return;

  joinNotice.textContent = message;
  joinNotice.style.color = isError ? "#f87171" : "";
}

function setDeviceMessage(message, isError = false) {
  if (!deviceStatus) return;

  deviceStatus.innerHTML = "";

  const dot = document.createElement("span");
  dot.className = "status-dot";

  if (isError) {
    dot.style.background = "#ef4444";
  }

  const text = document.createElement("span");
  text.textContent = message;

  deviceStatus.append(dot, text);
}

function getInitial(name) {
  return (name || "P").trim().charAt(0).toUpperCase();
}

function getDisplayName(user) {
  return (
    user.user_metadata?.full_name ||
    user.user_metadata?.name ||
    user.email?.split("@")[0] ||
    "PingMeet User"
  );
}

function showError(error) {
  console.error(error);

  setNotice(
    error?.message || "Something went wrong. Please try again.",
    true
  );
}

function stopLocalMedia() {
  if (!localStream) return;

  localStream.getTracks().forEach(track => track.stop());

  localStream = null;

  if (video) {
    video.srcObject = null;
  }
}

function updatePreview() {
  if (!video || !cameraPlaceholder) return;

  const videoTrack = localStream?.getVideoTracks()[0];

  const shouldShowVideo =
    videoTrack &&
    videoTrack.readyState === "live" &&
    videoTrack.enabled;

  video.style.display = shouldShowVideo ? "block" : "none";

  cameraPlaceholder.style.display =
    shouldShowVideo ? "none" : "flex";

  if (cameraButton) {
    cameraButton.classList.toggle("active", cameraEnabled);

    cameraButton.classList.toggle(
      "disabled-control",
      !cameraEnabled
    );

    cameraButton.setAttribute(
      "aria-pressed",
      String(cameraEnabled)
    );

    cameraButton.title = cameraEnabled
      ? "Turn camera off"
      : "Turn camera on";
  }

  if (micButton) {
    micButton.classList.toggle("active", microphoneEnabled);

    micButton.classList.toggle(
      "disabled-control",
      !microphoneEnabled
    );

    micButton.setAttribute(
      "aria-pressed",
      String(microphoneEnabled)
    );

    micButton.title = microphoneEnabled
      ? "Turn microphone off"
      : "Turn microphone on";
  }

  if (micStatus) {
    micStatus.textContent = microphoneEnabled ? "On" : "Off";
    micStatus.style.color = microphoneEnabled ? "#22c55e" : "#ef4444";
  }

  if (cameraStatus) {
    cameraStatus.textContent = cameraEnabled ? "On" : "Off";
    cameraStatus.style.color = cameraEnabled ? "#22c55e" : "#ef4444";
  }
}

// ========================================
// 4. LOAD AUTHENTICATED USER
// ========================================

async function loadUser() {
  const {
    data,
    error
  } = await supabase.auth.getUser();

  if (error || !data.user) {
    location.href = "index.html";
    return false;
  }

  currentUser = data.user;

  const name = getDisplayName(currentUser);
  const initial = getInitial(name);

  if (profileName) {
    profileName.textContent = name;
  }

  if (profileEmail) {
    profileEmail.textContent = currentUser.email || "";
  }

  if (profileAvatar) {
    profileAvatar.textContent = initial;
  }

  if (userAvatar) {
    userAvatar.textContent = initial;
  }

  return true;
}

// ========================================
// 5. LOAD MEETING INFORMATION
// ========================================

async function loadMeetingInformation() {
  if (!meetingReference && !suppliedCode) {
    throw new Error("Meeting ID is missing from the URL.");
  }

  let query = supabase
    .from("meetings")
    .select("id, title, meeting_code, host_id, status");

  if (/^\d{5}$/.test(meetingReference || "")) {
    query = query.eq("meeting_code", meetingReference);
  } else if (meetingReference) {
    query = query.eq("id", meetingReference);
  } else {
    query = query.eq("meeting_code", suppliedCode);
  }

  const {
    data,
    error
  } = await query.maybeSingle();

  if (error) {
    throw new Error(
      "Could not load meeting information: " + error.message
    );
  }

  if (!data) {
    throw new Error(
      "Meeting not found. Please check the meeting link or ID."
    );
  }

  meeting = data;

  if (meetingTitle) {
    meetingTitle.textContent = meeting.title || "Video meeting";
  }

  if (meetingCode) {
    meetingCode.textContent =
      "Meeting ID: " + (meeting.meeting_code || "Unavailable");
  }

  return meeting;
}

// ========================================
// 6. CAMERA AND MICROPHONE
// ========================================

async function startCameraAndMicrophone() {
  setDeviceMessage("Requesting camera and microphone...");

  if (!navigator.mediaDevices?.getUserMedia) {
    throw new Error(
      "Camera access requires HTTPS. Open PingMeet using GitHub Pages."
    );
  }

  const qualityOptions = [
    {
      video: {
        width: { ideal: 3840 },
        height: { ideal: 2160 },
        frameRate: { ideal: 30, max: 30 }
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

  let lastError = null;

  for (const constraints of qualityOptions) {
    try {
      localStream =
        await navigator.mediaDevices.getUserMedia(constraints);

      break;
    } catch (error) {
      lastError = error;
      console.warn("Media request failed:", error);
    }
  }

  if (!localStream) {
    throw new Error(
      lastError?.message ||
      "Could not access your camera or microphone. Check browser permissions."
    );
  }

  if (video) {
    video.srcObject = localStream;
    video.muted = true;

    await video.play().catch(console.warn);
  }

  const videoTrack = localStream.getVideoTracks()[0];
  const audioTrack = localStream.getAudioTracks()[0];

  cameraEnabled = Boolean(videoTrack);
  microphoneEnabled = Boolean(audioTrack);

  if (videoTrack) {
    const settings = videoTrack.getSettings();

    videoQuality.textContent =
      settings.width && settings.height
        ? `${settings.width} × ${settings.height}`
        : "Camera ready";

    console.log("Camera settings:", settings);
  } else {
    videoQuality.textContent = "Camera unavailable";
  }

  if (!audioTrack) {
    console.warn("No microphone track was created.");
  }

  updatePreview();

  setDeviceMessage("Camera and microphone ready");

  await loadDevices();
}

// ========================================
// 7. DEVICE SELECTION
// ========================================

async function loadDevices() {
  if (!navigator.mediaDevices?.enumerateDevices) {
    return;
  }

  try {
    const devices =
      await navigator.mediaDevices.enumerateDevices();

    fillDeviceSelect(
      microphoneSelect,
      devices.filter(device => device.kind === "audioinput"),
      "Default microphone"
    );

    fillDeviceSelect(
      speakerSelect,
      devices.filter(device => device.kind === "audiooutput"),
      "Default speaker"
    );

    fillDeviceSelect(
      cameraSelect,
      devices.filter(device => device.kind === "videoinput"),
      "Default camera"
    );

  } catch (error) {
    console.warn("Could not list devices:", error);
  }
}

function fillDeviceSelect(select, devices, defaultLabel) {
  if (!select) return;

  const previousValue = select.value;

  select.innerHTML = "";

  const defaultOption = document.createElement("option");
  defaultOption.value = "";
  defaultOption.textContent = defaultLabel;

  select.appendChild(defaultOption);

  devices.forEach((device, index) => {
    const option = document.createElement("option");

    option.value = device.deviceId;
    option.textContent =
      device.label || `Device ${index + 1}`;

    select.appendChild(option);
  });

  if (devices.some(device => device.deviceId === previousValue)) {
    select.value = previousValue;
  }
}

// ========================================
// 8. SWITCH CAMERA
// ========================================

async function changeCamera(deviceId) {
  if (!deviceId || !localStream) return;

  try {
    const newStream =
      await navigator.mediaDevices.getUserMedia({
        video: {
          deviceId: { exact: deviceId },
          width: { ideal: 1920 },
          height: { ideal: 1080 }
        },
        audio: false
      });

    const newTrack = newStream.getVideoTracks()[0];

    const oldTrack = localStream.getVideoTracks()[0];

    if (oldTrack) {
      localStream.removeTrack(oldTrack);
      oldTrack.stop();
    }

    localStream.addTrack(newTrack);

    cameraEnabled = true;

    if (video) {
      video.srcObject = localStream;
      await video.play().catch(console.warn);
    }

    updatePreview();

    const settings = newTrack.getSettings();

    videoQuality.textContent =
      `${settings.width || "?"} × ${settings.height || "?"}`;

  } catch (error) {
    showError(error);
  }
}

// ========================================
// 9. SWITCH MICROPHONE
// ========================================

async function changeMicrophone(deviceId) {
  if (!deviceId || !localStream) return;

  try {
    const newStream =
      await navigator.mediaDevices.getUserMedia({
        audio: {
          deviceId: { exact: deviceId },
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true
        },
        video: false
      });

    const newTrack = newStream.getAudioTracks()[0];

    const oldTrack = localStream.getAudioTracks()[0];

    if (oldTrack) {
      localStream.removeTrack(oldTrack);
      oldTrack.stop();
    }

    localStream.addTrack(newTrack);

    microphoneEnabled = true;

    updatePreview();

  } catch (error) {
    showError(error);
  }
}

// ========================================
// 10. SWITCH SPEAKER
// ========================================

async function changeSpeaker(deviceId) {
  if (!video) return;

  if (typeof video.setSinkId !== "function") {
    setNotice(
      "Speaker selection is not supported by this browser."
    );
    return;
  }

  try {
    await video.setSinkId(deviceId || "");

    setNotice("Speaker selected successfully.");

  } catch (error) {
    showError(error);
  }
}

// ========================================
// 11. MICROPHONE BUTTON
// ========================================

micButton?.addEventListener("click", () => {
  if (!localStream) return;

  microphoneEnabled = !microphoneEnabled;

  localStream.getAudioTracks().forEach(track => {
    track.enabled = microphoneEnabled;
  });

  updatePreview();
});

// ========================================
// 12. CAMERA BUTTON
// ========================================

cameraButton?.addEventListener("click", () => {
  if (!localStream) return;

  cameraEnabled = !cameraEnabled;

  localStream.getVideoTracks().forEach(track => {
    track.enabled = cameraEnabled;
  });

  updatePreview();
});

// ========================================
// 13. DEVICE SELECT EVENTS
// ========================================

cameraSelect?.addEventListener("change", event => {
  changeCamera(event.target.value);
});

microphoneSelect?.addEventListener("change", event => {
  changeMicrophone(event.target.value);
});

speakerSelect?.addEventListener("change", event => {
  changeSpeaker(event.target.value);
});

// ========================================
// 14. JOIN-MEETING FUNCTION
// ========================================

async function requestToJoin() {
  if (isSubmitting) return;

  if (!meeting?.meeting_code) {
    setNotice("Meeting information is unavailable.", true);
    return;
  }

  isSubmitting = true;

  askToJoinButton.disabled = true;
  askToJoinButton.textContent = "Sending request...";

  try {
    let password = null;

    let result = await supabase.functions.invoke(
      "join-meeting",
      {
        body: {
          meeting_code: meeting.meeting_code
        }
      }
    );

    // If a password is required, ask the user and retry.
    let errorMessage = getFunctionErrorMessage(result);

    if (
      result.error ||
      result.data?.success === false
    ) {
      if (
        /password/i.test(errorMessage) &&
        /required|incorrect|invalid|enter/i.test(errorMessage)
      ) {
        password = prompt("Enter the meeting password:");

        if (password === null) {
          throw new Error("Joining cancelled.");
        }

        if (!password.trim()) {
          throw new Error("Please enter the meeting password.");
        }

        result = await supabase.functions.invoke(
          "join-meeting",
          {
            body: {
              meeting_code: meeting.meeting_code,
              password
            }
          }
        );
      }
    }

    if (result.error) {
      throw new Error(
        getFunctionErrorMessage(result) ||
        result.error.message ||
        "Could not send your join request."
      );
    }

    const data = result.data;

    if (!data || data.success === false) {
      throw new Error(
        data?.error ||
        data?.message ||
        "Could not send your join request."
      );
    }

    const internalMeetingId =
      data.meeting_id || meeting.id;

    if (!internalMeetingId) {
      throw new Error("The meeting ID was not returned.");
    }

    // Stop lobby camera and microphone before navigation.
    stopLocalMedia();

    const status = data.status;

    if (status === "waiting") {
      location.href =
        `waiting.html?id=${encodeURIComponent(internalMeetingId)}` +
        `&code=${encodeURIComponent(meeting.meeting_code)}`;

      return;
    }

    if (status === "approved") {
      location.href =
        `meeting-room.html?id=${encodeURIComponent(internalMeetingId)}`;

      return;
    }

    throw new Error(
      "Unexpected join status. Please contact the meeting host."
    );

  } catch (error) {
    console.error("Join request error:", error);

    setNotice(
      error.message || "Could not send your request.",
      true
    );

    askToJoinButton.disabled = false;
    askToJoinButton.innerHTML = `
      <span>Ask to Join</span>
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <path d="M5 12h14m-7-7 7 7-7 7"/>
      </svg>
    `;

  } finally {
    isSubmitting = false;
  }
}

function getFunctionErrorMessage(result) {
  if (result?.data?.error) {
    return result.data.error;
  }

  if (result?.data?.message) {
    return result.data.message;
  }

  if (result?.error?.message) {
    return result.error.message;
  }

  return "";
}

// ========================================
// 15. ASK TO JOIN BUTTON
// ========================================

askToJoinButton?.addEventListener("click", requestToJoin);

// ========================================
// 16. CANCEL BUTTON
// ========================================

cancelJoinButton?.addEventListener("click", () => {
  stopLocalMedia();
  location.href = "dashboard.html";
});

// ========================================
// 17. CLEANUP
// ========================================

window.addEventListener("pagehide", () => {
  stopLocalMedia();
});

// ========================================
// 18. INITIALIZE LOBBY
// ========================================

async function initializeLobby() {
  if (isInitializing) return;

  isInitializing = true;

  try {
    if (!meetingReference && !suppliedCode) {
      throw new Error("Meeting ID is missing from the URL.");
    }

    if (!navigator.mediaDevices?.getUserMedia) {
      throw new Error(
        "Camera access requires HTTPS or localhost."
      );
    }

    const authenticated = await loadUser();

    if (!authenticated) return;

    await loadMeetingInformation();

    await startCameraAndMicrophone();

    setNotice(
      "Your devices are ready. Ask to join when you are comfortable."
    );

    console.log("PingMeet pre-meeting lobby initialized.");

  } catch (error) {
    console.error("Lobby initialization error:", error);

    setDeviceMessage("Setup incomplete", true);

    setNotice(
      error.message || "Could not prepare your meeting.",
      true
    );

    if (askToJoinButton) {
      askToJoinButton.disabled = true;
    }
  }
}

// ========================================
// 19. START
// ========================================

initializeLobby();
