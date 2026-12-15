
import { supabase } from "./supabase.js";

// =====================================================
// PINGMEET - WEBRTC MEETING ROOM
// =====================================================

// URL: meeting-room.html?id=SUPABASE_MEETING_UUID

const params = new URLSearchParams(window.location.search);
const meetingId = params.get("id");

// DOM helper
const $ = (id) => document.getElementById(id);

// Main elements
const videoGrid = $("videoGrid");
const waitingMessage = $("waitingMessage");
const connectionStatus = $("connectionStatus");
const connectionDot = $("connectionDot");

const meetingTitle = $("meetingTitle");
const meetingCode = $("meetingCode");
const participantCount = $("participantCount");
const sidebarParticipantCount = $("sidebarParticipantCount");
const meetingDuration = $("meetingDuration");

const participantList = $("participantList");
const participantsPanel = $("participantsPanel");

const micButton = $("micButton");
const cameraButton = $("cameraButton");
const screenButton = $("screenButton");
const leaveButton = $("leaveButton");

const galleryViewButton = $("galleryViewButton");
const speakerViewButton = $("speakerViewButton");

const meetingInfoModal = $("meetingInfoModal");
const chatPanel = $("chatPanel");

// =====================================================
// STATE
// =====================================================

let currentUser = null;
let meeting = null;

let localStream = null;
let screenStream = null;

let realtimeChannel = null;

let connected = false;
let microphoneEnabled = true;
let cameraEnabled = true;
let sharingScreen = false;

let meetingStartTime = null;
let durationInterval = null;

let currentView = "gallery";

const peers = new Map();
const remoteCards = new Map();
const pendingCandidates = new Map();
const participantNames = new Map();

// =====================================================
// WEBRTC CONFIGURATION
// =====================================================

const rtcConfiguration = {
  iceServers: [
    {
      urls: [
        "stun:stun.l.google.com:19302",
        "stun:stun1.l.google.com:19302"
      ]
    },
    {
      urls: "stun:stun2.l.google.com:19302"
    }
  ],
  bundlePolicy: "max-bundle",
  rtcpMuxPolicy: "require",
  iceCandidatePoolSize: 10
};

// =====================================================
// GENERAL HELPERS
// =====================================================

function setConnectionStatus(message, state = "connecting") {
  if (connectionStatus) {
    connectionStatus.textContent = message;
  }

  if (connectionDot) {
    connectionDot.classList.remove("connected", "error");

    if (state === "connected") {
      connectionDot.classList.add("connected");
    }

    if (state === "error") {
      connectionDot.classList.add("error");
    }
  }
}

function showWaitingMessage(title, description) {
  if (!waitingMessage) return;

  waitingMessage.hidden = false;

  const heading = waitingMessage.querySelector("h2");
  const paragraph = waitingMessage.querySelector("p");

  if (heading) heading.textContent = title;
  if (paragraph) paragraph.textContent = description;
}

function hideWaitingMessage() {
  if (waitingMessage) {
    waitingMessage.hidden = true;
  }
}

function escapeHTML(value) {
  return String(value ?? "").replace(/[&<>"']/g, (character) => {
    const replacements = {
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      '"': "&quot;",
      "'": "&#039;"
    };

    return replacements[character];
  });
}

function getParticipantName(user) {
  return (
    user?.user_metadata?.full_name ||
    user?.user_metadata?.name ||
    user?.email?.split("@")[0] ||
    "Participant"
  );
}

// =====================================================
// AUTHENTICATION
// =====================================================

async function checkAuthentication() {
  const { data, error } = await supabase.auth.getUser();

  if (error || !data.user) {
    window.location.href = "index.html";
    return false;
  }

  currentUser = data.user;

  participantNames.set(
    currentUser.id,
    getParticipantName(currentUser)
  );

  return true;
}

// =====================================================
// LOAD MEETING INFORMATION
// =====================================================

