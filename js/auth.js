import { initializeApp } from "https://gstatic.com";
import {
  getAuth,
  createUserWithEmailAndPassword,
  updateProfile,
  GoogleAuthProvider,
  signInWithPopup
} from "https://gstatic.com";
import {
  getFirestore,
  doc,
  setDoc,
  serverTimestamp
} from "https://gstatic.com";

// 1. Replace with your own Firebase config
const firebaseConfig = {
  apiKey: "YOUR_API_KEY",
  authDomain: "YOUR_PROJECT_https://firebaseapp.com",
  projectId: "YOUR_PROJECT_ID",
  storageBucket: "YOUR_PROJECT_https://appspot.com",
  messagingSenderId: "YOUR_SENDER_ID",
  appId: "YOUR_APP_ID"
};

// 2. Initialize Firebase
const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const db = getFirestore(app);
const googleProvider = new GoogleAuthProvider();

// 3. DOM Elements (matching your HTML IDs)
const googleBtn = document.getElementById("googleBtn");
const signupForm = document.getElementById("signupForm");
const signupBtn = document.getElementById("signupBtn");
const message = document.getElementById("message");

// 4. Helper Functions
function showMessage(text, isError = true) {
  if (!message) return;
  message.textContent = text;
  message.style.color = isError ? "#ef4444" : "#22c55e";
}

async function saveUser(user, fullName) {
  await setDoc(
    doc(db, "users", user.uid),
    {
      uid: user.uid,
      name: fullName,
      email: user.email,
      createdAt: serverTimestamp()
    },
    { merge: true }
  );
}

// 5. Email/Password Sign-Up Handler
signupForm?.addEventListener("submit", async (e) => {
  e.preventDefault();

  const fullName = document.getElementById("name").value.trim();
  const email = document.getElementById("email").value.trim();
  const password = document.getElementById("password").value;
  const confirmPassword = document.getElementById("confirmPassword").value;

  if (password !== confirmPassword) {
    showMessage("Passwords do not match.");
    return;
  }

  signupBtn.disabled = true;
  signupBtn.textContent = "Creating account...";

  try {
    const result = await createUserWithEmailAndPassword(auth, email, password);
    await updateProfile(result.user, { displayName: fullName });
    await saveUser(result.user, fullName);

    window.location.href = "dashboard.html";
  } catch (error) {
    console.error("Signup Error:", error);
    showMessage(error.code + ": " + error.message);

    signupBtn.disabled = false;
    signupBtn.innerHTML = 'Create Account <i class="fa-solid fa-arrow-right"></i>';
  }
});

// 6. Your Exact Google Sign-In Handler
googleBtn?.addEventListener("click", async () => {
  googleBtn.disabled = true;
  googleBtn.textContent = "Connecting to Google...";

  try {
    const result = await signInWithPopup(auth, googleProvider);

    await saveUser(
      result.user,
      result.user.displayName || "PingMeet User"
    );

    window.location.href = "dashboard.html";

  } catch (error) {
    console.error("Google Sign-in Error:", error);

    showMessage(
      error.code + ": " + error.message
    );

    googleBtn.disabled = false;
    googleBtn.innerHTML =
      '<i class="fa-brands fa-google"></i> Continue with Google';
  }
});
