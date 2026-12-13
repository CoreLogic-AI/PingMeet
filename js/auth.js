
import { auth, googleProvider, db } from "./firebase.js";

import {
  createUserWithEmailAndPassword,
  updateProfile,
  signInWithPopup
} from "https://www.gstatic.com/firebasejs/11.10.0/firebase-auth.js";

import {
  doc,
  setDoc,
  serverTimestamp
} from "https://www.gstatic.com/firebasejs/11.10.0/firebase-firestore.js";

const form = document.getElementById("signupForm");
const message = document.getElementById("message");
const googleBtn = document.getElementById("googleBtn");
const signupBtn = document.getElementById("signupBtn");

function showMessage(text, success = false) {
  message.textContent = text;
  message.style.color = success ? "#54e6ae" : "#ff7188";
}

async function saveUser(user, name) {
  await setDoc(doc(db, "users", user.uid), {
    uid: user.uid,
    name: name,
    email: user.email,
    photoURL: user.photoURL || "",
    createdAt: serverTimestamp()
  }, { merge: true });
}

form?.addEventListener("submit", async (e) => {
  e.preventDefault();

  const name = document.getElementById("name").value.trim();
  const email = document.getElementById("email").value.trim();
  const password = document.getElementById("password").value;
  const confirmPassword = document.getElementById("confirmPassword").value;

  if (password !== confirmPassword) {
    return showMessage("Passwords do not match.");
  }

  if (!name) {
    return showMessage("Please enter your name.");
  }

  signupBtn.disabled = true;
  signupBtn.textContent = "Creating account...";

  try {
    const result = await createUserWithEmailAndPassword(
      auth, email, password
    );

    await updateProfile(result.user, {
      displayName: name
    });

    await saveUser(result.user, name);

    window.location.href = "dashboard.html";

  } catch (error) {
    showMessage(error.message);
    signupBtn.disabled = false;
    signupBtn.innerHTML = 'Create Account <i class="fa-solid fa-arrow-right"></i>';
  }
});

googleBtn?.addEventListener("click", async () => {
  googleBtn.disabled = true;

  try {
    const result = await signInWithPopup(auth, googleProvider);

    await saveUser(
      result.user,
      result.user.displayName || "PingMeet User"
    );

    window.location.href = "dashboard.html";

  } catch (error) {
    showMessage(error.message);
    googleBtn.disabled = false;
  }
});
