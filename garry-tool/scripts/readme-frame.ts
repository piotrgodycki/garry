/**
 * Frames for the README's pictures: a screenshot of the dashboard set in a window, and the picture at
 * the top of the README (the dashboard's window with the phone in front). Drawn with the same browser
 * that took the screenshots, on a transparent background so they sit on GitHub's page by day and night.
 */
import type { Browser } from "playwright";

export type Scheme = "light" | "dark";

const CHROME = {
  light: { bar: "#eceef1", line: "#d3d7dd", dot: "#c3c8d0", bezel: "#17181b", shadow: "rgba(23, 24, 27, 0.16)" },
  dark: { bar: "#1d1f23", line: "#34373e", dot: "#4a4e57", bezel: "#050506", shadow: "rgba(0, 0, 0, 0.5)" },
};

const css = (scheme: Scheme) => {
  const c = CHROME[scheme];
  return `
  html, body { margin: 0; background: transparent; }
  .window { border: 1px solid ${c.line}; border-radius: 12px; overflow: hidden; background: ${c.bar}; box-sizing: border-box; }
  .bar { height: 34px; display: flex; align-items: center; gap: 8px; padding: 0 14px; border-bottom: 1px solid ${c.line}; }
  .bar i { width: 11px; height: 11px; border-radius: 50%; background: ${c.dot}; }
  .window img, .phone img { display: block; width: 100%; }
  .phone { border: 9px solid ${c.bezel}; border-radius: 38px; overflow: hidden; background: ${c.bezel}; box-sizing: border-box; }
  .phone img { border-radius: 29px; }
  .lifted { box-shadow: 0 30px 70px ${c.shadow}, 0 4px 14px ${c.shadow}; }`;
};

const src = (png: Buffer) => `data:image/png;base64,${png.toString("base64")}`;
const WINDOW = (png: Buffer, extra = "") => `<div class="window ${extra}"><div class="bar"><i></i><i></i><i></i></div><img src="${src(png)}" /></div>`;

async function draw(browser: Browser, html: string, scheme: Scheme, width: number, path: string): Promise<void> {
  const page = await browser.newPage({ viewport: { width, height: 900 }, deviceScaleFactor: 2 });
  try {
    await page.setContent(`<style>${css(scheme)}</style><div id="art" style="width:${width}px">${html}</div>`);
    await page.waitForFunction(() => [...document.images].every((i) => i.complete && i.naturalWidth > 0));
    await page.locator("#art").screenshot({ path, omitBackground: true });
  } finally {
    await page.close();
  }
}

/** A screenshot of the dashboard in a window, as wide as it was taken. */
export const windowed = (browser: Browser, shot: Buffer, scheme: Scheme, width: number, path: string) => draw(browser, WINDOW(shot), scheme, width, path);

/** The picture at the top of the README: the dashboard's window, and the phone standing in front of it. */
export const hero = (browser: Browser, desktop: Buffer, phone: Buffer, scheme: Scheme, path: string) =>
  draw(
    browser,
    `<div style="position:relative;height:880px">
      <div style="position:absolute;left:40px;top:24px;width:1210px">${WINDOW(desktop, "lifted")}</div>
      <div class="phone lifted" style="position:absolute;right:40px;bottom:44px;width:262px"><img src="${src(phone)}" /></div>
    </div>`,
    scheme,
    1400,
    path,
  );

/** The phone app's screen in a handset. */
export const handset = (browser: Browser, shot: Buffer, scheme: Scheme, path: string) =>
  draw(browser, `<div class="phone"><img src="${src(shot)}" /></div>`, scheme, 408, path);