async function loadMeetingInformation() {
  if (!meetingId) {
    alert("Meeting ID is missing.");
    window.location.href = "dashboard.html";
    return false;
  }

  const { data: meetingData, error } = await supabase
    .from("meetings")
    .select("id, title, meeting_code, host_id, status")
    .eq("id", meetingId)
    .maybeSingle();

  if (error) {
    console.warn("Meeting information could not be loaded:", error.message);
  }

  if (meetingData) {
    meeting = meetingData;

    if (meeting.status === "completed") {
      alert("This meeting has already ended.");
      window.location.href = "dashboard.html";
      return false;
    }

    meetingTitle.textContent = meeting.title || "Video Meeting";

    const code = meeting.meeting_code ?? "Unavailable";

    meetingCode.textContent = `Meeting ID: ${code}`;
    $("infoMeetingTitle").textContent = meeting.title || "Video Meeting";
    $("infoMeetingCode").textContent = code;
  } else {
    // The meeting participant check below is still mandatory.
    meetingTitle.textContent = "Video Meeting";
    meetingCode.textContent = "Meeting ID unavailable";
    $("infoMeetingTitle").textContent = "Video Meeting";
    $("infoMeetingCode").textContent = "Unavailable";
  }

  return true;
}

// =====================================================
// VERIFY APPROVED PARTICIPANT
// =====================================================

async function verifyAdmission() {
  const { data, error } = await supabase
    .from("meeting_participants")
    .select("id, status, role")
    .eq("meeting_id", meetingId)
    .eq("user_id", currentUser.id)
    .maybeSingle();

  if (error) {
    console.error("Admission check failed:", error);
    throw new Error("Could not verify your meeting admission.");
  }

  if (!data || data.status !== "approved") {
    alert("You have not been admitted to this meeting.");

    window.location.href =
      `waiting.html?id=${encodeURIComponent(meetingId)}`;

    return false;
  }

  return true;
}

// =====================================================
// CAMERA AND MICROPHONE
// =====================================================

async function startLocalMedia() {
  showWaitingMessage(
    "Starting your camera",
    "Please allow camera and microphone access."
  );

  const constraints = [
    {
      audio: {
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true
      },
      video: {
        width: { ideal: 3840 },
        height: { ideal: 2160 },
        frameRate: { ideal: 30, max: 60 }
      }
    },
    {
      audio: true,
      video: {
        width: { ideal: 1920 },
        height: { ideal: 1080 },
        frameRate: { ideal: 30 }
      }
    },
    {
      audio: true,
      video: true
    }
  ];

  let lastError = null;

  for (const constraint of constraints) {
    try {
      localStream = await navigator.mediaDevices.getUserMedia(
        constraint
      );

      break;
    } catch (error) {
      lastError = error;
      console.warn("Camera configuration failed:", error.message);
    }
  }

  if (!localStream) {
    throw lastError || new Error("Could not access your camera or microphone.");
  }

  const audioTracks = localStream.getAudioTracks();
  const videoTracks = localStream.getVideoTracks();

  microphoneEnabled = audioTracks.length > 0 && audioTracks[0].enabled;
  cameraEnabled = videoTracks.length > 0 && videoTracks[0].enabled;

  createLocalVideoCard();

  updateControlButtons();

  console.log("Local camera tracks:", videoTracks.length);
  console.log("Local microphone tracks:", audioTracks.length);

  if (videoTracks[0]) {
    const settings = videoTracks[0].getSettings();

    console.log(
      "Camera resolution:",
      settings.width,
      "x",
      settings.height
    );
  }

  hideWaitingMessage();
}

// =====================================================
// VIDEO TILE CREATION
// =====================================================

function createVideoCard(userId, name, isLocal = false) {
  const card = document.createElement("div");

  card.className = "video-card";
  card.dataset.userId = userId;

  const video = document.createElement("video");

  video.autoplay = true;
  video.playsInline = true;
  video.muted = isLocal;

  const nameLabel = document.createElement("div");

  nameLabel.className = "video-name";
  nameLabel.textContent = isLocal ? `${name} (You)` : name;

  card.appendChild(video);
  card.appendChild(nameLabel);

  videoGrid.appendChild(card);

  return { card, video, nameLabel };
}

