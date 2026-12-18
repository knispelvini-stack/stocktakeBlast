// End-to-end: phone-camera scanning, replacement cost, usage report.
// The "camera" is Chromium's fake capture device playing a Y4M video of a real
// Code 128 label (drawn with JsBarcode, exactly like the printed labels), so the
// whole path runs: getUserMedia → ZXing WebAssembly → the normal scan handler.
const { chromium } = require('playwright')
const { Pool } = require('pg')
const assert = require('assert/strict')
const fs = require('fs')
const path = require('path')

const OUT = process.argv[2]
const pool = new Pool({ database: process.env.PGDATABASE || 'e2e' } /* PGHOST, PGPORT, PGUSER from env */)
const q = async (sql, p) => (await pool.query(sql, p)).rows
const OWNER = 'aaaaaaaa-0000-0000-0000-000000000001'
const b64 = o => Buffer.from(JSON.stringify(o)).toString('base64url')
const ownerSession = JSON.stringify({
  access_token: `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ sub: OWNER, role: 'authenticated', exp: 4102444800 })}.sig`,
  refresh_token: 'r', token_type: 'bearer', expires_in: 31536000, expires_at: 4102444800,
  user: { id: OWNER, email: 'ops@example.com', aud: 'authenticated', role: 'authenticated', is_anonymous: false, app_metadata: {}, user_metadata: {} },
})
const step = m => console.log('✓', m)
const W = 640
const H = 480

// Draw the label in a browser, read the pixels, write a one-frame Y4M (I420).
async function makeLabelVideo(browser, code, file) {
  const page = await browser.newPage()
  await page.setContent('<canvas id="c" width="640" height="480"></canvas>')
  await page.addScriptTag({ path: require.resolve('jsbarcode/dist/JsBarcode.all.min.js') })
  const rgba = await page.evaluate(
    ([code, W, H]) => {
      const bar = document.createElement('canvas')
      // eslint-disable-next-line no-undef
      JsBarcode(bar, code, { format: 'CODE128', width: 3, height: 140, displayValue: true, margin: 20 })
      const c = document.getElementById('c')
      const g = c.getContext('2d')
      g.fillStyle = '#d8d4cc' // banner fabric around the sticker
      g.fillRect(0, 0, W, H)
      g.drawImage(bar, (W - bar.width) / 2, (H - bar.height) / 2)
      return Array.from(g.getImageData(0, 0, W, H).data)
    },
    [code, W, H],
  )
  await page.close()
  const Y = Buffer.alloc(W * H)
  const U = Buffer.alloc((W / 2) * (H / 2))
  const V = Buffer.alloc((W / 2) * (H / 2))
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const i = (y * W + x) * 4
      const [r, g, b] = [rgba[i], rgba[i + 1], rgba[i + 2]]
      Y[y * W + x] = Math.round(0.257 * r + 0.504 * g + 0.098 * b + 16)
      if (y % 2 === 0 && x % 2 === 0) {
        const j = (y / 2) * (W / 2) + x / 2
        U[j] = Math.round(-0.148 * r - 0.291 * g + 0.439 * b + 128)
        V[j] = Math.round(0.439 * r - 0.368 * g - 0.071 * b + 128)
      }
    }
  fs.writeFileSync(file, Buffer.concat([Buffer.from(`YUV4MPEG2 W${W} H${H} F10:1 Ip A1:1 C420jpeg\nFRAME\n`), Y, U, V]))
}

