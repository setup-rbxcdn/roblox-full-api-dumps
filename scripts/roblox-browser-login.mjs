import { chromium } from "playwright";

class RobloxBrowserLoginError extends Error {}

export async function loginWithBrowser(username, password) {
  const env = { ...process.env };
  delete env.ROBLOX_USERNAME;
  delete env.ROBLOX_PASSWORD;
  delete env.ROBLOSECURITY;
  delete env.GH_TOKEN;
  const browser = await chromium.launch({ env });
  let stage = "loading the login page";
  try {
    const context = await browser.newContext();
    const page = await context.newPage();
    const loginUrl = "https://www.roblox.com/login";
    await page.goto(loginUrl);
    if (new URL(page.url()).origin !== new URL(loginUrl).origin) {
      throw new RobloxBrowserLoginError("Roblox login redirected away from www.roblox.com.");
    }
    stage = "filling the username field";
    await page.locator("#login-username").fill(username);
    stage = "filling the password field";
    const passwordField = page.locator("#login-password");
    await passwordField.fill(password);
    const submit = page.locator("#login-button, form:has(#login-password) button[type=submit]").filter({ visible: true });
    stage = "submitting the login form";
    const [response] = await Promise.all([
      page.waitForResponse(async (response) => {
        const url = new URL(response.url());
        if (url.origin !== "https://auth.roblox.com" || url.pathname !== "/v2/login" || response.request().method() !== "POST") return false;
        const headers = response.headers();
        if (response.status() !== 403 || !headers["x-csrf-token"] || headers["rblx-challenge-id"]) return true;
        const result = await response.json().catch(() => null);
        return result?.errors?.[0]?.code !== 0;
      }),
      submit.click({ timeout: 15000 }).then(() => {
        stage = "waiting for the login response";
      }),
    ]);
    await response.finished();
    const cookie = (await context.cookies(loginUrl)).find(({ name }) => name === ".ROBLOSECURITY");
    if (!response.ok() || !cookie?.value) {
      const challenge = response.headers()["rblx-challenge-id"] ? "; verification required" : "";
      throw new RobloxBrowserLoginError(`Roblox browser login returned HTTP ${response.status()} without a usable session${challenge}.`);
    }
    return cookie.value;
  } catch (error) {
    // Playwright action errors may include the arguments passed to fill().
    if (error.name === "TimeoutError") throw new Error(`Roblox browser login timed out while ${stage}.`);
    if (error instanceof RobloxBrowserLoginError) throw error;
    throw new Error("Could not complete Roblox browser login.");
  } finally {
    await browser.close();
  }
}
