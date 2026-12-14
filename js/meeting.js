
import { supabase } from "./supabase.js";

const videoGrid = document.getElementById("videoGrid");
const statusText = document.getElementById("connectionStatus");

const micButton = document.getElementById("micButton");
const cameraButton = document.getElementById("cameraButton");
const screenButton = document.getElementById("screenButton");
const leaveButton = document.getElementById("leaveButton");

const meetingId = new URLSearchParams(location.search).get("id");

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

const rtcConfig = {
  iceServers: [
    { urls: "stun:stun.l.google.com:19302" }
  ]
};

function updateStatus(message) {
  statusText.textContent = message;
}

function sendSignal(target, data) {
  if (!channel) return;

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

function createVideoCard(userId, label) {
  let card = document.createElement("div");
  card.style.cssText = `
    position:relative;
    background:#202130;
    border-radius:14px;
    overflow:hidden;
    min-height:250px;
  `;

  let video = document.createElement("video");
  video.autoplay = true;
  video.playsInline = true;
  video.style.cssText = `
    width:100%;
    height:100%;
    min-height:250px;
    object-fit:contain;
  `;

  let name = document.createElement("div");
  name.textContent = label;
  name.style.cssText = `
    position:absolute;
    bottom:12px;
    left:12px;
    background:#0009;
    padding:7px 12px;
    border-radius:8px;
  `;

  card.append(video, name);
  videoGrid.appendChild(card);

  return { card, video };
}

function showRemoteVideo(userId, stream) {
  let entry = remoteCards.get(userId);

  if (!entry) {
    entry = createVideoCard(userId, "Participant");
    remoteCards.set(userId, entry);
  }

  entry.video.srcObject = stream;
}

async function startCamera() {
  updateStatus("Starting camera...");

  const options = [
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
        height: { ideal: 1080 }
      },
      audio: true
    },
    { video: true, audio: true }
  ];

  for (const constraints of options) {
    try {
      localStream = await navigator.mediaDevices.getUserMedia(
        constraints
      );
      break;
    } catch (error) {
      console.warn("Camera attempt failed:", error);
    }
  }

  if (!localStream) {
    throw new Error("Camera or microphone permission failed.");
  }

  const local = createVideoCard(currentUser.id, "You");
  local.video.muted = true;
  local.video.srcObject = localStream;

  const settings = localStream.getVideoTracks()[0]?.getSettings();

  if (settings) {
    console.log(
      "Camera resolution:",
      settings.width,
      "x",
      settings.height,
      "FPS:",
      settings.frameRate
    );
  }
}

function createPeer(remoteUserId) {
  if (peers.has(remoteUserId)) {
    return peers.get(remoteUserId);
  }

  const pc = new RTCPeerConnection(rtcConfig);

  const remoteStream = new MediaStream();

  localStream.getTracks().forEach(track => {
    pc.addTrack(track, localStream);
  });

  pc.ontrack = event => {
    const stream = event.streams[0];

    if (stream) {
      showRemoteVideo(remoteUserId, stream);
    } else {
      remoteStream.addTrack(event.track);
      showRemoteVideo(remoteUserId, remoteStream);
    }
  };

  pc.onicecandidate = event => {
    if (event.candidate) {
      sendSignal(remoteUserId, {
        type: "candidate",
        candidate: event.candidate
      });
    }
  };

  pc.onconnectionstatechange = () => {
    console.log(
      "Peer connection:",
      remoteUserId,
      pc.connectionState
    );

    if (pc.connectionState === "failed") {
      updateStatus("A participant connection failed.");
    }
  };

  peers.set(remoteUserId, pc);
  pendingCandidates.set(remoteUserId, []);

  return pc;
}

async function startOffer(remoteUserId) {
  const pc = createPeer(remoteUserId);

  const offer = await pc.createOffer();

  await pc.setLocalDescription(offer);

  await sendSignal(remoteUserId, {
    type: "offer",
    description: pc.localDescription
  });
}

async function processPendingCandidates(remoteUserId, pc) {
  const candidates = pendingCandidates.get(remoteUserId) || [];

  pendingCandidates.set(remoteUserId, []);

  for (const candidate of candidates) {
    await pc.addIceCandidate(candidate);
  }
}

