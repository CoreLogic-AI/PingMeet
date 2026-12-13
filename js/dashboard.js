
import { supabase } from "./supabase.js";

// ==========================================
// ELEMENTS AND VARIABLES
// ==========================================

const $ = (id) => document.getElementById(id);

const sidebar = $("sidebar");
const menuBtn = $("menuBtn");
const logoutBtn = $("logoutBtn");

let currentUser = null;
let authenticationStarted = false;

// ==========================================
// HELPER FUNCTIONS
// ==========================================

function showMessage(message) {
  alert(message);
}

function escapeHTML(value = "") {
  return String(value).replace(/[&<>"']/g, (char) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#039;"
  })[char]);
}

function getInitials(name = "User") {
  return name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map(word => word[0]?.toUpperCase() || "")
    .join("") || "U";
}

function formatDate(date) {
  if (!date) return "Date not available";

  return new Date(date).toLocaleString([], {
    dateStyle: "medium",
    timeStyle: "short"
  });
}

function setAvatar(url, name) {
  const fallback =
    `https://placehold.co/100x100/7055e8/ffffff?text=${encodeURIComponent(getInitials(name))}`;

  const imageUrl = url || fallback;

  ["sidebarAvatar", "topAvatar", "profileAvatar"].forEach(id => {
    const img = $(id);

    if (img) {
      img.src = imageUrl;
      img.onerror = () => {
        img.src = fallback;
      };
    }
  });
}

// ==========================================
// AUTHENTICATION
// ==========================================

async function checkAuthentication() {
  if (authenticationStarted) return;

  authenticationStarted = true;

  try {
    console.log("Checking PingMeet authentication...");

    // Supabase restores the saved session from browser storage.
    const { data, error } = await supabase.auth.getSession();

    if (error) {
      throw error;
    }

    let session = data.session;

    // Give the OAuth callback/session restoration time if necessary.
    if (!session) {
      console.log("Waiting for session restoration...");

      await new Promise(resolve => setTimeout(resolve, 1500));

      const retry = await supabase.auth.getSession();

      if (retry.error) {
        throw retry.error;
      }

      session = retry.data.session;
    }

    // No session means the user is not signed in.
    if (!session || !session.user) {
      console.warn("No active session. Returning to homepage.");

      window.location.replace("index.html");
      return;
    }

    currentUser = session.user;

    // Verify the user with Supabase.
    const { data: verified, error: verifyError } =
      await supabase.auth.getUser();

    if (verifyError) {
      throw verifyError;
    }

    if (!verified.user) {
      window.location.replace("index.html");
      return;
    }

    currentUser = verified.user;

    console.log("User authenticated:", currentUser.email);

    // Load dashboard information.
    await loadProfile();
    await loadMeetings();

  } catch (error) {
    console.error("Authentication error:", error);

    showMessage(
      "Could not verify your login.\n\n" +
      error.message +
      "\n\nPlease check your Supabase configuration."
    );
  }
}

// ==========================================
// PROFILE
// ==========================================

async function loadProfile() {
  if (!currentUser) return;

  const metadata = currentUser.user_metadata || {};

  const name =
    metadata.full_name ||
    metadata.name ||
    currentUser.email?.split("@")[0] ||
    "User";

  const photo =
    metadata.avatar_url ||
    metadata.picture ||
    "";

  if ($("sidebarName")) {
    $("sidebarName").textContent = name;
  }

  if ($("sidebarEmail")) {
    $("sidebarEmail").textContent = currentUser.email || "";
  }

  if ($("welcomeName")) {
    $("welcomeName").textContent = name.split(" ")[0];
  }

  if ($("profileName")) {
    $("profileName").value = name;
  }

  if ($("profileEmail")) {
    $("profileEmail").value = currentUser.email || "";
  }

  if ($("profilePhoto")) {
    $("profilePhoto").value = photo;
  }

  setAvatar(photo, name);

  if ($("currentDate")) {
    $("currentDate").textContent =
      new Date().toLocaleDateString([], {
        weekday: "long",
        month: "long",
        day: "numeric",
        year: "numeric"
      }).toUpperCase();
  }
}

