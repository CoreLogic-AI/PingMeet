
import { supabase } from "./supabase.js";

// ========================================
// 1. ELEMENTS
// ========================================

const videoGrid = document.getElementById("videoGrid");
const statusText = document.getElementById("connectionStatus");

const micButton = document.getElementById("micButton");
const cameraButton = document.getElementById("cameraButton");
const screenButton = document.getElementById("screenButton");
const leaveButton = document.getElementById("leaveButton");

const meetingId = new URLSearchParams(location.search).get("id");

// ========================================
// 2. WEBRTC CONFIGURATION
// ========================================

// STUN helps peers discover direct network paths.
// TURN fallback will be added separately.

const rtcConfig = {
  iceServers: [
    {
      urls: "stun:stun.l.google.com:19302"
    }
  ],
  bundlePolicy: "max-bundle"
};

// ========================================
// 3. VARIABLES
// ========================================

let localStream = null;
let screenStream = null;
let channel = null;
let currentUser = null;

let cameraEnabled = true;
let microphoneEnabled = true;
let leaving = false;

const peers = new Map();
const remoteCards = new Map();
const pendingCandidates = new Map();

// ========================================
// 4. GENERAL FUNCTIONS
// ========================================

function updateStatus(message) {
  if (statusText) {
    statusText.textContent = message;
  }
}

function removeWaitingMessage() {
  document.getElementById("waitingMessage")?.remove();
}

function sendSignal(target, data) {
  if (!channel) return Promise.resolve();

  return channel.send({
    type: "broadcast",
    event: "signal",
    payload: {
      from: currentUser.id,
      to: target,
      ...data
    }
  });
}

// ========================================
// 5. CREATE PARTICIPANT VIDEO TILE
// ========================================

function createVideoCard(userId, label) {
  const card = document.createElement("div");
  card.className = "participant-tile";
  card.dataset.userId = userId;

  card.style.cssText = `
    position:relative;
    min-width:0;
    min-height:0;
    background:#292d32;
    border:1px solid #363a40;
    border-radius:12px;
    overflow:hidden;
  `;

  const video = document.createElement("video");

  video.autoplay = true;
  video.playsInline = true;

  video.style.cssText = `
    display:block;
    width:100%;
    height:100%;
    min-height:0;
    object-fit:contain;
    background:#292d32;
  `;

  const name = document.createElement("div");

  name.textContent = label;

  name.style.cssText = `
    position:absolute;
    bottom:12px;
    left:12px;
    background:rgba(0,0,0,.65);
    color:white;
    padding:7px 12px;
    border-radius:8px;
    font-size:12px;
    z-index:2;
  `;

  card.append(video, name);
  videoGrid.appendChild(card);

  return {
    card,
    video,
    name
  };
}

// ========================================
// 6. CAMERA AND MICROPHONE
// ========================================

async function startCamera() {
  updateStatus("Starting camera and microphone...");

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
      localStream = await navigator.mediaDevices.getUserMedia(
        constraints
      );

      break;
    } catch (error) {
      console.warn("Camera quality attempt failed:", error);
    }
  }

  if (!localStream) {
    throw new Error(
      "Could not access your camera or microphone. Check browser permissions."
    );
  }

  const local = createVideoCard(currentUser.id, "You");

  local.video.muted = true;
  local.video.srcObject = localStream;

  removeWaitingMessage();

  const videoTrack = localStream.getVideoTracks()[0];

  if (videoTrack) {
    const settings = videoTrack.getSettings();

    console.log("Camera resolution:", settings.width, "x", settings.height);
    console.log("Camera FPS:", settings.frameRate);
  }

  console.log(
    "Microphone tracks:",
    localStream.getAudioTracks().length
  );

  updateStatus("Camera and microphone ready");
}

// ========================================
// 7. REMOTE VIDEO
// ========================================

function showRemoteVideo(userId, stream) {
  let entry = remoteCards.get(userId);

  if (!entry) {
    entry = createVideoCard(userId, "Participant");

    remoteCards.set(userId, entry);
  }

  entry.video.srcObject = stream;

  removeWaitingMessage();

  entry.video.play().catch(error => {
    console.warn("Remote video playback:", error);
  });
}

