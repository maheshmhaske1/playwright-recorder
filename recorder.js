const { chromium } = require('playwright');
const fs = require('fs').promises;
const path = require('path');

// Set the browser path to local directory
process.env.PLAYWRIGHT_BROWSERS_PATH = path.join(__dirname, 'browsers');

class PlaywrightRecorder {
  constructor() {
    this.browser = null;
    this.context = null;
    this.page = null;
    this.actions = [];
    this.isRecording = false;
  }

  async startRecording(url) {
    try {
      console.log('=== Starting Recording ===');
      console.log('URL:', url);

      this.actions = [];
      this.isRecording = true;

      console.log('Launching browser...');
      // Launch browser with visible GUI
      this.browser = await chromium.launch({
        headless: false,
        slowMo: 100 // Slow down actions for better visibility
      });
      console.log('Browser launched successfully');

      console.log('Creating browser context...');
      this.context = await this.browser.newContext({
        viewport: { width: 1280, height: 720 }
      });
      console.log('Browser context created');

      console.log('Creating new page...');
      this.page = await this.context.newPage();
      console.log('New page created');

      // Record navigation
      this.actions.push({
        type: 'navigate',
        url: url,
        timestamp: Date.now()
      });

      console.log('Navigating to URL:', url);

      // Enable console logging from the page
      this.page.on('console', msg => {
        console.log('PAGE LOG:', msg.text());
      });

      await this.page.goto(url, { waitUntil: 'domcontentloaded' });
      console.log('Navigation complete');

      // Listen to various events
      console.log('Setting up event listeners...');
      await this.setupEventListeners();
      console.log('Event listeners setup complete');

      console.log('=== Recording Started Successfully ===');
      return { success: true, message: 'Recording started' };
    } catch (error) {
      console.error('=== ERROR in startRecording ===');
      console.error('Error message:', error.message);
      console.error('Error stack:', error.stack);
      console.error('Error details:', error);
      return { success: false, error: error.message };
    }
  }

  async setupEventListeners() {
    console.log('Setting up event listeners...');

    // Re-inject script on every page load (handles navigation)
    this.page.on('load', async () => {
      console.log('Page loaded, injecting recording script...');
      await this.injectRecordingScript();
    });

    // Listen to page navigation
    this.page.on('framenavigated', async (frame) => {
      if (frame === this.page.mainFrame()) {
        const url = frame.url();
        console.log('Page navigated to:', url);

        this.actions.push({
          type: 'navigate',
          url: url,
          timestamp: Date.now()
        });
      }
    });

    // Initial injection
    await this.injectRecordingScript();
  }