// ==========================================
// SIDEBAR NAVIGATION
// ==========================================

function openPage(page) {
  const sections = document.querySelectorAll(".page-section");
  const navItems = document.querySelectorAll(".nav-item");

  const selected = $(page);

  if (!selected) return;

  sections.forEach(section => {
    section.classList.remove("active");
  });

  navItems.forEach(item => {
    item.classList.remove("active");
  });

  selected.classList.add("active");

  document.querySelectorAll(`[data-page="${page}"]`).forEach(item => {
    if (item.classList.contains("nav-item")) {
      item.classList.add("active");
    }
  });

  const titles = {
    overview: "Dashboard",
    "new-meeting": "New Meeting",
    "join-meeting": "Join Meeting",
    schedule: "Schedule Meeting",
    "my-meetings": "My Meetings",
    history: "Meeting History",
    ai: "Ask AI",
    profile: "My Profile",
    settings: "Settings"
  };

  if ($("pageTitle")) {
    $("pageTitle").textContent = titles[page] || "Dashboard";
  }

  if (sidebar) {
    sidebar.classList.remove("open");
  }

  if (
    page === "my-meetings" ||
    page === "history" ||
    page === "overview"
  ) {
    loadMeetings();
  }
}

document.addEventListener("click", (event) => {
  const target = event.target.closest("[data-page]");

  if (!target) return;

  event.preventDefault();

  openPage(target.dataset.page);
});

menuBtn?.addEventListener("click", () => {
  sidebar?.classList.toggle("open");
});

// ==========================================
// LOAD MEETINGS FROM SUPABASE
// ==========================================

async function loadMeetings() {
  if (!currentUser) return;

  try {
    const { data: meetings, error } = await supabase
      .from("meetings")
      .select("*")
      .eq("host_id", currentUser.id)
      .order("created_at", { ascending: false });

    if (error) {
      throw error;
    }

    const all = meetings || [];
    const now = new Date();

    const upcoming = all.filter(meeting =>
      meeting.status === "scheduled" &&
      meeting.scheduled_at &&
      new Date(meeting.scheduled_at) >= now
    );

    const history = all.filter(meeting =>
      meeting.status === "completed"
    );

    renderUpcoming(upcoming);
    renderAllMeetings(upcoming);
    renderHistory(history);
    renderRecentActivity(all.slice(0, 5));

  } catch (error) {
    console.error("Meeting loading error:", error);

    showMessage(
      "Could not load meetings.\n\n" +
      error.message +
      "\n\nCheck that your meetings table exists and its RLS policies are configured."
    );
  }
}

// ==========================================
// RENDER UPCOMING MEETINGS
// ==========================================

function renderUpcoming(meetings) {
  const container = $("upcomingMeetings");

  if (!container) return;

  if (!meetings.length) {
    container.className = "empty-state";

    container.innerHTML = `
      <div class="empty-icon">
        <i class="fa-regular fa-calendar"></i>
      </div>

      <strong>No upcoming meetings</strong>

      <p>Your scheduled meetings will appear here.</p>

      <button class="small-primary-btn" data-page="schedule">
        Schedule a meeting
      </button>
    `;

    return;
  }

  container.className = "meeting-list";

  container.innerHTML = meetings.slice(0, 4).map(meeting => `
    <div class="meeting-row">
      <div>
        <strong>${escapeHTML(meeting.title)}</strong>
        <small>${formatDate(meeting.scheduled_at)}</small>
      </div>

      <button
        class="small-primary-btn"
        data-join="${escapeHTML(meeting.id)}"
      >
        Join
      </button>
    </div>
  `).join("");
}

// ==========================================
// RENDER ALL MEETINGS
// ==========================================