// ========================================
// 8. CREATE PEER CONNECTION
// ========================================

function createPeer(remoteUserId) {
  if (peers.has(remoteUserId)) {
    return peers.get(remoteUserId);
  }

  const pc = new RTCPeerConnection(rtcConfig);

  const remoteStream = new MediaStream();

  // Add local camera and microphone tracks.

  localStream.getTracks().forEach(track => {
    pc.addTrack(track, localStream);
  });

  // Receive remote audio and video.

  pc.ontrack = event => {
    if (event.streams && event.streams[0]) {
      showRemoteVideo(remoteUserId, event.streams[0]);
    } else {
      remoteStream.addTrack(event.track);

      showRemoteVideo(remoteUserId, remoteStream);
    }
  };

  // Send ICE candidates through Supabase.

  pc.onicecandidate = event => {
    if (event.candidate) {
      sendSignal(remoteUserId, {
        type: "candidate",
        candidate: event.candidate.toJSON()
      }).catch(error => {
        console.error("ICE signaling error:", error);
      });
    }
  };

  // Monitor connection.

  pc.onconnectionstatechange = () => {
    console.log(
      "Connection with",
      remoteUserId,
      ":",
      pc.connectionState
    );

    if (pc.connectionState === "connected") {
      updateStatus("Meeting connected");
    }

    if (pc.connectionState === "failed") {
      updateStatus("A participant connection failed");
    }

    if (pc.connectionState === "disconnected") {
      console.warn("Participant temporarily disconnected");
    }

    if (pc.connectionState === "closed") {
      removeRemoteParticipant(remoteUserId);
    }
  };

  pc.oniceconnectionstatechange = () => {
    console.log(
      "ICE connection:",
      remoteUserId,
      pc.iceConnectionState
    );
  };

  peers.set(remoteUserId, pc);

  pendingCandidates.set(remoteUserId, []);

  return pc;
}

// ========================================
// 9. REMOVE REMOTE PARTICIPANT
// ========================================

function removeRemoteParticipant(userId) {
  const card = remoteCards.get(userId);

  if (card) {
    card.video.srcObject = null;
    card.card.remove();
    remoteCards.delete(userId);
  }

  const pc = peers.get(userId);

  if (pc) {
    pc.close();
    peers.delete(userId);
  }

  pendingCandidates.delete(userId);
}

// ========================================
// 10. CREATE AND SEND OFFER
// ========================================

async function startOffer(remoteUserId) {
  const pc = createPeer(remoteUserId);

  if (pc.signalingState !== "stable") {
    return;
  }

  const offer = await pc.createOffer();

  await pc.setLocalDescription(offer);

  await sendSignal(remoteUserId, {
    type: "offer",
    description: pc.localDescription.toJSON()
  });

  console.log("Offer sent to:", remoteUserId);
}

// ========================================
// 11. PROCESS PENDING ICE CANDIDATES
// ========================================

async function processPendingCandidates(remoteUserId, pc) {
  const candidates =
    pendingCandidates.get(remoteUserId) || [];

  pendingCandidates.set(remoteUserId, []);

  for (const candidate of candidates) {
    try {
      await pc.addIceCandidate(candidate);
    } catch (error) {
      console.error("ICE candidate error:", error);
    }
  }
}

// ========================================
// 12. RECEIVE WEBRTC SIGNALS
// ========================================