  async injectRecordingScript() {
    try {
      await this.page.evaluate(() => {
        // Prevent re-injection
        if (window.__recordingInjected) {
          return;
        }
        window.__recordingInjected = true;

        console.log('Recording script injected');
        // Store actions in page context
        window.__recordedActions = window.__recordedActions || [];

        // Click events
        document.addEventListener('click', (e) => {
          const element = e.target;
          const selector = getSelector(element);

          console.log('Click recorded:', selector);
          window.__recordedActions.push({
            type: 'click',
            selector: selector,
            text: element.innerText?.substring(0, 50),
            timestamp: Date.now()
          });
        }, true);

        // Input events (better handling)
        const inputTracking = new Map();
        document.addEventListener('input', (e) => {
          const element = e.target;
          const selector = getSelector(element);

          // Debounce input events
          if (inputTracking.has(selector)) {
            clearTimeout(inputTracking.get(selector));
          }

          inputTracking.set(selector, setTimeout(() => {
            console.log('Input recorded:', selector, element.value);
            window.__recordedActions.push({
              type: 'fill',
              selector: selector,
              value: element.value,
              timestamp: Date.now()
            });
            inputTracking.delete(selector);
          }, 500)); // Wait 500ms after user stops typing
        }, true);

        // Paste events
        document.addEventListener('paste', (e) => {
          const element = e.target;
          const selector = getSelector(element);

          // Get pasted data
          const pastedData = e.clipboardData.getData('text');

          setTimeout(() => {
            console.log('Paste recorded:', selector, element.value);
            window.__recordedActions.push({
              type: 'fill',
              selector: selector,
              value: element.value || pastedData,
              timestamp: Date.now()
            });
          }, 100); // Small delay to ensure value is set
        }, true);

        // Change events (for selects, checkboxes, radio buttons)
        document.addEventListener('change', (e) => {
          const element = e.target;
          const selector = getSelector(element);

          if (element.type === 'checkbox') {
            console.log('Checkbox recorded:', selector, element.checked);
            window.__recordedActions.push({
              type: element.checked ? 'check' : 'uncheck',
              selector: selector,
              timestamp: Date.now()
            });
          } else if (element.type === 'radio') {
            console.log('Radio recorded:', selector);
            window.__recordedActions.push({
              type: 'check',
              selector: selector,
              timestamp: Date.now()
            });
          } else if (element.tagName === 'SELECT') {
            console.log('Select recorded:', selector, element.value);
            window.__recordedActions.push({
              type: 'select',
              selector: selector,
              value: element.value,
              timestamp: Date.now()
            });
          }
        }, true);

        // Keyboard events
        document.addEventListener('keydown', (e) => {
          if (e.key === 'Enter') {
            const element = e.target;
            const selector = getSelector(element);

            console.log('Enter key recorded:', selector);
            window.__recordedActions.push({
              type: 'press',
              selector: selector,
              key: 'Enter',
              timestamp: Date.now()
            });
          }
        }, true);

        // Helper function to generate a unique selector
        function getSelector(element) {
          // Try ID first
          if (element.id) {
            return `#${element.id}`;
          }

          // Try name attribute
          if (element.name) {
            return `[name="${element.name}"]`;
          }

          // Try data-test-id or similar
          for (let attr of element.attributes) {
            if (attr.name.startsWith('data-test') || attr.name.startsWith('data-qa')) {
              return `[${attr.name}="${attr.value}"]`;
            }
          }

          // Try other data attributes
          for (let attr of element.attributes) {
            if (attr.name.startsWith('data-') && attr.value) {
              return `[${attr.name}="${attr.value}"]`;
            }
          }

          // Try placeholder
          if (element.placeholder) {
            return `[placeholder="${element.placeholder}"]`;
          }

          // Try aria-label
          if (element.getAttribute('aria-label')) {
            return `[aria-label="${element.getAttribute('aria-label')}"]`;
          }

          // Try type attribute for inputs
          if (element.type && element.tagName === 'INPUT') {
            return `input[type="${element.type}"]`;
          }

          // Use tag with class
          if (element.className && typeof element.className === 'string') {
            const classes = element.className.trim().split(/\s+/).filter(c => c.length > 0);
            if (classes.length > 0) {
              return `${element.tagName.toLowerCase()}.${classes[0]}`;
            }
          }

          // Fallback to tag with text content
          if (element.innerText && element.innerText.length < 50) {
            const text = element.innerText.trim().replace(/"/g, '\\"');
            return `${element.tagName.toLowerCase()}:has-text("${text}")`;
          }

          // Last resort: CSS path
          const path = [];
          let current = element;
          while (current && current.tagName) {
            let selector = current.tagName.toLowerCase();
            if (current.id) {
              selector += `#${current.id}`;
              path.unshift(selector);
              break;
            }

            let sibling = current;
            let nth = 1;
            while (sibling.previousElementSibling) {
              sibling = sibling.previousElementSibling;
              if (sibling.tagName === current.tagName) {
                nth++;
              }
            }

            if (nth > 1) {
              selector += `:nth-of-type(${nth})`;
            }

            path.unshift(selector);
            current = current.parentElement;

            if (path.length > 5) break; // Limit depth
          }

          return path.join(' > ');
        }
      });
      console.log('Recording script injected successfully');
    } catch (error) {
      console.error('Error injecting recording script:', error);
    }
  }

  async stopRecording() {
    try {
      if (!this.isRecording) {
        return { success: false, error: 'No recording in progress' };
      }

      // Get recorded actions from the page
      const pageActions = await this.page.evaluate(() => {
        return window.__recordedActions || [];
      });

      // Merge with navigation action
      this.actions = [...this.actions, ...pageActions];

      // Clean up duplicate actions (e.g., multiple rapid inputs)
      this.actions = this.deduplicateActions(this.actions);

      this.isRecording = false;

      // Close browser
      if (this.browser) {
        await this.browser.close();
        this.browser = null;
        this.context = null;
        this.page = null;
      }

      return {
        success: true,
        actions: this.actions,
        count: this.actions.length
      };
    } catch (error) {
      return { success: false, error: error.message };
    }
  }

  deduplicateActions(actions) {
    const deduplicated = [];

    for (let i = 0; i < actions.length; i++) {
      const current = actions[i];
      const next = actions[i + 1];

      // Skip duplicate fills on the same selector
      if (current.type === 'fill' && next?.type === 'fill' &&
          current.selector === next.selector) {
        continue;
      }

      deduplicated.push(current);
    }

    return deduplicated;
  }

  async saveRecording(filename) {
    try {
      const recordingsDir = path.join(__dirname, 'recordings');

      // Create recordings directory if it doesn't exist
      try {
        await fs.mkdir(recordingsDir, { recursive: true });
      } catch (err) {
        // Directory might already exist
      }

      const filepath = path.join(recordingsDir, `${filename}.json`);
      await fs.writeFile(filepath, JSON.stringify(this.actions, null, 2));

      return {
        success: true,
        filepath,
        message: `Recording saved to ${filepath}`
      };
    } catch (error) {
      return { success: false, error: error.message };
    }
  }

  async loadRecording(filename) {
    try {
      const filepath = path.join(__dirname, 'recordings', `${filename}.json`);
      const data = await fs.readFile(filepath, 'utf8');
      this.actions = JSON.parse(data);

      return {
        success: true,
        actions: this.actions,
        message: `Recording loaded from ${filepath}`
      };
    } catch (error) {
      return { success: false, error: error.message };
    }
  }

  getActions() {
    return this.actions;
  }
}

module.exports = PlaywrightRecorder;