function renderAllMeetings(meetings) {
  const container = $("allMeetings");

  if (!container) return;

  if (!meetings.length) {
    container.className = "empty-state";

    container.innerHTML = `
      <i class="fa-regular fa-calendar empty-icon"></i>

      <strong>No upcoming meetings</strong>

      <p>Your scheduled meetings will appear here.</p>
    `;

    return;
  }

  container.className = "meeting-list";

  container.innerHTML = meetings.map(meeting => `
    <div class="meeting-row">
      <div>
        <strong>${escapeHTML(meeting.title)}</strong>

        <small>${formatDate(meeting.scheduled_at)}</small>

        <small>
          Meeting ID: ${escapeHTML(meeting.id)}
        </small>
      </div>

      <button
        class="small-primary-btn"
        data-join="${escapeHTML(meeting.id)}"
      >
        Join
      </button>
    </div>
  `).join("");
}

// ==========================================
// RENDER MEETING HISTORY
// ==========================================

function renderHistory(meetings) {
  const container = $("meetingHistory");

  if (!container) return;

  if (!meetings.length) {
    container.className = "empty-state";

    container.innerHTML = `
      <i class="fa-solid fa-clock-rotate-left empty-icon"></i>

      <strong>No completed meetings</strong>

      <p>Your completed meetings will appear here.</p>
    `;

    return;
  }

  container.className = "meeting-list";

  container.innerHTML = meetings.map(meeting => `
    <div class="meeting-row">
      <div>
        <strong>${escapeHTML(meeting.title)}</strong>

        <small>${formatDate(meeting.created_at)}</small>
      </div>

      <span class="status-label">Completed</span>
    </div>
  `).join("");
}

// ==========================================
// RENDER RECENT ACTIVITY
// ==========================================

function renderRecentActivity(meetings) {
  const container = $("recentActivity");

  if (!container) return;

  if (!meetings.length) {
    container.className = "empty-state";

    container.innerHTML = `
      <div class="empty-icon">
        <i class="fa-solid fa-clock-rotate-left"></i>
      </div>

      <strong>No recent activity</strong>

      <p>Your meeting history will appear here.</p>
    `;

    return;
  }

  container.className = "meeting-list";

  container.innerHTML = meetings.map(meeting => `
    <div class="meeting-row">
      <div>
        <strong>${escapeHTML(meeting.title)}</strong>

        <small>${formatDate(meeting.created_at)}</small>
      </div>

      <span class="status-label">
        ${escapeHTML(meeting.status)}
      </span>
    </div>
  `).join("");
}

// ==========================================
// CREATE NEW MEETING
// ==========================================

$("startMeetingBtn")?.addEventListener("click", async () => {
  if (!currentUser) {
    showMessage("Please sign in first.");
    return;
  }

  const button = $("startMeetingBtn");

  button.disabled = true;
  button.textContent = "Creating meeting...";

  try {
    const { data, error } = await supabase
      .from("meetings")
      .insert({
        host_id: currentUser.id,
        title: "Instant Meeting",
        description: "Instant PingMeet meeting",
        status: "active",
        scheduled_at: new Date().toISOString()
      })
      .select()
      .single();

    if (error) {
      throw error;
    }

    window.location.href =
      `meeting.html?id=${encodeURIComponent(data.id)}`;

  } catch (error) {
    console.error("Create meeting error:", error);

    showMessage(error.message);

    button.disabled = false;
    button.innerHTML =
      '<i class="fa-solid fa-video"></i> Start Meeting';
  }
});

// ==========================================
// JOIN MEETING
// ==========================================

async function joinMeeting(meetingId) {
  const id = meetingId.trim();

  if (!id) {
    showMessage("Please enter a meeting ID.");
    return;
  }

  try {
    const { data, error } = await supabase
      .from("meetings")
      .select("id,status")
      .eq("id", id)
      .maybeSingle();

    if (error) {
      throw error;
    }

    if (!data || data.status === "completed") {
      showMessage("Meeting not found or already completed.");
      return;
    }

    window.location.href =
      `meeting.html?id=${encodeURIComponent(data.id)}`;

  } catch (error) {
    console.error("Join meeting error:", error);
    showMessage(error.message);
  }
}

