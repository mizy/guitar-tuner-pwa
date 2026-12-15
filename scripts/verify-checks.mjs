export default async function verifyChecks({ page, assert, screenshot }) {
  const results = []
  const reason = (error) => (error instanceof Error ? error.message : String(error))

  async function step(id, fn) {
    try {
      const detail = await fn()
      results.push({ id, status: 'pass', detail: detail ?? '' })
    } catch (error) {
      results.push({ id, status: 'fail', detail: reason(error) })
    }
  }

  const hintOf = () =>
    page.evaluate(() => {
      const svg = document.querySelector('#headstock .headstock-svg')
      return {
        hint: svg?.dataset.hint,
        hintText: document.querySelector('.hs-peg-group.is-selected .hs-hint-text')?.textContent?.trim(),
        playing: document.querySelectorAll('.hs-string-group.is-playing').length,
        selectedString: document.querySelector('.hs-string-group.is-selected')?.getAttribute('data-string'),
      }
    })

  await step('peg-select', async () => {
    await page.locator('.hs-peg-group[data-string="5"] .hs-bushing').click()
    await page.waitForTimeout(100)
    const note = (await page.textContent('#target-note'))?.trim()
    assert(note === 'A2', `expected A2 after selecting 5th peg, got ${note}`)
    const sub = (await page.textContent('#target-sub'))?.trim() ?? ''
    assert(sub.includes('110.00 Hz'), `expected 110.00 Hz subtitle, got ${sub}`)
    const { hint, playing, selectedString } = await hintOf()
    assert(selectedString === '5', `expected string 5 selected, got ${selectedString}`)
    assert(hint === 'idle', `peg select should not audition, got hint ${hint}`)
    assert(playing === 0, `peg select should not animate a playing string, got ${playing}`)
    return `5 弦弦钮 → ${note} (${sub})，不试听`
  })

  await step('string-audition', async () => {
    await page.click('.hs-string-group[data-string="1"]')
    await page.waitForTimeout(180)
    const note = (await page.textContent('#target-note'))?.trim()
    assert(note === 'E4', `expected E4 after clicking 1st string, got ${note}`)
    let state = await hintOf()
    assert(state.selectedString === '1', `expected string 1 selected, got ${state.selectedString}`)
    assert(state.hint === 'audition', `expected audition hint, got ${state.hint}`)
    assert((state.hintText ?? '').includes('试听'), `expected 试听 pill, got ${state.hintText}`)
    assert(state.playing === 1, `expected one playing string, got ${state.playing}`)
    await screenshot('tuner-audition.png')

    // 再点同一根弦钮停掉试听，同时保持选中
    await page.locator('.hs-peg-group[data-string="1"] .hs-bushing').click()
    await page.waitForTimeout(120)
    state = await hintOf()
    assert(state.hint === 'idle', `tone should stop after peg click, got ${state.hint}`)
    assert(state.playing === 0, `playing class should clear after stop, got ${state.playing}`)
    return '点琴弦 1 弦 → E4 + ♪ 试听；点弦钮停止'
  })

  await step('headstock-peg-click', async () => {
    await page.locator('.hs-peg-group[data-string="4"] .hs-bushing').click()
    await page.waitForTimeout(100)
    const note = (await page.textContent('#target-note'))?.trim()
    assert(note === 'D3', `expected D3 after clicking 4th peg, got ${note}`)
    return `4 弦弦钮 → ${note}`
  })

  await step('headstock-mapping', async () => {
    const geometry = await page.evaluate(() => {
      const pegs = {}
      document.querySelectorAll('.hs-peg-group').forEach((group) => {
        const number = group.getAttribute('data-string')
        const core = group.querySelector('.hs-post-core')
        pegs[number] = {
          cx: Number(core?.getAttribute('cx')),
          cy: Number(core?.getAttribute('cy')),
        }
      })
      return pegs
    })
    assert(geometry['4'].cy < geometry['5'].cy && geometry['5'].cy < geometry['6'].cy, 'left pegs should be 4/5/6 top to bottom')
    assert(geometry['3'].cy < geometry['2'].cy && geometry['2'].cy < geometry['1'].cy, 'right pegs should be 3/2/1 top to bottom')
    assert(geometry['4'].cx < 180 && geometry['5'].cx < 180 && geometry['6'].cx < 180, '4/5/6 should be on the left side')
    assert(geometry['3'].cx > 180 && geometry['2'].cx > 180 && geometry['1'].cx > 180, '3/2/1 should be on the right side')
    return JSON.stringify(geometry)
  })

  await step('preset-drop-d', async () => {
    await page.selectOption('#tuning-select', 'drop-d')
    await page.locator('.hs-peg-group[data-string="6"] .hs-bushing').click()
    await page.waitForTimeout(100)
    const note = (await page.textContent('#target-note'))?.trim()
    assert(note === 'D2', `expected D2 for Drop D 6th string, got ${note}`)
    const selectedPreset = await page.locator('#tuning-select').inputValue()
    assert(selectedPreset === 'drop-d', `unexpected preset value: ${selectedPreset}`)
    await page.selectOption('#tuning-select', 'standard')
    await page.locator('.hs-peg-group[data-string="6"] .hs-bushing').click()
    return `Drop D → 6 弦 ${note}`
  })

  await step('a4-calibration', async () => {
    await page.selectOption('#a4-select', '432')
    await page.waitForTimeout(100)
    const sub = (await page.textContent('#target-sub'))?.trim() ?? ''
    assert(sub.includes('80.91 Hz'), `expected 80.91 Hz for E2 at A4=432, got ${sub}`)
    await page.selectOption('#a4-select', '440')
    return sub
  })

  await step('headstock-only-ui', async () => {
    const strings = await page.locator('.hs-string-group').count()
    const pegs = await page.locator('.hs-peg-group').count()
    const knobCount = await page.locator('.hs-knob-body').count()
    const headstocks = await page.locator('.headstock-svg').count()
    const extraToneUi = await page.locator('#string-chips, #ref-tone').count()
    assert(strings === 6, `expected 6 strings, got ${strings}`)
    assert(pegs === 6, `expected 6 pegs, got ${pegs}`)
    assert(knobCount === 6, `expected 6 tuner knobs, got ${knobCount}`)
    assert(headstocks === 1, `expected exactly one headstock, got ${headstocks}`)
    assert(extraToneUi === 0, `separate string chips / ref-tone button should be gone, got ${extraToneUi}`)
    return `${headstocks} 个琴头 / ${strings} 根弦 / ${pegs} 个弦钮，无额外试听控件`
  })

  await step('help-dialog', async () => {
    const steps = await page.locator('.help-steps li').count()
    assert(steps === 4, `expected 4 help steps, got ${steps}`)
    const text = (await page.textContent('#help-dialog')) ?? ''
    assert(text.includes('点琴弦') && text.includes('试听'), 'help should explain clicking a string to audition')
    const openBefore = await page.locator('#help-dialog').evaluate((dialog) => dialog.hasAttribute('open'))
    assert(!openBefore, 'help dialog should start closed')
    await page.click('#help-open')
    await page.waitForTimeout(120)
    const openAfter = await page.locator('#help-dialog').evaluate((dialog) => dialog.hasAttribute('open'))
    assert(openAfter, 'help dialog should open from ? button')
    await screenshot('help-dialog.png')
    await page.click('#help-close')
    await page.waitForTimeout(100)
    const openClosed = await page.locator('#help-dialog').evaluate((dialog) => dialog.hasAttribute('open'))
    assert(!openClosed, 'help dialog should close from close button')
    return `${steps} 步说明，? 按钮可开合`
  })

  await step('meter-idle-clean', async () => {
    const state = await page.getAttribute('#meter-card', 'data-state')
    assert(state === 'idle', `expected idle meter before mic start, got ${state}`)
    const needle = await page.getAttribute('.gauge-needle', 'transform')
    assert((needle ?? '').startsWith('rotate(0'), `expected needle at 0, got ${needle}`)
    const hintVisible = await page.locator('.hs-peg-group.is-selected .hs-hint').evaluate((el) => getComputedStyle(el).opacity)
    assert(hintVisible === '0', `hint pill should be hidden when idle, got opacity ${hintVisible}`)
    return `meter=${state}, needle=${needle}`
  })

  return results
}