;(async () => {
  // A fresh product + unit of its own (earlier suites leave every unit out or lost).
  const [{ id: org }] = await q('select id from orgs order by created_at limit 1')
  const [prod] = await q(`insert into products (org_id, name) values ($1, 'Camera test banner') returning id`, [org])
  await q(`insert into units (org_id, product_id, code) values ($1, $2, 'CAM-TEST-01')`, [org, prod.id])
  const unit = { code: 'CAM-TEST-01', product_id: prod.id, name: 'Camera test banner' }
  const video = path.join(OUT, 'label.y4m')
  const maker = await chromium.launch()
  await makeLabelVideo(maker, unit.code, video)
  await maker.close()

  const browser = await chromium.launch({
    args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', `--use-file-for-fake-video-capture=${video}`],
  })
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true })
  await ctx.grantPermissions(['camera'], { origin: 'http://localhost:5190' })
  await ctx.addInitScript(s => localStorage.setItem('sb-localhost-auth-token', s), ownerSession)
  const page = await ctx.newPage()
  const errors = []
  page.on('pageerror', e => errors.push(e.message))

  // ── camera scan on Load & return
  const loads = async () =>
    Number((await q(`select count(*) from movements m join units u on u.id = m.unit_id where u.code = $1 and m.direction = 'out' and m.applied`, [unit.code]))[0].count)
  const before = await loads()
  await page.goto('http://localhost:5190/')
  await page.waitForSelector('h1:has-text("Overview")')
  await page.click('[data-nav-mobile="move"]')
  await page.click('[data-testid="dir-out"]')
  await page.click('[data-testid="open-camera"]')
  await page.waitForSelector('[data-testid="camera-panel"] video')
  await page.waitForSelector(`.camera-bar:has-text("${unit.code}")`, { timeout: 20000 })
  await page.waitForSelector(`.flash-title:has-text("Loaded")`)
  await page.screenshot({ path: path.join(OUT, 'camera-load.png') })
  // The label stays in view: it must not be loaded twice.
  await page.waitForTimeout(3000)
  for (let i = 0; i < 40 && (await loads()) === before; i++) await page.waitForTimeout(250)
  assert.equal(await loads(), before + 1, 'a label held in front of the camera is loaded once')
  await page.click('[data-testid="camera-close"]')
  await page.waitForSelector('[data-testid="camera-panel"]', { state: 'detached' })
  step('camera reads a printed label once and loads it')

  // ── camera find on Inventory
  await page.click('[data-nav-mobile="inventory"]')
  await page.click('[data-testid="inventory-camera"]')
  await page.waitForSelector(`tr.row-highlight[data-unit="${unit.code}"]`, { timeout: 20000 })
  step('camera finds a unit in Inventory')

  // ── replacement cost (owner)
  await page.click('[data-testid="edit-product"]')
  await page.fill('[data-testid="product-cost"]', '450')
  await page.click('button:has-text("Save")')
  await page.waitForSelector('.stat-hint:has-text("$450 each")')
  assert.equal(Number((await q('select unit_cost from products where id = $1', [unit.product_id]))[0].unit_cost), 450)
  await page.click(`[data-testid="manage-${unit.code}"]`)
  await page.waitForSelector('[data-testid="unit-cost"]:has-text("$450")')
  await page.waitForSelector('[data-testid="unit-photos"]')
  await page.click('.modal-x')
  await page.click('.breadcrumb')
  await page.waitForSelector('.stat-hint:has-text("worth")')
  step('owner sets a replacement cost; stock value shown')

  // ── usage report
  await page.click('[data-testid="view-usage"]')
  await page.waitForSelector('[data-testid="usage-table"]')
  const row = page.locator('[data-testid="usage-table"] tr', { hasText: unit.name })
  await row.waitFor()
  assert.ok((await row.innerText()).includes('1'), 'the camera load counts as a load')
  await page.screenshot({ path: path.join(OUT, 'usage.png'), fullPage: true })
  assert.ok(!(await row.innerText()).includes('buy more'), 'a single unit is not flagged as running out')
  await page.click('[data-testid="usage-idle"]')
  await page.waitForSelector(`[data-testid="usage-table"] tr:has-text("${unit.name}")`, { state: 'detached' })
  step('usage report counts loads; loaded product is not "not used"')

  assert.deepEqual(errors, [], 'no page errors')
  await browser.close()
  await pool.end()
  console.log('ALL CAMERA/USAGE E2E CHECKS PASSED')
})().catch(async e => {
  console.error('FAILED:', e.message)
  process.exit(1)
})