$("joinMeetingForm")?.addEventListener("submit", async (event) => {
  event.preventDefault();

  await joinMeeting($("meetingCode").value);
});

document.addEventListener("click", async (event) => {
  const button = event.target.closest("[data-join]");

  if (!button) return;

  await joinMeeting(button.dataset.join);
});

// ==========================================
// SCHEDULE MEETING
// ==========================================

$("scheduleForm")?.addEventListener("submit", async (event) => {
  event.preventDefault();

  if (!currentUser) {
    showMessage("Please sign in first.");
    return;
  }

  const title = $("meetingTitle").value.trim();
  const description = $("meetingDescription").value.trim();
  const scheduledAt = $("meetingDate").value;

  if (!title || !scheduledAt) {
    showMessage("Please fill in the meeting title and date.");
    return;
  }

  if (new Date(scheduledAt) <= new Date()) {
    showMessage("Please choose a future date and time.");
    return;
  }

  const button = event.submitter;

  if (button) {
    button.disabled = true;
    button.textContent = "Scheduling...";
  }

  try {
    const { data, error } = await supabase
      .from("meetings")
      .insert({
        host_id: currentUser.id,
        title,
        description,
        scheduled_at: new Date(scheduledAt).toISOString(),
        status: "scheduled"
      })
      .select()
      .single();

    if (error) {
      throw error;
    }

    showMessage(
      `Meeting scheduled successfully!\n\nMeeting ID: ${data.id}`
    );

    $("scheduleForm").reset();

    await loadMeetings();

    openPage("my-meetings");

  } catch (error) {
    console.error("Schedule meeting error:", error);
    showMessage(error.message);

  } finally {
    if (button) {
      button.disabled = false;

      button.innerHTML =
        '<i class="fa-solid fa-calendar-plus"></i> Schedule Meeting';
    }
  }
});

// ==========================================
// PROFILE PHOTO PREVIEW
// ==========================================

$("profilePhoto")?.addEventListener("input", () => {
  const url = $("profilePhoto").value.trim();

  if (url) {
    $("profileAvatar").src = url;
  }
});

// ==========================================
// UPDATE PROFILE
// ==========================================

$("profileForm")?.addEventListener("submit", async (event) => {
  event.preventDefault();

  if (!currentUser) return;

  const name = $("profileName").value.trim();
  const photo = $("profilePhoto").value.trim();

  if (!name) {
    showMessage("Please enter your name.");
    return;
  }

  const button = event.submitter;

  if (button) {
    button.disabled = true;
    button.textContent = "Saving...";
  }

  try {
    const { data, error } = await supabase.auth.updateUser({
      data: {
        full_name: name,
        avatar_url: photo
      }
    });

    if (error) {
      throw error;
    }

    currentUser = data.user;

    await loadProfile();

    showMessage("Your profile has been updated!");

  } catch (error) {
    console.error("Profile update error:", error);
    showMessage(error.message);

  } finally {
    if (button) {
      button.disabled = false;
      button.textContent = "Save Changes";
    }
  }
});

// ==========================================
// LOGOUT
// ==========================================

logoutBtn?.addEventListener("click", async () => {
  if (!confirm("Are you sure you want to sign out?")) {
    return;
  }

  logoutBtn.disabled = true;

  try {
    const { error } = await supabase.auth.signOut();

    if (error) {
      throw error;
    }

    window.location.replace("index.html");

  } catch (error) {
    console.error("Logout error:", error);

    showMessage(error.message);

    logoutBtn.disabled = false;
  }
});

// ==========================================
// AUTH STATE LISTENER
// ==========================================

supabase.auth.onAuthStateChange((event, session) => {
  console.log("Authentication event:", event);

  if (event === "SIGNED_OUT") {
    currentUser = null;
    window.location.replace("index.html");
  }
});

// ==========================================
// INITIALIZE DASHBOARD
// ==========================================

checkAuthentication();
