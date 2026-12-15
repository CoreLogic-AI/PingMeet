
import { supabase } from "./supabase.js";

// ========================================
// ELEMENTS
// ========================================

const $ = (id) => document.getElementById(id);

const heading = $("waitingHeading");
const description = $("waitingDescription");
const statusLabel = $("waitingStatus");
const progressText = $("waitingProgressText");
const meetingTitle = $("waitingMeetingTitle");
const meetingCode = $("waitingMeetingCode");
const userName = $("waitingUserName");
const userEmail = $("waitingUserEmail");
const avatar = $("waitingAvatar");
const errorBox = $("waitingError");
const cancelButton = $("cancelWaitingButton");

// ========================================
// URL PARAMETERS
// ========================================

const params = new URLSearchParams(window.location.search);

const meetingId = params.get("id");
const codeFromUrl = params.get("code");

// ========================================
// STATE
// ========================================

let currentUser = null;
let waitingChannel = null;
let checking = false;
let cancelled = false;
let checkTimer = null;

// ========================================
// HELPERS
// ========================================

function showError(message) {
  errorBox.textContent = message;
  errorBox.hidden = false;
}

function hideError() {
  errorBox.textContent = "";
  errorBox.hidden = true;
}

function setStatus(message) {
  progressText.textContent = message;
}

function stopMonitoring() {
  if (checkTimer) {
    clearInterval(checkTimer);
    checkTimer = null;
  }

  if (waitingChannel) {
    supabase.removeChannel(waitingChannel);
    waitingChannel = null;
  }
}

function goToMeeting() {
  stopMonitoring();

  window.location.replace(
    `meeting-room.html?id=${encodeURIComponent(meetingId)}`
  );
}

// ========================================
// LOAD USER PROFILE
// ========================================

async function loadUser() {
  const { data, error } = await supabase.auth.getUser();

  if (error || !data.user) {
    window.location.replace("index.html");
    return false;
  }

  currentUser = data.user;

  const name =
    currentUser.user_metadata?.full_name ||
    currentUser.user_metadata?.name ||
    currentUser.email?.split("@")[0] ||
    "Participant";

  userName.textContent = name;
  userEmail.textContent = currentUser.email || "";
  avatar.textContent = name.charAt(0).toUpperCase();

  return true;
}

// ========================================
// LOAD MEETING INFORMATION
// ========================================

async function loadMeetingInformation() {
  meetingCode.textContent = codeFromUrl || "-----";

  const { data, error } = await supabase
    .from("meetings")
    .select("title, meeting_code")
    .eq("id", meetingId)
    .maybeSingle();

  if (!error && data) {
    meetingTitle.textContent = data.title || "Video meeting";
    meetingCode.textContent =
      data.meeting_code || codeFromUrl || "-----";
  }
}

// ========================================
// CHECK ADMISSION STATUS
// ========================================

async function checkAdmissionStatus() {
  if (checking || cancelled) return;

  checking = true;

  try {
    // Check participant status.
    const { data: participant, error: participantError } =
      await supabase
        .from("meeting_participants")
        .select("status")
        .eq("meeting_id", meetingId)
        .eq("user_id", currentUser.id)
        .maybeSingle();

    if (participantError) {
      console.error("Participant status error:", participantError);
      setStatus("Checking your admission...");
      return;
    }

    // Host has admitted the participant.
    if (participant?.status === "approved") {
      heading.textContent = "You have been admitted!";
      description.textContent =
        "The host has approved your request. Connecting you to the meeting...";
      statusLabel.textContent = "ADMITTED";
      setStatus("Opening your meeting...");
      cancelButton.disabled = true;

      goToMeeting();
      return;
    }

    // Check waiting room status.
    const { data: waitingEntry, error: waitingError } =
      await supabase
        .from("waiting_room")
        .select("status")
        .eq("meeting_id", meetingId)
        .eq("user_id", currentUser.id)
        .maybeSingle();

    if (waitingError) {
      console.error("Waiting room status error:", waitingError);
      setStatus("Waiting for the host...");
      return;
    }

    if (
      waitingEntry?.status === "rejected" ||
      participant?.status === "removed"
    ) {
      stopMonitoring();

      heading.textContent = "Request not approved";
      description.textContent =
        "The host did not admit you to this meeting.";
      statusLabel.textContent = "NOT ADMITTED";
      setStatus("You can return to your dashboard.");

      cancelButton.disabled = false;
      cancelButton.innerHTML = `
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path d="M18 6 6 18M6 6l12 12"/>
        </svg>
        Return to dashboard
      `;

      return;
    }

    if (!participant && !waitingEntry) {
      setStatus("Your waiting request could not be found.");
      showError(
        "Your waiting room entry was not found. Please return to the dashboard and try joining again."
      );
      return;
    }

    setStatus("Your request is pending. Waiting for the host...");
    hideError();

  } catch (error) {
    console.error("Admission check failed:", error);
    setStatus("Connection issue. Retrying...");
  } finally {
    checking = false;
  }
}

