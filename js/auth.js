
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
