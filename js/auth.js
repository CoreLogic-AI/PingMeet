
import { supabase } from "./supabase.js";

const $ = (id) => document.getElementById(id);

function showMessage(message, isError = false) {
  const messageBox = $("message");

  if (messageBox) {
    messageBox.textContent = message;
    messageBox.style.color = isError ? "#ff6b6b" : "#7ee2a8";
  } else {
    alert(message);
  }
}

function setLoading(button, loading, originalText) {
  if (!button) return;

  button.disabled = loading;
  button.textContent = loading ? "Please wait..." : originalText;
}

function getDashboardUrl() {
  return new URL("dashboard.html", window.location.href).toString();
}

// EMAIL SIGN UP
$("signupForm")?.addEventListener("submit", async (event) => {
  event.preventDefault();

  const name = $("name")?.value.trim() || "";
  const email = $("email")?.value.trim() || "";
  const password = $("password")?.value || "";
  const confirmPassword = $("confirmPassword")?.value || "";
  const button = $("signupBtn");

  if (!name || !email || !password) {
    showMessage("Please fill in all required fields.", true);
    return;
  }

  if (password.length < 6) {
    showMessage("Password must contain at least 6 characters.", true);
    return;
  }

  if (password !== confirmPassword) {
    showMessage("Passwords do not match.", true);
    return;
  }

  setLoading(button, true, "Create Account");

  try {
    const { data, error } = await supabase.auth.signUp({
      email,
      password,
      options: {
        data: {
          full_name: name
        },
        emailRedirectTo: getDashboardUrl()
      }
    });

    if (error) throw error;

    if (data.session) {
      window.location.replace(getDashboardUrl());
    } else {
      showMessage(
        "Account created! Check your email to confirm your account before signing in."
      );
    }
  } catch (error) {
    console.error("Signup error:", error);
    showMessage(error.message || "Could not create your account.", true);
  } finally {
    setLoading(button, false, "Create Account");
  }
});

// EMAIL LOGIN
$("loginForm")?.addEventListener("submit", async (event) => {
  event.preventDefault();

  const email = $("email")?.value.trim() || "";
  const password = $("password")?.value || "";
  const button = $("loginBtn");

  if (!email || !password) {
    showMessage("Enter your email and password.", true);
    return;
  }

  setLoading(button, true, "Sign In");

  try {
    const { data, error } = await supabase.auth.signInWithPassword({
      email,
      password
    });

    if (error) throw error;

    if (data.session) {
      window.location.replace(getDashboardUrl());
    } else {
      showMessage("Login succeeded, but no session was returned.", true);
    }
  } catch (error) {
    console.error("Login error:", error);
    showMessage(error.message || "Could not sign in.", true);
  } finally {
    setLoading(button, false, "Sign In");
  }
});

// GOOGLE LOGIN
async function signInWithGoogle(button) {
  if (button) {
    button.disabled = true;
    button.textContent = "Connecting to Google...";
  }

  try {
    const { error } = await supabase.auth.signInWithOAuth({
      provider: "google",
      options: {
        redirectTo: getDashboardUrl()
      }
    });

    if (error) throw error;

    // Supabase redirects the browser to Google.
  } catch (error) {
    console.error("Google login error:", error);
    showMessage(error.message || "Google sign-in failed.", true);

    if (button) {
      button.disabled = false;
      button.textContent = "Continue with Google";
    }
  }
}

$("googleBtn")?.addEventListener("click", () => {
  signInWithGoogle($("googleBtn"));
});

$("googleLoginBtn")?.addEventListener("click", () => {
  signInWithGoogle($("googleLoginBtn"));
});
