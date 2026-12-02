import { supabase } from './supabase.js';

export async function getToken() { 
  const { data, error } = await supabase.auth.getSession();
  if (error) return null;
  return data.session?.access_token || null;
}

export function getUser() { 
  const user = JSON.parse(localStorage.getItem('supabase_user'));
  return user ? user.email : null; 
}

export function isAuthenticated() { 
  return !!localStorage.getItem('supabase_user'); 
}

export function isAdmin() { return true; }
export function isTestAccount() { return false; }

export async function login(email, password) {
  try {
    const { data, error } = await supabase.auth.signInWithPassword({ email, password });
    if (error) throw error;
    
    localStorage.setItem('supabase_user', JSON.stringify(data.user));
    localStorage.setItem('session_start_time', Date.now().toString()); 
    return true;
  } catch (err) {
    console.error('Login error:', err);
    return false;
  }
}

export function logout() {
  supabase.auth.signOut();
  localStorage.removeItem('supabase_user');
  localStorage.removeItem('session_start_time');
  window.location.reload();
}

// Returns the exact timestamp when the session will expire
export function getSessionExpiryTime() {
  const startTime = localStorage.getItem('session_start_time');
  if (!startTime) return null;
  
  const oneDay = 24 * 60 * 60 * 1000; // 24 hours in milliseconds
  return parseInt(startTime, 10) + oneDay;
}

// Check if 1 day has passed
export function isSessionExpired() {
  const expiryTime = getSessionExpiryTime();
  if (!expiryTime) return false;
  return Date.now() > expiryTime;
}