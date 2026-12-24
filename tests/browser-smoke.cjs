const { chromium } = require('playwright');
const assert = require('node:assert/strict');

(async () => {
  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({ viewport: { width: 1365, height: 900 } });
  const pageErrors = [];
  page.on('pageerror', error => pageErrors.push(error.message));
  await page.route('https://*.supabase.co/**', route => route.abort());

  try {
    let loaded = false;
    for (let attempt = 0; attempt < 30; attempt++) {
      try {
        const response = await page.goto('http://127.0.0.1:4173', { waitUntil: 'domcontentloaded', timeout: 3000 });
        if (response && response.ok()) { loaded = true; break; }
      } catch (_) {}
      await new Promise(resolve => setTimeout(resolve, 300));
    }
    assert.ok(loaded, 'The K9 Archives page should load from the test server.');
    assert.match(await page.title(), /K9 Archives/i);

    // Breed Search opens its alphabetical Rolodex on tap and filters/selects without extra panels.
    const breedInput = page.locator('#breedSearchInput');
    await page.locator('.breed-home-panel .home-search button').click();
    await page.waitForFunction(() => {
      const panel = document.querySelector('#breedRollodex');
      return panel && !panel.hidden && document.querySelectorAll('#breedDirectoryList .breed-entry').length > 100;
    });
    const initialBreeds = await page.locator('#breedDirectoryList .breed-entry').allTextContents();
    assert.deepEqual(initialBreeds, [...initialBreeds].sort((a, b) => a.localeCompare(b)), 'The breed Rolodex must be alphabetical.');
    await breedInput.fill('French');
    const filteredBreeds = await page.locator('#breedDirectoryList .breed-entry').allTextContents();
    assert.ok(filteredBreeds.length >= 2, 'Typing should filter the breed Rolodex.');
    assert.ok(filteredBreeds.every(name => name.toLowerCase().includes('french')), 'Filtered results must match the typed breed text.');
    await page.locator('#breedDirectoryList .breed-entry', { hasText: 'French Terrier' }).click();
    assert.equal(await breedInput.inputValue(), 'French Terrier', 'Selecting a breed must fill the search field.');
    assert.equal(await page.locator('#breedRollodex').isVisible(), false, 'Selecting a breed must close the Rolodex.');

    // Main navigation remains responsive.
    await page.locator('nav [data-view="archives"]').click();
    assert.ok(await page.locator('#archives').evaluate(el => el.classList.contains('active')));
    await page.locator('nav [data-view="mydogs"]').click();
    assert.ok(await page.locator('#mydogs').evaluate(el => el.classList.contains('active')));
    await page.locator('nav [data-view="certificate"]').click();
    assert.ok(await page.locator('#certificate').evaluate(el => el.classList.contains('active')));
    await page.locator('nav [data-view="account"]').click();
    assert.ok(await page.locator('#account').evaluate(el => el.classList.contains('active')));
    assert.equal(await page.locator('#account #supabaseUrl, #account #supabaseAnon').count(), 0, 'Member Account must not expose database connection fields.');
    assert.equal(await page.locator('#account').getByRole('button', { name: 'Sign in' }).count(), 1);
    assert.equal(await page.locator('#account').getByRole('button', { name: 'Create account' }).count(), 1);
    assert.equal(await page.locator('#account').getByRole('button', { name: 'Forgot password?' }).count(), 1, 'Members must have a password recovery option.');
    assert.equal(await page.locator('#account').getByRole('button', { name: 'Sign out' }).count(), 0, 'Sign out belongs in the signed-in member workspace, not Account.');
    assert.equal(await page.locator('#memberSignOut').count(), 1, 'Signed-in members retain a sign-out control in their workspace.');
    assert.doesNotMatch(await page.locator('#account').innerText(), /shared database connection|supabase project url|publishable \/ anon key/i, 'Account page is reserved for member authentication.');

    // Every tap on the same focused field must start a fresh voice session.
    await page.evaluate(() => {
      window.__speechTranscript = '';
      if (navigator.mediaDevices?.getUserMedia) {
        Object.defineProperty(navigator.mediaDevices, 'getUserMedia', {
          value: () => Promise.reject(new Error('No physical microphone in the browser test.')),
          configurable: true
        });
      }
      window.SpeechRecognition = class {
        start() {
          const transcript = window.__speechTranscript;
          setTimeout(() => {
            if (this.onresult) this.onresult({ resultIndex: 0, results: [{ isFinal: true, 0: { transcript, confidence: 0.99 } }] });
            if (this.onend) this.onend();
          }, 0);
        }
        stop() { if (this.onend) this.onend(); }
      };
    });

    // Breed Search keeps its secondary tap-to-speak behavior while the Rolodex remains available.
    await page.evaluate(() => show('home'));
    await page.evaluate(() => { window.__speechTranscript = 'American Bulldog'; });
    await page.locator('#breedSearchInput').click();
    try {
      await page.waitForFunction(() => {
        const input = document.querySelector('#breedSearchInput');
        return input && input.value === 'American Bulldog';
      }, { timeout: 5000 });
    } catch (error) {
      const state = await page.evaluate(() => ({
        value: document.querySelector('#breedSearchInput')?.value,
        status: document.querySelector('#breedVoiceStatus')?.textContent,
        statusHidden: document.querySelector('#breedVoiceStatus')?.hidden,
        recognitionActive: !!window.k9Recognition,
        recognitionTarget: window.k9RecognitionTargetId,
        speechSupported: !!(window.SpeechRecognition || window.webkitSpeechRecognition),
        rollodexHidden: document.querySelector('#breedRollodex')?.hidden
      }));
      throw new Error('Public breed voice did not populate the field. State: ' + JSON.stringify(state) + '; page errors: ' + JSON.stringify(pageErrors) + '; original: ' + error.message);
    }
    assert.match(await page.locator('#breedVoiceStatus').textContent(), /Breed understood|Heard:|Understanding your speech|Listening/i);

    // Canine Search uses its own intelligent public voice path and never opens member authentication.
    await page.evaluate(() => { window.__speechTranscript = 'Canine Search Voice'; });
    await page.locator('#homeSearch').click();
    await page.waitForFunction(() => document.querySelector('#homeSearch')?.value === 'Canine Search Voice');

    // Double-tapping a public search field must not invoke authenticated guided form entry.
    await page.evaluate(() => {
      window.SpeechRecognition = class {
        start() {}
        stop() { if (this.onend) this.onend(); }
      };
    });
    await page.locator('#homeSearch').dblclick();
    await page.waitForTimeout(30);
    assert.equal(await page.evaluate(() => k9GuidedVoiceMode), false, 'Public search fields must not enter authenticated guided mode.');
    // Restore the transcript-producing recognizer for the Add a Dog voice workflow.
    await page.evaluate(() => {
      window.SpeechRecognition = class {
        start() {
          const transcript = window.__speechTranscript;
          setTimeout(() => {
            if (this.onresult) this.onresult({ resultIndex: 0, results: [{ isFinal: true, 0: { transcript, confidence: 0.99 } }] });
            if (this.onend) this.onend();
          }, 0);
        }
        stop() { if (this.onend) this.onend(); }
      };
      // This UI test checks dictation and field normalization, not the signed-in AI correction API.
      window.k9SmartVoiceResult = async text => ({ text: normalizeSpokenSpelling(text), smart: false });
    });

    // Add a Dog defaults to voice; corrections never require switching to manual.
    await page.locator('nav [data-view="add"]').click();
    assert.equal(await page.locator('#voiceEntryMode').getAttribute('aria-pressed'), 'true');
    const voiceField = page.locator('#k9Tree_dog');
    for (const [transcript, expected] of [
      ["Jones's Hublot", "Jones' Hublot"],
      ["Jones's Hublot H U E B L O T", "Jones' HUEBLOT"],
      ["Jones's H-U-E-B-L-O-T", "Jones' HUEBLOT"],
      ["Jones's Hublot H U E B L O T", "Jones' HUEBLOT"]
    ]) {
      await page.evaluate(value => { window.__speechTranscript = value; }, transcript);
      await voiceField.click();
      await page.waitForFunction(expected => {
        const input = document.querySelector('#k9Tree_dog');
        const status = document.querySelector('#voiceStatus');
        return input.value === expected && status.textContent.includes('Review the text before saving.');
      }, expected);
    }
    assert.equal(await voiceField.inputValue(), "Jones' HUEBLOT", 'The spelled correction must replace the misheard word and apply the standard English possessive punctuation.');
    assert.match(await page.locator('#voiceStatus').textContent(), /Review the text before saving/);

    // standard English possessive punctuation is applied to voice transcription.
    for (const [transcript, expected] of [
      ["Jones's Hublot", "Jones' Hublot"],
      ["Joneses Hublot", "Jones' Hublot"],
      ["Thomases Hublot", "Thomas' Hublot"],
      ["Jameses Hublot", "James' Hublot"],
      ["Ashley's Hublot", "Ashley's Hublot"],
      ["Tomlin's Hublot", "Tomlin's Hublot"]
    ]) {
      await page.evaluate(value => { window.__speechTranscript = value; }, transcript);
      await voiceField.click();
      await page.waitForFunction(() => document.querySelector('#k9Tree_dog').value.length > 0);
      await page.waitForTimeout(30);
      assert.equal(await voiceField.inputValue(), expected, 'Voice possessive normalization: ' + transcript);
    }

    await page.locator('#manualEntryMode').click();
    assert.equal(await page.locator('#manualEntryMode').getAttribute('aria-pressed'), 'true');
    // Manual entry applies the same clean surname possessive convention on blur.
    await page.locator('#k9Tree_dog').fill("Jones's Hublot");
    await page.locator('#k9Tree_dog').evaluate(el => el.blur());
    assert.equal(await page.locator('#dogName').inputValue(), "Jones' Hublot");
    await page.locator('#k9Tree_dog').fill('Thomases Hublot');
    await page.locator('#k9Tree_dog').evaluate(el => el.blur());
    assert.equal(await page.locator('#dogName').inputValue(), "Thomas' Hublot");
    await page.locator('#k9Tree_dog').fill('Jameses Hublot');
    await page.locator('#k9Tree_dog').evaluate(el => el.blur());
    assert.equal(await page.locator('#dogName').inputValue(), "James' Hublot");
    await page.locator('#k9Tree_dog').fill("Ashley's Hublot");
    await page.locator('#k9Tree_dog').evaluate(el => el.blur());
    assert.equal(await page.locator('#dogName').inputValue(), "Ashley's Hublot");
    await page.locator('#k9Tree_dog').fill('K9 Health Check Test');
    await page.locator('#dogBreed').fill('French Terrier');
    await page.locator('#dogSex').selectOption('Male');
    await page.locator('#dogDob').fill('2024-01-15');
    await page.locator('#dogKennel').fill('Health Check Kennel');
    await page.locator('#dogReg').fill('K9-TEST-001');
    await page.locator('#k9Tree_sire').fill('Test Sire');
    await page.locator('#k9Tree_dam').fill('Test Dam');
    assert.equal(await page.locator('#add input[type="file"]').count(), await page.locator('#pedigreeEntryTree .k9-entry-photo-row input[type="file"]').count(), 'Photo uploads must be limited to the optional pedigree-square photos.');
    assert.equal(await page.locator('#add input[type="url"]').count(), 0, 'Add a Dog must not offer URL imports.');
    assert.deepEqual(await page.locator('#requestedGenerations option').evaluateAll(options => options.map(o => o.value)), ['3','4','5','6','7','8','9','10'], 'All pedigree depths from three through ten should be offered.');
    assert.equal(await page.locator('.credit-package').count(), 3, 'The Credit Center should show only the three approved purchase packages.');
    const packagePanel = page.locator('.credit-package-grid');
    assert.match(await packagePanel.innerText(), /1 Credit/);
    assert.match(await packagePanel.innerText(), /\$1\.00/);
    assert.match(await packagePanel.innerText(), /5 Credits/);
    assert.match(await packagePanel.innerText(), /\$4\.00/);
    assert.match(await packagePanel.innerText(), /15 Credits/);
    assert.match(await packagePanel.innerText(), /\$10\.00/);
    assert.doesNotMatch(await packagePanel.innerText(), /10 Credits|20 Credits/);
    assert.match(await packagePanel.innerText(), /Save \$5/);
    assert.match(await page.locator('.credit-depth-grid').innerText(), /01–05 GENERATIONS[\s\S]*1[\s\S]*Credit[\s\S]*06–10 GENERATIONS[\s\S]*2[\s\S]*Credits/);
    for (const depth of ['3','5','6','7','8','10']) {
      await page.locator('#requestedGenerations').selectOption(depth);
      assert.equal(await page.locator('#requestedGenerations').inputValue(), depth, `Depth selector should retain ${depth} generations.`);
      assert.equal(await page.locator('#selectedDepthCost').textContent(), Number(depth) <= 5 ? '1 Credit' : '2 Credits', `Depth ${depth} should show the correct credit cost.`);
      assert.equal(await page.locator('#selectedDepthTier').textContent(), Number(depth) <= 5 ? '1–5 generations' : '6–10 generations');
      assert.equal(await page.locator('#pedigreeEntryTree .k9-tree-column').count(), Number(depth), `Depth ${depth} should render the matching number of pedigree generations.`);
    }
    await page.evaluate(() => {
      state.dogs = [{ id: 'smoke-record', name: 'Pedigree Smoke Test', breed: 'French Terrier', sex: 'Male', sire_name: 'Smoke Sire', dam_name: 'Smoke Dam', kennel: 'Test Kennel', registration: 'K9-SMOKE-01', date_of_birth: '2024-01-15', review_status: 'pending_review', pedigree_data: { version: 2, pedigree: { sire: 'Smoke Sire', dam: 'Smoke Dam' }, ancestors: { sire_sire: 'Grand Sire', dam_sire: 'Grand Sire' }, requested_generations: 5, photos: {} } }];
      renderDogs();
      show('mydogs');
    });
    await page.locator('#dogList').getByRole('button', { name: 'Open record' }).click();
    assert.equal(await page.locator('#pedigreeDetailPanel').isVisible(), true, 'Opening a dog should display its record details.');
    assert.equal(await page.locator('#detailDogTitle').textContent(), 'Pedigree Smoke Test');
    assert.equal(await page.locator('.pedigree-heritage').count(), 1, 'Every opened dog record should show the natural pedigree library template.');
    assert.match(await page.locator('.pedigree-heritage').innerText(), /K9 ARCHIVES · PEDIGREE/);
    const printLock = page.locator('.pedigree-heritage-actions').getByRole('button', { name: 'PAID PRINT COPY · LOCKED' });
    assert.equal(await printLock.count(), 1, 'The pedigree print action must remain visibly locked until secure paid generation is available.');
    await printLock.click();
    assert.equal(await page.locator('#certificate').isVisible(), true, 'The locked print action should route to the Print Studio.');
    assert.match(await page.locator('#certificate').innerText(), /locked|coming soon|payment activation/i, 'The Print Studio must clearly communicate that paid printing is not active.');
    await page.locator('nav [data-view="mydogs"]').click();
    await page.locator('#pedigreeDetailPanel').getByRole('button', { name: 'ANALYZE PEDIGREE' }).click();
    assert.equal(await page.locator('#pedigreeanalysis').evaluate(el => el.classList.contains('active')), true, 'Pedigree analysis must open as its own page after a record is saved.');
    assert.match(await page.locator('#pedigreeAnalysisContent').innerText(), /Common Ancestor Candidates/);
    assert.match(await page.locator('#pedigreeAnalysisContent').innerText(), /Grand Sire/);
    await page.locator('#pedigreeanalysis').getByRole('button', { name: /BACK TO PEDIGREE/ }).click();
    assert.equal(await page.locator('#detailDogTitle').textContent(), 'Pedigree Smoke Test');
    await page.locator('#detailDogContent details.pedigree-editor > summary').click();
    assert.equal(await page.locator('#detailDogContent details.pedigree-editor').evaluate(el => el.open), true, 'The saved pedigree editor should expand after returning to the record.');

    assert.equal(await page.locator('#detailName_sire_sire').inputValue(), 'Grand Sire');
    assert.equal(await page.locator('#detailGeneration').inputValue(), '5');
    assert.equal(await page.locator('#detailGeneration option').count(), 8);
    assert.equal(await page.locator('#extendedAncestorFields details').count(), 2, 'A five-generation pedigree should expose generations four and five.');
    assert.equal(await page.locator('#extendedAncestorFields details').first().locator('summary').textContent(), 'Generation 4 · 8 ancestors');
    assert.ok(await page.locator('#detailVoiceStatus').isVisible(), 'The expanded pedigree editor must show its own voice-entry status.');
    assert.match(await page.locator('#detailDogContent').innerText(), /Tap any parent, grandparent, or deeper ancestor name field to speak/i);
    for (const [selector, transcript] of [
      ['#detailName_sire', 'Voice Entered Sire'],
      ['#detailName_dam', 'Voice Entered Dam'],
      ['#detailName_sire_sire', 'Voice Entered Grand Sire'],
      ['#ancestorPath_sire_sire_sire', 'Voice Entered Generation Four Ancestor']
    ]) {
      await page.evaluate(value => { window.__speechTranscript = value; }, transcript);
      await page.locator(selector).click();
      await page.waitForFunction(({selector, transcript}) => document.querySelector(selector)?.value === transcript, {selector, transcript});
    }
    assert.match(await page.locator('#detailVoiceStatus').textContent(), /Updated field to/);
    await page.locator('#detailGeneration').selectOption('8');
    const generationEightPath = '#ancestorPath_sire_sire_sire_sire_sire_sire_sire';
    assert.equal(await page.locator(generationEightPath).count(), 1, 'Eight-generation ancestor positions must be available for voice entry.');
    await page.evaluate(value => { window.__speechTranscript = value; }, 'Voice Entered Generation Eight Ancestor');
    await page.locator(generationEightPath).click();
    await page.waitForFunction(({selector, transcript}) => document.querySelector(selector)?.value === transcript, {selector: generationEightPath, transcript: 'Voice Entered Generation Eight Ancestor'});
    assert.equal(await page.locator('#detailPhoto_dog').getAttribute('type'), 'file');
    assert.equal(await page.locator('#detailPhoto_dog').isVisible(), false, 'Photo pickers must stay out of the pedigree interface until requested.');
    assert.equal(await page.locator('#photoAction_sire_sire').isVisible(), false, 'Grandparent photo actions must remain tucked away until that ancestor is selected.');
    await page.locator('#detailName_sire_sire').focus();
    assert.equal(await page.locator('#photoAction_sire_sire').isVisible(), true, 'Selecting an ancestor name should reveal its optional photo action.');
    assert.equal(await page.locator('#detailDogContent').getByRole('button', { name: '＋ Add photo (optional)' }).count(), 7, 'Only the selected ancestor should reveal a photo action; other photo actions stay hidden.');
    await page.locator('#extendedAncestorFields details').first().locator('summary').click();
    await page.locator('#ancestorPath_sire_sire_sire').focus();
    assert.equal(await page.locator('#photoAction_sire_sire_sire').isVisible(), true, 'Deeper ancestors must also reveal their own optional photo action when selected.');
    assert.equal(await page.locator('#detailPhoto_sire_sire_sire').isVisible(), false, 'Deeper ancestor file pickers must remain hidden until the user requests a photo.');
    await page.locator('#pedigreeDetailPanel').getByRole('button', { name: 'Back to library' }).first().click();
    await page.locator('#pedigreesTab').click();
    await page.locator('#pedigreeList .pedigree-library-card').click();
    assert.equal(await page.locator('#detailDogTitle').textContent(), 'Pedigree Smoke Test', 'Pedigree library cards must open the selected dog.');
    await page.locator('#pedigreeDetailPanel').getByRole('button', { name: 'Back to library' }).first().click();

    assert.equal(await page.locator('#dogSire').inputValue(), 'Test Sire');
    assert.equal(await page.locator('#dogDam').inputValue(), 'Test Dam');
    await page.locator('nav [data-view="add"]').click();
    await page.locator('#voiceEntryMode').click();
    assert.equal(await page.locator('#voiceEntryMode').getAttribute('aria-pressed'), 'true');
    await page.locator('#manualEntryMode').click();

    // Save path must fail safely to sign-in when no session exists, not throw a JS error.
    page.once('dialog', dialog => dialog.accept());
    await page.getByRole('button', { name: 'Save Dog Record' }).click();
    await page.waitForTimeout(250);
    assert.ok(await page.locator('#account').evaluate(el => el.classList.contains('active')));

    assert.deepEqual(pageErrors, [], 'The app must not throw uncaught browser JavaScript errors.');
    console.log('Browser smoke tests passed: navigation, voice/manual pedigree entry, 3–10 generation depth, approved credit packages, pedigree editing, and unauthenticated save handling.');
  } finally {
    await browser.close();
  }
})().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
