import { chromium } from "playwright";

class RobloxBrowserLoginError extends Error {}

export async function loginWithBrowser(username, password) {
  const browser = await chromium.launch();
  try {
    const context = await browser.newContext();
    const page = await context.newPage();
    const loginUrl = "https://www.roblox.com/login";
    await page.goto(loginUrl, { waitUntil: "domcontentloaded" });
    if (new URL(page.url()).origin !== new URL(loginUrl).origin) {
      throw new RobloxBrowserLoginError("Roblox login redirected away from www.roblox.com.");
    }
    await page.locator("#login-username").fill(username);
    await page.locator("#login-password").fill(password);
    const submit = page.locator("#login-button, form:has(#login-password) button[type=submit]").filter({ visible: true });
    let [response] = await Promise.all([
      page.waitForResponse((response) => {
        const url = new URL(response.url());
        return url.origin === "https://auth.roblox.com" && url.pathname === "/v2/login" && response.request().method() === "POST";
      }),
      submit.click(),
    ]);
    const headers = response.headers();
    if (response.status() === 403 && headers["x-csrf-token"] && !headers["rblx-challenge-id"]) {
      const request = response.request();
      const body = request.postData();
      if (!body) throw new RobloxBrowserLoginError("Roblox login request did not include a replayable payload.");
      response = await context.request.post(response.url(), {
        data: body,
        headers: {
          "Content-Type": request.headers()["content-type"] ?? "application/json",
          "X-CSRF-TOKEN": headers["x-csrf-token"],
          Origin: new URL(loginUrl).origin,
          Referer: loginUrl,
        },
      });
    }
    const cookie = (await context.cookies(loginUrl)).find(({ name }) => name === ".ROBLOSECURITY");
    if (!response.ok() || !cookie?.value) {
      const challenge = response.headers()["rblx-challenge-id"] ? "; verification required" : "";
      throw new RobloxBrowserLoginError(`Roblox browser login returned HTTP ${response.status()} without a usable session${challenge}.`);
    }
    return cookie.value;
  } catch (error) {
    // Playwright action errors may include the arguments passed to fill().
    if (error.name === "TimeoutError") throw new Error("Roblox browser login timed out before a session was issued.");
    if (error instanceof RobloxBrowserLoginError) throw error;
    throw new Error("Could not complete Roblox browser login.");
  } finally {
    await browser.close();
  }
}
