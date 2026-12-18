import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createCameraDeduper } from './cameraScan.js'

test('camera: a label held in view is accepted once', () => {
  const d = createCameraDeduper({ repeatMs: 2500 })
  assert.equal(d.accept('BAN-PAW45-01', 0), true)
  for (let t = 100; t <= 10000; t += 100) assert.equal(d.accept('BAN-PAW45-01', t), false)
})

test('camera: the same label is accepted again after leaving view', () => {
  const d = createCameraDeduper({ repeatMs: 2500 })
  assert.equal(d.accept('CAS-001', 0), true)
  assert.equal(d.accept('CAS-001', 2000), false)
  assert.equal(d.accept('CAS-001', 5000), true) // not seen for 3 s
})

test('camera: different labels are independent', () => {
  const d = createCameraDeduper({ repeatMs: 2500 })
  assert.equal(d.accept('A-1', 0), true)
  assert.equal(d.accept('B-2', 100), true)
  assert.equal(d.accept('A-1', 200), false)
  d.reset()
  assert.equal(d.accept('A-1', 300), true)
})