// ========================================
// REALTIME ADMISSION LISTENER
// ========================================

function subscribeToAdmissionUpdates() {
  waitingChannel = supabase
    .channel(`waiting-status-${meetingId}-${currentUser.id}`)
    .on(
      "postgres_changes",
      {
        event: "*",
        schema: "public",
        table: "meeting_participants",
        filter: `meeting_id=eq.${meetingId}`
      },
      (payload) => {
        if (
          payload.new?.user_id === currentUser.id ||
          payload.old?.user_id === currentUser.id
        ) {
          checkAdmissionStatus();
        }
      }
    )
    .on(
      "postgres_changes",
      {
        event: "*",
        schema: "public",
        table: "waiting_room",
        filter: `meeting_id=eq.${meetingId}`
      },
      (payload) => {
        if (
          payload.new?.user_id === currentUser.id ||
          payload.old?.user_id === currentUser.id
        ) {
          checkAdmissionStatus();
        }
      }
    )
    .subscribe((status) => {
      console.log("Waiting room realtime:", status);
    });
}

// ========================================
// CANCEL WAITING REQUEST
// ========================================

async function cancelWaitingRequest() {
  if (cancelled) {
    window.location.replace("dashboard.html");
    return;
  }

  const confirmed = window.confirm(
    "Are you sure you want to cancel your request to join this meeting?"
  );

  if (!confirmed) return;

  cancelButton.disabled = true;
  cancelButton.textContent = "Cancelling...";

  try {
    const participantResult = await supabase
      .from("meeting_participants")
      .update({ status: "left" })
      .eq("meeting_id", meetingId)
      .eq("user_id", currentUser.id);

    const waitingResult = await supabase
      .from("waiting_room")
      .update({ status: "rejected" })
      .eq("meeting_id", meetingId)
      .eq("user_id", currentUser.id);

    if (participantResult.error || waitingResult.error) {
      console.error(
        "Cancel errors:",
        participantResult.error,
        waitingResult.error
      );

      showError(
        "Could not cancel your request because of a database permission issue. Please check your Supabase update policies."
      );

      cancelButton.disabled = false;
      cancelButton.textContent = "Try again";
      return;
    }

    cancelled = true;
    stopMonitoring();

    window.location.replace("dashboard.html");

  } catch (error) {
    console.error("Cancel request failed:", error);

    showError("Could not cancel your request. Please try again.");
    cancelButton.disabled = false;
    cancelButton.textContent = "Try again";
  }
}

// ========================================
// INITIALIZE
// ========================================

async function initializeWaitingRoom() {
  if (!meetingId) {
    showError("Meeting ID is missing. Please return to your dashboard.");
    cancelButton.textContent = "Return to dashboard";
    cancelButton.disabled = false;
    cancelButton.onclick = () => {
      window.location.replace("dashboard.html");
    };
    return;
  }

  const authenticated = await loadUser();

  if (!authenticated) return;

  await loadMeetingInformation();

  cancelButton.addEventListener("click", cancelWaitingRequest);

  // Check immediately.
  await checkAdmissionStatus();

  // Listen for real-time database updates.
  subscribeToAdmissionUpdates();

  // Poll as a fallback if Realtime does not deliver an update.
  checkTimer = setInterval(checkAdmissionStatus, 3000);
}

// ========================================
// CLEANUP
// ========================================

window.addEventListener("pagehide", stopMonitoring);

initializeWaitingRoom();