function createLocalVideoCard() {
  const existing = videoGrid.querySelector(
    `[data-user-id="${CSS.escape(currentUser.id)}"]`
  );

  if (existing) return;

  const name = getParticipantName(currentUser);

  const elements = createVideoCard(
    currentUser.id,
    name,
    true
  );

  elements.video.srcObject = localStream;

  elements.video.play().catch(() => {});

  remoteCards.set(currentUser.id, elements);

  updateParticipantDisplay();
}

function createRemoteVideoCard(userId, stream) {
  let elements = remoteCards.get(userId);

  if (!elements) {
    const name = participantNames.get(userId) || "Participant";

    elements = createVideoCard(userId, name, false);

    remoteCards.set(userId, elements);
  }

  elements.video.srcObject = stream;

  elements.video.play().catch((error) => {
    console.warn("Remote video playback:", error.message);
  });

  hideWaitingMessage();
  updateParticipantDisplay();
}

function removeRemoteVideoCard(userId) {
  const elements = remoteCards.get(userId);

  if (elements) {
    elements.card.remove();
    remoteCards.delete(userId);
  }

  updateParticipantDisplay();
}

// =====================================================
// PARTICIPANT DISPLAY
// =====================================================

function updateParticipantDisplay() {
  const count = remoteCards.size;

  if (participantCount) {
    participantCount.textContent =
      `${count} ${count === 1 ? "participant" : "participants"}`;
  }

  if (sidebarParticipantCount) {
    sidebarParticipantCount.textContent =
      `${count} ${count === 1 ? "person" : "people"}`;
  }

  if (!participantList) return;

  participantList.innerHTML = "";

  for (const [userId, elements] of remoteCards.entries()) {
    const item = document.createElement("div");

    item.className = "participant-item";

    const name = document.createElement("span");

    name.textContent =
      participantNames.get(userId) ||
      (userId === currentUser.id
        ? `${getParticipantName(currentUser)} (You)`
        : "Participant");

    item.appendChild(name);

    const status = document.createElement("span");
    status.className = "participant-status";
    status.textContent = "In meeting";

    item.appendChild(status);

    participantList.appendChild(item);
  }

  if (count === 0) {
    participantList.innerHTML =
      '<div class="empty-participants">No participants yet.</div>';
  }
}

// =====================================================
// WEBRTC PEER CONNECTION
// =====================================================

function createPeerConnection(peerId) {
  if (peers.has(peerId)) {
    return peers.get(peerId);
  }

  const pc = new RTCPeerConnection(rtcConfiguration);

  peers.set(peerId, pc);

  // Add local camera and microphone tracks.
  if (localStream) {
    localStream.getTracks().forEach((track) => {
      pc.addTrack(track, localStream);
    });
  }

  // Send ICE candidates to the other participant.
  pc.onicecandidate = async (event) => {
    if (!event.candidate) return;

    await sendSignal(peerId, "candidate", {
      candidate: event.candidate.toJSON()
    });
  };

  // Receive remote audio and video.
  pc.ontrack = (event) => {
    const stream =
      event.streams?.[0] ||
      new MediaStream([event.track]);

    createRemoteVideoCard(peerId, stream);
  };

  pc.onconnectionstatechange = () => {
    console.log(
      "Peer connection:",
      peerId,
      pc.connectionState
    );

    if (pc.connectionState === "connected") {
      updateConnectionIndicator();
    }

    if (
      pc.connectionState === "failed" ||
      pc.connectionState === "closed"
    ) {
      if (pc.connectionState === "failed") {
        console.warn("Peer connection failed:", peerId);
      }

      removeRemoteVideoCard(peerId);
    }

    if (pc.connectionState === "disconnected") {
      console.warn("Participant disconnected:", peerId);
    }
  };

  pc.oniceconnectionstatechange = () => {
    console.log(
      "ICE state:",
      peerId,
      pc.iceConnectionState
    );
  };

  return pc;
}