async function handleSignal(payload) {
  if (
    !payload ||
    payload.from === currentUser.id ||
    payload.to !== currentUser.id
  ) {
    return;
  }

  const remoteUserId = payload.from;

  // RECEIVED OFFER

  if (payload.type === "offer") {
    const pc = createPeer(remoteUserId);

    await pc.setRemoteDescription(payload.description);

    const answer = await pc.createAnswer();

    await pc.setLocalDescription(answer);

    await sendSignal(remoteUserId, {
      type: "answer",
      description: pc.localDescription.toJSON()
    });

    await processPendingCandidates(remoteUserId, pc);

    console.log("Answer sent to:", remoteUserId);
  }

  // RECEIVED ANSWER

  else if (payload.type === "answer") {
    const pc = peers.get(remoteUserId);

    if (!pc) return;

    if (pc.signalingState !== "have-local-offer") {
      return;
    }

    await pc.setRemoteDescription(payload.description);

    await processPendingCandidates(remoteUserId, pc);

    console.log("Answer received from:", remoteUserId);
  }

  // RECEIVED ICE CANDIDATE

  else if (payload.type === "candidate") {
    const pc = peers.get(remoteUserId);

    if (!pc) return;

    const candidate = new RTCIceCandidate(payload.candidate);

    if (!pc.remoteDescription) {
      if (!pendingCandidates.has(remoteUserId)) {
        pendingCandidates.set(remoteUserId, []);
      }

      pendingCandidates.get(remoteUserId).push(candidate);
    } else {
      await pc.addIceCandidate(candidate);
    }
  }
}

// ========================================
// 13. SUPABASE REALTIME CONNECTION
// ========================================

async function connectRealtime() {
  updateStatus("Connecting to meeting...");

  channel = supabase.channel(
    `meeting:${meetingId}`,
    {
      config: {
        private: true,
        presence: {
          key: currentUser.id
        }
      }
    }
  );

  // Listen for WebRTC signaling.

  channel.on(
    "broadcast",
    { event: "signal" },
    async ({ payload }) => {
      try {
        await handleSignal(payload);
      } catch (error) {
        console.error("Signaling error:", error);
      }
    }
  );

  // Detect participants.

  channel.on(
    "presence",
    { event: "sync" },
    async () => {
      const members = channel.presenceState();

      console.log("Meeting participants:", members);

      for (const userId of Object.keys(members)) {
        if (
          userId === currentUser.id ||
          peers.has(userId)
        ) {
          continue;
        }

        // The lexicographically smaller user ID
        // is responsible for creating the offer.

        if (currentUser.id.localeCompare(userId) < 0) {
          try {
            await startOffer(userId);
          } catch (error) {
            console.error("Offer creation error:", error);
          }
        }
      }
    }
  );

  // Wait for private channel subscription.

  const result = await new Promise(resolve => {
    channel.subscribe(status => {
      console.log("Realtime status:", status);

      if (status === "SUBSCRIBED") {
        resolve("SUBSCRIBED");
      }

      if (
        status === "CHANNEL_ERROR" ||
        status === "TIMED_OUT" ||
        status === "CLOSED"
      ) {
        resolve(status);
      }
    });
  });

  if (result !== "SUBSCRIBED") {
    throw new Error(
      "Could not connect to the private meeting channel: " + result
    );
  }

  await channel.track({
    user_id: currentUser.id,
    joined_at: new Date().toISOString()
  });

  updateStatus("Connected to meeting");

  console.log("Joined Realtime channel:", meetingId);
}

// ========================================
// 14. MICROPHONE CONTROL
// ========================================

micButton.addEventListener("click", () => {
  if (!localStream) return;

  microphoneEnabled = !microphoneEnabled;

  localStream.getAudioTracks().forEach(track => {
    track.enabled = microphoneEnabled;
  });

  micButton.querySelector(".control-label").textContent =
    microphoneEnabled ? "Microphone" : "Mic Off";

  micButton.style.background =
    microphoneEnabled ? "#30343a" : "#b3261e";
});

// ========================================
// 15. CAMERA CONTROL
// ========================================

cameraButton.addEventListener("click", () => {
  if (!localStream) return;

  cameraEnabled = !cameraEnabled;

  localStream.getVideoTracks().forEach(track => {
    track.enabled = cameraEnabled;
  });

  cameraButton.querySelector(".control-label").textContent =
    cameraEnabled ? "Camera" : "Camera Off";

  cameraButton.style.background =
    cameraEnabled ? "#30343a" : "#b3261e";
});

// ========================================
// 16. SCREEN SHARING
// ========================================