async function handleSignal(payload) {
  if (
    !payload ||
    payload.from === currentUser.id ||
    payload.to !== currentUser.id
  ) {
    return;
  }

  const remoteUserId = payload.from;

  if (payload.type === "offer") {
    const pc = createPeer(remoteUserId);

    await pc.setRemoteDescription(payload.description);

    const answer = await pc.createAnswer();

    await pc.setLocalDescription(answer);

    await sendSignal(remoteUserId, {
      type: "answer",
      description: pc.localDescription
    });

    await processPendingCandidates(remoteUserId, pc);
  }

  else if (payload.type === "answer") {
    const pc = peers.get(remoteUserId);

    if (!pc) return;

    await pc.setRemoteDescription(payload.description);

    await processPendingCandidates(remoteUserId, pc);
  }

  else if (payload.type === "candidate") {
    const pc = peers.get(remoteUserId);

    if (!pc || !pc.remoteDescription) {
      if (!pendingCandidates.has(remoteUserId)) {
        pendingCandidates.set(remoteUserId, []);
      }

      pendingCandidates.get(remoteUserId).push(payload.candidate);
    } else {
      await pc.addIceCandidate(payload.candidate);
    }
  }
}

async function connectRealtime() {
  updateStatus("Connecting to meeting...");

  channel = supabase.channel(`meeting:${meetingId}`, {
    config: {
      private: true,
      presence: {
        key: currentUser.id
      }
    }
  });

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

  channel.on("presence", { event: "sync" }, async () => {
    const members = channel.presenceState();

    for (const userId of Object.keys(members)) {
      if (
        userId === currentUser.id ||
        peers.has(userId)
      ) {
        continue;
      }

      // Only one participant creates the offer.
      // This prevents duplicate offers.
      if (currentUser.id.localeCompare(userId) < 0) {
        try {
          await startOffer(userId);
        } catch (error) {
          console.error("Offer error:", error);
        }
      }
    }
  });

  const result = await new Promise(resolve => {
    channel.subscribe(status => {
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
    throw new Error("Could not connect to private meeting channel: " + result);
  }

  await channel.track({
    user_id: currentUser.id,
    joined_at: new Date().toISOString()
  });

  updateStatus("Connected to meeting");
}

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

screenButton.addEventListener("click", async () => {
  try {
    if (!screenStream) {
      screenStream = await navigator.mediaDevices.getDisplayMedia({
        video: true,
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

      const localVideo = videoGrid.querySelector("video");
      if (localVideo) localVideo.srcObject = screenStream;

      screenButton.textContent = "⏹️ Stop Sharing";

      screenTrack.addEventListener("ended", stopScreenSharing);
    } else {
      await stopScreenSharing();
    }
  } catch (error) {
    console.error("Screen sharing error:", error);
  }
});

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

  const localVideo = videoGrid.querySelector("video");
  if (localVideo) localVideo.srcObject = localStream;

  screenButton.textContent = "🖥️ Share Screen";
}

async function leaveMeeting() {
  if (leaving) return;
  leaving = true;

  updateStatus("Leaving meeting...");

  if (screenStream) {
    screenStream.getTracks().forEach(track => track.stop());
  }

  for (const pc of peers.values()) {
    pc.close();
  }

  peers.clear();

  if (localStream) {
    localStream.getTracks().forEach(track => track.stop());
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

async function initializeMeeting() {
  try {
    if (!meetingId) {
      throw new Error("Meeting ID is missing from the URL.");
    }

    const { data: authData, error: authError } =
      await supabase.auth.getUser();

    if (authError || !authData.user) {
      location.href = "index.html";
      return;
    }

    currentUser = authData.user;

    const { data: membership, error: membershipError } =
      await supabase
        .from("meeting_participants")
        .select("status")
        .eq("meeting_id", meetingId)
        .eq("user_id", currentUser.id)
        .maybeSingle();

    if (membershipError) throw membershipError;

    if (!membership || membership.status !== "approved") {
      throw new Error("You have not been admitted to this meeting.");
    }

    await startCamera();
    await connectRealtime();

  } catch (error) {
    console.error(error);
    updateStatus(error.message || "Could not join meeting");
    alert(error.message || "Could not join meeting");
  }
}

initializeMeeting();