// =====================================================
// SUPABASE SIGNALING
// =====================================================

async function sendSignal(peerId, type, data) {
  if (!realtimeChannel) return;

  const payload = {
    from: currentUser.id,
    to: peerId,
    type,
    data
  };

  const result = await realtimeChannel.send({
    type: "broadcast",
    event: "signal",
    payload
  });

  if (result !== "ok") {
    console.warn("Signal send result:", result);
  }
}

// =====================================================
// START WEBRTC OFFER
// =====================================================

async function startOffer(peerId) {
  try {
    const pc = createPeerConnection(peerId);

    // Only the lexicographically smaller user ID creates the offer.
    if (currentUser.id >= peerId) return;

    if (pc.signalingState !== "stable") return;

    const offer = await pc.createOffer();

    await pc.setLocalDescription(offer);

    await sendSignal(peerId, "offer", {
      description: pc.localDescription
    });

    console.log("Offer sent to:", peerId);

  } catch (error) {
    console.error("Could not create WebRTC offer:", error);
  }
}

// =====================================================
// PROCESS PENDING ICE CANDIDATES
// =====================================================

async function processPendingCandidates(peerId, pc) {
  const candidates = pendingCandidates.get(peerId) || [];

  for (const candidate of candidates) {
    try {
      await pc.addIceCandidate(
        new RTCIceCandidate(candidate)
      );
    } catch (error) {
      console.warn("Pending ICE candidate failed:", error);
    }
  }

  pendingCandidates.delete(peerId);
}

// =====================================================
// RECEIVE SIGNALS
// =====================================================

async function handleSignal(payload) {
  if (!payload) return;

  const { from, to, type, data } = payload;

  if (!from || !type || from === currentUser.id) return;

  if (to && to !== currentUser.id) return;

  try {
    const pc = createPeerConnection(from);

    // RECEIVE OFFER
    if (type === "offer") {
      if (!data?.description) return;

      await pc.setRemoteDescription(
        new RTCSessionDescription(data.description)
      );

      await processPendingCandidates(from, pc);

      const answer = await pc.createAnswer();

      await pc.setLocalDescription(answer);

      await sendSignal(from, "answer", {
        description: pc.localDescription
      });

      console.log("Answer sent to:", from);
    }

    // RECEIVE ANSWER
    else if (type === "answer") {
      if (!data?.description) return;

      if (pc.signalingState !== "have-local-offer") return;

      await pc.setRemoteDescription(
        new RTCSessionDescription(data.description)
      );

      await processPendingCandidates(from, pc);

      console.log("Answer received from:", from);
    }

    // RECEIVE ICE CANDIDATE
    else if (type === "candidate") {
      if (!data?.candidate) return;

      const candidate = new RTCIceCandidate(data.candidate);

      if (pc.remoteDescription) {
        await pc.addIceCandidate(candidate);
      } else {
        const list = pendingCandidates.get(from) || [];

        list.push(data.candidate);

        pendingCandidates.set(from, list);
      }
    }

  } catch (error) {
    console.error("Signal processing failed:", error);
  }
}

// =====================================================
// CONNECT SUPABASE REALTIME
// =====================================================