async function stopScreenSharing() {
  if (!screenStream) return;

  screenStream.getTracks().forEach(track => track.stop());

  screenStream = null;

  const cameraTrack = localStream.getVideoTracks()[0];

  for (const pc of peers.values()) {
    const sender = pc.getSenders().find(
      item => item.track?.kind === "video"
    );

    if (sender) {
      await sender.replaceTrack(cameraTrack);
    }
  }

  const localCard = videoGrid.querySelector(
    `[data-user-id="${CSS.escape(currentUser.id)}"]`
  );

  if (localCard) {
    localCard.querySelector("video").srcObject = localStream;
  }

  screenButton.querySelector(".control-label").textContent =
    "Present";

  screenButton.style.background = "#30343a";
}

screenButton.addEventListener("click", async () => {
  try {
    if (screenStream) {
      await stopScreenSharing();
      return;
    }

    screenStream = await navigator.mediaDevices.getDisplayMedia({
      video: {
        frameRate: { ideal: 30 }
      },
      audio: false
    });

    const screenTrack = screenStream.getVideoTracks()[0];

    for (const pc of peers.values()) {
      const sender = pc.getSenders().find(
        item => item.track?.kind === "video"
      );

      if (sender) {
        await sender.replaceTrack(screenTrack);
      }
    }

    const localCard = videoGrid.querySelector(
      `[data-user-id="${CSS.escape(currentUser.id)}"]`
    );

    if (localCard) {
      localCard.querySelector("video").srcObject = screenStream;
    }

    screenButton.querySelector(".control-label").textContent =
      "Stop Sharing";

    screenButton.style.background = "#b3261e";

    screenTrack.addEventListener("ended", () => {
      stopScreenSharing().catch(console.error);
    });

  } catch (error) {
    console.error("Screen sharing error:", error);
  }
});

// ========================================
// 17. LEAVE MEETING
// ========================================

async function leaveMeeting() {
  if (leaving) return;

  leaving = true;

  updateStatus("Leaving meeting...");

  if (screenStream) {
    screenStream.getTracks().forEach(track => track.stop());
    screenStream = null;
  }

  for (const pc of peers.values()) {
    pc.close();
  }

  peers.clear();
  pendingCandidates.clear();

  if (localStream) {
    localStream.getTracks().forEach(track => track.stop());
    localStream = null;
  }

  if (channel) {
    await supabase.removeChannel(channel);
    channel = null;
  }

  videoGrid.innerHTML = "";

  micButton.disabled = true;
  cameraButton.disabled = true;
  screenButton.disabled = true;
  leaveButton.disabled = true;

  updateStatus("You left the meeting");

  location.href = "dashboard.html";
}

leaveButton.addEventListener("click", leaveMeeting);

// ========================================
// 18. INITIALIZE MEETING
// ========================================

async function initializeMeeting() {
  try {
    if (!meetingId) {
      throw new Error("Meeting ID is missing from the URL.");
    }

    if (!navigator.mediaDevices?.getUserMedia) {
      throw new Error(
        "Camera access requires HTTPS or localhost."
      );
    }

    // Verify logged-in user.

    const {
      data: authData,
      error: authError
    } = await supabase.auth.getUser();

    if (authError || !authData.user) {
      location.href = "index.html";
      return;
    }

    currentUser = authData.user;

    // Verify approved meeting membership.

    const {
      data: membership,
      error: membershipError
    } = await supabase
      .from("meeting_participants")
      .select("status")
      .eq("meeting_id", meetingId)
      .eq("user_id", currentUser.id)
      .maybeSingle();

    if (membershipError) {
      throw membershipError;
    }

    if (!membership || membership.status !== "approved") {
      throw new Error(
        "You have not been admitted to this meeting."
      );
    }

    // Start local devices first.

    await startCamera();

    // Connect to Supabase signaling.

    await connectRealtime();

  } catch (error) {
    console.error("Meeting initialization error:", error);

    updateStatus(error.message || "Could not join meeting");

    alert(error.message || "Could not join meeting");
  }
}

// ========================================
// 19. START
// ========================================

initializeMeeting();

