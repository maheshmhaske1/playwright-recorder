const { spawn } = require('child_process');
const fs = require('fs').promises;
const path = require('path');

// Set the browser path to local directory
process.env.PLAYWRIGHT_BROWSERS_PATH = path.join(__dirname, 'browsers');

class CodegenRecorder {
  constructor() {
    this.process = null;
    this.outputFile = null;
    this.isRecording = false;
  }

  async startRecording(url) {
    try {
      console.log('=== Starting Codegen Recording ===');
      console.log('URL:', url);

      if (this.isRecording) {
        return { success: false, error: 'Recording already in progress' };
      }

      this.isRecording = true;

      // Create a temporary file for the recording
      const timestamp = Date.now();
      this.outputFile = path.join(__dirname, 'temp', `recording-${timestamp}.js`);

      // Ensure temp directory exists
      await fs.mkdir(path.join(__dirname, 'temp'), { recursive: true });

      console.log('Output file:', this.outputFile);

      // Start Playwright codegen
      const codegenArgs = [
        'codegen',
        '--target=javascript',
        '--output=' + this.outputFile,
        url
      ];

      console.log('Launching codegen with args:', codegenArgs);

      this.process = spawn('npx', ['playwright', ...codegenArgs], {
        env: {
          ...process.env,
          PLAYWRIGHT_BROWSERS_PATH: path.join(__dirname, 'browsers')
        }
      });

      this.process.stdout.on('data', (data) => {
        console.log('CODEGEN OUTPUT:', data.toString());
      });

      this.process.stderr.on('data', (data) => {
        console.log('CODEGEN STDERR:', data.toString());
      });

      this.process.on('close', (code) => {
        console.log('Codegen process exited with code:', code);
        this.isRecording = false;
      });

      this.process.on('error', (err) => {
        console.error('Failed to start codegen:', err);
        this.isRecording = false;
      });

      // Wait a bit for the process to start
      await new Promise(resolve => setTimeout(resolve, 2000));

      return {
        success: true,
        message: 'Recording started with Playwright Codegen. A browser window will open. Perform your actions, then close the browser window to stop recording.'
      };

    } catch (error) {
      console.error('=== ERROR in startRecording ===');
      console.error('Error:', error);
      this.isRecording = false;
      return { success: false, error: error.message };
    }
  }

  async stopRecording() {
    try {
      console.log('\n=== Stopping Recording ===');

      if (!this.isRecording) {
        // Check if output file exists from previous recording
        if (this.outputFile) {
          return await this.processRecording();
        }
        return { success: false, error: 'No recording in progress' };
      }

      // Kill the codegen process
      if (this.process) {
        console.log('Terminating codegen process...');
        this.process.kill('SIGTERM');

        // Wait for process to close
        await new Promise(resolve => setTimeout(resolve, 1000));
      }

      this.isRecording = false;

      return await this.processRecording();

    } catch (error) {
      console.error('=== ERROR in stopRecording ===');
      console.error('Error:', error);
      return { success: false, error: error.message };
    }
  }

  async processRecording() {
    try {
      if (!this.outputFile) {
        return { success: false, error: 'No output file found' };
      }

      console.log('Reading recorded file:', this.outputFile);

      // Wait a bit for file to be written
      await new Promise(resolve => setTimeout(resolve, 1000));

      // Read the generated code
      const generatedCode = await fs.readFile(this.outputFile, 'utf8');
      console.log('Generated code length:', generatedCode.length);

      if (!generatedCode || generatedCode.length < 50) {
        return {
          success: false,
          error: 'No actions were recorded. Please close the browser window after performing actions.'
        };
      }

      // Parse the generated code into actions
      const actions = this.parseCodegenOutput(generatedCode);

      console.log('Parsed actions:', actions.length);

      return {
        success: true,
        actions: actions,
        count: actions.length,
        generatedCode: generatedCode
      };

    } catch (error) {
      console.error('Error processing recording:', error);
      return { success: false, error: error.message };
    }
  }

  parseCodegenOutput(code) {
    const actions = [];
    const lines = code.split('\n');

    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      const trimmed = line.trim();

      // Skip comments, imports, and function declarations
      if (trimmed.startsWith('//') ||
          trimmed.startsWith('const') ||
          trimmed.startsWith('import') ||
          trimmed.startsWith('async function') ||
          trimmed.includes('test(') ||
          trimmed === '' ||
          trimmed === '}' ||
          trimmed === '});' ||
          trimmed.includes('newContext') ||
          trimmed.includes('newPage') ||
          trimmed.includes('close()')) {
        continue;
      }

      // Collect multi-line statements
      let fullStatement = trimmed;
      let j = i;
      while (!fullStatement.includes(';') && j < lines.length - 1) {
        j++;
        fullStatement += ' ' + lines[j].trim();
      }
      i = j;

      // Remove await and trailing semicolon
      fullStatement = fullStatement.replace(/^await\s+/, '').replace(/;$/, '').trim();

      // Skip if empty after cleanup
      if (!fullStatement) continue;

      // Store the full Playwright code line
      actions.push({
        type: 'playwright-code',
        code: fullStatement,
        rawCode: fullStatement
      });
    }

    return actions;
  }

  async saveRecording(filename, actions) {
    try {
      const recordingsDir = path.join(__dirname, 'recordings');
      await fs.mkdir(recordingsDir, { recursive: true });

      const filepath = path.join(recordingsDir, `${filename}.json`);
      await fs.writeFile(filepath, JSON.stringify(actions, null, 2));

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
      const actions = JSON.parse(data);

      return {
        success: true,
        actions: actions,
        message: `Recording loaded from ${filepath}`
      };
    } catch (error) {
      return { success: false, error: error.message };
    }
  }

  getStatus() {
    return {
      isRecording: this.isRecording,
      hasProcess: !!this.process,
      outputFile: this.outputFile
    };
  }
}

module.exports = CodegenRecorder;