async function connectRealtime() {
  showWaitingMessage(
    "Connecting to meeting",
    "Connecting to the secure meeting channel..."
  );

  setConnectionStatus("Connecting...", "connecting");

  realtimeChannel = supabase.channel(
    `meeting:${meetingId}`,
    {
      config: {
        private: true,
        broadcast: {
          self: false,
          ack: true
        },
        presence: {
          key: currentUser.id
        }
      }
    }
  );

  // Listen for WebRTC signals.
  realtimeChannel.on(
    "broadcast",
    { event: "signal" },
    async ({ payload }) => {
      await handleSignal(payload);
    }
  );

  // Detect participants joining and leaving.
  realtimeChannel.on(
    "presence",
    { event: "sync" },
    async () => {
      const state = realtimeChannel.presenceState();

      const activeUsers = Object.keys(state).filter(
        (userId) => userId !== currentUser.id
      );

      console.log("Active participants:", activeUsers);

      for (const userId of activeUsers) {
        const presenceEntries = state[userId] || [];

        const presenceUser = presenceEntries[0];

        if (presenceUser?.name) {
          participantNames.set(userId, presenceUser.name);
        }

        createPeerConnection(userId);

        // One side of each pair initiates the offer.
        if (currentUser.id < userId) {
          await startOffer(userId);
        }
      }

      // Remove peers no longer present.
      for (const peerId of peers.keys()) {
        if (!activeUsers.includes(peerId)) {
          removePeer(peerId);
        }
      }

      updateParticipantDisplay();
      updateConnectionIndicator();
    }
  );

  return new Promise((resolve, reject) => {
    realtimeChannel.subscribe(async (status, error) => {
      console.log("Realtime status:", status);

      if (status === "SUBSCRIBED") {
        try {
          const result = await realtimeChannel.track({
            user_id: currentUser.id,
            name: getParticipantName(currentUser),
            joined_at: new Date().toISOString()
          });

          if (result !== "ok") {
            throw new Error("Could not publish participant presence.");
          }

          connected = true;

          setConnectionStatus("Connected", "connected");

          meetingStartTime = Date.now();
          startMeetingTimer();

          hideWaitingMessage();

          console.log("Successfully joined Realtime channel.");

          resolve(true);

        } catch (trackError) {
          reject(trackError);
        }
      }

      if (status === "CHANNEL_ERROR" || status === "TIMED_OUT") {
        connected = false;

        setConnectionStatus("Connection failed", "error");

        reject(
          error || new Error(
            "Could not connect to the private meeting channel."
          )
        );
      }

      if (status === "CLOSED") {
        connected = false;
        setConnectionStatus("Disconnected", "error");
      }
    });
  });
}

// =====================================================
// REMOVE PEER
// =====================================================

function removePeer(peerId) {
  const pc = peers.get(peerId);

  if (pc) {
    pc.close();
    peers.delete(peerId);
  }

  pendingCandidates.delete(peerId);

  removeRemoteVideoCard(peerId);
}

// =====================================================
// CONNECTION STATUS
// =====================================================

function updateConnectionIndicator() {
  const connectedPeers = [...peers.values()].filter(
    (pc) => pc.connectionState === "connected"
  ).length;

  if (connectedPeers > 0 || peers.size === 0) {
    setConnectionStatus("Connected", "connected");
  } else {
    setConnectionStatus("Connecting...", "connecting");
  }
}

// =====================================================
// MICROPHONE CONTROL
// =====================================================

function toggleMicrophone() {
  if (!localStream) return;

  const tracks = localStream.getAudioTracks();

  if (!tracks.length) {
    alert("No microphone was found.");
    return;
  }

  microphoneEnabled = !microphoneEnabled;

  tracks.forEach((track) => {
    track.enabled = microphoneEnabled;
  });

  updateControlButtons();
}

// =====================================================
// CAMERA CONTROL
// =====================================================

function toggleCamera() {
  if (!localStream) return;

  const tracks = localStream.getVideoTracks();

  if (!tracks.length) {
    alert("No camera was found.");
    return;
  }

  cameraEnabled = !cameraEnabled;

  tracks.forEach((track) => {
    track.enabled = cameraEnabled;
  });

  updateControlButtons();
}

// =====================================================
// UPDATE BUTTON STATES
// =====================================================

