
import { initializeApp } from "https://www.gstatic.com/firebasejs/11.10.0/firebase-app.js";

import {
  getAuth,
  GoogleAuthProvider
} from "https://www.gstatic.com/firebasejs/11.10.0/firebase-auth.js";

import {
  getFirestore
} from "https://www.gstatic.com/firebasejs/11.10.0/firebase-firestore.js";

import {
  getDatabase
} from "https://www.gstatic.com/firebasejs/11.10.0/firebase-database.js";

const firebaseConfig = {
  apiKey: "AIzaSyAuxVu8rKAQNqD8Vqqw3eEBEnXntJjqTTM",
  authDomain: "pingmeet-cbe0e.firebaseapp.com",
  projectId: "pingmeet-cbe0e",
  messagingSenderId: "601071877737",
  appId: "1:601071877737:web:08c96431e92b6c5014acf8",

  // Replace this with your actual Realtime Database URL
  databaseURL: "https://pingmeet-cbe0e-default-rtdb.firebaseio.com/"

// Initialize Firebase
const app = initializeApp(firebaseConfig);

// Authentication
export const auth = getAuth(app);
export const googleProvider = new GoogleAuthProvider();

// Firestore
export const db = getFirestore(app);

// Realtime Database (WebRTC signaling)
export const realtimeDB = getDatabase(app);

export default app;
