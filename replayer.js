const { chromium } = require('playwright');
const path = require('path');

// Set the browser path to local directory
process.env.PLAYWRIGHT_BROWSERS_PATH = path.join(__dirname, 'browsers');

class PlaywrightReplayer {
  constructor() {
    this.browser = null;
    this.context = null;
    this.page = null;
  }

  async replay(actions, options = {}) {
    const {
      headless = false,
      slowMo = 500,
      screenshot = false
    } = options;

    try {
      // Launch browser
      this.browser = await chromium.launch({
        headless,
        slowMo
      });

      this.context = await this.browser.newContext({
        viewport: { width: 1280, height: 720 }
      });

      this.page = await this.context.newPage();

      const results = [];
      const screenshots = [];

      // Execute each action
      for (let i = 0; i < actions.length; i++) {
        const action = actions[i];
        console.log(`Executing action ${i + 1}/${actions.length}:`, action.type);

        try {
          await this.executeAction(action);

          results.push({
            index: i,
            action: action.type,
            status: 'success',
            timestamp: Date.now()
          });

          // Take screenshot if enabled
          if (screenshot) {
            const screenshotBuffer = await this.page.screenshot();
            screenshots.push({
              index: i,
              action: action.type,
              screenshot: screenshotBuffer.toString('base64')
            });
          }

          // Wait a bit between actions
          await this.page.waitForTimeout(300);

        } catch (error) {
          results.push({
            index: i,
            action: action.type,
            status: 'failed',
            error: error.message,
            timestamp: Date.now()
          });

          console.error(`Action ${i + 1} failed:`, error.message);
        }
      }

      // Keep browser open for a moment to see final result
      await this.page.waitForTimeout(2000);

      return {
        success: true,
        results,
        screenshots: screenshot ? screenshots : undefined,
        message: `Replay completed. ${results.filter(r => r.status === 'success').length}/${results.length} actions successful`
      };

    } catch (error) {
      return {
        success: false,
        error: error.message
      };
    } finally {
      // Close browser
      if (this.browser) {
        await this.browser.close();
        this.browser = null;
        this.context = null;
        this.page = null;
      }
    }
  }

  async executeAction(action) {
    // If it's a Playwright code action, execute it directly
    if (action.type === 'playwright-code' && action.code) {
      // Skip wrapper code (function declarations, closing brackets, etc.)
      if (action.code.includes('async () => {') ||
          action.code.includes('chromium.launch') ||
          action.code === '})()'||
          action.code === '}' ||
          action.code === '});') {
        console.log('Skipping wrapper code:', action.code);
        return;
      }

      await this.executePlaywrightCode(action.code);
      return;
    }

    // Fallback to old action types
    switch (action.type) {
      case 'navigate':
        await this.page.goto(action.url, { waitUntil: 'networkidle' });
        break;

      case 'click':
        await this.page.click(action.selector, { timeout: 10000 });
        break;

      case 'fill':
        await this.page.fill(action.selector, action.value, { timeout: 10000 });
        break;

      case 'press':
        await this.page.press(action.selector, action.key, { timeout: 10000 });
        break;

      case 'type':
        await this.page.type(action.selector, action.text, { delay: 100 });
        break;

      case 'select':
        await this.page.selectOption(action.selector, action.value);
        break;

      case 'check':
        await this.page.check(action.selector);
        break;

      case 'uncheck':
        await this.page.uncheck(action.selector);
        break;

      case 'hover':
        await this.page.hover(action.selector);
        break;

      case 'wait':
        await this.page.waitForTimeout(action.duration || 1000);
        break;

      case 'waitForSelector':
        await this.page.waitForSelector(action.selector, { timeout: 10000 });
        break;

      case 'screenshot':
        await this.page.screenshot({ path: action.path });
        break;

      default:
        console.warn(`Unknown action type: ${action.type}`);
    }
  }

  async executePlaywrightCode(code) {
    // Replace 'page.' with 'this.page.'
    let executableCode = code.replace(/\bpage\./g, 'this.page.');

    // Replace .fill() with .pressSequentially() to type character by character
    // This is important for search fields and autocomplete to work properly
    if (executableCode.includes('.fill(')) {
      // Add delay option to slow down typing (300ms between each character)
      executableCode = executableCode.replace(/\.fill\((['"])/g, '.pressSequentially($1');

      // Add delay parameter before the closing parenthesis
      executableCode = executableCode.replace(/\)$/, ', { delay: 300 })');

      console.log('Converted fill to pressSequentially with 300ms delay');
    }

    // Execute the code
    try {
      // Use eval in a safe context
      const AsyncFunction = Object.getPrototypeOf(async function(){}).constructor;
      const fn = new AsyncFunction('return ' + executableCode);
      await fn.call(this);
    } catch (error) {
      // If direct execution fails, try as an expression
      try {
        await eval(executableCode);
      } catch (err) {
        console.error('Failed to execute code:', executableCode);
        throw error;
      }
    }
  }

  async close() {
    if (this.browser) {
      await this.browser.close();
    }
  }
}

module.exports = PlaywrightReplayer;