function updateControlButtons() {
  if (micButton) {
    micButton.classList.toggle("off", !microphoneEnabled);

    micButton.setAttribute(
      "aria-pressed",
      String(!microphoneEnabled)
    );

    const label = micButton.querySelector(".control-label");

    if (label) {
      label.textContent = microphoneEnabled ? "Mute" : "Unmute";
    }

    micButton.title = microphoneEnabled
      ? "Mute microphone"
      : "Unmute microphone";
  }

  if (cameraButton) {
    cameraButton.classList.toggle("off", !cameraEnabled);

    cameraButton.setAttribute(
      "aria-pressed",
      String(!cameraEnabled)
    );

    const label = cameraButton.querySelector(".control-label");

    if (label) {
      label.textContent = cameraEnabled ? "Stop video" : "Start video";
    }

    cameraButton.title = cameraEnabled
      ? "Turn camera off"
      : "Turn camera on";
  }

  if (screenButton) {
    screenButton.classList.toggle("active", sharingScreen);

    screenButton.setAttribute(
      "aria-pressed",
      String(sharingScreen)
    );

    const label = screenButton.querySelector(".control-label");

    if (label) {
      label.textContent = sharingScreen
        ? "Stop sharing"
        : "Share screen";
    }
  }
}

// =====================================================
// SCREEN SHARING
// =====================================================

async function toggleScreenSharing() {
  if (sharingScreen) {
    await stopScreenSharing();
    return;
  }

  if (!navigator.mediaDevices?.getDisplayMedia) {
    alert("Screen sharing is not supported in this browser.");
    return;
  }

  try {
    screenStream = await navigator.mediaDevices.getDisplayMedia({
      video: {
        frameRate: { ideal: 30, max: 60 }
      },
      audio: false
    });

    const screenTrack = screenStream.getVideoTracks()[0];

    if (!screenTrack) {
      throw new Error("Could not capture the screen.");
    }

    for (const pc of peers.values()) {
      const sender = pc.getSenders().find(
        (item) => item.track?.kind === "video"
      );

      if (sender) {
        await sender.replaceTrack(screenTrack);
      }
    }

    const localCard = remoteCards.get(currentUser.id);

    if (localCard) {
      localCard.video.srcObject = screenStream;
    }

    sharingScreen = true;

    screenTrack.onended = () => {
      stopScreenSharing();
    };

    updateControlButtons();

  } catch (error) {
    console.error("Screen sharing failed:", error);

    if (error.name !== "NotAllowedError") {
      alert("Could not start screen sharing.");
    }
  }
}

async function stopScreenSharing() {
  if (!sharingScreen) return;

  const cameraTrack = localStream?.getVideoTracks()[0];

  for (const pc of peers.values()) {
    const sender = pc.getSenders().find(
      (item) => item.track?.kind === "video"
    );

    if (sender && cameraTrack) {
      await sender.replaceTrack(cameraTrack);
    }
  }

  if (screenStream) {
    screenStream.getTracks().forEach((track) => track.stop());
    screenStream = null;
  }

  const localCard = remoteCards.get(currentUser.id);

  if (localCard && localStream) {
    localCard.video.srcObject = localStream;
  }

  sharingScreen = false;

  updateControlButtons();
}

// =====================================================
// PARTICIPANTS PANEL
// =====================================================

function toggleParticipantsPanel() {
  if (!participantsPanel) return;

  participantsPanel.hidden = !participantsPanel.hidden;
}

$("participantsButton")?.addEventListener(
  "click",
  toggleParticipantsPanel
);

$("toolbarParticipantsButton")?.addEventListener(
  "click",
  toggleParticipantsPanel
);

$("closeParticipantsButton")?.addEventListener(
  "click",
  () => {
    participantsPanel.hidden = true;
  }
);

// =====================================================
// MEETING INFORMATION
// =====================================================

$("meetingInfoButton")?.addEventListener("click", () => {
  meetingInfoModal.hidden = false;
});

$("closeMeetingInfoButton")?.addEventListener("click", () => {
  meetingInfoModal.hidden = true;
});

meetingInfoModal?.addEventListener("click", (event) => {
  if (event.target === meetingInfoModal) {
    meetingInfoModal.hidden = true;
  }
});

// =====================================================
// CHAT PANEL - UI ONLY FOR NOW
// =====================================================

$("chatButton")?.addEventListener("click", () => {
  chatPanel.hidden = !chatPanel.hidden;
});

$("closeChatButton")?.addEventListener("click", () => {
  chatPanel.hidden = true;
});

