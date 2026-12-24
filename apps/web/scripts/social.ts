import { chromium } from 'playwright'
const browser = await chromium.launch()
try {
  const page = await browser.newPage({ viewport: { width: 1200, height: 630 } })
  await page.goto(process.env.QA_URL || 'http://127.0.0.1:4321')
  await page.addStyleTag({
    content: `
    header{justify-content:center;height:98px}
    .brand{font-size:28px}
    .brand img{width:42px;height:42px}
    header nav,header .button,.actions,.options{display:none}
    .intro{padding-top:12px}
    #tour{margin-top:12px}
    #tour .screen{width:870px;transform:rotateX(10deg) rotateY(-5deg)!important}
  `,
  })
  await page.evaluate(() => document.fonts.ready)
  await page.screenshot({ path: 'public/media/social.png' })
} finally {
  await browser.close()
}
