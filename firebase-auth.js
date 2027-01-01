import { initializeApp } from "https://www.gstatic.com/firebasejs/11.10.0/firebase-app.js";
import { getAuth, createUserWithEmailAndPassword, signInWithEmailAndPassword, GoogleAuthProvider, signInWithPopup, sendPasswordResetEmail, onAuthStateChanged, signOut, updateProfile } from "https://www.gstatic.com/firebasejs/11.10.0/firebase-auth.js";
import { getFirestore, doc, setDoc, serverTimestamp } from "https://www.gstatic.com/firebasejs/11.10.0/firebase-firestore.js";
import { firebaseConfig, workerApiBase } from "./firebase-config.js";

const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const db = getFirestore(app);
const $ = id => document.getElementById(id);
const backdrop = $("authBackdrop");
const message = (text, kind="") => { $("authMessage").textContent=text; $("authMessage").className=`auth-message ${kind}`; };
const open = () => { backdrop.classList.add("open"); backdrop.setAttribute("aria-hidden","false"); };
const close = () => { backdrop.classList.remove("open"); backdrop.setAttribute("aria-hidden","true"); };
$("accountNavLink").addEventListener("click", e => { e.preventDefault(); open(); });
window.addEventListener("open-customer-account", open);
$("authClose").addEventListener("click", close);
backdrop.addEventListener("click", e => { if(e.target===backdrop) close(); });

async function saveProfile(user, isNew=false) {
  await setDoc(doc(db,"users",user.uid), {
    uid:user.uid, email:user.email || null, displayName:user.displayName || null,
    ...(isNew ? {createdAt:serverTimestamp()} : {}), updatedAt:serverTimestamp()
  }, {merge:true});
}
async function withBusy(fn) { try { message("Please wait…"); await fn(); } catch(err) { console.error(err); message(err.message || "We couldn't complete that action.","error"); } }
$("emailSignIn").addEventListener("click",()=>withBusy(async()=>{await signInWithEmailAndPassword(auth,$("authEmail").value.trim(),$("authPassword").value);message("Signed in successfully.","success");}));
$("emailRegister").addEventListener("click",()=>withBusy(async()=>{const cred=await createUserWithEmailAndPassword(auth,$("authEmail").value.trim(),$("authPassword").value);await saveProfile(cred.user,true);message("Your account has been created.","success");}));
$("googleSignIn").addEventListener("click",()=>withBusy(async()=>{const cred=await signInWithPopup(auth,new GoogleAuthProvider());await saveProfile(cred.user);message("Signed in with Google.","success");}));
$("resetPassword").addEventListener("click",()=>withBusy(async()=>{const email=$("authEmail").value.trim();if(!email)throw new Error("Enter your email address first.");await sendPasswordResetEmail(auth,email);message("Password reset email sent.","success");}));
$("signOut").addEventListener("click",()=>withBusy(async()=>{await signOut(auth);message("You have signed out.","success");}));
$("checkWelcome").addEventListener("click",()=>withBusy(async()=>{const user=auth.currentUser;if(!user)throw new Error("Please sign in first.");const token=await user.getIdToken();const response=await fetch(`${workerApiBase}/api/welcome/check`,{method:"POST",headers:{"Authorization":`Bearer ${token}`,"Content-Type":"application/json"},body:"{}"});const data=await response.json();if(!response.ok)throw new Error(data.error||"Could not check your offer.");window.dispatchEvent(new CustomEvent("welcome-offer-checked",{detail:data}));message(data.eligible?"Your WELCOME10 offer is available.":"This account has already redeemed WELCOME10.",data.eligible?"success":"error");}));

onAuthStateChanged(auth, async user => {
  $("authFormFields").hidden=!!user; $("signedInActions").hidden=!user; $("authSignedIn").hidden=!user;
  $("authTitle").textContent=user?"Your account.":"Welcome back.";
  $("authIntro").textContent=user?"You're signed in. You can check your first-order discount eligibility below.":"Create an account or sign in to manage your customer details and first-order offer.";
  $("accountNavLink").textContent=user?"My account ✓":"My account";
  if(user){$("authSignedIn").textContent=`Signed in as ${user.email || user.displayName || "customer"}`;try{await saveProfile(user);}catch(err){console.error("Profile sync failed",err);}}
});