$("chatForm")?.addEventListener("submit", (event) => {
  event.preventDefault();

  alert("Meeting chat will be connected to Supabase in the next feature step.");
});

// =====================================================
// GALLERY / SPEAKER VIEW
// =====================================================

galleryViewButton?.addEventListener("click", () => {
  currentView = "gallery";

  videoGrid.classList.remove("speaker-view");

  galleryViewButton.classList.add("active");
  speakerViewButton.classList.remove("active");
});

speakerViewButton?.addEventListener("click", () => {
  currentView = "speaker";

  videoGrid.classList.add("speaker-view");

  speakerViewButton.classList.add("active");
  galleryViewButton.classList.remove("active");
});

// =====================================================
// MEETING TIMER
// =====================================================

function startMeetingTimer() {
  if (durationInterval) {
    clearInterval(durationInterval);
  }

  durationInterval = setInterval(() => {
    if (!meetingStartTime) return;

    const seconds = Math.floor(
      (Date.now() - meetingStartTime) / 1000
    );

    const hours = Math.floor(seconds / 3600);
    const minutes = Math.floor((seconds % 3600) / 60);
    const remainingSeconds = seconds % 60;

    const formatted = [
      hours,
      minutes,
      remainingSeconds
    ]
      .map((value) => String(value).padStart(2, "0"))
      .join(":");

    meetingDuration.textContent = formatted;
  }, 1000);
}

// =====================================================
// LEAVE MEETING
// =====================================================

let leaving = false;

async function leaveMeeting() {
  if (leaving) return;

  const confirmed = confirm("Are you sure you want to leave this meeting?");

  if (!confirmed) return;

  leaving = true;

  if (leaveButton) {
    leaveButton.disabled = true;
  }

  try {
    if (durationInterval) {
      clearInterval(durationInterval);
    }

    if (sharingScreen) {
      await stopScreenSharing();
    }

    for (const peerId of peers.keys()) {
      removePeer(peerId);
    }

    if (localStream) {
      localStream.getTracks().forEach((track) => track.stop());
      localStream = null;
    }

    if (realtimeChannel) {
      try {
        await realtimeChannel.untrack();
      } catch (error) {
        console.warn("Presence cleanup:", error);
      }

      await supabase.removeChannel(realtimeChannel);
      realtimeChannel = null;
    }

    // Update the participant's own status.
    const { error } = await supabase
      .from("meeting_participants")
      .update({ status: "left" })
      .eq("meeting_id", meetingId)
      .eq("user_id", currentUser.id);

    if (error) {
      console.warn("Could not update participant status:", error.message);
    }

    window.location.href = "dashboard.html";

  } catch (error) {
    console.error("Leave meeting error:", error);

    window.location.href = "dashboard.html";
  }
}

leaveButton?.addEventListener("click", leaveMeeting);

// =====================================================
// CLEANUP IF PAGE CLOSES
// =====================================================

window.addEventListener("pagehide", () => {
  if (durationInterval) {
    clearInterval(durationInterval);
  }

  if (localStream) {
    localStream.getTracks().forEach((track) => track.stop());
  }

  if (screenStream) {
    screenStream.getTracks().forEach((track) => track.stop());
  }

  for (const pc of peers.values()) {
    pc.close();
  }

  if (realtimeChannel) {
    supabase.removeChannel(realtimeChannel);
  }
});

// =====================================================
// INITIALIZE MEETING
// =====================================================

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

    const authenticated = await checkAuthentication();

    if (!authenticated) return;

    await loadMeetingInformation();

    const admitted = await verifyAdmission();

    if (!admitted) return;

    await startLocalMedia();

    await connectRealtime();

    console.log("PingMeet meeting room initialized.");

  } catch (error) {
    console.error("Meeting initialization failed:", error);

    setConnectionStatus("Could not connect", "error");

    showWaitingMessage(
      "Could not join meeting",
      error.message || "An unexpected error occurred."
    );

    alert(error.message || "Could not initialize the meeting.");
  }
}

// =====================================================
// START
// =====================================================

initializeMeeting();
