
import { supabase } from "./supabase.js";

const form = document.getElementById("signupForm");
const message = document.getElementById("message");
const googleBtn = document.getElementById("googleBtn");
const signupBtn = document.getElementById("signupBtn");

function showMessage(text, success = false) {
  if (!message) return;

  message.textContent = text;
  message.style.color = success ? "#54e6ae" : "#ff7188";
}

function setLoading(button, loading, originalText) {
  if (!button) return;

  button.disabled = loading;
  button.textContent = loading ? "Please wait..." : originalText;
}

// Email and password signup
form?.addEventListener("submit", async (event) => {
  event.preventDefault();

  const name = document.getElementById("name").value.trim();
  const email = document.getElementById("email").value.trim();
  const password = document.getElementById("password").value;
  const confirmPassword =
    document.getElementById("confirmPassword").value;

  if (!name) {
    return showMessage("Please enter your name.");
  }

  if (password.length < 6) {
    return showMessage("Password must be at least 6 characters.");
  }

  if (password !== confirmPassword) {
    return showMessage("Passwords do not match.");
  }

  setLoading(signupBtn, true, "Create Account");

  try {
    const { data, error } = await supabase.auth.signUp({
      email,
      password,
      options: {
        data: {
          full_name: name
        }
      }
    });

    if (error) throw error;

    if (data.session) {
      window.location.href = "./dashboard.html";
    } else {
      showMessage(
        "Account created! Check your email to confirm your account.",
        true
      );
    }
  } catch (error) {
    console.error("Signup error:", error);
    showMessage(error.message);
  } finally {
    setLoading(signupBtn, false, "Create Account");
  }
});

// Google signup
googleBtn?.addEventListener("click", async () => {
  setLoading(googleBtn, true, "Connecting to Google");

  try {
    const { error } = await supabase.auth.signInWithOAuth({
      provider: "google",
      options: {
        redirectTo: new URL("./dashboard.html", window.location.href).href
      }
    });

    if (error) throw error;
  } catch (error) {
    console.error("Google signup error:", error);
    showMessage(error.message);
    setLoading(googleBtn, false, "Continue with Google");
  }
});
