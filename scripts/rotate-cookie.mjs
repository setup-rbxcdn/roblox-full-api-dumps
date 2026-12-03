#!/usr/bin/env node
import {
  RobloxSessionError,
  exchangeAuthenticationTicket,
  mask,
  refreshCookie,
  runProcess,
  validateCookie,
} from "./roblox-auth.mjs";

try {
  if (!process.env.GITHUB_ACTIONS) throw new Error("Cookie rotation is only enabled in GitHub Actions");
  if (!process.env.GH_TOKEN) throw new Error("GH_TOKEN (the SECRET_ROTATION_TOKEN secret) is missing");

  const { ROBLOSECURITY: current, ROBLOX_USERNAME: username, ROBLOX_PASSWORD: password } = process.env;
  let refreshed;
  try {
    if (!current) throw new RobloxSessionError("ROBLOSECURITY is missing");
    await validateCookie(current);
    console.log("Roblox session check passed; rotating cookie...");
    refreshed = await refreshCookie(current);
  } catch (error) {
    if (!(error instanceof RobloxSessionError) || !username || !password) throw error;
    console.log(`${error.message} Trying password login...`);
    const { loginWithBrowser } = await import("./roblox-browser-login.mjs");
    refreshed = await loginWithBrowser(username, password);
  }
  mask(refreshed);
  await validateCookie(refreshed);
  const saveSecret = (value) =>
    runProcess("gh", ["secret", "set", "ROBLOSECURITY", "--repo", process.env.GITHUB_REPOSITORY], {
      input: value,
      env: { ...process.env, ROBLOX_USERNAME: undefined, ROBLOX_PASSWORD: undefined, ROBLOSECURITY: undefined },
    });

  // Save the validated replacement before attempting normalization.
  await saveSecret(refreshed);
  console.log("Replacement ROBLOSECURITY saved.");

  // Normalization reduces future IP binding, but is best-effort. A rate limit
  // here must not discard the valid cookie that was already stored.
  try {
    const normalized = await exchangeAuthenticationTicket(refreshed);
    mask(normalized);
    await validateCookie(normalized);
    await saveSecret(normalized);
    console.log("ROBLOSECURITY was rotated, normalized, validated, and saved.");
  } catch (error) {
    console.log(`Normalization skipped (${error.message}); the rotated cookie is already stored.`);
  }
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
