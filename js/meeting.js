
import { supabase } from "./supabase.js";

// ========================================
// 1. ELEMENTS
// ========================================

const $ = (id) => document.getElementById(id);

const videoGrid = $("videoGrid");
const statusText = $("connectionStatus");

const micButton = $("micButton");
const cameraButton = $("cameraButton");
const screenButton = $("screenButton");
const leaveButton = $("leaveButton");

const meetingId = new URLSearchParams(location.search).get("id");

// ========================================
// 2. WEBRTC CONFIGURATION
// ========================================

const rtcConfig = {
  iceServers: [
    {
      urls: "stun:stun.l.google.com:19302"
    },
    {
      urls: "stun:stun1.l.google.com:19302"
    }
  ],

  bundlePolicy: "max-bundle",
  rtcpMuxPolicy: "require",
  iceCandidatePoolSize: 10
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
  $("waitingMessage")?.remove();
}

function sendSignal(target, data) {
  if (!channel || !currentUser) {
    return Promise.resolve();
  }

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

function isValidRemoteUser(userId) {
  return (
    typeof userId === "string" &&
    userId.length > 0 &&
    userId !== currentUser?.id
  );
}

// ========================================
// 5. VIDEO TILE
// ========================================

function createVideoCard(userId, label) {
  const card = document.createElement("div");

  card.className = "participant-tile";
  card.dataset.userId = userId;

  card.style.cssText = `
    position:relative;
    min-width:0;
    min-height:0;
    background:#202328;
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
    background:#202328;
  `;

  const name = document.createElement("div");

  name.textContent = label;

  name.style.cssText = `
    position:absolute;
    bottom:12px;
    left:12px;
    background:rgba(0,0,0,.7);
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

  for (const constraints of qualityOptions) {
    try {
      localStream =
        await navigator.mediaDevices.getUserMedia(constraints);

      break;

    } catch (error) {
      console.warn(
        "Camera quality attempt failed:",
        error
      );
    }
  }

  if (!localStream) {
    throw new Error(
      "Could not access your camera or microphone. Check browser permissions."
    );
  }

  const local = createVideoCard(
    currentUser.id,
    "You"
  );

  local.video.muted = true;
  local.video.srcObject = localStream;

  local.video.play().catch(console.warn);

  removeWaitingMessage();

  const videoTrack = localStream.getVideoTracks()[0];

  if (videoTrack) {
    const settings = videoTrack.getSettings();

    console.log(
      "Camera resolution:",
      settings.width,
      "x",
      settings.height
    );

    console.log(
      "Camera FPS:",
      settings.frameRate
    );

    console.log(
      "Camera device:",
      settings.deviceId
    );
  }

  console.log(
    "Microphone tracks:",
    localStream.getAudioTracks().length
  );

  updateStatus("Camera and microphone ready");
}

// ========================================
// 7. VIDEO BITRATE CONFIGURATION
// ========================================

async function configureSender(sender) {
  if (!sender.track) return;

  try {
    const parameters = sender.getParameters();

    if (!parameters.encodings || !parameters.encodings.length) {
      parameters.encodings = [{}];
    }

    if (sender.track.kind === "video") {
      const settings = sender.track.getSettings();

      const width = settings.width || 1920;

      let maxBitrate = 5500000;

      if (width >= 3840) {
        maxBitrate = 12000000;
      } else if (width >= 1920) {
        maxBitrate = 5500000;
      } else {
        maxBitrate = 2500000;
      }

      parameters.encodings[0].maxBitrate = maxBitrate;

      parameters.degradationPreference = "balanced";

      sender.track.contentHint = "motion";

      console.log(
        "Video bitrate limit:",
        Math.round(maxBitrate / 1000000),
        "Mbps"
      );

    } else if (sender.track.kind === "audio") {
      parameters.encodings[0].maxBitrate = 128000;
    }

    await sender.setParameters(parameters);

  } catch (error) {
    console.warn(
      "Could not configure sender:",
      error
    );
  }
}

// ========================================
// 8. REMOTE VIDEO
// ========================================

function showRemoteVideo(userId, stream) {
  let entry = remoteCards.get(userId);

  if (!entry) {
    entry = createVideoCard(
      userId,
      "Participant"
    );

    remoteCards.set(userId, entry);
  }

  if (entry.video.srcObject !== stream) {
    entry.video.srcObject = stream;
  }

  removeWaitingMessage();

  entry.video.play().catch(error => {
    console.warn(
      "Remote video playback:",
      error
    );
  });
}

// ========================================
// 9. PROCESS PENDING ICE CANDIDATES
// ========================================

async function processPendingCandidates(userId, pc) {
  const candidates =
    pendingCandidates.get(userId) || [];

  pendingCandidates.set(userId, []);

  for (const candidate of candidates) {
    try {
      await pc.addIceCandidate(candidate);

    } catch (error) {
      if (!pc.ignoreOffer) {
        console.error(
          "ICE candidate error:",
          error
        );
      }
    }
  }
}

// ========================================
// 10. CREATE PEER CONNECTION
// ========================================

function createPeer(remoteUserId) {
  if (peers.has(remoteUserId)) {
    return peers.get(remoteUserId);
  }

  const pc = new RTCPeerConnection(rtcConfig);

  const remoteStream = new MediaStream();

  // Perfect negotiation state.

  pc.makingOffer = false;

  pc.ignoreOffer = false;

  pc.isSettingRemoteAnswerPending = false;

  // The participant with the larger ID is polite.
  // This helps resolve simultaneous offers.

  pc.polite =
    currentUser.id.localeCompare(remoteUserId) > 0;

  pc.recoveryTimer = null;

  // Add local tracks.

  localStream.getTracks().forEach(track => {
    const sender = pc.addTrack(
      track,
      localStream
    );

    configureSender(sender);
  });

  // Receive remote tracks.

  pc.ontrack = event => {
    if (event.streams && event.streams[0]) {
      showRemoteVideo(
        remoteUserId,
        event.streams[0]
      );

    } else {
      if (!remoteStream.getTracks().some(
        track => track.id === event.track.id
      )) {
        remoteStream.addTrack(event.track);
      }

      showRemoteVideo(
        remoteUserId,
        remoteStream
      );
    }
  };

  // Send ICE candidates.

  pc.onicecandidate = event => {
    if (!event.candidate) return;

    sendSignal(remoteUserId, {
      type: "candidate",
      candidate: event.candidate.toJSON()
    }).catch(error => {
      console.error(
        "ICE signaling error:",
        error
      );
    });
  };

  // Monitor peer connection.

  pc.onconnectionstatechange = () => {
    console.log(
      "Connection with",
      remoteUserId,
      ":",
      pc.connectionState
    );

    if (pc.connectionState === "connected") {
      clearTimeout(pc.recoveryTimer);

      updateStatus("Meeting connected");
    }

    if (pc.connectionState === "disconnected") {
      updateStatus("Reconnecting participant...");

      clearTimeout(pc.recoveryTimer);

      pc.recoveryTimer = setTimeout(() => {
        if (pc.connectionState === "disconnected") {
          restartPeerConnection(remoteUserId);
        }
      }, 5000);
    }

    if (pc.connectionState === "failed") {
      restartPeerConnection(remoteUserId);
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
// 11. REMOVE REMOTE PARTICIPANT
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
    clearTimeout(pc.recoveryTimer);

    if (pc.connectionState !== "closed") {
      pc.close();
    }

    peers.delete(userId);
  }

  pendingCandidates.delete(userId);
}

// ========================================
// 12. CREATE AND SEND OFFER
// ========================================

async function startOffer(remoteUserId, iceRestart = false) {
  const pc = createPeer(remoteUserId);

  if (
    pc.signalingState !== "stable" ||
    pc.makingOffer
  ) {
    return;
  }

  try {
    pc.makingOffer = true;

    const offer = await pc.createOffer({
      iceRestart
    });

    await pc.setLocalDescription(offer);

    await sendSignal(remoteUserId, {
      type: "offer",
      description: pc.localDescription.toJSON()
    });

    console.log(
      iceRestart ? "ICE restart offer sent:" : "Offer sent:",
      remoteUserId
    );

  } catch (error) {
    console.error(
      "Offer creation error:",
      error
    );

  } finally {
    pc.makingOffer = false;
  }
}

// ========================================
// 13. CONNECTION RECOVERY
// ========================================

async function restartPeerConnection(remoteUserId) {
  const pc = peers.get(remoteUserId);

  if (!pc || pc.connectionState === "closed") {
    return;
  }

  // Only the designated offerer restarts ICE.

  if (currentUser.id.localeCompare(remoteUserId) >= 0) {
    console.log(
      "Waiting for the other participant to recover ICE."
    );

    return;
  }

  if (pc.restartingIce) return;

  pc.restartingIce = true;

  try {
    console.log(
      "Attempting ICE restart with:",
      remoteUserId
    );

    await startOffer(
      remoteUserId,
      true
    );

  } catch (error) {
    console.error(
      "ICE restart error:",
      error
    );

  } finally {
    pc.restartingIce = false;
  }
}

// ========================================
// 14. RECEIVE WEBRTC SIGNALS
// ========================================

async function handleSignal(payload) {
  if (
    !payload ||
    !isValidRemoteUser(payload.from) ||
    payload.to !== currentUser.id
  ) {
    return;
  }

  const remoteUserId = payload.from;

  // OFFER

  if (payload.type === "offer") {
    const pc = createPeer(remoteUserId);

    const offerCollision =
      pc.makingOffer ||
      (
        pc.signalingState !== "stable" &&
        !pc.isSettingRemoteAnswerPending
      );

    pc.ignoreOffer =
      !pc.polite && offerCollision;

    if (pc.ignoreOffer) {
      console.log(
        "Ignoring conflicting offer from:",
        remoteUserId
      );

      return;
    }

    if (offerCollision) {
      await pc.setLocalDescription({
        type: "rollback"
      });
    }

    await pc.setRemoteDescription(
      payload.description
    );

    await processPendingCandidates(
      remoteUserId,
      pc
    );

    const answer = await pc.createAnswer();

    await pc.setLocalDescription(answer);

    await sendSignal(remoteUserId, {
      type: "answer",
      description: pc.localDescription.toJSON()
    });

    console.log(
      "Answer sent to:",
      remoteUserId
    );
  }

  // ANSWER

  else if (payload.type === "answer") {
    const pc = peers.get(remoteUserId);

    if (!pc) return;

    if (pc.signalingState !== "have-local-offer") {
      return;
    }

    pc.isSettingRemoteAnswerPending = true;

    try {
      await pc.setRemoteDescription(
        payload.description
      );

      await processPendingCandidates(
        remoteUserId,
        pc
      );

    } finally {
      pc.isSettingRemoteAnswerPending = false;
    }

    console.log(
      "Answer received from:",
      remoteUserId
    );
  }

  // ICE CANDIDATE

  else if (payload.type === "candidate") {
    // Create peer if candidate arrives before offer.
    const pc = createPeer(remoteUserId);

    const candidate = new RTCIceCandidate(
      payload.candidate
    );

    if (!pc.remoteDescription) {
      if (!pendingCandidates.has(remoteUserId)) {
        pendingCandidates.set(
          remoteUserId,
          []
        );
      }

      pendingCandidates.get(remoteUserId).push(
        candidate
      );

    } else {
      try {
        await pc.addIceCandidate(candidate);

      } catch (error) {
        if (!pc.ignoreOffer) {
          throw error;
        }
      }
    }
  }
}

// ========================================
// 15. SUPABASE REALTIME CONNECTION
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

  // Listen for WebRTC signals.

  channel.on(
    "broadcast",
    { event: "signal" },
    async ({ payload }) => {
      try {
        await handleSignal(payload);

      } catch (error) {
        console.error(
          "Signaling error:",
          error
        );
      }
    }
  );

  // Detect participants.

  channel.on(
    "presence",
    { event: "sync" },
    async () => {
      const members = channel.presenceState();

      console.log(
        "Meeting participants:",
        members
      );

      for (const userId of Object.keys(members)) {
        if (
          userId === currentUser.id ||
          peers.has(userId)
        ) {
          continue;
        }

        // One participant creates the offer.

        if (currentUser.id.localeCompare(userId) < 0) {
          await startOffer(userId);
        }
      }
    }
  );

  // Wait for successful private subscription.
  // Temporary errors do not immediately end initialization.

  await new Promise((resolve, reject) => {
    let finished = false;

    const timeout = setTimeout(() => {
      if (finished) return;

      finished = true;

      reject(
        new Error(
          "Realtime connection timed out. Check your Supabase private-channel authorization."
        )
      );
    }, 30000);

    channel.subscribe(status => {
      console.log(
        "Realtime status:",
        status
      );

      if (
        status === "SUBSCRIBED" &&
        !finished
      ) {
        finished = true;

        clearTimeout(timeout);

        resolve();
      }

      if (
        status === "CHANNEL_ERROR" ||
        status === "TIMED_OUT" ||
        status === "CLOSED"
      ) {
        console.warn(
          "Realtime connection issue. Waiting for subscription recovery:",
          status
        );
      }
    });
  });

  // Announce presence after subscription.

  const presenceResult = await channel.track({
    user_id: currentUser.id,
    joined_at: new Date().toISOString()
  });

  if (presenceResult !== "ok") {
    throw new Error(
      "Could not announce meeting presence: " +
      presenceResult
    );
  }

  updateStatus("Connected to meeting");

  console.log(
    "Successfully joined private meeting channel:",
    meetingId
  );
}

// ========================================
// 16. MICROPHONE CONTROL
// ========================================

micButton?.addEventListener("click", () => {
  if (!localStream) return;

  microphoneEnabled = !microphoneEnabled;

  localStream.getAudioTracks().forEach(track => {
    track.enabled = microphoneEnabled;
  });

  const label = micButton.querySelector(".control-label");

  if (label) {
    label.textContent = microphoneEnabled
      ? "Microphone"
      : "Mic Off";
  }

  micButton.style.background =
    microphoneEnabled ? "#30343a" : "#b3261e";
});

// ========================================
// 17. CAMERA CONTROL
// ========================================

cameraButton?.addEventListener("click", () => {
  if (!localStream) return;

  cameraEnabled = !cameraEnabled;

  localStream.getVideoTracks().forEach(track => {
    track.enabled = cameraEnabled;
  });

  const label = cameraButton.querySelector(".control-label");

  if (label) {
    label.textContent = cameraEnabled
      ? "Camera"
      : "Camera Off";
  }

  cameraButton.style.background =
    cameraEnabled ? "#30343a" : "#b3261e";
});

// ========================================
// 18. SCREEN SHARING
// ========================================

async function stopScreenSharing() {
  if (!screenStream) return;

  screenStream.getTracks().forEach(track => {
    track.stop();
  });

  screenStream = null;

  const cameraTrack = localStream?.getVideoTracks()[0];

  for (const pc of peers.values()) {
    const sender = pc.getSenders().find(
      item => item.track?.kind === "video"
    );

    if (sender && cameraTrack) {
      await sender.replaceTrack(cameraTrack);

      await configureSender(sender);
    }
  }

  const localCard = videoGrid.querySelector(
    `[data-user-id="${CSS.escape(currentUser.id)}"]`
  );

  if (localCard) {
    localCard.querySelector("video").srcObject = localStream;
  }

  const label = screenButton.querySelector(".control-label");

  if (label) {
    label.textContent = "Present";
  }

  screenButton.style.background = "#30343a";
}

screenButton?.addEventListener("click", async () => {
  try {
    if (screenStream) {
      await stopScreenSharing();

      return;
    }

    screenStream =
      await navigator.mediaDevices.getDisplayMedia({
        video: {
          frameRate: {
            ideal: 30,
            max: 30
          }
        },
        audio: false
      });

    const screenTrack = screenStream.getVideoTracks()[0];

    screenTrack.contentHint = "detail";

    for (const pc of peers.values()) {
      const sender = pc.getSenders().find(
        item => item.track?.kind === "video"
      );

      if (sender) {
        await sender.replaceTrack(screenTrack);

        await configureSender(sender);
      }
    }

    const localCard = videoGrid.querySelector(
      `[data-user-id="${CSS.escape(currentUser.id)}"]`
    );

    if (localCard) {
      localCard.querySelector("video").srcObject = screenStream;
    }

    const label = screenButton.querySelector(".control-label");

    if (label) {
      label.textContent = "Stop Sharing";
    }

    screenButton.style.background = "#b3261e";

    screenTrack.addEventListener("ended", () => {
      stopScreenSharing().catch(console.error);
    });

  } catch (error) {
    console.error(
      "Screen sharing error:",
      error
    );

    if (screenStream) {
      await stopScreenSharing();
    }
  }
});

// ========================================
// 19. LEAVE MEETING
// ========================================

async function leaveMeeting() {
  if (leaving) return;

  leaving = true;

  updateStatus("Leaving meeting...");

  if (screenStream) {
    screenStream.getTracks().forEach(track => {
      track.stop();
    });

    screenStream = null;
  }

  for (const pc of peers.values()) {
    clearTimeout(pc.recoveryTimer);

    pc.close();
  }

  peers.clear();

  remoteCards.clear();

  pendingCandidates.clear();

  if (localStream) {
    localStream.getTracks().forEach(track => {
      track.stop();
    });

    localStream = null;
  }

  if (channel) {
    await supabase.removeChannel(channel);

    channel = null;
  }

  if (videoGrid) {
    videoGrid.innerHTML = "";
  }

  if (micButton) micButton.disabled = true;
  if (cameraButton) cameraButton.disabled = true;
  if (screenButton) screenButton.disabled = true;
  if (leaveButton) leaveButton.disabled = true;

  updateStatus("You left the meeting");

  location.href = "dashboard.html";
}

leaveButton?.addEventListener(
  "click",
  leaveMeeting
);

// ========================================
// 20. INITIALIZE MEETING
// ========================================

async function initializeMeeting() {
  try {
    if (!meetingId) {
      throw new Error(
        "Meeting ID is missing from the URL."
      );
    }

    if (!videoGrid) {
      throw new Error(
        "Meeting video grid was not found in meeting.html."
      );
    }

    if (!navigator.mediaDevices?.getUserMedia) {
      throw new Error(
        "Camera access requires HTTPS or localhost."
      );
    }

    // Verify authentication.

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

    if (
      !membership ||
      membership.status !== "approved"
    ) {
      throw new Error(
        "You have not been admitted to this meeting."
      );
    }

    // Start camera and microphone.

    await startCamera();

    // Connect private Supabase signaling.

    await connectRealtime();

    console.log(
      "PingMeet meeting initialized successfully."
    );

  } catch (error) {
    console.error(
      "Meeting initialization error:",
      error
    );

    updateStatus(
      error.message || "Could not join meeting"
    );

    alert(
      error.message || "Could not join meeting"
    );
  }
}

// ========================================
// 21. START
// ========================================

initializeMeeting();
